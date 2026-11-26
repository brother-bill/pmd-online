/**
 * Re-cut a friend area's collision from its painting (owner playtest
 * 2026-11-21: "you can walk on the lava, and not the actual ground, the
 * hitboxes are flipped", Volcanic Pit).
 *
 * Each map fixed by the review in `records/review/friend-area-collision/` has a
 * RECIPE here, so the new `obstacles` layer is derived from the painting's
 * own colors rather than typed by hand, and the derivation can be read and
 * re-run:
 *
 * - `base: 'palette'` starts from nothing walkable and opens every pixel
 *   whose color is in `ground` (a map whose old layer was wrong as a whole);
 *   `base: 'current'` starts from the map's present open ground (a map whose
 *   layer was right but sealed ground the painting shows as open).
 * - `regions` flood-fill from a seed through the listed colors only and open
 *   what they reach (a stone platform whose colors the boulders share).
 * - `open` opens the pixels of a rect whose color is in `ground` (or in the
 *   rect's own `colors`), so a rect drawn over a meadow never opens the tree
 *   standing in it; `block` closes a rect outright.
 * - Only the open ground connected to the arrival is kept: an island the
 *   walker can never reach is closed, so it can never become a hole later.
 *
 * Cells are then merged by `mergeObstacles` (author-zone-collision.ts): an
 * 8px cell is open only if EVERY pixel in it is, so a hazard's edge is never
 * shaved. Stations, Exits and every other layer are kept as they are.
 *
 * Run (needs the paintings: the asset tree, `ASSET_BASE_URL` (default the
 * CDN), or `--paintings <dir>` of `<slug>.png`):
 *   pnpm run repaint:zone-collision -- volcanic-pit
 *   pnpm run repaint:zone-collision                    # every recipe
 * then `pnpm run emit:map-obstacles zone-<slug>` for a home zone's fixture,
 * and `pnpm run render:zone-collision -- <slug>` to look at it.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { decodePng, type RgbaImage } from '../src/app/shared/lib/wardrobe/wardrobe-art.ts';
import type { MapRect, TiledMapJson } from '../src/app/core/scenes/district-kit/district-map.ts';
import { authorMap } from './author-zone-collision.ts';
import { collisionClasses, zoneGround } from './render-zone-collision.ts';
import { assetBase } from './assets/asset-base.ts';

const ROOT = join(import.meta.dirname, '..');

interface Region {
    readonly seed: { readonly x: number; readonly y: number };
    readonly colors: readonly string[];
    /** The flood never leaves this rect. */
    readonly within?: MapRect;
}

interface OpenRect extends MapRect {
    /** Colors this rect opens; the recipe's `ground` when absent. */
    readonly colors?: readonly string[];
}

export interface CollisionRecipe {
    readonly base: 'palette' | 'current';
    /** Hex RGB (`'983008'`) of the painted ground. */
    readonly ground: readonly string[];
    readonly regions?: readonly Region[];
    readonly open?: readonly OpenRect[];
    readonly block?: readonly MapRect[];
    /** Open a rect outright: painted detail too small to stand in the way, which no color gate can tell from a rock. */
    readonly clear?: readonly MapRect[];
    /**
     * Open every closed speck of at most this many px that open ground
     * surrounds on all sides (a snow spot, a grass tuft, a tide line):
     * painted detail ON the ground, not a thing standing in it.
     */
    readonly fillHoles?: number;
    /**
     * The share of an 8px cell that must be open for the cell to open; 1
     * (every pixel, `mergeObstacles`' own rule) when absent. Below 1 only for
     * a painting whose ground is textured with blades and flecks finer than
     * a cell, and only with `ground` naming no hazard's color.
     */
    readonly cellShare?: number;
    /** Why, in one line, for the review log. */
    readonly why: string;
}

/**
 * The recipes. Colors were read off each painting with the palette tool in
 * the review (`records/review/friend-area-collision/README.md` lists them by
 * name); rects are in map px.
 */
