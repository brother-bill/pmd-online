import type { LanternWallRow } from '../../../story/lib/lantern-wall';
import { LANTERN_WALL_POINT } from './square-lantern-wall';

/**
 * The lantern wall's art (the owner's pick, 2026-12-22: "a moon ring is
 * nice"): a round timber ring with a wishing star on top, two paper lanterns
 * over three, as data. `LanternWallScenery` draws it. The numbers are the
 * sheet's (`docs/reference/lantern-wall/pipeline/build-sheet.cjs`).
 *
 * Phaser-free: the reach spec reads it.
 */
export const LANTERN_WALL_SHEET = {
    path: 'feature/lantern-wall/moon.png',
    texture: 'lantern-wall:moon',
    /** The frame, from the sheet's top left. Its last `shadow` rows are the shadow under the feet line. */
    frame: { w: 48, h: 58, shadow: 2 },
    /** The ring's first and last columns on the frame: off its middle, clear of the grass on its left. */
    ring: { x0: 3, x1: 46 },
    /** Its feet's first and last columns: inside `lanternWallFootprint`, so the ring takes no ground the first wall did not. */
    feet: { x0: 8, x1: 41 },
} as const;

/** Each lantern's middle column from the frame's center, and its hook's row from the frame's top. The player's own is the first. */
export const LANTERN_WALL_HOOKS = [
    { dx: -5, y: 11 },
    { dx: 7, y: 11 },
    { dx: -10, y: 25 },
    { dx: 1, y: 25 },
    { dx: 12, y: 25 },
] as const;

/** A lantern's cell on the sheet, right of the frame, one under another in `LANTERN_WALL_CELLS`' order. */
export const LANTERN_WALL_CELL = { x: 50, w: 10, h: 12, step: 13 } as const;
/** The rows of a lantern that stay on its hook while the rest sways: the cord and the top of its cap. */
export const LANTERN_WALL_CAP_ROWS = 2;
export const LANTERN_WALL_CELLS = ['red', 'red-lit', 'blank', 'blank-lit', 'ribbon'] as const;
export type LanternWallCell = (typeof LANTERN_WALL_CELLS)[number];
/** The ribbon's cell is shorter, and it hangs over the lantern's base from this row of it. */
export const LANTERN_WALL_RIBBON = { h: 6, dy: 10 } as const;

/** The frame's top left on the map. */
export function lanternWallFrameAt(): { x: number; y: number } {
    const { w, h, shadow } = LANTERN_WALL_SHEET.frame;
    return { x: LANTERN_WALL_POINT.x - w / 2, y: LANTERN_WALL_POINT.y - h + shadow };
}

export interface HungLantern {
    readonly blank: boolean;
    readonly own: boolean;
}

const isBlank = (entry: LanternWallRow) => entry.text.kind === 'word' && entry.text.word === 'blank';

/**
 * The lanterns the ring has hooks for, in the panel's order (yours first).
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
 * one on its left, so a light air passes along the ring.
 */
export function lanternSway(timeMs: number, dx: number, periodMs: number): -1 | 0 | 1 {
    const turn = (timeMs / periodMs) * Math.PI * 2;
    const behind = dx * 0.05;
    const lean = 0.75 * Math.sin(turn - behind) + 0.25 * Math.sin(turn * 0.37 - behind);
    if (lean > 0.45) return 1;
    return lean < -0.45 ? -1 : 0;
}
