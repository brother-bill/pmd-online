import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../shared/config/balance.config';
import { isRecord } from '../../../../shared/lib/util/is-record';

/**
 * Ambient animation over a static painting: water, flowers, bushes, trees
 * (owner 2026-10-22, square v4: "animating, water, flowers, maybe bushes
 * rustling, trees would be nice but ideally doesn't ruin the look at all").
 *
 * The art contract names a rect of the painting and a horizontal strip of
 * frames for it; frame 0 IS the painting there, pixel for pixel, so the
 * animation standing still (reduced motion, a sheet that did not load) is
 * the static art and nothing else. This file is the Phaser-free half: the
 * contract's rows, the clock each kind plays on and the rustle trigger.
 * `ambient-anim-layer.ts` draws it. Reusable by any painted map.
 */

export const AMBIENT_ANIM_KINDS = ['water', 'flowers', 'bush', 'tree'] as const;
export type AmbientAnimKind = (typeof AMBIENT_ANIM_KINDS)[number];

export interface AmbientRect {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}

/**
 * A palette cycle: frame 0's pixels of these colours step one place along
 * the list every `stepMs` (classic water shimmer). Optional; a row with it
 * and one frame is animated entirely by the cycle.
 */
export interface AmbientPalette {
    readonly colours: readonly number[];
    readonly stepMs: number;
}

export interface AmbientAnimDef {
    readonly id: string;
    readonly kind: AmbientAnimKind;
    readonly rect: AmbientRect;
    /** Sheet path, relative to the map's own art (its contract's folder). */
    readonly sheet: string;
    readonly frames: number;
    readonly frameMs: number;
    /**
     * A mask image clipping the sheet, same frame size: any non-zero pixel
     * (luminance or alpha) keeps the sheet there, zero hides it. Binary on
     * purpose: the r4 export's water mask carries a per-pixel speed in its
     * grey level (64/128/192), which is not an opacity.
     */
    readonly mask?: string;
    readonly palette?: AmbientPalette;
}

function whole(value: unknown, min: number): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= min;
}

export function parseColour(value: unknown): number | null {
    if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffffff) return value;
    if (typeof value === 'string' && /^#?[0-9a-f]{6}$/i.test(value)) return parseInt(value.replace('#', ''), 16);
    return null;
}

function parsePalette(raw: unknown): AmbientPalette | null {
    if (!isRecord(raw)) return null;
    const list = raw['colours'] ?? raw['colors'] ?? raw['cycle'];
    const stepMs = raw['stepMs'];
    if (!Array.isArray(list) || list.length < 2 || !whole(stepMs, 1)) return null;
    const colours = list.map(parseColour);
    return colours.every((colour): colour is number => colour !== null) ? { colours, stepMs } : null;
}

/**
 * Read one row of a contract's `anims`. Null, with the reason in `problems`,
 * for a row the layer could not play: a map with one broken flower bed is a
 * map with one still flower bed.
 */
