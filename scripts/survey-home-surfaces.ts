/**
 * Survey every dungeon tileset's atlas for the tiles a 3D room surface could
 * be built from (#4727, ticket T1: tooling and evidence, nothing the game
 * draws changes). The owner, 2026-11-23: the 3D room's walls and floors are
 * one dungeon tile on a grid.
 *
 * The survey itself is `surveySurfaceFrames`
 * (`src/app/features/home/view-3d/home/home-3d-surface-frames.ts`, with a
 * unit spec); this file is only the I/O around it, the same shape as
 * `gate-thumbs.ts`.
 *
 * For every tileset in `DUNGEON_REGISTRY` it writes, under `--out`:
 *   survey.json   tile size, and per section (wall, floor) the solid-middle
 *                 variants, the straight edges a wall face needs (open to
 *                 the south, open to the north) and which of them animate;
 *   survey.md     the same as a table, with the index verdict on top;
 *   before/index-0-vs-7.png
 *                 for the `--cut` tilesets (five by default, Tiny Woods
 *                 first), one row each: wall 0, wall 7, wall 13, wall 1,
 *                 floor 0, floor 7, each tile at 4x. It is the evidence
 *                 for which index is the solid middle.
 *
 * `survey.md` is regenerated whole, so the verdict paragraph lives in this
 * file (`VERDICT`): keep it true to the PNG when re-running.
 *
 * Run:
 *   pnpm run survey:home-surfaces                     # atlases from the live CDN
 *   pnpm run survey:home-surfaces -- --from <dir>     # <dir>/<Tileset>/dungeon-atlas.{png,json}
 *   pnpm run survey:home-surfaces -- --out <dir>      # default: docs/art/home-surfaces
 *   pnpm run survey:home-surfaces -- --cut TinyWoods,MtBlaze
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { DUNGEON_REGISTRY } from '../src/app/shared/config/dungeon-registry.ts';
import { gateThumbTilesets } from '../src/app/features/dungeon/lib/gate/gate-thumb.ts';
import {
    SURFACE_SECTIONS,
    surfaceFrameIndices,
    surveySurfaceFrames,
    type SectionSurfaceFrames,
    type SurfaceRoleFrames,
} from '../src/app/features/home/view-3d/home/home-3d-surface-frames.ts';
import { decodePng } from '../src/app/shared/lib/wardrobe/wardrobe-art.ts';
import { blank, blit, crop, encodePng, type Rgba } from './assets/png.ts';
import { assetBase, DEFAULT_ASSET_BASE } from './assets/asset-base.ts';

const ASSET_BASE = assetBase();
const DEFAULT_CUT = ['TinyWoods', 'MtBlaze', 'FrostyForest', 'BuriedRelic1', 'SurroundedSea'];
/** Each cut tile is drawn this many times its size, nearest pixel. */
const CUT_SCALE = 4;
const CUT_GAP = 4;
/** The cut's columns: section and index. */
const CUT_COLUMNS: readonly { section: 'wall' | 'floor'; index: number }[] = [
    { section: 'wall', index: 0 },
    { section: 'wall', index: 7 },
    { section: 'wall', index: 13 },
    { section: 'wall', index: 1 },
    { section: 'floor', index: 0 },
    { section: 'floor', index: 7 },
];
const CUT_FILE = 'before/index-0-vs-7.png';

/**
 * What the cut shows, written after looking at it (2026-11-23, live CDN).
 * The table's answer is pinned by `home-3d-surface-frames.spec.ts`; this is
 * whether the art agrees.
 */
const VERDICT = [
    '**Index 7 is the solid middle; index 0 is a corner.** The 47-rule table in',
    '`DungeonTileSelector` gives index 7 for a cell whose eight neighbors are all',
    'its own terrain, and index 0 for one whose east, south and south-east',
    'neighbors are (a mass\'s top-left corner). The cut agrees, in all five rows of',
    `[\`${CUT_FILE}\`](${CUT_FILE}):`,
    '',
    '- wall 0 carries the wall\'s rim along its top and left sides, and only its',
    '  bottom-right is the open texture; wall 7 is that texture edge to edge;',
    '- floor 0 differs from floor 7 only toward its top and left (pebbles, a rim',
    '  or shading where the wall would meet it); its bottom-right quarter matches',
    '  floor 7 in every row (measured: no pixel off by more than 30 in summed RGB);',
    '- wall 13 has its rim along the bottom (open to the south) and wall 1 along',
    '  the top (open to the north): the two straight edges a wall face needs.',
    '',
    'So `home-3d-art.ts`, `interior-set.ts` and `gate-thumb.ts`, which draw `_0`',
    'as "the solid middle", draw a top-left corner tile on a grid. T2 (#4730) and',
    'T6 (#4731) read this.',
].join('\n');

