/**
 * Sync shadow-sizes.generated.ts with the CDN's `ShadowSize` (owner
 * 2026-12-24, page row w241).
 *
 * SpriteCollab gives every sprite a `ShadowSize` in its `AnimData.xml`: 0
 * small, 1 medium, 2 large. The CDN carries that file beside every variant's
 * sheets, so this sweep reads it for the Substitute (dex 0) and each dex
 * number 1..1025, every form and coat, and REWRITES
 * src/app/shared/config/shadow-sizes.generated.ts.
 *
 * The fourth size is measured here, so the game never measures a body: a
 * LARGE one whose idle front frame (Idle's first frame facing down; Walk's
 * for a sheet with no Idle) draws at least `VERY_LARGE_MIN_WIDTH` px of
 * opaque width is `veryLarge` (Groudon, Kyogre, Wailord).
 *
 *   pnpm run sync:shadow-sizes            # rewrite the file
 *   pnpm run sync:shadow-sizes --dry-run  # the sweep and its counts only
 *
 * Run it after new sprites are uploaded, with `sync:sprite-coverage`.
 *
 * A sprite with no readable `ShadowSize` is not listed, which the game reads
 * as its base form's size, and medium for a species with none at all. A file
 * the CDN gave no answer for stops the run before anything is written
 * (`scripts/assets/cdn-retry.ts`).
 */
import { writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pngjs from 'pngjs';
import { assetBase } from './assets/asset-base.ts';
import { defaultCdnClient, describeAnswer } from './assets/cdn-retry.ts';
import { MISSING_SPRITE_DEX_NOS } from '../src/app/shared/config/sprite-coverage.ts';
import type { ShadowSize } from '../src/app/shared/config/shadow-sizes.generated.ts';

const MAX_DEX = 1025;
const CONCURRENCY = 16;

/** A large body at least this wide on its idle front frame stands on the very large circle (owner 2026-12-24). */
export const VERY_LARGE_MIN_WIDTH = 38;

export const SHADOW_SIZES_FILE = join(dirname(fileURLToPath(import.meta.url)), '../src/app/shared/config/shadow-sizes.generated.ts');

/** `ShadowSize` as `AnimData.xml` numbers it. */
const SIZES: readonly ShadowSize[] = ['small', 'medium', 'large'];

/** The size an `AnimData.xml` names, or null when it names none of the three. */
export function parseShadowSize(xml: string): ShadowSize | null {
    const match = /<ShadowSize>\s*(\d+)\s*<\/ShadowSize>/.exec(xml);
    return match ? (SIZES[Number(match[1])] ?? null) : null;
}

export interface Rgba {
    readonly data: ArrayLike<number>;
    readonly width: number;
}

/** The opaque columns' span of one atlas rect, 0 for an empty one. */
export function opaqueWidth(image: Rgba, rect: { x: number; y: number; w: number; h: number }): number {
    let left = Infinity;
    let right = -Infinity;
    for (let y = rect.y; y < rect.y + rect.h; y++) {
        for (let x = rect.x; x < rect.x + rect.w; x++) {
            if (image.data[(y * image.width + x) * 4 + 3] === 0) continue;
            left = Math.min(left, x);
            right = Math.max(right, x);
        }
    }
    return right < left ? 0 : right - left + 1;
}

/** The table's size with the fourth class in it: `width` is the idle front frame's opaque width. */
export function withVeryLarge(size: ShadowSize, width: number): ShadowSize {
    return size === 'large' && width >= VERY_LARGE_MIN_WIDTH ? 'veryLarge' : size;
}

/** Every variant's size by manifest id (`0000`, `0001/0001`), per dex number; null where the sprite names none. */
export type Sweep = ReadonlyMap<number, ReadonlyMap<string, ShadowSize | null>>;

export interface ShadowSizeTable {
    /** The base form's size per dex number, medium left out. */
    species: Record<Exclude<ShadowSize, 'medium'>, number[]>;
    /** `<4-digit dex>/<variant id>`: the forms and coats that differ from what they inherit. */
    forms: Record<string, ShadowSize>;
}

/**
 * The compact table: each species' base form, then only the variants whose
 * size is not the one they inherit (`0001/0001` from `0001`, `0001` from the
 * base form), the order `shadowSizeOf` looks them up in.
 */
export function buildTable(sweep: Sweep): ShadowSizeTable {
    const table: ShadowSizeTable = { species: { small: [], large: [], veryLarge: [] }, forms: {} };
    for (const [dex, variants] of [...sweep].sort(([a], [b]) => a - b)) {
        const base = variants.get('0000') ?? [...variants.values()].find(size => size !== null) ?? 'medium';
        if (base !== 'medium') table.species[base].push(dex);
        const listed = new Map<string, ShadowSize>();
        const inherited = (id: string): ShadowSize => {
            for (let up = id.lastIndexOf('/'); up > 0; up = id.lastIndexOf('/', up - 1)) {
                const size = listed.get(id.slice(0, up));
                if (size) return size;
            }
            return base;
        };
        for (const [id, size] of [...variants].sort(([a], [b]) => a.localeCompare(b))) {
            if (size === null || size === inherited(id)) continue;
            listed.set(id, size);
            table.forms[`${String(dex).padStart(4, '0')}/${id}`] = size;
        }
    }
    return table;
}

function numberLines(ids: readonly number[]): string {
    const lines: string[] = [];
    for (let i = 0; i < ids.length; i += 18) lines.push('    ' + ids.slice(i, i + 18).join(', ') + ',');
    return lines.join('\n');
}

export function renderTable(table: ShadowSizeTable, today: string): string {
    const set = (name: string, doc: string, ids: readonly number[]) =>
        `/** ${doc} */\nexport const ${name}: ReadonlySet<number> = new Set<number>([\n${numberLines(ids)}\n]);\n`;
    return `/**
 * How big a shadow each Pokémon stands on: SpriteCollab's \`ShadowSize\`
 * (\`AnimData.xml\`: 0 small, 1 medium, 2 large) as of the ${today} sweep of
 * the CDN, plus \`veryLarge\` for a large one whose idle front frame is at
 * least ${VERY_LARGE_MIN_WIDTH} px wide. Dex 0 is the Substitute.
 *
 * GENERATED FILE, do not hand-edit: \`pnpm run sync:shadow-sizes\` rewrites
 * it. Read it through \`shadowSizeOf\` (\`entity-shadow.config.ts\`), which
 * knows what a form inherits and that a species listed nowhere is medium.
 */
export type ShadowSize = 'small' | 'medium' | 'large' | 'veryLarge';

${set('SMALL_SHADOW_DEX_NOS', 'Species whose base form is small.', table.species.small)}
${set('LARGE_SHADOW_DEX_NOS', 'Species whose base form is large.', table.species.large)}
${set('VERY_LARGE_SHADOW_DEX_NOS', 'Species whose base form is very large.', table.species.veryLarge)}
/** \`<dex>/<variant id>\` of each form or coat whose size is not the one it inherits. */
export const FORM_SHADOW_SIZES: Readonly<Record<string, ShadowSize>> = {
${Object.entries(table.forms).map(([id, size]) => `    '${id}': '${size}',`).join('\n')}
};
`;
}

interface Manifest {
    variants?: Record<string, { metadata?: { path?: string }; animations?: Record<string, { files?: { Anim?: { image: string; json: string } } }> }>;
}

interface Tree {
    /** The file, or null when the tree does not have it; throws when it gave no answer. */
    get(path: string): Promise<Response | null>;
}

/** Every variant's size for one dex number, or null without a manifest. */
async function sweepSpecies(dex: number, tree: Tree): Promise<Map<string, ShadowSize | null> | null> {
    const id = String(dex).padStart(4, '0');
    const manifest = (await (await tree.get(`sprites/${id}/manifest.json`))?.json()) as Manifest | undefined;
    if (!manifest?.variants) return null;
    const out = new Map<string, ShadowSize | null>();
    for (const [variantId, variant] of Object.entries(manifest.variants)) {
        const dir = `sprites/${id}/${variant.metadata?.path ?? variantId}`;
        const xml = await tree.get(`${dir}/AnimData.xml`);
        const size = xml ? parseShadowSize(await xml.text()) : null;
        out.set(variantId, size === 'large' ? withVeryLarge(size, await idleWidth(dir, variant.animations, tree)) : size);
    }
    return out;
}

async function idleWidth(dir: string, animations: NonNullable<Manifest['variants']>[string]['animations'], tree: Tree): Promise<number> {
    const files = (animations?.['Idle'] ?? animations?.['Walk'])?.files?.Anim;
    if (!files) return 0;
    const [json, png] = await Promise.all([tree.get(`${dir}/${files.json}`), tree.get(`${dir}/${files.image}`)]);
    if (!json || !png) return 0;
    const atlas = (await json.json()) as { frames: Record<string, { frame: { x: number; y: number; w: number; h: number } }> };
    const front = Object.entries(atlas.frames).find(([name]) => name.endsWith('_000_000.png'))?.[1].frame;
    return front ? opaqueWidth(pngjs.PNG.sync.read(Buffer.from(await png.arrayBuffer())), front) : 0;
}

export async function sweepAll(tree: Tree, log: (line: string) => void): Promise<Sweep> {
    const dexNos = [0, ...Array.from({ length: MAX_DEX }, (_, i) => i + 1).filter(dex => !MISSING_SPRITE_DEX_NOS.has(dex))];
    const out = new Map<number, ReadonlyMap<string, ShadowSize | null>>();
    for (let i = 0; i < dexNos.length; i += CONCURRENCY) {
        await Promise.all(
            dexNos.slice(i, i + CONCURRENCY).map(async dex => {
                const variants = await sweepSpecies(dex, tree);
                if (variants) out.set(dex, variants);
                else log(`${dex}: no sprite manifest`);
            }),
        );
        log(`…${Math.min(i + CONCURRENCY, dexNos.length)}/${dexNos.length}`);
    }
    return out;
}

async function main(argv: readonly string[]): Promise<void> {
    const dryRun = argv.includes('--dry-run');
    for (const arg of argv) if (arg !== '--dry-run') throw new Error(`Unknown argument: ${arg} (the one flag is --dry-run)`);
    const base = assetBase();
    const cdn = defaultCdnClient();
    const tree: Tree = {
        async get(path) {
            const answer = await cdn.request(`${base}/${path}`, 'GET');
            if (answer.kind === 'ok') return answer.response;
            if (answer.kind === 'absent') return null;
            throw new Error(`${path}: ${describeAnswer(answer)}. Nothing was written; run it again once the CDN answers.`);
        },
    };
    const sweep = await sweepAll(tree, line => console.error(line));
    const unknown = [...sweep].flatMap(([dex, variants]) => [...variants].filter(([, size]) => size === null).map(([id]) => `${dex}/${id}`));
    const table = buildTable(sweep);
    const { small, large, veryLarge } = table.species;
    console.log(`${sweep.size} species: ${small.length} small, ${large.length} large, ${veryLarge.length} very large, the rest medium.`);
    console.log(`Very large: ${veryLarge.join(', ')}`);
    console.log(`${Object.keys(table.forms).length} forms differ from their base.`);
    console.log(`No ShadowSize (${unknown.length}): ${unknown.join(', ') || 'none'}`);
    if (dryRun) return;
    writeFileSync(SHADOW_SIZES_FILE, renderTable(table, new Date().toISOString().slice(0, 10)));
    console.error(`Rewrote ${SHADOW_SIZES_FILE}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    main(process.argv.slice(2)).catch((error: unknown) => {
        console.error(error instanceof Error ? error.message : error);
        process.exit(1);
    });
}
