// Persönliche Konstanten aus ~/.config/bahn-bestpreis(.json). Spart dem Einzelnutzer,
// bei jedem Aufruf --class/--bahncard/--rate zu tippen. CLI-Flags überschreiben die Datei.

import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { BahnCardKind, TravelClass } from '../core/index.js';

export interface UserConfig {
  travelClass?: TravelClass;
  bahncard?: BahnCardKind;
  minTransferMinutes?: number;
  ratePerMinute?: number;
  resultsPerCall?: number;
  topN?: number;
  weights?: { price?: number; duration?: number; changes?: number; buffer?: number };
}

function configPath(): string {
  const base = process.env['XDG_CONFIG_HOME'] || join(homedir(), '.config');
  return join(base, 'bahn-bestpreis');
}

/** Lädt die Config-Datei (JSON, mit oder ohne .json). Fehlt sie → leeres Objekt. */
export async function loadConfig(): Promise<UserConfig> {
  for (const p of [configPath(), `${configPath()}.json`]) {
    try {
      const raw = await readFile(p, 'utf8');
      return JSON.parse(raw) as UserConfig;
    } catch {
      // nächsten Pfad versuchen
    }
  }
  return {};
}
