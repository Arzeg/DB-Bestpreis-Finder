# Befehls-Übersicht — bahn-bestpreis-finder

Du steuerst alles über **einen vollständigen Befehl** und drehst jeden Flag selbst.
Unten: die Vorlage, fertige Komplettbefehle zum Kopieren, und eine Referenz, die
jeden Flag einzeln erklärt.

## 1. Vorbereitung (einmalig bzw. nach Code-Änderung)
```bash
cd /pfad/zu/bahn-bestpreis-finder   # dorthin, wo du das Repo geklont/abgelegt hast
npm run build        # nur nötig, wenn am Code etwas geändert wurde
```
Danach läufst du jeden Befehl aus diesem Verzeichnis mit `node dist/cli/index.js …`.

## 2. Feste Bahnhofs-IDs
| Ort | ID |
|-----|-----|
| Arnsberg (Westf) | `8000605` |
| Dortmund Hbf | `8000080` |
| Offenburg | `8000290` |

Reihenfolge im Befehl: **`<von-ID> <ziel-ID>`**. Die Rückrichtung (Ziel → Start)
sucht das Tool automatisch mit, sobald `--ret-start/--ret-end` gesetzt sind.

### IDs für beliebige Bahnhöfe selbst finden
```bash
node dist/cli/find-id.js "Köln"
```
listet alle Treffer mit ID, z.B.:
```
  8000207  Köln Hbf
  8003368  Köln Messe/Deutz
  8003330  Köln/Bonn Flughafen
```
Die Zahl links ist die ID. Du kannst sie wie deine drei festen IDs im Suchbefehl
verwenden. (Alternativ geht im Suchbefehl auch direkt der Freitext, z.B.
`"Köln Hbf"` statt `8000207` — bei mehreren Treffern fragt das Tool nach und zeigt
die IDs dann ebenfalls an.)

## 3. Die Vorlage (alle Flags, jede Zeile einzeln editierbar)
`\` am Zeilenende = „Befehl geht in der nächsten Zeile weiter". Datum-Format `JJJJ-MM-TT`.
```bash
node dist/cli/index.js <VON-ID> <ZIEL-ID> \
  --out-start 2026-06-19 --out-end 2026-09-04 \
  --out-days Do,Fr \
  --out-earliest 08:00 --out-latest 19:00 \
  --ret-start 2026-06-19 --ret-end 2026-09-04 \
  --ret-days So,Mo \
  --ret-earliest 08:00 --ret-latest 19:00 \
  --bahncard 50 --class 2 \
  --min-stay 2 --max-stay 4 \
  --max-changes 2 \
  --top 10 --rate 30 \
  --verbose
```

## 4. Fertige Komplettbefehle (kopieren, Datum/Flags anpassen)

### Arnsberg (Westf) ⇄ Offenburg
Hin Do/Fr (Abfahrt 08–19 Uhr), zurück So/Mo (Abfahrt 08–19 Uhr), 2–4 Nächte, max. 2 Umstiege:
```bash
node dist/cli/index.js 8000605 8000290 \
  --out-start 2026-06-19 --out-end 2026-09-04 \
  --out-days Do,Fr \
  --out-earliest 08:00 --out-latest 19:00 \
  --ret-start 2026-06-19 --ret-end 2026-09-04 \
  --ret-days So,Mo \
  --ret-earliest 08:00 --ret-latest 19:00 \
  --bahncard 50 --class 2 \
  --min-stay 2 --max-stay 4 \
  --max-changes 2 \
  --top 10 --rate 30 \
  --verbose
```

### Dortmund Hbf ⇄ Offenburg
Hin Mi/Do/Fr (Abfahrt 14–20 Uhr), zurück So/Mo (Abfahrt 08–13 Uhr), preisbetont, max. 1 Umstieg:
```bash
node dist/cli/index.js 8000080 8000290 \
  --out-start 2026-06-19 --out-end 2026-09-04 \
  --out-days Mi,Do,Fr \
  --out-earliest 14:00 --out-latest 20:00 \
  --ret-start 2026-06-19 --ret-end 2026-09-04 \
  --ret-days So,Mo \
  --ret-earliest 08:00 --ret-latest 13:00 \
  --bahncard 50 --class 2 \
  --min-stay 2 --max-stay 5 \
  --max-changes 1 \
  --weight-price 1 --weight-duration 0.3 --weight-changes 0.2 --weight-buffer 0 \
  --top 15
