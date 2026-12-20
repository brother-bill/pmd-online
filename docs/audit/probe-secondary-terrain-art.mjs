#!/usr/bin/env node
/* global process, URL, console, fetch, Buffer -- a Node script; docs/audit gets no Node globals from the lint config */
/**
 * Does each dungeon's secondary terrain LOOK like what it IS?
 *
 * Discord pass dec7 (2026-12-06): "tiles that look like water do not count
 * as water", and dec18 (painnodanna, 2026-12-12): "a lot of tiles that
 * should be water are considered chasms", "Moonlit Courtyard's water and
 * ground tiles do not match with each other". All-Terrain Hiker crosses
 * water and lava, never a chasm or a wall, so a tile drawn as water that
 * the game reads as a chasm is one the player walks into and cannot cross.
 *
 * What a secondary tile IS comes from the tileset the floor wears
 * (`secondaryTerrainFor`, `features/dungeon/config/secondary-terrain.config.ts`:
 * `LAVA_TILESETS` → lava, `CHASM_TILESETS` → chasm, any other → water).
 * This probe reads those two tables and every registry row (each deeper
 * section's tileset too) from source, samples the solid middle tile of the
 * first variant's `secondary` and `wall` sections on the CDN atlas,
 * classifies the mean color (water, lava, void, or unclear), and prints each
 * tileset whose art and rule disagree, then every wall drawn as water.
 *
 * The color test is a first sort, not a verdict: read the contact sheet
 * (`--sheet`) before acting on a row. Each sheet row holds four tilesets,
 * each as wall | secondary | floor, in registry order.
 *
 * `--anim` adds the animation check: for each tileset, the share of the
 * ground pixels in its secondary EDGE tiles (pixels the floor's own middle
 * tile also has) that the atlas's animation frames repaint. Phaser draws
 * those frames over the base tile, so a share near 1 is a pool that flashes
 * the wrong bank. Lava and poison tilesets share palette entries with their
 * floor and score up to about one half; only a share near 1 is a fault.
 *
 * Usage, from apps/pmd-online:
 *
 *   node docs/audit/probe-secondary-terrain-art.mjs
 *   node docs/audit/probe-secondary-terrain-art.mjs --sheet /tmp/terrain-art.png
 *   node docs/audit/probe-secondary-terrain-art.mjs --anim
 *   node docs/audit/probe-secondary-terrain-art.mjs --assets ./assets-local   # a local CDN copy
 *   node docs/audit/probe-secondary-terrain-art.mjs --json                   # every row
 *
 * The audit, 2026-12-19 (every tileset on the dev tools' list, 145, drawn
 * as a pool in a room with the game's own autotile rules, base and
 * animation frame, and read by eye; the 2026-12-07 run of this probe had
 * read the 104 registry rows the same way):
 *
 * - The rule used to be the dungeon's theme tags (fire → lava, sky or space
 *   → chasm, else water), which cannot tell a lake from a drop. It is the
 *   tileset now, and 19 dungeons changed kind:
 *   - **Water, were chasms (14):** Pitfall Valley, Northern Range, Meteor
 *     Cave, Temporal Tower (both sections), Sky Peak Summit, Hidden Land,
 *     Sky Peak Pass, Wyvern Hill, Sky Peak 7th Pass, Spacial Cliffs, Solar
 *     Cave, Moonlit Courtyard, Hidden Highland, Future Temporal Tower (both
 *     sections). Each draws a pond, a river or, for the last four, the
 *     same scalloped water in a gray palette, never a hole.
 *   - **Water, were lava (2):** Steam Cave (a hot spring: gray water, a red
 *     rim) and Golden Chamber (teal water).
 *   - **Chasms, were water (3):** Chasm Cave, Chasm Cave Depths and Mystery
 *     Jungle Depths draw a black void.
 * - Kept: the five volcanoes are lava; Sky Tower (open sky under its
 *   clouds), Spacial Rift (both sections) and The Nightmare (a void) are
 *   chasms. Wish Cave's deep section reads orange to the color test and is
 *   a pale pool, water.
 * - **Animation (`--anim`): Moonlit Courtyard only.** Its edge frames
 *   repaint every ground pixel with a green grass bank its blue lawn does
 *   not have; the next highest share is about one half (Magma Cavern Pit's
 *   lava palette). It draws its secondary layer still
 *   (`STILL_SECONDARY_TILESETS`).
 * - The color test's one disagreement left is Sky Tower, on purpose.
 * - Walls drawn as water (9 by color, deeper sections included): Stormy Sea
 *   and Surrounded Sea draw the sea itself as the wall, as Explorers of Sky
 *   does; the others are ice, crystal, a hedge or a dark rock face. A wall is never crossed, so these are
 *   a reading problem, not a rule one.
 *
 * It reads the registry and the config's two tables with patterns rather
 * than importing them (`ruleFor` below). Change one and change the other.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { PNG } = createRequire(import.meta.url)('pngjs');

const APP = new URL('../../', import.meta.url);
const REGISTRY = new URL('src/app/shared/config/dungeon-registry.ts', APP);
const CONFIG = new URL('src/app/features/dungeon/config/secondary-terrain.config.ts', APP);
const CDN = 'https://assets.tahatime.com';
/** `solidMiddleTileIndex()`: the 47-rule table's all-neighbors tile. */
const SOLID_MIDDLE = 7;
const TILE = 24;
const SECTIONS = ['wall', 'secondary', 'floor'];

