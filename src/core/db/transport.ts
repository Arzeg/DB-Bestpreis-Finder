// curl-basierter Transport für db-vendo-client.
//
// HINTERGRUND (Spike #1, spike/FINDINGS.md): Akamai blockt den TLS-Fingerprint
// von Node (undici/cross-fetch) mit HTTP 403, lässt System-curl mit identischer
// IP/Header/Body aber durch. Wir überschreiben daher NUR profile.request und
// leiten den HTTP-Call durch curl. Library-Parsing/bestprice-Logik bleiben unberührt.
//
// FRAGILITÄT (Eng-Review A1/#1): Wir hängen an db-vendo-client-Internals
// (transformReq/transformReqBody, lib/request.js#checkIfResponseIsOk). Deshalb ist
// db-vendo-client in package.json auf EXAKT 6.10.11 gepinnt und es gibt einen
// Smoke-Test (test/transport.smoke.test.ts), der bei Updates Bruch erkennt.

import { spawn } from 'node:child_process';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { checkIfResponseIsOk } from 'db-vendo-client/lib/request.js';
import {
  BlockedError,
  CurlMissingError,
  MalformedResponseError,
  TransientError,
} from '../errors.js';

const execFileAsync = promisify(execFile);

let curlChecked = false;
let curlPresent = false;

/** Prüft einmalig, ob curl im PATH ist. Wirft CurlMissingError sonst. */
export async function ensureCurl(): Promise<void> {
  if (curlChecked) {
    if (!curlPresent) throw new CurlMissingError();
    return;
  }
  curlChecked = true;
  try {
    await execFileAsync('curl', ['--version'], { timeout: 5000 });
    curlPresent = true;
  } catch {
    curlPresent = false;
    throw new CurlMissingError();
  }
}

interface ReqData {
  endpoint: string;
  path?: string;
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  query?: Record<string, unknown>;
}

interface Ctx {
  profile: VendoProfile;
  opt: Record<string, unknown>;
}

const DEFAULT_TIMEOUT_SEC = 30;

function buildUrl(endpoint: string, path: string | undefined, query: Record<string, unknown> | undefined): string {
  let url = endpoint + (path ?? '');
  if (query && Object.keys(query).length > 0) {
    // dbnav journeys/locations nutzen POST-Body, keine Query. Falls doch eine
    // Query auftaucht (andere Endpoints/Lib-Update), bauen wir sie flach — und
    // werfen laut, statt still eine falsche URL zu senden (Review A1).
    const usp = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v === undefined || v === null) continue;
      if (typeof v === 'object') {
        throw new MalformedResponseError(
          `Transport: verschachtelte Query-Parameter ("${k}") werden nicht unterstützt — Lib-Update prüfen.`,
        );
      }
      usp.append(k, String(v));
    }
    const qs = usp.toString();
    if (qs) url += (url.includes('?') ? '&' : '?') + qs;
  }
  return url;
}

function classifyHttpError(status: number, body: string): never {
  const snippet = body.replace(/\s+/g, ' ').slice(0, 160);
  const looksAkamai = /Access Denied|edgesuite|errors\.edgesuite\.net/i.test(body);
  if (status === 403 || looksAkamai) throw new BlockedError(status, snippet);
  if (status === 429) throw new BlockedError(status, snippet || 'Too Many Requests');
  if (status >= 500) throw new TransientError(`HTTP ${status} (Serverfehler): ${snippet}`);
  // 4xx ungleich 403/429: nicht retrybar, als malformed/anfrageseitig behandeln.
  throw new MalformedResponseError(`Unerwarteter HTTP ${status}: ${snippet}`);
}

/** Führt einen einzelnen Request via curl aus. Optional über AbortSignal abbrechbar. */
function curlFetch(
  url: string,
  method: string,
  headers: Record<string, string>,
  body: string | null,
  signal: AbortSignal | undefined,
): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const args = ['-sS', '--compressed', '-m', String(DEFAULT_TIMEOUT_SEC), '-X', method.toUpperCase(), url];
    for (const [k, v] of Object.entries(headers)) args.push('-H', `${k}: ${v}`);
    if (body !== null) args.push('--data-binary', '@-');
    args.push('-w', '\n%{http_code}');

    const spawnOpts: Parameters<typeof spawn>[2] = { windowsHide: true };
    if (signal) spawnOpts.signal = signal;
    const child = spawn('curl', args, spawnOpts);

    let out = '';
    let err = '';
    child.stdout!.on('data', (d) => (out += d.toString()));
    child.stderr!.on('data', (d) => (err += d.toString()));
    child.on('error', (e: NodeJS.ErrnoException) => {
      if (e.code === 'ENOENT') reject(new CurlMissingError());
      else if (e.name === 'AbortError') reject(e);
      else reject(new TransientError(`curl-Prozessfehler: ${e.message}`));
    });
    child.on('close', (code) => {
      if (code !== 0) {
        // 28 = Timeout; übrige Exit-Codes ebenfalls als transient behandeln.
        reject(new TransientError(`curl exit ${code}: ${err.trim().slice(0, 160) || 'kein stderr'}`));
        return;
      }
      const nl = out.lastIndexOf('\n');
      const status = Number.parseInt(out.slice(nl + 1).trim(), 10);
      const text = nl >= 0 ? out.slice(0, nl) : out;
      resolve({ status: Number.isFinite(status) ? status : 0, text });
    });

    if (body !== null) {
      child.stdin!.end(body);
    } else {
      child.stdin!.end();
    }
  });
}

/**
 * Baut einen profile.request-Ersatz, der über curl läuft. Reuse der profil-eigenen
 * transformReq/transformReqBody hält die Drift gegenüber der Library minimal.
 */
function makeCurlRequest(signal?: AbortSignal) {
  return async function curlRequest(
    ctx: Ctx,
    userAgent: string,
    reqData: ReqData,
  ): Promise<{ res: unknown; common: Record<string, never> }> {
    await ensureCurl();
    const { profile, opt } = ctx;

    const endpoint = reqData.endpoint;
    const rawReqBody = profile.transformReqBody(ctx, reqData.body);

    const reqOptions = profile.transformReq(ctx, {
      method: reqData.method ?? 'get',
      body: JSON.stringify(rawReqBody),
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'Accept-Language': (opt['language'] as string) || profile.defaultLanguage || 'en',
        'user-agent': userAgent,
        ...(reqData.headers ?? {}),
      },
      redirect: 'follow',
      query: reqData.query,
    });

    const method = reqOptions.method ?? 'get';
    const url = buildUrl(endpoint, reqData.path, reqOptions.query);
    const sendBody = method.toLowerCase() === 'get' ? null : (reqOptions.body ?? null);

    const { status, text } = await curlFetch(url, method, reqOptions.headers, sendBody, signal);

    if (status !== 200) classifyHttpError(status, text);

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new MalformedResponseError(`Antwort kein JSON (HTTP 200): ${text.slice(0, 120)}`);
    }
    // Library-eigene Fehlerprüfung (fehlerNachricht etc.).
    checkIfResponseIsOk({ body: parsed, errProps: {} });
    return { res: parsed, common: {} };
  };
}

/**
 * Liefert eine Kopie des Profils mit curl-Transport. Optionales AbortSignal
 * killt laufende curl-Prozesse (Strg+C).
 */
export function withCurlTransport(profile: VendoProfile, signal?: AbortSignal): VendoProfile {
  return { ...profile, request: makeCurlRequest(signal) };
}
