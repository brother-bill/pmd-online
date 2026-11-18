import { mulberry32 } from '@singularity/pmd-contracts';
import { APRON, PIT_WALL, RIM, STAND_FROM, TILE, inTunnel, ringOf, type ArenaLayout } from './colosseum-layout';

/**
 * The arena's painted ground (doc 64 §8.1; owner-approved 2026-11-18), one
 * RGBA image over the whole grid, from the same rings as the layout:
 *
 *  - the pit: packed earth, mottled and pebbled, with chalk markings (an
 *    inset border, the centre line and the centre circle; the two start
 *    lines are tinted per bout by the scene, since the sealed seed picks
 *    which gate is Red's);
 *  - the apron: sandstone paving;
 *  - the stands: stone tiers, their risers facing the pit, and stair aisles;
 *  - the pit wall: a coursed stone barrier, its face toward the pit;
 *  - the gate tunnels: paving that sinks into the dark;
 *  - the rim: a parapet;
 *  - outside the rim: the dark.
 *
 * Every tile is painted, so the arena loads no tileset. Pure and
 * deterministic, so a spec reads its pixels.
 */

export const ARENA_DARK: readonly [number, number, number] = [26, 15, 10];
export const CHALK: readonly [number, number, number] = [234, 216, 178];

/** Centre circle radius in px for a pit. */
export function centreCircleRadius(pit: { w: number; h: number }): number {
    return Math.round(Math.min(pit.h * 0.2, 4) * TILE);
}

export interface ArenaPaint {
    width: number;
    height: number;
    data: Uint8ClampedArray<ArrayBuffer>;
}

type Rgb = readonly [number, number, number];

export function paintArena(layout: ArenaLayout): ArenaPaint {
    const width = layout.gridW * TILE;
    const height = layout.gridH * TILE;
    const data = new Uint8ClampedArray(new ArrayBuffer(width * height * 4));
    const rnd = mulberry32(layout.pit.w * 131 + layout.pit.h);
    const noise = new Float32Array(width * height);
    for (let i = 0; i < noise.length; i++) noise[i] = rnd();

    // Low-frequency mottling for the earth: a value per tile corner, blended.
    const mottle = new Float32Array((layout.gridW + 1) * (layout.gridH + 1));
    for (let i = 0; i < mottle.length; i++) mottle[i] = rnd() * 2 - 1;
    const mottleAt = (px: number, py: number) => {
        const fx = px / TILE;
        const fy = py / TILE;
        const x0 = Math.floor(fx);
        const y0 = Math.floor(fy);
        const tx = fx - x0;
        const ty = fy - y0;
        const row = layout.gridW + 1;
        const a = mottle[y0 * row + x0]!;
        const b = mottle[y0 * row + x0 + 1]!;
        const c = mottle[(y0 + 1) * row + x0]!;
        const d = mottle[(y0 + 1) * row + x0 + 1]!;
        return a * (1 - tx) * (1 - ty) + b * tx * (1 - ty) + c * (1 - tx) * ty + d * tx * ty;
    };

    const put = (px: number, py: number, rgb: Rgb, k = 1) => {
        const i = (py * width + px) * 4;
        data[i] = rgb[0] * k;
        data[i + 1] = rgb[1] * k;
        data[i + 2] = rgb[2] * k;
        data[i + 3] = 255;
    };
    const jitter = (rgb: Rgb, n: number, amount: number): Rgb => {
        const j = (n - 0.5) * 2 * amount;
        return [rgb[0] + j, rgb[1] + j, rgb[2] + j * 0.8];
    };

    const pitPx = { x: layout.pit.x * TILE, y: layout.pit.y * TILE, w: layout.pit.w * TILE, h: layout.pit.h * TILE };
    const circleR = centreCircleRadius(layout.pit);
    const cxPx = pitPx.x + pitPx.w / 2;
    const cyPx = pitPx.y + pitPx.h / 2;
    const aisles = new Set(layout.aisles.map(a => `${a.tx},${a.ty}`));

    for (let ty = 0; ty < layout.gridH; ty++) {
        for (let tx = 0; tx < layout.gridW; tx++) {
            const d = ringOf(layout, tx, ty);
            const tunnel = inTunnel(layout, tx, ty);
            for (let ly = 0; ly < TILE; ly++) {
                for (let lx = 0; lx < TILE; lx++) {
                    const px = tx * TILE + lx;
                    const py = ty * TILE + ly;
                    const n = noise[py * width + px]!;
                    if (tunnel) {
                        paintTunnel(put, jitter, px, py, n, d, ty === layout.gateRows[0] && ly < 3, ty === layout.gateRows[2] && ly > TILE - 4);
                    } else if (d === 0) {
                        paintEarth(put, jitter, px, py, n, mottleAt(px, py), pitPx, cxPx, cyPx, circleR, noise, width);
                    } else if (d === APRON) {
                        paintPaving(put, jitter, px, py, n, 1);
                    } else if (d >= STAND_FROM && d < RIM) {
                        paintTier(put, jitter, layout, aisles.has(`${tx},${ty}`), tx, ty, d, lx, ly, px, py, n);
                    } else if (d === RIM) {
                        paintRim(put, jitter, layout, tx, ty, lx, ly, px, py, n);
                    } else if (d === PIT_WALL) {
                        paintPitWall(put, jitter, layout, tx, ty, lx, ly, px, py, n);
                    } else if (d > RIM) {
                        put(px, py, jitter(ARENA_DARK, n, 2));
                    }
                }
            }
        }
    }
    return { width, height, data };
}

