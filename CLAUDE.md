# CLAUDE.md — bahn-bestpreis-finder

Lokales CLI (TypeScript/Node) zum Finden der besten DB-Rundreise-Bestpreise über
einen flexiblen Zeitraum. Privates Tool, kein Server.

## Befehle
- `npm run build` — TS → `dist/`
- `npm test` — alle Tests (Live-Smoke macht echte API-Calls); offline:
  `SKIP_LIVE=1 npm test`
- `npm run typecheck` — `tsc --noEmit`
- Lauf: `node dist/cli/index.js <von> <nach> --out-start … --out-end …`

## Architektur (zwingend zweischichtig)
- `src/core/` — gesamte Logik, KENNT KEINE CLI. Später kommt evtl. eine
  MCP-Hülle um dieselbe Core. Keine CLI-Abhängigkeiten in core einführen.
  - `db/transport.ts` — **curl-Transport** (Override von `profile.request`).
  - `db/client.ts` — db-vendo-client-Wrapper (locations, bestprice, window).
  - `db/parse.ts` — Vendo-Journey → JourneyLite (rein).
  - `cache/cache.ts` — Datei-Cache nach Request-Fingerprint + Resume/TTL.
  - `ratelimit/limiter.ts` — Drosselung + Backoff + Circuit-Breaker.
  - `window/dates.ts` — Datums-/Wochentags-/Zeitfenster-Logik (rein).
  - `scoring/score.ts` — gewichtetes Scoring, feste Skalen (rein).
  - `pairing/pairing.ts` — Rundreise-Paare, Top-K-Kappung (rein).
  - `index.ts` — `BahnFinder` orchestriert alles.
- `src/cli/` — dünner Wrapper (commander, Ausgabe, Config-Datei).

## Kritische Projekt-Fakten
- **Akamai blockt Node-TLS (HTTP 403), curl kommt durch.** Deshalb der
  curl-Transport. `db-vendo-client` ist auf EXAKT `6.10.11` gepinnt, weil der
  Transport an Lib-Internals (`transformReq`, `lib/request.js`) hängt.
  `test/transport.smoke.test.ts` erkennt Bruch bei Updates — nach jedem
  db-vendo-client-Bump laufen lassen.
- **bestprice/dbnav liefert Preise, aber KEINEN Tariftyp/Stornierbarkeit.**
- bestprice ist preissortiert und liefert kein `laterRef` → enge Spät-Fenster
  brauchen den Fenster-Fallback (Nicht-bestprice `departure`-Call); der liefert
  ebenfalls Preise (verifiziert).
- Spike-Befunde stehen in `spike/FINDINGS.md`.

## Skill routing
Bei passender Anfrage die Skill via Skill-Tool aufrufen:
- Bugs/Fehler → /investigate
- Code-Review/Diff → /review
- Ship/PR → /ship
- Architektur/Plan → /autoplan oder /plan-eng-review
