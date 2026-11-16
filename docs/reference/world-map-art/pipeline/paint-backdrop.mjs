/* global process, console -- a Node CLI script; docs/reference gets no Node globals from the lint config */
// The world-map continent, painted at native 640x360 (doc 41 §4.2).
//
//   node pipeline/paint-backdrop.mjs [--seed 4107] [--out source/backdrop-v1.png]
//
// A procedural painting, not a tilemap: one seeded heightmap rendered in the
// game's oblique 3/4 view (nearer rows occlude farther ones, so a south face
// shows as a cliff), coloured from Object-palette ramps with top-left light
// and a baked ground shadow, then dressed with outlined props. The output is
// the SOURCE; `finish.mjs` is the pixelize step that quantises it to the
// shipped <=64-colour Object subset.
//
// Every motif is placed in SCREEN coordinates equal to the node table in
// `src/app/features/town/config/world-map.config.ts` divided by three, and
// `previews.mjs` overlays that table on the result to prove it.
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dress } from './dress-backdrop.mjs';
import { writePng } from './png.mjs';
import { Canvas, bayer, cellRandom, clamp, fbm, lerp, noise2, smoothstep } from './raster.mjs';
import { RAMPS } from './ramps.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name, fallback) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : fallback;
};
const SEED = Number(opt('--seed', '4107'));
const OUT = resolve(here, '..', opt('--out', 'source/backdrop-source.png'));

const W = 640;
const H = 360;
/** The horizon: sky above (doc 41 §4.2: y 0-83), map below. */
const HORIZON = 84;
/** Map rows below the canvas still render (a raised point draws higher). */
const MAP_H = H + 48;

// ─── Coastline (map px) ───
// One continent: the road runs east along the south shore, north up the
// east, and back west along the north (doc 41 §2.2's chain).
const COAST = [
    [-12, 150], [24, 132], [62, 116], [104, 102], [146, 95], [188, 93], [228, 92], [268, 93],
    [306, 96], [344, 97], [380, 100], [404, 108], [414, 124], [424, 142], [448, 154], [482, 156],
    [516, 150], [548, 143], [584, 137], [620, 132], [660, 128],
    [660, 236], [628, 242], [598, 249], [568, 256], [540, 263], [514, 271], [490, 280], [470, 290],
    [454, 300], [438, 312], [420, 323], [398, 331], [370, 336], [340, 336], [312, 333], [288, 331],
    [266, 335], [244, 339], [222, 338], [200, 335], [180, 331], [160, 325], [140, 318], [124, 314],
    [108, 313], [92, 315], [78, 320], [62, 327], [44, 332], [22, 335], [-12, 336],
];

/** A small islet group in the southern sea, west of the Raid's star. */
const ISLETS = [
    [[56, 352], [64, 347], [72, 349], [74, 356], [60, 358]],
];

/** River: from the central downs to the sea between the coast door and the ridge. */
const RIVER = [
    [292, 150], [282, 172], [268, 196], [252, 222], [244, 248], [246, 276], [256, 304], [264, 336],
];

function pointInPoly(x, y, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, yi] = poly[i];
        const [xj, yj] = poly[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}

function distToSegment(px, py, [ax, ay], [bx, by]) {
    const dx = bx - ax;
    const dy = by - ay;
    const t = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function distToPolyline(px, py, line, closed) {
    let d = Infinity;
    const n = closed ? line.length : line.length - 1;
    for (let i = 0; i < n; i++) d = Math.min(d, distToSegment(px, py, line[i], line[(i + 1) % line.length]));
    return d;
}

// ─── Fields (map px), computed once ───
const idx = (x, y) => y * W + x;
const landD = new Float32Array(W * MAP_H); // signed: >0 inland, <0 at sea
const height = new Float32Array(W * MAP_H);
const biome = new Array(W * MAP_H);
const water = new Uint8Array(W * MAP_H); // 1 = sea, 2 = river/pool

for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < W; x++) {
        // Ragged shore: the polygon distance displaced by two octaves of noise.
        const wobble = (fbm(x / 9, y / 9, 3, SEED) - 0.5) * 9 + (noise2(x / 3, y / 3, SEED + 7) - 0.5) * 2;
        let d = distToPolyline(x, y, COAST, true);
        d = pointInPoly(x, y, COAST) ? d : -d;
        for (const islet of ISLETS) {
            const di = distToPolyline(x, y, islet, true);
            if (pointInPoly(x, y, islet)) d = Math.max(d, di);
            else d = Math.max(d, -di);
        }
        landD[idx(x, y)] = d + wobble;
    }
}

