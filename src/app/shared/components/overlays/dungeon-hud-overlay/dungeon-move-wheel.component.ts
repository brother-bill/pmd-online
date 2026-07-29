import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    computed,
    inject,
    signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DOCUMENT } from '@angular/common';
import { LibGamepadService, LibGamepadButton } from '@singularity/ngx-ui';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system';
import { DungeonActionService } from '../../../../core/services/dungeon-action/dungeon-action.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { UI_SFX_VOLUME } from '../../../config/ui-sfx.config';
import { confirmFriendlyFire } from './friendly-fire-confirm';

/** Screen positions for the four move slots (up / right / down / left). */
type WheelDir = 'up' | 'right' | 'down' | 'left';
const DIR_TO_SLOT: Record<WheelDir, number> = { up: 0, right: 1, down: 2, left: 3 };

/** Pad actions (namespaced — never collide with ground-menu / dialog pad). */
const PAD = {
    HOLD: 'moveWheelHold',
    UP: 'moveWheelUp',
    RIGHT: 'moveWheelRight',
    DOWN: 'moveWheelDown',
    LEFT: 'moveWheelLeft',
} as const;

/**
 * Quick-cast move wheel (2026-07-15): HOLD to fan out the leader's four
 * move slots at up/right/down/left, then pick a direction to fire that
 * move immediately in the current facing — no menu round-trip.
 *
 * Hold: Q, or either trigger (LT / RT).
 * Pick: arrows / WASD · d-pad · left stick · face buttons (Y=up, B=right,
 *       A=down, X=left — the on-pad diamond matches the on-screen one).
 *
 * Casting goes through the same DungeonActionService the ground menu uses,
 * so it respects PP, the turn gate, and MP round lockstep for free. While
 * the wheel is open it owns input (store.moveWheelOpen) — the ground menu
 * and Phaser gameplay both stand down, so the face buttons don't
 * double-fire as attack / menu-toggle.
 *
 * Casting HIDES the wheel immediately (2026-07-22): a fresh trigger press
 * reopens it for the next turn — the old stay-open-but-inert latch looked
 * broken. Input capture still holds until the trigger/Q physically
 * releases, so residual face-button presses can't leak into gameplay.
 */
