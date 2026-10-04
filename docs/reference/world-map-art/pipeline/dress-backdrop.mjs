// The backdrop's dressing pass: every prop that stands ON the terrain — the
// Sky Spine's peaks, pines, groves, crags, the Hollow Crown's pillars, the
// Lantern Marches' lanterns and reeds, the Sealed Coast's door, the Pit's
// shaft, the Riftfall Isles, the cloud decks — and the World's Edge tear.
//
// Props keep doc 31 §3's 1 px grey-purple outline and top-left light; terrain
// (painted by `paint-backdrop.mjs`) has no global outline (doc 41 §4.2).
// Positions are SCREEN px of the 640x360 painting = node table / 3.
import { Canvas, bayer, cellRandom, clamp, fbm, noise2 } from './raster.mjs';
import { CREAM, OUTLINE, RAMPS } from './ramps.mjs';

const R = RAMPS;

// ─── Sprite builders: each returns an outlined Canvas and its foot anchor ───

function finishSprite(c, { outline = OUTLINE } = {}) {
    if (outline) c.outline(outline);
    return c;
}

function pine(size, snowy, seed) {
    const h = size; // canopy rows
    const half = Math.max(2, Math.round(size * 0.32));
    const c = new Canvas(half * 2 + 3, h + 4);
    const cx = half + 1;
    const tiers = size >= 11 ? 3 : 2;
    for (let r = 0; r < h; r++) {
        const tier = Math.floor((r / h) * tiers);
        const inTier = r - Math.floor((tier * h) / tiers);
        const hw = Math.min(half, Math.round((tier + 1) * (half / tiers) * 0.55 + inTier * 0.65));
        for (let dx = -hw; dx <= hw; dx++) {
            const x = cx + dx;
            const y = r + 1;
            let col;
            if (dx < 0) col = dx === -hw && inTier > 0 ? R.forest[2] : R.forest[3];
            else if (dx === 0) col = R.forest[2];
            else col = dx === hw ? R.forest[0] : R.forest[1];
            if (r === 0) col = R.forest[3];
            if (dx === -1 && inTier === 1 && cellRandom(r, seed, 3) > 0.4) col = R.forest[4];
            if (snowy && (inTier === 0 || (dx < 0 && inTier === 1))) col = dx <= 0 ? R.snow[4] : R.snow[2];
            c.set(x, y, col);
        }
    }
    c.set(cx, h + 1, R.wood[1]);
    c.set(cx, h + 2, R.wood[0]);
    return { sprite: finishSprite(c), ax: cx, ay: h + 2 };
}

function roundTree(r, seed) {
    const c = new Canvas(r * 2 + 3, r * 2 + 5);
    const cx = r + 1;
    const cy = r + 1;
    c.ellipse(cx, cy, r, r * 0.9, (x, y, nx, ny) => {
        const l = -nx * 0.6 - ny * 0.8 + (cellRandom(x, y, seed) - 0.5) * 0.5;
        if (l > 0.75) return R.grass[4];
        if (l > 0.15) return R.grass[3];
        if (l > -0.45) return R.grass[2];
        return R.grass[1];
    });
    c.set(cx, cy + r, R.wood[1]);
    c.set(cx, cy + r + 1, R.wood[0]);
    return { sprite: finishSprite(c), ax: cx, ay: cy + r + 1 };
}

function rock(w, h, seed, ramp = R.rock) {
    const c = new Canvas(w + 2, h + 2);
    const pts = [];
    const n = 7;
    for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const j = 0.8 + cellRandom(i, seed, 9) * 0.3;
        pts.push([1 + w / 2 + Math.cos(a) * (w / 2) * j, 1 + h / 2 + Math.sin(a) * (h / 2) * j]);
    }
    c.poly(pts, (x, y) => {
        const nx = (x - 1 - w / 2) / (w / 2);
        const ny = (y - 1 - h / 2) / (h / 2);
        const l = -nx * 0.7 - ny * 0.7;
        return l > 0.6 ? ramp[3] : l > -0.1 ? ramp[2] : ramp[1];
    });
    return { sprite: finishSprite(c), ax: Math.round(1 + w / 2), ay: h };
}

