import { blank, blit, crop, decodePng, encodePng, fromRows, hexAt, mirror, rotate, setHex, alphaAt } from './png.ts';
import type { Rgba } from './png.ts';

/**
 * Spinda's Café art, built for the CDN (doc 45 §4.2, the owner-approved
 * concept in `docs/design/cafe-art/`, 2026-11-06).
 *
 * In: the 72 PNGs of `docs/design/cafe-art/assets/`, exactly as approved,
 * and since v2 the ten timed-food frames (`food_<dish>_<stage>`, 12×12, the
 * steak and the hotcakes at their five doneness stages) from the PixelLab
 * pipeline (`docs/design/cafe-art/pixellab-ids.md`).
 * Out, under `feature/cafe/<version>/`:
 *
 * - `cafe-art.png` + `cafe-art.json` — ONE Phaser atlas (JSON hash) of every
 *   piece the room draws, so a visit is one request rather than sixty. Each
 *   frame is extruded by a pixel (its edge pixels repeated around it), so a
 *   phone's fractional zoom never samples a neighbour or a transparent gap
 *   between two floor tiles.
 * - `facade.png` — the Guild Grounds painting (107×75, not the old 120×80).
 * - `ui/*.png` — the HUD's frames and icons and the emblem, as plain images
 *   for CSS `border-image` and `<img>` (the DOM cannot read an atlas).
 *
 * Besides the approved pieces the atlas carries what the concept listed as
 * missing ("Not covered by this pass"), drawn here by hand in its palette so
 * they rebuild with it: the stove's ember flicker (two more frames of
 * `station_stove`), steam off a pot, the mop and bucket upgrade, a brass
 * sconce for the back wall, the vertical door post, the wood floor's four
 * quadrants and the runner's sixteen joins. Spinda's face spots on the
 * emblem are moved to her canon pattern by `canonSpots` (the PMD portrait,
 * `portraits/0327`: a patch over her left eye, one round her right).
 *
 * Pure: `buildCafeArt(read)` returns every file's bytes, so the spec checks
 * the build without touching the disk and `build-cafe-art.ts` writes them.
 */

export const CAFE_ART_VERSION = 'v2';

/** The style guide's 29 colours. Every pixel the build writes is one of them. */
export const CAFE_PALETTE: readonly string[] = [
    '#282018', '#483830',
    '#583818', '#805020', '#a87038', '#d09858', '#f0c080',
    '#f8f0c8', '#f0d898', '#c8b078',
    '#782828', '#a83830', '#d85848', '#f89878',
    '#384050', '#607080', '#98a8b8', '#d0d8e0', '#f8f8f8',
    '#186848', '#308848', '#58b858', '#a0e070',
    '#285868', '#4890a0', '#90d0d8',
    '#b07818', '#e8b030', '#f8e070',
];

/** Approved pieces the atlas carries as they are. */
const ATLAS_PIECES: readonly string[] = [
    'chef_table',
    'counter_left', 'counter_middle', 'counter_right', 'counter_single',
    'crate_empty',
    'door_mat', 'door_post',
    'floor_kitchen',
    'food_hotcakes_batter', 'food_hotcakes_burnt', 'food_hotcakes_crispy', 'food_hotcakes_fluffy', 'food_hotcakes_golden',
    'food_steak_burnt', 'food_steak_medium', 'food_steak_rare', 'food_steak_raw', 'food_steak_well',
    'item_bell', 'item_board', 'item_press', 'item_rack', 'item_radio',
    'plant',
    'plate_clean', 'plate_dirty', 'plate_stack',
    'records_plaque',
    'station_bell', 'station_bin', 'station_board', 'station_hatch', 'station_pass', 'station_press',
    'station_rack', 'station_radio', 'station_sink', 'station_stove', 'station_stove_slot',
    'stool', 'table', 'table_flower',
    'vessel_pan', 'vessel_pot',
    'wall_back', 'wall_bottom', 'wall_bunting', 'wall_corner', 'wall_left', 'wall_menu', 'wall_right', 'wall_window',
];

