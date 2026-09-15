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
import type { ElementRef } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { EmoteService } from '../../../../core/services/emote/emote.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system/dungeon-turn.store';
import { WORLD_SCENES } from '../../../config/scene-registry';
import { UI_SFX_VOLUME } from '../../../config/ui-sfx.config';
import type { EmoteDef } from '../../../config/emote-registry';

/** Pad actions — emote-prefixed so they never collide with another overlay. */
const PAD = {
    HOLD: 'emoteWheelHold',
    NEXT: 'emoteWheelNext',
    PREV: 'emoteWheelPrev',
    PLAY: 'emoteWheelPlay',
    CLOSE: 'emoteWheelClose',
} as const;

/** One spoke, ready to render. */
interface Spoke {
    index: number;
    def: EmoteDef | null;
    /** Accessible name — always present, even for an empty slot (§11.2). */
    label: string;
    /** Decorative glyph; the name above is what a reader gets. */
    glyph: string;
    /** Centre, as a percentage of the wheel box. */
    left: number;
    top: number;
}

/**
 * The emote wheel (doc 23 §11.2, W7b).
 *
 * **It is a listbox that happens to be drawn in a circle.** The radial
 * arrangement is presentation; the semantics are `role="listbox"` with
 * `aria-activedescendant` roving focus over eight `role="option"` children,
 * read in slot order 1→8. That is the ask's "keyboard and touch operate it
 * as a listbox, never pointer-only", and it is why the container takes
 * focus rather than each spoke: roving focus keeps ONE tab stop, so the
 * wheel never becomes eight things to tab past on the way to the game.
 *
 * Three input worlds, each completing the whole loop on its own (2.1.1):
 *
 * - **Keyboard** — hold `V` to open (free in every scene: the hub owns
 *   Enter and Tab, the dungeon `T` and `Q`, chat `Y` and `/`). Arrows and
 *   Home/End move; Enter/Space plays; Esc cancels. Releasing `V` plays the
 *   focused slot, which is the fast path — but the press-arrow-Enter path
 *   always exists, so nothing here is a timed gesture (2.5.1, 2.5.7).
 * - **Gamepad** — hold LB; d-pad/stick move, A plays, B cancels.
 * - **Touch** — tap a spoke to play it, tap the backdrop to cancel. The
 *   hold-and-release gesture is impossible one-handed on a phone, which is
 *   the lesson `dungeon-move-wheel` already learned the hard way.
 *
 * Every slot is NAMED whether or not it is filled: an empty slot says it is
 * empty rather than being an unlabelled hole, and owned/unowned state in
 * the picker is a word, never a tint alone (1.4.1).
 *
 * While open, `EmoteService.wheelOpen` is true — which IS
 * `ChatService.emoteWheelOpen`, so every scene's existing
 * `isUiCaptured` closure stands the walker down without learning anything
 * new.
 */
