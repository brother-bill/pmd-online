import { SPOT_EDGE_MAX } from './spot-pattern';
import type { Spot } from './spot-pattern';
import type { SpotRamps } from './spot-ramps';

/**
 * The kernel under every Spinda painter (doc 94 §3.3, §4.4 and §5): erase
 * SpriteCollab's painted spots, then paint a pattern, into RGBA pixels in
 * place. `spinda-spots.ts` feeds it a sheet's frames or a portrait.
 *
 * Measured on 2026-12-21 over Spinda's real dungeon role set
 * (`DUNGEON_ACTOR_ANIMATIONS`: the 8 atlases the CDN has, 562 frames,
 * 6.54 MB of RGBA), erase and paint for one seed, each atlas the median of 9
 * runs after a warm-up, in headless Chromium on a 2D canvas's `ImageData`
 * (`scripts/spinda-spots-prototype.ts --bench`, fleet box): 6.3 ms
 * unthrottled and 28.4 ms with the CPU throttled 4x, the largest single
 * atlas 6.4 ms at 4x (Double). Node 22 on the same box: 9.0 ms, a fresh copy
 * of the pixels included. Doc 94 §6's budget is the prototype's 14.9 ms
 * unthrottled, 62.1 ms at 4x and 15.5 ms per atlas: this is under half of
 * each. The prototype's time went to a flood fill started from every pixel
 * of every frame and to `Map` lookups; here a fill starts only inside the
 * head's box and colors are compared in place.
 */

/** A head on one frame, in the pixels' own coordinates: the ellipse that outlines its sphere, and the facing's turn. */
export interface HeadEllipse {
    cx: number;
    cy: number;
    rx: number;
    ry: number;
    /** How far the face has turned from the camera, radians, positive toward screen right. */
    yaw: number;
}

/** One frame to paint: its rectangle in the pixels and its head, or no head (left exactly as it is). */
export interface PaintCell {
    x: number;
    y: number;
    w: number;
    h: number;
    head: HeadEllipse | null;
}

/** What a paint did, in pixels. */
export interface SpotPaintStats {
    /** Stock spot pixels put back to fur. */
    erased: number;
    /** Fur pixels painted with a spot shade. */
    painted: number;
    /** Spot-shade pixels judged a part (an ear, a hand, a foot) and left. */
    kept: number;
}

export interface PaintSpotOptions {
    /** The camera's pitch over the head, radians: the sprites look down a little, the portraits straight on. */
    pitch: number;
    /** Each spot's radius is multiplied by this (a portrait's spots are tuned to read like the sprite's). */
    spotScale?: number;
    /**
     * A portrait's extra care: a stock spot's soft edge goes with the spot,
     * the painted spots get one of their own, a spot covers the highlight,
     * and the mouth keeps its color.
     */
    portrait?: boolean;
}

/** A painted spot patch is one that lies this much inside the head (a spot running to the head's edge in profile). */
const SPOT_INSIDE_SHARE = 0.85;
/** ...or that lies mostly inside and touches the silhouette's rim on under this share of its border. */
const SPOT_RIM_SHARE = 0.4;

/** Darker than this (mean of R, G and B) is line work: the outline, the eyes, the mouth and their blends. */
const LINE_MEAN = 112;
/**
 * Where a portrait's mouth lies, in shares of the face's radii: this far below
 * the middle, and this far beside it. A wide-open mouth (Crying, Surprised)
 * reaches higher, level with the eyes' lower halves, but stays between them.
 */
const MOUTH_ZONES = [{ below: 0.3, beside: 0.45 }, { below: 0.05, beside: 0.36 }] as const;
/** ...and it is at least this many pixels, where a gap in an eye's swirl is a few. */
const MOUTH_MIN_PIXELS = 8;
/** ...and is walled in by line work on at least this share of its border. */
const MOUTH_WALL_SHARE = 0.6;

const isLine = (px: ArrayLike<number>, i: number) => px[i + 3] > 0 && px[i] + px[i + 1] + px[i + 2] < LINE_MEAN * 3;

const rgbAt = (px: ArrayLike<number>, i: number) => (px[i] << 16) | (px[i + 1] << 8) | px[i + 2];