const gauss = (x, y, cx, cy, r) => Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (r * r));
const cone = (x, y, cx, cy, r) => Math.max(0, 1 - Math.hypot(x - cx, y - cy) / r);

/** Riven Hours: a plateau of offset slabs (map px; the top renders ~18 px higher). */
const PLATEAU = [
    [334, 292], [352, 284], [380, 282], [404, 288], [418, 300], [416, 318], [398, 330], [366, 334],
    [342, 330], [332, 314],
];
const SLAB_SEEDS = [
    [344, 304, 15], [364, 292, 20], [390, 290, 17], [410, 304, 14], [356, 324, 13], [380, 314, 22],
    [402, 324, 16],
];

/** The north-west highland the painting is torn across (the World's Edge). */
const HIGHLAND = [[150, 106, 14, 34], [110, 116, 12, 30], [190, 104, 9, 26]];

function plateauHeight(x, y) {
    if (!pointInPoly(x, y, PLATEAU)) return 0;
    // Nearest slab seed decides the slab; within a px of a boundary is a crack.
    let best = Infinity;
    let second = Infinity;
    let h = 0;
    for (const [sx, sy, sh] of SLAB_SEEDS) {
        const d = Math.hypot(x - sx, (y - sy) * 1.3) + (fbm(x / 5, y / 5, 2, SEED + 13) - 0.5) * 9;
        if (d < best) {
            second = best;
            best = d;
            h = sh;
        } else if (d < second) second = d;
    }
    const crack = second - best < 1.6;
    return crack ? h - 7 : h;
}

function rawHeight(x, y) {
    const d = landD[idx(x, y)];
    if (d <= 0) return 0;
    let h = smoothstep(0, 14, d) * 3 + fbm(x / 22, y / 22, 3, SEED + 3) * 3;
    // Pit: the hillside west of town.
    h += cone(x, y, 38, 318, 32) * 26 * (0.85 + 0.3 * fbm(x / 6, y / 6, 2, SEED + 11));
    // Hometown: low crags among the pines.
    for (const [cx, cy, ch, r] of [
        [112, 262, 8, 9], [170, 258, 7, 8], [150, 236, 10, 10], [98, 238, 7, 8], [186, 240, 6, 7],
    ]) {
        h += cone(x, y, cx, cy, r) * ch * 1.4;
    }
    // The Sky Spine: a broad swell; the peaks themselves are drawn as
    // mountain props by the dressing pass, which reads far better at x3.
    h += gauss(x, y, 300, 258, 46) * 10 + gauss(x, y, 270, 262, 30) * 4;
    // Central downs and the rocky rise before the snowfield.
    h += gauss(x, y, 200, 190, 30) * 8 + gauss(x, y, 330, 192, 34) * 9 + gauss(x, y, 150, 160, 28) * 6;
    h += gauss(x, y, 432, 222, 22) * 14 + gauss(x, y, 412, 190, 26) * 7;
    // Northern Reach: a broad, smooth snowfield shelf.
    h += gauss(x, y, 478, 262, 50) * 4;
    // Hollow Crown: a flat-topped rise the ring stands on.
    h += smoothstep(36, 20, Math.hypot(x - 243, (y - 118) * 1.7)) * 6;
    // The north-west highland, high enough to stand against the sky.
    for (const [cx, cy, hh, r] of HIGHLAND) h += gauss(x, y, cx, cy, r) * hh;
    // Riven Hours plateau replaces whatever is under it.
    const p = plateauHeight(x, y);
    if (p) h = Math.max(h, p);
    // Coastal cliffs: the Sealed Coast's grey wall and the plateau's foot.
    if (x > 176 && x < 262 && d < 10) h = Math.max(h, 12 * smoothstep(0.5, 3, d) + fbm(x / 4, y, 2, SEED + 5) * 3);
    // Lantern Marches stay low and wet.
    const marsh = smoothstep(80, 40, Math.hypot(x - 570, (y - 192) * 1.2));
    h = lerp(h, 1.5, marsh * 0.8);
    // Sunless Span: flat country.
    const flat = smoothstep(70, 40, Math.hypot(x - 360, (y - 146) * 1.3));
    h = lerp(h, 3.5, flat * 0.85);
    return h;
}

const TARN_LEVEL = rawHeight(150, 158) - 1;

