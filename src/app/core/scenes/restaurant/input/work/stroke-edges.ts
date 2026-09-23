import type { StrokeDir } from '../../../../../shared/lib/kitchen/kitchen-work';

/**
 * Device readings → stroke EDGES (doc 45 §16.2), Phaser-free so
 * `work-input.spec.ts` can prove every binding produces the right strokes.
 *
 * A stroke is a press, never a hold: a key's keydown (auto-repeat dropped by
 * the driver), a d-pad button going down, the stick CROSSING half-tilt, a
 * swipe travelling `SWIPE_WORLD_PX`. Holding any of them still is one stroke.
 */

/** The stick counts as ↑ or ↓ past this tilt (§16.2 "stick past half-tilt"). */
export const STICK_STROKE_TILT = 0.5;

/** A swipe on the board strokes each time it travels this far vertically, world px (a third of a cell). */
export const SWIPE_WORLD_PX = 5;

/** A swipe must START this close to the board's centre, world px (a cell and a half). */
export const SWIPE_REACH_WORLD_PX = 24;

/** One pad poll's worth of what can stroke. */
export interface PadStrokeReading {
    work: boolean;
    dpadUp: boolean;
    dpadDown: boolean;
    /** Left stick Y, screen-down positive. */
    stickY: number;
}

/**
 * Edges on a pad (the touch deck is one too): Work presses and strokes.
 * Everything starts HELD, so a button still down from the lobby is not a
 * fresh press the first poll the kitchen reads it.
 */
export class PadStrokeEdges {
    private work = true;
    private up = true;
    private down = true;
    private zone: 0 | StrokeDir = 0;
    private primed = false;

    read(pad: PadStrokeReading | null): { workPresses: number; strokes: StrokeDir[] } {
        const now = pad ?? { work: false, dpadUp: false, dpadDown: false, stickY: 0 };
        const zone: 0 | StrokeDir =
            now.stickY <= -STICK_STROKE_TILT ? 1 : now.stickY >= STICK_STROKE_TILT ? 5 : 0;
        const out = { workPresses: 0, strokes: [] as StrokeDir[] };
        if (this.primed) {
            if (now.work && !this.work) out.workPresses += 1;
            if (now.dpadUp && !this.up) out.strokes.push(1);
            if (now.dpadDown && !this.down) out.strokes.push(5);
            if (zone !== 0 && zone !== this.zone) out.strokes.push(zone);
        }
        this.primed = true;
        this.work = now.work;
        this.up = now.dpadUp;
        this.down = now.dpadDown;
        this.zone = zone;
        return out;
    }
}

/**
 * A vertical swipe on the board (touch): every `SWIPE_WORLD_PX` of travel in
 * one direction is a stroke, and the origin moves with it — so scrubbing up
 * and down without lifting the finger chops, and a long drag one way is one
 * stroke (the knife has to come back). A tap alternative always exists: the
 * Work button (§16.2, WCAG 2.5.1).
 */
export class SwipeStrokes {
    private origin: { x: number; y: number } | null = null;
    private last: 0 | StrokeDir = 0;

    /** Pointer down at world (x, y); `board` is the gripped board's centre, or null when not gripping. */
    down(x: number, y: number, board: { x: number; y: number } | null): void {
        const near = board && Math.hypot(x - board.x, y - board.y) <= SWIPE_REACH_WORLD_PX;
        this.origin = near ? { x, y } : null;
        this.last = 0;
    }

    /** Pointer moved: a stroke when it has travelled far enough, vertically, in a new direction. */
    move(x: number, y: number): StrokeDir | null {
        const origin = this.origin;
        if (!origin) return null;
        const dy = y - origin.y;
        if (Math.abs(dy) < SWIPE_WORLD_PX || Math.abs(dy) < Math.abs(x - origin.x)) return null;
        const d: StrokeDir = dy < 0 ? 1 : 5;
        this.origin = { x, y };
        if (d === this.last) return null;
        this.last = d;
        return d;
    }

    up(): void {
        this.origin = null;
        this.last = 0;
    }
}
