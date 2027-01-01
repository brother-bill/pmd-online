/**
 * Texture audit (design docs 06 §5 and 22 §8): HEAD-check every texture the
 * registries reference against the CDN, so no registry can name a sprite
 * that is not there.
 *
 * Covers `item/<texture>.png` for every ItemDef — consumables, held items,
 * TMs (both disc tables), the exclusive items' art-table looks (doc 88, EX-1a),
 * and the furniture/swatch bag icons — every café
 * dish's own icon, every rank badge image, plus `objects/<texture>.png` for
 * every furniture piece that HAS art. Rows whose `baseTexture` is empty are
 * the labelled placeholders (doc 22 §8): a first-class state, and correctly
 * nothing to check.
 *
 * Also covers the sheet registries (doc 30 §3): `icon/manifest.json`,
 * `objects/manifest.json`, `bg/manifest.json` and `beam/manifest.json`, plus
 * every image and atlas JSON they list. Those manifests are read as DATA at
 * runtime, so unlike the registries above they cannot be scanned from source
 * — the manifest itself is fetched and its own entries are the work list.
 *
 * The registries are read as TEXT, not imported. `item-registry.ts` now
 * reaches `furniture-registry`/`swatch-registry` through extensionless
 * specifiers, which `node --experimental-strip-types` cannot resolve — and
 * chasing that with `.ts` specifiers would push `allowImportingTsExtensions`
 * onto the whole app build for one script's benefit. Scanning the literals
 * keeps this gate independent of the app's import graph; the count floors
 * below turn a format change into a loud failure instead of an empty sweep.
 *
 * Run: node --experimental-strip-types scripts/audit-item-assets.ts
 * Env: ASSET_BASE_URL (default https://assets.tahatime.com), SKIP_CDN=1 to skip.
 */
import { readFileSync } from 'node:fs';
// No imports of its own, so it loads under strip-types (unlike item-registry).
import { RECIPES, dishTexture } from '../src/app/shared/config/cafe/recipes.config.ts';
import { OLD_FURNITURE_ROWS } from '../src/app/shared/config/furniture-old-rows.config.ts';
import { assetBase } from './assets/asset-base.ts';
import { PENDING_UPLOAD } from './assets/asset-refs.ts';
import { defaultCdnClient, describeAnswer, isUnchecked } from './assets/cdn-retry.ts';

const ASSET_BASE = assetBase();

if (process.env['SKIP_CDN'] === '1') {
    console.log('SKIP_CDN=1 — skipping texture HEAD checks');
    process.exit(0);
}

const CONFIG = new URL('../src/app/shared/config/', import.meta.url);
const read = (name: string) => readFileSync(new URL(name, CONFIG), 'utf-8');

/**
 * Bag icons come from three declaration sites, matched by FIELD rather than
 * by shape: a blanket `'*.None'` sweep also swallows a furniture prop's
 * `baseTexture`, which lives under `objects/` and would be reported missing
 * from `item/` forever.
 */
const itemTextures = [
    ...new Set([
        ...[
            ...read('item-registry.ts').matchAll(/\btexture:\s*'([A-Za-z0-9_.]+)'/g),
            ...read('furniture-registry.ts').matchAll(/\bitemTexture:\s*'([A-Za-z0-9_.]+)'/g),
            ...swatchSectionTextures().matchAll(/'([A-Za-z0-9_.]+)'/g),
            ...tmDiscTextures().matchAll(/'([A-Za-z0-9_.]+)'/g),
        ].map(m => m[1]),
        ...Object.values(OLD_FURNITURE_ROWS).map(row => row.itemTexture),
        ...exclusiveItemTextures(),
    ]),
    ...rankBadgeImages(),
    // A drawn dish (the steak, the hotcakes) has no CDN icon to check.
    ...RECIPES.map(dishTexture).filter((texture): texture is string => texture !== null),
];

