import type {
    ElementRef} from '@angular/core';
import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    computed,
    effect,
    inject,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DOCUMENT } from '@angular/common';
import { LibGameButtonDirective, LibGamepadService, LibGamepadButton } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonTurnStore } from '../../lib/turn-system';
import type { MoveSlotSnapshot } from '../../lib/turn-system';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { FriendlyFireGuardService } from '../../services/friendly-fire-guard.service';
import { MoveRestoreRequestService } from '../../services/move-restore/move-restore-request.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { PageOwnerService } from '../../../../core/services/input/page-owner.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { UiSfxService } from '../../../../core/services/ui-sfx/ui-sfx.service';
import { UI_SFX_VOLUME } from '../../../../shared/config/ui-sfx.config';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { moveRankAria, moveRankProgressFor } from '../../../../shared/lib/pokemon-data';
import { MoveRankMeterComponent } from '../../../../shared/components/move-rank/move-rank-meter.component';
import { keepQuickWheelInHud } from './quick-wheel-fit';
import { moveWheelShapes } from './quick-wheel-layout';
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
 * Hold: Q, or LT (the L pill on touch). RT is the quick item wheel's
 *       (`DungeonItemWheelComponent`, owner 2026-12-09, #6105), and neither
 *       wheel opens while the other is open: both hold the store's one wheel
 *       flag, and each opens only while it is down.
 * Pick: arrows / WASD · d-pad · left stick · face buttons (Y=up, B=right,
 *       A=down, X=left — the on-pad diamond matches the on-screen one).
 *
 * Casting goes through the same DungeonActionService the ground menu uses,
 * so it respects PP, the turn gate, and MP round lockstep for free. While
 * the wheel is open it owns input (store.moveWheelOpen) — the ground menu
 * and Phaser gameplay both stand down, so the face buttons don't
 * double-fire as attack / menu-toggle.
 *
 * A spoke out of PP (and only that: sealed and locked still refuse) casts
 * nothing: it hides the wheel and asks for the move's restore page through
 * `MoveRestoreRequestService`, which the HUD overlay opens in the ground menu
 * once the wheel lets input go, on release (#6373 part 2, option A).
 *
 * Casting HIDES the wheel immediately (2026-07-22): a fresh trigger press
 * reopens it for the next turn — the old stay-open-but-inert latch looked
 * broken. Input capture still holds until the trigger/Q physically
 * releases, so residual face-button presses can't leak into gameplay.
 *
 * Each spoke shows its move's rank beside its PP: the move lists' chip and
 * exp bar (`MoveRankMeterComponent`, compact; player request 2026-12-18,
 * owner 2026-12-19), only where the slot carries the team's rank points and
 * the move ranks, and in words in the spoke's name.
 *
 * On a computer the cards stand together in the room between the HUD's
 * panels and cover none of them (owner 2026-12-24, `keepQuickWheelInHud`);
 * on a phone, or with no such room, on the edges of the game screen. The
 * text is magnified from `--ui-magnification` (2026-09-21) and shrinks from
 * there only when the room needs it: see the note on `.wheel`
 * (quick-wheel.scss) and `shared/config/ui-scale.config.ts` before changing
 * any length here. A
 * chooser held open under time pressure is only as good as the speed it can
 * be read at, so its size is a feature, not a finish.
 */
@Component({
    selector: 'app-dungeon-move-wheel',
    standalone: true,
    imports: [LibGameButtonDirective, MoveRankMeterComponent],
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
                #wheel
                class="wheel"
                role="dialog"
                [attr.aria-label]="t('dungeon.hud.wheel.aria')">
                @for (spoke of spokes(); track spoke.dir) {
                <button
                    type="button"
                    libGameBtn
                    variant="card"
                    class="spoke {{ spoke.dir }}"
                    data-hud-obstacle
                    [class.empty]="!spoke.slot"
                    [attr.aria-label]="spoke.slot ? spokeAriaLabel(spoke.slot) : t('dungeon.hud.wheel.empty')"
                    [disabled]="!spoke.slot"
                    (pointerdown)="onSpoke($event, spoke.dir)">
                    <span class="key" aria-hidden="true">{{ spoke.glyph }}</span>
                    @if (spoke.slot; as slot) {
                    <span class="move" [class.no-pp]="slot.currentPp <= 0 || slot.sealed || !!slot.lockedBy">
                        {{ slot.name }}{{ slotMark(slot) }}
                    </span>
                    <!-- PP, then the move's rank (doc 87 §7), whose words
                         are in the spoke's name. -->
                    <span class="facts">
                        <span class="pp">{{ slot.currentPp }}/{{ slot.maxPp }}</span>
                        @if (spoke.rank; as rank) {
                        <app-move-rank-meter compact [progress]="rank" />
                        }
                    </span>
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
    // The layout both quick wheels share (#6105): read it before changing
    // any length here.
    styleUrls: ['./quick-wheel.scss'],
    styles: [
        `
            .move {
                font-size: max(14px, 1em);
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
                font-size: max(14px, 0.7em);
                color: var(--pmd-warn);
                line-height: 1.15;
            }
            .ally-warn.armed {
                color: var(--dhud-ally-armed);
                font-weight: bold;
            }
            /* PP and the rank chip on one line, centered under the name. */
            .facts {
                display: flex;
                align-items: center;
                justify-content: center;
                flex-wrap: wrap;
                gap: 0 0.5em;
            }
            .facts app-move-rank-meter {
                font-size: max(14px, 0.8em);
            }
            .pp {
                /* "12/20" is game-font text, but the slash sits next to the
                   fallback-drawn key line above, so it states a box too. */
                font-size: max(14px, 0.75em);
                line-height: 1.2;
                opacity: 0.7;
            }
        `,
    ],
})
export class DungeonMoveWheelComponent {
    private readonly store = inject(DungeonTurnStore);
    private readonly actionService = inject(DungeonActionService);
    private readonly dialogService = inject(DialogService);
    private readonly pageOwners = inject(PageOwnerService);
    private readonly friendlyFire = inject(FriendlyFireGuardService);
    private readonly restoreRequests = inject(MoveRestoreRequestService);
    private readonly sceneService = inject(SceneService);
    private readonly uiSfx = inject(UiSfxService);
    private readonly gamepad = inject(LibGamepadService);
    protected readonly inputDevice = inject(InputDeviceService);
    private readonly document = inject(DOCUMENT);
    private readonly destroyRef = inject(DestroyRef);
    private readonly trans = inject(TranslationService);

    protected readonly open = signal(false);
    private readonly wheel = viewChild<ElementRef<HTMLElement>>('wheel');
    /** Blocks a re-cast until the hold is released (one move per hold). */
    protected readonly casted = signal(false);
    /**
     * This wheel set the store's wheel flag and has not let it go. The item
     * wheel holds the same flag, so a release of LT or Q while the item
     * wheel is up must not clear the flag that wheel holds.
     */
    private holding = false;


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
        // "LT · moves (RT · items)", in the printing of the pad in hand
        // (ZL and ZR on a Switch pad, L2 and R2 on a DualSense).
        const triggers = {
            lt: this.inputDevice.padGlyph(LibGamepadButton.LT),
            rt: this.inputDevice.padGlyph(LibGamepadButton.RT),
        };
        return this.inputDevice.choose(
            this.t('dungeon.hud.wheel.hint.keyboard'),
            this.t('dungeon.hud.wheel.hint.gamepad', triggers),
            this.t('dungeon.hud.wheel.hint.touch'),
        );
    }

    /**
     * The spoke's accessible name. It REPLACES the button's content, so it
     * has to say everything the card shows: the move name and its sealed or
     * status mark first, exactly as drawn (WCAG 2.5.3, label in name), then
     * why a status shuts it, the PP left, "press to restore" on a slot out
     * of PP (#6373) and the friendly-fire warning. Naming the move alone
     * left a screen reader unable to tell a sealed or empty slot from a ready one.
     */
    protected spokeAriaLabel(slot: MoveSlotSnapshot): string {
        const parts = [`${slot.name}${this.slotMark(slot)}`];
        if (slot.lockedBy) parts.push(this.t(MOVE_LOCK_REASON_KEYS[slot.lockedBy]));
        parts.push(this.t('dungeon.hud.move.pp_aria', { current: slot.currentPp, max: slot.maxPp }));
        const rank = moveRankProgressFor(slot.name, slot.rankPoints);
        if (rank) {
            const { key, params } = moveRankAria(rank);
            parts.push(this.t(key, params));
        }
        if (moveCastRefusal(slot) === 'no-pp') parts.push(this.t('dungeon.hud.moves.restore_aria'));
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
        // The face button that picks each spoke, as the pad in hand prints it
        const pad = (button: number) => this.inputDevice.padGlyph(button);
        const glyph: Record<WheelDir, string> = {
            up: this.inputDevice.choose('↑', pad(LibGamepadButton.Y)),
            right: this.inputDevice.choose('→', pad(LibGamepadButton.B)),
            down: this.inputDevice.choose('↓', pad(LibGamepadButton.A)),
            left: this.inputDevice.choose('←', pad(LibGamepadButton.X)),
        };
        return (['up', 'right', 'down', 'left'] as WheelDir[]).map(dir => {
            const slot = slots[DIR_TO_SLOT[dir]] ?? null;
            return {
                dir,
                glyph: glyph[dir],
                slot,
                // The rank chip and bar (doc 87 §7), or null where none shows
                rank: slot ? moveRankProgressFor(slot.name, slot.rankPoints) : null,
            };
        });
    });


    constructor() {
        keepQuickWheelInHud(this.wheel, this.spokes, measure =>
            moveWheelShapes({
                hint: measure.hint,
                cards: (width, compact) => {
                    const [up, right, down, left] = measure.cards(width, compact);
                    return { up, right, down, left };
                },
            }),
        );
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
                        // One pull, one meaning (doc 86 §2.4, §6 row 5): LT
                        // pages whatever holds focus and pages (the quick
                        // strip, the requests card), so it opens no wheel
                        // there, in focus mode or out of it.
                        if (!this.pageOwners.active()) this.tryOpen();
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
        // Hold LT to fan the wheel out. RT is the quick item wheel's (#6105).
        this.gamepad.registerAction(PAD.HOLD, {
            gamepad: { buttons: [LibGamepadButton.LT] },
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
        // The flag held by anyone (the item wheel, or this wheel's own hold
        // still down after a cast): never two wheels at once
        if (this.store.moveWheelOpen()) return;
        if (this.moveSlots().length === 0) return;
        this.casted.set(false);
        this.open.set(true);
        this.holding = true;
        this.store.setMoveWheelOpen(true);
        this.playSound('menuSelect');
    }

    private close(): void {
        // No early-return on !open(): after a cast the wheel is hidden but
        // capture is still armed — the hold release must always clear it.
        // Only OUR hold, though: an LT or Q released while the item wheel
        // is up leaves the flag that wheel holds alone.
        this.latched.set(false);
        this.open.set(false);
        if (!this.holding) return;
        this.holding = false;
        this.store.setMoveWheelOpen(false);
    }

    private cast(dir: WheelDir): void {
        if (this.casted()) return;
        const slot = this.moveSlots()[DIR_TO_SLOT[dir]];
        if (!slot) return;
        // The guard the move cards share (move-cast.ts): a Seal Trap shuts
        // the slot, and so does a status; a slot out of PP offers its
        // restore page instead (#6373)
        const refusal = moveCastRefusal(slot);
        if (refusal === 'no-pp') {
            this.offerRestore(slot.name);
            return;
        }
        if (refusal !== null) {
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
     * A spoke out of PP (#6373 part 2): one pick per hold, as a cast is, and
     * the wheel hides at once. The request waits in `MoveRestoreRequestService`
     * until the store's wheel flag drops (the trigger or Q released, or at
     * once when latched), and the overlay then opens the restore page, which
     * makes its own sound. Capture stays on until release, as after a cast.
     */
    private offerRestore(moveName: string): void {
        this.casted.set(true);
        this.restoreRequests.request(moveName);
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