/**
 * A mountain RANGE as one sprite: the silhouette is the max of several
 * sub-peaks, so the ridge is continuous; each pixel takes its light from the
 * sub-peak that owns its column (west of that apex lit, east shaded), with
 * gullies running down each face and snow above a ragged line.
 */
function range(w, peaks, seed, { snow = 0.42 } = {}) {
    const maxH = Math.max(...peaks.map(p => p[1]));
    const c = new Canvas(w + 2, maxH + 3);
    const base = maxH + 1;
    const owner = x => {
        let best = null;
        let top = -Infinity;
        for (const [px, ph, slope] of peaks) {
            const t = ph - Math.abs(x - px) * slope + (noise2(x / 2.2, px, seed) - 0.5) * 2.2;
            if (t > top) {
                top = t;
                best = [px, ph, slope];
            }
        }
        return { top, peak: best };
    };
    for (let x = 0; x <= w; x++) {
        const { top, peak } = owner(x);
        if (top <= 0) continue;
        const [px, ph] = peak;
        for (let y = Math.round(base - top); y <= base; y++) {
            const fromTop = y - (base - ph); // px below the owning apex
            const ridge = px + fromTop * 0.12 + (noise2(y / 3, px, seed + 1) - 0.5) * 2;
            const lit = x < ridge;
            const gully = noise2(x / 1.3 + (lit ? y : -y) / 2.6, px, seed + 2) > 0.66;
            const snowLine = ph * snow + (noise2(x / 2, px, seed + 3) - 0.5) * 6;
            const depth = clamp((y - (base - top)) / Math.max(8, top), 0, 1);
            let col;
            if (fromTop < snowLine && fromTop >= 0) {
                col = lit ? (gully ? R.snow[2] : x > ridge - 2 ? R.snow[3] : R.snow[4]) : gully ? R.snow[0] : R.snow[1];
            } else if (lit) {
                const v = 3.1 - depth * 1.4 - (gully ? 0.9 : 0) + (bayer(x, y) - 0.5) * 0.6;
                col = R.rock[clamp(Math.round(v), 1, 3)];
            } else {
                const v = 1.5 - depth * 0.8 + (gully ? 0.8 : 0) + (bayer(x, y) - 0.5) * 0.6;
                col = R.rock[clamp(Math.round(v), 0, 2)];
            }
            // The foot greens over where the range meets the downs, and ends
            // raggedly so it melts into them rather than standing on a shelf.
            const foot = base - y;
            if (foot < Math.floor(noise2(x / 2.5, seed, 5) * 3)) continue;
            if (foot < 4 + noise2(x / 3, seed, 4) * 4) col = lit ? R.grass[2] : R.grass[1];
            c.set(1 + x, y, col);
        }
    }
    c.outline(OUTLINE);
    // No outline along the foot: the downs carry on beneath it.
    for (let y = c.height - 1; y >= base - 6; y--) {
        for (let x = 0; x < c.width; x++) {
            if (c.getHex(x, y) !== OUTLINE) continue;
            const above = y > 0 && c.alpha(x, y - 1) ? c.getHex(x, y - 1) : null;
            if (above === R.grass[1] || above === R.grass[2] || !c.alpha(x, y + 1)) {
                if (!(above && above !== R.grass[1] && above !== R.grass[2])) c.clear(x, y);
            }
        }
    }
    return { sprite: c, ax: 1, ay: base };
}

function pillar(h, broken, seed) {
    const c = new Canvas(9, h + 4);
    const top = broken ? 3 + Math.round(cellRandom(seed, 1, 2) * 4) : 1;
    for (let y = top; y < h + 2; y++) {
        for (let x = 2; x <= 6; x++) {
            let col = x <= 3 ? R.rock[3] : x === 4 ? R.rock[2] : R.rock[1];
            if (y === h + 1) col = R.rock[1];
            if (cellRandom(x, y, seed) > 0.9) col = R.rock[1];
            c.set(x, y, col);
        }
    }
    if (!broken) {
        // Capital and plinth, one px wider each side.
        for (let x = 1; x <= 7; x++) {
            c.set(x, 1, x <= 3 ? R.shingle[4] : R.rock[2]);
            c.set(x, h + 2, x <= 3 ? R.rock[2] : R.rock[1]);
        }
    } else {
        // A jagged break, lit from the top-left.
        for (let x = 2; x <= 6; x++) if (cellRandom(x, seed, 4) > 0.5) c.clear(x, top);
        c.set(3, top + 1, R.shingle[4]);
    }
    return { sprite: finishSprite(c), ax: 4, ay: h + 2 };
}