export function parseAmbientAnim(
    raw: unknown,
    where: string,
    bounds: { width: number; height: number },
    problems: string[],
): AmbientAnimDef | null {
    if (!isRecord(raw)) {
        problems.push(`${where}: not an object`);
        return null;
    }
    const { id, kind, sheet, frames, frameMs, mask } = raw;
    if (typeof id !== 'string' || !id) {
        problems.push(`${where}: no id`);
        return null;
    }
    if (!AMBIENT_ANIM_KINDS.includes(kind as AmbientAnimKind)) {
        problems.push(`${where} (${id}): kind must be one of ${AMBIENT_ANIM_KINDS.join(', ')}`);
        return null;
    }
    const rect = raw['rect'];
    if (!Array.isArray(rect) || rect.length !== 4 || !whole(rect[0], 0) || !whole(rect[1], 0) || !whole(rect[2], 1) || !whole(rect[3], 1)) {
        problems.push(`${where} (${id}): rect must be [x, y, w, h] in whole pixels`);
        return null;
    }
    const [x, y, w, h] = rect as [number, number, number, number];
    if (x + w > bounds.width || y + h > bounds.height) {
        problems.push(`${where} (${id}): rect runs off the ${bounds.width}×${bounds.height} painting`);
        return null;
    }
    if (typeof sheet !== 'string' || !sheet) {
        problems.push(`${where} (${id}): no sheet`);
        return null;
    }
    if (!whole(frames, 1) || !whole(frameMs, 1)) {
        problems.push(`${where} (${id}): frames and frameMs must be whole numbers of at least 1`);
        return null;
    }
    // A palette is played only on a one-frame row. On a row with frames it
    // is the art pipeline's note of how those frames were baked (the r4
    // export's water: `cycle` + `stepFromMask`), so it is not read at all.
    const palette = raw['palette'] === undefined || frames > 1 ? null : parsePalette(raw['palette']);
    if (raw['palette'] !== undefined && frames === 1 && !palette) {
        problems.push(`${where} (${id}): palette needs two or more colours and a stepMs; ignored`);
    }
    return {
        id,
        kind: kind as AmbientAnimKind,
        rect: { x, y, w, h },
        sheet,
        frames,
        frameMs,
        ...(typeof mask === 'string' && mask ? { mask } : {}),
        ...(palette ? { palette } : {}),
    };
}

/** A row's seed: the same phase for every player. */
export function ambientSeed(id: string): number {
    return hashString(`ambient:${id}`);
}

/**
 * Where in its loop a row starts, ms: neighbouring beds never move in step.
 * Read every frame for every row, so each row's draw is remembered.
 */
const phases = new Map<string, number>();
export function ambientPhaseMs(id: string, loopMs: number): number {
    let draw = phases.get(id);
    if (draw === undefined) {
        draw = mulberry32(ambientSeed(id))();
        phases.set(id, draw);
    }
    return Math.floor(draw * loopMs);
}

/** How long one frame holds when nothing is touching the row. */
export function idleFrameMs(def: Pick<AmbientAnimDef, 'kind' | 'frameMs'>): number {
    return def.kind === 'bush' ? def.frameMs * BALANCE.ambientAnims.bushIdleSlowdown : def.frameMs;
}

/**
 * The frame a row shows at `timeMs`. Reduced motion: 0, always (frame 0 is
 * the painting). A rustling bush plays at its authored pace from the
 * rustle's start for `rustleCycles` loops, then falls back to its idle sway.
 */
export function ambientFrame(
    def: Pick<AmbientAnimDef, 'id' | 'kind' | 'frames' | 'frameMs'>,
    timeMs: number,
    reducedMotion: boolean,
    rustleStartMs?: number,
): number {
    if (reducedMotion || def.frames <= 1) return 0;
    if (rustleStartMs !== undefined && timeMs >= rustleStartMs) {
        const into = Math.floor((timeMs - rustleStartMs) / def.frameMs);
        if (into < def.frames * BALANCE.ambientAnims.rustleCycles) return into % def.frames;
    }
    const step = idleFrameMs(def);
    const loop = step * def.frames;
    return Math.floor(((timeMs + ambientPhaseMs(def.id, loop)) % loop) / step);
}

/** How many places a palette cycle has stepped at `timeMs` (0 under reduced motion). */
export function paletteStep(palette: AmbientPalette, timeMs: number, reducedMotion: boolean): number {
    if (reducedMotion) return 0;
    return Math.floor(timeMs / palette.stepMs) % palette.colours.length;
}

/**
 * A walker, as the rustle sees it: an id and its feet, as a point or as the
 * feet box's centre and half size. The box matters: a bush is a collider, so
 * the leader's body stops AT its edge, and only a box reaches it there.
 */