for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < W; x++) {
        const i = idx(x, y);
        const d = landD[i];
        if (d <= 0) {
            water[i] = 1;
            continue;
        }
        let h = rawHeight(x, y);
        // The river cuts down to the sea surface.
        const dr = distToPolyline(x, y, RIVER, false);
        const riverW = 0.8 + (y / 340) * 1.6;
        if (dr < riverW && pointInPoly(x, y, PLATEAU) === false) {
            water[i] = 2;
            h = 0;
        } else if (dr < riverW + 2) h = Math.min(h, 1.5 + (dr - riverW));
        // A tarn in the north-west downs, under the highland.
        const tarn = Math.hypot((x - 150) / 15, (y - 158) / 8) + (fbm(x / 5, y / 5, 2, SEED + 41) - 0.5) * 0.5;
        // Its surface sits at the land's own level, not down at the sea's.
        if (tarn < 1) {
            water[i] = 2;
            h = TARN_LEVEL;
        } else if (tarn < 1.9) h = lerp(TARN_LEVEL + 0.8, h, smoothstep(1.3, 1.9, tarn));
        // Marsh pools.
        const marsh = smoothstep(70, 30, Math.hypot(x - 572, (y - 192) * 1.2));
        if (marsh > 0.2 && fbm(x / 7, y / 5, 3, SEED + 40) < 0.38 * marsh + 0.05) {
            water[i] = 2;
            h = 0;
        }
        height[i] = h;
    }
}

// ─── Biomes (map px) ───
const ZONES = [
    // [name, cx, cy, radius] — nearest zone within its radius wins, with a
    // noise-warped boundary so biomes interleave instead of meeting on a ruler.
    ['woods', 134, 258, 50], ['woods', 94, 224, 38], ['woods', 172, 214, 32], ['woods', 58, 250, 24],
    ['woods', 70, 168, 26], ['woods', 196, 138, 18],
    ['shingle', 216, 326, 38],
    ['snow', 478, 254, 46], ['snow', 444, 230, 26], ['snow', 512, 238, 22],
    ['marsh', 572, 190, 72],
    ['sunless', 360, 142, 66],
    ['crown', 243, 116, 32],
    ['grove', 404, 206, 30], ['grove', 206, 176, 26], ['grove', 322, 178, 24], ['grove', 530, 236, 22],
];

for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < W; x++) {
        const i = idx(x, y);
        if (water[i]) {
            biome[i] = 'water';
            continue;
        }
        const warp = (fbm(x / 14, y / 14, 3, SEED + 50) - 0.5) * 0.7;
        // The last 15% of a zone's radius is a dithered hand-off to meadow,
        // so a biome frays into its neighbour instead of ending on a line.
        const fray = (fbm(x / 4, y / 4, 2, SEED + 52) - 0.5) * 0.3 + (cellRandom(x, y, SEED + 51) - 0.5) * 0.16;
        let best = 'meadow';
        let bestScore = 1;
        for (const [name, cx, cy, r] of ZONES) {
            const s = Math.hypot(x - cx, y - cy) / r + warp + fray;
            if (s < bestScore) {
                bestScore = s;
                best = name;
            }
        }
        const h = height[i];
        // Patchy snow where the snowfield thins into the downs.
        if (best === 'meadow' || best === 'grove') {
            let snowScore = Infinity;
            for (const [name, cx, cy, r] of ZONES) if (name === 'snow') snowScore = Math.min(snowScore, Math.hypot(x - cx, y - cy) / r + warp);
            const t = (snowScore - 1) / 0.4;
            if (t < 1 && fbm(x / 3, y / 2, 2, SEED + 53) > 0.42 + t * 0.4) best = 'snow';
        }
        if (pointInPoly(x, y, PLATEAU) && h > 8) best = 'plateau';
        else if (h > 30 && best !== 'meadow' && best !== 'woods') best = h > 38 ? 'peak' : 'rock';
        else if (landD[i] < 3.2 && best === 'shingle') best = 'beach';
        else if (landD[i] < 3.2 && best !== 'marsh') best = 'sand';
        biome[i] = best;
    }
}

// ─── Render: oblique, front to back ───
const canvas = new Canvas(W, H);
const ybuf = new Int32Array(W).fill(H);
const topMapY = new Int32Array(W * H).fill(-1); // screen px → map row it shows