function lantern() {
    const c = new Canvas(7, 13);
    for (let y = 6; y <= 11; y++) c.set(3, y, y === 11 ? R.wood[0] : R.wood[1]);
    c.pattern(1, 1, ['.www.', 'wyCyw', 'yCCCy', 'wyCyw', '.oyo.'], {
        w: R.wood[0], y: R.lantern[1], C: CREAM, o: R.lantern[0],
    });
    return { sprite: finishSprite(c), ax: 3, ay: 11 };
}

/** A cumulus: overlapping lobes, flat-ish base, light from the top-left. */
function cloud(w, h, seed, ramp = R.cloud, outline = null) {
    const c = new Canvas(w + 2, h + 2);
    const lobes = Math.max(2, Math.round(w / 7));
    for (let i = 0; i < lobes; i++) {
        const t = (i + 0.5) / lobes;
        const lx = 1 + t * w;
        const lr = (h / 2) * (0.55 + Math.sin(t * Math.PI) * 0.5) * (0.85 + cellRandom(i, seed, 1) * 0.3);
        const ly = 1 + h - lr;
        c.ellipse(lx, ly, lr * 1.2, lr, (x, y, nx, ny) => {
            if (y > h) return null;
            const l = -nx * 0.5 - ny * 0.85 + (y - 1) / h - 0.5;
            const v = -nx * 0.45 - ny * 0.9;
            if (y >= h) return ramp[0];
            if (v > 0.55) return ramp[3];
            if (v > -0.15) return ramp[2];
            return l > 0.4 ? ramp[0] : ramp[1];
        });
    }
    if (outline) c.outline(outline);
    return { sprite: c, ax: 1, ay: h + 1 };
}

// ─── The pass ───

