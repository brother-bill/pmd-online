/**
 * The game's one speech-bubble outline: box and tail as ONE pixel silhouette
 * (owner playtest 2026-11-29: "Our bubble / arrow system should look
 * consistent without the arrow edge when its connected to the bubble like
 * that").
 *
 * Every bubble with a tail draws from here, in Phaser and in HTML alike:
 *
 * - the canvas chat bubble (`createSpeechBubble`, so every chat, emote and
 *   NPC bubble, the café's customers and the Colosseum crowd too), light;
 * - the 3D views' walk-up prompt (`app-view-3d-label`, the room's seat
 *   prompt among them), dark, and their chat lines, light
 *   (`PmdSpeechBubbleComponent` turns this outline into an SVG);
 * - the café's doneness chips (two rings) and its crate-call bubbles.
 *
 * **Why one silhouette.** A box drawn with a border and a tail drawn under
 * it as a second shape leaves the box's border running across the top of
 * the tail: the tail reads as a separate arrow stuck on. That was the chat
 * bubble's fault until 2026-11-21, and the 3D prompt's (a bordered panel
 * over a borderless CSS triangle) until this file. Here the box and the tail
 * are one set of pixels, and the outline is computed from that set, so the
 * border goes round the union: along the box, down one tail wall, up the
 * other, with nothing across the join.
 *
 * **How a pixel is classified.** In frame px (one is `unit` world or CSS px
 * at the caller), each region is the previous one less its boundary: a
 * pixel whose four neighbors are not all in the region is boundary. On the
 * box's row that meets the tail, a pixel must ALSO have both lower
 * diagonals in the region (the mouth): with the four-neighbor rule alone
 * the opening was as wide as the tail's top row, so the tail's first wall
 * pixels sat under fill, one row below the border's cut ends, and read as
 * the two ends of a line across the arrow. With it, the border turns
 * straight down into each wall. A second ring (the café chip's colored rim)
 * is the same rule one row further in, so it follows the tail too.
 *
 * **How to paint it.** `regions[0]` is the whole silhouette; paint it the
 * outermost ring's color, then each next region over it, the last one the
 * fill. Each region is a solid set of whole frame px, so there is no seam to
 * show through, at any unit.
 *
 * The routine computes the shape with the tail at the bottom and turns it to
 * the side asked for, so every side has the same pixels.
 */

/** Which edge of the box the tail leaves from; it points away from the box. */
export type BubbleTailSide = 'bottom' | 'top' | 'left' | 'right';

export const BUBBLE_TAIL_SIDES: readonly BubbleTailSide[] = ['bottom', 'top', 'left', 'right'];

/** The tail every bubble draws unless it says otherwise, frame px. */
export const BUBBLE_TAIL = { halfWidth: 3, height: 4 } as const;

/** How many frame px each box corner is cut back on its outer row. */
export const BUBBLE_CORNER = 2;

/**
 * The two looks, as CSS. `light` is the chat bubble's cream on its navy ink;
 * `dark` is the HUD panel's (`--pmd-panel-bg` inside a `--pmd-panel-frame`
 * line), which the 3D prompt wears.
 */
export const BUBBLE_TONES = {
    light: { ink: '#1d1f3e', fill: '#fffbef' },
    dark: { ink: 'var(--pmd-panel-frame)', fill: 'var(--pmd-panel-bg)' },
} as const;

/** `light` for a canvas: ink, then fill (`paintBubbleOutline`'s colors). */
export const LIGHT_BUBBLE_COLORS: readonly [number, number] = [0x1d1f3e, 0xfffbef];

export type BubbleTone = keyof typeof BUBBLE_TONES;

export interface BubbleOutlineSpec {
    /** The box's own size as it stands on screen, whole frame px. */
    width: number;
    height: number;
    /** Default `bottom`. */
    side?: BubbleTailSide;
    /**
     * Where the box starts along the tail's edge, frame px from the tip: its
     * left for a top or bottom tail, its top for a side one. Default:
     * centered on the tip.
     */
    offset?: number;
    /**
     * Where the tail's base is centered along that edge, frame px from the
     * tip; 0 (default) is a straight tail. A café chip pushed off its stove
     * leans its tail back to it.
     */
    lean?: number;
    tailHalfWidth?: number;
    tailHeight?: number;
    corner?: number;
    /** Border rings, outermost first. Default 1. */
    rings?: number;
}

/** A rectangle in frame px, relative to the tail's tip. */
export interface BubbleRect {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}

export interface BubbleOutline {
    /**
     * `rings + 1` regions, each inside the one before: paint them in order,
     * the rings' colors then the fill's.
     */
    readonly regions: readonly (readonly BubbleRect[])[];
    /** The box, tail left out. */
    readonly box: BubbleRect;
    /** Everything the silhouette covers. */
    readonly bounds: BubbleRect;
}

const cache = new Map<string, BubbleOutline>();
const CACHE_LIMIT = 64;

/**
 * The outline for `spec`. Pure, and cached by its numbers: the café redraws
 * its chips every frame and must not rebuild them.
 */
export function bubbleOutline(spec: BubbleOutlineSpec): BubbleOutline {
    const side = spec.side ?? 'bottom';
    const across = side === 'bottom' || side === 'top';
    const length = Math.max(1, Math.round(across ? spec.width : spec.height));
    const depth = Math.max(1, Math.round(across ? spec.height : spec.width));
    const offset = Math.round(spec.offset ?? -length / 2);
    const lean = Math.round(spec.lean ?? 0);
    const half = Math.max(1, Math.round(spec.tailHalfWidth ?? BUBBLE_TAIL.halfWidth));
    const tail = Math.max(1, Math.round(spec.tailHeight ?? BUBBLE_TAIL.height));
    const corner = Math.max(0, Math.round(spec.corner ?? BUBBLE_CORNER));
    const rings = Math.max(1, Math.round(spec.rings ?? 1));
    const key = [side, length, depth, offset, lean, half, tail, corner, rings].join(',');
    const known = cache.get(key);
    if (known) return known;
    const outline = build(side, length, depth, offset, lean, half, tail, corner, rings);
    if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
    cache.set(key, outline);
    return outline;
}

