// Öffentliche Core-API. CLI-frei. Orchestriert: Stationsauflösung →
// Tag-für-Tag-Fetch (bestprice + Fenster-Fallback, gedrosselt, gecacht) →
// Scoring → optionales Rundreise-Pairing.

import { DbClient } from './db/client.js';
import { Cache, queryHash, type CallDescriptor } from './cache/cache.js';
import { RateLimiter } from './ratelimit/limiter.js';
import { scoreJourney } from './scoring/score.js';
import { pairRoundTrips } from './pairing/pairing.js';
import { enumerateDays, dayBase, windowStart, matchesTimeWindow, timeOfDay } from './window/dates.js';
import { BlockedError, CircuitBreakerError, TransientError } from './errors.js';
import type {
  DirectionWindow,
  Direction,
  JourneyLite,
  ScoredJourney,
  SearchQuery,
  SearchResult,
  SearchStats,
  StationRef,
} from './types.js';

export * from './types.js';
export * from './errors.js';
export { DbClient } from './db/client.js';
export { DEFAULT_WEIGHTS, DEFAULT_SCALES } from './scoring/score.js';

export interface ProgressEvent {
  direction: Direction;
  date: string;
  dayIndex: number;
  dayCount: number;
  apiCalls: number;
  cacheHits: number;
  fromCache: boolean;
  usedFallback: boolean;
  ratePerMinute: number;
}

export interface FinderOptions {
  signal?: AbortSignal;
  cacheDir?: string;
  cacheTtlMs?: number;
  onProgress?: (e: ProgressEvent) => void;
}

export class BahnFinder {
  private readonly client: DbClient;
  private readonly opts: FinderOptions;

  constructor(opts: FinderOptions = {}) {
    this.opts = opts;
    this.client = new DbClient(opts.signal);
  }

  resolveStation(query: string): Promise<StationRef> {
    return this.client.resolveStation(query);
  }

  async search(query: SearchQuery, origin: StationRef, destination: StationRef): Promise<SearchResult> {
    const cache = new Cache({
      ...(this.opts.cacheDir !== undefined ? { dir: this.opts.cacheDir } : {}),
      ...(this.opts.cacheTtlMs !== undefined ? { ttlMs: this.opts.cacheTtlMs } : {}),
      fresh: query.fresh,
    });
    await cache.init(
      queryHash({
        o: origin.id,
        d: destination.id,
        ob: query.outbound,
        rt: query.return ?? null,
        cls: query.travelClass,
        bc: query.bahncard,
        rpc: query.resultsPerCall,
      }),
    );

    const limiter = new RateLimiter({
      ratePerMinute: query.ratePerMinute,
      ...(this.opts.signal ? { signal: this.opts.signal } : {}),
    });

    const stats: SearchStats = {
      apiCalls: 0,
      cacheHits: 0,
      daysOutbound: 0,
      daysReturn: 0,
      fallbackCalls: 0,
      blockedDays: 0,
    };
    const warnings: string[] = [];

    const gather = (dir: Direction, win: DirectionWindow, from: StationRef, to: StationRef) =>
      this.gatherDirection(dir, win, from, to, query, cache, limiter, stats, warnings);

    if (!query.return) {
      stats.daysOutbound = enumerateDays(query.outbound).length;
      const outbound = await gather('outbound', query.outbound, origin, destination);
      outbound.sort((a, b) => b.breakdown.total - a.breakdown.total);
      if (outbound.length === 0) warnings.push('Keine Verbindungen für die Hinrichtung gefunden.');
      return {
        kind: 'one-way',
        origin,
        destination,
        oneWay: { outbound: outbound.slice(0, query.topN), return: [] },
        stats,
        warnings,
      };
    }

    stats.daysOutbound = enumerateDays(query.outbound).length;
    stats.daysReturn = enumerateDays(query.return).length;
    const outbound = await gather('outbound', query.outbound, origin, destination);
    const ret = await gather('return', query.return, destination, origin);

    if (outbound.length === 0) warnings.push('Keine Daten für die Hinfahrt — keine Rundreise möglich.');
    if (ret.length === 0) warnings.push('Keine Daten für die Rückfahrt — keine Rundreise möglich.');

    const pairs = pairRoundTrips(outbound, ret, {
      minStayNights: query.minStayNights,
      ...(query.maxStayNights !== undefined ? { maxStayNights: query.maxStayNights } : {}),
      sameWeekendOnly: query.sameWeekendOnly,
      topN: query.topN,
    });
    if (pairs.length === 0 && outbound.length > 0 && ret.length > 0) {
      warnings.push('Keine gültigen Hin-/Rück-Paare (Aufenthalts-/Wochenend-Bedingung zu eng?).');
    }

    return { kind: 'round-trip', origin, destination, pairs, stats, warnings };
  }

