# Spike-Befunde (2026-06-19)

Wegwerf-Spike zur Verifikation der DB-API-Annahmen, bevor Core/CLI gebaut werden.
Verifiziert live gegen `db-vendo-client@6.10.x`, Profil `dbnav`, von einer echten
deutschen Residential-IP.

## 1. Akamai blockt Node hart — curl-Transport ist Pflicht
- Node `fetch`/undici (= `cross-fetch` auf Node) → **HTTP 403 "Access Denied"** bei
  jedem Versuch (Akamai edgesuite).
- System-`curl` mit identischen Headern/Body/IP → **HTTP 200** bei jedem Versuch
  (HTTP/1.1 und HTTP/2).
- Ursache: TLS-/HTTP-Fingerprint-Erkennung (Akamai Bot Manager). Nicht IP-, nicht
  Header-, nicht User-Agent-bedingt.
- **Lösung (bewiesen)**: `profile.request` von db-vendo-client durch curl-Backend
  ersetzen → `withCurlTransport(profile)` (umgesetzt in `src/core/db/transport.ts`). Library-Parsing
  und bestprice-Logik bleiben unberührt.
- Alternative: `node-libcurl` (gleicher Fingerprint, kein Prozess-Spawn).

## 2. bestprice liefert Preise (dbnav) ✅
- `journeys(from, to, { bestprice:true, results:10 })` → 10/10 Verbindungen mit
  numerischem Preis, als nach Preis sortiertes **Tagesraster** (im Test
  Abfahrten 05:36–09:36, 56,24–77,99 €).
- **Kein `refreshJourney` pro Verbindung nötig.** Request-Mathematik (~120 Calls
  für 12 Wochen × Do–Mo × 2 Richtungen) hält.

## 3. results steuerbar, aber kein laterRef bei bestprice
- `results` steuert die Anzahl. bestprice ist **preissortiert**, die billigsten N
  häufen sich tageszeitlich (im Test alle morgens).
- `res.laterRef` ist bei bestprice **false** → man kann nicht einfach "später am
  Tag" nachpaginieren.
- Folge: enges Spät-Fenster ("Do ab 17:00") braucht höheres `results` ODER einen
  gezielten Zweit-Call mit `departure` im Fenster (ohne bestprice).
  → **Multi-Slot-Fallback bestätigt nötig.**

## 4. Preistyp / Stornierbarkeit nicht verfügbar
- `journey.price = { amount, currency, hint:null, partialFare:false }` — kein
  Sparpreis/Flexpreis-Feld.
- `journey.tickets` beim dbnav-Profil degeneriert: `{ name:"from", priceObj:{...} }`.
- Folge: **Scoring-Faktor "Stornierbarkeit" fällt in v1.** bestprice-Ergebnisse
  sind faktisch günstigste (nicht-flexible) Tarife.

## Addendum (Review-getrieben, 2026-06-19)
- **E1 ✅**: `journeys()` OHNE bestprice, gezielt `departure: 17:00` → liefert Preise
  (5/5, echte Abendzüge 55–61 €). Der Spätfenster-Fallback funktioniert und gibt
  vergleichbare Preise → Scoring fürs Abend-Szenario tragfähig.
- **S2 ✅**: BahnCard-25-Rabatt wirkt: bestprice billigster Preis 74,99 € ohne Karte
  → 56,24 € mit BC25 (~25 %). `loyaltyCard` ändert den Preis real, nicht nur „kein Throw".

## API-Signatur (bestätigt)
```js
import { createClient } from 'db-vendo-client';
import { profile as dbnav } from 'db-vendo-client/p/dbnav/index.js';
import { data as loyaltyCards } from 'db-vendo-client/format/loyalty-cards.js';
// withCurlTransport: siehe src/core/db/transport.ts (Akamai-Workaround)

const client = createClient(withCurlTransport(dbnav), USER_AGENT);
await client.locations('Berlin Hbf', { results: 3 });   // → [{ id:'8011160', name, type, ... }]
await client.journeys(fromId, toId, {
  departure: new Date(...),
  bestprice: true,
  results: 10,
  firstClass: false,                                      // true → 1. Klasse
  loyaltyCard: { type: loyaltyCards.BAHNCARD, discount: 25, class: 2 },
});
```