export const RECIPES: Readonly<Record<string, CollisionRecipe>> = {
    'volcanic-pit': {
        why: 'the old layer opened the lava sea and closed the dark rock ground around it',
        base: 'palette',
        // The dark red rock floor and its shading. The bright orange field,
        // its crust blotches and the lavafalls are lava; the near-black
        // boulders and the cream spikes stay solid.
        ground: ['680808', '782008', '701808', '681008', '700818', '680000', '780000',
            '501000', '480000', '580000', '600000', '500000', '480800'],
        regions: [
            // Groudon's stone dais and the causeway down to the road: the same
            // greys and near-black the boulders are painted in, so they are
            // flooded from inside the dais and kept inside its rect. The two
            // reds last are the dais's glowing seams (four specks of a few px,
            // at its heart and east of it), painted nowhere else: left out,
            // each closed an 8px cell in the middle of the dais (#1680's
            // follow-up, the walker stopped short of the dais's heart).
            {
                seed: { x: 240, y: 250 },
                colors: ['584028', '685848', '604830', '583820', '582810', '582008', '583018', '605038', '685040',
                    '581800', '400000', '380000', '200000', '280000', '300000', '501000', '480000', '580000',
                    '600000', '500000', '480800', '680808', '782008', '701808', '800818', '900000'],
                within: { x: 176, y: 96, w: 128, h: 216 },
            },
        ],
    },
    'flyaway-forest': {
        why: 'only a strip of the great stump\'s top was open; its rings, round the small stump standing on it, are all floor',
        base: 'current',
        // The stump's growth rings and the canopy's shadow on them. The bark
        // sides, the sky and the trees stay solid.
        ground: ['f8b060', 'e87840', 'f8d8a8', 'f8d8b0', 'c83820', '909860', '98b090', 'f8b058', 'c88040', 'b87840'],
        open: [{ x: 40, y: 24, w: 376, h: 236 }],
        block: [
            // The small stump standing on the great one: a raised block, top
            // and bark, like a house.
            { x: 143, y: 58, w: 170, h: 118 },
            // The road home is the camp's east edge: nothing past the exit opens.
            { x: 336, y: 0, w: 120, h: 312 },
        ],
        fillHoles: 48,
        cellShare: 0.85,
    },
    'frigid-cavern': {
        why: 'the snow floor west and east of the snowflake was solid; only a band through the middle was open',
        base: 'current',
        // The cavern floor's snow. The ice cliffs' white tops, the icicles
        // and the ice rocks on the floor stay solid.
        ground: ['e0f0f8'],
        open: [{ x: 0, y: 104, w: 480, h: 256 }],
        fillHoles: 100,
        cellShare: 0.85,
    },
    'thunder-meadow': {
        why: 'the meadow either side of the dead tree was solid; only a cross through it was open',
        base: 'current',
        // The plateau's grass in its three shades. The fissure, the boulders,
        // the cliff fringe and the raised mesas stay solid.
        ground: ['c8b830', 'f8f070', 'e8d858', 'e8e060'],
        open: [{ x: 0, y: 100, w: 455, h: 235 }],
        block: [
            // The road home is the camp's east edge: nothing past the exit opens.
            { x: 432, y: 0, w: 23, h: 335 },
            // The two raised mesas in front, and the grass they carry.
            { x: 40, y: 264, w: 112, h: 71 },
            { x: 303, y: 264, w: 112, h: 71 },
        ],
        fillHoles: 300,
        cellShare: 0.85,
    },
    'peanut-swamp': {
        why: 'the dry ground between the western ponds was solid; only a path through it was open',
        base: 'current',
        // The meadow between the ponds, its pale patches, and the darker bank
        // ringing each pond. The water, the puddles, the mounds in the ponds
        // and the bushes stay solid.
        ground: ['58b880', '78c898', '58b878', '50b878', '308070'],
        open: [{ x: 0, y: 0, w: 528, h: 336 }],
        fillHoles: 60,
        cellShare: 0.85,
        // The road home is the camp's east edge: nothing past the exit opens.
        block: [{ x: 328, y: 0, w: 200, h: 336 }],
    },
    'boulder-cave': {
        why: 'the lit floor to the west, and the floor joining it to the arrival, was solid',
        base: 'current',
        // The glowing floor and its darker fringe. The stalagmites, the
        // dim cave floor among them and the walls stay solid.
        ground: ['c8b028', 'f0e848', 'e0d038', 'e0c838', '908010', '908018', '988018', 'a08818', 'c0a828',
            'e0d040', 'f0d850', 'e8d040', 'a89820', '907818'],
        open: [{ x: 0, y: 112, w: 504, h: 248 }],
        fillHoles: 60,
        cellShare: 0.85,
        // The road home is the camp's east edge: nothing past the exit opens.
        block: [{ x: 336, y: 0, w: 168, h: 360 }],
    },
    'shallow-beach': {
        why: 'the sand west of the arrival and in front of the pineapple houses was solid',
        base: 'current',
        // Dry sand. The surf, the rocks, the palms and the houses stay solid.
        ground: ['f8f8e0', 'f8f8d0'],
        open: [{ x: 0, y: 40, w: 552, h: 180 }],
        fillHoles: 80,
        cellShare: 0.85,
    },
    'turtleshell-pond': {
        why: 'the lawn west and north of the pond was solid',
        base: 'current',
        // The lawn in its two shades. The pond, the ring of stones round it,
        // the log, the bridge and the wood behind stay solid.
        ground: ['78e868', '48d890', '48d888'],
        open: [
            { x: 0, y: 24, w: 480, h: 312 },
        ],
        // The way round the west shore, between the boulder and the pond: two
        // pebbles in the lawn whose outlines touch the shore's.
        clear: [{ x: 48, y: 152, w: 16, h: 48 }, { x: 32, y: 184, w: 32, h: 16 }],
        fillHoles: 120,
        cellShare: 0.85,
    },
};

