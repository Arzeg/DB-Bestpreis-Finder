import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pairRoundTrips, nightsBetween, mondayOf } from '../src/core/pairing/pairing.js';
import type { ScoredJourney, JourneyLite, ScoreBreakdown } from '../src/core/types.js';

function bd(total: number): ScoreBreakdown {
  const f = { raw: 0, score: total, weight: 1, contribution: total };
  return { price: f, duration: f, changes: f, buffer: f, total };
}
function sj(date: string, amount: number | null, total: number): ScoredJourney {
  const journey: JourneyLite = {
    date,
    direction: 'outbound',
    departure: `${date}T08:00:00+02:00`,
    arrival: `${date}T12:00:00+02:00`,
    durationMinutes: 240,
    changes: 0,
    minBufferMinutes: null,
    price: amount === null ? null : { amount, currency: 'EUR' },
    legs: [],
    products: [],
    signature: `${date}-${amount}`,
  };
  return { journey, breakdown: bd(total) };
}

test('nightsBetween rechnet Tagesdifferenz', () => {
  assert.equal(nightsBetween('2026-07-03', '2026-07-06'), 3);
  assert.equal(nightsBetween('2026-07-03', '2026-07-03'), 0);
});

test('mondayOf liefert Wochenmontag', () => {
  // 2026-07-03 ist ein Freitag → Montag 2026-06-29
  assert.equal(mondayOf('2026-07-03'), '2026-06-29');
  assert.equal(mondayOf('2026-07-06'), '2026-07-06'); // Montag selbst
});

test('minStayNights wird durchgesetzt', () => {
  const out = [sj('2026-07-03', 50, 0.8)];
  const ret = [sj('2026-07-03', 50, 0.8), sj('2026-07-05', 50, 0.7)];
  const pairs = pairRoundTrips(out, ret, { minStayNights: 1, sameWeekendOnly: false, topN: 10 });
  assert.equal(pairs.length, 1); // nur die 2 Nächte spätere Rückfahrt
  assert.equal(pairs[0]!.return.journey.date, '2026-07-05');
  assert.equal(pairs[0]!.stayNights, 2);
});

test('maxStayNights begrenzt den Aufenthalt (Wochenend-Trip)', () => {
  const out = [sj('2026-07-02', 50, 0.8)]; // Do
  const ret = [
    sj('2026-07-06', 50, 0.9), // Mo → 4 Nächte (ok bei max 4)
    sj('2026-07-30', 50, 0.95), // weit weg → 28 Nächte (raus)
  ];
  const pairs = pairRoundTrips(out, ret, { minStayNights: 1, maxStayNights: 4, sameWeekendOnly: false, topN: 10 });
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0]!.return.journey.date, '2026-07-06');
});

test('sameWeekendOnly schließt cross-week Paare aus', () => {
  const out = [sj('2026-07-03', 50, 0.8)]; // Fr (Woche ab Mo 06-29)
  const ret = [sj('2026-07-06', 50, 0.8)]; // Mo nächste Woche (ab 07-06)
  const same = pairRoundTrips(out, ret, { minStayNights: 1, sameWeekendOnly: true, topN: 10 });
  assert.equal(same.length, 0);
  const cross = pairRoundTrips(out, ret, { minStayNights: 1, sameWeekendOnly: false, topN: 10 });
  assert.equal(cross.length, 1);
});

test('Sortierung nach Score desc, Preis als Tiebreak', () => {
  const out = [sj('2026-07-03', 50, 0.9)];
  const ret = [sj('2026-07-05', 40, 0.9), sj('2026-07-05', 60, 0.9)];
  const pairs = pairRoundTrips(out, ret, { minStayNights: 1, sameWeekendOnly: false, topN: 10 });
  // gleicher Score → günstigeres Paar zuerst
  assert.equal(pairs[0]!.totalPrice!.amount, 90);
});

test('Preis-Summe null wenn ein Bein keinen Preis hat', () => {
  const out = [sj('2026-07-03', null, 0.5)];
  const ret = [sj('2026-07-05', 40, 0.8)];
  const pairs = pairRoundTrips(out, ret, { minStayNights: 1, sameWeekendOnly: false, topN: 10 });
  assert.equal(pairs[0]!.totalPrice, null);
});

test('leere Richtung → keine Paare', () => {
  const pairs = pairRoundTrips([], [sj('2026-07-05', 40, 0.8)], { minStayNights: 1, sameWeekendOnly: false, topN: 10 });
  assert.equal(pairs.length, 0);
});

test('topN begrenzt die Ausgabe', () => {
  const out = Array.from({ length: 5 }, (_, i) => sj('2026-07-03', 50 + i, 0.8));
  const ret = Array.from({ length: 5 }, (_, i) => sj('2026-07-06', 50 + i, 0.8));
  const pairs = pairRoundTrips(out, ret, { minStayNights: 1, sameWeekendOnly: false, topN: 3 });
  assert.equal(pairs.length, 3);
});
