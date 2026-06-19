// Sequentielle Drosselung + Backoff + Circuit-Breaker.
//
// - Drosselung: konstanter Mindestabstand zwischen Calls (60000/rate) plus Jitter,
//   bewusst konservativ unter dem 60/min-Limit (Akamai blockt aggressiv, Spike #1).
// - Backoff: TransientError/BlockedError → exponentiell mit Jitter erneut versuchen.
// - Breaker: zu viele Blocks/Fehler in Folge → CircuitBreakerError (Suche bricht
//   sauber ab, Cache hält alles Geholte für den Resume).

import { BlockedError, CircuitBreakerError, TransientError } from '../errors.js';

export interface LimiterOptions {
  ratePerMinute: number;
  maxRetries?: number;
  baseBackoffMs?: number;
  breakerThreshold?: number;
  signal?: AbortSignal;
}

function jitter(ms: number, frac = 0.2): number {
  const delta = ms * frac;
  return ms - delta + Math.random() * 2 * delta;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('aborted'));
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(new Error('aborted'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export class RateLimiter {
  private readonly intervalMs: number;
  private readonly maxRetries: number;
  private readonly baseBackoffMs: number;
  private readonly breakerThreshold: number;
  private readonly signal: AbortSignal | undefined;

  private lastStart = 0;
  private consecutiveFailures = 0;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(opts: LimiterOptions) {
    const rate = Math.max(1, Math.min(59, opts.ratePerMinute));
    this.intervalMs = Math.ceil(60000 / rate);
    this.maxRetries = opts.maxRetries ?? 3;
    this.baseBackoffMs = opts.baseBackoffMs ?? 2000;
    this.breakerThreshold = opts.breakerThreshold ?? 3;
    this.signal = opts.signal;
  }

  /** Reiht einen Call ein (FIFO, gedrosselt). Wirft CircuitBreakerError bei zu vielen Blocks. */
  schedule<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(() => this.runThrottled(fn));
    // Kette fortführen, Fehler dort schlucken (der Aufrufer erhält sie über `run`).
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async runThrottled<T>(fn: () => Promise<T>): Promise<T> {
    const now = Date.now();
    const waitFor = Math.max(0, this.lastStart + this.intervalMs - now);
    if (waitFor > 0) await sleep(jitter(waitFor), this.signal);
    this.lastStart = Date.now();

    let attempt = 0;
    for (;;) {
      try {
        const out = await fn();
        this.consecutiveFailures = 0;
        return out;
      } catch (err) {
        const retriable = err instanceof TransientError || err instanceof BlockedError;
        if (!retriable) throw err;

        this.consecutiveFailures++;
        if (this.consecutiveFailures >= this.breakerThreshold) {
          throw new CircuitBreakerError(this.consecutiveFailures);
        }
        attempt++;
        if (attempt > this.maxRetries) throw err;

        // 403/429 (Block) bekommt längeren Backoff als reine 5xx-Transients.
        const blockMult = err instanceof BlockedError ? 3 : 1;
        const backoff = jitter(this.baseBackoffMs * 2 ** (attempt - 1) * blockMult);
        await sleep(backoff, this.signal);
      }
    }
  }
}
