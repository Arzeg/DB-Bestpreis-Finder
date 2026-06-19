// Fehler-Typen des Core. Die CLI mappt sie auf Exit-Codes/Meldungen.

/** Basis: alle erwarteten Core-Fehler. */
export class CoreError extends Error {
  override name = 'CoreError';
}

/** curl nicht auf PATH gefunden — Laufzeit-Voraussetzung fehlt. */
export class CurlMissingError extends CoreError {
  override name = 'CurlMissingError';
  constructor() {
    super('curl wurde nicht im PATH gefunden.');
  }
}

/**
 * Akamai-/Bot-Block: die DB lehnt den Request trotz curl ab (HTTP 403,
 * "Access Denied"-HTML). Signalisiert, dass der Workaround evtl. nicht mehr greift.
 */
export class BlockedError extends CoreError {
  override name = 'BlockedError';
  constructor(
    public readonly httpStatus: number,
    public readonly bodySnippet: string,
  ) {
    super(
      `DB hat den Request abgelehnt (HTTP ${httpStatus}). ` +
        `Die Bot-Schutz-Umgehung (curl-Transport) greift evtl. nicht mehr. ` +
        `Antwort-Auszug: ${bodySnippet}`,
    );
  }
}

/** Transienter Fehler (Timeout, 5xx, Netzwerk) — Retry sinnvoll. */
export class TransientError extends CoreError {
  override name = 'TransientError';
  constructor(message: string) {
    super(message);
  }
}

/** Antwort war kein gültiges JSON / unerwartete Struktur. */
export class MalformedResponseError extends CoreError {
  override name = 'MalformedResponseError';
  constructor(message: string) {
    super(message);
  }
}

/**
 * Circuit-Breaker hat ausgelöst: zu viele Blocks/Fehler in Folge. Die Suche
 * wird sauber abgebrochen; der Cache hält alles bereits Geholte für den Resume.
 */
export class CircuitBreakerError extends CoreError {
  override name = 'CircuitBreakerError';
  constructor(public readonly consecutiveFailures: number) {
    super(
      `Suche abgebrochen: ${consecutiveFailures} Blocks/Fehler in Folge. ` +
        `Bereits geholte Ergebnisse liegen im Cache — späterer Neustart macht weiter.`,
    );
  }
}

/** Bahnhof mehrdeutig — die CLI muss disambiguieren. */
export class AmbiguousStationError extends CoreError {
  override name = 'AmbiguousStationError';
  constructor(
    public readonly query: string,
    public readonly candidates: { id: string; name: string }[],
  ) {
    super(`Bahnhof "${query}" ist mehrdeutig (${candidates.length} Treffer).`);
  }
}

/** Kein Bahnhof zu der Eingabe gefunden. */
export class NoStationError extends CoreError {
  override name = 'NoStationError';
  constructor(public readonly query: string) {
    super(`Kein Bahnhof zu "${query}" gefunden.`);
  }
}
