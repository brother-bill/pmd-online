/**
 * The three-free half of the PMD sprite billboard (doc 44 §5): which row,
 * which frame, how many screen pixels per texel, where the feet and the hand
 * are. Promoted from the spike's `spike-logic.ts` by F3D-2.
 *
 * No three.js import on purpose: this file is plain math, safe to read from
 * anywhere, and it is what the specs pin. `pmd-billboard.ts` is the three
 * half and uses these to feed its shader.
 *
 * The spike's timing-bar math moved to `features/fishing/lib/fishing-machine-3d.ts`
 * with F3D-4; it is gameplay, not rendering.
 */

import type { OffsetData } from '../sprites/accessory-pose';
import { PMD_DIRECTIONS } from '../grid/grid-util';

/** PMD SpriteCollab row order — owned by grid-util, re-exported for the billboard. */
export { PMD_DIRECTIONS };

/**
 * How far past a sector edge the view has to go before the row changes
 * (doc 44 §5.2): about 5 degrees, so a camera parked on a boundary does not
 * flicker between two rows every frame.
 */
export const PMD_ROW_HYSTERESIS_RAD = 0.09;

/** SpriteCollab durations are ticks of 1/60 s (AnimData.xml and the manifest). */
const TICK_MS = 1000 / 60;

const SECTOR = Math.PI / 4;

/** Signed difference a - b folded into (-PI, PI]. */
function angleDelta(a: number, b: number): number {
    let d = (a - b) % (2 * Math.PI);
    if (d > Math.PI) d -= 2 * Math.PI;
    if (d <= -Math.PI) d += 2 * Math.PI;
    return d;
}

/** Screen angle (x right, y DOWN) at the centre of a PMD row. */
function rowAngle(row: number): number {
    return (2 - row) * SECTOR;
}

/**
 * Which of the eight PMD rows shows a Pokemon facing `facing` (world XZ) to a
 * camera looking along `camForward` (world XZ, need not be normalised).
 *
 * The sprite sheets are drawn for a top-down camera: "up" means walking away
 * from the viewer, "down" towards them. So the facing vector is projected
 * into the camera's frame — its component along the camera's right is screen
 * x, its component along the camera's forward is "away", which is screen -y.
 *
 * `previous` adds hysteresis: the current row is kept until the view is
 * `hysteresisRad` past the sector edge.
 */
export function pmdDirectionForView(
    facing: { x: number; z: number },
    camForward: { x: number; z: number },
    previous?: number,
    hysteresisRad = PMD_ROW_HYSTERESIS_RAD,
): number {
    const len = Math.hypot(camForward.x, camForward.z) || 1;
    const cx = camForward.x / len;
    const cz = camForward.z / len;
    // three's camera right for a forward (cx, 0, cz) is forward x up = (-cz, 0, cx).
    const screenX = facing.x * -cz + facing.z * cx;
    const away = facing.x * cx + facing.z * cz;
    const angle = Math.atan2(-away, screenX);

    if (previous !== undefined && previous >= 0 && previous < 8) {
        if (Math.abs(angleDelta(angle, rowAngle(previous))) <= SECTOR / 2 + hysteresisRad) {
            return previous;
        }
    }
    const row = 2 - Math.round(angle / SECTOR);
    return ((row % 8) + 8) % 8;
}

/**
 * The frame of a PMD animation playing for `elapsedMs`, looping.
 * `durations` are SpriteCollab ticks — 1/60 s each.
 */
export function pmdFrameAt(durations: readonly number[], elapsedMs: number): number {
    if (durations.length === 0) return 0;
    const total = durations.reduce((sum, d) => sum + d, 0) * TICK_MS;
    if (total <= 0) return 0;
    let t = ((elapsedMs % total) + total) % total;
    for (let i = 0; i < durations.length; i++) {
        t -= durations[i] * TICK_MS;
        if (t < 0) return i;
    }
    return durations.length - 1;
}

/**
 * The frame of a PMD animation played ONCE for `elapsedMs`: its frames in
 * turn, then its last frame held, as a 2D one-shot (an emote's Dance, a
 * swing) stands on its last frame until something else plays.
 */
export function pmdFrameOnce(durations: readonly number[], elapsedMs: number): number {
    if (durations.length === 0) return 0;
    const total = durations.reduce((sum, d) => sum + d, 0) * TICK_MS;
    if (!(elapsedMs < total)) return durations.length - 1;
    return pmdFrameAt(durations, Math.max(0, elapsedMs));
}