type Bitmap = Uint8Array;

const hex = (image: RgbaImage, p: number) =>
    [image.data[p * 4], image.data[p * 4 + 1], image.data[p * 4 + 2]].map(v => v.toString(16).padStart(2, '0')).join('');

function inRect(x: number, y: number, r: MapRect): boolean {
    return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
}

/** The recipe's walkable pixels, before the reach cut. */
export function recipeMask(recipe: CollisionRecipe, painting: RgbaImage, json: TiledMapJson): Bitmap {
    const { width, height } = painting;
    const ground = new Set(recipe.ground);
    const open = new Uint8Array(width * height);
    if (recipe.base === 'current') {
        const classes = collisionClasses(zoneGround(json));
        for (let i = 0; i < open.length; i++) open[i] = classes[i] === 1 ? 0 : 1;
    } else {
        for (let i = 0; i < open.length; i++) open[i] = ground.has(hex(painting, i)) ? 1 : 0;
    }
    for (const region of recipe.regions ?? []) {
        const colors = new Set(region.colors);
        const stack = [region.seed.y * width + region.seed.x];
        const seen = new Uint8Array(width * height);
        while (stack.length) {
            const p = stack.pop()!;
            if (seen[p]) continue;
            seen[p] = 1;
            const x = p % width, y = (p - x) / width;
            if (region.within && !inRect(x, y, region.within)) continue;
            if (!colors.has(hex(painting, p))) continue;
            open[p] = 1;
            if (x > 0) stack.push(p - 1);
            if (x < width - 1) stack.push(p + 1);
            if (y > 0) stack.push(p - width);
            if (y < height - 1) stack.push(p + width);
        }
    }
    for (const rect of recipe.open ?? []) {
        const colors = new Set(rect.colors ?? recipe.ground);
        for (let y = Math.max(0, rect.y); y < Math.min(height, rect.y + rect.h); y++) {
            for (let x = Math.max(0, rect.x); x < Math.min(width, rect.x + rect.w); x++) {
                if (colors.has(hex(painting, y * width + x))) open[y * width + x] = 1;
            }
        }
    }
    if (recipe.fillHoles) fillHoles(open, width, height, recipe.fillHoles);
    if (recipe.cellShare !== undefined && recipe.cellShare < 1) shareCells(open, width, height, recipe.cellShare);
    for (const [rects, value] of [[recipe.clear, 1], [recipe.block, 0]] as const) {
        for (const rect of rects ?? []) {
            for (let y = Math.max(0, rect.y); y < Math.min(height, rect.y + rect.h); y++) {
                for (let x = Math.max(0, rect.x); x < Math.min(width, rect.x + rect.w); x++) open[y * width + x] = value;
            }
        }
    }
    return open;
}

/** Make each 8px cell all open or all closed by the share of it that is open. */
function shareCells(open: Bitmap, width: number, height: number, share: number): void {
    for (let y0 = 0; y0 < height; y0 += 8) {
        for (let x0 = 0; x0 < width; x0 += 8) {
            const y1 = Math.min(height, y0 + 8), x1 = Math.min(width, x0 + 8);
            let n = 0;
            for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) n += open[y * width + x];
            const value = n >= share * (y1 - y0) * (x1 - x0) ? 1 : 0;
            for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) open[y * width + x] = value;
        }
    }
}

