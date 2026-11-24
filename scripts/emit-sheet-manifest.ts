/**
 * Freeze a flat category's `manifest.json` next to the specs (doc 30 §3).
 *
 * The sheet manifests live on the asset CDN, not in this repo, so the only
 * honest way for an offline spec to answer "is this registry row really an
 * animated strip, and how many frames does it have?" — or "does the icon
 * this status asks for exist at all?" — is to keep a copy of the shipped
 * manifest and re-emit it when the dump is re-cut, the same arrangement
 * `emit-hub-obstacles.ts` uses for the hub's collision layer.
 *
 * Nothing is transformed: the file is written out byte-for-byte as JSON so a
 * diff against the CDN is a diff against the art.
 *
 * Run:
 *   node --experimental-strip-types scripts/emit-sheet-manifest.ts objects
 *   pnpm run emit:objects-manifest
 *   pnpm run emit:icon-manifest
 *
 * Env: ASSET_BASE_URL (default https://assets.tahatime.com): the tree whose
 * manifest is frozen (`scripts/assets/asset-base.ts`).
 */

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assetBase } from './assets/asset-base.ts';

/** Categories with a flat `sheets: []` manifest — `beam/` is layered, not flat. */
const CATEGORIES = ['icon', 'objects', 'bg'] as const;
type Category = (typeof CATEGORIES)[number];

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

const category = process.argv[2] as Category | undefined;
if (!category || !CATEGORIES.includes(category)) {
    throw new Error(`usage: emit-sheet-manifest.ts <${CATEGORIES.join('|')}>`);
}

const MANIFEST_URL = `${assetBase({ script: 'emit-sheet-manifest' })}/${category}/manifest.json`;
const OUT = join(import.meta.dirname, `../src/testing/fixtures/${category}-manifest.json`);

// The edge caches the manifest for hours and serves a stale copy on a hit
// (a 438-sheet copy while the origin held 474, 2026-11-18), so ask past it.
const manifest: SheetManifest = await fetch(`${MANIFEST_URL}?fresh=${Date.now()}`, {
    cache: 'no-store',
}).then(res => {
    if (!res.ok) throw new Error(`${MANIFEST_URL} → HTTP ${res.status}`);
    return res.json() as Promise<SheetManifest>;
});

if (!manifest.sheets?.length) throw new Error('manifest has no sheets');

writeFileSync(OUT, `${JSON.stringify(manifest, null, 4)}\n`);

const animated = manifest.sheets.filter(s => s.frames_per_row > 1);
console.info(
    `${category}-manifest.json: ${manifest.sheets.length} sheets ` +
        `(${animated.length} animated strips) → ${OUT}`,
);
