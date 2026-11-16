/* global console -- a Node CLI script; docs/reference gets no Node globals from the lint config */
// Review previews for the delivered runtime PNGs (README §Previews).
//
//   node --experimental-transform-types --no-warnings \
//        --import ../../../scripts/ts-extension-resolver.mjs pipeline/previews.mjs
//   (run from docs/reference/world-map-art; build.mjs passes these flags)
//
// Geometry is imported from the LIVE `world-map.config.ts` — node table,
// derived roads, spurs, label box, card rect, square and compass anchors — so
// a moved node or card shows up here as misalignment instead of being copied
// into a table that silently goes stale. Text comes from `public/i18n/en.json`.
// Node composes the pixels; ImageMagick (`convert`, with an explicit TTF)
// only writes the annotation text.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createImage, readPng, writePng } from './png.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = resolve(here, '..');
const app = resolve(pkg, '../../..');
const runtime = resolve(pkg, 'feature/world-map');
const out = resolve(pkg, 'previews');
mkdirSync(out, { recursive: true });

const config = await import(resolve(app, 'src/app/features/town/config/world-map.config.ts'));
const { WORLD_MAP, WORLD_MAP_NODES, WORLD_MAP_EMBLEM_KEYS, worldMapEdges } = config;
const en = JSON.parse(readFileSync(resolve(app, 'public/i18n/en.json'), 'utf8'));
const shortName = node =>
    node.kind === 'region' ? en.dungeon_select.region[node.id].short : en.world_map.short[node.kind];

const FONT = ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'].find(
    existsSync,
);

/**
 * A representative save for the composition: Hometown and the Sealed Coast
 * cleared, the Spine and the Riven Hours open, everything past them shut,
 * the Pit and the Raid open — all three silhouettes on one screen.
 */
const STATE = {
    pit: 'open',
    raid: 'open',
    'the-hometown-wilds': 'cleared',
    'the-sealed-coast': 'cleared',
    'the-spine-of-the-sky': 'open',
    'the-riven-hours': 'open',
};
const stateOf = id => STATE[id] ?? 'shut';
const FRAME_ROW = { shut: 0, open: 1, cleared: 2 };
/** `brightness(0) invert(0.45)` — the overlay's locked-emblem filter. */
const LOCKED_GREY = Math.round(0.45 * 255);

// ─── Pixel helpers ───

function clone(img) {
    return { width: img.width, height: img.height, data: new Uint8Array(img.data) };
}

function blit(dst, src, dx, dy, { sx = 0, sy = 0, w = src.width, h = src.height, map = null } = {}) {
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const so = ((sy + y) * src.width + sx + x) * 4;
            if (src.data[so + 3] < 128) continue;
            const tx = dx + x;
            const ty = dy + y;
            if (tx < 0 || ty < 0 || tx >= dst.width || ty >= dst.height) continue;
            const rgb = map ? map(src.data.subarray(so, so + 3)) : src.data.subarray(so, so + 3);
            dst.data.set([rgb[0], rgb[1], rgb[2], 255], (ty * dst.width + tx) * 4);
        }
    }
}

function scale(img, k) {
    const o = createImage(img.width * k, img.height * k);
    for (let y = 0; y < o.height; y++) {
        for (let x = 0; x < o.width; x++) {
            const s = (Math.floor(y / k) * img.width + Math.floor(x / k)) * 4;
            o.data.set(img.data.subarray(s, s + 4), (y * o.width + x) * 4);
        }
    }
    return o;
}

function grey(img) {
    const o = clone(img);
    for (let i = 0; i < o.data.length; i += 4) {
        const l = Math.round(0.2126 * o.data[i] + 0.7152 * o.data[i + 1] + 0.0722 * o.data[i + 2]);
        o.data[i] = o.data[i + 1] = o.data[i + 2] = l;
    }
    return o;
}

function fill(img, x0, y0, w, h, rgb, a = 1) {
    for (let y = Math.max(0, Math.round(y0)); y < Math.min(img.height, Math.round(y0 + h)); y++) {
        for (let x = Math.max(0, Math.round(x0)); x < Math.min(img.width, Math.round(x0 + w)); x++) {
            const o = (y * img.width + x) * 4;
            for (let c = 0; c < 3; c++) img.data[o + c] = Math.round(img.data[o + c] * (1 - a) + rgb[c] * a);
            img.data[o + 3] = 255;
        }
    }
}