/** Open each closed component of at most `limit` px that touches no map edge. */
function fillHoles(open: Bitmap, width: number, height: number, limit: number): void {
    const seen = new Uint8Array(open.length);
    for (let start = 0; start < open.length; start++) {
        if (open[start] || seen[start]) continue;
        const stack = [start];
        const component: number[] = [];
        let edge = false;
        seen[start] = 1;
        while (stack.length) {
            const p = stack.pop()!;
            component.push(p);
            const x = p % width, y = (p - x) / width;
            if (x === 0 || y === 0 || x === width - 1 || y === height - 1) edge = true;
            for (const q of [x > 0 ? p - 1 : -1, x < width - 1 ? p + 1 : -1, y > 0 ? p - width : -1, y < height - 1 ? p + width : -1]) {
                if (q >= 0 && !open[q] && !seen[q]) {
                    seen[q] = 1;
                    stack.push(q);
                }
            }
        }
        if (!edge && component.length <= limit) for (const p of component) open[p] = 1;
    }
}

/** Re-cut a map: the recipe's ground, merged into 8px cells, only what the arrival reaches. */
export function repaint(recipe: CollisionRecipe, painting: RgbaImage, json: TiledMapJson): TiledMapJson {
    const image = (json.layers.find(l => l.type === 'imagelayer') as { image: string }).image;
    const cut = authorMap(painting.width, painting.height, image, recipeMask(recipe, painting, json), json);
    // Close every open cell the arrival cannot reach. A cell any reached
    // pixel lies in stays as the cut left it: the walker's feet box never
    // covers the last few px above a map's bottom edge, which is no pocket.
    const { width, height } = painting;
    const classes = collisionClasses(zoneGround(cut));
    const keep = new Uint8Array(classes.length);
    for (let y0 = 0; y0 < height; y0 += 8) {
        for (let x0 = 0; x0 < width; x0 += 8) {
            const y1 = Math.min(height, y0 + 8), x1 = Math.min(width, x0 + 8);
            let reached = false;
            for (let y = y0; y < y1 && !reached; y++) for (let x = x0; x < x1; x++) if (classes[y * width + x] === 0) reached = true;
            if (!reached) continue;
            for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) keep[y * width + x] = classes[y * width + x] === 1 ? 0 : 1;
        }
    }
    return authorMap(width, height, image, keep, cut);
}

/** A painting from `dir` when one is given, else from the asset tree at `base`. */
async function readPainting(slug: string, image: string, dir: string | undefined, base: string): Promise<RgbaImage> {
    let bytes: Uint8Array;
    if (dir) bytes = readFileSync(join(dir, `${slug}.png`));
    else {
        const response = await fetch(`${base}/${image.replace(/^\/+/, '')}`);
        if (!response.ok) throw new Error(`${image}: HTTP ${response.status}`);
        bytes = new Uint8Array(await response.arrayBuffer());
    }
    return decodePng(bytes, d => new Uint8Array(inflateSync(d)));
}

export async function run(args: string[]): Promise<void> {
    let paintings: string | undefined;
    const slugs: string[] = [];
    for (let i = 0; i < args.length; i++) {
        // pnpm hands its own `--` separator through.
        if (args[i] === '--') continue;
        if (args[i] === '--paintings') paintings = resolve(args[++i]);
        else slugs.push(args[i]);
    }
    // Only a run that reads the paintings off a tree names one.
    const base = paintings ? '' : assetBase({ script: 'repaint-zone-collision' });
    for (const slug of slugs.length ? slugs : Object.keys(RECIPES)) {
        const recipe = RECIPES[slug];
        if (!recipe) throw new Error(`no recipe for ${slug}`);
        const file = join(ROOT, 'public/maps', `zone-${slug}.json`);
        const json = JSON.parse(readFileSync(file, 'utf8')) as TiledMapJson;
        const image = (json.layers.find(l => l.type === 'imagelayer') as { image: string }).image;
        const painting = await readPainting(slug, image, paintings, base);
        const out = repaint(recipe, painting, json);
        writeFileSync(file, JSON.stringify(out, null, 2) + '\n');
        const objects = out.layers.find(l => l.name === 'obstacles')?.objects?.length ?? 0;
        console.log(`${slug}: ${objects} rectangles (${recipe.why})`);
    }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
    run(process.argv.slice(2)).catch(error => {
        console.error(error instanceof Error ? error.message : error);
        process.exitCode = 1;
    });
}