@Component({
    selector: 'app-dungeon-move-wheel',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (open()) {
        <div class="wheel-backdrop">
            <div class="wheel" role="dialog" aria-label="Quick move wheel">
                @for (spoke of spokes(); track spoke.dir) {
                <div class="spoke {{ spoke.dir }}" [class.empty]="!spoke.slot">
                    <span class="key" aria-hidden="true">{{ spoke.glyph }}</span>
                    @if (spoke.slot; as slot) {
                    <span class="move" [class.no-pp]="slot.currentPp <= 0">{{ slot.name }}</span>
                    <span class="pp">{{ slot.currentPp }}/{{ slot.maxPp }}</span>
                    @if (slot.hitsAllies) {
                    <span class="ally-warn" [class.armed]="(slot.alliesInBlast ?? 0) > 0">
                        Hits allies
                    </span>
                    } } @else {
                    <span class="move none">—</span>
                    }
                </div>
                }
                <div class="hint">Q / LT · pick a move</div>
            </div>
        </div>
        }
    `,
    styles: [
        `
            :host {
                display: block;
                pointer-events: none;
            }
            .wheel-backdrop {
                position: absolute;
                inset: 0;
                display: grid;
                place-items: center;
                background: rgba(0, 0, 0, 0.35);
            }
            .wheel {
                position: relative;
                width: 260px;
                height: 260px;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                image-rendering: pixelated;
                -webkit-font-smoothing: none;
                transition: opacity 120ms ease;
            }
            .spoke {
                position: absolute;
                min-width: 96px;
                padding: 6px 8px;
                background: var(--hud-panel-bg);
                border: 2px solid #80d8ff;
                border-radius: 6px;
                color: white;
                text-align: center;
                transform: translate(-50%, -50%);
                display: flex;
                flex-direction: column;
                gap: 1px;
            }
            .spoke.empty {
                border-color: rgba(255, 255, 255, 0.25);
                opacity: 0.6;
            }
            .spoke.up {
                left: 50%;
                top: 14%;
            }
            .spoke.right {
                left: 86%;
                top: 50%;
            }
            .spoke.down {
                left: 50%;
                top: 86%;
            }
            .spoke.left {
                left: 14%;
                top: 50%;
            }
            .key {
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: var(--pmd-gold-bright);
            }
            .move {
                font-size: calc(12px * var(--ui-font-scale, 1));
            }
            .move.no-pp {
                color: #f44336;
            }
            .move.none {
                opacity: 0.5;
            }
            /* Room-wide moves hit teammates too (canon) — say so up front,
               and light it up when someone is actually in the blast. */
            .ally-warn {
                font-size: calc(9px * var(--ui-font-scale, 1));
                color: #ffcc80;
            }
            .ally-warn.armed {
                color: #ff8a65;
                font-weight: bold;
            }
            .pp {
                font-size: calc(10px * var(--ui-font-scale, 1));
                opacity: 0.7;
            }
            .hint {
                position: absolute;
                left: 50%;
                top: 50%;
                transform: translate(-50%, -50%);
                font-size: calc(10px * var(--ui-font-scale, 1));
                color: rgba(255, 255, 255, 0.7);
                text-align: center;
                width: 90px;
            }
        `,
    ],
})
export class DungeonMoveWheelComponent {
    private readonly store = inject(DungeonTurnStore);
    private readonly actionService = inject(DungeonActionService);
    private readonly dialogService = inject(DialogService);
    private readonly sceneService = inject(SceneService);
    private readonly gamepad = inject(LibGamepadService);
    private readonly document = inject(DOCUMENT);
    private readonly destroyRef = inject(DestroyRef);

    protected readonly open = signal(false);
    /** Blocks a re-cast until the hold is released (one move per hold). */
    protected readonly casted = signal(false);

    private readonly moveSlots = computed(() => this.store.playerEntity()?.moveSlots ?? []);

    protected readonly spokes = computed(() => {
        const slots = this.moveSlots();
        const glyph: Record<WheelDir, string> = { up: '↑', right: '→', down: '↓', left: '←' };
        return (['up', 'right', 'down', 'left'] as WheelDir[]).map(dir => ({
            dir,
            glyph: glyph[dir],
            slot: slots[DIR_TO_SLOT[dir]] ?? null,
        }));
    });

    constructor() {
        this.document.addEventListener('keydown', this.onKeyDown, true);
        this.document.addEventListener('keyup', this.onKeyUp, true);
        this.registerPad();
        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(e => {
                if (e.action === PAD.HOLD) {
                    if (e.type === 'down') this.tryOpen();
                    else this.close();
                    return;
                }
                if (e.type !== 'down' || !this.open()) return;
                if (e.action === PAD.UP) this.cast('up');
                else if (e.action === PAD.RIGHT) this.cast('right');
                else if (e.action === PAD.DOWN) this.cast('down');
                else if (e.action === PAD.LEFT) this.cast('left');
            });

        // Left stick also picks a spoke while the wheel is held — flick it
        // toward a move and release (the one-cast-per-hold guard means a
        // single decisive push fires, never a jittery double)
        this.gamepad
            .analog()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(a => {
                if (!this.open()) return;
                const { x, y } = a.leftStick;
                const STICK = 0.6;
                if (Math.abs(x) < STICK && Math.abs(y) < STICK) return;
                if (Math.abs(x) >= Math.abs(y)) this.cast(x > 0 ? 'right' : 'left');
                else this.cast(y > 0 ? 'down' : 'up');
            });

        this.destroyRef.onDestroy(() => {
            this.document.removeEventListener('keydown', this.onKeyDown, true);
            this.document.removeEventListener('keyup', this.onKeyUp, true);
            for (const action of Object.values(PAD)) this.gamepad.unregisterAction(action);
            this.close();
        });
    }

    private registerPad(): void {
        // Hold EITHER trigger (LT or RT) to fan the wheel out.
        this.gamepad.registerAction(PAD.HOLD, {
            gamepad: { buttons: [LibGamepadButton.LT, LibGamepadButton.RT] },
        });
        // Cast via the d-pad OR the face buttons — same diamond either way:
        //   up = d-pad up / Y      right = d-pad right / B
        //   down = d-pad down / A  left  = d-pad left  / X
        this.gamepad.registerAction(PAD.UP, {
            gamepad: { buttons: [LibGamepadButton.DPAD_UP, LibGamepadButton.Y] },
        });
        this.gamepad.registerAction(PAD.RIGHT, {
            gamepad: { buttons: [LibGamepadButton.DPAD_RIGHT, LibGamepadButton.B] },
        });
        this.gamepad.registerAction(PAD.DOWN, {
            gamepad: { buttons: [LibGamepadButton.DPAD_DOWN, LibGamepadButton.A] },
        });
        this.gamepad.registerAction(PAD.LEFT, {
            gamepad: { buttons: [LibGamepadButton.DPAD_LEFT, LibGamepadButton.X] },
        });
    }

    private readonly onKeyDown = (e: KeyboardEvent): void => {
        const key = e.key.toLowerCase();
        if (key === 'q') {
            if (!this.open() && !e.repeat) this.tryOpen();
            return;
        }
        if (!this.open()) return;
        const dir = KEY_TO_DIR[key];
        if (!dir) return;
        // While the wheel owns input, arrows/WASD pick a spoke, never move
        e.preventDefault();
        e.stopPropagation();
        this.cast(dir);
    };

    private readonly onKeyUp = (e: KeyboardEvent): void => {
        if (e.key.toLowerCase() === 'q') this.close();
    };

    /** Open only when the player can actually act. */
    private tryOpen(): void {
        if (this.open()) return;
        if (!this.store.dungeonActive() || !this.store.isPlayerTurn()) return;
        if (this.store.groundMenuOpen() || this.dialogService.hasOpenDialogs()) return;
        if (this.moveSlots().length === 0) return;
        this.casted.set(false);
        this.open.set(true);
        this.store.setMoveWheelOpen(true);
        this.playSound('menuSelect');
    }

    private close(): void {
        // No early-return on !open(): after a cast the wheel is hidden but
        // capture is still armed — the hold release must always clear it.
        this.open.set(false);
        this.store.setMoveWheelOpen(false);
    }

    private cast(dir: WheelDir): void {
        if (this.casted()) return;
        const slot = this.moveSlots()[DIR_TO_SLOT[dir]];
        if (!slot) return;
        if (slot.currentPp <= 0) {
            this.playSound('menuCancel');
            return;
        }
        this.casted.set(true);
        this.playSound('menuConfirm');
        // Room-wide moves hit teammates too (canon). Only ask when someone
        // is genuinely standing in the blast — a Surf with nobody nearby
        // fires without a prompt.
        if ((slot.alliesInBlast ?? 0) > 0) {
            this.open.set(false);
            void confirmFriendlyFire(this.dialogService, slot.name, slot.alliesInBlast ?? 0).then(go => {
                if (go) this.actionService.submitAction({ type: 'attack', moveName: slot.name });
            });
            return;
        }
        // Same entry the ground menu uses — fires in the current facing,
        // respects PP / turn gate / MP round lockstep
        this.actionService.submitAction({ type: 'attack', moveName: slot.name });
        // The cast ends this hold's business: hide the wheel NOW (a lit
        // wheel that ignores presses read as broken, 2026-07-22). Input
        // capture (store.moveWheelOpen) deliberately stays on until the
        // physical hold releases — a second face-button press while the
        // trigger's still down must not leak into the ground menu or fire
        // a gameplay attack. close() clears capture on Q-up / trigger-up.
        this.open.set(false);
    }

    private playSound(type: 'menuSelect' | 'menuConfirm' | 'menuCancel'): void {
        try {
            this.sceneService.getCurrentScene()?.sound?.play(type, { volume: UI_SFX_VOLUME.menuNav });
        } catch {
            /* sound not loaded */
        }
    }
}

const KEY_TO_DIR: Record<string, WheelDir | undefined> = {
    arrowup: 'up',
    w: 'up',
    arrowright: 'right',
    d: 'right',
    arrowdown: 'down',
    s: 'down',
    arrowleft: 'left',
    a: 'left',
};
