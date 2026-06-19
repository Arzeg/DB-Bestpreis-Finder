// Terminal-Ausgabe: Tabellen, Score-Breakdown, Fortschritt. Reine Formatierung.

import { timeOfDay } from '../core/window/dates.js';
import type {
  JourneyLite,
  RoundTripPair,
  ScoredJourney,
  ScoreBreakdown,
  SearchResult,
} from '../core/index.js';

const WEEKDAY = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

function fmtDate(d: string): string {
  const dt = new Date(`${d}T12:00:00`);
  return `${WEEKDAY[dt.getDay()]} ${d.slice(8, 10)}.${d.slice(5, 7)}.`;
}

function fmtDuration(min: number | null): string {
  if (min === null) return '—';
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${h}h${String(m).padStart(2, '0')}`;
}

function fmtPrice(j: JourneyLite): string {
  return j.price ? `${j.price.amount.toFixed(2)} ${j.price.currency}` : '—';
}

function fmtProducts(j: JourneyLite): string {
  const map: Record<string, string> = {
    nationalExpress: 'ICE',
    national: 'IC',
    regionalExpress: 'RE',
    regionalExp: 'RE',
    regional: 'RB',
    suburban: 'S',
    bus: 'Bus',
    tram: 'Tram',
    subway: 'U',
  };
  const set = [...new Set(j.products.map((p) => map[p] ?? p))];
  return set.length ? set.join('/') : '—';
}

function pad(s: string, n: number): string {
  return s.length >= n ? s : s + ' '.repeat(n - s.length);
}
function padL(s: string, n: number): string {
  return s.length >= n ? s : ' '.repeat(n - s.length) + s;
}

function legLine(j: JourneyLite): string {
  const dep = timeOfDay(j.departure) ?? '--:--';
  const arr = timeOfDay(j.arrival) ?? '--:--';
  const buf = j.minBufferMinutes === null ? 'direkt' : `min.Puffer ${j.minBufferMinutes}m`;
  return [
    pad(fmtDate(j.date), 10),
    pad(`${dep}–${arr}`, 13),
    padL(fmtDuration(j.durationMinutes), 6),
    padL(String(j.changes), 4),
    pad(fmtProducts(j), 10),
    padL(fmtPrice(j), 12),
    pad(buf, 14),
  ].join(' ');
}

function header(): string {
  return [
    pad('Datum', 10),
    pad('Ab–An', 13),
    padL('Dauer', 6),
    padL('Um', 4),
    pad('Zug', 10),
    padL('Preis', 12),
    pad('Umstieg', 14),
  ].join(' ');
}

export function breakdownLine(b: ScoreBreakdown): string {
  const f = (label: string, x: { score: number; contribution: number }) =>
    `${label} ${x.score.toFixed(2)}→${x.contribution.toFixed(2)}`;
  return `    Score ${b.total.toFixed(3)}  [${f('Preis', b.price)} | ${f('Dauer', b.duration)} | ${f(
    'Umst',
    b.changes,
  )} | ${f('Puffer', b.buffer)}]`;
}

function renderOneWay(list: ScoredJourney[], verbose: boolean): string {
  const lines = [header()];
  list.forEach((s, i) => {
    lines.push(`${padL(String(i + 1), 2)}. ${legLine(s.journey)}  ★${s.breakdown.total.toFixed(3)}`);
    if (verbose) lines.push(breakdownLine(s.breakdown));
  });
  return lines.join('\n');
}

function renderPairs(pairs: RoundTripPair[], verbose: boolean): string {
  const lines: string[] = [];
  pairs.forEach((p, i) => {
    const total = p.totalPrice ? `${p.totalPrice.amount.toFixed(2)} ${p.totalPrice.currency}` : '—';
    lines.push(
      `\n#${i + 1}  Gesamt ${total}   Score ★${p.totalScore.toFixed(3)}   Aufenthalt ${p.stayNights} Nächte`,
    );
    lines.push(`   HIN  ${legLine(p.outbound.journey)}`);
    if (verbose) lines.push('   ' + breakdownLine(p.outbound.breakdown).trim());
    lines.push(`   RÜCK ${legLine(p.return.journey)}`);
    if (verbose) lines.push('   ' + breakdownLine(p.return.breakdown).trim());
  });
  return lines.join('\n');
}

export function renderResult(res: SearchResult, verbose: boolean): string {
  const out: string[] = [];
  out.push('');
  out.push(`${res.origin.name}  ⇄  ${res.destination.name}`);
  out.push('');

  if (res.kind === 'one-way' && res.oneWay) {
    if (res.oneWay.outbound.length === 0) out.push('Keine Verbindungen gefunden.');
    else out.push(renderOneWay(res.oneWay.outbound, verbose));
  } else if (res.kind === 'round-trip' && res.pairs) {
    if (res.pairs.length === 0) out.push('Keine Rundreise-Paare gefunden.');
    else out.push(renderPairs(res.pairs, verbose));
  }

  out.push('');
  const s = res.stats;
  out.push(
    `— ${s.apiCalls} API-Calls (${s.fallbackCalls} Fenster-Fallback), ${s.cacheHits} aus Cache, ` +
      `${s.daysOutbound + s.daysReturn} Tage geprüft, ${s.blockedDays} übersprungen.`,
  );
  for (const w of res.warnings) out.push(`⚠ ${w}`);
  return out.join('\n');
}

/** Fortschrittszeile (überschreibt sich selbst im TTY). */
export function progressLine(e: {
  direction: string;
  dayIndex: number;
  dayCount: number;
  apiCalls: number;
  cacheHits: number;
  fromCache: boolean;
  usedFallback: boolean;
  ratePerMinute: number;
}): string {
  const dir = e.direction === 'outbound' ? 'Hin ' : 'Rück';
  const src = e.fromCache ? 'cache' : `~${e.ratePerMinute}/min`;
  const fb = e.usedFallback ? ' +fb' : '';
  return `  ${dir} Tag ${e.dayIndex}/${e.dayCount} · ${e.apiCalls} Calls · ${e.cacheHits} cache · ${src}${fb}   `;
}