/** Every `artBadge(glyph, image)` row in the rank ladder — an `item/` image each. */
function rankBadgeImages(): string[] {
    const images = [
        ...read('rank.config.ts').matchAll(/\bartBadge\(\s*'[^']*',\s*'([A-Za-z0-9_.]+)'\s*\)/g),
    ].map(m => m[1]);
    if (images.length < 6) {
        console.error(`✗ only ${images.length} rank badge images found — the scanner is stale`);
        process.exit(1);
    }
    return images;
}

/**
 * A TM's disc is picked from two maps (`TM_DISC_BY_TYPE`, then `TM_DISC` for
 * a type with no disc yet) rather than written on a `texture:` field, so the
 * field scan above never sees them. Read both blocks by NAME, same lesson as
 * the swatch table below.
 */
function tmDiscTextures(): string {
    const source = read('item-registry.ts');
    const blocks = ['TM_DISC_BY_TYPE', 'TM_DISC'].map(
        name => source.match(new RegExp(`const ${name}\\b[^=]*=\\s*{([^}]*)}`))?.[1],
    );
    if (blocks.some(block => !block)) {
        console.error('✗ TM_DISC / TM_DISC_BY_TYPE not found in item-registry.ts — the scanner is stale');
        process.exit(1);
    }
    return blocks.join('\n');
}

/**
 * The exclusive items' bag icons (doc 88, EX-1a): each row's texture is its
 * look in the art table (`exclusiveItemTexture`, doc 88 §8 EX-7), so no
 * `texture:` literal names them. Read the table's `key:` literals instead,
 * as the TM discs above, leaving out the keys on `PENDING_UPLOAD`: those are
 * waiting on the owner's upload, and `asset-refs` already holds them to that
 * list (it fails one the CDN holds now).
 */
function exclusiveItemTextures(): string[] {
    const keys = [...read('exclusive-item-art.config.ts').matchAll(/\bkey:\s*'item\/([A-Za-z0-9_.]+)\.png'/g)].map(m => m[1]);
    if (keys.length < 50) {
        console.error(`✗ only ${keys.length} exclusive item art keys found in exclusive-item-art.config.ts — the scanner is stale`);
        process.exit(1);
    }
    const pending = keys.filter(key => Object.hasOwn(PENDING_UPLOAD, `item/${key}.png`));
    if (pending.length > 0) console.log(`exclusive item art: ${pending.length} key(s) pending upload, not checked here`);
    return keys.filter(key => !Object.hasOwn(PENDING_UPLOAD, `item/${key}.png`));
}

/**
 * A swatch's two bag icons, read out of `SECTION_TEXTURE` and nowhere else.
 *
 * This used to be a blanket `'*.None'` sweep of the whole file, which was
 * correct while the only such strings in it WERE the two icons. Doc 31 §2.2
 * (D3) put `sheet: 'Floor_MagmaCavern2.None'` in the same file and the sweep
 * reported eight `item/` icons missing that were never icons — and the D5
 * rows among them name art the pipeline has not exported yet, which is a
 * state the registry is designed for and CI must not fail on. Same lesson as
 * the comment above: match by FIELD, not by shape.
 */
function swatchSectionTextures(): string {
    const block = read('swatch-registry.ts').match(/SECTION_TEXTURE[^=]*=\s*{([^}]*)}/)?.[1];
    if (!block) {
        console.error('✗ SECTION_TEXTURE not found in swatch-registry.ts — the scanner is stale');
        process.exit(1);
    }
    return block;
}

/**
 * Furniture props name their art `<Name>.None` or `<Name>.Flip` under
 * objects/. Both builders count: `animatedProp()` rows (doc 30 A6) point at
 * a multi-frame strip rather than a still square, but the file on the CDN is
 * one PNG either way, and a typo in one is as invisible as in the other.
 */