function indexIn(ramp: readonly number[], color: number): number {
    for (let k = 0; k < ramp.length; k++) if (ramp[k] === color) return k;
    return -1;
}

function setRgb(px: Uint8ClampedArray | Uint8Array, i: number, color: number): void {
    px[i] = (color >> 16) & 255;
    px[i + 1] = (color >> 8) & 255;
    px[i + 2] = color & 255;
}

/**
 * Clear the soft edge round an erased portrait spot: each pixel touching the
 * spot, in a rim color or a darker fur shade, goes to light fur. One that
 * also touches line work is the eye's or the head's own shading and stays.
 */
function clearSpotEdge(
    pixels: Uint8ClampedArray | Uint8Array,
    width: number,
    cell: { cx0: number; cy0: number; cx1: number; cy1: number },
    members: Int32Array,
    count: number,
    ramps: SpotRamps,
): void {
    const { cx0, cy0, cx1, cy1 } = cell;
    const cw = cx1 - cx0;
    const spot = new Set<number>(members.subarray(0, count));
    const edge = new Set<number>();
    const around = (x: number, y: number, visit: (x: number, y: number) => void) => {
        for (let qy = Math.max(cy0, y - 1); qy <= Math.min(cy1 - 1, y + 1); qy++) {
            for (let qx = Math.max(cx0, x - 1); qx <= Math.min(cx1 - 1, x + 1); qx++) if (qx !== x || qy !== y) visit(qx, qy);
        }
    };
    for (const p of spot) {
        around(cx0 + (p % cw), cy0 + Math.floor(p / cw), (x, y) => {
            const q = (y - cy0) * cw + (x - cx0);
            if (!spot.has(q)) edge.add(q);
        });
    }
    for (const q of edge) {
        const x = cx0 + (q % cw);
        const y = cy0 + Math.floor(q / cw);
        const i = (y * width + x) * 4;
        const color = rgbAt(pixels, i);
        if (!pixels[i + 3] || (indexIn(ramps.rim ?? [], color) < 0 && indexIn(ramps.fur, color) < 1)) continue;
        let line = false;
        around(x, y, (nx, ny) => { line ||= isLine(pixels, (ny * width + nx) * 4); });
        if (!line) setRgb(pixels, i, ramps.fur[0]);
    }
}

/**
 * Erase the stock spots and paint `spots` on every cell with a head, in place.
 * With no spots it only erases.
 *
 * Erase: spot-shade pixels (the erasable shades, `eraseMap`) group into
 * 4-connected patches. A patch is a painted spot when 85% of it lies inside
 * the head ellipse, or when most of it does and the silhouette's rim
 * (transparent pixels, or outline pixels with a transparent pixel beside
 * them) makes up under 40% of its border; it goes back to fur shade for
 * shade. Ears sit above the ellipse and hands and feet below it, all drawn
 * against the rim, so they stay. An eye's outline is not the rim, so a spot
 * that wraps round an eye is still a spot.
 *
 * Paint: each opaque fur pixel inside the ellipse is unprojected onto the
 * head's sphere (the ellipse is its outline), the camera's pitch and the
 * facing's yaw are undone to reach head-local space, and the point is
 * tested against each spot's wobbled edge. A hit takes the spot shade of its
 * fur shade's rank (`paintMap`). A spot turned away has no pixel to land on,
 * and a left and a right facing show two sides of one head, never a mirror
 * image. Nothing but fur and erasable spot shades is ever written.
 */