@Component({
    selector: 'app-emote-wheel',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (open()) {
            <div
                class="wheel-backdrop"
                [class.tappable]="touch()"
                (pointerdown)="onBackdrop($event)">
                <div
                    #wheelBox
                    class="wheel"
                    role="listbox"
                    tabindex="0"
                    [attr.aria-label]="t('story.emote.wheel.label')"
                    [attr.aria-activedescendant]="'emote-slot-' + cursor()"
                    (keydown)="onKeyDown($event)">
                    @for (spoke of spokes(); track spoke.index) {
                        <div
                            class="spoke"
                            [id]="'emote-slot-' + spoke.index"
                            role="option"
                            [class.empty]="!spoke.def"
                            [class.active]="cursor() === spoke.index"
                            [attr.aria-selected]="cursor() === spoke.index"
                            [attr.aria-label]="spoke.label"
                            [style.left.%]="spoke.left"
                            [style.top.%]="spoke.top"
                            (pointerdown)="onSpoke($event, spoke)">
                            <!-- Decorative: the accessible name is on the
                                 option, and the glyph would otherwise be
                                 read out as a second, worse copy of it. -->
                            <span class="glyph" aria-hidden="true">{{ spoke.glyph }}</span>
                            <span class="name" aria-hidden="true">{{ spoke.label }}</span>
                        </div>
                    }
                    <p class="hint">{{ hint() }}</p>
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
                /* Fixed to the VIEWPORT, like the move wheel: inside the HUD's
                   scaled design box a radial menu is clipped to a 390x180
                   strip on a portrait phone, which is not a radial menu. */
                position: fixed;
                inset: 0;
                /* Above the virtual gamepad (z-index 50), as the move wheel is. */
                z-index: 60;
                display: grid;
                place-items: center;
                background: rgba(0, 0, 0, 0.35);
            }
            /* Only touch takes backdrop input — it is the tap-outside target
               there. On desktop the wheel is a hold, so swallowing clicks
               would just eat gameplay input. */
            .wheel-backdrop.tappable {
                pointer-events: auto;
                touch-action: none;
            }
            .wheel {
                position: relative;
                /* vmin, so the ring is the same share of the screen in
                   portrait, landscape and on a desktop monitor. */
                width: min(86vmin, 620px);
                height: min(86vmin, 620px);
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                image-rendering: pixelated;
                pointer-events: auto;
                outline: none;
            }
            .spoke {
                position: absolute;
                pointer-events: auto;
                touch-action: manipulation;
                cursor: pointer;
                /* A FIXED size, so a long emote name can never grow a spoke
                   into its neighbour — the move wheel's min-width bug. 22%
                   of a 86vmin ring clears both axes at eight positions, and
                   the min() floor is WCAG 2.5.8's 44 CSS px on a phone. */
                width: max(22%, 44px);
                min-height: 44px;
                box-sizing: border-box;
                padding: clamp(3px, 0.8vmin, 9px);
                background: var(--hud-panel-bg);
                border: 2px solid var(--hud-panel-border, #80d8ff);
                border-radius: 8px;
                color: white;
                text-align: center;
                transform: translate(-50%, -50%);
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                gap: 2px;
            }
            /* The cursor is a RING and the aria-activedescendant, never
               colour alone (1.4.1). */
            .spoke.active {
                border-color: var(--pmd-gold-bright, #ffd54f);
                box-shadow: 0 0 0 3px var(--pmd-gold, #c8a02a);
            }
            .spoke.empty {
                border-style: dashed;
                border-color: rgba(255, 255, 255, 0.35);
                opacity: 0.75;
            }
            .glyph {
                /* The emoji/PMD glyph is sized by the FALLBACK face — the
                   game font has none of these — so it needs its own box and
                   an explicit unitless line-height, never 'normal' (the
                   screen-space line-box rule). */
                font-size: clamp(16px, 3.4vmin, 30px);
                line-height: 1.1;
            }
            .name {
                font-size: clamp(9px, 1.5vmin, 13px);
                line-height: 1.15;
                overflow-wrap: anywhere;
            }
            .spoke.empty .name {
                font-style: italic;
            }
            .hint {
                position: absolute;
                left: 50%;
                top: 50%;
                transform: translate(-50%, -50%);
                margin: 0;
                width: 38%;
                font-size: clamp(10px, 1.8vmin, 15px);
                line-height: 1.25;
                color: rgba(255, 255, 255, 0.78);
                text-align: center;
            }
        `,
    ],
})
export class EmoteWheelComponent {
    protected readonly emotes = inject(EmoteService);
    private readonly dialogService = inject(DialogService);
    private readonly sceneService = inject(SceneService);
    private readonly turnStore = inject(DungeonTurnStore);
    private readonly touchDevice = inject(TouchDeviceService);
    private readonly gamepad = inject(LibGamepadService);
    private readonly trans = inject(TranslationService);
    private readonly document = inject(DOCUMENT);
    private readonly destroyRef = inject(DestroyRef);

    protected readonly open = signal(false);
    /** Roving focus position — the `aria-activedescendant` target. */
    protected readonly cursor = signal(0);
    /** One play per hold, so a held key cannot machine-gun the party. */
    private played = false;

    protected readonly touch = this.touchDevice.isTouchDevice;
    private readonly wheelBox = viewChild<ElementRef<HTMLElement>>('wheelBox');

    protected readonly hint = computed(() =>
        this.touch()
            ? this.t('story.emote.wheel.hintTouch')
            : this.t('story.emote.wheel.hintKeys'),
    );

    /**
     * Eight spokes on a circle, slot 0 at the top and clockwise from there —
     * so "up" is slot 1 to a player, which is what the number in the hint
     * means. `left`/`top` are percentages of the ring box, at a radius that
     * keeps a 22%-wide spoke clear of both neighbours.
     */
    protected readonly spokes = computed<Spoke[]>(() => {
        const defs = this.emotes.spokes();
        const count = this.emotes.slotCount;
        return defs.map((def, index) => {
            const angle = (index / count) * Math.PI * 2 - Math.PI / 2;
            return {
                index,
                def,
                label: def
                    ? this.t(def.nameKey)
                    : this.t('story.emote.wheel.empty', { n: String(index + 1) }),
                glyph: def?.glyph ?? '·',
                left: 50 + Math.cos(angle) * 36,
                top: 50 + Math.sin(angle) * 36,
            };
        });
    });

    constructor() {
        this.document.addEventListener('keydown', this.onDocumentKeyDown, true);
        this.document.addEventListener('keyup', this.onDocumentKeyUp, true);
        this.registerPad();

        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(e => {
                if (e.action === PAD.HOLD) {
                    if (e.type === 'down') this.tryOpen();
                    // Touch LATCHES: the on-screen pill is a tap, not a hold,
                    // so closing on release would shut the wheel before a
                    // finger could reach a spoke (the move wheel's lesson).
                    else if (!this.touch()) this.releaseHold();
                    return;
                }
                if (e.type !== 'down' || !this.open()) return;
                if (e.action === PAD.NEXT) this.move(1);
                else if (e.action === PAD.PREV) this.move(-1);
                else if (e.action === PAD.PLAY) this.playFocused();
                else if (e.action === PAD.CLOSE) this.close();
            });

        // The stick picks a spoke by ANGLE rather than stepping — on a ring
        // of eight, pushing toward one and getting the next one over is the
        // difference between a wheel and a menu.
        this.gamepad
            .analog()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(a => {
                if (!this.open()) return;
                const { x, y } = a.leftStick;
                const DEAD = 0.6;
                if (Math.hypot(x, y) < DEAD) return;
                const count = this.emotes.slotCount;
                const angle = Math.atan2(y, x) + Math.PI / 2;
                const slot = Math.round((angle / (Math.PI * 2)) * count);
                this.cursor.set(((slot % count) + count) % count);
            });

        // Opening moves focus into the ring so the arrow keys land on the
        // listbox, not on whatever had focus behind it (2.4.3).
        effect(() => {
            if (!this.open()) return;
            const box = this.wheelBox()?.nativeElement;
            if (box) untracked(() => box.focus());
        });

        this.destroyRef.onDestroy(() => {
            this.document.removeEventListener('keydown', this.onDocumentKeyDown, true);
            this.document.removeEventListener('keyup', this.onDocumentKeyUp, true);
            for (const action of Object.values(PAD)) this.gamepad.unregisterAction(action);
            this.close();
        });
    }

    private registerPad(): void {
        // LB holds the ring open. LT/RT are the move wheel's and RB is the
        // chat widget's; SELECT toggles chat. LB is the free shoulder.
        this.gamepad.registerAction(PAD.HOLD, { gamepad: { buttons: [LibGamepadButton.LB] } });
        this.gamepad.registerAction(PAD.NEXT, {
            gamepad: { buttons: [LibGamepadButton.DPAD_RIGHT, LibGamepadButton.DPAD_DOWN] },
        });
        this.gamepad.registerAction(PAD.PREV, {
            gamepad: { buttons: [LibGamepadButton.DPAD_LEFT, LibGamepadButton.DPAD_UP] },
        });
        this.gamepad.registerAction(PAD.PLAY, { gamepad: { buttons: [LibGamepadButton.A] } });
        this.gamepad.registerAction(PAD.CLOSE, { gamepad: { buttons: [LibGamepadButton.B] } });
    }

    // ─── keyboard ───

    /** `V` anywhere opens the ring; everything else is handled on the box. */
    private readonly onDocumentKeyDown = (e: KeyboardEvent): void => {
        if (e.key.toLowerCase() !== 'v' || e.repeat) return;
        if (this.isTypingTarget(e.target)) return;
        this.tryOpen();
    };

    private readonly onDocumentKeyUp = (e: KeyboardEvent): void => {
        if (e.key.toLowerCase() === 'v' && this.open()) this.releaseHold();
    };

    /**
     * The listbox's own keys. Public so the spec can drive the whole loop
     * with no pointer and no real keyboard focus.
     */
    onKeyDown(event: KeyboardEvent): void {
        if (!this.open()) return;
        const key = event.key;
        const count = this.emotes.slotCount;
        if (key === 'ArrowRight' || key === 'ArrowDown') this.move(1);
        else if (key === 'ArrowLeft' || key === 'ArrowUp') this.move(-1);
        else if (key === 'Home') this.cursor.set(0);
        else if (key === 'End') this.cursor.set(count - 1);
        else if (key === 'Enter' || key === ' ' || key === 'Spacebar') this.playFocused();
        else if (key === 'Escape') this.close();
        else return;
        // Only for keys we HANDLED: arrows must not also walk the player,
        // and Esc must not also reach the hub's audio-settings handler.
        event.preventDefault();
        event.stopPropagation();
    }

    /** Wraps, because a ring with ends is not a ring. */
    private move(delta: number): void {
        const count = this.emotes.slotCount;
        this.cursor.update(c => ((c + delta) % count + count) % count);
        this.playSound('menuSelect');
    }

    // ─── pointer ───

    protected onSpoke(event: PointerEvent, spoke: Spoke): void {
        event.preventDefault();
        event.stopPropagation();
        this.cursor.set(spoke.index);
        this.play(spoke.index);
        // A tap has no release to close on, so it closes here.
        if (this.touch()) this.close();
    }

    protected onBackdrop(event: PointerEvent): void {
        if (!this.touch()) return;
        event.preventDefault();
        event.stopPropagation();
        this.playSound('menuCancel');
        this.close();
    }

    // ─── open / play / close ───

    /**
     * Open only where an emote makes sense and nothing else owns input: not
     * over a dialog (CDK traps focus there), not while the move wheel or
     * ground menu is up, and not on a pre-game scene — a ring over the
     * title card is noise, not an affordance.
     */
    private tryOpen(): void {
        if (this.open() || !this.emotes.enabled) return;
        if (this.dialogService.hasOpenDialogs()) return;
        if (this.turnStore.moveWheelOpen() || this.turnStore.groundMenuOpen()) return;
        const scene = this.sceneService.getCurrentScene()?.scene?.key;
        if (!scene || !WORLD_SCENES.includes(scene)) return;
        this.played = false;
        this.open.set(true);
        this.emotes.wheelOpen.set(true);
        this.playSound('menuSelect');
    }

    /**
     * Releasing the hold plays what is focused — the fast path. It is never
     * the ONLY path: Enter does the same thing, so nothing here requires a
     * player to time a release (2.5.1).
     */
    private releaseHold(): void {
        if (!this.open()) return;
        if (!this.played) this.playFocused();
        this.close();
    }

    private playFocused(): void {
        this.play(this.cursor());
    }

    private play(index: number): void {
        // One per hold: a held key must not machine-gun the party, and the
        // chat throttle would silently eat the repeats anyway.
        if (this.played) return;
        const spoke = this.spokes()[index];
        if (!spoke?.def) {
            this.playSound('menuCancel');
            return;
        }
        this.played = this.emotes.playSlot(index);
        this.playSound(this.played ? 'menuConfirm' : 'menuCancel');
    }

    private close(): void {
        // No early return on !open(): capture is cleared unconditionally, so
        // a stray release can never leave the walker standing down forever.
        this.open.set(false);
        this.emotes.wheelOpen.set(false);
    }

    // ─── helpers ───

    /** Never steal `V` from a text field — chat's input is a native one. */
    private isTypingTarget(target: EventTarget | null): boolean {
        const el = target as HTMLElement | null;
        if (!el || !el.tagName) return false;
        const tag = el.tagName.toLowerCase();
        return tag === 'input' || tag === 'textarea' || el.isContentEditable === true;
    }

    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    private playSound(type: 'menuSelect' | 'menuConfirm' | 'menuCancel'): void {
        try {
            this.sceneService
                .getCurrentScene()
                ?.sound?.play(type, { volume: UI_SFX_VOLUME.menuNav });
        } catch {
            /* sound not loaded */
        }
    }
}
