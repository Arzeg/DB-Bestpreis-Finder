// Kern-Typen. Bewusst CLI-frei — der Core kennt keine Terminal-/Argument-Details.

export type TravelClass = 1 | 2;
export type BahnCardKind = 'none' | '25' | '50';
export type Direction = 'outbound' | 'return';

/** Ein aufgelöster Bahnhof (aus locations()). */
export interface StationRef {
  id: string;
  name: string;
}

/** Tageszeit-Fenster als "HH:MM" (lokale Zeit). Beide Grenzen optional. */
export interface TimeWindow {
  /** nicht vor dieser Abfahrtszeit los */
  earliestDeparture?: string;
  /** nicht nach dieser Abfahrtszeit los */
  latestDeparture?: string;
  /** nicht nach dieser Ankunftszeit an */
  latestArrival?: string;
}

/** Reisefenster für eine Richtung: Datumsbereich + Wochentage + Tageszeit. */
export interface DirectionWindow {
  /** ISO-Datum "YYYY-MM-DD" (inklusive). */
  startDate: string;
  /** ISO-Datum "YYYY-MM-DD" (inklusive). */
  endDate: string;
  /** Erlaubte Wochentage: 1=Mo … 7=So. Leer/undefined = alle. */
  weekdays?: number[];
  time?: TimeWindow;
}

/** Gewichte fürs Scoring. Werden vor Anwendung normalisiert (Summe ≠ 1 ist ok). */
export interface ScoringWeights {
  price: number;
  duration: number;
  changes: number;
  buffer: number;
}

/** Feste Normalisierungs-Skalen (kein Min-Max → suchübergreifend vergleichbar). */
export interface ScoringScales {
  /** Preis (EUR) der auf Score 0 abbildet; 0€ → 1.0. */
  priceScale: number;
  /** Reisedauer (Minuten) die auf Score 0 abbildet. */
  durationScale: number;
  /** Anzahl Umstiege die auf Score 0 abbildet. */
  changesScale: number;
  /** Umstiegspuffer (Minuten) ab dem der Puffer-Score 1.0 erreicht. */
  comfortBufferMin: number;
}

export interface SortableQuery {
  /** Mindest-Umstiegszeit in Minuten; knappere Umstiege gelten als Risiko. */
  minTransferMinutes: number;
  /** Maximale Umstiege (optional). */
  maxChanges?: number;
  /** Erlaubte Verkehrsmittel (db-vendo-client product-keys); undefined = alle. */
  allowedProducts?: string[];
}

/** Vollständige Suchanfrage an den Core. */
export interface SearchQuery extends SortableQuery {
  origin: string;
  destination: string;
  outbound: DirectionWindow;
  /** Optional. Fehlt → reine Einzelfahrt-Suche (kein Pairing). */
  return?: DirectionWindow;
  travelClass: TravelClass;
  bahncard: BahnCardKind;
  weights: ScoringWeights;
  scales: ScoringScales;
  /** Mindest-Aufenthalt am Ziel in Nächten (Pairing). Default 1. */
  minStayNights: number;
  /** Maximaler Aufenthalt am Ziel in Nächten (Pairing). undefined = kein Limit. */
  maxStayNights?: number;
  /** Pairing nur innerhalb desselben Wochenendes? Default false. */
  sameWeekendOnly: boolean;
  /** Wie viele Ergebnisse pro API-Call anfordern. */
  resultsPerCall: number;
  /** Ziel-Anzahl Top-Ergebnisse in der Ausgabe. */
  topN: number;
  /** Requests pro Minute (unter 60 bleiben; Default konservativ). */
  ratePerMinute: number;
  /** Cache komplett ignorieren und frisch holen. */
  fresh: boolean;
}

/** Ein einzelnes Teilstück einer Verbindung. */
export interface LegLite {
  origin: string;
  destination: string;
  departure: string | null; // ISO
  arrival: string | null; // ISO
  /** Linienname/Produkt, z.B. "ICE 599" oder "RE 1". */
  line: string | null;
  /** Produkt-Kategorie (db-vendo-client mode/product), z.B. "nationalExpress". */
  product: string | null;
  walking: boolean;
}

export interface Price {
  amount: number;
  currency: string;
}

/** Eine geparste Verbindung in der vom Core genutzten Lite-Form. */
export interface JourneyLite {
  date: string; // "YYYY-MM-DD" des Abfahrtstages
  direction: Direction;
  departure: string | null; // ISO
  arrival: string | null; // ISO
  durationMinutes: number | null;
  changes: number;
  /** Kleinster Umstiegspuffer in Minuten; null bei Direktverbindung. */
  minBufferMinutes: number | null;
  price: Price | null;
  legs: LegLite[];
  /** Produkt-Kategorien, die in dieser Verbindung vorkommen. */
  products: string[];
  /** Stabiler Schlüssel zur Deduplizierung (ab/an/erste Linie). */
  signature: string;
}

/** Score-Aufschlüsselung pro Faktor (für --verbose). */
export interface ScoreFactor {
  /** Roher Wert (Preis €, Dauer min, Umstiege, Puffer min). */
  raw: number | null;
  /** Normalisierter Score 0..1 (1 = best). */
  score: number;
  weight: number;
  /** Beitrag zum Gesamtscore = score * normalizedWeight. */
  contribution: number;
}

export interface ScoreBreakdown {
  price: ScoreFactor;
  duration: ScoreFactor;
  changes: ScoreFactor;
  buffer: ScoreFactor;
  /** Gesamtscore 0..1 (gewichtetes Mittel). */
  total: number;
}

export interface ScoredJourney {
  journey: JourneyLite;
  breakdown: ScoreBreakdown;
}

/** Zustand eines Fetch-Versuchs für (Tag, Richtung). */
export type FetchStatus =
  | 'success_results'
  | 'success_empty'
  | 'transient_failed'
  | 'blocked'
  | 'malformed';

/** Ergebnis eines (Tag, Richtung)-Fetches. */
export interface DayResult {
  date: string;
  direction: Direction;
  status: FetchStatus;
  journeys: JourneyLite[];
  /** Wurde der gezielte Fenster-Fallback (Nicht-bestprice) benutzt? */
  usedWindowFallback: boolean;
}

/** Eine gerankte Rundreise (Hin × Rück). */
export interface RoundTripPair {
  outbound: ScoredJourney;
  return: ScoredJourney;
  totalPrice: Price | null;
  /** Mittel der beiden Einzelscores. */
  totalScore: number;
  /** Aufenthaltsdauer am Ziel in Nächten. */
  stayNights: number;
}

export interface SearchStats {
  apiCalls: number;
  cacheHits: number;
  daysOutbound: number;
  daysReturn: number;
  fallbackCalls: number;
  blockedDays: number;
}

/** Endergebnis des Core: entweder Einzelfahrten oder Rundreise-Paare. */
export interface SearchResult {
  kind: 'one-way' | 'round-trip';
  origin: StationRef;
  destination: StationRef;
  /** Bei one-way: gerankte Einzelverbindungen (beide Richtungen separat). */
  oneWay?: { outbound: ScoredJourney[]; return: ScoredJourney[] };
  /** Bei round-trip: gerankte Paare. */
  pairs?: RoundTripPair[];
  stats: SearchStats;
  /** Warnungen (z.B. Richtung ohne Daten, Tage geblockt). */
  warnings: string[];
}