```

## 5. Jeder Flag einzeln erklärt
| Flag | Bedeutung | Beispielwerte / Hinweis |
|------|-----------|--------------------------|
| `<VON-ID> <ZIEL-ID>` | Start- und Ziel-Bahnhof (Positionsargumente) | `8000605 8000290` (siehe ID-Tabelle) |
| `--out-start` / `--out-end` | Datumsfenster **Hinfahrt** | `2026-06-19` … `2026-09-04` |
| `--out-days` | erlaubte Wochentage Hinfahrt | `Do,Fr` · `Mi,Do,Fr` · auch `1`–`7` (Mo–So) |
| `--out-earliest` / `--out-latest` | Abfahrts-Range Hin (nicht vor / nicht nach … los) | `08:00` / `19:00` — weglassen = alle Uhrzeiten |
| `--out-arrive-by` | späteste **Ankunft** Hinfahrt | `14:00` |
| `--ret-start` / `--ret-end` | Datumsfenster **Rückfahrt** (aktiviert die Rundreise) | meist gleicher Zeitraum wie Hin |
| `--ret-days` | erlaubte Wochentage Rückfahrt | `So,Mo` · `Sa,So,Mo` |
| `--ret-earliest` / `--ret-latest` | Abfahrts-Range Rück | `08:00` / `13:00` |
| `--ret-arrive-by` | späteste **Ankunft** Rückfahrt | `20:00` |
| `--class` | 1. oder 2. Klasse | `2` |
| `--bahncard` | BahnCard | `none` · `25` · `50` |
| `--min-stay` | **mindestens** so viele Nächte am Ziel | `2` |
| `--max-stay` | **höchstens** so viele Nächte (Do→Mo = 4) | `4` · `5` |
| `--max-changes` | höchstens so viele Umstiege | `1` · `2` · weglassen = egal |
| `--min-transfer` | Mindest-Umstiegszeit in Minuten | `10` (Default) |
| `--products` | nur diese Verkehrsmittel (db-vendo keys) | `nationalExpress,national` (ICE/IC) |
| `--same-weekend` | Hin & Rück müssen in dieselbe Kalenderwoche | (Schalter, ohne Wert) |
| `--top` | Anzahl Ergebnisse | `10` · `20` |
| `--rate` | Anfragen pro Minute (unter 60) | `30` · bei Block `15` |
| `--weight-price` | Gewicht Preis (0=egal) | `0.5` Default · `1` = Preis dominiert |
| `--weight-duration` | Gewicht Reisedauer | `0.3` Default |
| `--weight-changes` | Gewicht Anzahl Umstiege | `0.15` Default |
| `--weight-buffer` | Gewicht Umstiegspuffer (knappe Umstiege schlechter) | `0.05` Default |
| `--fresh` | Cache ignorieren, alles neu holen | (Schalter) |
| `--json` | Ausgabe als JSON statt Tabelle | (Schalter) |
| `--verbose` | Score-Aufschlüsselung anzeigen | (Schalter) |
| `--yes` | bei mehrdeutigem Bahnhof ersten Treffer wählen | (nur bei Freitext nötig; mit IDs egal) |

### Zeitfenster: Abfahrt oder Ankunft? (wichtig)
`--out-earliest` / `--out-latest` / `--ret-earliest` / `--ret-latest` filtern immer
die **Abfahrtszeit am jeweiligen Startort** der Fahrt — NICHT die Ankunft.
- `--out-latest 20:00` → Hinfahrt **fährt spätestens 20:00 in Arnsberg ab**.
- `--ret-latest 17:00` → Rückfahrt **fährt spätestens 17:00 in Offenburg ab**
  (NICHT „17:00 in Arnsberg an").
- `--ret-earliest 07:00` → Rückfahrt fährt frühestens 07:00 in Offenburg ab.

Willst du stattdessen eine **Ankunftszeit** begrenzen, nimm `--out-arrive-by` /
`--ret-arrive-by`:
- `--ret-arrive-by 17:00` → du bist spätestens 17:00 zu Hause (in Arnsberg) angekommen.
Beides kombinierbar, z.B. Rück: ab 07:00 los UND bis 17:00 daheim:
`--ret-earliest 07:00 --ret-arrive-by 17:00`.

### Gewichte verstehen (`--weight-*`)
Die vier Gewichte sagen, **wie wichtig dir jeder Faktor relativ zu den anderen ist**.
- `0` = Faktor wird **gar nicht** berücksichtigt.
- Größer = wichtiger. Es zählt nur das **Verhältnis** untereinander, nicht der
  absolute Wert (intern normiert). `1,0` ist also keine Obergrenze — `2,1,1,0` ergibt
  dieselbe Sortierung wie `1, 0.5, 0.5, 0`.
- Default ist `--weight-price 0.5 --weight-duration 0.3 --weight-changes 0.15 --weight-buffer 0.05`
  (preisbetont, Dauer/Umstiege fließen mit ein).

Drei Beispiele:
1. **Nur Preis zählt:** `--weight-price 1 --weight-duration 0 --weight-changes 0 --weight-buffer 0`
   (dann mit `--max-changes 1`/`2` kombinieren, sonst landen 13h-Nachtbus-Verbindungen mit vielen Umstiegen oben).
2. **Preis und kurze Fahrt gleich wichtig, Rest egal:** `--weight-price 1 --weight-duration 1 --weight-changes 0 --weight-buffer 0`
3. **Umstiege vermeiden ist mir am wichtigsten:** `--weight-changes 2 --weight-price 1 --weight-duration 1 --weight-buffer 0`

## 6. Datum bequem einsetzen (statt von Hand tippen)
Du willst meist „heute bis +2,5 Monate". Statt das Datum zu suchen, kannst du es im
Befehl direkt berechnen lassen (GNU date):
```bash
node dist/cli/index.js 8000605 8000290 \
  --out-start "$(date +%F)" --out-end "$(date -d '+11 weeks' +%F)" \
  --out-days Do,Fr --out-earliest 08:00 --out-latest 19:00 \
  --ret-start "$(date +%F)" --ret-end "$(date -d '+11 weeks' +%F)" \
  --ret-days So,Mo --ret-earliest 08:00 --ret-latest 19:00 \
  --bahncard 50 --class 2 --min-stay 2 --max-stay 4 --max-changes 2 --top 10 --verbose
