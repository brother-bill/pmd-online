import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    computed,
    effect,
    inject,
    signal,
    untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DOCUMENT } from '@angular/common';
import { LibGamepadService, LibGamepadButton } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonTurnStore } from '../../lib/turn-system';
import type { MoveSlotSnapshot } from '../../lib/turn-system';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { FriendlyFireGuardService } from '../../services/friendly-fire-guard.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { UiSfxService } from '../../../../core/services/ui-sfx/ui-sfx.service';
import { UI_SFX_VOLUME } from '../../../../shared/config/ui-sfx.config';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { castMoveSlot, MOVE_LOCK_REASON_KEYS, MOVE_LOCK_WORD_KEYS, moveCastRefusal } from './move-cast';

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
 *
 * It fills the whole game screen and magnifies its text from
 * `--ui-magnification` (2026-09-21) — see the note on `.wheel` below and
 * `shared/config/ui-scale.config.ts` before changing any length here. A
 * chooser held open under time pressure is only as good as the speed it can
 * be read at, so its size is a feature, not a finish.
 */
@Component({
    selector: 'app-dungeon-move-wheel',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (open()) {
        <!-- touchstart preventDefault, as on the touch deck: the wheel closes
             on a spoke's pointerdown, so the spoke leaves the page with the
             finger still on it, and its touchend never reaches window. A
             touch Phaser was allowed to start here was held down for good and
             read as a pinch (the zoom refusal, Discord 2026-12-04). It also
             stops the tap's late compatibility click landing on whatever the
             closed wheel uncovers. -->
        <div
            class="wheel-backdrop"
            [class.tappable]="tapMode()"
            (pointerdown)="onBackdrop($event)"
            (touchstart)="$event.preventDefault()">
            <div
                class="wheel"
                data-hud-obstacle
                role="dialog"
                [attr.aria-label]="t('dungeon.hud.wheel.aria')">
                @for (spoke of spokes(); track spoke.dir) {
                <button
                    type="button"
                    class="spoke {{ spoke.dir }}"
                    [class.empty]="!spoke.slot"
                    [attr.aria-label]="spoke.slot ? spokeAriaLabel(spoke.slot) : t('dungeon.hud.wheel.empty')"
                    [disabled]="!spoke.slot"
                    (pointerdown)="onSpoke($event, spoke.dir)">
                    <span class="key" aria-hidden="true">{{ spoke.glyph }}</span>
                    @if (spoke.slot; as slot) {
                    <span class="move" [class.no-pp]="slot.currentPp <= 0 || slot.sealed || !!slot.lockedBy">
                        {{ slot.name }}{{ slotMark(slot) }}
                    </span>
                    <span class="pp">{{ slot.currentPp }}/{{ slot.maxPp }}</span>
                    @if (slot.hitsAllies) {
                    <span class="ally-warn" [class.armed]="(slot.alliesInBlast ?? 0) > 0">
                        {{ t('dungeon.hud.move.hits_allies') }}
                    </span>
                    } } @else {
                    <span class="move none">—</span>
                    }
                </button>
                }
                <div class="hint">{{ hint() }}</div>
            </div>
        </div>
        }
    `,
    styles: [
        `
            @use 'sass:math';
            @use './dungeon-hud-chrome' as chrome;

            :host {
                display: block;
                pointer-events: none;
            }
            .wheel-backdrop {
                /* Fixed to the VIEWPORT: this component now lives outside the
                   HUD's scaled design box, so it is free of the canvas strip
                   that used to clip it on a portrait phone. */
                position: fixed;
                inset: 0;
                /* Above the virtual gamepad (--pmd-z-touch-deck) so spokes are
                   tappable while the deck is on screen. */
                z-index: var(--pmd-z-wheel);
                display: grid;
                place-items: center;
                background: rgba(0, 0, 0, 0.35);
                box-sizing: border-box;
                /* The gutter the wheel stops short of, and the ONLY length in
                   this file that is neither magnified nor a share of the box:
                   a safe-area inset is a physical property of the device
                   (notch, home bar) and must never be multiplied by anything
                   — the same rule app-chat-widget states next to its own
                   env() docking. */
                padding: calc(10px + env(safe-area-inset-top))
                    calc(10px + env(safe-area-inset-right))
                    calc(10px + env(safe-area-inset-bottom))
                    calc(10px + env(safe-area-inset-left));
            }
            /* Only on touch does the backdrop take input — it is the
               tap-outside-to-dismiss target there. On desktop the wheel is a
               hold, so swallowing clicks would just eat gameplay input. */
            .wheel-backdrop.tappable {
                pointer-events: auto;
                touch-action: none;
            }
            .wheel {
                position: relative;
                /*
                 * The wheel takes the WHOLE game screen, and its text comes
                 * from the one magnification model — read
                 * shared/config/ui-scale.config.ts before touching either.
                 *
                 * What it used to be: a 'min(86vmin, 620px)' square holding
                 * 'clamp(12px, 2.2vmin, 19px)' labels. Both halves of that
                 * were wrong on a desktop monitor. The square stopped growing
                 * at 620px, so on a 2560x1440 screen the compass occupied a
                 * quarter of it; and the labels stopped at 19px in a game
                 * whose every other surface renders text at ~36-52px there
                 * (playtest 2026-09-21: "very tiny on my screen"). On a
                 * hold-to-open chooser that is read under time pressure, that
                 * is the feature not working.
                 *
                 * Geometry: 100% of the backdrop, which is the viewport minus
                 * the gutter above. This component is one of the overlay's
                 * screen-space SIBLINGS, so the box is real px and vh/vw here
                 * are real too (no pane 'zoom', so no --ui-dialog-zoom-inv).
                 * The viewport is used rather than the canvas box on purpose:
                 * it is a superset of it on every layout — so filling it
                 * fills the game area by construction — and on a portrait
                 * phone the canvas is a 390x180 strip, which is the clipping
                 * that moved this component out here in the first place.
                 *
                 * Text: ONE magnified length, every other size in 'em' off
                 * it, the way app-chat-widget does it — out here
                 * '--ui-font-scale' resolves to the ':root' 1, so the usual
                 * 'calc(14px * var(--ui-font-scale, 1))' idiom would draw an
                 * inert 14px. 14px is the ground menu's move row
                 * (pmd-menu-panel.scss), which lists these same move names:
                 * the wheel is the fast path to that menu, so it must not
                 * read smaller than it. There is no 'max()' floor under this
                 * and there must not be one — MIN_UI_MAGNIFICATION (1.3) is
                 * the single legibility floor and it already puts the worst
                 * case at 18.2px.
                 */
                width: 100%;
                height: 100%;
                font-size: calc(14px * var(--ui-magnification, 3));
                /* Explicit and unitless, never 'normal': the used font size
                   now varies with the viewport and the player's setting, and
                   'normal' is re-rounded to whole device pixels at every one
                   of them. Not UI_FONT_LINE_HEIGHT (0.625) — the spokes carry
                   arrows and circled pad letters the game font has no
                   coverage for, so they are sized by the taller fallback face
                   and need a box that fits it. */
                line-height: 1.2;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                image-rendering: pixelated;
                -webkit-font-smoothing: none;
                transition: opacity 120ms ease;
            }
            .spoke {
                position: absolute;
                /* Tappable on every device: the host is pointer-events:none,
                   so this is what lets a finger cast without needing a second
                   one held on the L/R pill. */
                pointer-events: auto;
                touch-action: manipulation;
                cursor: pointer;
                font: inherit;
                appearance: none;
                /* A FIXED width, not min-width. min-width was the overlap bug:
                   a long move name ("Thunderbolt", or a wrapped "Hits allies")
                   grew the box with no ceiling until neighbouring spokes ran
                   into each other. Every spoke is now the same size and long
                   names wrap inside it.

                   'em' first, so the card is sized by the text it holds and
                   grows with the magnification rather than with the monitor;
                   the 32% ceiling is what keeps four of them clear of each
                   other on a narrow screen (up/down span 34-66%, left and
                   right 0-32% and 68-100%). */
                width: min(11em, 32%);
                /* The dungeon HUD's panel (owner 2026-11-23: the menus did
                   not match the HUD's dark navy): the same mixin as the
                   status panel and the Action menu, so the fill, the soft
                   blue frame, the drop and the text colour are the family's.
                   This is screen space, so the frame, the corner and the
                   drop are then restated in em of the row's 14 design px:
                   1em / 14 is one design px of the HUD's frame here. */
                @include chrome.panel-frame;
                border-width: max(1px, calc(1em / 14));
                border-radius: math.div(chrome.$radius, 14px) * 1em;
                box-shadow: 0 math.div(chrome.$drop-y, 14px) * 1em 1em chrome.$drop-colour;
                padding: 0.45em 0.5em;
                text-align: center;
                display: flex;
                flex-direction: column;
                gap: 0.15em;
            }
            .spoke.empty {
                border-color: rgba(255, 255, 255, 0.25);
                opacity: 0.6;
            }
            /* Each spoke is anchored to an EDGE of the box rather than to a
               percentage inside it (it used to be 10%/90% with a
               translate(-50%, -50%), which pushed a 30%-wide box 5% past the
               edge — harmless inside a 620px square floating in the middle of
               the screen, off the screen once the box IS the screen). The
               compass now spans the whole game area, and no spoke can be
               clipped by its own width or by its own wrapped text. */
            .spoke.up {
                left: 50%;
                top: 0;
                transform: translateX(-50%);
            }
            .spoke.right {
                right: 0;
                top: 50%;
                transform: translateY(-50%);
            }
            .spoke.down {
                left: 50%;
                bottom: 0;
                transform: translateX(-50%);
            }
            .spoke.left {
                left: 0;
                top: 50%;
                transform: translateY(-50%);
            }
            .key {
                /* Arrows and the circled pad letters (ⒶⒷⓍⓎ) are not in
                   Pokemon-MD, so this line is drawn by the fallback face and
                   states its own box. */
                font-size: 0.8em;
                line-height: 1.25;
                color: var(--pmd-gold-bright);
            }
            .move {
                font-size: 1em;
                line-height: 1.15;
                /* Long names wrap rather than widening the spoke. */
                overflow-wrap: anywhere;
            }
            /* Material's #f44336 was 3.4:1 on the panel; the family's
               spent-move colour holds 4.5:1 (ui-colours.config.spec). */
            .move.no-pp {
                color: var(--dhud-pp-out);
            }
            .move.none {
                opacity: 0.5;
            }
            /* Room-wide moves hit teammates too (canon) — say so up front,
               and light it up when someone is actually in the blast. */
            .ally-warn {
                font-size: 0.7em;
                color: var(--pmd-warn);
                line-height: 1.15;
            }
            .ally-warn.armed {
                color: var(--dhud-ally-armed);
                font-weight: bold;
            }
            .pp {
                /* "12/20" is game-font text, but the slash sits next to the
                   fallback-drawn key line above, so it states a box too. */
                font-size: 0.75em;
                line-height: 1.2;
                opacity: 0.7;
            }
            .hint {
                position: absolute;
                left: 50%;
                top: 50%;
                transform: translate(-50%, -50%);
                /* The middle of the compass is the one place a spoke never
                   reaches; 30% keeps it clear of the left/right cards on the
                   narrowest screen the app supports (320px). */
                width: min(16em, 30%);
                font-size: 0.8em;
                line-height: 1.25;
                color: rgba(255, 255, 255, 0.75);
                text-align: center;
            }
        `,
    ],
})
export class DungeonMoveWheelComponent {
    private readonly store = inject(DungeonTurnStore);
    private readonly actionService = inject(DungeonActionService);
    private readonly dialogService = inject(DialogService);
    private readonly friendlyFire = inject(FriendlyFireGuardService);
    private readonly sceneService = inject(SceneService);
    private readonly uiSfx = inject(UiSfxService);
    private readonly gamepad = inject(LibGamepadService);
    protected readonly inputDevice = inject(InputDeviceService);
    private readonly document = inject(DOCUMENT);
    private readonly destroyRef = inject(DestroyRef);
    private readonly trans = inject(TranslationService);

    protected readonly open = signal(false);
    /** Blocks a re-cast until the hold is released (one move per hold). */
    protected readonly casted = signal(false);


    /** Phones/tablets (hover:none + pointer:coarse) — drives the latch. */
    protected readonly touch = this.inputDevice.isTouch;

    /**
     * Opened from the HUD (the phone bar's "More" card, doc 69 §7), not by
     * a hold: there is no release to close on, so it behaves like touch: a
     * spoke casts and closes, the backdrop or Escape cancels.
     */
    private readonly latched = signal(false);

    /** Tap a spoke to cast, tap outside to cancel: touch, or opened from the HUD. */
    protected readonly tapMode = computed(() => this.touch() || this.latched());

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    /** Read at render (a method, not a computed) so a language switch re-reads it. */
    protected hint(): string {
        return this.inputDevice.choose(
            this.t('dungeon.hud.wheel.hint.keyboard'),
            this.t('dungeon.hud.wheel.hint.gamepad'),
            this.t('dungeon.hud.wheel.hint.touch'),
        );
    }

    /**
     * The spoke's accessible name. It REPLACES the button's content, so it
     * has to say everything the card shows: the move name and its sealed or
     * status mark first, exactly as drawn (WCAG 2.5.3, label in name), then
     * why a status shuts it, the PP left and the friendly-fire warning. Naming the move alone left a screen
     * reader unable to tell a sealed or empty slot from a ready one.
     */
    protected spokeAriaLabel(slot: MoveSlotSnapshot): string {
        const parts = [`${slot.name}${this.slotMark(slot)}`];
        if (slot.lockedBy) parts.push(this.t(MOVE_LOCK_REASON_KEYS[slot.lockedBy]));
        parts.push(this.t('dungeon.hud.move.pp_aria', { current: slot.currentPp, max: slot.maxPp }));
        if (slot.hitsAllies) parts.push(this.t('dungeon.hud.move.hits_allies'));
        return parts.join(', ');
    }

    /**
     * The mark after a spoke's move name, as drawn: " (sealed)" for a Seal
     * Trap, the status's word in brackets for a slot a status shuts
     * (" (Taunted)"), nothing for an open slot.
     */
    protected slotMark(slot: MoveSlotSnapshot): string {
        if (slot.sealed) return ` ${this.t('dungeon.hud.move.sealed')}`;
        if (slot.lockedBy) return ` ${this.t('dungeon.hud.move.locked', { reason: this.t(MOVE_LOCK_WORD_KEYS[slot.lockedBy]) })}`;
        return '';
    }

    /**
     * Cast by tapping the spoke.
     *
     * On a phone the old flow was impossible: the wheel only closed on a
     * direction from the stick or d-pad, which meant keeping one finger on
     * the L/R pill while a second worked the stick. Even with multitouch
     * that is a bad gesture on a 6" screen, so touch gets a direct target
     * instead — one finger, on the move you want.
     */
    protected onSpoke(event: PointerEvent, dir: WheelDir): void {
        event.preventDefault();
        event.stopPropagation();
        this.cast(dir);
        // A tap has no "release" to close on (the L/R pill's pointerup may
        // already have fired), so drop capture here.
        if (this.tapMode()) this.close();
    }

    /** Tap outside the spokes = cancel, the standard mobile dismiss. */
    protected onBackdrop(event: PointerEvent): void {
        if (!this.tapMode()) return;
        event.preventDefault();
        event.stopPropagation();
        this.playSound('menuCancel');
        this.close();
    }

    private readonly moveSlots = computed(() => this.store.playerEntity()?.moveSlots ?? []);

    protected readonly spokes = computed(() => {
        const slots = this.moveSlots();
        const glyph: Record<WheelDir, string> = {
            up: this.inputDevice.choose('↑', 'Ⓨ'), right: this.inputDevice.choose('→', 'Ⓑ'),
            down: this.inputDevice.choose('↓', 'Ⓐ'), left: this.inputDevice.choose('←', 'Ⓧ'),
        };
        return (['up', 'right', 'down', 'left'] as WheelDir[]).map(dir => ({
            dir,
            glyph: glyph[dir],
            slot: slots[DIR_TO_SLOT[dir]] ?? null,
        }));
    });


    constructor() {
        // The HUD's ask to open (DungeonTurnStore.requestMoveWheel)
        let seenRequests = this.store.moveWheelRequests();
        effect(() => {
            const requests = this.store.moveWheelRequests();
            untracked(() => {
                if (requests === seenRequests) return;
                seenRequests = requests;
                this.openLatched();
            });
        });
        this.document.addEventListener('keydown', this.onKeyDown, true);
        this.document.addEventListener('keyup', this.onKeyUp, true);
        this.registerPad();
        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(e => {
                if (e.action === PAD.HOLD) {
                    if (e.type === 'down') {
                        this.tryOpen();
                    } else if (!this.tapMode()) {
                        // Touch LATCHES: the L/R pill is a tap, not a hold, so
                        // closing on release would shut the wheel before a
                        // finger could reach a move. It closes on a spoke tap
                        // or a backdrop tap instead (onSpoke / onBackdrop).
                        this.close();
                    }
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
        if (key === 'escape' && this.latched()) {
            e.preventDefault();
            e.stopPropagation();
            this.playSound('menuCancel');
            this.close();
            return;
        }
        const dir = KEY_TO_DIR[key];
        if (!dir) return;
        // While the wheel owns input, arrows/WASD pick a spoke, never move
        e.preventDefault();
        e.stopPropagation();
        this.cast(dir);
    };

    private readonly onKeyUp = (e: KeyboardEvent): void => {
        // A latched wheel (opened from the HUD) has no hold to release
        if (e.key.toLowerCase() === 'q' && !this.latched()) this.close();
    };

    /** Open only when the player can actually act. */
    private tryOpen(): void {
        if (this.open()) return;
        if (!this.store.dungeonActive() || !this.store.isPlayerTurn()) return;
        if (this.store.groundMenuOpen() || this.store.hudFocusActive() || this.dialogService.hasOpenDialogs()) return;
        if (this.moveSlots().length === 0) return;
        this.casted.set(false);
        this.open.set(true);
        this.store.setMoveWheelOpen(true);
        this.playSound('menuSelect');
    }

    private close(): void {
        // No early-return on !open(): after a cast the wheel is hidden but
        // capture is still armed — the hold release must always clear it.
        this.latched.set(false);
        this.open.set(false);
        this.store.setMoveWheelOpen(false);
    }

    private cast(dir: WheelDir): void {
        if (this.casted()) return;
        const slot = this.moveSlots()[DIR_TO_SLOT[dir]];
        if (!slot) return;
        // The guard the move cards share (move-cast.ts): a Seal Trap shuts
        // the slot as surely as an empty PP bar does
        if (moveCastRefusal(slot) !== null) {
            this.playSound('menuCancel');
            return;
        }
        this.casted.set(true);
        this.playSound('menuConfirm');
        // Room-wide moves hit teammates too (canon): castMoveSlot asks only
        // when someone is genuinely standing in the blast (once a run, and
        // only with the warning on: FriendlyFireGuardService), and otherwise
        // submits through the same entry the ground menu uses, which fires
        // in the current facing and respects PP / turn gate / MP lockstep.
        castMoveSlot(slot, { friendlyFire: this.friendlyFire, actions: this.actionService });
        // The cast ends this hold's business: hide the wheel NOW (a lit
        // wheel that ignores presses read as broken, 2026-07-22). Input
        // capture (store.moveWheelOpen) deliberately stays on until the
        // physical hold releases — a second face-button press while the
        // trigger's still down must not leak into the ground menu or fire
        // a gameplay attack. close() clears capture on Q-up / trigger-up.
        // Opened from the HUD there is no hold to release: close outright.
        if (this.latched()) this.close();
        else this.open.set(false);
    }

    /**
     * Open from the HUD (the phone bar's "More" card), latched: the same
     * gates as a hold (the player's turn, nothing else owning input).
     */
    openLatched(): void {
        this.tryOpen();
        if (this.open()) this.latched.set(true);
    }

    /** Through `UiSfxService`: never throws, and a blip the boot gave up on is loaded again. */
    private playSound(type: 'menuSelect' | 'menuConfirm' | 'menuCancel'): void {
        this.uiSfx.play(type, { volume: UI_SFX_VOLUME.menuNav });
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
