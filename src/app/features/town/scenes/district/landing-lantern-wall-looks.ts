import type { MapPoint } from '../../../../core/scenes/district-kit/district-map';
import type { LanternWallRow } from '../../../story/lib/lantern-wall';
import { LANTERN_PALETTE } from '../../../story/lib/lantern-flame';
import { LANTERN_WALL_POINT } from './landing-lantern-wall';

/**
 * The lantern wall's two looks, as data. `LanternWallScenery` draws and
 * lights either one.
 *
 * - **The crescent** (the owner, 2026-12-22: "something more like a ramadan
 *   moon, and lanterns hanging off its crescent"): a gilded crescent standing
 *   on a stone foot, opening up and to the right, with three paper lanterns
 *   on cords from its upper horn. Its numbers are its sheet's
 *   (`scripts/lantern-wall/build-crescent.cjs`).
 * - **The drawn wall**, while that sheet is not here (not uploaded yet, or a
 *   failed load): two posts, a beam and two strings with up to ten small
 *   lanterns, painted in code onto a sheet laid out the same way
 *   (`paintDrawnWall`).
 *
 * **No words on any lantern** (doc 92 §2.5): the panel reads them. The
 * player's own lantern is always the first and carries a tied ribbon, so it
 * is never marked by color alone (WCAG 1.4.1). A blank lantern is white
 * paper.
 *
 * Phaser-free: the reach spec reads it.
 */
export interface LanternWallLook {
    readonly texture: string;
    /** The frame, from the sheet's top left. Its last `shadow` rows are under the feet line. */
    readonly frame: { readonly w: number; readonly h: number; readonly shadow: number };
    /**
     * The ground it stands on, under everybody's feet: grass worn round the
     * foot and the shadow the foot throws. As wide as the frame, from row `y`
     * of the sheet, its first row `rise` rows over the feet line.
     */
    readonly ground: { readonly y: number; readonly h: number; readonly rise: number };
    /** The solid art's first and last columns on the frame, its outline in. */
    readonly solid: { readonly x0: number; readonly x1: number };
    /** Where the lanterns' light gathers on the frame. */
    readonly hollow: MapPoint;
    /** Its feet's first and last columns: inside `lanternWallFootprint`. */
    readonly feet: { readonly x0: number; readonly x1: number };
    /**
     * Where each lantern hangs: its column from the frame's center, the row
     * its cord starts at, and the cord's length in rows. The player's own is
     * the first.
     */
    readonly hooks: readonly LanternWallHook[];
    /** A lantern's cell on the sheet, right of the frame, one under another in `LANTERN_WALL_CELLS`' order. Its middle column is `mid`. */
    readonly cell: { readonly x: number; readonly w: number; readonly h: number; readonly step: number; readonly mid: number };
    /** The cord's column on the sheet, as long as the longest hook needs. */
    readonly cord: { readonly x: number; readonly h: number };
    /** The ribbon's cell is shorter, and it hangs over the lantern's base from this row of it. */
    readonly ribbon: { readonly h: number; readonly dy: number };
}

export interface LanternWallHook {
    readonly dx: number;
    readonly y: number;
    readonly cord: number;
}

export const LANTERN_WALL_CELLS = ['red', 'red-lit', 'blank', 'blank-lit', 'ribbon'] as const;
export type LanternWallCell = (typeof LANTERN_WALL_CELLS)[number];

/** The crescent's sheet on the CDN. */
export const CRESCENT_PATH = 'feature/lantern-wall/crescent.png';

export const CRESCENT_LOOK: LanternWallLook = {
    texture: 'lantern-wall:crescent',
    frame: { w: 48, h: 54, shadow: 2 },
    ground: { y: 66, h: 13, rise: 9 },
    solid: { x0: 3, x1: 45 },
    hollow: { x: 25, y: 23 },
    feet: { x0: 11, x1: 39 },
    // Yours hangs highest and nearest the thick of the moon.
    hooks: [
        { dx: -7, y: 7, cord: 3 },
        { dx: 1, y: 4, cord: 18 },
        { dx: 7, y: 3, cord: 7 },
    ],
    cell: { x: 50, w: 9, h: 12, step: 13, mid: 4 },
    cord: { x: 60, h: 24 },
    ribbon: { h: 6, dy: 10 },
};

/** The drawn wall's strings: this many lanterns each, on these rows of the frame. */
const DRAWN_STRINGS = { rows: [9, 21], each: 5, span: 28 } as const;
export const DRAWN_WALL_SLOTS = DRAWN_STRINGS.rows.length * DRAWN_STRINGS.each;

/** The drawn wall for `count` lanterns: each string's spread evenly across the frame, a lone one in the middle. */
export function drawnWallLook(count: number): LanternWallLook {
    const shown = Math.min(DRAWN_WALL_SLOTS, count);
    const { rows, each, span } = DRAWN_STRINGS;
    return {
        texture: 'lantern-wall:drawn',
        frame: { w: 44, h: 38, shadow: 2 },
        ground: { y: 40, h: 7, rise: 4 },
        solid: { x0: 0, x1: 43 },
        hollow: { x: 22, y: 18 },
        feet: { x0: 0, x1: 43 },
        hooks: Array.from({ length: shown }, (_, index) => {
            const string = Math.floor(index / each);
            const on = Math.min(each, shown - string * each);
            return { dx: on === 1 ? 0 : Math.round(-span / 2 + (span * (index % each)) / (on - 1)), y: rows[string], cord: 2 };
        }),
        cell: { x: 46, w: 7, h: 9, step: 13, mid: 3 },
        cord: { x: 54, h: 2 },
        ribbon: { h: 4, dy: 8 },
    };
}
/** The drawn wall's sheet, px. */
export const DRAWN_SHEET = { w: 55, h: 56 } as const;