interface Args {
    from: string | null;
    out: string;
    cut: string[];
}

function parseArgs(argv: readonly string[]): Args {
    const args: Args = { from: null, out: join(import.meta.dirname, '..', 'docs/art/home-surfaces'), cut: DEFAULT_CUT };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--from') args.from = argv[++i] ?? null;
        else if (arg === '--out') args.out = argv[++i] ?? args.out;
        else if (arg === '--cut') args.cut = (argv[++i] ?? '').split(',').filter(Boolean);
    }
    return args;
}

async function readAsset(args: Args, tileset: string, file: string): Promise<Uint8Array> {
    if (args.from) return new Uint8Array(readFileSync(join(args.from, tileset, file)));
    const url = `${ASSET_BASE}/tilesets/${tileset}/${file}`;
    let last: unknown = null;
    for (let attempt = 0; attempt < 3; attempt++) {
        try {
            const response = await fetch(url);
            if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
            return new Uint8Array(await response.arrayBuffer());
        } catch (error) {
            last = error;
        }
    }
    throw last;
}

interface AtlasFrame {
    x: number;
    y: number;
    w: number;
    h: number;
}

/** TexturePacker hash, array, or Phaser multi-atlas: all three name a `frame` per filename. */
function framesOf(json: unknown): Record<string, AtlasFrame> {
    const out: Record<string, AtlasFrame> = {};
    const take = (name: unknown, entry: unknown): void => {
        const frame = (entry as { frame?: AtlasFrame } | undefined)?.frame;
        if (typeof name === 'string' && frame) out[name] = frame;
    };
    const root = json as { frames?: unknown; textures?: { frames?: unknown }[] };
    const lists = root.textures ? root.textures.map(texture => texture.frames) : [root.frames];
    for (const frames of lists) {
        if (Array.isArray(frames)) for (const entry of frames) take((entry as { filename?: unknown }).filename, entry);
        else if (frames && typeof frames === 'object') for (const [name, entry] of Object.entries(frames)) take(name, entry);
    }
    return out;
}

interface RoleRecord {
    index: number;
    variants: readonly string[];
    animatedVariants: readonly string[];
}

interface SectionRecord {
    solidMiddle: RoleRecord;
    edges: { openSouth: RoleRecord; openNorth: RoleRecord };
    animatedIndices: readonly number[];
}

interface TilesetRecord {
    tileset: string;
    /** The atlas's own tile size in px, from a wall or floor base frame; null when it has neither. */
    tileSize: { w: number; h: number } | null;
    wall: SectionRecord;
    floor: SectionRecord;
}

const roleRecord = (role: SurfaceRoleFrames): RoleRecord => ({
    index: role.index,
    variants: role.variants,
    animatedVariants: role.animatedVariants,
});

const sectionRecord = (section: SectionSurfaceFrames): SectionRecord => ({
    solidMiddle: roleRecord(section.solidMiddle),
    edges: { openSouth: roleRecord(section.edges.openSouth), openNorth: roleRecord(section.edges.openNorth) },
    animatedIndices: section.animatedIndices,
});

function tileSizeOf(frames: Record<string, AtlasFrame>, record: { wall: SectionSurfaceFrames; floor: SectionSurfaceFrames }) {
    for (const section of SURFACE_SECTIONS) {
        const name = record[section].solidMiddle.frames[0];
        if (name && frames[name]) return { w: frames[name].w, h: frames[name].h };
    }
    const any = Object.entries(frames).find(([name]) => /_(wall|floor)_\d+$/.test(name));
    return any ? { w: any[1].w, h: any[1].h } : null;
}

function scaleNearest(src: Rgba, factor: number): Rgba {
    const out = blank(src.width * factor, src.height * factor);
    for (let y = 0; y < out.height; y++) {
        for (let x = 0; x < out.width; x++) {
            const from = (Math.floor(y / factor) * src.width + Math.floor(x / factor)) * 4;
            out.data.set(src.data.subarray(from, from + 4), (y * out.width + x) * 4);
        }
    }
    return out;
}