type Put = (px: number, py: number, rgb: Rgb, k?: number) => void;
type Jitter = (rgb: Rgb, n: number, amount: number) => Rgb;

const EARTH: Rgb = [170, 116, 74];
const EARTH_DARK: Rgb = [146, 98, 62];
const EARTH_LIGHT: Rgb = [192, 138, 92];
const PEBBLE: Rgb = [112, 82, 58];

function paintEarth(
    put: Put,
    jitter: Jitter,
    px: number,
    py: number,
    n: number,
    mottle: number,
    pit: { x: number; y: number; w: number; h: number },
    cx: number,
    cy: number,
    r: number,
    noise: Float32Array,
    width: number,
): void {
    // Grain in 2×2 clumps, so it reads as earth and not as static.
    const clump = noise[(py & ~1) * width + (px & ~1)]!;
    let rgb: Rgb = clump < 0.12 ? EARTH_DARK : clump > 0.93 ? EARTH_LIGHT : EARTH;
    const m = mottle * 10;
    rgb = [rgb[0] + m, rgb[1] + m, rgb[2] + m * 0.7];
    rgb = jitter(rgb, n, 1.5);
    if (n > 0.996) rgb = PEBBLE;
    // The pit wall's shadow along the north edge and a softer one on the west.
    const fromTop = py - pit.y;
    const fromLeft = px - pit.x;
    let k = 1;
    if (fromTop < 10) k *= 0.72 + 0.028 * fromTop;
    if (fromLeft < 5) k *= 0.88 + 0.024 * fromLeft;

    // Chalk: an inset border, the centre line, the centre circle and spot.
    const inset = TILE / 2;
    const lx = px - pit.x;
    const ly = py - pit.y;
    const onBorder =
        lx >= inset && lx < pit.w - inset && ly >= inset && ly < pit.h - inset &&
        (lx < inset + 2 || lx >= pit.w - inset - 2 || ly < inset + 2 || ly >= pit.h - inset - 2);
    const onCentreLine = Math.abs(px + 0.5 - cx) <= 1 && ly >= inset && ly < pit.h - inset;
    const dist = Math.hypot(px + 0.5 - cx, py + 0.5 - cy);
    const onCircle = Math.abs(dist - r) <= 1;
    const onSpot = dist <= 3;
    if ((onBorder || onCentreLine || onCircle || onSpot) && n > 0.1) {
        const a = 0.62 + (n - 0.5) * 0.2;
        rgb = [rgb[0] * (1 - a) + CHALK[0] * a, rgb[1] * (1 - a) + CHALK[1] * a, rgb[2] * (1 - a) + CHALK[2] * a];
    }
    put(px, py, rgb, k);
}

