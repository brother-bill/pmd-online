#!/usr/bin/env node
/* global process, URL, console, fetch, Buffer -- a Node script; docs/audit gets no Node globals from the lint config */
/**
 * Does each dungeon's secondary terrain LOOK like what it IS?
 *
 * Discord pass dec7 (2026-12-06): "tiles that look like water do not count
 * as water". All-Terrain Hiker crosses water and lava, never a chasm or a
 * wall, so a tile drawn as water that the game reads as a chasm (or as a
 * wall) is one the player walks into and cannot cross.
 *
 * What a secondary tile IS comes from the dungeon's theme tags
 * (`secondaryTerrainFor`, `features/dungeon/config/secondary-terrain.config.ts`:
 * fire → lava, sky or space → chasm, anything else → water). What it LOOKS
 * like comes from the tileset art, a different source (the CDN's
 * `tilesets/<name>/dungeon-atlas.*`), and nothing ties the two together.
 * This probe reads every registry row, samples the solid middle tile of
 * the first variant's `secondary` and `wall` sections, classifies the
 * mean color (water, lava, void, or unclear), and prints each row whose
 * art and rule disagree, then every wall drawn as water.
 *
 * The color test is a first sort, not a verdict: read the contact sheet
 * (`--sheet`) before acting on a row. Each sheet row holds four dungeons,
 * each as wall | secondary | floor, in registry order.
 *
 * Usage, from apps/pmd-online:
 *
 *   node docs/audit/probe-secondary-terrain-art.mjs
 *   node docs/audit/probe-secondary-terrain-art.mjs --sheet /tmp/terrain-art.png
 *   node docs/audit/probe-secondary-terrain-art.mjs --assets ./assets-local   # a local CDN copy
 *   node docs/audit/probe-secondary-terrain-art.mjs --json                   # every row
 *
 * What it found on 2026-12-07 (all 104 rows, every flagged row read by eye
 * on the sheet; no code changed for it, see "What to do" below):
 *
 * - **Drawn as water, read as a chasm (11).** The `sky`/`space` rule takes
 *   these, but their art is a pond or a river with sparkle on it: Pitfall
 *   Valley, Northern Range, Meteor Cave, Temporal Tower, Hidden Land, Sky
 *   Peak Pass, Wyvern Hill, Sky Peak 7th Pass, Solar Cave, Moonlit
 *   Courtyard and Hidden Highland. This is the Discord report: an
 *   All-Terrain Hiker (and a Water type, a Ghost) walks up to water it
 *   cannot enter, since a chasm is fliers only. Sky Tower is flagged by
 *   the color test but reads as open sky under clouds, which a chasm is.
 * - **Drawn as water, read as lava (2).** Steam Cave (a hot spring: gray
 *   water, a red rim) and Golden Chamber (teal water). A Water type cannot
 *   cross what looks like its own element, and a Flying type is burned by it.
 * - **Drawn as a pit, read as water (3).** Chasm Cave, Chasm Cave Depths
 *   and Mystery Jungle Depths draw a black void, and a Water type swims it.
 * - **Unclear (gray or dark stone): Sky Peak Summit, Spacial Cliffs,
 *   Future Temporal Tower** (all chasm by rule, and plausibly a drop), and
 *   the dark or green pools of the water rows, which read as water.
 * - **Walls drawn as water (7 by color).** Stormy Sea and Surrounded Sea
 *   draw the sea itself as the wall, as Explorers of Sky does; the others
 *   are ice, crystal or a dark rock face. A wall is never crossed, Hiker
 *   or not, so these are a reading problem, not a rule one.
 *
 * What to do: the tags cannot tell a lake from a drop, and the art cannot be
 * redrawn here, so the fix is the rule following the art, a per-tileset
 * override of `secondaryTerrainFor` for the 16 rows above. That changes who
 * crosses what in 16 dungeons, so it is proposed as its own ticket rather
 * than made here.
 *
 * It reads the registry's source with a pattern rather than importing it, and
 * restates `secondaryTerrainFor` in three lines (`ruleFor` below). Change
 * one and change the other.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { PNG } = createRequire(import.meta.url)('pngjs');

const APP = new URL('../../', import.meta.url);
const REGISTRY = new URL('src/app/shared/config/dungeon-registry.ts', APP);
const CDN = 'https://assets.tahatime.com';
/** `solidMiddleTileIndex()`: the 47-rule table's all-neighbors tile. */
const SOLID_MIDDLE = 7;
const TILE = 24;
const SECTIONS = ['wall', 'secondary', 'floor'];

function arg(name) {
    const at = process.argv.indexOf(name);
    return at >= 0 ? process.argv[at + 1] : undefined;
}

/** `secondaryTerrainFor`, restated. */
function ruleFor(tags) {
    if (tags.includes('fire')) return 'lava';
    if (tags.includes('sky') || tags.includes('space')) return 'chasm';
    return 'water';
}

function registryRows() {
    const src = readFileSync(REGISTRY, 'utf8');
    const row = /def\((\d+),\s*'((?:[^'\\]|\\.)*)',\s*'([^']+)',\s*'(?:[^'\\]|\\.)*',\s*\d+,\s*\[([^\]]*)\]/g;
    return [...src.matchAll(row)].map(m => ({
        index: Number(m[1]),
        name: m[2].replace(/\\'/g, "'"),
        tileset: m[3],
        tags: m[4]
            .split(',')
            .map(tag => tag.trim().replace(/'/g, ''))
            .filter(Boolean),
    }));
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
    return out;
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
        rule: ruleFor(row.tags),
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
    if (sheetPath) console.log(`\nContact sheet: ${sheetPath}`);
}
