/**
 * Freeze what every sprite manifest on the CDN OFFERS: its default variant,
 * the variants it carries (by manifest key and name) and, per variant, which
 * of the core animations it lacks. Companion to `sprite-sets.spec.ts`
 * (`src/app/sprite-sets.spec.ts`), which asks of it whether every species a
 * player can meet or own draws a complete sprite (player report 2026-12-03:
 * Gimmighoul rendered broken, because its manifest names a `default_variant`,
 * the Chest form, that it does not carry).
 *
 * A spec may not read the CDN, so this is the emitter for that fixture, the
 * same arrangement as `emit:sprite-frames`: every entry here came off
 * assets.tahatime.com, and re-running it is how the fixture follows a
 * re-dump of the sprite art. Atlas GEOMETRY (a JSON that cuts its sheet in
 * the wrong places) is `audit:sprite-atlases`, not this.
 *
 * Which directions a core sheet lacks is read off its PICTURE and its atlas
 * (`pictureDirections`), never off the manifest's `available_directions`,
 * which leaves out rows that are drawn (`sheet-directions.ts`). That is one
 * PNG and one atlas JSON a sheet, about 18,000 sheets and a minute.
 *
 * The ids are every dex sprite directory, 0001..1025, not a roster: the
 * spec decides who has to be complete. A 404 is recorded as `missing`.
 *
 * It also re-writes the game's altcolor table from the new fixture
 * (`altcolor-looks.generated.ts`, `scripts/lib/altcolor-looks.ts`), so the
 * looks offered at Chansey follow the same sync.
 *
 * Run:
 *   pnpm run emit:sprite-sets
 *   ASSET_BASE_URL=... pnpm run emit:sprite-sets
 */

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import pngjs from 'pngjs';
import { pictureDirections } from '../src/testing/sheet-pictures.ts';
import { CORE_SHEETS, CORE_SPRITE_ANIMATIONS, coreDirectionGaps, coreGaps } from '../src/testing/sprite-sets.ts';
import type { SpriteSetEntry, SpriteSets } from '../src/testing/sprite-sets.ts';
import type { Direction8 } from '../src/app/shared/types/grid.ts';
import { assetBase } from './assets/asset-base.ts';
import { writeAltcolorLooks } from './lib/altcolor-looks.ts';

const ASSET_BASE = assetBase();
const MAX_SPRITE_ID = 1025;
const CONCURRENCY = 25;
const SHEET_CONCURRENCY = 48;
const RETRIES = 2;
const ROOT = join(import.meta.dirname, '..');

interface Manifest {
    default_variant?: string;
    variants: Record<string, {
        animations?: Record<string, { files?: { Anim?: { image: string; json: string } } }>;
        metadata?: { name?: string; path?: string };
    }>;
}

async function fetchAsset<T>(rel: string, read: (res: Response) => Promise<T>): Promise<T | null> {
    for (let attempt = 0; ; attempt++) {
        try {
            const res = await fetch(`${ASSET_BASE}/${rel}`);
            if (res.status === 404 || res.status === 403) return null;
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return await read(res);
        } catch (error) {
            // A flaky edge must not turn into a "missing" sprite in a fixture.
            if (attempt >= RETRIES) throw new Error(`${rel}: ${String(error)}`);
        }
    }
}

const fetchManifest = (id: string) =>
    fetchAsset(`sprites/${id}/manifest.json`, async res => (await res.json()) as Manifest);

type Atlas = Parameters<typeof pictureDirections>[1];

interface CoreSheet {
    id: string;
    variant: string;
    animation: string;
    image: string;
    json: string;
}

/** Every core sheet `manifest` names. */
function coreSheets(id: string, manifest: Manifest): CoreSheet[] {
    return Object.entries(manifest.variants ?? {}).flatMap(([variant, { animations, metadata }]) =>
        CORE_SHEETS.flatMap(animation => {
            const files = animations?.[animation]?.files?.Anim;
            if (!files) return [];
            const dir = `sprites/${id}/${metadata?.path ?? variant}/`;
            return [{ id, variant, animation, image: `${dir}${files.image}`, json: `${dir}${files.json}` }];
        }),
    );
}

/** Sheet → the directions its picture draws. A sheet with a file missing is reported, not guessed at. */
type DrawnSheets = Map<string, Direction8[]>;
const sheetKey = (id: string, variant: string, animation: string) => `${id}|${variant}|${animation}`;

/**
 * Decode a PNG up to its IEND chunk. Garbodor's Idle (0568) carries bytes
 * after it, which every browser ignores and pngjs refuses.
 */
function readPng(file: Buffer) {
    let end = 8;
    while (end + 8 <= file.length) {
        const type = file.toString('latin1', end + 4, end + 8);
        end += 12 + file.readUInt32BE(end);
        if (type === 'IEND') break;
    }
    return pngjs.PNG.sync.read(file.subarray(0, end));
}

