// Reine Rundreise-Pairing-Logik: beste Hin × spätere Rück, gerankt.
// Kappung (Top-K je Richtung) verhindert Kombinatorik-Explosion über Monate.

import type { Price, RoundTripPair, ScoredJourney } from '../types.js';
import { parseDate } from '../window/dates.js';

export interface PairingOptions {
  minStayNights: number;
  /** Max. Aufenthalt in Nächten; undefined = kein Limit. */
  maxStayNights?: number;
  sameWeekendOnly: boolean;
  topN: number;
  /** Max. Kandidaten je Richtung vor dem Pairing (Default 100). */
  maxPerDirection?: number;
}

/** Ganztägige Differenz in Nächten zwischen zwei ISO-Daten (return - outbound). */
export function nightsBetween(outboundDate: string, returnDate: string): number {
  const a = parseDate(outboundDate, 12).getTime();
  const b = parseDate(returnDate, 12).getTime();
  return Math.round((b - a) / 86400000);
}

/** Montag (ISO) der Woche eines Datums — für sameWeekendOnly. */
export function mondayOf(dateStr: string): string {
  const d = parseDate(dateStr, 12);
  const iso = d.getDay() === 0 ? 7 : d.getDay();
  d.setDate(d.getDate() - (iso - 1));
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function sumPrice(a: Price | null, b: Price | null): Price | null {
  if (!a || !b) return null;
  if (a.currency !== b.currency) return null;
  return { amount: Math.round((a.amount + b.amount) * 100) / 100, currency: a.currency };
}

function topByScore(list: ScoredJourney[], k: number): ScoredJourney[] {
  return [...list].sort((x, y) => y.breakdown.total - x.breakdown.total).slice(0, k);
}

/**
 * Bildet gerankte Rundreise-Paare. Gültig: Rückfahrt liegt mindestens
 * `minStayNights` Nächte nach der Hinfahrt; bei sameWeekendOnly zusätzlich
 * dieselbe Kalenderwoche.
 */
export function pairRoundTrips(
  outbound: ScoredJourney[],
  ret: ScoredJourney[],
  opts: PairingOptions,
): RoundTripPair[] {
  const k = opts.maxPerDirection ?? 100;
  const outs = topByScore(outbound, k);
  const rets = topByScore(ret, k);

  const pairs: RoundTripPair[] = [];
  for (const o of outs) {
    for (const r of rets) {
      const nights = nightsBetween(o.journey.date, r.journey.date);
      if (nights < opts.minStayNights) continue;
      if (opts.maxStayNights !== undefined && nights > opts.maxStayNights) continue;
      if (opts.sameWeekendOnly && mondayOf(o.journey.date) !== mondayOf(r.journey.date)) continue;
      pairs.push({
        outbound: o,
        return: r,
        totalPrice: sumPrice(o.journey.price, r.journey.price),
        totalScore: (o.breakdown.total + r.breakdown.total) / 2,
        stayNights: nights,
      });
    }
  }

  pairs.sort((a, b) => {
    if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
    const pa = a.totalPrice?.amount ?? Number.POSITIVE_INFINITY;
    const pb = b.totalPrice?.amount ?? Number.POSITIVE_INFINITY;
    return pa - pb;
  });

  return pairs.slice(0, opts.topN);
}
