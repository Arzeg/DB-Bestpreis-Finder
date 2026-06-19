#!/usr/bin/env node
// ID-Lookup: zeigt die EVA-IDs zu einem Bahnhofs-Freitext.
// Benutzung:  node dist/cli/find-id.js "Köln Hbf"

import { DbClient } from '../core/db/client.js';
import { CurlMissingError } from '../core/index.js';

async function main(): Promise<void> {
  const query = process.argv.slice(2).join(' ').trim();
  if (!query) {
    process.stderr.write('Benutzung: node dist/cli/find-id.js "<Bahnhof>"\n  z.B.: node dist/cli/find-id.js "Köln Hbf"\n');
    process.exit(1);
  }
  const client = new DbClient();
  const list = await client.searchStations(query, 10);
  if (list.length === 0) {
    process.stderr.write(`Kein Bahnhof zu "${query}" gefunden.\n`);
    process.exit(1);
  }
  process.stdout.write(`Treffer für "${query}":\n`);
  for (const s of list) process.stdout.write(`  ${s.id}\t${s.name}\n`);
  process.stdout.write('\nDie Zahl links ist die ID — direkt im Suchbefehl als von-/ziel-ID nutzbar.\n');
}

main().catch((err) => {
  if (err instanceof CurlMissingError) {
    process.stderr.write('\nFehler: curl nicht gefunden — siehe README (curl ist Voraussetzung).\n');
  } else {
    process.stderr.write('\nFehler: ' + (err instanceof Error ? err.message : String(err)) + '\n');
  }
  process.exit(1);
});
