import type { MapPoint } from '../../../../core/scenes/district-kit/district-map';
import type { LanternWallRow } from '../../../story/lib/lantern-wall';
import { LANTERN_WALL_POINT } from './square-lantern-wall';

/**
 * The lantern wall's art (the owner, 2026-12-22: "something more like a
 * ramadan moon, and lanterns hanging off its crescent"): a gilded crescent
 * standing on a stone foot, opening up and to the right, with three paper
 * lanterns on cords from its upper horn, as data. `LanternWallScenery` draws
 * it. The numbers are the sheet's (`scripts/lantern-wall/build-crescent.cjs`).
 *
 * Phaser-free: the reach spec reads it.
 */
export const LANTERN_WALL_SHEET = {
    path: 'feature/lantern-wall/crescent.png',
    texture: 'lantern-wall:crescent',
    /** The frame, from the sheet's top left. Its last `shadow` rows are the shadow under the feet line. */
    frame: { w: 48, h: 54, shadow: 2 },
    /** The moon's first and last columns on the frame, its outline in: clear of the grass on its left in the plaza. */
    moon: { x0: 3, x1: 45 },
    /** The middle of its hollow, where the lanterns' light gathers on it. */
    hollow: { x: 25, y: 23 },
    /** The stone foot's first and last columns: inside `lanternWallFootprint`. */
    feet: { x0: 11, x1: 39 },
} as const;

/**
 * Where each lantern hangs: its column from the frame's center, the row its
 * cord leaves the moon at, and the cord's length in rows. The player's own
 * is the first, highest and nearest the thick of the moon.
 */
export const LANTERN_WALL_HOOKS = [
    { dx: -7, y: 7, cord: 3 },
    { dx: 1, y: 4, cord: 18 },
    { dx: 7, y: 3, cord: 7 },
] as const;

/** A lantern's cell on the sheet, right of the frame, one under another in `LANTERN_WALL_CELLS`' order. Its middle column is `mid`. */
export const LANTERN_WALL_CELL = { x: 50, w: 9, h: 12, step: 13, mid: 4 } as const;
/** The cord's column on the sheet, as long as the longest hook needs. */
export const LANTERN_WALL_CORD = { x: 60, h: 24 } as const;
export const LANTERN_WALL_CELLS = ['red', 'red-lit', 'blank', 'blank-lit', 'ribbon'] as const;
export type LanternWallCell = (typeof LANTERN_WALL_CELLS)[number];
/** The ribbon's cell is shorter, and it hangs over the lantern's base from this row of it. */
export const LANTERN_WALL_RIBBON = { h: 6, dy: 10 } as const;

/** The rows of a cord that swing with its lantern: the lower half, so the cord bends rather than breaks. */
export function swingingRows(cord: number): number {
    return Math.floor(cord / 2);
}

/** The frame's top left on the map, standing at `at`. */
export function lanternWallFrameAt(at: MapPoint = LANTERN_WALL_POINT): MapPoint {
    const { w, h, shadow } = LANTERN_WALL_SHEET.frame;
    return { x: at.x - w / 2, y: at.y - h + shadow };
}

export interface HungLantern {
    readonly blank: boolean;
    readonly own: boolean;
}

const isBlank = (entry: LanternWallRow) => entry.text.kind === 'word' && entry.text.word === 'blank';

/**
 * The lanterns the moon has hooks for, in the panel's order (yours first).
 * When the ones that fit are all written, the list's first blank one takes
 * the last hook: Jirachi's white lantern is always on the wall.
 */
export function hungLanterns(rows: readonly LanternWallRow[], hooks: number = LANTERN_WALL_HOOKS.length): HungLantern[] {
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
