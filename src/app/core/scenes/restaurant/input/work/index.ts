import { LibGamepadButton } from '@singularity/ngx-ui';
import type Phaser from 'phaser';
import type { StrokeDir } from '../../../../../shared/lib/kitchen/kitchen-work';
import { ROOM_CELL_PX } from '../../restaurant-map';
import { KITCHEN_KEYS, kitchenPadButtons } from '../kitchen-bindings';
import { PadStrokeEdges, SwipeStrokes } from './stroke-edges';
import { claimCanvasTouches } from '../../../../../shared/lib/input/virtual-pad';

export { moveWhileGripping } from './work-input';
export type { WorkMode } from './work-mode';
export { WORK_MODES, readWorkMode, writeWorkMode } from './work-mode';

/**
 * `input/work/` (doc 45 §16.2, R13): the three input worlds read into Work
 * presses and chop strokes once a frame, for `KitchenInputMachine`.
 *
 * - **Keyboard**: Space's keydown is a Work press; ↑ / W and ↓ / S keydowns
 *   are strokes. Events, not polled keys, so a tap shorter than a frame
 *   lands and an OS auto-repeat (`event.repeat`) is dropped. Listening
 *   captures nothing: the walker already holds these `Key`s.
 * - **Pad** (and the touch deck, which `activeGamepad()` hands back as one):
 *   the Work button's edge, the d-pad's ↑ / ↓ edges and the stick crossing
 *   half-tilt (`PadStrokeEdges`).
 * - **Touch**: a vertical swipe that starts on the gripped board
 *   (`SwipeStrokes`) — and each tap of the deck's Work button, above.
 *
 * Strokes read while NOT gripping are dropped by the work machine, so ↑ on
 * the way to the board is only a step.
 */
export class WorkInputReader {
    private presses = 0;
    private strokes: StrokeDir[] = [];
    private readonly pad = new PadStrokeEdges();
    private readonly swipe = new SwipeStrokes();
    /** A chop swipe starts on the gripped board: the touch stick leaves the canvas alone while gripping. */
    private readonly releaseCanvas = claimCanvasTouches(() => this.gripCell() >= 0);

    private readonly onWork = (event?: KeyboardEvent) => {
        if (!event?.repeat) this.presses += 1;
    };
    private readonly onUp = (event?: KeyboardEvent) => {
        if (!event?.repeat) this.strokes.push(1);
    };
    private readonly onDown = (event?: KeyboardEvent) => {
        if (!event?.repeat) this.strokes.push(5);
    };
    private readonly onPointerDown = (pointer: Phaser.Input.Pointer) => {
        this.swipe.down(pointer.worldX, pointer.worldY, this.gripBoard());
    };
    private readonly onPointerMove = (pointer: Phaser.Input.Pointer) => {
        if (!pointer.isDown) return;
        const d = this.swipe.move(pointer.worldX, pointer.worldY);
        if (d) this.strokes.push(d);
    };
    private readonly onPointerUp = () => this.swipe.up();

    private static readonly UP_KEYS = ['UP', 'W'];
    private static readonly DOWN_KEYS = ['DOWN', 'S'];

    /**
     * @param gripCell the board the local chef grips, or -1 — where a swipe
     *   has to start.
     * @param gridW the room's width in cells.
     */
    constructor(
        private readonly scene: Phaser.Scene,
        private readonly gripCell: () => number,
        private readonly gridW: number,
    ) {
        const keyboard = scene.input.keyboard;
        keyboard?.on(`keydown-${KITCHEN_KEYS.work}`, this.onWork);
        for (const key of WorkInputReader.UP_KEYS) keyboard?.on(`keydown-${key}`, this.onUp);
        for (const key of WorkInputReader.DOWN_KEYS) keyboard?.on(`keydown-${key}`, this.onDown);
        scene.input.on('pointerdown', this.onPointerDown);
        scene.input.on('pointermove', this.onPointerMove);
        scene.input.on('pointerup', this.onPointerUp);
    }

    /** Everything since the last read, pad edges included; clears the buffers. */
    read(pad: Gamepad | null): { workPresses: number; strokes: StrokeDir[]; nowMs: number } {
        const buttons = kitchenPadButtons(pad);
        const edges = this.pad.read(
            pad
                ? {
                      work: pad.buttons[buttons.work]?.pressed ?? false,
                      dpadUp: pad.buttons[LibGamepadButton.DPAD_UP]?.pressed ?? false,
                      dpadDown: pad.buttons[LibGamepadButton.DPAD_DOWN]?.pressed ?? false,
                      stickY: pad.axes[1] ?? 0,
                  }
                : null,
        );
        const out = {
            workPresses: this.presses + edges.workPresses,
            strokes: [...this.strokes, ...edges.strokes],
            nowMs: this.scene.time.now,
        };
        this.presses = 0;
        this.strokes = [];
        return out;
    }

    private gripBoard(): { x: number; y: number } | null {
        const cell = this.gripCell();
        if (cell < 0) return null;
        return {
            x: (cell % this.gridW) * ROOM_CELL_PX + ROOM_CELL_PX / 2,
            y: Math.floor(cell / this.gridW) * ROOM_CELL_PX + ROOM_CELL_PX / 2,
        };
    }

    destroy(): void {
        const keyboard = this.scene.input.keyboard;
        keyboard?.off(`keydown-${KITCHEN_KEYS.work}`, this.onWork);
        for (const key of WorkInputReader.UP_KEYS) keyboard?.off(`keydown-${key}`, this.onUp);
        for (const key of WorkInputReader.DOWN_KEYS) keyboard?.off(`keydown-${key}`, this.onDown);
        this.scene.input.off('pointerdown', this.onPointerDown);
        this.scene.input.off('pointermove', this.onPointerMove);
        this.scene.input.off('pointerup', this.onPointerUp);
        this.releaseCanvas();
    }
}