/** Approved pieces the DOM reads, as single images. */
const UI_PIECES: readonly string[] = [
    'hud_frame', 'hud_ticket', 'hud_chip', 'hud_button_menu', 'hud_dialog_panel', 'hud_banner_last_orders',
    'hud_icon_coin', 'hud_icon_tip', 'hud_icon_flame',
    'hud_icon_happy', 'hud_icon_okay', 'hud_icon_cross', 'hud_icon_tick',
    'hud_icon_crate', 'hud_icon_knife', 'hud_icon_pot', 'hud_icon_plate',
    'emblem_32',
];

const INK = {
    k: '#282018',
    K: '#483830',
    w: '#583818',
    W: '#805020',
    h: '#a87038',
    l: '#d09858',
    L: '#f0c080',
    c: '#f8f0c8',
    C: '#f0d898',
    d: '#c8b078',
    r: '#782828',
    R: '#a83830',
    s: '#d85848',
    S: '#f89878',
    m: '#384050',
    n: '#607080',
    o: '#98a8b8',
    p: '#d0d8e0',
    q: '#f8f8f8',
    a: '#285868',
    b: '#4890a0',
    g: '#90d0d8',
    y: '#b07818',
    Y: '#e8b030',
    f: '#f8e070',
} as const;

/**
 * The mop and bucket (doc 45 §15.1's upgrade), 16×24, feet on the cell's
 * bottom edge like every floor piece: a steel bucket of water with a wooden
 * handle leaning out of it, its cream strings over the rim.
 */
const MOP_ROWS = [
    '...........kk...',
    '..........klk...',
    '..........khk...',
    '.........klk....',
    '.........khk....',
    '........klk.....',
    '........khk.....',
    '.......klk......',
    '.......khk......',
    '......kcdck.....',
    '..kkkkcdcdkkkk..',
    '.kppppcdcdcpppk.',
    '.kbggbdcdcdbgbk.',
    '.kaabbbbbbbbbak.',
    '.kooooooooooook.',
    '..kpoooooonnnk..',
    '..kpoooooonnnk..',
    '..kmmmmmmmmmmk..',
    '..kpoooooonnnk..',
    '..kpoooooonnnk..',
    '..kpoooooonnnk..',
    '..kmmmmmmmmmmk..',
    '...kooooonnnk...',
    '....kkkkkkkk....',
];

/** A brass wall sconce for the back wall's plaster, flame lit. */
const SCONCE_ROWS = [
    '.kkk.',
    'kfffk',
    'kYfYk',
    'kYYYk',
    '.kyk.',
    'kyyyk',
    '.kkk.',
];

/** Steam off a pot, three frames rising (binary alpha, the style guide's rule). */
const STEAM_FRAMES = [
    [
        '........',
        '........',
        '........',
        '........',
        '........',
        '...pp...',
        '..pqqp..',
        '..pqqp..',
        '...pp...',
        '........',
    ],
    [
        '........',
        '........',
        '....pp..',
        '...pqqp.',
        '..pqqqp.',
        '..pqqp..',
        '...pp...',
        '........',
        '...p....',
        '........',
    ],
    [
        '...pp...',
        '..pqqp..',
        '..pqqpp.',
        '...pqqp.',
        '....pp..',
        '........',
        '........',
        '....p...',
        '........',
        '........',
    ],
];

/**
 * Ticket chain icons the concept did not draw, 9×9 like its `hud_icon_*`
 * (crate, knife, pot, plate): the pan from above with its handle, the
 * juice press's reamer on its cup, and a round table on its pedestal.
 */
const HUD_ICON_ROWS: Readonly<Record<string, readonly string[]>> = {
    hud_icon_pan: [
        '.........',
        '..kkkk...',
        '.kooook..',
        'konnnnokk',
        'konmmnohk',
        'konnnnokk',
        '.kooook..',
        '..kkkk...',
        '.........',
    ],
    hud_icon_press: [
        '....k....',
        '...kfk...',
        '..kfYfk..',
        '.kfYfYfk.',
        'kkkkkkkkk',
        'kcccccccK',
        '.kccccdk.',
        '..kkkkk..',
        '.........',
    ],
    hud_icon_table: [
        '.........',
        '.kkkkkkk.',
        'kCccccccK',
        '.kdddddk.',
        '...kWk...',
        '...kWk...',
        '...kWk...',
        '..kkkkk..',
        '.........',
    ],
};