function hAt(x, y) {
    x = clamp(x, 0, W - 1);
    y = clamp(y, 0, MAP_H - 1);
    return height[idx(x, y)];
}

/** Ground shadow cast down-right from anything taller (light is top-left). */
function shadowAt(x, y) {
    const h0 = hAt(x, y);
    let s = 0;
    for (let t = 1; t <= 18; t++) {
        const over = hAt(x - t, y - t) - t * 0.75 - h0;
        if (over > 0.5) s = Math.max(s, Math.min(1, over / 3));
    }
    return s;
}

function rampPick(ramp, value, x, y) {
    // value is a continuous ramp position; Bayer-dither between neighbours.
    const v = clamp(value + (bayer(x, y) - 0.5) * 0.85, 0, ramp.length - 1);
    return ramp[Math.round(v)];
}

function surfaceColour(x, y, sx, sy) {
    const i = idx(x, y);
    const b = biome[i];
    // A slope that falls away toward the top-left faces the light.
    const slope =
        (hAt(x + 2, y + 2) - hAt(x - 2, y - 2)) * 0.55 + (hAt(x + 2, y) - hAt(x - 2, y)) * 0.3 + (hAt(x, y + 2) - hAt(x, y - 2)) * 0.2;
    const shade = clamp(slope, -1.8, 1.8) - shadowAt(x, y) * 1.4;
    // Broad, soft texture: PMDO ground is mostly flat colour with a few
    // tonal patches, not per-pixel noise (which turns to static at x3).
    const tex = (fbm(x / 7, y / 7, 3, SEED + 60) - 0.5) * 1.3;
    const fine = cellRandom(x, y, SEED + 61) > 0.97 ? 0.6 : 0;
    switch (b) {
        case 'water': {
            // Inland water (river, tarn, marsh pool): a lit rim on its
            // far bank, deeper colour in the middle.
            const rim = !water[idx(x, y - 1)] ? 1.2 : 0;
            return rampPick(RAMPS.sea, 2.6 + rim - shadowAt(x, y) * 1.2 + (bayer(x, y) - 0.5) * 0.4, sx, sy);
        }
        case 'meadow':
            return rampPick(RAMPS.grass, 2.4 + shade + tex + fine, sx, sy);
        case 'woods':
            return rampPick(RAMPS.forest, 1.4 + shade + tex, sx, sy);
        case 'grove':
            return rampPick(RAMPS.grass, 1.8 + shade + tex + fine, sx, sy);
        case 'shingle':
            // Grey shore: a wind-flattened heath over grey stone.
            // Bare grey stone in broad patches, a stone or two in the turf.
            if (fbm(x / 6, y / 5, 2, SEED + 62) > 0.6) return rampPick(RAMPS.shingle, 1.8 + shade + tex * 0.4, sx, sy);
            if (cellRandom(x, y, SEED + 64) > 0.94) return RAMPS.shingle[2];
            return rampPick(RAMPS.grass, 1.3 + shade + tex * 0.5, sx, sy);
        case 'beach':
            return rampPick(RAMPS.shingle, 2.4 + shade + (cellRandom(x, y, SEED + 63) > 0.8 ? 0.8 : 0), sx, sy);
        case 'sand':
            return rampPick(RAMPS.sand, 2 + shade + tex * 0.6, sx, sy);
        case 'snow':
            return rampPick(RAMPS.snow, 2.6 + shade * 1.2 + tex * 0.5, sx, sy);
        case 'marsh':
            return rampPick(RAMPS.marsh, 2 + shade + tex + fine, sx, sy);
        case 'sunless':
            return rampPick(RAMPS.sunless, 1.6 + shade + tex * 0.8, sx, sy);
        case 'crown':
            return rampPick(RAMPS.grass, 2.1 + shade + tex, sx, sy);
        case 'plateau':
            return rampPick(RAMPS.plateau, 2.2 + shade + tex * 0.7 + fine, sx, sy);
        case 'rock':
            return rampPick(RAMPS.rock, 2 + shade * 1.3 + tex, sx, sy);
        case 'peak': {
            // Snow on the summits, rock where the slope is too steep to hold it.
            const steep = Math.abs(slope) > 1.4;
            return steep ? rampPick(RAMPS.rock, 2.2 + shade * 1.3, sx, sy) : rampPick(RAMPS.snow, 2.8 + shade, sx, sy);
        }
        default:
            return rampPick(RAMPS.grass, 2 + shade, sx, sy);
    }
}

