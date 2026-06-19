// Reine, deterministische Scoring-Logik. Feste Skalen (kein Min-Max über die
// Ergebnismenge) → Scores sind suchübergreifend vergleichbar.

import type {
  JourneyLite,
  ScoreBreakdown,
  ScoreFactor,
  ScoringScales,
  ScoringWeights,
  SortableQuery,
} from '../types.js';

export const DEFAULT_WEIGHTS: ScoringWeights = {
  price: 0.5,
  duration: 0.3,
  changes: 0.15,
  buffer: 0.05,
};

export const DEFAULT_SCALES: ScoringScales = {
  priceScale: 200, // 200€ → 0.0, 0€ → 1.0
  durationScale: 600, // 10h → 0.0
  changesScale: 4, // 4 Umstiege → 0.0
  comfortBufferMin: 30, // ab 30 min Puffer → 1.0
};

export function clamp01(x: number): number {
  if (x < 0) return 0;
  if (x > 1) return 1;
  return x;
}

/** Preis-Score: 1=günstig, 0=teuer. Fehlender Preis → schlechtester Wert (0). */
export function priceScore(amount: number | null, scale: number): number {
  if (amount === null) return 0;
  return clamp01(1 - amount / scale);
}

export function durationScore(minutes: number | null, scale: number): number {
  if (minutes === null) return 0;
  return clamp01(1 - minutes / scale);
}

export function changesScore(changes: number, scale: number): number {
  return clamp01(1 - changes / scale);
}

/**
 * Umstiegspuffer-Score: Direktverbindung → 1.0 (kein Risiko). Sonst linear
 * zwischen minTransfer (=0, riskant) und comfortBuffer (=1.0, entspannt).
 */
export function bufferScore(
  minBufferMinutes: number | null,
  minTransfer: number,
  comfortBuffer: number,
): number {
  if (minBufferMinutes === null) return 1; // direkt
  if (minBufferMinutes <= minTransfer) return 0;
  if (minBufferMinutes >= comfortBuffer) return 1;
  const span = comfortBuffer - minTransfer;
  if (span <= 0) return 1;
  return clamp01((minBufferMinutes - minTransfer) / span);
}

function factor(raw: number | null, score: number, weight: number, normWeight: number): ScoreFactor {
  return { raw, score, weight, contribution: score * normWeight };
}

/** Berechnet den Score einer Verbindung samt Aufschlüsselung. */
export function scoreJourney(
  j: JourneyLite,
  weights: ScoringWeights,
  scales: ScoringScales,
  query: Pick<SortableQuery, 'minTransferMinutes'>,
): ScoreBreakdown {
  const wSum = weights.price + weights.duration + weights.changes + weights.buffer;
  const norm = wSum > 0 ? wSum : 1;
  const nw = {
    price: weights.price / norm,
    duration: weights.duration / norm,
    changes: weights.changes / norm,
    buffer: weights.buffer / norm,
  };

  const pScore = priceScore(j.price?.amount ?? null, scales.priceScale);
  const dScore = durationScore(j.durationMinutes, scales.durationScale);
  const cScore = changesScore(j.changes, scales.changesScale);
  const bScore = bufferScore(j.minBufferMinutes, query.minTransferMinutes, scales.comfortBufferMin);

  const price = factor(j.price?.amount ?? null, pScore, weights.price, nw.price);
  const duration = factor(j.durationMinutes, dScore, weights.duration, nw.duration);
  const changes = factor(j.changes, cScore, weights.changes, nw.changes);
  const buffer = factor(j.minBufferMinutes, bScore, weights.buffer, nw.buffer);

  const total = clamp01(price.contribution + duration.contribution + changes.contribution + buffer.contribution);

  return { price, duration, changes, buffer, total };
}