```
`$(date +%F)` = heute, `$(date -d '+11 weeks' +%F)` = in 11 Wochen. Zahl anpassbar.
Das ist optional — feste Daten gehen genauso.

## 7. Optionale Voreinstellungen (Config-Datei)
In `~/.config/bahn-bestpreis` stehen Defaults (aktuell BahnCard 50, 2. Klasse,
Rate 30, Top 10). Sie greifen, wenn du den jeweiligen Flag **weglässt**; ein
explizit gesetzter Flag im Befehl gewinnt immer. In den Beispielen oben sind sie
trotzdem ausgeschrieben, damit nichts „versteckt" ist. Willst du gar keine
versteckten Defaults, lösch die Datei: `rm ~/.config/bahn-bestpreis`.

## 8. Gut zu wissen
- **Laufzeit:** volle 2,5-Monats-Suche ≈ 110 Anfragen → 3–4 Minuten. Fortschritt
  wird angezeigt. Strg+C ist sicher (Cache hält alles, Neustart macht weiter).
- **Cache:** gleiche Suche nochmal = sofort, 6 h gültig. Andere Gewichte/`--top`/
  `--max-changes` ändern KEINE Anfragen (nur Sortierung/Filter) → instant aus Cache.
- **Enge Uhrzeit-Fenster:** lösen beim ersten Lauf zusätzliche „Fenster-Fallback"-
  Anfragen aus (das Tool holt gezielt Verbindungen in deinem Zeitfenster nach).
  Danach gecacht.
- **curl** muss installiert sein (ist es bei dir).
- Bei „blocked": kurz warten, mit kleinerer Rate erneut (`--rate 15`).