function faceColour(x, y, k, span, sx, sy) {
    // k: px below the rim. West-facing faces catch the light.
    const i = idx(x, y);
    const b = biome[i];
    const lit = hAt(x - 1, y) < hAt(x + 1, y) - 0.3 ? 0.7 : hAt(x - 1, y) > hAt(x + 1, y) + 0.3 ? -0.7 : 0;
    const depth = k / Math.max(span, 1);
    const ramp =
        b === 'plateau' ? RAMPS.strata : b === 'shingle' || b === 'beach' || b === 'rock' || b === 'peak' ? RAMPS.cliffGrey
        : b === 'snow' ? RAMPS.cliffGrey : RAMPS.earth;
    if (k === 0) return null;
    if (b === 'plateau') {
        // Strata: bands every 3 px, keyed to the map row so slabs line up.
        const band = Math.floor((sy + Math.floor(x / 9)) / 3) % 2;
        return rampPick(ramp, 2.2 - depth * 1.6 + lit + band * 0.6, sx, sy);
    }
    return rampPick(ramp, 2.4 - depth * 1.8 + lit, sx, sy);
}

for (let y = MAP_H - 1; y >= 0; y--) {
    for (let x = 0; x < W; x++) {
        const i = idx(x, y);
        if (water[i] === 1) continue;
        const h = height[i];
        const ys = Math.round(y - h);
        if (ys >= ybuf[x]) continue;
        // The column runs from the rim down to whatever nearer row already
        // drew, or to sea level. Only a real drop shows a face; a gentle
        // south slope just shows more of its own surface.
        const bottom = Math.min(ybuf[x], y + 1, H);
        const span = bottom - ys;
        const drop = h - (water[idx(x, Math.min(y + 1, MAP_H - 1))] ? 0 : hAt(x, y + 1));
        const steep = drop > 2.2;
        for (let sy = Math.max(ys, 0); sy < bottom; sy++) {
            const k = sy - ys;
            const colour = k === 0 || !steep ? surfaceColour(x, y, x, sy) : faceColour(x, y, k, span, x, sy);
            if (!colour) continue;
            canvas.set(x, sy, colour);
            topMapY[sy * W + x] = y;
        }
        ybuf[x] = ys;
    }
}

// Water and sky fill whatever the land left open.
const seaDist = new Float32Array(W * H);
for (let sy = 0; sy < H; sy++) {
    for (let x = 0; x < W; x++) {
        // Distance to land, measured on the map plane (water sits at height 0,
        // so screen and map rows coincide).
        const i = idx(x, sy);
        seaDist[sy * W + x] = water[i] ? -landD[i] : 0;
    }
}

for (let sy = 0; sy < H; sy++) {
    for (let x = 0; x < W; x++) {
        if (canvas.alpha(x, sy)) continue;
        if (sy < HORIZON) continue;
        const i = idx(x, sy);
        const river = water[i] === 2; // only a river at sea level reaches this pass
        const d = river ? 3 : seaDist[sy * W + x];
        const haze = smoothstep(HORIZON + 22, HORIZON, sy);
        const shade = shadowAt(x, sy);
        let v;
        if (river) v = 3.2 - shade * 1.4;
        else if (d < 1.2) v = 5;
        else v = clamp(4.2 - Math.log2(1 + d / 3) * 0.95, 0.4, 4.2) + haze * 2.2 - shade * 1.2;
        // Wave dashes: short light runs on open water, sparser near the shore.
        const wave = noise2(x / 5, sy * 1.7, SEED + 70);
        if (!river && d > 6 && wave > 0.86 && cellRandom(Math.floor(x / 3), sy, SEED + 71) > 0.35) v += 1.1;
        canvas.set(x, sy, rampPick(RAMPS.sea, v, x, sy));
    }
}

// Sky (y 0-83): banded gradient, light at the horizon.
for (let sy = 0; sy < HORIZON; sy++) {
    for (let x = 0; x < W; x++) {
        if (canvas.alpha(x, sy)) continue;
        const t = sy / (HORIZON - 1);
        canvas.set(x, sy, rampPick(RAMPS.sky, 0.3 + t * t * 2.9, x, sy));
    }
}

// Props, weather and the World's Edge tear.
dress({ canvas, topMapY, biome, water, hAt, idx, W, H, HORIZON, SEED });

mkdirSync(dirname(OUT), { recursive: true });
writePng(OUT, canvas.image);
console.log(`painted ${OUT}`);