interface Span {
    left: number;
    right: number;
}

function build(
    side: BubbleTailSide,
    length: number,
    depth: number,
    offset: number,
    lean: number,
    half: number,
    tail: number,
    corner: number,
    rings: number,
): BubbleOutline {
    // Canonical rows, top to bottom: the box's, then the tail's. Columns are
    // along the edge, x = 0 under the tip.
    const rows: Span[] = [];
    for (let r = 0; r < depth; r++) {
        const inset = Math.max(0, corner - Math.min(r, depth - 1 - r));
        rows.push({ left: offset + inset, right: offset + length - inset });
    }
    const tailRows: Span[] = [];
    for (let t = 0; t < tail; t++) {
        const width = Math.max(1, half - t);
        const centre = tail > 1 ? Math.round((lean * (tail - 1 - t)) / (tail - 1)) : 0;
        tailRows.push({ left: centre - width, right: centre + width });
    }
    // A leaning tail stays one shape: each row overlaps the next by two px,
    // so its walls stay joined.
    for (let t = tail - 2; t >= 0; t--) {
        const row = tailRows[t];
        const next = tailRows[t + 1];
        if (row.right < next.left + 2) row.right = next.left + 2;
        if (row.left > next.right - 2) row.left = next.right - 2;
    }
    rows.push(...tailRows);

    const minX = Math.min(...rows.map(row => row.left));
    const maxX = Math.max(...rows.map(row => row.right));
    const cols = maxX - minX;
    const height = rows.length;
    let region = new Uint8Array(cols * height);
    rows.forEach((row, y) => region.fill(1, y * cols + row.left - minX, y * cols + row.right - minX));

    const at = (grid: Uint8Array, x: number, y: number): boolean =>
        x >= 0 && x < cols && y >= 0 && y < height && grid[y * cols + x] === 1;
    const regions: Uint8Array[] = [region];
    for (let ring = 0; ring < rings; ring++) {
        const inner = new Uint8Array(cols * height);
        // The box's row that meets the tail, for this ring (see the header).
        const join = depth - 1 - ring;
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < cols; x++) {
                if (!at(region, x, y)) continue;
                let inside = at(region, x - 1, y) && at(region, x + 1, y) && at(region, x, y - 1) && at(region, x, y + 1);
                if (inside && y === join) inside = at(region, x - 1, y + 1) && at(region, x + 1, y + 1);
                if (inside) inner[y * cols + x] = 1;
            }
        }
        regions.push(inner);
        region = inner;
    }

    const top = -height;
    const turn = (rect: BubbleRect): BubbleRect => turnRect(rect, side);
    const runs = (grid: Uint8Array): BubbleRect[] => {
        const out: BubbleRect[] = [];
        for (let y = 0; y < height; y++) {
            let x = 0;
            while (x < cols) {
                if (grid[y * cols + x] !== 1) {
                    x++;
                    continue;
                }
                const start = x;
                while (x < cols && grid[y * cols + x] === 1) x++;
                out.push(turn({ x: start + minX, y: top + y, w: x - start, h: 1 }));
            }
        }
        return out;
    };
    return {
        regions: regions.map(runs),
        box: turn({ x: offset, y: top, w: length, h: depth }),
        bounds: turn({ x: minX, y: top, w: cols, h: height }),
    };
}

/** The canonical (tail at the bottom) rectangle, turned to `side`. */
function turnRect(rect: BubbleRect, side: BubbleTailSide): BubbleRect {
    switch (side) {
        case 'bottom':
            return rect;
        case 'top':
            return { x: rect.x, y: -(rect.y + rect.h), w: rect.w, h: rect.h };
        case 'right':
            return { x: rect.y, y: rect.x, w: rect.h, h: rect.w };
        case 'left':
            return { x: -(rect.y + rect.h), y: rect.x, w: rect.h, h: rect.w };
    }
}

/** What `paintBubbleOutline` needs of a Phaser `Graphics`. */
export interface BubblePainter {
    fillStyle(color: number, alpha?: number): unknown;
    fillRect(x: number, y: number, width: number, height: number): unknown;
}

/**
 * Paint `outline` onto a Phaser `Graphics`: `colors[i]` for region `i`
 * (the rings, then the fill), every rectangle on whole multiples of `unit`
 * world px from the tip at (`x`, `y`). Opaque, so the regions cover each
 * other exactly.
 */
export function paintBubbleOutline(
    graphics: BubblePainter,
    outline: BubbleOutline,
    colors: readonly number[],
    unit = 1,
    x = 0,
    y = 0,
): void {
    outline.regions.forEach((rects, i) => {
        graphics.fillStyle(colors[Math.min(i, colors.length - 1)], 1);
        for (const r of rects) graphics.fillRect(x + r.x * unit, y + r.y * unit, r.w * unit, r.h * unit);
    });
}

/** One region as an SVG path, in frame px (draw it in a frame-px `viewBox`). */
export function bubbleRegionPath(rects: readonly BubbleRect[]): string {
    return rects.map(r => `M${r.x} ${r.y}h${r.w}v${r.h}h${-r.w}z`).join('');
}

/** Next even integer at or above `value`: a centered box then starts on a whole frame px. */
export function evenCeil(value: number): number {
    const whole = Math.ceil(value);
    return whole % 2 === 0 ? whole : whole + 1;
}