/**
 * The two timed dishes' ticket icons (steak, hotcakes), 16×16: the dishes
 * the kitchen paints by doneness had no `Dish_*` art on the CDN
 * (`recipes.config.ts`'s `drawn`), so the ticket had no picture of them.
 * Drawn as the kitchen draws them — the steak an oval with its fat edge and
 * sear marks, the hotcakes a round stack with butter — in the palette.
 */
function dishIcons(): Map<string, Rgba> {
    const out = new Map<string, Rgba>();
    const ellipse = (img: Rgba, cx: number, cy: number, rx: number, ry: number, hex: string) => {
        for (let y = 0; y < img.height; y++) {
            for (let x = 0; x < img.width; x++) {
                if (((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1) setHex(img, x, y, hex);
            }
        }
    };
    const steak = blank(16, 16);
    ellipse(steak, 8, 8.5, 7.5, 5.5, INK.k);
    ellipse(steak, 8, 8.5, 6.5, 4.5, INK.C);
    ellipse(steak, 7.5, 8.5, 5.5, 3.5, INK.W);
    ellipse(steak, 7, 8, 4, 2.5, INK.h);
    for (const [x, y] of [[4, 7], [5, 8], [6, 9], [8, 6], [9, 7], [10, 8]] as const) setHex(steak, x, y, INK.w);
    out.set('dish_steak', steak);
    const cakes = blank(16, 16);
    for (const [cy, top] of [[12, false], [9.5, false], [7, true]] as const) {
        ellipse(cakes, 8, cy, 7, 3, INK.k);
        ellipse(cakes, 8, cy, 6, 2, top ? INK.L : INK.l);
        if (!top) for (let x = 3; x <= 12; x++) setHex(cakes, x, Math.round(cy + 1), INK.h);
    }
    ellipse(cakes, 8, 6.5, 2.5, 1.2, INK.f);
    setHex(cakes, 7, 6, INK.c);
    out.set('dish_hotcakes', cakes);
    return out;
}

/**
 * The stove's ember flicker: frame 0 is the approved `station_stove`; 1 and 2
 * swap the oven door's embers and the burners' glow between the brass and
 * red steps, so the fire breathes without any new colour.
 */
function emberFrames(stove: Rgba): Rgba[] {
    const swaps: readonly (readonly [string, string])[][] = [
        // Frame 1: the embers brighten, the door's top glow dims a step.
        [['#a83830', '#d85848'], ['#e8b030', '#b07818'], ['#f8e070', '#e8b030']],
        // Frame 2: the burners hold, the embers and the glow trade places.
        [['#a83830', '#e8b030'], ['#e8b030', '#d85848']],
    ];
    return swaps.map(pairs => {
        const out = crop(stove, 0, 0, stove.width, stove.height);
        // Only the fire: the burners (rows 12–16) and the oven door (rows 21–25).
        for (let y = 0; y < out.height; y++) {
            const fire = (y >= 12 && y <= 16) || (y >= 21 && y <= 25);
            if (!fire) continue;
            for (let x = 0; x < out.width; x++) {
                if (alphaAt(out, x, y) === 0) continue;
                const hex = hexAt(stove, x, y);
                const swap = pairs.find(([from]) => from === hex);
                if (swap) setHex(out, x, y, swap[1]);
            }
        }
        return out;
    });
}

/** The 32² plank repeat as its four 16² quadrants, `floor_wood_<x%2 + 2·(y%2)>`. */
function woodQuadrants(wood: Rgba): Rgba[] {
    return [crop(wood, 0, 0, 16, 16), crop(wood, 16, 0, 16, 16), crop(wood, 0, 16, 16, 16), crop(wood, 16, 16, 16, 16)];
}

/** Runner join bits: which neighbours are runner too. */
export const RUG_N = 1;
export const RUG_E = 2;
export const RUG_S = 4;
export const RUG_W = 8;

/**
 * The runner's sixteen joins, `rug_<mask>`, from the approved `rug_mid`
 * (a straight piece, border top and bottom) and `rug_left` (its capped end).
 * The weave runs along the piece; each side that does not continue gets the
 * approved 3 px border (ink edge, cream-and-pink stitch, dark red), each
 * outer corner the cap's corner, and each inner corner — where the runner
 * turns — the border's three lines turned through it.
 */
export function rugJoins(mid: Rgba, left: Rgba): Rgba[] {
    const weaveH = (x: number, y: number) => hexAt(mid, x, 3 + (((y - 3) % 10) + 10) % 10);
    const weaveV = (x: number, y: number) => hexAt(mid, y, 3 + (((x - 3) % 10) + 10) % 10);
    // The cap's top-left 3×3, and its inner-corner twin: the three border
    // lines (edge, stitch, red) bend round the corner instead of meeting it.
    const outer = crop(left, 0, 0, 3, 3);
    const inner = blank(3, 3);
    const edge = hexAt(left, 0, 0);
    const red = hexAt(left, 2, 2);
    const cream = hexAt(left, 1, 2);
    const pink = hexAt(left, 1, 1);
    [
        [edge, pink, red],
        [pink, cream, red],
        [red, red, red],
    ].forEach((row, y) => row.forEach((hex, x) => setHex(inner, x, y, hex)));
    const top = crop(mid, 0, 0, 16, 3);
    const westBand = crop(left, 0, 0, 3, 16);

    const joins: Rgba[] = [];
    for (let mask = 0; mask < 16; mask++) {
        const n = (mask & RUG_N) !== 0;
        const e = (mask & RUG_E) !== 0;
        const s = (mask & RUG_S) !== 0;
        const w = (mask & RUG_W) !== 0;
        const out = blank(16, 16);
        const vertical = (n || s) && !e && !w;
        for (let y = 0; y < 16; y++) {
            for (let x = 0; x < 16; x++) setHex(out, x, y, vertical ? weaveV(x, y) : weaveH(x, y));
        }
        if (!n) blit(out, top, 0, 0);
        if (!s) blit(out, rotate(top, 2), 0, 13);
        if (!w) blit(out, westBand, 0, 0);
        if (!e) blit(out, mirror(westBand), 13, 0);
        // Corners: TL, TR, BR, BL — `outer` turned to face each one.
        const corners: readonly [boolean, boolean, number, number, number][] = [
            [n, w, 0, 0, 0],
            [n, e, 13, 0, 1],
            [s, e, 13, 13, 2],
            [s, w, 0, 13, 3],
        ];
        for (const [a, b, x, y, turn] of corners) {
            if (!a && !b) blit(out, rotate(outer, turn), x, y);
            else if (a && b) blit(out, rotate(inner, turn), x, y);
        }
        joins.push(out);
    }
    return joins;
}

/**
 * Spinda's canon face spots (the PMD portrait, `portraits/0327/0000`): the
 * generated emblem had her forehead patch over the LEFT eye but nothing round
 * the right one. This paints the right eye's patch — the cream of the face
 * round that eye's outer side, never the eye's own ink — in the emblem's red,
 * lit top-left like everything else.
 */
export function canonSpots(emblem: Rgba): Rgba {
    const out = crop(emblem, 0, 0, emblem.width, emblem.height);
    const cream = new Set(['#f8f0c8', '#f0d898']);
    const cells: [number, number][] = [];
    for (let y = 12; y <= 17; y++) {
        for (let x = 21; x <= 23; x++) cells.push([x, y]);
    }
    // Round its corners: a patch, not a box.
    const skip = new Set(['21,12', '23,12', '21,17', '23,17']);
    for (const [x, y] of cells) {
        if (skip.has(`${x},${y}`) || !cream.has(hexAt(out, x, y))) continue;
        setHex(out, x, y, y <= 13 && x <= 22 ? '#d85848' : '#a83830');
    }
    return out;
}

/**
 * The facade's emblem is a dozen pixels across; its right-eye patch is there
 * already, so only the left one is moved up onto the forehead, as on the
 * portrait.
 */
export function canonFacadeSpots(facade: Rgba): Rgba {
    const out = crop(facade, 0, 0, facade.width, facade.height);
    const cream = new Set(['#f8f0c8', '#f0d898']);
    for (const [x, y] of [[49, 21], [50, 21], [49, 22], [50, 22], [51, 21]] as const) {
        if (cream.has(hexAt(out, x, y))) setHex(out, x, y, '#d85848');
    }
    return out;
}

export interface AtlasFrame {
    frame: { x: number; y: number; w: number; h: number };
    rotated: false;
    trimmed: false;
    spriteSourceSize: { x: 0; y: 0; w: number; h: number };
    sourceSize: { w: number; h: number };
}

export interface CafeAtlasJson {
    frames: Record<string, AtlasFrame>;
    meta: { app: string; version: string; image: string; format: 'RGBA8888'; size: { w: number; h: number }; scale: '1' };
}

/** Shelf-pack with a one-pixel extrusion round every frame. */
function pack(pieces: ReadonlyMap<string, Rgba>, maxWidth = 512): { image: Rgba; json: CafeAtlasJson } {
    const order = [...pieces.entries()].sort(([an, a], [bn, b]) => b.height - a.height || b.width - a.width || an.localeCompare(bn));
    const slots: { name: string; img: Rgba; x: number; y: number }[] = [];
    let x = 0;
    let y = 0;
    let shelf = 0;
    let width = 0;
    for (const [name, img] of order) {
        const w = img.width + 2;
        const h = img.height + 2;
        if (x + w > maxWidth) {
            x = 0;
            y += shelf;
            shelf = 0;
        }
        slots.push({ name, img, x, y });
        x += w;
        shelf = Math.max(shelf, h);
        width = Math.max(width, x);
    }
    const height = y + shelf;
    const image = blank(width, height);
    const frames: Record<string, AtlasFrame> = {};
    for (const { name, img, x: sx, y: sy } of slots.sort((a, b) => a.name.localeCompare(b.name))) {
        // The extrusion: each edge pixel repeated outward, corners included.
        for (let ty = -1; ty <= img.height; ty++) {
            for (let tx = -1; tx <= img.width; tx++) {
                const fx = Math.min(img.width - 1, Math.max(0, tx));
                const fy = Math.min(img.height - 1, Math.max(0, ty));
                const from = (fy * img.width + fx) * 4;
                image.data.set(img.data.subarray(from, from + 4), ((sy + 1 + ty) * width + sx + 1 + tx) * 4);
            }
        }
        frames[name] = {
            frame: { x: sx + 1, y: sy + 1, w: img.width, h: img.height },
            rotated: false,
            trimmed: false,
            spriteSourceSize: { x: 0, y: 0, w: img.width, h: img.height },
            sourceSize: { w: img.width, h: img.height },
        };
    }
    return {
        image,
        json: {
            frames,
            meta: {
                app: 'pmd-online scripts/build-cafe-art.ts',
                version: CAFE_ART_VERSION,
                image: 'cafe-art.png',
                format: 'RGBA8888',
                size: { w: width, h: height },
                scale: '1',
            },
        },
    };
}

/** Colours outside the palette, as `name: #hex` lines — empty when the image is clean. */
export function offPalette(name: string, image: Rgba): string[] {
    const allowed = new Set(CAFE_PALETTE);
    const bad = new Set<string>();
    for (let y = 0; y < image.height; y++) {
        for (let x = 0; x < image.width; x++) {
            const alpha = alphaAt(image, x, y);
            if (alpha !== 0 && alpha !== 255) bad.add(`alpha ${alpha}`);
            if (alpha !== 0 && !allowed.has(hexAt(image, x, y))) bad.add(hexAt(image, x, y));
        }
    }
    return [...bad].map(colour => `${name}: ${colour}`);
}

/** Every piece the atlas carries, built, by frame name. */
export function atlasPieces(read: (name: string) => Rgba): Map<string, Rgba> {
    const pieces = new Map<string, Rgba>();
    for (const name of ATLAS_PIECES) pieces.set(name, read(name));
    woodQuadrants(read('floor_wood_32')).forEach((img, q) => pieces.set(`floor_wood_${q}`, img));
    rugJoins(read('rug_mid'), read('rug_left')).forEach((img, mask) => pieces.set(`rug_${mask}`, img));
    emberFrames(read('station_stove')).forEach((img, i) => pieces.set(`station_stove_${i + 1}`, img));
    STEAM_FRAMES.forEach((rows, i) => pieces.set(`steam_${i}`, fromRows(rows, INK)));
    pieces.set('station_mop', fromRows(MOP_ROWS, INK));
    // The bucket while a chef has the mop out: the handle gone, the strings' gap filled with water.
    pieces.set('station_bucket', fromRows(MOP_ROWS.map((row, y) => (y < 10 ? '.'.repeat(16) : y === 10 ? '..kkkkkkkkkkkk..' : row.replace(/[cd]/g, y === 11 ? 'p' : 'b'))), INK));
    pieces.set('sconce', fromRows(SCONCE_ROWS, INK));
    pieces.set('door_post_v', rotate(read('door_post'), 1));
    return pieces;
}

/**
 * A 9-slice frame cut from an approved piece that has sample text painted in
 * it (the concept's ticket "T3 …", the chip "Ash host"): the corners and one
 * stretch of each edge, its fill sampled from an empty spot. `cols`/`rows`
 * are the source columns/rows to keep, in order.
 */
function frameFrom(src: Rgba, cols: readonly number[], rows: readonly number[], recolour: Readonly<Record<string, string>> = {}): Rgba {
    const out = blank(cols.length, rows.length);
    rows.forEach((sy, y) =>
        cols.forEach((sx, x) => {
            if (alphaAt(src, sx, sy) === 0) return;
            const hex = hexAt(src, sx, sy);
            setHex(out, x, y, recolour[hex] ?? hex);
        }),
    );
    return out;
}

const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

/**
 * The HUD's frames as 9-slice images (`border-image`): the order ticket
 * (cream slip, red header, zig-zag foot; slice 7 3 4 3, its foot repeats
 * every 4 px, so its middle is one repeat wide), and the chip (the panel's
 * wood bevel and brass corners without its red trim; slice 4).
 */
function hudFrames(read: (name: string) => Rgba): Map<string, Rgba> {
    const ticket = read('hud_ticket');
    const frame = read('hud_frame');
    return new Map([
        // Columns 4–7 are one repeat of the foot and clear of the header's pin; row 20 is plain slip.
        ['hud_ticket_frame', frameFrom(ticket, [0, 1, 2, ...range(4, 7), 41, 42, 43], [...range(0, 6), 20, ...range(60, 63)])],
        // The panel's border less its red trim (row/column 4), filled with its cream.
        ['hud_chip_frame', frameFrom(frame, [0, 1, 2, 3, 5, 44, 45, 46, 47], [0, 1, 2, 3, 5, 26, 27, 28, 29])],
    ]);
}

/** Repo-relative output path → bytes. */
export function buildCafeArt(readPng: (name: string) => Uint8Array): Map<string, Uint8Array> {
    const cache = new Map<string, Rgba>();
    const read = (name: string) => {
        let img = cache.get(name);
        if (!img) {
            img = decodePng(readPng(name));
            cache.set(name, img);
        }
        return img;
    };
    const root = `feature/cafe/${CAFE_ART_VERSION}`;
    const out = new Map<string, Uint8Array>();
    const pieces = atlasPieces(read);
    const problems = [...pieces].flatMap(([name, img]) => offPalette(name, img));
    if (problems.length > 0) throw new Error(`off-palette pixels:\n${problems.join('\n')}`);
    const { image, json } = pack(pieces);
    out.set(`${root}/cafe-art.png`, encodePng(image));
    out.set(`${root}/cafe-art.json`, new TextEncoder().encode(JSON.stringify(json, null, 1) + '\n'));
    out.set(`${root}/facade.png`, encodePng(canonFacadeSpots(read('facade'))));
    for (const name of UI_PIECES) {
        const img = name === 'emblem_32' ? canonSpots(read(name)) : read(name);
        out.set(`${root}/ui/${name}.png`, encodePng(img));
    }
    const drawn = new Map<string, Rgba>([
        ...Object.entries(HUD_ICON_ROWS).map(([name, rows]) => [name, fromRows(rows, INK)] as const),
        ...dishIcons(),
        ...hudFrames(read),
        // The chips' held dirty plate and pan, the room's own pieces.
        ['plate_dirty', read('plate_dirty')],
        ['vessel_pan', read('vessel_pan')],
    ]);
    const drawnProblems = [...drawn].flatMap(([name, img]) => offPalette(name, img));
    if (drawnProblems.length > 0) throw new Error(`off-palette pixels:\n${drawnProblems.join('\n')}`);
    for (const [name, img] of drawn) out.set(`${root}/ui/${name}.png`, encodePng(img));
    return out;
}