function arg(name) {
    const at = process.argv.indexOf(name);
    return at >= 0 ? process.argv[at + 1] : undefined;
}

/** One `new Set([...])` table of the config, by its name. */
function configTable(name) {
    const src = readFileSync(CONFIG, 'utf8');
    const body = new RegExp(`${name}[^=]*=\\s*new Set\\(\\[([^\\]]*)\\]`).exec(src)?.[1];
    if (body === undefined) throw new Error(`${name} not found in secondary-terrain.config.ts`);
    return new Set([...body.matchAll(/'([^']+)'/g)].map(m => m[1]));
}

const LAVA = configTable('LAVA_TILESETS');
const CHASM = configTable('CHASM_TILESETS');

/** `secondaryTerrainFor`, restated. */
function ruleFor(tileset) {
    if (LAVA.has(tileset)) return 'lava';
    if (CHASM.has(tileset)) return 'chasm';
    return 'water';
}

/** Every registry row's tileset, then each of its deeper sections' (`tileset: '...'` on the row's line). */
function registryRows() {
    const src = readFileSync(REGISTRY, 'utf8');
    const row = /def\((\d+),\s*'((?:[^'\\]|\\.)*)',\s*'([^']+)',\s*'(?:[^'\\]|\\.)*',\s*\d+,\s*\[([^\]]*)\]/;
    const rows = [];
    for (const text of src.split('\n')) {
        const m = row.exec(text);
        if (!m) continue;
        const sections = [...text.matchAll(/tileset: '([^']+)'/g)].map(s => s[1]);
        for (const tileset of [m[3], ...sections]) {
            rows.push({
                index: Number(m[1]),
                name: m[2].replace(/\\'/g, "'"),
                tileset,
                tags: m[4]
                    .split(',')
                    .map(tag => tag.trim().replace(/'/g, ''))
                    .filter(Boolean),
            });
        }
    }
    return rows;
}

async function readAsset(path) {
    const local = arg('--assets');
    if (local) return readFileSync(new URL(path, new URL(`${local.replace(/\/$/, '')}/`, `file://${process.cwd()}/`)));
    const response = await fetch(`${CDN}/${path}`);
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
}

function hsv([r, g, b]) {
    const [R, G, B] = [r / 255, g / 255, b / 255];
    const max = Math.max(R, G, B);
    const d = max - Math.min(R, G, B);
    let h = 0;
    if (d > 0) {
        if (max === R) h = ((G - B) / d) % 6;
        else if (max === G) h = (B - R) / d + 2;
        else h = (R - G) / d + 4;
    }
    return { h: (h * 60 + 360) % 360, s: max === 0 ? 0 : d / max, v: max };
}

/** What a mean color reads as. Thresholds are set on the 104 tilesets of 2026-12-07. */
function looksLike(mean) {
    if (!mean) return 'none';
    const { h, s, v } = hsv(mean);
    if (v < 0.12) return 'void';
    if ((h <= 40 || h >= 340) && s > 0.6 && v > 0.5) return 'lava';
    // Pale water (Northern Range, Wyvern Hill) is light and barely blue.
    if (h >= 165 && h <= 250 && ((s > 0.3 && v > 0.35) || (s > 0.18 && v > 0.6))) return 'water';
    return 'unclear';
}

async function sample(row, sheet, slot) {
    const atlas = JSON.parse((await readAsset(`tilesets/${row.tileset}/dungeon-atlas.json`)).toString('utf8'));
    const png = PNG.sync.read(await readAsset(`tilesets/${row.tileset}/dungeon-atlas.png`));
    const out = {};
    SECTIONS.forEach((section, column) => {
        const frame = atlas.frames[`tileset_0_${section}_${SOLID_MIDDLE}`]?.frame;
        if (!frame) {
            out[section] = null;
            return;
        }
        const sum = [0, 0, 0];
        for (let y = 0; y < TILE; y++) {
            for (let x = 0; x < TILE; x++) {
                const from = ((frame.y + y) * png.width + frame.x + x) * 4;
                for (let c = 0; c < 3; c++) sum[c] += png.data[from + c];
                if (sheet) {
                    const ox = (slot % 4) * (TILE * 3 + 8) + column * TILE;
                    const oy = Math.floor(slot / 4) * (TILE + 4);
                    const to = ((oy + y) * sheet.width + ox + x) * 4;
                    for (let c = 0; c < 4; c++) sheet.data[to + c] = png.data[from + c];
                }
            }
        }
        out[section] = sum.map(total => Math.round(total / (TILE * TILE)));
    });
    if (process.argv.includes('--anim')) out.anim = animShare(atlas, png);
    return out;
}

/**
 * The share of the secondary edge tiles' ground pixels (colors the floor's
 * middle tile also has) that the animation frames drawn over them repaint.
 * Null when the secondary layer does not animate or has no ground pixels.
 */
function animShare(atlas, png) {
    const pixels = frame => {
        const out = [];
        for (let y = 0; y < TILE; y++) {
            for (let x = 0; x < TILE; x++) {
                const at = ((frame.y + y) * png.width + frame.x + x) * 4;
                out.push([png.data[at], png.data[at + 1], png.data[at + 2], png.data[at + 3]]);
            }
        }
        return out;
    };
    const floor = atlas.frames[`tileset_0_floor_${SOLID_MIDDLE}`]?.frame;
    if (!floor) return null;
    const ground = new Set(pixels(floor).map(p => p.slice(0, 3).join(',')));
    const names = Object.keys(atlas.frames);
    let seen = 0;
    let repainted = 0;
    for (let index = 0; index < 48; index++) {
        const base = atlas.frames[`tileset_0_secondary_${index}`]?.frame;
        if (!base) continue;
        const under = pixels(base);
        const frames = names.filter(n => /^tileset_0_frame\d+_/.test(n) && n.endsWith(`_secondary_${index}`));
        for (const name of frames) {
            const over = pixels(atlas.frames[name].frame);
            under.forEach((pixel, i) => {
                if (!ground.has(pixel.slice(0, 3).join(','))) return;
                seen++;
                if (over[i][3] < 128) return;
                const diff = Math.abs(over[i][0] - pixel[0]) + Math.abs(over[i][1] - pixel[1]) + Math.abs(over[i][2] - pixel[2]);
                if (diff > 40) repainted++;
            });
        }
    }
    return seen ? repainted / seen : null;
}

const rows = registryRows();
const sheetPath = arg('--sheet');
const sheet = sheetPath
    ? new PNG({ width: (TILE * 3 + 8) * 4, height: Math.ceil(rows.length / 4) * (TILE + 4) })
    : null;

const results = [];
for (const [slot, row] of rows.entries()) {
    const means = await sample(row, sheet, slot);
    results.push({
        ...row,
        rule: ruleFor(row.tileset),
        secondaryLooks: looksLike(means.secondary),
        wallLooks: looksLike(means.wall),
        means,
    });
}
if (sheet) writeFileSync(sheetPath, PNG.sync.write(sheet));

if (process.argv.includes('--json')) {
    console.log(JSON.stringify(results, null, 2));
} else {
    const line = r =>
        `${String(r.index).padStart(3)}  ${r.name.padEnd(22)} ${r.tileset.padEnd(20)} [${r.tags.join(', ')}]`;
    // A void (black) secondary reads as the drop a chasm is.
    const reads = { water: 'water', lava: 'lava', void: 'chasm' };
    const disagree = results.filter(r => reads[r.secondaryLooks] && reads[r.secondaryLooks] !== r.rule);
    console.log(`Secondary terrain whose art disagrees with its rule (${disagree.length} of ${results.length}):`);
    for (const r of disagree) console.log(`${line(r)}  looks ${r.secondaryLooks}, is ${r.rule}`);
    const unclear = results.filter(r => r.secondaryLooks === 'unclear');
    console.log(`\nSecondary terrain the color test cannot place (${unclear.length}, read the sheet):`);
    for (const r of unclear) console.log(`${line(r)}  is ${r.rule}, mean ${JSON.stringify(r.means.secondary)}`);
    const wetWalls = results.filter(r => r.wallLooks === 'water');
    console.log(`\nWalls drawn as water (${wetWalls.length}; a wall is never crossed, Hiker or not):`);
    for (const r of wetWalls) console.log(`${line(r)}  mean ${JSON.stringify(r.means.wall)}`);
    if (process.argv.includes('--anim')) {
        const animated = results.filter(r => r.means.anim !== null && r.means.anim !== undefined);
        animated.sort((a, b) => b.means.anim - a.means.anim);
        console.log(`\nSecondary edge ground repainted by the animation frames (highest first; near 1 is a fault):`);
        for (const r of animated.slice(0, 10)) console.log(`${line(r)}  ${r.means.anim.toFixed(2)}`);
    }
    if (sheetPath) console.log(`\nContact sheet: ${sheetPath}`);
}
