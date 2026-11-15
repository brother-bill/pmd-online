import Phaser from 'phaser';
import { BALANCE } from '../../../../shared/config/balance.config';
import { activeGamepad } from '../../../../shared/lib/input/gamepad-poll';
import type { KitchenGrid } from '../../../../shared/lib/kitchen/kitchen-grid';
import type { KitchenState } from '../../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenDir, KitchenIntent } from '../../../../shared/lib/kitchen/kitchen-protocol';
import { DIAGONAL_RELEASE_IDLE, releaseDiagonal } from '../kitchen-move-input';
import type { DiagonalRelease } from '../kitchen-move-input';
import { KITCHEN_KEYS, readKitchenPad } from './kitchen-bindings';
import { KitchenInputMachine } from './kitchen-input';
import type { KitchenInputResult } from './kitchen-input';
import { WorkInputReader, moveWhileGripping, readWorkMode } from './work';
import type { WorkMode } from './work';

/**
 * The `input/` half of R4 (doc 45 §6.1): the keyboard and the pad, read into
 * `KitchenInputMachine` once a frame, its intents sent through the layer's
 * `submit` — the same path `__pmdTestApi.restaurantIntent` takes.
 *
 * - **E** is an event, not a polled key: a `keydown-E` listener, so the key
 *   is not captured (Phaser `preventDefault`s every key it holds a `Key`
 *   for, process-wide) and an auto-repeat is visible as `event.repeat`,
 *   which `InteractEdge` drops. Presses are counted between frames, so a
 *   tap shorter than a frame still lands.
 * - **Space** is a held `Key`. The walker already holds that `Key` (Phaser
 *   keeps one per code), so this captures nothing new.
 * - **The pad and the touch deck** are one poll (`activeGamepad()`), their
 *   two rows told apart in `kitchen-bindings.ts`.
 * - **Work presses and chop strokes** (R13, §16.2) come from `work/`'s
 *   reader, in the player's Work assist (`readWorkMode()`, read once a
 *   service).
 *
 * Move stays with the scene (`kitchen-move-input.ts`); this never sends `mv`
 * — but the scene passes every frame's direction through `filterMove` first,
 * which does two things: a diagonal let go of one key (or stick axis) at a
 * time is held for `diagonalReleaseGraceMs`, so the chef keeps facing the
 * corner station it aimed at (`releaseDiagonal`, #4264 item 5); and while
 * the chef grips a knife, ↑↓ are strokes, so they come out.
 */
export class KitchenInputDriver {
    private readonly machine: KitchenInputMachine;
    private interactPresses = 0;
    private diagonal: DiagonalRelease = DIAGONAL_RELEASE_IDLE;
    private readonly workKey?: Phaser.Input.Keyboard.Key;
    private readonly work: WorkInputReader;
    private readonly onInteractKey = (event?: KeyboardEvent) => {
        if (event?.repeat) return;
        this.interactPresses += 1;
    };

    constructor(
        private readonly scene: Phaser.Scene,
        self: number,
        private readonly submit: (intent: KitchenIntent) => void,
        private readonly captured: () => boolean,
        gridW: number,
        mode: WorkMode = readWorkMode(),
    ) {
        this.machine = new KitchenInputMachine(self, mode);
        const keyboard = scene.input.keyboard;
        keyboard?.on(`keydown-${KITCHEN_KEYS.interact}`, this.onInteractKey);
        this.workKey = keyboard?.addKey(Phaser.Input.Keyboard.KeyCodes[KITCHEN_KEYS.work]);
        this.work = new WorkInputReader(scene, () => this.machine.gripCell(), gridW);
    }

    /** The Work assist this service plays (the prompts show its glyphs). */
    get mode(): WorkMode {
        return this.machine.mode;
    }

    /** Is the local chef gripping a knife (the prompts show ↑↓ as live)? */
    gripping(): boolean {
        return this.machine.gripping();
    }

    /**
     * The scene's move: a released diagonal held through its grace (#4264
     * item 5), then ↑↓ taken out while they are chop strokes (§16.2).
     */
    filterMove(dir: KitchenDir): KitchenDir {
        const held = releaseDiagonal(this.diagonal, dir, this.scene.time.now, BALANCE.restaurant.diagonalReleaseGraceMs);
        this.diagonal = held.state;
        return this.machine.gripping() ? moveWhileGripping(held.dir) : held.dir;
    }

    /** Once a frame: read, decide, send. Returns what the view draws (outline, reach). */
    poll(state: KitchenState, grid: KitchenGrid): KitchenInputResult {
        const gamepad = activeGamepad();
        const pad = readKitchenPad(gamepad);
        const work = this.work.read(gamepad);
        const result = this.machine.step(
            {
                interactKeyPresses: this.interactPresses,
                interactPad: pad.interact,
                workKey: this.workKey?.isDown ?? false,
                workPad: pad.work,
                captured: this.captured(),
                workPresses: work.workPresses,
                strokes: work.strokes,
                nowMs: work.nowMs,
            },
            state,
            grid,
        );
        this.interactPresses = 0;
        for (const intent of result.intents) this.submit(intent);
        return result;
    }

    destroy(): void {
        this.work.destroy();
        this.scene.input.keyboard?.off(`keydown-${KITCHEN_KEYS.interact}`, this.onInteractKey);
    }
}