export function paintSpotCells(
    pixels: Uint8ClampedArray | Uint8Array,
    width: number,
    cells: readonly PaintCell[],
    ramps: SpotRamps,
    spots: readonly Spot[],
    options: PaintSpotOptions,
): SpotPaintStats {
    const stats: SpotPaintStats = { erased: 0, painted: 0, kept: 0 };
    const height = Math.floor(pixels.length / 4 / width);
    let area = 0;
    for (const cell of cells) if (cell.head) area = Math.max(area, cell.w * cell.h);
    if (!area) return stats;
    const seen = new Uint8Array(area);
    const stack = new Int32Array(area);
    const members = new Int32Array(area);
    const scale = options.spotScale ?? 1;
    const flat = spots.map(s => {
        const r = s.r * scale;
        // A point further than the edge can ever reach is skipped before the acos.
        const reach = Math.min(Math.PI, r * SPOT_EDGE_MAX);
        return { s, r, cut: Math.max(0, Math.cos(reach)) };
    });
    const cp = Math.cos(options.pitch);
    const sp = Math.sin(options.pitch);

    for (const cell of cells) {
        const head = cell.head;
        if (!head || head.rx <= 0 || head.ry <= 0) continue;
        // The cell, clipped to the pixels.
        const cx0 = Math.max(0, cell.x);
        const cy0 = Math.max(0, cell.y);
        const cx1 = Math.min(width, cell.x + cell.w);
        const cy1 = Math.min(height, cell.y + cell.h);
        if (cx1 <= cx0 || cy1 <= cy0) continue;
        const cw = cx1 - cx0;
        // The head's box, clipped to the cell.
        const hx0 = Math.max(cx0, Math.floor(head.cx - head.rx));
        const hx1 = Math.min(cx1 - 1, Math.ceil(head.cx + head.rx));
        const hy0 = Math.max(cy0, Math.floor(head.cy - head.ry));
        const hy1 = Math.min(cy1 - 1, Math.ceil(head.cy + head.ry));
        const inside = (x: number, y: number) => {
            const nx = (x + 0.5 - head.cx) / head.rx;
            const ny = (y + 0.5 - head.cy) / head.ry;
            return nx * nx + ny * ny <= 1;
        };
        // An outline pixel with a transparent pixel (or the cell's edge) beside it: the silhouette's rim.
        const rim = (x: number, y: number) => {
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const qx = x + dx;
                    const qy = y + dy;
                    if (qx < cx0 || qy < cy0 || qx >= cx1 || qy >= cy1) return true;
                    if (!pixels[(qy * width + qx) * 4 + 3]) return true;
                }
            }
            return false;
        };
        const erasable = (i: number) => {
            if (!pixels[i + 3]) return -1;
            const k = indexIn(ramps.spot, rgbAt(pixels, i));
            return k >= 0 && (ramps.eraseMap[k] ?? -1) >= 0 ? k : -1;
        };

        // Erase. A patch with no pixel in the head's box is never a spot, so fills start only there.
        seen.fill(0, 0, cw * (cy1 - cy0));
        for (let y = hy0; y <= hy1; y++) {
            for (let x = hx0; x <= hx1; x++) {
                const at = (y - cy0) * cw + (x - cx0);
                if (seen[at] || erasable((y * width + x) * 4) < 0) continue;
                let top = 0;
                let count = 0;
                let border = 0;
                let shut = 0;
                let inHead = 0;
                let walled = 0;
                let sumX = 0;
                let sumY = 0;
                stack[top++] = at;
                seen[at] = 1;
                while (top) {
                    const p = stack[--top];
                    members[count++] = p;
                    const px = cx0 + (p % cw);
                    const py = cy0 + ((p - (p % cw)) / cw);
                    if (inside(px, py)) inHead++;
                    sumX += px;
                    sumY += py;
                    for (let n = 0; n < 4; n++) {
                        const qx = n === 0 ? px + 1 : n === 1 ? px - 1 : px;
                        const qy = n === 2 ? py + 1 : n === 3 ? py - 1 : py;
                        if (qx < cx0 || qy < cy0 || qx >= cx1 || qy >= cy1) {
                            border++;
                            shut++;
                            continue;
                        }
                        const iq = (qy * width + qx) * 4;
                        if (erasable(iq) >= 0) {
                            const q = (qy - cy0) * cw + (qx - cx0);
                            if (!seen[q]) {
                                seen[q] = 1;
                                stack[top++] = q;
                            }
                            continue;
                        }
                        border++;
                        if (isLine(pixels, iq)) walled++;
                        if (!pixels[iq + 3] || (rgbAt(pixels, iq) === ramps.outline && rim(qx, qy))) shut++;
                    }
                }
                const midX = Math.abs(sumX / count + 0.5 - head.cx) / head.rx;
                const midY = (sumY / count + 0.5 - head.cy) / head.ry;
                const isMouth = options.portrait === true
                    && count >= MOUTH_MIN_PIXELS
                    && walled >= border * MOUTH_WALL_SHARE
                    && MOUTH_ZONES.some(zone => midY > zone.below && midX < zone.beside);
                const isSpot = !isMouth && (inHead >= count * SPOT_INSIDE_SHARE || (inHead * 2 > count && shut < border * SPOT_RIM_SHARE));
                if (!isSpot) {
                    stats.kept += count;
                    continue;
                }
                for (let m = 0; m < count; m++) {
                    const p = members[m];
                    const i = ((cy0 + ((p - (p % cw)) / cw)) * width + cx0 + (p % cw)) * 4;
                    const fur = ramps.fur[ramps.eraseMap[indexIn(ramps.spot, rgbAt(pixels, i))]];
                    pixels[i] = (fur >> 16) & 255;
                    pixels[i + 1] = (fur >> 8) & 255;
                    pixels[i + 2] = fur & 255;
                }
                stats.erased += count;
                if (options.portrait) clearSpotEdge(pixels, width, { cx0, cy0, cx1, cy1 }, members, count, ramps);
            }
        }

        // Paint.
        if (!flat.length) continue;
        const cy = Math.cos(head.yaw);
        const sy = Math.sin(head.yaw);
        if (options.portrait) seen.fill(0, 0, cw * (cy1 - cy0));
        for (let y = hy0; y <= hy1; y++) {
            const ny = (y + 0.5 - head.cy) / head.ry;
            for (let x = hx0; x <= hx1; x++) {
                const i = (y * width + x) * 4;
                if (!pixels[i + 3]) continue;
                const shade = rgbAt(pixels, i);
                const fur = options.portrait && shade === ramps.highlight ? 0 : indexIn(ramps.fur, shade);
                const rank = fur < 0 ? -1 : ramps.paintMap[fur] ?? -1;
                if (rank < 0 || rank >= ramps.spot.length) continue;
                const nx = (x + 0.5 - head.cx) / head.rx;
                const d2 = nx * nx + ny * ny;
                if (d2 > 1) continue;
                // View space: x right, y up, z toward the camera.
                const vy = -ny;
                const vz = Math.sqrt(1 - d2);
                // Undo the pitch (the camera looks down, so the crown leans toward it)...
                const ly = vy * cp - vz * sp;
                const pz = vy * sp + vz * cp;
                // ...then the yaw: local = R_y(-yaw) · view.
                const lx = nx * cy - pz * sy;
                const lz = nx * sy + pz * cy;
                for (const { s, r, cut } of flat) {
                    const dot = lx * s.c[0] + ly * s.c[1] + lz * s.c[2];
                    if (dot <= cut) continue;
                    const angle = Math.acos(Math.min(1, dot));
                    const u = lx * s.e1[0] + ly * s.e1[1] + lz * s.e1[2];
                    const v = lx * s.e2[0] + ly * s.e2[1] + lz * s.e2[2];
                    const theta = Math.atan2(v, u);
                    let edge = 1;
                    for (let k = 0; k < s.wobble.length; k += 2) edge += s.wobble[k] * Math.cos((k / 2 + 1) * theta + s.wobble[k + 1]);
                    if (angle > r * edge) continue;
                    const color = ramps.spot[rank];
                    pixels[i] = (color >> 16) & 255;
                    pixels[i + 1] = (color >> 8) & 255;
                    pixels[i + 2] = color & 255;
                    stats.painted++;
                    if (options.portrait) seen[(y - cy0) * cw + (x - cx0)] = 1;
                    break;
                }
            }
        }
        // A portrait's spots get the soft edge the stock ones had: the light fur beside them takes the mid shade.
        if (!options.portrait) continue;
        for (let y = hy0; y <= hy1; y++) {
            for (let x = hx0; x <= hx1; x++) {
                const at = (y - cy0) * cw + (x - cx0);
                if (seen[at]) continue;
                const beside = (x > cx0 && seen[at - 1]) || (x < cx1 - 1 && seen[at + 1]) || (y > cy0 && seen[at - cw]) || (y < cy1 - 1 && seen[at + cw]);
                const i = (y * width + x) * 4;
                if (beside && pixels[i + 3] && rgbAt(pixels, i) === ramps.fur[0]) setRgb(pixels, i, ramps.fur[1]);
            }
        }
    }
    return stats;
}