const propTextures = [
    ...new Set(
        [
            ...read('furniture-registry.ts').matchAll(
                /\b(?:animated)?[Pp]rop\(\s*'[a-z0-9_]+',\s*'([A-Za-z0-9_]+\.(?:None|Flip))'/g,
            ),
        ].map(m => m[1])
            // A piece nothing stands any more still has its icon, off the same sheet.
            .concat(Object.values(OLD_FURNITURE_ROWS).map(row => row.baseTexture)),
    ),
];

// Floors, so a rename or a reformat fails here rather than passing vacuously
if (itemTextures.length < 50) {
    console.error(`✗ only ${itemTextures.length} item textures found — the scanner is stale`);
    process.exit(1);
}
// 50 after doc 31 §4 D1 unlocked the dump's unused stills and the three
// statues (was 16: the six originals plus A6's ten flower strips).
if (propTextures.length < 48) {
    console.error(`✗ only ${propTextures.length} furniture props found — the scanner is stale`);
    process.exit(1);
}

const missing: string[] = [];

/** Files that never got an answer (a 429 that outlasted every wait, a 5xx, the network): not missing, and not passed either. */
const unchecked: string[] = [];

/**
 * Requests through `scripts/assets/cdn-retry.ts`: one CDN/network blip must
 * not fail CI (see validate-dungeon-registry.ts, 2026-07-22), so a miss counts
 * only when it repeats, and a 429 from the CDN's rate limit is waited out.
 */
const cdn = defaultCdnClient();

/** GET a manifest with the same retry policy. Null when it is absent or unreadable. */
async function fetchJson<T>(url: string): Promise<T | null> {
    const answer = await cdn.request(url, 'GET');
    if (answer.kind === 'ok') {
        try {
            return (await answer.response.json()) as T;
        } catch {
            return null; // unreadable: the floor check below names the manifest
        }
    }
    if (isUnchecked(answer)) {
        console.error(`✗ ${url}: ${describeAnswer(answer)}; run it again`);
        process.exit(1);
    }
    return null;
}

const CONCURRENCY = 10;

/** HEAD every path under `prefix/`, verbatim (paths carry their extension). */
async function checkPaths(prefix: string, paths: string[]): Promise<void> {
    for (let i = 0; i < paths.length; i += CONCURRENCY) {
        await Promise.all(
            paths.slice(i, i + CONCURRENCY).map(async path => {
                const answer = await cdn.request(`${ASSET_BASE}/${prefix}/${path}`);
                if (answer.kind === 'absent') missing.push(`${prefix}/${path}`);
                else if (isUnchecked(answer)) unchecked.push(`${prefix}/${path}: ${describeAnswer(answer)}`);
            }),
        );
    }
}

async function checkAll(prefix: string, textures: string[]): Promise<void> {
    await checkPaths(
        prefix,
        textures.map(texture => `${texture}.png`),
    );
}

/**
 * Sheet registries (design doc 30 §3, ticket A1).
 *
 * `icon/`, `objects/`, `bg/` and `beam/` each ship a `manifest.json` naming
 * one PNG + one atlas JSON per sheet. The manifest is the registry the game
 * reads, so checking the PNGs alone would still let a half-finished upload
 * through: `SheetLoaderService` is 404-tolerant by design, which means a
 * missing atlas JSON degrades to a silently absent status badge — or a
 * dungeon floor with no weather on it (doc 17, ticket A7) — rather than
 * anything anyone would notice. This block is where that gets caught.
 */
interface SheetManifestShape {
    count?: number;
    sheets?: { key: string; image: string; json: string }[];
}
interface BeamManifestShape {
    count?: number;
    beams?: { key: string; layers?: Record<string, { image: string; json: string }> }[];
}

/** Floors per category — a manifest that shrinks is a broken upload. */
const SHEET_FLOORS: Record<string, number> = { icon: 100, objects: 80, bg: 20 };
const BEAM_FLOOR = 15;

async function checkSheetCategory(prefix: 'icon' | 'objects' | 'bg'): Promise<number> {
    const manifest = await fetchJson<SheetManifestShape>(`${ASSET_BASE}/${prefix}/manifest.json`);
    const sheets = manifest?.sheets ?? [];
    if (sheets.length < SHEET_FLOORS[prefix]) {
        console.error(
            `✗ ${prefix}/manifest.json lists ${sheets.length} sheet(s), expected at least ${SHEET_FLOORS[prefix]}`,
        );
        process.exit(1);
    }
    if (manifest?.count !== undefined && manifest.count !== sheets.length) {
        console.error(
            `✗ ${prefix}/manifest.json says count=${manifest.count} but lists ${sheets.length} sheets`,
        );
        process.exit(1);
    }
    await checkPaths(
        prefix,
        sheets.flatMap(sheet => [sheet.image, sheet.json]),
    );
    if (prefix === 'bg') checkWeatherKeys(sheets.map(sheet => sheet.key));
    return sheets.length;
}

/**
 * The one place a sheet key is TYPED rather than listed: `WEATHER_OVERLAYS`
 * names a `bg/` manifest key per sky (doc 17, ticket A7). The loader is
 * 404-tolerant, so a key that no longer exists is a floor with no weather on
 * it and no error anywhere — the HEAD sweep above cannot see it, because the
 * files it checks are the ones the manifest *does* list.
 */
function checkWeatherKeys(manifestKeys: string[]): void {
    const wanted = [
        ...new Set(
            [
                ...read('../../features/dungeon/config/weather-overlays.config.ts').matchAll(
                    /source:\s*'bg',\s*key:\s*'([A-Za-z0-9_.]+)'/g,
                ),
            ].map(m => m[1]),
        ),
    ];
    if (wanted.length < 5) {
        console.error(`✗ only ${wanted.length} bg weather keys found — the scanner is stale`);
        process.exit(1);
    }
    const absent = wanted.filter(key => !manifestKeys.includes(key));
    if (absent.length > 0) {
        console.error(`✗ WEATHER_OVERLAYS names ${absent.length} key(s) bg/manifest.json lacks:`);
        for (const key of absent) console.error(`  - bg/${key}`);
        process.exit(1);
    }
    console.log(`✓ all ${wanted.length} bg weather overlay keys are in bg/manifest.json`);
}

async function checkBeams(): Promise<number> {
    const manifest = await fetchJson<BeamManifestShape>(`${ASSET_BASE}/beam/manifest.json`);
    const beams = manifest?.beams ?? [];
    if (beams.length < BEAM_FLOOR) {
        console.error(
            `✗ beam/manifest.json lists ${beams.length} beam(s), expected at least ${BEAM_FLOOR}`,
        );
        process.exit(1);
    }
    // Every declared layer, INCLUDING the 1×1 "absent" placeholders: the
    // manifest names them, so a 404 there is still a broken upload.
    await checkPaths(
        'beam',
        beams.flatMap(beam =>
            Object.values(beam.layers ?? {}).flatMap(layer => [layer.image, layer.json]),
        ),
    );
    return beams.length;
}

await checkAll('item', itemTextures);
await checkAll('objects', propTextures);
const iconSheets = await checkSheetCategory('icon');
const objectSheets = await checkSheetCategory('objects');
const bgSheets = await checkSheetCategory('bg');
const beamCount = await checkBeams();

if (unchecked.length > 0) {
    console.error(`✗ ${unchecked.length} asset(s) could not be checked on the CDN (not missing; run it again):`);
    for (const line of unchecked) console.error(`  - ${line}`);
}
if (missing.length > 0) {
    console.error(`✗ ${missing.length} asset(s) missing on the CDN:`);
    for (const path of missing) console.error(`  - ${path}`);
}
if (unchecked.length > 0 || missing.length > 0) process.exit(1);
console.log(
    `✓ all ${itemTextures.length} item textures and ${propTextures.length} furniture props present on the CDN`,
);
console.log(
    `✓ sheet registries complete: ${iconSheets} icon, ${objectSheets} object, ${bgSheets} bg, ${beamCount} beam (image + atlas each)`,
);