export function dress(ctx) {
    const { canvas, topMapY, biome, water, hAt, idx, W, H, HORIZON, SEED } = ctx;
    const props = []; // { sprite, x, y } — y is the foot row, the draw order key

    const place = ({ sprite, ax, ay }, x, y) => props.push({ sprite, x: Math.round(x - ax), y: Math.round(y - ay), foot: y });
    /** The screen row a map point renders at. */
    const screenY = (mx, my) => Math.round(my - hAt(mx, my));
    const biomeAt = (mx, my) => (mx < 0 || mx >= W || my < 0 ? 'water' : biome[idx(Math.round(mx), Math.round(my))]);

    // Sky first: banks of cloud low over the horizon (doc 41 §4.2), skipping
    // the north-west, which the tear owns.
    const skyClouds = [
        [212, 30, 30, 8], [262, 46, 42, 10], [330, 22, 26, 7], [380, 52, 48, 11], [446, 34, 30, 8],
        [520, 58, 40, 10], [578, 26, 34, 8], [612, 64, 26, 8], [300, 68, 30, 7], [186, 66, 24, 7],
    ];
    for (const [x, y, w, h] of skyClouds) {
        const { sprite } = cloud(w, h, x + y);
        canvas.draw(sprite, x - Math.round(w / 2), y - h);
    }
    // A low line of far islands sitting on the horizon.
    for (const [x0, w] of [[560, 22], [598, 10], [200, 14]]) {
        for (let x = 0; x < w; x++) {
            const t = x / (w - 1);
            const hh = Math.round(Math.sin(t * Math.PI) * 3 + noise2(x / 3, x0, 3) * 1.4);
            for (let y = 0; y <= hh; y++) canvas.set(x0 + x, HORIZON - y, y === hh ? R.sky[0] : R.sea[0]);
        }
    }

    // ── The Sky Spine (297, 260): a ridge, weather beneath its summits ──
    // Back range, then a lower front range overlapping its foot.
    place(range(164, [[12, 24, 0.95], [38, 44, 1.0], [66, 66, 1.1], [92, 56, 1.0], [116, 46, 1.0], [142, 28, 0.9]], 17, { snow: 0.28 }), 216, 252);
    place(range(110, [[10, 14, 0.8], [34, 22, 0.9], [74, 20, 0.85], [98, 12, 0.8]], 23, { snow: 0.12 }), 244, 262);
    // Foothill crags in front of the ridge.
    for (const [x, y, w, h] of [[250, 268, 10, 6], [342, 270, 9, 6], [268, 266, 7, 5], [326, 266, 8, 5]]) {
        place(rock(w, h, x + y), x, y);
    }

    // ── Pines: Hometown Wilds (140, 272) and the woods around it ──
    for (let my = 96; my < 345; my += 4) {
        for (let mx = 0; mx < W; mx += 4) {
            const jx = mx + Math.floor(cellRandom(mx, my, SEED + 1) * 4);
            const jy = my + Math.floor(cellRandom(mx, my, SEED + 2) * 4);
            const b = biomeAt(jx, jy);
            const snowy = b === 'snow';
            if (b !== 'woods' && !(snowy && cellRandom(jx, jy, SEED + 3) > 0.8)) continue;
            if (snowy && hAt(jx, jy) > 6) continue;
            // Keep the square's clearing and the crags open.
            if (Math.hypot(jx - 75, jy - 292) < 18) continue;
            if (fbm(jx / 10, jy / 10, 2, SEED + 4) < 0.32) continue;
            const size = 8 + Math.floor(cellRandom(jx, jy, SEED + 5) * 5);
            place(pine(size, snowy, jx * 3 + jy), jx, screenY(jx, jy));
        }
    }
    // Crags among the pines.
    for (const [x, y, w, h] of [
        [112, 252, 12, 8], [170, 250, 10, 7], [150, 225, 13, 9], [98, 230, 10, 7], [186, 232, 9, 6],
        [124, 286, 8, 5], [160, 292, 9, 6],
    ]) {
        place(rock(w, h, x * 5 + y), x, y);
    }

    // ── Groves of round trees across the downs ──
    for (let my = 150; my < 300; my += 5) {
        for (let mx = 0; mx < W; mx += 5) {
            const jx = mx + Math.floor(cellRandom(mx, my, SEED + 11) * 5);
            const jy = my + Math.floor(cellRandom(mx, my, SEED + 12) * 5);
            const b = biomeAt(jx, jy);
            const meadowTree = b === 'meadow' && cellRandom(jx, jy, SEED + 13) > 0.975 && hAt(jx, jy) < 9;
            if (b !== 'grove' && !meadowTree) continue;
            if (b === 'grove' && fbm(jx / 8, jy / 8, 2, SEED + 14) < 0.35) continue;
            place(roundTree(3 + Math.floor(cellRandom(jx, jy, SEED + 15) * 2), jx + jy), jx, screenY(jx, jy));
        }
    }

    // ── Hollow Crown (243, 100): a ring of pillars facing inward ──
    // A pale paved ring on the rise, then eight pillars on an ellipse that
    // clears the node frame (40 px) so the ring reads around it.
    const crown = { x: 243, y: 102, rx: 36, ry: 17 };
    for (let a = 0; a < 360; a += 2) {
        const r = (a * Math.PI) / 180;
        for (let k = -2; k <= 1; k++) {
            const x = Math.round(crown.x + Math.cos(r) * (crown.rx - 4 + k));
            const y = Math.round(crown.y + 6 + Math.sin(r) * (crown.ry - 3 + k * 0.5));
            canvas.set(x, y, k === -2 ? R.rock[1] : (x + y) % 3 ? R.shingle[3] : R.shingle[2]);
        }
    }
    for (let i = 0; i < 8; i++) {
        const r = (i / 8) * Math.PI * 2 + Math.PI / 8;
        const x = crown.x + Math.cos(r) * crown.rx;
        const y = crown.y + 6 + Math.sin(r) * crown.ry;
        const broken = i === 2 || i === 5;
        place(pillar(broken ? 12 : 16, broken, i + 1), x, y);
    }

    // ── Northern Reach (475, 245): a snowfield past a shifted boulder ──
    // Drift lines across the field, the furrow the boulder left, the boulder.
    for (let sy = 205; sy < 290; sy++) {
        for (let x = 410; x < 560; x++) {
            const my = topMapY[sy * W + x];
            if (my < 0 || biome[idx(x, my)] !== 'snow') continue;
            // Wind-cut drifts: long, thin, shadowed on their lee (south) side.
            const n = noise2(x / 9, sy / 1.2, SEED + 80);
            if (n > 0.74) canvas.set(x, sy, n > 0.8 ? R.snow[0] : R.snow[1]);
            else if (n > 0.69) canvas.set(x, sy, R.snow[2]);
            else if (cellRandom(x, sy, SEED + 81) > 0.992) canvas.set(x, sy, R.snow[4]);
        }
    }
    for (let t = 0; t <= 1; t += 0.02) {
        // The furrow runs from the boulder's old seat (east) to where it sits.
        const x = Math.round(472 - t * 22);
        const y = Math.round(262 - t * 6 + Math.sin(t * 6) * 0.6);
        canvas.set(x, y, R.snow[0]);
        canvas.set(x, y + 1, R.snow[1]);
        canvas.set(x, y - 1, R.snow[2]);
    }
    canvas.ellipse(474, 263, 5, 2, R.snow[0]);
    {
        const boulder = rock(20, 14, 77);
        // Snow cap on the boulder's lit top.
        const s = boulder.sprite;
        for (let y = 0; y < s.height; y++) {
            for (let x = 0; x < s.width; x++) {
                if (s.alpha(x, y) && s.getHex(x, y) !== OUTLINE && y < 6 + (x > 11 ? 1 : 0) && y > 0) {
                    s.set(x, y, x < 10 ? R.snow[4] : R.snow[2]);
                }
            }
        }
        place(boulder, 444, 258);
    }
    // A few snowy rocks to the east.
    for (const [x, y, w] of [[510, 246, 7], [528, 262, 6], [436, 246, 5], [498, 276, 8], [458, 282, 6], [520, 230, 5]]) place(rock(w, Math.round(w * 0.6), x, R.shingle), x, y);

    // ── Lantern Marches (555, 177): reeds round every pool, lit lanterns ──
    for (let sy = 140; sy < 240; sy++) {
        for (let x = 500; x < W; x++) {
            const my = topMapY[sy * W + x];
            if (my < 0 || biome[idx(x, my)] !== 'marsh') continue;
            const nearPool = water[idx(x, my + 1)] === 2 || water[idx(x - 1, my)] === 2 || water[idx(x + 1, my)] === 2;
            if (nearPool && cellRandom(x, sy, SEED + 90) > 0.55) {
                const hgt = 2 + Math.floor(cellRandom(x, sy, SEED + 91) * 3);
                for (let k = 0; k < hgt; k++) canvas.set(x, sy - k, k === hgt - 1 ? R.reed[2] : R.reed[1]);
            } else if (cellRandom(x, sy, SEED + 92) > 0.985) {
                canvas.set(x, sy, R.reed[2]);
                canvas.set(x, sy - 1, R.reed[1]);
            }
        }
    }
    const lanterns = [
        [520, 160], [538, 196], [584, 156], [604, 190], [572, 214], [512, 186], [622, 168], [596, 226],
        [548, 146], [530, 222],
    ];
    for (const [x, y] of lanterns) {
        // Glow: a dithered warm halo on the ground and the reeds.
        for (let dy = -7; dy <= 7; dy++) {
            for (let dx = -7; dx <= 7; dx++) {
                const d = Math.hypot(dx, dy * 1.2);
                const gx = x + dx;
                const gy = y + dy - 8;
                if (d < 7 && bayer(gx, gy) < 0.6 - d / 12) canvas.set(gx, gy, d < 3.5 ? R.lantern[3] : R.lantern[2]);
            }
        }
        place(lantern(), x, y);
    }

    // ── Riftfall Isles (477, 107): islands hanging over open water ──
    const isles = [
        // x, top y, half width, underside depth
        [477, 96, 30, 30], [428, 104, 13, 16], [530, 112, 15, 18], [516, 78, 9, 10], [446, 80, 7, 8],
    ];
    // Shadows on the sea first (down-right of each isle; light is top-left).
    for (const [x, y, hw, depth] of isles) {
        const sx = x + Math.round(hw * 0.35) + 4;
        const sy = y + depth + 10;
        for (let dy = -4; dy <= 4; dy++) {
            for (let dx = -hw; dx <= hw; dx++) {
                const n = (dx / hw) ** 2 + (dy / Math.max(2, hw * 0.22)) ** 2;
                if (n > 1 || sy + dy < HORIZON || sy + dy >= H) continue;
                const px = sx + dx;
                const py = sy + dy;
                if (water[idx(clamp(px, 0, W - 1), py)] !== 1) continue;
                if (n < 0.6 || bayer(px, py) < 0.5) canvas.set(px, py, n < 0.5 ? R.sea[0] : R.sea[1]);
            }
        }
    }
    isles.forEach(([x, y, hw, depth], i) => {
        const c = new Canvas(hw * 2 + 5, depth + 12);
        const cx = hw + 2;
        const ry = Math.max(2, Math.round(hw * 0.32));
        // Underside: a ragged inverted cone of rock and roots.
        for (let r = 0; r < depth; r++) {
            const t = r / depth;
            const half = Math.round(hw * (1 - t) ** 1.25 + (noise2(r / 2, i, 31) - 0.5) * 3 * (1 - t));
            for (let dx = -half; dx <= half; dx++) {
                const lit = dx < -half * 0.2;
                const v = (lit ? 2.6 : 1.4) - t * 1.6 + (bayer(dx + 9, r) - 0.5) * 0.8;
                c.set(cx + dx, ry + 2 + r, R.earth[clamp(Math.round(v), 0, 3)]);
            }
        }
        // Cliff band under the turf.
        for (let dx = -hw; dx <= hw; dx++) {
            c.set(cx + dx, ry + 1, dx < 0 ? R.earth[3] : R.earth[2]);
            c.set(cx + dx, ry + 2, dx < 0 ? R.earth[2] : R.earth[1]);
        }
        // The turf.
        c.ellipse(cx, ry + 1, hw, ry, (px, py, nx, ny) => {
            const l = -nx * 0.6 - ny * 0.8 + (cellRandom(px, py, i + 40) - 0.5) * 0.4;
            return l > 0.7 ? R.grass[4] : l > 0 ? R.grass[3] : R.grass[2];
        });
        c.outline(OUTLINE);
        canvas.draw(c, x - cx, y - ry - 1);
        // A thread of water falls from the largest isle.
        if (i === 0) {
            for (let k = 0; k < 26; k++) {
                const fy = y + ry + 4 + k;
                if (fy >= H) break;
                canvas.set(x + 9, fy, k % 3 === 2 ? R.sea[4] : R.sea[5]);
                if (k > 8 && k % 2) canvas.set(x + 10, fy, R.sea[4]);
            }
        }
        // Trees on the bigger isles.
        if (hw >= 13) {
            for (let k = 0; k < Math.round(hw / 6); k++) {
                const tx = x - hw + 6 + Math.round(cellRandom(k, i, 41) * (hw * 2 - 12));
                const ty = y + Math.round((cellRandom(k, i, 42) - 0.5) * ry);
                place(i === 0 && k % 2 ? pine(8, false, k) : roundTree(2, k + i), tx, ty);
            }
        }
    });

    // ── Sealed Coast (213, 315): grey shore, a sealed door in the cliff ──
    // Find the cliff face east of the node and set the door into it.
    {
        const door = [
            '..OOOOO..',
            '.OaaaaaO.',
            'OabbbbbbO',
            'ObcccccbO',
            'ObcdcdcbO',
            'ObccgccbO',
            'ObcggGcbO',
            'ObccgccbO',
            'ObcdcdcbO',
            'ObcccccbO',
            'ObcccccbO',
            'OOOOOOOOO',
        ];
        const key = {
            O: OUTLINE, a: R.rock[3], b: R.rock[2], c: R.cliffGrey[1], d: R.cliffGrey[0],
            g: R.lantern[1], G: CREAM,
        };
        canvas.pattern(242, 318, door, key);
        // Shingle steps down to the sea in front of it.
        for (let k = 0; k < 4; k++) canvas.rect(243 + k, 330 + k, 7 - k * 2 + 2, 1, k % 2 ? R.shingle[2] : R.shingle[3]);
    }
    // Grey boulders along the shingle.
    for (const [x, y] of [[188, 334], [198, 337], [230, 338], [262, 340], [176, 330]]) place(rock(5, 3, x * 3, R.shingle), x, y);

    // ── Riven Hours (373, 302): rubble at the plateau's cracked foot ──
    for (const [x, y] of [[338, 333], [352, 337], [412, 326], [398, 334], [420, 318]]) {
        place(rock(5, 4, x + 2, [R.strata[0], R.strata[1], R.strata[2], R.plateau[3]]), x, y);
    }

    // ── The Pit (46, 299): a shaft in the hillside west of town ──
    {
        const shaft = [
            '..OOOOOOOO..',
            '.OaabbbbbbO.',
            'OabkkkkkkkbO',
            'ObkkvvvvkkbO',
            'Obkvs.sssvkO',
            'Obkvvsssvvk.',
            '.OkkvvvvkkO.',
            '..OOOOOOOO..',
        ];
        const key = {
            O: OUTLINE, a: R.rock[3], b: R.rock[2], k: R.void[1], v: R.void[0], s: R.rock[1],
        };
        canvas.pattern(40, 321, shaft, key);
        // Worn steps cut into the slope leading to it.
        for (let k = 0; k < 3; k++) canvas.rect(52 + k * 2, 319 - k * 2, 3, 1, R.earth[3]);
    }

    // ── Raid (100, 333): a star over the southern sea — its reflection ──
    for (let y = 316; y < H; y++) {
        const w = Math.round(1 + (y - 316) / 14);
        for (let dx = -w; dx <= w; dx++) {
            const x = 100 + dx;
            if (water[idx(x, y)] !== 1) continue;
            if ((y + Math.abs(dx)) % 3 === 0 && cellRandom(x, y, SEED + 100) > 0.25) canvas.set(x, y, dx === 0 ? R.sea[5] : R.sea[4]);
        }
    }
    for (const [x, y, s] of [[86, 326, 2], [116, 340, 2], [92, 350, 1], [124, 328, 1], [108, 356, 1]]) {
        canvas.set(x, y, CREAM);
        for (let k = 1; k <= s; k++) {
            canvas.set(x - k, y, R.star[1]);
            canvas.set(x + k, y, R.star[1]);
            canvas.set(x, y - k, R.star[1]);
            canvas.set(x, y + k, R.star[1]);
        }
    }

    // ── Meadow detail: tufts and a few flowers ──
    for (let sy = HORIZON; sy < H; sy++) {
        for (let x = 0; x < W; x++) {
            const my = topMapY[sy * W + x];
            if (my < 0) continue;
            const b = biome[idx(x, my)];
            if (b !== 'meadow' && b !== 'crown' && b !== 'grove') continue;
            const r = cellRandom(x, sy, SEED + 110);
            if (r > 0.986) {
                canvas.set(x, sy, R.grass[4]);
                canvas.set(x - 1, sy + 1, R.grass[3]);
                canvas.set(x + 1, sy + 1, R.grass[3]);
            } else if (r < 0.003) canvas.set(x, sy, CREAM);
        }
    }

    // Draw every prop back to front.
    props.sort((a, b) => a.foot - b.foot);
    for (const p of props) canvas.draw(p.sprite, p.x, p.y);

    // ── Weather that sits IN FRONT of the land ──
    // Weather beneath the Sky Spine's summits: long flat bands across the
    // range's middle, lit on top, with a shaded underside.
    for (const [x, y, w] of [[258, 230, 34], [326, 226, 40], [296, 240, 30], [356, 242, 22]]) {
        for (let dx = 0; dx < w; dx++) {
            const t = dx / (w - 1);
            const th = Math.round(Math.sin(t * Math.PI) * 2 + (noise2(dx / 4, x, 9) - 0.5) * 1.2);
            for (let k = 0; k <= th; k++) {
                const yy = y - k;
                canvas.set(x - Math.round(w / 2) + dx, yy, k === th ? R.cloud[3] : k === 0 ? R.cloud[1] : R.cloud[2]);
            }
        }
    }
    // Sunless Span (358, 135): permanent cloud — a dark deck and its drizzle.
    for (let sy = 112; sy < 172; sy++) {
        for (let x = 296; x < 424; x++) {
            const inDeck = ((x - 360) / 64) ** 2 + ((sy - 140) / 34) ** 2 < 1;
            if (!inDeck) continue;
            if ((x + sy * 2) % 7 === 0 && cellRandom(x, sy, SEED + 120) > 0.55) {
                canvas.set(x, sy, R.storm[1]);
                canvas.set(x - 1, sy + 1, R.storm[1]);
            }
        }
    }
    // The deck: big overlapping storm cumuli, back row first.
    for (const [x, y, w, h] of [
        [322, 112, 46, 16], [362, 106, 54, 20], [404, 114, 40, 14], [300, 120, 30, 10],
        [342, 122, 44, 12], [386, 124, 46, 13], [420, 126, 22, 8],
    ]) {
        const { sprite } = cloud(w, h, x * 13 + y, R.storm, '#393142');
        canvas.draw(sprite, x - Math.round(w / 2), y - h);
    }

    // ── The World's Edge (133, 63): the painting stops ──
    tear(ctx);
}