function frameRect(img, x, y, w, h, rgb, t = 2, dash = 0) {
    const on = k => !dash || Math.floor(k / dash) % 2 === 0;
    for (let k = 0; k < w; k++) {
        if (!on(k)) continue;
        fill(img, x + k, y, 1, t, rgb);
        fill(img, x + k, y + h - t, 1, t, rgb);
    }
    for (let k = 0; k < h; k++) {
        if (!on(k)) continue;
        fill(img, x, y + k, t, 1, rgb);
        fill(img, x + w - t, y + k, t, 1, rgb);
    }
}

// ─── Inputs ───

const backdrop = readPng(resolve(runtime, 'backdrop.png'));
const frames = readPng(resolve(runtime, 'node-frame.png'));
const emblems = Object.fromEntries(
    WORLD_MAP_EMBLEM_KEYS.map(k => [k, readPng(resolve(runtime, 'emblem', `${k}.png`))]),
);

/** Backdrop + markers at native size, the overlay's own stacking. */
function compose(idle = 0) {
    const img = clone(backdrop);
    for (const node of WORLD_MAP_NODES) {
        const sx = node.x / 3;
        const sy = node.y / 3;
        const state = stateOf(node.id);
        blit(img, frames, sx - 20, sy - 20, { sx: (FRAME_ROW[state] * 2 + idle) * 40, w: 40, h: 40 });
        const map = state === 'shut' ? () => [LOCKED_GREY, LOCKED_GREY, LOCKED_GREY] : null;
        blit(img, emblems[node.emblemKey], sx - 16, sy - 16, { map });
    }
    return img;
}

// ─── Plain previews ───

copyFileSync(resolve(runtime, 'backdrop.png'), resolve(out, 'backdrop-native.png'));
writePng(resolve(out, 'backdrop-x3.png'), scale(backdrop, 3));
writePng(resolve(out, 'backdrop-greyscale-x3.png'), scale(grey(backdrop), 3));
const composed = compose(0);
writePng(resolve(out, 'composition-native.png'), composed);
writePng(resolve(out, 'composition-x3.png'), scale(composed, 3));
writePng(resolve(out, 'composition-greyscale-x3.png'), scale(grey(composed), 3));

// ─── Marker sheet: every emblem in every state and idle frame, x4 ───
{
    const cell = 44;
    const cols = WORLD_MAP_EMBLEM_KEYS.length;
    const rows = 6;
    const sheet = createImage(cols * cell, rows * cell);
    // Sample backdrop meadow behind each marker so contrast is judged on the
    // painting, not on a flat swatch.
    for (let y = 0; y < sheet.height; y++) {
        for (let x = 0; x < sheet.width; x++) {
            const s = ((150 + (y % 40)) * backdrop.width + 200 + (x % 40)) * 4;
            sheet.data.set(backdrop.data.subarray(s, s + 4), (y * sheet.width + x) * 4);
        }
    }
    WORLD_MAP_EMBLEM_KEYS.forEach((key, c) => {
        for (let r = 0; r < rows; r++) {
            const ox = c * cell + 2;
            const oy = r * cell + 2;
            blit(sheet, frames, ox, oy, { sx: r * 40, w: 40, h: 40 });
            const map = r < 2 ? () => [LOCKED_GREY, LOCKED_GREY, LOCKED_GREY] : null;
            blit(sheet, emblems[key], ox + 4, oy + 4, { map });
        }
    });
    writePng(resolve(out, 'markers-x4.png'), scale(sheet, 4));
    writePng(resolve(out, 'markers-greyscale-x4.png'), scale(grey(sheet), 4));
}

