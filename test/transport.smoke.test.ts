// LIVE-Smoke-Guard: schützt vor stillem Bruch des curl-Transports bei
// db-vendo-client-Updates (Eng-Review A1). Macht echte API-Calls.
// Offline/CI überspringen mit: SKIP_LIVE=1 npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DbClient } from '../src/core/db/client.js';
import { dayBase } from '../src/core/window/dates.js';

const SKIP = process.env['SKIP_LIVE'] === '1';

// Datum ~2 Wochen in der Zukunft (relativ, damit der Test nicht „abläuft").
function futureDate(daysAhead: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

test('LIVE: curl-Transport löst Stationen auf und liefert bestprice-Preise', { skip: SKIP }, async () => {
  const client = new DbClient();
  const from = await client.resolveStation('Berlin Hbf');
  const to = await client.resolveStation('8000261'); // München Hbf als EVA-ID
  assert.equal(from.id, '8011160');
  assert.equal(to.id, '8000261');

  const date = futureDate(14);
  const journeys = await client.fetchBestprice(from.id, to.id, date, dayBase(date, 0), 'outbound', {
    travelClass: 2,
    bahncard: 'none',
    resultsPerCall: 5,
  });
  assert.ok(journeys.length > 0, 'sollte Verbindungen liefern');
  const withPrice = journeys.filter((j) => j.price && j.price.amount > 0);
  assert.ok(withPrice.length > 0, 'bestprice/dbnav sollte Preise liefern (sonst Lib/API-Drift!)');
});
