/**
 * Freeze `objects/manifest.json` next to the specs (doc 30 §3.2, A6).
 *
 * The sheet manifests live on the asset CDN, not in this repo, so the only
 * honest way for an offline spec to answer "is this registry row really an
 * animated strip, and how many frames does it have?" is to keep a copy of
 * the shipped manifest and re-emit it when the dump is re-cut — the same
 * arrangement `emit-hub-obstacles.ts` uses for the hub's collision layer.
 *
 * Nothing is transformed: the file is written out byte-for-byte as JSON so a
 * diff against the CDN is a diff against the art.
 *
 * Run:
 *   node --experimental-strip-types scripts/emit-objects-manifest.ts
 *   pnpm run emit:objects-manifest
 */

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const MANIFEST_URL = 'https://assets.tahatime.com/objects/manifest.json';
const OUT = join(import.meta.dirname, '../src/testing/fixtures/objects-manifest.json');

interface SheetEntry {
    key: string;
    frames_per_row: number;
}

interface SheetManifest {
    version: string;
    category: string;
    count: number;
    sheets: SheetEntry[];
}

const manifest: SheetManifest = await fetch(MANIFEST_URL).then(res => {
    if (!res.ok) throw new Error(`${MANIFEST_URL} → HTTP ${res.status}`);
    return res.json() as Promise<SheetManifest>;
});

if (!manifest.sheets?.length) throw new Error('manifest has no sheets');

writeFileSync(OUT, `${JSON.stringify(manifest, null, 4)}\n`);

const animated = manifest.sheets.filter(s => s.frames_per_row > 1);
console.info(
    `objects-manifest.json: ${manifest.sheets.length} sheets ` +
        `(${animated.length} animated strips) → ${OUT}`,
);
