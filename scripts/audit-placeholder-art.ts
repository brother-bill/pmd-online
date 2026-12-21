/**
 * Placeholder-art audit (design doc 31 §7, ticket W4).
 *
 * "How many furniture pieces have placeholder art?" used to be answerable
 * only by reading `furniture-registry.ts` — and `grep -c 'placeholder('`
 * gets it wrong, because the builder's own declaration is one of the hits.
 * This is the count, grouped by the shelf the Wares counter sells it on,
 * with doc 31 §3's recommended art source per row.
 *
 * Three things are reported:
 *
 *   1. every furniture row with no `baseTexture` (the labelled primitives,
 *      doc 22 §8) — none since `floor_tiles` got its art on 2026-11-18;
 *   2. every sheet key the app NAMES that `objects/manifest.json` does not
 *      list — checked against the animated swatch strips the registry offers
 *      (`SHEET_SWATCH_ROWS`; the retired walls and the still floors wait on no art), the
 *      structures' default interior sheets (`home-style.config.ts`), the
 *      starter tents (`starter-home.config.ts`)
 *      and `SHADOW_SHEET`, the drop shadow every
 *      standing prop sits on. These never 404: `SheetLoaderService` only requests keys
 *      its manifest carries, so they fall back in silence;
 *   3. every furniture row whose `itemTexture` (its BAG icon) HEADs 404.
 *
 * **It is a report, not a gate.** 1 and 2 are first-class states the game is
 * designed around and this exits 0 on them. 3 is different in kind — a row
 * CLAIMING art the CDN does not have is a broken image, not a placeholder —
 * and is the only thing that fails the run.
 *
 * THE SCAN IS TEXTUAL, like `audit-item-assets.ts` and for the same reason:
 * `furniture-registry.ts` reaches its neighbours through extensionless
 * specifiers that `node --experimental-strip-types` cannot resolve, and
 * pushing `allowImportingTsExtensions` onto the app build for one script is
 * not a trade worth making. It also makes the audit INDEPENDENT of the
 * registry it audits — which is only worth anything with the other half in
 * place: `placeholder-art.spec.ts` holds this scanner's row set equal to the
 * registry's own `placeholder` rows, so a format change is a red spec rather
 * than a quietly shorter report.
 *
 * Only the classification rules are imported (`placeholder-art.ts`, whose
 * every import is `import type` and therefore erases to nothing), so the
 * ledger's shelf order, source recommendation and table format are written
 * once and the in-game tab renders the same model.
 *
 * Presence of a sheet key is judged against the COMMITTED fixture
 * `src/testing/fixtures/objects-manifest.json` — a byte-for-byte freeze of
 * the live manifest, refreshed with `pnpm run emit:objects-manifest`. The
 * live CDN would be the more current answer and the wrong one to write into
 * a doc: `--write-doc` has to produce the same bytes offline, on a runner and
 * on a laptop, or the table diffs for reasons that are not progress.
 *
 * Run: pnpm run audit:placeholders [--write-doc] [--json]
 * Env: ASSET_BASE_URL (default https://assets.tahatime.com), SKIP_CDN=1.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import {
    furniturePlaceholderRows,
    groupLedger,
    homeStyleSheetRows,
    ledgerSummary,
    missingSheetRows,
    renderArtLedger,
    sortLedger,
    starterTentSheetRows,
    heroHouseSheetRows,
} from '../src/app/shared/lib/gallery/placeholder-art.ts';
import type {
    FurnitureLedgerInput,
    LedgerCategory,
    SheetLedgerInput,
} from '../src/app/shared/lib/gallery/placeholder-art.ts';
import { assetBase } from './assets/asset-base.ts';

const ASSET_BASE = assetBase();

const WRITE_DOC = process.argv.includes('--write-doc');
const AS_JSON = process.argv.includes('--json');

const APP = new URL('../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, APP), 'utf-8');

const FURNITURE_SRC = 'src/app/shared/config/furniture-registry.ts';
const SWATCH_SRC = 'src/app/shared/config/swatch-registry.ts';
const DRAW_SRC = 'src/app/shared/lib/home-draw/furniture-draw.ts';
const HOME_STYLE_SRC = 'src/app/shared/config/home/home-style.config.ts';
const STARTER_HOME_SRC = 'src/app/shared/config/home/starter-home.config.ts';
const MANIFEST_FIXTURE = 'src/testing/fixtures/objects-manifest.json';
const DOC = 'docs/design/31-decoration-objects.md';

/** Only `--json` may write to stdout — it is piped. */
const say = (line: string) => {
    if (!AS_JSON) console.log(line);
};