const SLAB: Rgb = [188, 150, 108];
const MORTAR: Rgb = [116, 86, 60];

function paintPaving(put: Put, jitter: Jitter, px: number, py: number, n: number, k: number): void {
    const row = Math.floor(py / 12);
    const sx = (px + (row % 2) * 6) % 12;
    const sy = py % 12;
    if (sx === 0 || sy === 0) {
        put(px, py, MORTAR, k);
        return;
    }
    // Each slab its own shade, a lit top edge.
    const slab = (Math.floor((px + (row % 2) * 6) / 12) * 31 + row * 17) % 7;
    let rgb: Rgb = [SLAB[0] + slab * 2 - 6, SLAB[1] + slab * 2 - 6, SLAB[2] + slab - 3];
    if (sy === 1) rgb = [rgb[0] + 14, rgb[1] + 12, rgb[2] + 10];
    if (sy === 11 || sx === 11) rgb = [rgb[0] - 16, rgb[1] - 14, rgb[2] - 10];
    put(px, py, jitter(rgb, n, 5), k);
}

const SEAT: Rgb = [150, 114, 84];
const SEAT_LIP: Rgb = [190, 152, 112];
const RISER: Rgb = [96, 68, 50];
const STAIR_A: Rgb = [178, 142, 104];
const STAIR_B: Rgb = [124, 92, 68];

function paintTier(
    put: Put,
    jitter: Jitter,
    layout: ArenaLayout,
    aisle: boolean,
    tx: number,
    ty: number,
    d: number,
    lx: number,
    ly: number,
    px: number,
    py: number,
    n: number,
): void {
    const { pit } = layout;
    const row = d - STAND_FROM;
    // Higher tiers sit further from the torchlight.
    const k = 1 - row * 0.045;
    const north = ty === pit.y - d;
    const south = ty === pit.y + pit.h - 1 + d;
    const west = !north && !south && tx < pit.x;
    if (aisle) {
        // Stairs: shallow steps, darker cheeks either side.
        if (lx < 2 || lx > TILE - 3) {
            put(px, py, RISER, k);
            return;
        }
        const step = Math.floor(ly / 6) % 2 === 0;
        put(px, py, jitter(step ? STAIR_A : STAIR_B, n, 4), k);
        return;
    }
    let rgb: Rgb;
    if (north) {
        // The riser faces the pit (south): seen from the camera.
        rgb = ly < 15 ? SEAT : ly === 15 ? SEAT_LIP : RISER;
        if (ly > 15) rgb = [rgb[0] - (ly - 16) * 3, rgb[1] - (ly - 16) * 3, rgb[2] - (ly - 16) * 2];
    } else if (south) {
        // Rising away from the camera: only the step's edge shows.
        rgb = ly < 2 ? RISER : ly === 2 ? SEAT_LIP : SEAT;
    } else if (west) {
        rgb = lx > 18 ? RISER : lx === 18 ? SEAT_LIP : SEAT;
    } else {
        rgb = lx < 5 ? RISER : lx === 5 ? SEAT_LIP : SEAT;
    }
    // Block joints every tile along the tier.
    if ((north || south) && lx === 0 && rgb === SEAT) rgb = [rgb[0] - 18, rgb[1] - 16, rgb[2] - 12];
    if (!north && !south && ly === 0 && rgb === SEAT) rgb = [rgb[0] - 18, rgb[1] - 16, rgb[2] - 12];
    put(px, py, jitter(rgb, n, 5), k);
}

