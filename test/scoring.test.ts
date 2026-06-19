import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  scoreJourney,
  priceScore,
  durationScore,
  changesScore,
  bufferScore,
  clamp01,
  DEFAULT_WEIGHTS,
  DEFAULT_SCALES,
} from '../src/core/scoring/score.js';
import type { JourneyLite } from '../src/core/types.js';

function j(partial: Partial<JourneyLite>): JourneyLite {
  return {
    date: '2026-07-03',
    direction: 'outbound',
    departure: '2026-07-03T08:00:00+02:00',
    arrival: '2026-07-03T12:00:00+02:00',
    durationMinutes: 240,
    changes: 0,
    minBufferMinutes: null,
    price: { amount: 50, currency: 'EUR' },
    legs: [],
    products: ['nationalExpress'],
    signature: 'x',
    ...partial,
  };
}

test('clamp01 begrenzt auf [0,1]', () => {
  assert.equal(clamp01(-1), 0);
  assert.equal(clamp01(2), 1);
  assert.equal(clamp01(0.4), 0.4);
});

test('Faktor-Monotonie: billiger/kürzer/weniger Umstiege = besser', () => {
  assert.ok(priceScore(40, 200) > priceScore(120, 200));
  assert.ok(durationScore(120, 600) > durationScore(480, 600));
  assert.ok(changesScore(0, 4) > changesScore(3, 4));
});

test('feste Skalen clampen an den Enden', () => {
  assert.equal(priceScore(0, 200), 1);
  assert.equal(priceScore(500, 200), 0); // > Skala → 0, nicht negativ
  assert.equal(durationScore(0, 600), 1);
  assert.equal(durationScore(1200, 600), 0);
  assert.equal(changesScore(10, 4), 0);
});

test('bufferScore: direkt=1, unter minTransfer=0, dazwischen linear', () => {
  assert.equal(bufferScore(null, 10, 30), 1); // direkt
  assert.equal(bufferScore(5, 10, 30), 0); // <= minTransfer
  assert.equal(bufferScore(30, 10, 30), 1); // >= comfort
  assert.equal(bufferScore(20, 10, 30), 0.5); // Mitte
});

test('fehlender Preis → schlechtester Preis-Score (0)', () => {
  assert.equal(priceScore(null, 200), 0);
  const b = scoreJourney(j({ price: null }), DEFAULT_WEIGHTS, DEFAULT_SCALES, { minTransferMinutes: 10 });
  assert.equal(b.price.score, 0);
});

test('Gewicht 0 schaltet Faktor ab', () => {
  const weights = { price: 1, duration: 0, changes: 0, buffer: 0 };
  const cheap = scoreJourney(j({ price: { amount: 20, currency: 'EUR' }, durationMinutes: 999 }), weights, DEFAULT_SCALES, { minTransferMinutes: 10 });
  // total hängt nur am Preis, Dauer egal
  assert.equal(cheap.duration.contribution, 0);
  assert.ok(Math.abs(cheap.total - cheap.price.score) < 1e-9);
});

test('Breakdown-Beiträge summieren zum Total', () => {
  const b = scoreJourney(j({ changes: 1, minBufferMinutes: 15 }), DEFAULT_WEIGHTS, DEFAULT_SCALES, { minTransferMinutes: 10 });
  const sum = b.price.contribution + b.duration.contribution + b.changes.contribution + b.buffer.contribution;
  assert.ok(Math.abs(sum - b.total) < 1e-9);
});

test('suchübergreifend vergleichbar: gleiche Attribute → gleicher Score', () => {
  const a = scoreJourney(j({ signature: 'a' }), DEFAULT_WEIGHTS, DEFAULT_SCALES, { minTransferMinutes: 10 });
  const b = scoreJourney(j({ signature: 'b' }), DEFAULT_WEIGHTS, DEFAULT_SCALES, { minTransferMinutes: 10 });
  assert.equal(a.total, b.total);
});

test('Total liegt in [0,1]', () => {
  const b = scoreJourney(j({ price: { amount: 0, currency: 'EUR' }, durationMinutes: 0, changes: 0 }), DEFAULT_WEIGHTS, DEFAULT_SCALES, { minTransferMinutes: 10 });
  assert.ok(b.total >= 0 && b.total <= 1);
});

test('unnormierte Gewichte werden normalisiert (Summe ≠ 1 ok)', () => {
  const w2 = { price: 2, duration: 2, changes: 2, buffer: 2 };
  const w1 = { price: 1, duration: 1, changes: 1, buffer: 1 };
  const a = scoreJourney(j({}), w2, DEFAULT_SCALES, { minTransferMinutes: 10 });
  const b = scoreJourney(j({}), w1, DEFAULT_SCALES, { minTransferMinutes: 10 });
  assert.ok(Math.abs(a.total - b.total) < 1e-9);
});
