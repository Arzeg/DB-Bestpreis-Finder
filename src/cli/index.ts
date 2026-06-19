#!/usr/bin/env node
// CLI: dünner Wrapper um den Core. Argumente parsen, Stationen auflösen
// (mit Disambiguierung), Suche mit Fortschritt ausführen, Ergebnis ausgeben.

import { Command, InvalidArgumentError } from 'commander';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import {
  BahnFinder,
  AmbiguousStationError,
  BlockedError,
  CircuitBreakerError,
  CurlMissingError,
  NoStationError,
  DEFAULT_WEIGHTS,
  DEFAULT_SCALES,
  type BahnCardKind,
  type DirectionWindow,
  type SearchQuery,
  type StationRef,
  type TimeWindow,
  type TravelClass,
} from '../core/index.js';
import { loadConfig } from './config.js';
import { renderResult, progressLine } from './output.js';

const WEEKDAY_NAMES: Record<string, number> = {
  mo: 1, mon: 1, di: 2, die: 2, tue: 2, mi: 3, mit: 3, wed: 3,
  do: 4, don: 4, thu: 4, fr: 5, fre: 5, fri: 5, sa: 6, sam: 6, sat: 6,
  so: 7, son: 7, sun: 7,
};

function parseWeekdays(value: string): number[] {
  const out = new Set<number>();
  for (const tok of value.split(/[,\s]+/).filter(Boolean)) {
    const n = Number(tok);
    if (Number.isInteger(n) && n >= 1 && n <= 7) {
      out.add(n);
      continue;
    }
    const wd = WEEKDAY_NAMES[tok.toLowerCase()];
    if (!wd) throw new InvalidArgumentError(`Unbekannter Wochentag: "${tok}" (erlaubt: Mo–So oder 1–7).`);
    out.add(wd);
  }
  return [...out].sort();
}

function parseTime(value: string): string {
  if (!/^\d{1,2}:\d{2}$/.test(value)) throw new InvalidArgumentError(`Ungültige Uhrzeit "${value}" (HH:MM).`);
  const [h, m] = value.split(':').map(Number) as [number, number];
  if (h > 23 || m > 59) throw new InvalidArgumentError(`Uhrzeit außerhalb des Bereichs: "${value}".`);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function parseIntArg(name: string, min: number, max: number) {
  return (value: string): number => {
    const n = Number(value);
    if (!Number.isInteger(n) || n < min || n > max) {
      throw new InvalidArgumentError(`${name} muss eine ganze Zahl in [${min}, ${max}] sein.`);
    }
    return n;
  };
}

function parseFloatArg(name: string) {
  return (value: string): number => {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) throw new InvalidArgumentError(`${name} muss eine Zahl ≥ 0 sein.`);
    return n;
  };
}

function buildWindow(
  start: string | undefined,
  end: string | undefined,
  days: number[] | undefined,
  time: TimeWindow,
  label: string,
): DirectionWindow {
  if (!start || !end) throw new Error(`${label}: Start- und Enddatum erforderlich (--${label}-start/--${label}-end).`);
  const win: DirectionWindow = { startDate: start, endDate: end };
  if (days && days.length) win.weekdays = days;
  if (time.earliestDeparture || time.latestDeparture || time.latestArrival) win.time = time;
  return win;
}

async function resolveWithPrompt(
  finder: BahnFinder,
  query: string,
  label: string,
  autoYes: boolean,
): Promise<StationRef> {
  try {
    return await finder.resolveStation(query);
  } catch (err) {
    if (err instanceof AmbiguousStationError) {
      if (autoYes || !stdin.isTTY) {
        const first = err.candidates[0]!;
        process.stderr.write(`${label}: "${query}" mehrdeutig → wähle "${first.name}".\n`);
        return { id: first.id, name: first.name };
      }
      process.stdout.write(`\n${label}: "${query}" ist mehrdeutig:\n`);
      err.candidates.forEach((c, i) => process.stdout.write(`  ${i + 1}) ${c.name}  [ID ${c.id}]\n`));
      const rl = createInterface({ input: stdin, output: stdout });
      try {
        const ans = await rl.question(`Auswahl 1–${err.candidates.length}: `);
        const idx = Number(ans) - 1;
        const chosen = err.candidates[idx];
        if (!chosen) throw new Error('Ungültige Auswahl.');
        return { id: chosen.id, name: chosen.name };
      } finally {
        rl.close();
      }
    }
    throw err;
  }
}