function stale(what: string): never {
    console.error(`✗ ${what} — the scanner is stale`);
    process.exit(1);
}

// ─── scanning ───

/**
 * `LABELS` — the one place a furniture row's English name is written.
 *
 * Read out of that object's braces and nowhere else. A blanket sweep of the
 * file for `id: 'Text'` pairs would also swallow every `themeName`, every
 * `name:` and the two `label:` fields in the builders, which is the mistake
 * `audit-item-assets.ts`'s header is about: match by FIELD, not by shape.
 */
function furnitureLabels(source: string): Record<string, string> {
    const block = source.match(/const LABELS: Record<string, string> = \{([\s\S]*?)\n\};/)?.[1];
    if (!block) stale(`LABELS not found in ${FURNITURE_SRC}`);
    const labels: Record<string, string> = {};
    for (const match of block.matchAll(/([a-z0-9_]+):\s*'([^']*)'/g)) labels[match[1]] = match[2];
    if (Object.keys(labels).length < 80) {
        stale(`LABELS yielded only ${Object.keys(labels).length} names`);
    }
    return labels;
}

/**
 * Every `placeholder('id', { … })` row, with the shelf it sells on. There are
 * none, and no builder either, since `floor_tiles` got its art (2026-11-18);
 * the scan stays so that a builder brought back is counted, not missed.
 *
 * Split on the OPENING QUOTE of the id — `placeholder(` alone also matches
 * `function placeholder(id: string, …)`, which is exactly the off-by-one
 * that made the ticket say there were forty of these. Each chunk then yields
 * the first `category:` after it, which is the row's own: `category` is a
 * required field, so tsc guarantees one exists before the next row starts.
 */