/**
 * Whole screen pixels per sprite texel for a billboard `distance` away.
 *
 * Pixel art only stays crisp when each texel covers an integer block of
 * pixels. The perspective size of one texel is computed, then rounded — so a
 * zoom changes the sprite's size in whole steps rather than smearing it
 * across fractional ones. Never below 1: a sprite smaller than its own art
 * drops texels, which reads worse than being a little too big.
 */
export function integerTexelScale(
    worldPerTexel: number,
    distance: number,
    fovYRad: number,
    viewportHeightPx: number,
): number {
    const worldPerScreen = 2 * Math.max(distance, 1e-3) * Math.tan(fovYRad / 2);
    const px = (worldPerTexel / worldPerScreen) * viewportHeightPx;
    return Math.max(1, Math.round(px));
}

/**
 * The rim light's texel step (doc 44 §5.4, F3D-6): the sun or moon's
 * direction as the camera sees it (`screenX` right, `screenY` up, any
 * length), snapped to the nearest of the eight neighbouring texels. The
 * shader lights an opaque texel whose neighbour that way is empty — the
 * sprite's edge that faces the light, exactly one texel wide. A light
 * straight ahead or behind (no screen direction) lights the top edge, which
 * is where a sky light falls.
 */
export function rimTexelStep(screenX: number, screenY: number): { x: number; y: number } {
    if (Math.hypot(screenX, screenY) < 1e-6) return { x: 0, y: 1 };
    const octant = Math.round(Math.atan2(screenY, screenX) / (Math.PI / 4));
    const angle = octant * (Math.PI / 4);
    // Round away float dust: cos(pi/2) is 6e-17, not 0.
    return { x: Math.round(Math.cos(angle)) || 0, y: Math.round(Math.sin(angle)) || 0 };
}

/**
 * How strongly the rim shows for a light `backness` behind the sprite
 * (the dot of the light direction with the camera's forward, -1..1): a
 * backlit sprite gets its full rim, a front-lit one a trace of it.
 */
export function rimBacklight(backness: number): number {
    return 0.35 + 0.65 * Math.min(1, Math.max(0, backness));
}

/** A point in drawing-buffer pixels, GL convention: x right, y UP. */
export interface ScreenPx {
    x: number;
    y: number;
}

/**
 * The bottom-left corner of a snapped frame, in whole drawing-buffer pixels
 * — the CPU twin of `BILLBOARD_VERTEX`'s snapped branch, and it has to stay
 * one: the hand anchor (below) is placed with it, so a drift would put the
 * line beside the paw instead of in it.
 *
 * `anchorPx` is the feet projected to the buffer; the frame's horizontal
 * centre and its `feetTexels` row land there, then the corner is floored
 * onto the pixel grid so every texel covers an exact `pxPerTexel` block.
 */
export function snappedFrameOrigin(
    anchorPx: ScreenPx,
    frameTexels: { w: number; h: number },
    feetTexels: number,
    pxPerTexel: number,
): ScreenPx {
    return {
        x: Math.floor(anchorPx.x - 0.5 * frameTexels.w * pxPerTexel + 0.5),
        y: Math.floor(anchorPx.y - feetTexels * pxPerTexel + 0.5),
    };
}

/**
 * Where the centre of texel (`tx`, `ty`) of a snapped frame lands on screen.
 * Texel coordinates are the atlas's: x right, y DOWN from the frame's top —
 * the unit SpriteCollab's `Offsets` data is written in.
 */
export function texelToScreenPx(
    origin: ScreenPx,
    texel: { x: number; y: number },
    frameHeightTexels: number,
    pxPerTexel: number,
): ScreenPx {
    return {
        x: origin.x + (texel.x + 0.5) * pxPerTexel,
        y: origin.y + (frameHeightTexels - texel.y - 0.5) * pxPerTexel,
    };
}

/**
 * Alpha of a `w` x `h` RGBA block (canvas `getImageData` layout), row 0 at
 * the TOP. The two feet readers below take this, so they can be spec'd
 * without a canvas.
 */
export interface RgbaBlock {
    readonly data: ArrayLike<number>;
    readonly w: number;
    readonly h: number;
}

function opaqueRowRange(block: RgbaBlock): { top: number; bottom: number } | null {
    let top = -1;
    let bottom = -1;
    for (let y = 0; y < block.h; y++) {
        for (let x = 0; x < block.w; x++) {
            if (block.data[(y * block.w + x) * 4 + 3] > 0) {
                if (top < 0) top = y;
                bottom = y;
                break;
            }
        }
    }
    return top < 0 ? null : { top, bottom };
}

