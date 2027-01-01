import { CAMP_3D } from '../../config/camp-3d.config';

/**
 * The pointing hand over the camp's 3D canvas while it is walked (owner
 * report 2026-12-06: the West Road's way to Pokémon Square showed no hand,
 * where the square's own entrances on the 2D map do). The 3D view hides
 * Phaser's canvas, so the 2D map's `DistrictScene.updateClickCursor` never
 * hears the mouse; this asks the same question through the 3D scene instead:
 * `ask` picks what a click there would land on and asks the plot whether a
 * tap there walks up to something (`Camp3dWalkService.pointsAt`).
 *
 * The answer is worked out on the scene's frame, not on every pointermove:
 * once after the mouse moved, and again every `CAMP_3D.input.hoverRecheckMs`
 * while it rests, since the camera follows the walker and moves the camp
 * under a still pointer (and a prompt or a pane raised over the view, which
 * `ask` answers false for, drops it within that). A touch has no hover, and
 * a held button (a camera drag, the right button's facing) keeps the hand as
 * it was until the mouse moves free again. It rides the walk's chunk
 * (`camp-3d-walk-chunk.ts`), which the camp asks for on its first drawn frame,
 * well before its curtain lifts (`camp-3d-chunk.spec.ts`).
 */
export class Camp3dWalkHover {
    /** Where the mouse rests, client px; null off the canvas. */
    private at: { x: number; y: number } | null = null;
    private moved = false;
    private checkedMs = -Infinity;
    private readonly move = (event: PointerEvent): void => {
        if (event.pointerType === 'touch') this.leave();
        else if (!event.buttons) {
            this.at = { x: event.clientX, y: event.clientY };
            this.moved = true;
        }
    };
    private readonly leave = (): void => {
        this.at = null;
        this.point(false);
    };

    constructor(
        private readonly canvas: HTMLElement,
        private readonly ask: (clientX: number, clientY: number) => boolean,
        private readonly recheckMs: number = CAMP_3D.input.hoverRecheckMs,
    ) {
        canvas.addEventListener('pointermove', this.move);
        canvas.addEventListener('pointerleave', this.leave);
    }

    /** Once a drawn frame: ask again if the mouse moved, or it has rested `recheckMs`. */
    frame(nowMs: number): void {
        const at = this.at;
        if (!at || (!this.moved && nowMs - this.checkedMs < this.recheckMs)) return;
        this.moved = false;
        this.checkedMs = nowMs;
        this.point(this.ask(at.x, at.y));
    }

    dispose(): void {
        this.canvas.removeEventListener('pointermove', this.move);
        this.canvas.removeEventListener('pointerleave', this.leave);
        this.leave();
    }

    /** The hand is the canvas's own cursor, up or down. */
    private point(on: boolean): void {
        this.canvas.style.cursor = on ? 'pointer' : '';
    }
}