/** One row per tileset, one column per `CUT_COLUMNS` entry; a missing frame is left dark. */
function composeCut(rows: readonly { atlas: Rgba; frames: Record<string, AtlasFrame> }[]): Rgba {
    const tile = Math.max(...rows.map(row => row.frames['tileset_0_wall_7']?.w ?? 24)) * CUT_SCALE;
    const width = CUT_GAP + CUT_COLUMNS.length * (tile + CUT_GAP);
    const height = CUT_GAP + rows.length * (tile + CUT_GAP);
    const sheet = blank(width, height);
    for (let i = 0; i < sheet.data.length; i += 4) sheet.data.set([27, 27, 36, 255], i);
    rows.forEach((row, r) => {
        CUT_COLUMNS.forEach((column, c) => {
            const frame = row.frames[`tileset_0_${column.section}_${column.index}`];
            if (!frame) return;
            const cell = scaleNearest(crop(row.atlas, frame.x, frame.y, frame.w, frame.h), CUT_SCALE);
            blit(sheet, cell, CUT_GAP + c * (tile + CUT_GAP), CUT_GAP + r * (tile + CUT_GAP));
        });
    });
    return sheet;
}

const list = (values: readonly string[]): string => (values.length > 0 ? values.join(', ') : '—');

function markdown(records: readonly TilesetRecord[], cut: readonly string[], source: string): string {
    const indices = surfaceFrameIndices();
    const has = (role: RoleRecord): string => (role.variants.length > 0 ? `${role.index} ✓` : `${role.index} ✗`);
    const animated = (section: SectionRecord): string =>
        section.animatedIndices.length > 0 ? section.animatedIndices.join(', ') : '—';
    const lines = [
        '# 3D home room surfaces: atlas survey',
        '',
        `Written by \`pnpm run survey:home-surfaces\` (\`scripts/survey-home-surfaces.ts\`) from ${source}.`,
        'Part of #4727 (T1). Evidence only: nothing the game draws changed.',
        '',
        '## Which frame is the solid middle',
        '',
        VERDICT,
        '',
        `![Wall 0, wall 7, wall 13, wall 1, floor 0, floor 7, variant 0, at ${CUT_SCALE}x](${CUT_FILE})`,
        '',
        `Rows, top to bottom: ${cut.join(', ')}. Columns, left to right: ${CUT_COLUMNS.map(c => `${c.section} ${c.index}`).join(', ')}`,
        `(variant 0, each tile at ${CUT_SCALE}x).`,
        '',
        '## The indices',
        '',
        'From `DungeonTileSelector.getTileIndexFromMask`, pinned by `home-3d-surface-frames.spec.ts`:',
        '',
        '| Role | Mask | Index |',
        '|---|---|---|',
        `| Solid middle | all eight neighbors | ${indices.solidMiddle} |`,
        `| Edge open to the south (a wall face's bottom) | NW, N, NE, W, E | ${indices.openSouth} |`,
        `| Edge open to the north (a wall face's top) | W, E, SW, S, SE | ${indices.openNorth} |`,
        '',
        '## Every tileset',
        '',
        `${records.length} tilesets. "Middles" is how many variants carry the solid middle; an edge column`,
        'reads index ✓ when variant 0 or any other carries it; "Animated" lists which of the three',
        'indices animate in any variant. The per-variant lists are in [`survey.json`](survey.json).',
        '',
        '| Tileset | Tile px | Wall middles | Wall S edge | Wall N edge | Wall animated | Floor middles | Floor S edge | Floor N edge | Floor animated |',
        '|---|---|---|---|---|---|---|---|---|---|',
        ...records.map(r =>
            [
                r.tileset,
                r.tileSize ? `${r.tileSize.w}×${r.tileSize.h}` : '—',
                String(r.wall.solidMiddle.variants.length),
                has(r.wall.edges.openSouth),
                has(r.wall.edges.openNorth),
                animated(r.wall),
                String(r.floor.solidMiddle.variants.length),
                has(r.floor.edges.openSouth),
                has(r.floor.edges.openNorth),
                animated(r.floor),
            ].join(' | '),
        ).map(row => `| ${row} |`),
        '',
        '## Totals',
        '',
        ...summary(records),
        '',
        '## Before captures',
        '',
        '[`before/`](before/) holds the 3D room as it drew each swatch on the day of this survey',
        '(`scripts/capture-home-3d-surfaces.cjs`): contact sheets `sheet-both-NN.jpg`, each room',
        'wearing one tileset\'s wall AND floor swatch, so every wall and floor swatch is on a sheet;',
        'and `capture.json` with what each apply returned. They are the "before" the later tickets',
        'compare against.',
        '',
    ];
    return lines.join('\n');
}

