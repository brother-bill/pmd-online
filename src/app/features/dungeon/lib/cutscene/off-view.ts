import { BALANCE } from '../../../../shared/config/balance.config';
import type { StagePoint } from './cutscene-stage';

/**
 * Where a cast member waits out of sight before walking on, and where one
 * walks to when it walks off (owner report 2026-11-06: on the beach the
 * Partner stood in plain view, waiting to walk in).
 *
 * "Out of sight" is the CAMERA's, never the art's. The game is 1080 tall
 * and as wide as the window allows (`gameWidthForViewport`: 16:9 up to
 * 22:9), so a stage painted for 16:9 is letterboxed in black on a wider
 * screen, and a spot just past the painting's edge is inside that black
 * margin, where the player can see it. A mark therefore names a SIDE of the
 * view and a row, and is turned into a point from the camera's `worldView`
 * at the moment it is used, past that edge by the widest sprite's whole
 * drawn width (whatever its origin, so no part of it pokes in) plus a margin.
 */

/** Which edge of the camera's view a mark is off. */
export type OffViewSide = 'east' | 'west';

/** A spot just out of the camera's sight, on one side, at one row. */
export interface OffViewMark {
    side: OffViewSide;
    /** The row, world px: walking on or off keeps to it. */
    y: number;
}

/** The part of a camera's `worldView` a mark reads, world px. */
export interface ViewSpan {
    x: number;
    width: number;
}

/**
 * How far past the view's edge a body stands, world px: the widest of
 * `spriteWidthsPx` (never under `BALANCE.cutsceneOffView.spriteWidthFloorPx`,
 * which covers a sprite not drawn yet and a walk frame wider than the idle
 * one it was measured on) plus the margin. A width that is not a number
 * counts as nothing.
 */
export function offViewClearancePx(
    spriteWidthsPx: readonly number[] = [],
    tuning: { spriteWidthFloorPx: number; marginPx: number } = BALANCE.cutsceneOffView,
): number {
    const widest = spriteWidthsPx.reduce(
        (most, width) => (Number.isFinite(width) ? Math.max(most, Math.abs(width)) : most),
        tuning.spriteWidthFloorPx,
    );
    return widest + tuning.marginPx;
}

/** The point `mark` names on a camera showing `view`, for sprites this wide. */
export function offViewPoint(
    view: ViewSpan,
    mark: OffViewMark,
    spriteWidthsPx: readonly number[] = [],
    tuning?: { spriteWidthFloorPx: number; marginPx: number },
): StagePoint {
    const clearance = offViewClearancePx(spriteWidthsPx, tuning);
    const x = mark.side === 'east' ? view.x + view.width + clearance : view.x - clearance;
    return { x, y: mark.y };
}

/**
 * The world view a camera of `gameWidth`×`gameHeight` view px shows at
 * `zoom`, centred on `centre` — what Phaser's `camera.worldView` reads
 * after `setZoom(zoom)` and `centerOn(centre.x, centre.y)`. For specs and
 * audits that ask what a screen shape would see.
 */
export function centredWorldView(
    gameWidth: number,
    gameHeight: number,
    zoom: number,
    centre: StagePoint,
): { x: number; y: number; width: number; height: number } {
    const width = gameWidth / zoom;
    const height = gameHeight / zoom;
    return { x: centre.x - width / 2, y: centre.y - height / 2, width, height };
}
