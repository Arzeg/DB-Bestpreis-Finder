import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toJourneyLite, localDate } from '../src/core/db/parse.js';
import type { VendoJourney } from 'db-vendo-client';

test('localDate extrahiert lokales Datum', () => {
  assert.equal(localDate('2026-07-03T08:36:00+02:00'), '2026-07-03');
  assert.equal(localDate(null), null);
});

test('Direktverbindung: 0 Umstiege, minBuffer null, Dauer korrekt', () => {
  const vj: VendoJourney = {
    legs: [
      {
        origin: { name: 'Berlin Hbf' }, destination: { name: 'München Hbf' },
        plannedDeparture: '2026-07-03T08:00:00+02:00', plannedArrival: '2026-07-03T12:00:00+02:00',
        line: { name: 'ICE 599', product: 'nationalExpress' },
      },
    ],
    price: { amount: 59.99, currency: 'EUR' },
  };
  const j = toJourneyLite(vj, 'outbound', '2026-07-03');
  assert.equal(j.changes, 0);
  assert.equal(j.minBufferMinutes, null);
  assert.equal(j.durationMinutes, 240);
  assert.equal(j.price!.amount, 59.99);
  assert.deepEqual(j.products, ['nationalExpress']);
  assert.equal(j.date, '2026-07-03');
});

test('Umstieg: changes=1, minBuffer aus Lücke zwischen Ride-Legs', () => {
  const vj: VendoJourney = {
    legs: [
      { origin: { name: 'A' }, destination: { name: 'B' }, plannedDeparture: '2026-07-03T08:00:00+02:00', plannedArrival: '2026-07-03T09:00:00+02:00', line: { name: 'RE 1', product: 'regional' } },
      // Fußweg zählt nicht als Ride-Leg
      { origin: { name: 'B' }, destination: { name: 'B' }, walking: true, plannedDeparture: '2026-07-03T09:00:00+02:00', plannedArrival: '2026-07-03T09:05:00+02:00' },
      { origin: { name: 'B' }, destination: { name: 'C' }, plannedDeparture: '2026-07-03T09:12:00+02:00', plannedArrival: '2026-07-03T10:00:00+02:00', line: { name: 'IC 2', product: 'national' } },
    ],
    price: { amount: 30, currency: 'EUR' },
  };
  const j = toJourneyLite(vj, 'outbound', '2026-07-03');
  assert.equal(j.changes, 1); // 2 Ride-Legs
  assert.equal(j.minBufferMinutes, 12); // 09:00 → 09:12
  assert.equal(j.durationMinutes, 120);
  assert.deepEqual(j.products.sort(), ['national', 'regional']);
});

test('fehlender Preis → price null', () => {
  const vj: VendoJourney = { legs: [{ plannedDeparture: '2026-07-03T08:00:00+02:00', plannedArrival: '2026-07-03T09:00:00+02:00', line: { name: 'RB', product: 'regional' } }], price: null };
  const j = toJourneyLite(vj, 'return', '2026-07-03');
  assert.equal(j.price, null);
  assert.equal(j.direction, 'return');
});
