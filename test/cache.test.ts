import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Cache, fingerprint, queryHash, type CallDescriptor } from '../src/core/cache/cache.js';
import type { JourneyLite } from '../src/core/types.js';

const baseDesc: CallDescriptor = {
  from: '8011160', to: '8000261', date: '2026-07-03', direction: 'outbound',
  mode: 'bestprice', resultsPerCall: 12, travelClass: 2, bahncard: '25',
};

function fakeJourneys(): JourneyLite[] {
  return [{
    date: '2026-07-03', direction: 'outbound', departure: null, arrival: null,
    durationMinutes: null, changes: 0, minBufferMinutes: null,
    price: { amount: 56.24, currency: 'EUR' }, legs: [], products: [], signature: 's1',
  }];
}

test('fingerprint unterscheidet BahnCard 25 vs 50', () => {
  assert.notEqual(fingerprint(baseDesc), fingerprint({ ...baseDesc, bahncard: '50' }));
});
test('fingerprint unterscheidet bestprice vs window', () => {
  assert.notEqual(fingerprint(baseDesc), fingerprint({ ...baseDesc, mode: 'window', departAt: '17:00' }));
});

test('set/get Round-Trip für Erfolg', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bp-cache-'));
  try {
    const c = new Cache({ dir });
    await c.init(queryHash({ a: 1 }));
    await c.set(baseDesc, 'success_results', fakeJourneys());
    const got = await c.get(baseDesc);
    assert.ok(got);
    assert.equal(got!.length, 1);
    assert.equal(got![0]!.price!.amount, 56.24);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('transiente/blocked Status werden NICHT gecacht', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bp-cache-'));
  try {
    const c = new Cache({ dir });
    await c.init(queryHash({ a: 1 }));
    await c.set(baseDesc, 'transient_failed', fakeJourneys());
    await c.set(baseDesc, 'blocked', fakeJourneys());
    assert.equal(await c.get(baseDesc), null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('neuer Run respektiert TTL (abgelaufen → Miss)', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bp-cache-'));
  try {
    const c1 = new Cache({ dir, ttlMs: 1 });
    await c1.init(queryHash({ q: 'A' }));
    await c1.set(baseDesc, 'success_results', fakeJourneys());
    await new Promise((r) => setTimeout(r, 5));
    // Neuer Run mit ANDEREM queryHash → kein Resume → TTL gilt → Miss
    const c2 = new Cache({ dir, ttlMs: 1 });
    await c2.init(queryHash({ q: 'B' }));
    assert.equal(await c2.get(baseDesc), null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Resume (gleicher queryHash) bedient auch abgelaufenen Cache', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bp-cache-'));
  try {
    const qh = queryHash({ q: 'SAME' });
    const c1 = new Cache({ dir, ttlMs: 1 });
    await c1.init(qh);
    await c1.set(baseDesc, 'success_results', fakeJourneys());
    await new Promise((r) => setTimeout(r, 5));
    const c2 = new Cache({ dir, ttlMs: 1 });
    await c2.init(qh); // gleicher Hash → Resume
    assert.equal(c2.resuming, true);
    const got = await c2.get(baseDesc);
    assert.ok(got, 'Resume sollte abgelaufenen Cache bedienen');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('fresh ignoriert vorhandenen Cache', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bp-cache-'));
  try {
    const c1 = new Cache({ dir });
    await c1.init(queryHash({ q: 'X' }));
    await c1.set(baseDesc, 'success_results', fakeJourneys());
    const fresh = new Cache({ dir, fresh: true });
    await fresh.init(queryHash({ q: 'X' }));
    assert.equal(await fresh.get(baseDesc), null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
