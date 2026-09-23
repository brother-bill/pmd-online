import Phaser from 'phaser';
import { activeGamepad } from '../../../../shared/lib/input/gamepad-poll';
import type { KitchenGrid } from '../../../../shared/lib/kitchen/kitchen-grid';
import type { KitchenState } from '../../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenIntent } from '../../../../shared/lib/kitchen/kitchen-protocol';
import { KITCHEN_KEYS, readKitchenPad } from './kitchen-bindings';
import { KitchenInputMachine } from './kitchen-input';
import type { KitchenInputResult } from './kitchen-input';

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
 *
 * Move stays with the scene (`kitchen-move-input.ts`); this never sends `mv`.
 */
export class KitchenInputDriver {
    private readonly machine: KitchenInputMachine;
    private interactPresses = 0;
    private readonly workKey?: Phaser.Input.Keyboard.Key;
    private readonly onInteractKey = (event?: KeyboardEvent) => {
        if (event?.repeat) return;
        this.interactPresses += 1;
    };

    constructor(
        private readonly scene: Phaser.Scene,
        self: number,
        private readonly submit: (intent: KitchenIntent) => void,
        private readonly captured: () => boolean,
    ) {
        this.machine = new KitchenInputMachine(self);
        const keyboard = scene.input.keyboard;
        keyboard?.on(`keydown-${KITCHEN_KEYS.interact}`, this.onInteractKey);
        this.workKey = keyboard?.addKey(Phaser.Input.Keyboard.KeyCodes[KITCHEN_KEYS.work]);
    }

    /** Once a frame: read, decide, send. Returns what the view draws (outline, reach). */
    poll(state: KitchenState, grid: KitchenGrid): KitchenInputResult {
        const pad = readKitchenPad(activeGamepad());
        const result = this.machine.step(
            {
                interactKeyPresses: this.interactPresses,
                interactPad: pad.interact,
                workKey: this.workKey?.isDown ?? false,
                workPad: pad.work,
                captured: this.captured(),
            },
            state,
            grid,
        );
        this.interactPresses = 0;
        for (const intent of result.intents) this.submit(intent);
        return result;
    }

    destroy(): void {
        this.scene.input.keyboard?.off(`keydown-${KITCHEN_KEYS.interact}`, this.onInteractKey);
    }
}