// ─── Annotated composition: the runtime chrome over the art, at x3 ───
{
    const img = scale(composed, 3);
    const nodeById = Object.fromEntries(WORLD_MAP_NODES.map(n => [n.id, n]));
    const GOLD = [255, 215, 106];
    const GREY = [154, 160, 166];
    // Roads: the overlay's quadratic, a mid-point control pushed off the chord,
    // drawn as 18 px square pips on an 18 px gap (§4.5).
    const curve = (a, b) => {
        const cx = Math.round((a.x + b.x) / 2 - (b.y - a.y) * 0.15);
        const cy = Math.round((a.y + b.y) / 2 + (b.x - a.x) * 0.15);
        return t => [
            (1 - t) ** 2 * a.x + 2 * (1 - t) * t * cx + t * t * b.x,
            (1 - t) ** 2 * a.y + 2 * (1 - t) * t * cy + t * t * b.y,
        ];
    };
    const pips = (pt, rgb, a, size = 18, gap = 18) => {
        let acc = 0;
        let prev = pt(0);
        for (let t = 0; t <= 1; t += 0.0005) {
            const p = pt(t);
            acc += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
            prev = p;
            if (acc % (size + gap) < size) fill(img, p[0] - size / 2, p[1] - size / 2, size, size, rgb, a);
        }
    };
    const square = WORLD_MAP.squareAnchor;
    for (const id of ['the-hometown-wilds', 'pit', 'raid']) pips(curve(square, nodeById[id]), GOLD, 0.9);
    for (const edge of worldMapEdges()) {
        const arrived = stateOf(edge.to) !== 'shut';
        pips(curve(nodeById[edge.from], nodeById[edge.to]), arrived ? GOLD : GREY, arrived ? 0.9 : 0.45, arrived ? 18 : 9);
    }
    for (const node of WORLD_MAP_NODES) {
        if (!node.spur) continue;
        const end = { x: node.x + node.spur[0], y: node.y + node.spur[1] };
        pips(t => [node.x + (end.x - node.x) * t, node.y + (end.y - node.y) * t], GREY, 1, 9, 9);
        fill(img, end.x - 12, end.y - 12, 24, 24, GREY);
    }
    // The square's house and the compass (decoration the overlay draws).
    fill(img, square.x - 30, square.y - 8, 60, 32, [201, 139, 79]);
    frameRect(img, square.x - 30, square.y - 8, 60, 32, [107, 63, 34], 6);
    const comp = WORLD_MAP.compassAnchor;
    fill(img, comp.x - 3, comp.y - 36, 6, 72, [232, 224, 200], 0.7);
    fill(img, comp.x - 36, comp.y - 3, 72, 6, [232, 224, 200], 0.7);
    // Reservations: hit box (cyan), label budget box (magenta, dashed),
    // label plate (opaque panel, as drawn), card rect (panel).
    const lb = WORLD_MAP.labelBox;
    const text = [];
    for (const node of WORLD_MAP_NODES) {
        const hb = WORLD_MAP.hitBox;
        frameRect(img, node.x - hb / 2, node.y - hb / 2, hb, hb, [80, 230, 255], 3);
        fill(img, node.x - 6, node.y - 1, 12, 3, [255, 64, 64]);
        fill(img, node.x - 1, node.y - 6, 3, 12, [255, 64, 64]);
        const by = node.label === 'above' ? node.y - hb / 2 - lb.gap - lb.h : node.y + hb / 2 + lb.gap;
        frameRect(img, node.x - lb.w / 2, by, lb.w, lb.h, [255, 80, 220], 2, 10);
        const label = shortName(node);
        const plateW = Math.min(lb.w, 24 + label.length * 19);
        fill(img, node.x - plateW / 2, by + 4, plateW, 40, [0, 0, 0], 0.8);
        frameRect(img, node.x - plateW / 2, by + 4, plateW, 40, [200, 200, 200], 2);
        text.push(['white', 26, node.x - plateW / 2 + 12, by + 34, label]);
        text.push(['#50E6FF', 18, node.x + hb / 2 + 4, node.y - hb / 2 + 16, `(${node.x / 3},${node.y / 3})`]);
    }
    const card = WORLD_MAP.cardRect;
    fill(img, card.x, card.y, card.w, card.h, [0, 0, 0], 0.8);
    frameRect(img, card.x, card.y, card.w, card.h, [200, 200, 200], 3);
    text.push(['#FFD76A', 28, card.x + 18, card.y + 44, 'info card']);
    text.push(['white', 20, card.x + 18, card.y + 84, `cardRect ${card.x},${card.y} ${card.w}x${card.h}`]);
    text.push(['white', 20, card.x + 18, card.y + 116, 'cyan: 120 px hit box   red: node centre']);
    text.push(['white', 20, card.x + 18, card.y + 148, 'magenta: 330x48 label budget']);
    const raw = resolve(out, 'annotated-x3.png');
    writePng(raw, img);
    if (FONT) {
        const draws = text.flatMap(([fill, size, x, y, s]) => [
            '-fill', fill, '-pointsize', String(size), '-annotate', `+${Math.round(x)}+${Math.round(y)}`, s,
        ]);
        // -strip and no date chunks: the same inputs give the same bytes.
        execFileSync('convert', [raw, '-font', FONT, ...draws, '-strip', '-define', 'png:exclude-chunks=date,time', raw]);
    } else {
        console.warn('previews: no DejaVu TTF found — annotated-x3.png has boxes but no text');
    }
}

console.log(`previews written to ${out}`);
