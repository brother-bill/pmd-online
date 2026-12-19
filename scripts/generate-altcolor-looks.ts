/**
 * Re-write `altcolor-looks.generated.ts` from the committed sprite-sets
 * fixture, with no network (`scripts/lib/altcolor-looks.ts`). After a CDN
 * re-ingest, run `pnpm run emit:sprite-sets` instead: it refreshes the
 * fixture off the CDN and writes this table from it.
 *
 *   pnpm run generate:altcolor-looks
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SpriteSets } from '../src/testing/sprite-sets.ts';
import { writeAltcolorLooks } from './lib/altcolor-looks.ts';

const fixture = join(import.meta.dirname, '../src/testing/fixtures/sprite-sets.json');
const sets = JSON.parse(readFileSync(fixture, 'utf8')) as SpriteSets;
const { species, forms } = writeAltcolorLooks(sets);
console.info(`altcolor-looks.generated.ts: ${forms} altcolor forms over ${species} species`);