/**
 * Texels from the frame's bottom edge up to where the Pokemon meets the
 * ground, read from the species' own `Shadow` frame (doc 44 §5.4) — the
 * same place the 2D game draws its shadow from, so the 3D leader stands
 * where the 2D one does.
 *
 * The shadow is a small blob centred on the contact point; its vertical
 * centre is the feet. Shadow and body frames share a centre (the 2D game
 * draws both at one origin), so a shadow frame of a different height is
 * re-centred onto the body's. Null when the frame is empty.
 */
export function feetFromShadow(shadow: RgbaBlock, bodyFrameHeight = shadow.h): number | null {
    const rows = opaqueRowRange(shadow);
    if (!rows) return null;
    const centreFromTop = (rows.top + rows.bottom + 1) / 2 + (bodyFrameHeight - shadow.h) / 2;
    return Math.max(0, Math.round(bodyFrameHeight - centreFromTop));
}

/**
 * How wide the species' `Shadow` blob is, in texels: its opaque columns'
 * span, what the 2D game draws under it and what the 3D contact shadow is
 * sized by. Null when the frame is empty.
 */
export function shadowWidthFromShadow(shadow: RgbaBlock): number | null {
    let left = -1;
    let right = -1;
    for (let x = 0; x < shadow.w; x++) {
        for (let y = 0; y < shadow.h; y++) {
            if (shadow.data[(y * shadow.w + x) * 4 + 3] > 0) {
                if (left < 0) left = x;
                right = x;
                break;
            }
        }
    }
    return left < 0 ? null : right - left + 1;
}

/** A frame's place on its sheet, texels (`FrameRect`'s shape). */
export interface SheetFrameRect {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}

/**
 * How far the drawn Pokémon reaches either side of its feet, in texels: the
 * widest of every frame on the sheet, measured from the frame's middle
 * column, which is where the billboard stands its anchor (`snappedFrameOrigin`).
 * `sheet` is the whole sheet's pixels; a frame rect off its edge is read as
 * far as it goes. Null when no frame has an opaque texel. A 3D room keeps
 * this much of a body inside its side walls (owner 2026-11-21: "regardless
 * of pokemon size, always keep them within the walls").
 */
export function opaqueHalfWidths(
    sheet: RgbaBlock,
    frames: Iterable<SheetFrameRect>,
    frameWidth: number,
): { readonly left: number; readonly right: number } | null {
    let left = -Infinity;
    let right = -Infinity;
    const middle = frameWidth / 2;
    for (const rect of frames) {
        const x1 = Math.min(rect.x + rect.w, sheet.w);
        const y1 = Math.min(rect.y + rect.h, sheet.h);
        let min = Infinity;
        let max = -Infinity;
        for (let y = Math.max(0, rect.y); y < y1; y++) {
            const row = y * sheet.w;
            for (let x = Math.max(0, rect.x); x < x1; x++) {
                if (sheet.data[(row + x) * 4 + 3] === 0) continue;
                const column = x - rect.x;
                if (column < min) min = column;
                if (column > max) max = column;
            }
        }
        if (max < 0) continue;
        left = Math.max(left, middle - min);
        right = Math.max(right, max + 1 - middle);
    }
    return Number.isFinite(left) ? { left: Math.max(0, left), right: Math.max(0, right) } : null;
}

/**
 * The spike's fallback when a sheet ships no `Shadow`: the lowest opaque
 * row of the body frame. SpriteCollab frames centre the body with empty
 * padding below, so the frame's bottom edge would float every Pokemon.
 */
export function feetFromLowestOpaqueRow(body: RgbaBlock): number {
    const rows = opaqueRowRange(body);
    return rows ? body.h - 1 - rows.bottom : 0;
}

/**
 * The hand holding the rod, in frame texels (x right, y down), or null when
 * the sheet marks none. SpriteCollab marks `red` = left hand and `blue` =
 * right (the same reading `accessory-pose.ts` makes); the rod goes in the
 * right hand when there is one. Several marker pixels are one cluster, and
 * its centroid is the point. Rows are matched by their `direction` id, not
 * by position — sparse sheets are legal.
 */
export function handTexel(offsets: OffsetData | undefined, row: number, frame: number): { x: number; y: number } | null {
    const markers = offsets?.find(r => r.direction === row)?.frames[frame];
    for (const colour of ['blue', 'red'] as const) {
        const points = markers?.[colour];
        if (!points?.length) continue;
        let x = 0;
        let y = 0;
        for (const p of points) {
            x += p.x;
            y += p.y;
        }
        const point = { x: x / points.length, y: y / points.length };
        if (Number.isFinite(point.x) && Number.isFinite(point.y)) return point;
    }
    return null;
}
