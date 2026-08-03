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
            <div
                class="wheel"
                role="dialog"
                aria-label="Quick move wheel"
                [style.transform]="'scale(' + fill() + ')'">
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
            /* Authored in DESIGN space (the 1920x1080 box the overlay wrapper
               scales by --ui-scale), never vmin/vw — those are viewport units
               and would fight the wrapper transform. Sizing the wheel as a
               fraction of 1080 makes it occupy the same share of the canvas
               on a phone as on a desktop, which is what makes it legible on
               a small screen. */
            .wheel {
                position: relative;
                width: 940px;
                height: 940px;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                image-rendering: pixelated;
                -webkit-font-smoothing: none;
                transition: opacity 120ms ease;
            }
            .spoke {
                position: absolute;
                /* A FIXED width, not min-width. min-width was the overlap bug:
                   a long move name ("Thunderbolt", or a wrapped "Hits allies")
                   grew the box with no ceiling until neighbouring spokes ran
                   into each other. Every spoke is now the same size and long
                   names wrap inside it. */
                width: 260px;
                box-sizing: border-box;
                padding: 14px 12px;
                background: var(--hud-panel-bg);
                border: 4px solid #80d8ff;
                border-radius: 12px;
                color: white;
                text-align: center;
                transform: translate(-50%, -50%);
                display: flex;
                flex-direction: column;
                gap: 4px;
            }
            .spoke.empty {
                border-color: rgba(255, 255, 255, 0.25);
                opacity: 0.6;
            }
            /* Radius 0.4 x 940 = 376px between opposite spokes' centres, so a
               260px-wide / ~210px-tall box clears its neighbours on both
               axes with room to spare. */
            .spoke.up {
                left: 50%;
                top: 10%;
            }
            .spoke.right {
                left: 90%;
                top: 50%;
            }
            .spoke.down {
                left: 50%;
                top: 90%;
            }
            .spoke.left {
                left: 10%;
                top: 50%;
            }
            .key {
                font-size: calc(18px * var(--ui-font-scale, 1));
                color: var(--pmd-gold-bright);
            }
            .move {
                font-size: calc(19px * var(--ui-font-scale, 1));
                line-height: 1.15;
                /* Long names wrap rather than widening the spoke. */
                overflow-wrap: anywhere;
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
                font-size: calc(14px * var(--ui-font-scale, 1));
                color: #ffcc80;
                line-height: 1.15;
            }
            .ally-warn.armed {
                color: #ff8a65;
                font-weight: bold;
            }
            .pp {
                font-size: calc(16px * var(--ui-font-scale, 1));
                opacity: 0.7;
            }
            .hint {
                position: absolute;
                left: 50%;
                top: 50%;
                transform: translate(-50%, -50%);
                font-size: calc(15px * var(--ui-font-scale, 1));
                color: rgba(255, 255, 255, 0.75);
                text-align: center;
                width: 300px;
                line-height: 1.2;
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

    /**
     * Extra magnification so the wheel fills the SCREEN rather than the HUD's
     * design box.
     *
     * The overlay is a 1920x1080 box scaled by --ui-scale to fit the canvas.
     * On a portrait phone that fit is width-limited, so the design box
     * letterboxes down to a short strip and anything authored inside it — the
     * wheel included — ends up around half the screen width and unreadable.
     * The wheel is a modal, full-attention UI, so it opts out: this factor
     * cancels the wrapper's own scale and re-targets the wheel at a share of
     * the smaller viewport dimension. Being a transform, it magnifies the
     * labels along with the layout, which is the half that actually fixes
     * legibility.
     */
    protected readonly fill = signal(1);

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

    /** Design-space edge of `.wheel`; the fill factor is measured against it. */
    private static readonly DESIGN_SIZE = 940;
    /** Share of the shorter viewport edge the open wheel should occupy. */
    private static readonly VIEWPORT_SHARE = 0.88;
    /** Ceiling so it doesn't become absurd on a large desktop monitor. */
    private static readonly MAX_RENDERED_PX = 760;

    private recomputeFill = (): void => {
        const view = this.document.defaultView;
        if (!view) return;
        const uiScale =
            parseFloat(
                getComputedStyle(this.document.documentElement).getPropertyValue('--ui-scale'),
            ) || 1;
        const shortEdge = Math.min(view.innerWidth, view.innerHeight);
        const target = Math.min(
            shortEdge * DungeonMoveWheelComponent.VIEWPORT_SHARE,
            DungeonMoveWheelComponent.MAX_RENDERED_PX,
        );
        // The wrapper already renders us at DESIGN_SIZE * uiScale, so this is
        // the residual factor needed to land on `target` on screen. Never
        // below 1 — shrinking the wheel is never the right answer.
        const rendered = DungeonMoveWheelComponent.DESIGN_SIZE * uiScale;
        this.fill.set(rendered > 0 ? Math.max(1, target / rendered) : 1);
    };

    constructor() {
        this.document.addEventListener('keydown', this.onKeyDown, true);
        this.document.addEventListener('keyup', this.onKeyUp, true);
        this.document.defaultView?.addEventListener('resize', this.recomputeFill);
        this.recomputeFill();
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
            this.document.defaultView?.removeEventListener('resize', this.recomputeFill);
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
        this.recomputeFill();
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
