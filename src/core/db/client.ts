// Dünner Wrapper um db-vendo-client mit curl-Transport. Liefert Lite-Typen
// an den Rest des Core; kapselt loyaltyCard/Profil-Details.

import { createClient } from 'db-vendo-client';
import { profile as dbnavProfile } from 'db-vendo-client/p/dbnav/index.js';
import { data as loyaltyCards } from 'db-vendo-client/format/loyalty-cards.js';
import { withCurlTransport } from './transport.js';
import { toJourneyLite } from './parse.js';
import { AmbiguousStationError, NoStationError } from '../errors.js';
import type {
  BahnCardKind,
  Direction,
  JourneyLite,
  StationRef,
  TravelClass,
} from '../types.js';

// User-Agent für die DB-API. Eindeutig + aussagekräftig (guter Stil ggü. der API).
// Optional: eigene Kontakt-Email eintragen, damit die DB dich bei Problemen erreichen kann.
export const USER_AGENT =
  'bahn-bestpreis-finder (private use; contact: your-email@example.com)';

export interface FetchOptions {
  travelClass: TravelClass;
  bahncard: BahnCardKind;
  resultsPerCall: number;
}

function loyaltyOption(bahncard: BahnCardKind, travelClass: TravelClass): Record<string, unknown> | undefined {
  if (bahncard === 'none') return undefined;
  return { type: loyaltyCards['BAHNCARD'], discount: Number(bahncard), class: travelClass };
}

export class DbClient {
  private readonly client: ReturnType<typeof createClient>;

  constructor(signal?: AbortSignal) {
    this.client = createClient(withCurlTransport(dbnavProfile, signal), USER_AGENT);
  }

  /**
   * Sucht Bahnhöfe zu einem Freitext und liefert alle Treffer (id + name).
   * Für den ID-Lookup an der CLI.
   */
  async searchStations(query: string, limit = 8): Promise<StationRef[]> {
    const locs = await this.client.locations(query.trim(), { results: limit });
    return locs
      .filter((l) => (l.type === 'stop' || l.type === 'station') && l.id)
      .map((l) => ({ id: String(l.id), name: l.name ?? '?' }));
  }

  /**
   * Löst Freitext zu einer Station auf. Numerische Eingaben werden als EVA-ID
   * direkt übernommen. Bei Mehrdeutigkeit AmbiguousStationError (CLI disambiguiert).
   */
  async resolveStation(query: string): Promise<StationRef> {
    const trimmed = query.trim();
    if (/^\d{6,}$/.test(trimmed)) return { id: trimmed, name: trimmed };

    const stops = await this.searchStations(trimmed, 6);
    if (stops.length === 0) throw new NoStationError(query);

    const exact = stops.find((s) => s.name.toLowerCase() === trimmed.toLowerCase());
    if (exact) return exact;
    if (stops.length === 1) return stops[0]!;
    throw new AmbiguousStationError(query, stops);
  }

  /** Tagesbestpreis: ein Call rastert den ganzen Tag (nach Preis sortiert). */
  async fetchBestprice(
    from: string,
    to: string,
    date: string,
    dayBase: Date,
    direction: Direction,
    opt: FetchOptions,
  ): Promise<JourneyLite[]> {
    const res = await this.client.journeys(from, to, {
      departure: dayBase,
      bestprice: true,
      results: opt.resultsPerCall,
      firstClass: opt.travelClass === 1,
      ...(loyaltyOption(opt.bahncard, opt.travelClass)
        ? { loyaltyCard: loyaltyOption(opt.bahncard, opt.travelClass) }
        : {}),
    });
    return (res.journeys ?? []).map((j) => toJourneyLite(j, direction, date));
  }

  /**
   * Gezielter Fenster-Call OHNE bestprice ab einer konkreten Abfahrtszeit.
   * Fallback für enge Spät-Fenster (Spike #3/E1): liefert ebenfalls Preise.
   */
  async fetchWindow(
    from: string,
    to: string,
    date: string,
    departAt: Date,
    direction: Direction,
    opt: FetchOptions,
  ): Promise<JourneyLite[]> {
    const res = await this.client.journeys(from, to, {
      departure: departAt,
      results: opt.resultsPerCall,
      firstClass: opt.travelClass === 1,
      ...(loyaltyOption(opt.bahncard, opt.travelClass)
        ? { loyaltyCard: loyaltyOption(opt.bahncard, opt.travelClass) }
        : {}),
    });
    return (res.journeys ?? []).map((j) => toJourneyLite(j, direction, date));
  }
}