export interface RustleBody {
    readonly id: string;
    readonly x: number;
    readonly y: number;
    readonly halfW?: number;
    readonly halfH?: number;
}

/**
 * Which bushes start rustling this frame: a walker's feet ENTERING a bush's
 * rect (grown by `rustleBrushPx`, so brushing past counts), once per
 * `rustleCooldownMs` a bush. Standing in a bush does not keep shaking it;
 * walking back in after leaving does. The leader and every peer count.
 */
export class RustleTracker {
    private readonly inside = new Set<string>();
    private readonly lastRustle = new Map<string, number>();

    constructor(private readonly bushes: readonly Pick<AmbientAnimDef, 'id' | 'rect'>[]) {}

    update(bodies: readonly RustleBody[], timeMs: number): string[] {
        const { rustleBrushPx: brush, rustleCooldownMs: cooldown } = BALANCE.ambientAnims;
        const started: string[] = [];
        const now = new Set<string>();
        for (const bush of this.bushes) {
            const { x, y, w, h } = bush.rect;
            let entered = false;
            for (const body of bodies) {
                const hw = body.halfW ?? 0;
                const hh = body.halfH ?? 0;
                const touching = body.x + hw >= x - brush && body.x - hw <= x + w + brush
                    && body.y + hh >= y - brush && body.y - hh <= y + h + brush;
                if (!touching) continue;
                const pair = `${bush.id}\u0000${body.id}`;
                now.add(pair);
                if (!this.inside.has(pair)) entered = true;
            }
            const last = this.lastRustle.get(bush.id);
            if (entered && (last === undefined || timeMs - last >= cooldown)) {
                this.lastRustle.set(bush.id, timeMs);
                started.push(bush.id);
            }
        }
        this.inside.clear();
        for (const pair of now) this.inside.add(pair);
        return started;
    }
}

/**
 * Re-colour frame 0's pixels for palette step `step`: each pixel whose RGB is
 * the cycle's colour `i` becomes colour `i + step`. Alpha is untouched, as is
 * every pixel outside the cycle. Works in place on RGBA bytes.
 */
export function cyclePalette(pixels: Uint8ClampedArray, palette: AmbientPalette, step: number): void {
    const index = new Map(palette.colours.map((colour, i) => [colour, i]));
    const n = palette.colours.length;
    for (let i = 0; i < pixels.length; i += 4) {
        const at = index.get((pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2]);
        if (at === undefined) continue;
        const colour = palette.colours[(at + step) % n];
        pixels[i] = (colour >> 16) & 255;
        pixels[i + 1] = (colour >> 8) & 255;
        pixels[i + 2] = colour & 255;
    }
}

/**
 * Each row's own depth: water lowest, then the rest in contract order, each a
 * hair apart inside its band. Unique on purpose. The town's evening draws a
 * dusk twin of every row at the row's depth (`TownLighting`), placed with
 * `moveAbove`, which leaves a twin that is already higher where it is; two
 * rows sharing a depth could then end up with one row's twin over the other
 * row, adding its light twice. A depth apiece keeps each pair together.
 */
export function ambientRowDepth(
    def: Pick<AmbientAnimDef, 'kind'>,
    index: number,
    depths: { readonly ground: number; readonly above: number },
): number {
    const band = def.kind === 'tree' ? depths.above : depths.ground;
    const rank = def.kind === 'water' || def.kind === 'tree' ? 0 : 1;
    return band + (rank * 1000 + index + 1) * 1e-5;
}

/**
 * Does a mask pixel keep the sheet? Binary: a transparent pixel or a black
 * one hides, anything else keeps. A greyscale PNG decodes opaque with its
 * grey in RGB; an alpha mask carries it in alpha. `i` is the pixel's alpha index.
 */
export function maskKeeps(mask: ArrayLike<number>, i: number): boolean {
    return mask[i] > 0 && (mask[i - 3] > 0 || mask[i - 2] > 0 || mask[i - 1] > 0);
}