/** What `paintDrawnWall` paints on: a canvas's 2D context. */
export type WallPainter = Pick<CanvasRenderingContext2D, 'fillStyle' | 'fillRect'>;

/** Paint the drawn wall's sheet, in the Landing's own colors: the pier's timber, and the olive its stones throw on the grass. */
export function paintDrawnWall(ctx: WallPainter): void {
    const look = drawnWallLook(DRAWN_WALL_SLOTS);
    const { cell, cord, frame, ground: worn, ribbon } = look;
    const hex = (colour: number) => `#${colour.toString(16).padStart(6, '0')}`;
    const box = (colour: string, x: number, y: number, w: number, h: number) => {
        ctx.fillStyle = colour;
        ctx.fillRect(x, y, w, h);
    };
    const { color, blank, ink } = LANTERN_PALETTE;
    const [line, timber, sun, shade] = ['#5a4229', '#b58c52', '#d6a55a', '#946339'];
    const ground = frame.h - frame.shadow;
    // Worn grass round each post, and its shadow a row deep.
    for (const x of [0, frame.w - 11]) {
        box('#a5b55a', x + 1, worn.y + 1, 9, worn.h - 2);
        box('#b5c663', x, worn.y + 3, 11, 2);
    }
    for (const x of [0, frame.w - 6]) box('#84944a', x, worn.y + worn.rise, 6, 1);
    // Two posts under a beam, lit from the top left like the town's timber.
    for (const x of [0, frame.w - 4]) {
        box(line, x, 2, 4, ground - 2);
        box(sun, x + 1, 2, 1, ground - 3);
        box(shade, x + 2, 2, 1, ground - 3);
    }
    box(line, 0, 0, frame.w, 5);
    box(timber, 1, 1, frame.w - 2, 3);
    box(sun, 1, 1, frame.w - 2, 1);
    // The strings, sagging a pixel at the middle.
    for (const y of DRAWN_STRINGS.rows) {
        box(line, 4, y, 9, 1);
        box(line, 13, y + 1, 18, 1);
        box(line, 31, y, 9, 1);
    }
    box(line, cord.x, 0, 1, cord.h);
    const paper = (index: number, edge: string, face: string, core: string, mark: string) => {
        const top = index * cell.step;
        box(line, cell.x + 1, top, cell.w - 2, cell.h);
        box(line, cell.x, top + 1, cell.w, cell.h - 2);
        box(edge, cell.x + 1, top + 1, cell.w - 2, cell.h - 2);
        box(face, cell.x + 2, top + 1, cell.w - 4, cell.h - 2);
        box(core, cell.x + 3, top + 2, 1, cell.h - 4);
        // A brush stroke, never a letter. None on a blank one.
        if (mark) box(mark, cell.x + 2, top + 3, 1, 3);
    };
    paper(0, '#d99a45', hex(color), '#ffd694', hex(ink));
    paper(1, '#ef9439', '#ffc65a', '#fff0b0', '#b5642a');
    paper(2, '#d8ccb0', hex(blank), '#ffffff', '');
    paper(3, '#efd69c', '#fff0c6', '#ffffff', '');
    // The ribbon tied under the player's own.
    const tie = LANTERN_WALL_CELLS.indexOf('ribbon') * cell.step;
    box('#d9415c', cell.x + 3, tie, 1, ribbon.h);
    box('#d9415c', cell.x + 2, tie + 1, 3, ribbon.h - 1);
    box('#d9415c', cell.x + 1, tie + 2, 5, 1);
    box('#8f2a40', cell.x + 3, tie + 1, 1, 1);
}

/** The rows of a cord that swing with its lantern: the lower half, so the cord bends rather than breaks. */
export function swingingRows(cord: number): number {
    return Math.floor(cord / 2);
}

/** The frame's top left on the map. */
export function lanternWallFrameAt({ frame }: LanternWallLook): MapPoint {
    return { x: LANTERN_WALL_POINT.x - frame.w / 2, y: LANTERN_WALL_POINT.y - frame.h + frame.shadow };
}

export interface HungLantern {
    readonly blank: boolean;
    readonly own: boolean;
}

const isBlank = (entry: LanternWallRow) => entry.text.kind === 'word' && entry.text.word === 'blank';

/**
 * The lanterns a wall with `hooks` hooks hangs, in the panel's order (yours
 * first). When the ones that fit are all written, the list's first blank one
 * takes the last hook: Jirachi's white lantern is always on the wall.
 */
export function hungLanterns(rows: readonly LanternWallRow[], hooks: number): HungLantern[] {
    const shown = rows.slice(0, hooks);
    const blank = shown.some(isBlank) ? undefined : rows.slice(hooks).find(isBlank);
    if (blank && shown.length > 1) shown[shown.length - 1] = blank;
    return shown.map(entry => ({ blank: isBlank(entry), own: entry.kind === 'own' }));
}

/**
 * Where a lantern's paper hangs at `timeMs`: a whole map px left of its hook
 * (-1), under it (0) or right of it (1). Whole pixels, because that is how
 * pixel art moves: a sprite this small turned by a few degrees tears.
 *
 * Two slow sines on beats that do not divide, each hook a little behind the
 * one on its left, so a light air passes along the moon.
 */
export function lanternSway(timeMs: number, dx: number, periodMs: number): -1 | 0 | 1 {
    const turn = (timeMs / periodMs) * Math.PI * 2;
    const behind = dx * 0.05;
    const lean = 0.75 * Math.sin(turn - behind) + 0.25 * Math.sin(turn * 0.37 - behind);
    if (lean > 0.45) return 1;
    return lean < -0.45 ? -1 : 0;
}
