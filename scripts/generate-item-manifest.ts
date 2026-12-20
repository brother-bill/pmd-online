/**
 * The item manifest, serialized (design doc 43 §2.1, ticket M1).
 *
 * `buildItemManifest()` (`src/app/features/dev-tools/lib/item-manifest/`)
 * is the join of every registry with every table that hands things out:
 * each obtainable id, once, with every place it comes from. This writes it
 * to `item-manifest.generated.json` beside the builder, checked in, for
 * whatever must not import app source: a node script, a diff between two
 * releases (`git show <rev>:…/item-manifest.generated.json`, doc 43 §2.5),
 * a reader of the pull request that moved a source.
 *
 * WHY THIS IMPORTS APP SOURCE: the sources are the game's own helpers
 * (`itemSources`, `dailyShopCandidates`, `isWaresRollCandidate`, ...) and
 * the furniture and swatch rows join `ITEM_REGISTRY` at runtime, so a text
 * scan would see neither. Same arrangement as `generate-market-items.ts`,
 * under `scripts/ts-extension-resolver.mjs`.
 *
 * The two inputs from disk, so a run is reproducible offline:
 *   - `src/testing/fixtures/objects-manifest.json`: which `objects/` sheets
 *     the CDN carries, for the placeholder column (the placeholder audit
 *     reads the same fixture; `pnpm run emit:objects-manifest` refreshes it);
 *   - `public/i18n/en.json`: the English names of accessories and emotes,
 *     which only the pack carries.
 *
 * Run:   pnpm run generate:item-manifest
 * Check: pnpm run generate:item-manifest -- --check   (part of validate:content;
 *        exits 1 when the file is not what the builder makes today)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    buildItemManifest,
    manifestCounts,
    serializeItemManifest,
} from '../src/app/features/dev-tools/lib/item-manifest/item-manifest.ts';
import { englishLookup } from '../src/app/features/dev-tools/lib/item-manifest/english-lookup.ts';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
const TARGET = join(APP, 'src/app/features/dev-tools/lib/item-manifest/item-manifest.generated.json');

const objects = JSON.parse(readFileSync(join(APP, 'src/testing/fixtures/objects-manifest.json'), 'utf8')) as {
    sheets: { key: string }[];
};
const en = JSON.parse(readFileSync(join(APP, 'public/i18n/en.json'), 'utf8')) as unknown;

const entries = buildItemManifest({
    objectSheets: new Set(objects.sheets.map(sheet => sheet.key)),
    english: englishLookup(en),
});
const content = serializeItemManifest(entries);
const counts = manifestCounts(entries);
const summary =
    `${entries.length} entries (${Object.entries(counts.byKind).map(([kind, n]) => `${n} ${kind}`).join(', ')}), ` +
    `${counts.withoutSource} with no source`;

if (process.argv.includes('--check')) {
    let current = '';
    try {
        current = readFileSync(TARGET, 'utf8');
    } catch {
        console.error(`✖ ${relative(APP, TARGET)} is missing — run: pnpm run generate:item-manifest`);
        process.exit(1);
    }
    if (current !== content) {
        console.error(
            `✖ ${relative(APP, TARGET)} is out of date with the registries and source tables.\n` +
                '  Run: pnpm run generate:item-manifest',
        );
        process.exit(1);
    }
    console.log(`✔ item manifest in sync: ${summary}.`);
} else {
    writeFileSync(TARGET, content);
    console.log(`Wrote ${relative(APP, TARGET)}: ${summary}.`);
}