function scanFurniture(source: string): FurnitureLedgerInput[] {
    const labels = furnitureLabels(source);
    const rows: FurnitureLedgerInput[] = [];
    for (const chunk of source.split(/\bplaceholder\(\s*'/).slice(1)) {
        const id = chunk.match(/^([a-z0-9_]+)'/)?.[1];
        const category = chunk.match(/\bcategory:\s*'([a-z-]+)'/)?.[1];
        if (!id || !category) stale(`a placeholder() row in ${FURNITURE_SRC} has no id/category`);
        rows.push({
            id,
            label: labels[id] ?? id,
            category: category as FurnitureLedgerInput['category'],
            placeholder: true,
        });
    }
    // The guard is the file's shape, not a count: rows shrank as art landed
    // (thirty went at once on 2026-10-04) and reached zero on 2026-11-18. What
    // would make this scan silently empty is a registry it no longer reads,
    // so it checks the real-art builder is still the one rows go through.
    if (!/\bfunction prop\(/.test(source)) stale(`no prop() builder in ${FURNITURE_SRC}`);
    return rows;
}

/**
 * `itemTexture:` — a furniture row's BAG icon, under `item/` on the CDN.
 *
 * The floor is on the DECLARATIONS, not the deduplicated set: every row has
 * one and they are drawn from a small shared pool of existing sprites until
 * furniture icons land (97 declarations, 34 distinct today), so a unique
 * count would sit just above a stale-scanner floor by accident.
 */
function scanItemTextures(source: string): string[] {
    const declared = [...source.matchAll(/\bitemTexture:\s*'([A-Za-z0-9_.]+)'/g)].map(m => m[1]);
    if (declared.length < 80) stale(`only ${declared.length} itemTexture declarations found`);
    return [...new Set(declared)].sort();
}

/**
 * The sheet-backed swatch rows (doc 31 §2.2). `SHEET_SWATCH_ROWS` is a flat
 * array of object literals, so each `slug:` starts a row and the three fields
 * the ledger wants follow it before the next one does. Only that array:
 * `RETIRED_SHEET_SWATCH_ROWS` (two walls, never offered) and
 * `STILL_FLOOR_SWATCH_ROWS` (three floors whose still tile is their art)
 * wait on no strip (owner 2026-12-21, #7148 item 5).
 */
function scanSwatchSheets(source: string): SheetLedgerInput[] {
    const block = source.match(/SHEET_SWATCH_ROWS: readonly SheetSwatchRow\[\] = \[([\s\S]*?)\n\];/)?.[1];
    if (!block) stale(`SHEET_SWATCH_ROWS not found in ${SWATCH_SRC}`);
    const rows: SheetLedgerInput[] = [];
    for (const chunk of block.split(/\bslug:\s*'/).slice(1)) {
        const slug = chunk.match(/^([a-z0-9_]+)'/)?.[1];
        const section = chunk.match(/\bsection:\s*'(wall|floor)'/)?.[1];
        const sheet = chunk.match(/\bsheet:\s*'([A-Za-z0-9_.]+)'/)?.[1];
        const themeName = chunk.match(/\bthemeName:\s*'([^']*)'/)?.[1];
        if (!slug || !section || !sheet || !themeName) {
            stale(`a SHEET_SWATCH_ROWS entry in ${SWATCH_SRC} is missing a field`);
        }
        rows.push({
            id: `swatch_${section}_${slug}`,
            label: themeName,
            // A wall swatch is a wallpaper and a floor swatch is a floor —
            // `waresCategory()`'s rule, which is what puts these rows on the
            // same two shelves the counter sells them from.
            category: (section === 'wall' ? 'wallpaper' : 'floor') as LedgerCategory,
            sheet,
            fallback: 'draws its static atlas twin',
        });
    }
    if (rows.length < 3) stale(`only ${rows.length} sheet swatch rows found`);
    return rows;
}

/** `SHADOW_SHEET` — the blob every standing prop should sit on (doc 31 §1). */
function scanShadowSheet(source: string): SheetLedgerInput {
    const sheet = source.match(/export const SHADOW_SHEET = '([A-Za-z0-9_.]+)';/)?.[1];
    if (!sheet) stale(`SHADOW_SHEET not found in ${DRAW_SRC}`);
    return {
        id: sheet,
        label: 'Prop drop shadow',
        category: 'chrome',
        sheet,
        fallback: 'the fallback ellipse is drawn',
    };
}

/**
 * The structures' default interior sheets (ticket #1583): every
 * `sheet: 'Floor_Home_…'` / `'Wall_Home_…'` in `HOME_STYLES`. Two per style
 * for the tent and the house (the dome and the hut draw atlas tiles and name
 * no sheet since 2026-12-19); fewer means the file changed shape under the scan.
 */
function scanHomeStyleSheets(source: string): SheetLedgerInput[] {
    const sheets = [
        ...source.matchAll(/\bsheet:\s*'((?:Floor|Wall)_Home_[A-Za-z]+\.None)'/g),
    ].map(m => m[1]);
    if (sheets.length < 4) stale(`only ${sheets.length} home style sheets in ${HOME_STYLE_SRC}`);
    return homeStyleSheetRows(sheets);
}

/**
 * The starter tents (ticket #1583, part 4). `house-registry.ts` builds their
 * keys from the themes rather than writing sixteen literals, so the scan
 * reads the themes out of `STARTER_HOME_FAMILIES` and spells the key the
 * registry's way — `placeholder-art.spec.ts` holds the two spellings equal.
 */
function scanStarterTentSheets(source: string): SheetLedgerInput[] {
    const block = source.match(/STARTER_HOME_FAMILIES = \{([\s\S]*?)\n\}/)?.[1];
    if (!block) stale(`STARTER_HOME_FAMILIES not found in ${STARTER_HOME_SRC}`);
    const themes = [...block.matchAll(/^\s+([a-z]+):\s*\[/gm)].map(m => m[1]);
    if (themes.length < 16) stale(`only ${themes.length} starter themes in ${STARTER_HOME_SRC}`);
    return starterTentSheetRows(
        themes.map(theme => `Tent_${theme[0].toUpperCase()}${theme.slice(1)}.None`),
    );
}

/**
 * The hero houses (#2474), keyed off the same themes as the tents: the
 * registry builds `House_Hero_<Species>_V1.None` from each, so the scan does
 * too, and `placeholder-art.spec.ts` holds the two spellings equal.
 */
function scanHeroHouseSheets(source: string): SheetLedgerInput[] {
    const block = source.match(/STARTER_HOME_FAMILIES = \{([\s\S]*?)\n\}/)?.[1];
    if (!block) stale(`STARTER_HOME_FAMILIES not found in ${STARTER_HOME_SRC}`);
    const themes = [...block.matchAll(/^\s+([a-z]+):\s*\[/gm)].map(m => m[1]);
    if (themes.length < 16) stale(`only ${themes.length} starter themes in ${STARTER_HOME_SRC}`);
    return heroHouseSheetRows(
        themes.map(theme => `House_Hero_${theme[0].toUpperCase()}${theme.slice(1)}_V1.None`),
    );
}

/** Keys the frozen `objects/` manifest lists. */
function liveSheetKeys(): Set<string> {
    const manifest = JSON.parse(read(MANIFEST_FIXTURE)) as { sheets?: { key: string }[] };
    const keys = new Set((manifest.sheets ?? []).map(sheet => sheet.key));
    if (keys.size < 80) stale(`${MANIFEST_FIXTURE} lists only ${keys.size} sheets`);
    return keys;
}

// ─── the CDN half (report item 3) ───

/** HEAD with retries — one CDN/network blip must not fail the run. */
async function headOk(url: string): Promise<boolean> {
    for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt > 0) await new Promise(r => setTimeout(r, 500 * attempt));
        try {
            if ((await fetch(url, { method: 'HEAD' })).ok) return true;
        } catch {
            // network throw → retry
        }
    }
    return false;
}

const CONCURRENCY = 10;

async function missingItemTextures(textures: readonly string[]): Promise<string[]> {
    const missing: string[] = [];
    for (let i = 0; i < textures.length; i += CONCURRENCY) {
        await Promise.all(
            textures.slice(i, i + CONCURRENCY).map(async texture => {
                if (!(await headOk(`${ASSET_BASE}/item/${texture}.png`))) missing.push(texture);
            }),
        );
    }
    return missing.sort();
}

// ─── doc §7 ───

const SECTION_HEADING = '## 7. Art ledger';

/**
 * Replace §7 in place, or append it if the doc has none yet.
 *
 * The boundary is the next `## ` heading, so a later section added under §7
 * survives a regeneration. Returns the whole new file; the caller decides
 * whether the bytes changed, because "run it twice, nothing moves" is the
 * property the spec asserts and a writer that always writes cannot show it.
 */
function withArtLedger(doc: string, body: string): string {
    const section = `${SECTION_HEADING}\n\n${body}`;
    const start = doc.indexOf(`\n${SECTION_HEADING}\n`);
    if (start < 0) return `${doc.replace(/\n+$/, '')}\n\n${section}`;
    const after = doc.indexOf('\n## ', start + 1);
    const tail = after < 0 ? '' : doc.slice(after + 1);
    return `${doc.slice(0, start + 1)}${section}${tail ? `\n${tail}` : ''}`;
}

// ─── run ───

const furnitureSource = read(FURNITURE_SRC);
const furniture = scanFurniture(furnitureSource);
const sheets = [
    ...scanSwatchSheets(read(SWATCH_SRC)),
    ...scanHomeStyleSheets(read(HOME_STYLE_SRC)),
    ...scanStarterTentSheets(read(STARTER_HOME_SRC)),
    ...scanHeroHouseSheets(read(STARTER_HOME_SRC)),
    scanShadowSheet(read(DRAW_SRC)),
];

const ledger = sortLedger([
    ...furniturePlaceholderRows(furniture),
    ...missingSheetRows(sheets, liveSheetKeys()),
]);

if (AS_JSON) {
    // The machine-readable inventory, and nothing else: `--json` is what
    // `placeholder-art.spec.ts` diffs against the registry, so it must be a
    // pure function of the source tree — no doc write, no network, no clock.
    console.log(JSON.stringify({ rows: ledger, summary: ledgerSummary(ledger) }, null, 2));
    process.exit(0);
}

for (const group of groupLedger(ledger)) {
    say(`\n  ${group.label} (${group.rows.length})`);
    for (const row of group.rows) {
        say(`    ${row.id.padEnd(24)} ${row.source.padEnd(9)} ${row.reason}`);
    }
}
say('');

if (WRITE_DOC) {
    const before = read(DOC);
    const after = withArtLedger(before, renderArtLedger(ledger));
    if (after === before) say(`= ${DOC} §7 already current`);
    else {
        writeFileSync(new URL(DOC, APP), after);
        say(`✎ ${DOC} §7 rewritten`);
    }
}

say(`✓ ${ledgerSummary(ledger)}`);

if (process.env['SKIP_CDN'] === '1') {
    say('· SKIP_CDN=1 — bag-icon HEAD checks skipped');
    process.exit(0);
}

const missing = await missingItemTextures(scanItemTextures(furnitureSource));
if (missing.length > 0) {
    console.error(`✗ ${missing.length} furniture bag icon(s) claim art the CDN does not have:`);
    for (const texture of missing) console.error(`  - item/${texture}.png`);
    process.exit(1);
}
say('✓ every furniture bag icon is on the CDN');
