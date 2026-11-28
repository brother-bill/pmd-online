import { BALANCE } from '../../config/balance.config';

/**
 * Where a cast member waits out of sight before walking on, and where one
 * walks to when it walks off (owner report 2026-11-06: on the beach the
 * Partner stood in plain view, waiting to walk in).
 *
 * "Out of sight" is the nearer of two edges: the CAMERA's and the ART's.
 * The game is 1080 tall and as wide as the window allows
 * (`gameWidthForViewport`: 16:9 up to 22:9), so a stage painted for 16:9
 * shows black past both ends of its art on a wider screen. A spot just past
 * the camera's edge kept the actor out of sight while it waited, but it
 * then walked on across that whole black margin (owner, R1). So a mark
 * names a SIDE and a row, and is turned into a point at the moment it is
 * used: past the camera's `worldView` edge, or past the art's edge when the
 * art ends first (`OffViewSpans.art`), by the widest sprite's whole drawn
 * width (whatever its origin, so no part of it pokes in) plus a margin.
 * Past the art's edge an actor stands on bare background, which the stage
 * curtains (`stage-frame.ts`), so it walks on from behind the art's edge.
 */

/**
 * A world-px point: structurally `StagePoint`, spelled here so this file
 * imports nothing from the stage (which imports it).
 */
interface ViewPoint {
    x: number;
    y: number;
}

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

/** What else a mark reads (`offViewPoint`). */
export interface OffViewSpans {
    /**
     * The art's span, world px: when it ends inside the view, the mark is
     * past the ART's edge instead (`stage-frame.ts`). Absent: the view's.
     */
    art?: ViewSpan;
    tuning?: { spriteWidthFloorPx: number; marginPx: number };
}

/**
 * The point `mark` names on a camera showing `view`, for sprites this wide:
 * past the view's edge, or the art's when that comes first.
 */
export function offViewPoint(
    view: ViewSpan,
    mark: OffViewMark,
    spriteWidthsPx: readonly number[] = [],
    spans: OffViewSpans = {},
): ViewPoint {
    const clearance = offViewClearancePx(spriteWidthsPx, spans.tuning);
    const { art } = spans;
    if (mark.side === 'east') {
        const edge = view.x + view.width;
        return { x: (art ? Math.min(edge, art.x + art.width) : edge) + clearance, y: mark.y };
    }
    return { x: (art ? Math.max(view.x, art.x) : view.x) - clearance, y: mark.y };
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
    centre: ViewPoint,
): { x: number; y: number; width: number; height: number } {
    const width = gameWidth / zoom;
    const height = gameHeight / zoom;
    return { x: centre.x - width / 2, y: centre.y - height / 2, width, height };
}
