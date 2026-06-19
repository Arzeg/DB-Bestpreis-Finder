// Minimal-Deklarationen für db-vendo-client (liefert kein eigenes TS-Typing).
// Bewusst locker gehalten — wir kapseln das Paket hinter unserem Adapter.

declare module 'db-vendo-client' {
  export function createClient(profile: unknown, userAgent: string, opt?: unknown): VendoClient;
  export interface VendoClient {
    locations(query: string, opt?: Record<string, unknown>): Promise<VendoLocation[]>;
    journeys(
      from: string,
      to: string,
      opt?: Record<string, unknown>,
    ): Promise<{ journeys?: VendoJourney[]; earlierRef?: unknown; laterRef?: unknown }>;
  }
  export interface VendoLocation {
    type?: string;
    id?: string;
    name?: string;
    [k: string]: unknown;
  }
  export interface VendoJourney {
    legs?: VendoLeg[];
    price?: { amount?: number; currency?: string; hint?: string | null } | null;
    [k: string]: unknown;
  }
  export interface VendoLeg {
    origin?: { name?: string } | null;
    destination?: { name?: string } | null;
    departure?: string | null;
    plannedDeparture?: string | null;
    arrival?: string | null;
    plannedArrival?: string | null;
    line?: { name?: string; product?: string; mode?: string } | null;
    walking?: boolean;
    [k: string]: unknown;
  }
}

declare module 'db-vendo-client/p/dbnav/index.js' {
  export const profile: VendoProfile;
}

declare module 'db-vendo-client/format/loyalty-cards.js' {
  export const data: Record<string, symbol>;
}

declare module 'db-vendo-client/lib/request.js' {
  export function checkIfResponseIsOk(arg: { body: unknown; errProps: unknown }): void;
}

interface VendoProfile {
  transformReqBody(ctx: unknown, body: unknown): unknown;
  transformReq(ctx: unknown, reqOptions: VendoReqOptions): VendoReqOptions;
  defaultLanguage?: string;
  randomizeUserAgent?: boolean;
  [k: string]: unknown;
}

interface VendoReqOptions {
  method?: string;
  body?: string;
  headers: Record<string, string>;
  query?: Record<string, unknown> | undefined;
  redirect?: string;
  [k: string]: unknown;
}
