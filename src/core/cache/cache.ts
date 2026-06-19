// Persistenter Datei-Cache: rohe Call-Ergebnisse unter vollständigem
// Request-Fingerprint (Review: kleiner Key → falsche Treffer). Gescorte/gefilterte
// Ergebnisse werden NICHT gecacht, sondern zur Laufzeit abgeleitet.
//
// Nur autoritative Erfolge (success_results/success_empty) werden persistiert —
// transiente Fehler/Blocks dürfen spätere Läufe nicht vergiften.
//
// Resume-Regel: gehört der Call zu einem laufenden Such-Run (gleicher queryHash),
// wird der Cache unabhängig von der TTL bedient. Ein frisch gestarteter neuer Run
// respektiert die TTL. `fresh` ignoriert den Cache komplett.

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Direction, FetchStatus, JourneyLite, TravelClass, BahnCardKind } from '../types.js';

export interface CallDescriptor {
  from: string;
  to: string;
  date: string;
  direction: Direction;
  mode: 'bestprice' | 'window';
  resultsPerCall: number;
  travelClass: TravelClass;
  bahncard: BahnCardKind;
  /** Bei window-Modus: Startzeit "HH:MM" — Teil des Fingerprints. */
  departAt?: string;
}

interface CacheEntry {
  fetchedAt: string; // ISO
  status: Extract<FetchStatus, 'success_results' | 'success_empty'>;
  journeys: JourneyLite[];
}

const DEFAULT_TTL_MS = 6 * 60 * 60 * 1000; // 6h

function defaultCacheDir(): string {
  const base = process.env['XDG_CACHE_HOME'] || join(homedir(), '.cache');
  return join(base, 'bahn-bestpreis');
}

export function fingerprint(d: CallDescriptor): string {
  const norm = [
    d.from,
    d.to,
    d.date,
    d.direction,
    d.mode,
    d.resultsPerCall,
    d.travelClass,
    d.bahncard,
    d.departAt ?? '',
  ].join('|');
  return createHash('sha256').update(norm).digest('hex').slice(0, 32);
}

export interface CacheOptions {
  dir?: string;
  ttlMs?: number;
  fresh?: boolean;
}

export class Cache {
  private readonly dir: string;
  private readonly runsDir: string;
  private readonly ttlMs: number;
  private readonly fresh: boolean;
  private isResume = false;

  constructor(opts: CacheOptions = {}) {
    this.dir = opts.dir ?? defaultCacheDir();
    this.runsDir = join(this.dir, 'runs');
    this.ttlMs = opts.ttlMs ?? DEFAULT_TTL_MS;
    this.fresh = opts.fresh ?? false;
  }

  async init(queryHash: string): Promise<void> {
    await mkdir(this.runsDir, { recursive: true });
    const runFile = join(this.runsDir, `${queryHash}.json`);
    try {
      await readFile(runFile, 'utf8');
      this.isResume = !this.fresh; // bestehender Run → Resume (außer --fresh)
    } catch {
      this.isResume = false;
    }
    const payload = JSON.stringify({ queryHash, touchedAt: new Date().toISOString() });
    await this.atomicWrite(runFile, payload);
  }

  get resuming(): boolean {
    return this.isResume;
  }

  private path(d: CallDescriptor): string {
    return join(this.dir, `${fingerprint(d)}.json`);
  }

  /** Liefert gecachte Journeys oder null (Miss/abgelaufen/fresh). */
  async get(d: CallDescriptor): Promise<JourneyLite[] | null> {
    if (this.fresh) return null;
    let raw: string;
    try {
      raw = await readFile(this.path(d), 'utf8');
    } catch {
      return null;
    }
    let entry: CacheEntry;
    try {
      entry = JSON.parse(raw) as CacheEntry;
    } catch {
      return null;
    }
    if (!this.isResume) {
      const age = Date.now() - new Date(entry.fetchedAt).getTime();
      if (age > this.ttlMs) return null; // neuer Run respektiert TTL
    }
    return entry.journeys;
  }

  /** Persistiert nur autoritative Erfolge. */
  async set(d: CallDescriptor, status: FetchStatus, journeys: JourneyLite[]): Promise<void> {
    if (status !== 'success_results' && status !== 'success_empty') return;
    await mkdir(this.dir, { recursive: true });
    const entry: CacheEntry = { fetchedAt: new Date().toISOString(), status, journeys };
    await this.atomicWrite(this.path(d), JSON.stringify(entry));
  }

  private async atomicWrite(file: string, data: string): Promise<void> {
    const tmp = `${file}.tmp-${process.pid}`;
    await writeFile(tmp, data, 'utf8');
    await rename(tmp, file); // atomar → kein korrupter Cache bei Strg+C
  }
}

/** Stabiler Hash der suchbestimmenden Query-Teile (für Run-Identität). */
export function queryHash(parts: Record<string, unknown>): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 32);
}