function summary(records: readonly TilesetRecord[]): string[] {
    const out: string[] = [];
    for (const section of SURFACE_SECTIONS) {
        const middles = records.map(r => r[section].solidMiddle.variants.length);
        const counts = new Map<number, number>();
        for (const n of middles) counts.set(n, (counts.get(n) ?? 0) + 1);
        const spread = [...counts.entries()]
            .sort((a, b) => b[0] - a[0])
            .map(([n, k]) => `${k} ${k === 1 ? 'tileset has' : 'tilesets have'} ${n}`)
            .join(', ');
        const south = records.filter(r => r[section].edges.openSouth.variants.length > 0).length;
        const north = records.filter(r => r[section].edges.openNorth.variants.length > 0).length;
        const anim = records.filter(r => r[section].animatedIndices.length > 0).map(r => r.tileset);
        out.push(
            `- **${section}**: solid-middle variants: ${spread}. The south edge in ${south} of ${records.length},`,
            `  the north edge in ${north} of ${records.length}; animated at one of the three indices in ${anim.length}` +
                (anim.length > 0 ? ` (${list(anim)}).` : '.'),
        );
    }
    return out;
}

async function main(): Promise<void> {
    const args = parseArgs(process.argv.slice(2));
    const tilesets = gateThumbTilesets(DUNGEON_REGISTRY);
    const records: TilesetRecord[] = [];
    const failed: string[] = [];
    const cutRows = new Map<string, { atlas: Rgba; frames: Record<string, AtlasFrame> }>();
    const queue = [...tilesets];
    const worker = async (): Promise<void> => {
        for (let tileset = queue.shift(); tileset; tileset = queue.shift()) {
            try {
                const json = await readAsset(args, tileset, 'dungeon-atlas.json');
                const frames = framesOf(JSON.parse(new TextDecoder().decode(json)));
                const survey = surveySurfaceFrames(Object.keys(frames));
                records.push({
                    tileset,
                    tileSize: tileSizeOf(frames, survey),
                    wall: sectionRecord(survey.wall),
                    floor: sectionRecord(survey.floor),
                });
                if (args.cut.includes(tileset)) {
                    const png = await readAsset(args, tileset, 'dungeon-atlas.png');
                    const atlas = decodePng(png, data => new Uint8Array(inflateSync(data)));
                    cutRows.set(tileset, { atlas, frames });
                }
            } catch (error) {
                failed.push(`${tileset}: ${String(error)}`);
            }
        }
    };
    await Promise.all(Array.from({ length: 8 }, worker));
    // Registry order, so a re-run diffs cleanly.
    records.sort((a, b) => tilesets.indexOf(a.tileset) - tilesets.indexOf(b.tileset));
    const tree = ASSET_BASE === DEFAULT_ASSET_BASE ? 'the live CDN' : 'the asset tree';
    const source = args.from ? `atlases under \`${args.from}\`` : `${tree} (\`${ASSET_BASE}\`)`;
    mkdirSync(join(args.out, 'before'), { recursive: true });
    writeFileSync(
        join(args.out, 'survey.json'),
        JSON.stringify(
            {
                ticket: '#4727 T1',
                source: args.from ? 'local' : ASSET_BASE,
                date: new Date().toISOString().slice(0, 10),
                indices: surfaceFrameIndices(),
                count: records.length,
                failed,
                tilesets: records,
            },
            null,
            1,
        ) + '\n',
    );
    const cut = args.cut.filter(name => cutRows.has(name));
    if (cut.length > 0) writeFileSync(join(args.out, CUT_FILE), encodePng(composeCut(cut.map(name => cutRows.get(name)!))));
    writeFileSync(join(args.out, 'survey.md'), markdown(records, cut, source));
    console.log(`Surveyed ${records.length} of ${tilesets.length} tilesets into ${args.out} (cut: ${cut.join(', ') || 'none'}).`);
    if (failed.length > 0) {
        console.error(`\n${failed.length} failed:`);
        for (const line of failed) console.error(`  ${line}`);
        process.exitCode = 1;
    }
}

void main();
