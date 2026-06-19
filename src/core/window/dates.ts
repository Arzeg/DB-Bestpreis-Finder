// Reine Datums-/Zeitfenster-Logik. Keine I/O.

import type { DirectionWindow, JourneyLite, TimeWindow } from '../types.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const d = parseDate(s, 12);
  return !Number.isNaN(d.getTime()) && toIsoDate(d) === s;
}

/** Parst "YYYY-MM-DD" zu lokalem Date zur angegebenen Stunde (Default 12 Uhr). */
export function parseDate(s: string, hour = 12): Date {
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d, hour, 0, 0, 0);
}

export function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** ISO-Wochentag: 1=Mo … 7=So. */
export function isoWeekday(d: Date): number {
  const js = d.getDay(); // 0=So … 6=Sa
  return js === 0 ? 7 : js;
}

/**
 * Listet alle Tage im Fenster (inklusive Grenzen), gefiltert nach Wochentagen.
 * Gibt ISO-Datumsstrings in chronologischer Reihenfolge.
 */
export function enumerateDays(win: DirectionWindow): string[] {
  if (!isValidDate(win.startDate) || !isValidDate(win.endDate)) {
    throw new Error(`Ungültiges Datum im Fenster: ${win.startDate}..${win.endDate}`);
  }
  const start = parseDate(win.startDate, 12);
  const end = parseDate(win.endDate, 12);
  if (end.getTime() < start.getTime()) {
    throw new Error(`Fenster-Ende (${win.endDate}) liegt vor Start (${win.startDate}).`);
  }
  const allowed = win.weekdays && win.weekdays.length > 0 ? new Set(win.weekdays) : null;
  const out: string[] = [];
  const cur = new Date(start);
  while (cur.getTime() <= end.getTime()) {
    if (!allowed || allowed.has(isoWeekday(cur))) out.push(toIsoDate(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return out;
}

/** "HH:MM" (lokale Zeit) aus ISO-Zeitstempel; null wenn nicht parsebar. */
export function timeOfDay(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function leq(a: string, b: string): boolean {
  return a <= b; // "HH:MM" lexikografisch == chronologisch
}

/** Prüft, ob eine Verbindung in das Tageszeit-Fenster passt. */
export function matchesTimeWindow(j: JourneyLite, tw: TimeWindow | undefined): boolean {
  if (!tw) return true;
  const dep = timeOfDay(j.departure);
  const arr = timeOfDay(j.arrival);
  if (tw.earliestDeparture && (!dep || !leq(tw.earliestDeparture, dep))) return false;
  if (tw.latestDeparture && (!dep || !leq(dep, tw.latestDeparture))) return false;
  if (tw.latestArrival && (!arr || !leq(arr, tw.latestArrival))) return false;
  return true;
}

/** Basis-Date für einen bestprice-Call: Tag + Stunde (Default 0 Uhr → ganzer Tag). */
export function dayBase(dateStr: string, hour = 0): Date {
  return parseDate(dateStr, hour);
}

/**
 * Startzeit für den gezielten Fenster-Fallback: der frühest erlaubte
 * Abfahrtszeitpunkt des Tages (oder Tagesanfang, wenn kein earliestDeparture).
 */
export function windowStart(dateStr: string, tw: TimeWindow | undefined): Date {
  const d = parseDate(dateStr, 0);
  if (tw?.earliestDeparture) {
    const [h, m] = tw.earliestDeparture.split(':').map(Number) as [number, number];
    d.setHours(h, m, 0, 0);
  }
  return d;
}
