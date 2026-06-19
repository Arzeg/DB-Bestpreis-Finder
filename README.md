# bahn-bestpreis-finder

Lokales CLI, das die beste DB-Bahnverbindung (Rundreise-Bestpreis) über einen
flexiblen Zeitraum findet. Du gibst Strecke, Datumsfenster, Wochentage und
Tageszeit-Wünsche an; das Tool fragt die DB-Tagesbestpreise ab, bewertet jede
Verbindung nach Preis/Dauer/Umstiegen/Umstiegspuffer und kombiniert die besten
Hin- und Rückfahrten zu einem gerankten Rundreise-Vorschlag.

Reines lokales Tool für den privaten Gebrauch. Kein Server, keine Anmeldung.

## Inhalt
- [Status](#status)
- [Voraussetzungen](#voraussetzungen)
- [Plattformen](#plattformen)
- [Setup](#setup)
- [Beispiele](#beispiele)
- [So sieht die Ausgabe aus](#so-sieht-die-ausgabe-aus)
- [Wichtige Optionen](#wichtige-optionen)
- [Scoring](#scoring)
- [Eigene Voreinstellungen (Config-Datei)](#eigene-voreinstellungen-config-datei)
- [Rate-Limiting, Cache und Resume](#rate-limiting-cache-und-resume)
- [Bekannte Grenzen](#bekannte-grenzen)
- [Architektur](#architektur)
- [Lizenz](#lizenz)

> Vollständige Befehls-Referenz mit jedem Flag, Beispielen und ID-Lookup:
> siehe [BEFEHLE.md](BEFEHLE.md).

## Status
- **Version:** 1.0.0 (funktionsfähig, im echten Einsatz getestet).
- **Getestet:** Scoring, Rundreise-Pairing, Datums-/Wochentags-/Zeitfenster-Logik,
  Cache/Resume und das Journey-Parsing per Unit-Tests; der curl-Transport zusätzlich
  per Live-Smoke-Test gegen die echte DB-API (`npm test`, offline mit `SKIP_LIVE=1`).
- **Entwickelt unter Linux**, läuft auch auf macOS und Windows 10/11 (siehe „Plattformen").
- **Noch nicht enthalten (bewusst):** CSV-Export (nur JSON), MCP-Server-Modus,
  Tariftyp/Stornierbarkeit (liefert die genutzte API nicht), Flexpreis-Vergleich.

## Voraussetzungen
- **Node.js** (LTS oder neuer).
- **curl** muss im PATH sein. Grund: die DB-API blockt den TLS-Fingerprint von
  Node (HTTP 403), lässt curl aber durch. Das Tool leitet alle Requests durch
  curl (siehe `spike/FINDINGS.md`). Linux: `sudo pacman -S curl` /
  `sudo apt install curl`. macOS/Windows 10+: vorinstalliert.

## Plattformen
Entwickelt und getestet unter Linux. **Läuft auch auf macOS und Windows 10/11**,
da es reines Node/TypeScript ist und `curl` auf allen dreien verfügbar ist
(Windows 10 ab Build 17063 bringt `curl.exe` mit). Kleine Unterschiede unter Windows:
- Die optionale Datum-Abkürzung `$(date -d '+11 weeks' +%F)` aus BEFEHLE.md ist
  Linux/macOS-Syntax. Unter Windows einfach das Datum direkt eintragen (oder die
  PowerShell-Variante `(Get-Date).AddDays(77).ToString('yyyy-MM-dd')`).
- Umgebungsvariable für Tests: PowerShell `$env:SKIP_LIVE=1; npm test`,
  cmd `set SKIP_LIVE=1 && npm test`.
- Für korrekte Umlaute/Symbole am besten Windows Terminal / PowerShell (UTF-8).

## Setup
```bash
npm install
npm run build      # kompiliert nach dist/
npm link           # optional: stellt den Befehl "bahn-bestpreis" global bereit
```
Ohne `npm link` startest du mit `node dist/cli/index.js …`.

## Beispiele
Rundreise Berlin→München, Hinfahrt freitagabends über mehrere Wochen,
Rückfahrt sonntags/montags, 2. Klasse mit BahnCard 25:
```bash
bahn-bestpreis "Berlin Hbf" "München Hbf" \
  --out-start 2026-07-03 --out-end 2026-08-31 --out-days Fr --out-earliest 16:00 \
  --ret-start 2026-07-05 --ret-end 2026-09-01 --ret-days So,Mo --ret-arrive-by 22:00 \
  --bahncard 25 --top 10 --verbose
```

Dein typisches „Donnerstagabend hin / Montag zurück" über drei Monate:
```bash
bahn-bestpreis "Köln Hbf" "Hamburg Hbf" \
  --out-start 2026-07-01 --out-end 2026-09-30 --out-days Do,Fr --out-earliest 17:00 \
  --ret-start 2026-07-01 --ret-end 2026-10-01 --ret-days So,Mo \
  --bahncard 25 --min-stay 2
```

Einfache Einzelfahrt-Suche (kein `--ret-*` → kein Pairing):
```bash
bahn-bestpreis "Berlin Hbf" "München Hbf" --out-start 2026-07-03 --out-end 2026-07-03
```

Ergebnis als JSON (für Weiterverarbeitung):
```bash
bahn-bestpreis "Berlin" "München" --out-start 2026-07-03 --out-end 2026-07-03 --json
```

Bahnhofs-IDs (EVA) zu einem Namen finden:
```bash
node dist/cli/find-id.js "Köln"      # listet alle Treffer mit ID
```

## So sieht die Ausgabe aus
Beispiel Berlin → München (Hin Fr, Rück So, 2. Klasse, ohne BahnCard):
```text
$ node dist/cli/index.js 8011160 8000261 \
    --out-start 2026-07-03 --out-end 2026-07-03 --out-days Fr \
    --ret-start 2026-07-05 --ret-end 2026-07-05 --ret-days So \
    --class 2 --min-stay 2 --max-stay 2 --max-changes 1 --top 3

8011160  ⇄  8000261

#1  Gesamt 145.98 EUR   Score ★0.694   Aufenthalt 2 Nächte
   HIN  Fr 03.07.  06:36–10:45     4h09    0 ICE           74.99 EUR direkt
   RÜCK So 05.07.  06:19–10:23     4h04    0 ICE           70.99 EUR direkt

#2  Gesamt 147.98 EUR   Score ★0.691   Aufenthalt 2 Nächte
   HIN  Fr 03.07.  06:36–10:45     4h09    0 ICE           74.99 EUR direkt
   RÜCK So 05.07.  05:17–09:23     4h06    0 ICE           72.99 EUR direkt

— 2 API-Calls (0 Fenster-Fallback), 0 aus Cache, 2 Tage geprüft, 0 übersprungen.
```
Mit `--verbose` kommt unter jeder Verbindung zusätzlich die Score-Aufschlüsselung
(`Preis 0.97→0.49 | Dauer … | Umst … | Puffer …`).

## Wichtige Optionen
| Flag | Bedeutung | Default |
|------|-----------|---------|
| `--out-start/--out-end` | Datumsfenster Hinfahrt (Pflicht) | — |
| `--out-days` | Wochentage Hin, z.B. `Do,Fr` oder `4,5` | alle |
| `--out-earliest/--out-latest` | Abfahrts-Range Hin: nicht vor / nicht nach … losfahren (HH:MM) | — |
| `--out-arrive-by` | spätestens … ankommen (Hin) | — |
| `--ret-earliest/--ret-latest` | Abfahrts-Range Rück (HH:MM) | — |
| `--ret-arrive-by` | spätestens … ankommen (Rück) | — |
| `--ret-start/--ret-end` | Datumsfenster Rückfahrt (aktiviert Rundreise) | — |
| `--class` | 1 oder 2 | 2 |
| `--bahncard` | none / 25 / 50 | none |
| `--min-transfer` | Mindest-Umstiegszeit (min) | 10 |
| `--max-changes` | maximale Umstiege | ohne Limit |
| `--products` | erlaubte Verkehrsmittel (db-vendo keys, z.B. `nationalExpress,national`) | alle |
| `--min-stay` | Mindest-Aufenthalt am Ziel in Nächten | 1 |
| `--max-stay` | maximaler Aufenthalt am Ziel in Nächten (z.B. 4 für Do→Mo) | ohne Limit |
| `--same-weekend` | Hin & Rück müssen in dieselbe Kalenderwoche fallen | aus |
| `--top` | Anzahl Top-Ergebnisse | 10 |
| `--rate` | Requests pro Minute (unter 60) | 25 |
| `--fresh` | Cache ignorieren, frisch holen | aus |
| `--verbose` | Score-Aufschlüsselung anzeigen | aus |
| `--json` | Ergebnis als JSON | aus |
| `--yes` | bei mehrdeutigem Bahnhof ersten Treffer wählen | aus |

## Scoring
Wie der Score zustande kommt: Jede Verbindung bekommt einen Score in `[0,1]` (höher = besser) aus vier
normalisierten Faktoren mit Gewichten. Standard-Sortierung ist nach Score;
Preis ist der dominante Faktor.

| Faktor | Score 1.0 (best) | Score 0.0 (schlecht) | Default-Gewicht |
|--------|------------------|----------------------|-----------------|
| Preis | 0 € | ≥ 200 € | 0.50 |
| Dauer | 0 min | ≥ 600 min (10 h) | 0.30 |
| Umstiege | 0 | ≥ 4 | 0.15 |
| Umstiegspuffer | ≥ 30 min (oder direkt) | ≤ Mindest-Umstiegszeit | 0.05 |

Die Skalen sind **fest** (kein Min-Max über die Ergebnismenge), damit Scores
zwischen verschiedenen Suchen vergleichbar bleiben. Gewichte anpassen:
```bash
--weight-price 0.6 --weight-duration 0.2 --weight-changes 0.15 --weight-buffer 0.05
```
Die Gewichte geben die **relative** Wichtigkeit an: `0` = Faktor wird ignoriert,
größer = wichtiger. Nur das Verhältnis zählt (intern normiert, Summe muss nicht 1
sein) — `2,1,1,0` ergibt dasselbe Ranking wie `1, 0.5, 0.5, 0`.

**Zeitfenster** (`--out-earliest/--out-latest`, `--ret-earliest/--ret-latest`)
filtern die **Abfahrtszeit am Startort** der jeweiligen Fahrt. Für eine
**Ankunftszeit**-Grenze stattdessen `--out-arrive-by` / `--ret-arrive-by` nutzen.

## Eigene Voreinstellungen (Config-Datei)
Damit du Klasse/BahnCard/Rate nicht jedes Mal tippst, lege
`~/.config/bahn-bestpreis` (oder `…/bahn-bestpreis.json`) an:
```json
{
  "travelClass": 2,
  "bahncard": "25",
  "minTransferMinutes": 12,
  "ratePerMinute": 25,
  "topN": 10
}
```
CLI-Flags überschreiben die Datei.

## Rate-Limiting, Cache und Resume
- Die DB-API limitiert auf 60 Requests/Minute pro IP und blockt aggressiv.
  Default ist daher konservativ ~25/min mit Jitter; bei wiederholtem Block
  bricht die Suche sauber ab.
- Geholte Tagesergebnisse werden auf Platte gecacht
  (`~/.cache/bahn-bestpreis/`, TTL 6 h). Eine Wiederholung derselben Suche
  kommt ohne API-Calls aus.
- **Resume**: Bricht die Suche ab (Strg+C, Block, Fehler), liegt das bereits
  Geholte im Cache. Ein erneuter Start derselben Suche macht dort weiter,
  statt von vorn — unabhängig von der TTL.

## Bekannte Grenzen
- **Tariftyp/Stornierbarkeit** werden vom dbnav-Bestpreis-Endpoint nicht
  geliefert; Bestpreis-Ergebnisse sind faktisch die günstigsten (Sparpreis-)
  Tarife. Kein Flexpreis-Vergleich in v1.
- CSV-Export und ein MCP-Server-Modus sind bewusst auf später verschoben.

## Architektur
Zweischichtig: `src/core/` enthält die gesamte Logik (DB-Anbindung mit
curl-Transport, Cache, Rate-Limiter, Zeitraum-Iteration, Scoring, Pairing) und
kennt keine CLI-Details. `src/cli/` ist ein dünner Wrapper (Argumente,
Terminal-Ausgabe). So kann später eine MCP-Hülle um dieselbe Core gesetzt
werden. Tests: `npm test` (Live-Smoke gegen die echte API; offline mit
`SKIP_LIVE=1 npm test` überspringen).

DB-Daten kommen über die Library
[`db-vendo-client`](https://github.com/public-transport/db-vendo-client)
(Profil `dbnav`). Inoffiziell — keine Garantie, dass die DB-APIs stabil bleiben.

## Lizenz
[MIT](LICENSE). Privates Hobby-Projekt, ohne Gewähr und ohne Affiliation mit der
Deutschen Bahn. Nutzung der DB-APIs auf eigene Verantwortung (Rate-Limits beachten).