function paintTunnel(put: Put, jitter: Jitter, px: number, py: number, n: number, d: number, topWall: boolean, bottomWall: boolean): void {
    // The paving sinks into the dark the further out the tunnel runs, and
    // past the rim it is the dark.
    if (d >= RIM) {
        put(px, py, jitter(ARENA_DARK, n, 2));
        return;
    }
    const fade = Math.max(0, 1 - (d - PIT_WALL) / (RIM - PIT_WALL));
    // Its walls: a dark lip either side, so it reads as a cut, not a road.
    if (topWall || bottomWall) {
        put(px, py, RISER, 0.55 + 0.3 * fade);
        return;
    }
    paintPaving(put, jitter, px, py, n, 0.2 + 0.6 * fade);
}

const WALL_CAP: Rgb = [128, 96, 72];
const WALL_LIP: Rgb = [168, 132, 98];
const WALL_BLOCK: Rgb = [104, 76, 58];
const WALL_JOINT: Rgb = [62, 42, 32];

/**
 * The pit wall: a stone barrier between the apron and the front tier. Its
 * cap runs along the stands' side; its coursed face looks into the pit
 * (seen full on the north wall, as a sliver on the west and east, and not
 * at all on the south, which faces away from the camera).
 */
function paintPitWall(
    put: Put,
    jitter: Jitter,
    layout: ArenaLayout,
    tx: number,
    ty: number,
    lx: number,
    ly: number,
    px: number,
    py: number,
    n: number,
): void {
    const { pit } = layout;
    const north = ty === pit.y - PIT_WALL;
    const south = ty === pit.y + pit.h - 1 + PIT_WALL;
    const west = !north && !south && tx < pit.x;
    // How far into the face this pixel is (negative: on the cap).
    const face = north ? ly - 9 : south ? -1 : west ? lx - 18 : 5 - lx;
    let rgb: Rgb;
    if (face < 0) {
        rgb = WALL_CAP;
        if (south && ly < 3) rgb = WALL_JOINT;
        else if ((north || south) && px % 16 === 0) rgb = WALL_JOINT;
        else if (!north && !south && py % 16 === 0) rgb = WALL_JOINT;
    } else if (face === 0) {
        rgb = WALL_LIP;
    } else {
        // Courses of blocks, staggered, darkening toward the foot.
        const course = Math.floor((north ? ly - 10 : lx) / 5);
        const along = north ? px : py;
        const joint = (north ? (ly - 10) % 5 === 4 : false) || (along + course * 6) % 12 === 0;
        const shade = Math.max(0, face - 2) * 3;
        rgb = joint ? WALL_JOINT : [WALL_BLOCK[0] - shade, WALL_BLOCK[1] - shade, WALL_BLOCK[2] - shade * 0.8];
    }
    put(px, py, jitter(rgb, n, 4));
}

const CAP: Rgb = [140, 102, 74];
const CAP_LIP: Rgb = [176, 136, 98];
const FACE: Rgb = [84, 56, 42];

/** The rim: a parapet's cap, and its face where it looks over the stands. */
function paintRim(
    put: Put,
    jitter: Jitter,
    layout: ArenaLayout,
    tx: number,
    ty: number,
    lx: number,
    ly: number,
    px: number,
    py: number,
    n: number,
): void {
    const { pit } = layout;
    const north = ty === pit.y - RIM;
    const south = ty === pit.y + pit.h - 1 + RIM;
    const west = !north && !south && tx < pit.x;
    let rgb: Rgb;
    if (north) rgb = ly < 13 ? CAP : ly === 13 ? CAP_LIP : FACE;
    else if (south) rgb = ly < 2 ? FACE : ly === 2 ? CAP_LIP : CAP;
    else if (west) rgb = lx > 19 ? FACE : lx === 19 ? CAP_LIP : CAP;
    else rgb = lx < 4 ? FACE : lx === 4 ? CAP_LIP : CAP;
    // Coping blocks, every half tile.
    if (rgb === CAP && (north || south ? (px % 12 === 0) : (py % 12 === 0))) rgb = FACE;
    put(px, py, jitter(rgb, n, 4));
}
