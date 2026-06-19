// Reine Umwandlung db-vendo-client-Journey → JourneyLite. Keine I/O, gut testbar.

import type { VendoJourney, VendoLeg } from 'db-vendo-client';
import type { Direction, JourneyLite, LegLite, Price } from '../types.js';

function legDeparture(leg: VendoLeg): string | null {
  return leg.plannedDeparture ?? leg.departure ?? null;
}
function legArrival(leg: VendoLeg): string | null {
  return leg.plannedArrival ?? leg.arrival ?? null;
}

/** Lokales ISO-Datum "YYYY-MM-DD" aus einem ISO-Zeitstempel. */
export function localDate(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  // Lokale Zeitzone des Rechners (DB-Zeiten sind in lokaler DE-Zeit gemeint).
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function minutesBetween(a: string | null, b: string | null): number | null {
  if (!a || !b) return null;
  const ta = new Date(a).getTime();
  const tb = new Date(b).getTime();
  if (Number.isNaN(ta) || Number.isNaN(tb)) return null;
  return Math.round((tb - ta) / 60000);
}

function parsePrice(p: VendoJourney['price']): Price | null {
  if (!p || typeof p.amount !== 'number' || !Number.isFinite(p.amount)) return null;
  return { amount: p.amount, currency: p.currency ?? 'EUR' };
}

function parseLeg(leg: VendoLeg): LegLite {
  const product = leg.line?.product ?? leg.line?.mode ?? null;
  return {
    origin: leg.origin?.name ?? '?',
    destination: leg.destination?.name ?? '?',
    departure: legDeparture(leg),
    arrival: legArrival(leg),
    line: leg.line?.name ?? null,
    product,
    walking: leg.walking === true,
  };
}

/**
 * Wandelt eine Vendo-Journey in die Lite-Form. `fallbackDate` wird verwendet,
 * wenn aus der Abfahrt kein Datum ableitbar ist (sollte selten sein).
 */
export function toJourneyLite(
  vj: VendoJourney,
  direction: Direction,
  fallbackDate: string,
): JourneyLite {
  const legs = (vj.legs ?? []).map(parseLeg);
  const rideLegs = legs.filter((l) => !l.walking);
  const first = legs[0];
  const last = legs[legs.length - 1];
  const departure = first ? first.departure : null;
  const arrival = last ? last.arrival : null;
  const durationMinutes = minutesBetween(departure, arrival);
  const changes = Math.max(0, rideLegs.length - 1);

  // Kleinster Umstiegspuffer: Lücke zwischen Ankunft eines Ride-Legs und
  // Abfahrt des nächsten Ride-Legs. null bei Direktverbindung.
  let minBuffer: number | null = null;
  for (let i = 0; i < rideLegs.length - 1; i++) {
    const cur = rideLegs[i];
    const next = rideLegs[i + 1];
    if (!cur || !next) continue;
    const gap = minutesBetween(cur.arrival, next.departure);
    if (gap === null) continue;
    minBuffer = minBuffer === null ? gap : Math.min(minBuffer, gap);
  }

  const products = [...new Set(rideLegs.map((l) => l.product).filter((p): p is string => !!p))];
  const date = localDate(departure) ?? fallbackDate;
  const firstLine = rideLegs[0]?.line ?? '';
  const signature = `${departure ?? '?'}|${arrival ?? '?'}|${firstLine}`;

  return {
    date,
    direction,
    departure,
    arrival,
    durationMinutes,
    changes,
    minBufferMinutes: minBuffer,
    price: parsePrice(vj.price),
    legs,
    products,
    signature,
  };
}