/**
 * The north-west corner is unpainted void, and the boundary is a TORN edge:
 * a ragged cream paper fringe with the painting's own colours ending at it,
 * and a few flakes of painted land drifting off into the dark.
 */
function tear({ canvas, W, H, SEED }) {
    const RX = 178;
    const RY = 104;
    const edge = (x, y) => {
        // >0 inside the void. The radius wanders (large tears) and zigzags
        // (paper fibres), so the boundary is a rip, not an ellipse.
        const a = Math.atan2(y / RY, x / RX);
        const wander = (fbm(a * 3.1, 0.5, 3, SEED + 130) - 0.5) * 0.28;
        const fibre = (noise2(a * 60, 1.5, SEED + 131) - 0.5) * 0.05;
        return 1 + wander + fibre - Math.hypot(x / RX, y / RY);
    };
    // Scraps torn off the painting, drifting into the dark: each a ragged
    // paper flake carrying whatever paint it was torn from.
    const flakes = [
        [120, 56, 7, 4, R.sky], [100, 76, 5, 3, R.grass], [146, 34, 5, 3, R.sky], [74, 94, 6, 3, R.grass],
        [90, 44, 3, 2, R.sky],
    ];
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const e = edge(x, y);
            if (e < -0.03) continue;
            if (e > 0.012) {
                const speck = cellRandom(x, y, SEED + 132) > 0.995;
                canvas.set(x, y, speck ? R.void[1] : R.void[0]);
            } else if (e > 0) {
                // The paper fringe: unpainted canvas, its torn lip in shadow.
                canvas.set(x, y, e > 0.007 ? R.paper[0] : cellRandom(x, y, SEED + 133) > 0.3 ? R.paper[2] : R.paper[1]);
            } else if (e > -0.012) {
                // The paint thins out toward the rip.
                if (bayer(x, y) > 0.55) canvas.set(x, y, R.paper[1]);
            }
        }
    }
    for (const [fx, fy, rx, ry, ramp] of flakes) {
        const pts = [];
        for (let i = 0; i < 6; i++) {
            const a = (i / 6) * Math.PI * 2 + fx;
            const j = 0.7 + cellRandom(i, fx, 5) * 0.5;
            pts.push([fx + Math.cos(a) * rx * j, fy + Math.sin(a) * ry * j]);
        }
        canvas.poly(pts, (x, y) => (y - fy > ry * 0.35 || x - fx > rx * 0.6 ? R.paper[0] : ramp[ramp === R.sky ? 1 : 3]));
        canvas.set(Math.round(fx - rx * 0.4), Math.round(fy - ry * 0.3), R.paper[2]);
    }
}