  private async gatherDirection(
    dir: Direction,
    win: DirectionWindow,
    from: StationRef,
    to: StationRef,
    query: SearchQuery,
    cache: Cache,
    limiter: RateLimiter,
    stats: SearchStats,
    warnings: string[],
  ): Promise<ScoredJourney[]> {
    const days = enumerateDays(win);
    const scored: ScoredJourney[] = [];
    const hasTimeBound = !!(win.time?.earliestDeparture || win.time?.latestDeparture || win.time?.latestArrival);

    for (let i = 0; i < days.length; i++) {
      const date = days[i]!;

      const bpDesc: CallDescriptor = {
        from: from.id,
        to: to.id,
        date,
        direction: dir,
        mode: 'bestprice',
        resultsPerCall: query.resultsPerCall,
        travelClass: query.travelClass,
        bahncard: query.bahncard,
      };

      let journeys: JourneyLite[];
      let fromCache = false;
      try {
        const cached = await cache.get(bpDesc);
        if (cached) {
          journeys = cached;
          fromCache = true;
          stats.cacheHits++;
        } else {
          journeys = await limiter.schedule(() =>
            this.client.fetchBestprice(from.id, to.id, date, dayBase(date, 0), dir, {
              travelClass: query.travelClass,
              bahncard: query.bahncard,
              resultsPerCall: query.resultsPerCall,
            }),
          );
          stats.apiCalls++;
          await cache.set(bpDesc, journeys.length > 0 ? 'success_results' : 'success_empty', journeys);
        }
      } catch (err) {
        if (err instanceof CircuitBreakerError) throw err;
        if (err instanceof TransientError || err instanceof BlockedError) {
          stats.blockedDays++;
          warnings.push(`${date} (${dir}): ${err.name} — übersprungen, Resume holt nach.`);
          continue;
        }
        throw err;
      }

      let filtered = journeys.filter((j) => this.passesStaticFilters(j, query)).filter((j) => matchesTimeWindow(j, win.time));

      // Fenster-Fallback: bei eingegrenztem Tageszeitfenster ist der gezielte
      // Call oft der Normalfall (bestprice liefert preissortiert v.a. morgens).
      let usedFallback = false;
      if (hasTimeBound && filtered.length < query.topN) {
        const departAt = windowStart(date, win.time);
        const wDesc: CallDescriptor = {
          ...bpDesc,
          mode: 'window',
          departAt: timeOfDay(departAt.toISOString()) ?? '00:00',
        };
        try {
          const cachedW = await cache.get(wDesc);
          let wJourneys: JourneyLite[];
          if (cachedW) {
            wJourneys = cachedW;
            stats.cacheHits++;
          } else {
            wJourneys = await limiter.schedule(() =>
              this.client.fetchWindow(from.id, to.id, date, departAt, dir, {
                travelClass: query.travelClass,
                bahncard: query.bahncard,
                resultsPerCall: query.resultsPerCall,
              }),
            );
            stats.apiCalls++;
            stats.fallbackCalls++;
            await cache.set(wDesc, wJourneys.length > 0 ? 'success_results' : 'success_empty', wJourneys);
          }
          usedFallback = true;
          const extra = wJourneys
            .filter((j) => this.passesStaticFilters(j, query))
            .filter((j) => matchesTimeWindow(j, win.time));
          filtered = dedupe([...filtered, ...extra]);
        } catch (err) {
          if (err instanceof CircuitBreakerError) throw err;
          if (!(err instanceof TransientError || err instanceof BlockedError)) throw err;
          warnings.push(`${date} (${dir}) Fallback: ${err.name} — nur bestprice-Treffer.`);
        }
      }

      for (const j of filtered) {
        scored.push({ journey: j, breakdown: scoreJourney(j, query.weights, query.scales, query) });
      }

      this.opts.onProgress?.({
        direction: dir,
        date,
        dayIndex: i + 1,
        dayCount: days.length,
        apiCalls: stats.apiCalls,
        cacheHits: stats.cacheHits,
        fromCache,
        usedFallback,
        ratePerMinute: query.ratePerMinute,
      });
    }

    return scored;
  }

  private passesStaticFilters(j: JourneyLite, query: SearchQuery): boolean {
    if (query.maxChanges !== undefined && j.changes > query.maxChanges) return false;
    if (query.allowedProducts && query.allowedProducts.length > 0) {
      const allowed = new Set(query.allowedProducts);
      if (j.products.length > 0 && !j.products.every((p) => allowed.has(p))) return false;
    }
    return true;
  }
}

function dedupe(list: JourneyLite[]): JourneyLite[] {
  const seen = new Set<string>();
  const out: JourneyLite[] = [];
  for (const j of list) {
    if (seen.has(j.signature)) continue;
    seen.add(j.signature);
    out.push(j);
  }
  return out;
}