async function readSheets(sheets: readonly CoreSheet[]): Promise<{ drawn: DrawnSheets; absent: string[] }> {
    const drawn: DrawnSheets = new Map();
    const absent: string[] = [];
    let next = 0;
    await Promise.all(Array.from({ length: SHEET_CONCURRENCY }, async () => {
        while (next < sheets.length) {
            const sheet = sheets[next++];
            const [atlas, png] = await Promise.all([
                fetchAsset(sheet.json, async res => (await res.json()) as Atlas),
                fetchAsset(sheet.image, async res => readPng(Buffer.from(await res.arrayBuffer()))),
            ]);
            if (!atlas || !png) absent.push(sheet.image);
            else {
                drawn.set(
                    sheetKey(sheet.id, sheet.variant, sheet.animation),
                    pictureDirections(`${sheet.animation}-Anim`, atlas, png),
                );
            }
        }
    }));
    return { drawn, absent: absent.sort() };
}

function summarize(id: string, manifest: Manifest, drawn: DrawnSheets): SpriteSetEntry {
    const variants: Record<string, string> = {};
    const gaps: Record<string, string[]> = {};
    const directionGaps: Record<string, Record<string, string[]>> = {};
    for (const [key, variant] of Object.entries(manifest.variants ?? {})) {
        variants[key] = variant.metadata?.name ?? key;
        const lacks = coreGaps(Object.keys(variant.animations ?? {}));
        if (lacks.length > 0) gaps[key] = lacks;
        const facings = coreDirectionGaps(
            Object.fromEntries(CORE_SHEETS.map(name => [name, drawn.get(sheetKey(id, key, name))])),
        );
        if (Object.keys(facings).length > 0) directionGaps[key] = facings;
    }
    return {
        default: manifest.default_variant ?? '0000',
        variants,
        ...(Object.keys(gaps).length > 0 ? { gaps } : {}),
        ...(Object.keys(directionGaps).length > 0 ? { directionGaps } : {}),
    };
}

const ids = Array.from({ length: MAX_SPRITE_ID }, (_, i) => String(i + 1).padStart(4, '0'));
const manifests: Record<string, Manifest> = {};
const missing: string[] = [];

for (let i = 0; i < ids.length; i += CONCURRENCY) {
    await Promise.all(
        ids.slice(i, i + CONCURRENCY).map(async id => {
            const manifest = await fetchManifest(id);
            if (manifest) manifests[id] = manifest;
            else missing.push(id);
        }),
    );
}

const sheets = Object.entries(manifests).flatMap(([id, manifest]) => coreSheets(id, manifest));
const { drawn, absent } = await readSheets(sheets);
if (absent.length > 0) console.warn(`${absent.length} core sheets not on the CDN: ${absent.join(', ')}`);
const sprites = Object.entries(manifests).map(([id, manifest]) => [id, summarize(id, manifest, drawn)] as const);

const fixture: SpriteSets = {
    source: `${ASSET_BASE}/sprites/<id>/manifest.json`,
    animations: Object.keys(CORE_SPRITE_ANIMATIONS),
    sheets: drawn.size,
    sprites: Object.fromEntries(sprites.sort(([a], [b]) => a.localeCompare(b))),
    missing: missing.sort(),
};

// One species per line, as `sprite-frame-sizes.json`: greppable by id, and a
// re-dump's diff names the species that changed.
const rows = Object.entries(fixture.sprites)
    .map(([id, entry]) => `        "${id}": ${JSON.stringify(entry)}`)
    .join(',\n');
const out = join(ROOT, 'src/testing/fixtures', 'sprite-sets.json');
writeFileSync(
    out,
    `{\n    "source": ${JSON.stringify(fixture.source)},\n` +
        `    "animations": ${JSON.stringify(fixture.animations)},\n` +
        `    "sheets": ${fixture.sheets},\n` +
        `    "sprites": {\n${rows}\n    },\n` +
        `    "missing": ${JSON.stringify(fixture.missing)}\n}\n`,
);

const noDefault = Object.entries(fixture.sprites).filter(([, e]) => !e.variants[e.default]).map(([id]) => id);
const gapped = Object.values(fixture.sprites).filter(e => e.gaps).length;
const turned = Object.values(fixture.sprites).filter(e => e.directionGaps).length;
console.info(
    `sprite-sets.json: ${Object.keys(fixture.sprites).length} manifests (${missing.length} missing), ` +
        `${noDefault.length} without their default variant (${noDefault.join(', ')}), ` +
        `${gapped} with a variant short of a core animation, ` +
        `${turned} with a core sheet short of a direction (${fixture.sheets} pictures read) → ${out}`,
);

const looks = writeAltcolorLooks(fixture);
console.info(`altcolor-looks.generated.ts: ${looks.forms} altcolor forms over ${looks.species} species`);
