import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  enumerateDays,
  isoWeekday,
  parseDate,
  matchesTimeWindow,
  isValidDate,
  windowStart,
  timeOfDay,
} from '../src/core/window/dates.js';
import type { JourneyLite } from '../src/core/types.js';

test('isValidDate erkennt gültige/ungültige Daten', () => {
  assert.ok(isValidDate('2026-07-03'));
  assert.ok(!isValidDate('2026-13-01'));
  assert.ok(!isValidDate('2026-02-30'));
  assert.ok(!isValidDate('03.07.2026'));
});

test('isoWeekday: Mo=1 … So=7', () => {
  assert.equal(isoWeekday(parseDate('2026-06-29', 12)), 1); // Montag
  assert.equal(isoWeekday(parseDate('2026-07-03', 12)), 5); // Freitag
  assert.equal(isoWeekday(parseDate('2026-07-05', 12)), 7); // Sonntag
});

test('enumerateDays inkl. Grenzen ohne Filter', () => {
  const days = enumerateDays({ startDate: '2026-07-03', endDate: '2026-07-06' });
  assert.deepEqual(days, ['2026-07-03', '2026-07-04', '2026-07-05', '2026-07-06']);
});

test('enumerateDays mit Wochentagsfilter Do–Mo', () => {
  // 2 Wochen, nur Do(4),Fr(5),Sa(6),So(7),Mo(1)
  const days = enumerateDays({
    startDate: '2026-07-01',
    endDate: '2026-07-14',
    weekdays: [4, 5, 6, 7, 1],
  });
  // Mittwoch 01.07 und 08.07 müssen fehlen; Dienstag 07.07/14.07 fehlen
  assert.ok(!days.includes('2026-07-01')); // Mi
  assert.ok(!days.includes('2026-07-07')); // Di
  assert.ok(days.includes('2026-07-03')); // Fr
  assert.ok(days.includes('2026-07-06')); // Mo
});

test('enumerateDays wirft bei Ende vor Start', () => {
  assert.throws(() => enumerateDays({ startDate: '2026-07-06', endDate: '2026-07-03' }));
});

function jrn(dep: string, arr: string): JourneyLite {
  return {
    date: '2026-07-03', direction: 'outbound', departure: dep, arrival: arr,
    durationMinutes: 60, changes: 0, minBufferMinutes: null, price: null, legs: [], products: [], signature: 's',
  };
}

test('matchesTimeWindow: earliest/latest departure + latest arrival', () => {
  const j = jrn('2026-07-03T17:30:00+02:00', '2026-07-03T21:30:00+02:00');
  assert.ok(matchesTimeWindow(j, { earliestDeparture: '17:00' }));
  assert.ok(!matchesTimeWindow(j, { earliestDeparture: '18:00' }));
  assert.ok(matchesTimeWindow(j, { latestDeparture: '18:00' }));
  assert.ok(!matchesTimeWindow(j, { latestDeparture: '17:00' }));
  assert.ok(matchesTimeWindow(j, { latestArrival: '22:00' }));
  assert.ok(!matchesTimeWindow(j, { latestArrival: '21:00' }));
  assert.ok(matchesTimeWindow(j, undefined));
});

test('windowStart setzt die earliestDeparture-Zeit', () => {
  const d = windowStart('2026-07-03', { earliestDeparture: '17:00' });
  assert.equal(timeOfDay(d.toISOString()), '17:00');
});