function explainError(err: unknown): string {
  if (err instanceof CurlMissingError) {
    return (
      'Fehler: curl ist nicht installiert/nicht im PATH.\n' +
      'Dieses Tool braucht curl, weil die DB-API Node-Requests per Bot-Schutz blockt (curl kommt durch).\n' +
      'Installation: Linux: "sudo pacman -S curl" / "sudo apt install curl"  ·  macOS: vorinstalliert  ·  Windows: in Win10+ enthalten.'
    );
  }
  if (err instanceof BlockedError) {
    return (
      `Fehler: ${err.message}\n` +
      'Tipp: mit kleinerer Rate erneut versuchen (--rate 15) oder später. Geholtes liegt im Cache.'
    );
  }
  if (err instanceof CircuitBreakerError) {
    return `Abgebrochen: ${err.message}`;
  }
  if (err instanceof NoStationError) return `Fehler: ${err.message}`;
  if (err instanceof Error) return `Fehler: ${err.message}`;
  return `Unbekannter Fehler: ${String(err)}`;
}

async function main(): Promise<void> {
  const cfg = await loadConfig();
  const program = new Command();

  program
    .name('bahn-bestpreis')
    .description('Findet die beste DB-Bahnverbindung (Rundreise-Bestpreis) über einen flexiblen Zeitraum.')
    .argument('<von>', 'Startbahnhof (Freitext oder EVA-ID)')
    .argument('<nach>', 'Zielbahnhof (Freitext oder EVA-ID)')
    .requiredOption('--out-start <datum>', 'Hinfahrt: Fensterbeginn (YYYY-MM-DD)')
    .requiredOption('--out-end <datum>', 'Hinfahrt: Fensterende (YYYY-MM-DD)')
    .option('--out-days <liste>', 'Hinfahrt: Wochentage, z.B. "Do,Fr"', parseWeekdays)
    .option('--out-earliest <hhmm>', 'Hinfahrt: nicht vor … losfahren', parseTime)
    .option('--out-latest <hhmm>', 'Hinfahrt: nicht nach … losfahren', parseTime)
    .option('--out-arrive-by <hhmm>', 'Hinfahrt: spätestens … ankommen', parseTime)
    .option('--ret-start <datum>', 'Rückfahrt: Fensterbeginn (aktiviert Rundreise)')
    .option('--ret-end <datum>', 'Rückfahrt: Fensterende')
    .option('--ret-days <liste>', 'Rückfahrt: Wochentage', parseWeekdays)
    .option('--ret-earliest <hhmm>', 'Rückfahrt: nicht vor … losfahren', parseTime)
    .option('--ret-latest <hhmm>', 'Rückfahrt: nicht nach … losfahren', parseTime)
    .option('--ret-arrive-by <hhmm>', 'Rückfahrt: spätestens … ankommen', parseTime)
    .option('--class <1|2>', '1. oder 2. Klasse', parseIntArg('--class', 1, 2))
    .option('--bahncard <none|25|50>', 'BahnCard')
    .option('--min-transfer <min>', 'Mindest-Umstiegszeit in Minuten', parseIntArg('--min-transfer', 0, 120))
    .option('--max-changes <n>', 'Maximale Umstiege', parseIntArg('--max-changes', 0, 10))
    .option('--products <liste>', 'Erlaubte Verkehrsmittel (db-vendo product keys, kommagetrennt)')
    .option('--min-stay <naechte>', 'Mindest-Aufenthalt am Ziel (Nächte)', parseIntArg('--min-stay', 0, 60))
    .option('--max-stay <naechte>', 'Maximaler Aufenthalt am Ziel (Nächte)', parseIntArg('--max-stay', 0, 60))
    .option('--same-weekend', 'Hin und Rück müssen in dieselbe Kalenderwoche fallen')
    .option('--results <n>', 'Verbindungen pro API-Call', parseIntArg('--results', 1, 30))
    .option('--top <n>', 'Anzahl Top-Ergebnisse', parseIntArg('--top', 1, 50))
    .option('--rate <n>', 'Requests pro Minute (unter 60)', parseIntArg('--rate', 1, 59))
    .option('--weight-price <w>', 'Scoring-Gewicht Preis', parseFloatArg('--weight-price'))
    .option('--weight-duration <w>', 'Scoring-Gewicht Dauer', parseFloatArg('--weight-duration'))
    .option('--weight-changes <w>', 'Scoring-Gewicht Umstiege', parseFloatArg('--weight-changes'))
    .option('--weight-buffer <w>', 'Scoring-Gewicht Umstiegspuffer', parseFloatArg('--weight-buffer'))
    .option('--fresh', 'Cache ignorieren und frisch holen')
    .option('--json', 'Ergebnis als JSON ausgeben')
    .option('--verbose', 'Score-Breakdown anzeigen')
    .option('--yes', 'Bei mehrdeutigem Bahnhof automatisch den ersten Treffer wählen');

  program.parse();
  const opts = program.opts();
  const [von, nach] = program.args as [string, string];

  const bahncard = (opts['bahncard'] ?? cfg.bahncard ?? 'none') as BahnCardKind;
  if (!['none', '25', '50'].includes(bahncard)) {
    throw new Error(`Ungültige BahnCard "${bahncard}" (none|25|50).`);
  }
  const travelClass = (opts['class'] ?? cfg.travelClass ?? 2) as TravelClass;

  const outTime: TimeWindow = {};
  if (opts['outEarliest']) outTime.earliestDeparture = opts['outEarliest'];
  if (opts['outLatest']) outTime.latestDeparture = opts['outLatest'];
  if (opts['outArriveBy']) outTime.latestArrival = opts['outArriveBy'];

  const retTime: TimeWindow = {};
  if (opts['retEarliest']) retTime.earliestDeparture = opts['retEarliest'];
  if (opts['retLatest']) retTime.latestDeparture = opts['retLatest'];
  if (opts['retArriveBy']) retTime.latestArrival = opts['retArriveBy'];

  const outbound = buildWindow(opts['outStart'], opts['outEnd'], opts['outDays'], outTime, 'out');
  let ret: DirectionWindow | undefined;
  if (opts['retStart'] || opts['retEnd']) {
    ret = buildWindow(opts['retStart'], opts['retEnd'], opts['retDays'], retTime, 'ret');
  }

  const weights = {
    price: opts['weightPrice'] ?? cfg.weights?.price ?? DEFAULT_WEIGHTS.price,
    duration: opts['weightDuration'] ?? cfg.weights?.duration ?? DEFAULT_WEIGHTS.duration,
    changes: opts['weightChanges'] ?? cfg.weights?.changes ?? DEFAULT_WEIGHTS.changes,
    buffer: opts['weightBuffer'] ?? cfg.weights?.buffer ?? DEFAULT_WEIGHTS.buffer,
  };

  const query: SearchQuery = {
    origin: von,
    destination: nach,
    outbound,
    ...(ret ? { return: ret } : {}),
    travelClass,
    bahncard,
    weights,
    scales: DEFAULT_SCALES,
    minTransferMinutes: opts['minTransfer'] ?? cfg.minTransferMinutes ?? 10,
    ...(opts['maxChanges'] !== undefined ? { maxChanges: opts['maxChanges'] } : {}),
    ...(opts['products'] ? { allowedProducts: String(opts['products']).split(',').map((s) => s.trim()) } : {}),
    minStayNights: opts['minStay'] ?? 1,
    ...(opts['maxStay'] !== undefined ? { maxStayNights: opts['maxStay'] } : {}),
    sameWeekendOnly: opts['sameWeekend'] === true,
    resultsPerCall: opts['results'] ?? cfg.resultsPerCall ?? 12,
    topN: opts['top'] ?? cfg.topN ?? 10,
    ratePerMinute: opts['rate'] ?? cfg.ratePerMinute ?? 25,
    fresh: opts['fresh'] === true,
  };

  const controller = new AbortController();
  let aborted = false;
  const onSigint = () => {
    if (aborted) process.exit(130);
    aborted = true;
    controller.abort();
    process.stderr.write('\nAbbruch — bereits geholte Ergebnisse liegen im Cache. Neustart macht weiter.\n');
  };
  process.on('SIGINT', onSigint);

  const isTty = stdout.isTTY && !opts['json'];
  const finder = new BahnFinder({
    signal: controller.signal,
    onProgress: (e) => {
      if (isTty) stdout.write('\r' + progressLine(e));
    },
  });

  const origin = await resolveWithPrompt(finder, von, 'Start', opts['yes'] === true);
  const destination = await resolveWithPrompt(finder, nach, 'Ziel', opts['yes'] === true);

  if (isTty) stdout.write(`Suche ${origin.name} → ${destination.name} …\n`);
  const result = await finder.search(query, origin, destination);
  if (isTty) stdout.write('\r' + ' '.repeat(70) + '\r');

  if (opts['json']) {
    stdout.write(JSON.stringify(result, null, 2) + '\n');
  } else {
    stdout.write(renderResult(result, opts['verbose'] === true) + '\n');
  }
  process.off('SIGINT', onSigint);
}

main().catch((err) => {
  process.stderr.write('\n' + explainError(err) + '\n');
  process.exit(1);
});
