import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    computed,
    effect,
    inject,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { CdkTrapFocus } from '@angular/cdk/a11y';
import { DOCUMENT } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LibGameButtonDirective, LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { EmoteService } from '../../services/emote.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { UiSfxService } from '../../../../core/services/ui-sfx/ui-sfx.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { DungeonTurnStore } from '../../../dungeon/lib/turn-system/dungeon-turn.store';
import { HudDockItemDirective } from '../../../../shared/components/overlays/hud-dock/hud-dock-item.directive';
import { HudDockService, type HudDockView } from '../../../../shared/components/overlays/hud-dock/hud-dock.service';
import { WORLD_SCENES } from '../../../../shared/config/scene-registry';
import { UI_SFX_VOLUME } from '../../../../shared/config/ui-sfx.config';
import type { EmoteDef } from '../../../../shared/config/emotes/emote-registry';

/** Pad actions — emote-prefixed so they never collide with another overlay. */
const PAD = {
    HOLD: 'emoteWheelHold',
    NEXT: 'emoteWheelNext',
    PREV: 'emoteWheelPrev',
    PLAY: 'emoteWheelPlay',
    CLOSE: 'emoteWheelClose',
    ARRANGE: 'emoteWheelArrange',
} as const;

/** Held, it opens the ring; free on every map. */
const HOLD_BUTTON = LibGamepadButton.LB;

/** One spoke, ready to render. */
interface Spoke {
    index: number;
    def: EmoteDef | null;
    /** The words drawn on the spoke. */
    name: string;
    /** A face that is not the Pokémon's who emotes now: shown, and it does not play. */
    locked: boolean;
    /** Accessible name — always present, even for an empty slot (§11.2). */
    label: string;
    /** Decorative glyph; the name above is what a reader gets. */
    glyph: string;
    /** Centre, as a percentage of the wheel box. */
    left: number;
    top: number;
}

/**
 * Whether a key event is the wheel's `V`. `key` alone missed it for a player
 * whose layout does not type a Latin letter there (Cyrillic, Greek, a
 * Japanese IME's `Process`): their `V` arrives as `м`, `ω` or `Process`
 * (#chat 2026-12-06). So a layout that types Latin letters is read by the
 * letter it types (Dvorak's and AZERTY's `V` stay `V`), and any other is
 * read by the key's place, `KeyV`, the key Phaser's own `keyCode` reads.
 */
export function isEmoteKey(e: Pick<KeyboardEvent, 'key' | 'code'>): boolean {
    const key = e.key ?? '';
    if (/^[a-z]$/i.test(key)) return key.toLowerCase() === 'v';
    return e.code === 'KeyV';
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
 * - **Gamepad** — hold LB; d-pad/stick move, A plays, B cancels. X opens
 *   the slot picker; d-pad chooses, A assigns, B returns to the wheel.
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
 *
 * **Over Whiscash Pond** (doc 108 §4). The pond's full view counts as an
 * open dialog, so nothing opens over it unless the view says so
 * (`HudDockView.emotes`). This wheel is mounted beside that view, not in
 * it, so while it is up there it stands on a rung above it, is a modal
 * dialog of its own with its own focus trap, and claims the pad and the
 * arrow keys from it. It closes without sending when the view stops
 * allowing it (a fish is on the reel), when anything opens over the view, and
 * when focus goes back to the view; closing hands focus to `focusBack`.
 *
 * The touch deck is under that view, so where the chat rests there as its
 * icon an Emotes button stands beside it (`buttonShown`). It LATCHES the
 * wheel open: no hold to let go of, so a play closes it, whatever plays.
 * LB opens nothing there while the view has given it to something of its own
 * (`HudDockView.takesPadButton`).
 */
@Component({
    selector: 'app-emote-wheel',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [CdkTrapFocus, HudDockItemDirective, LibGameButtonDirective],
    template: `
        @if (buttonShown()) {
            <ng-template appHudDockItem [dockOrder]="1" dockSide="view">
                <button
                    type="button"
                    libGameBtn variant="secondary" class="emotes-open"
                    aria-haspopup="dialog"
                    [attr.aria-expanded]="open()"
                    (click)="openFromButton()">{{ t('story.emote.wheel.open') }}</button>
            </ng-template>
        }
        @if (open()) {
            <div
                class="wheel-backdrop"
                [class.tappable]="tapMode()"
                [class.over-view]="overView()"
                [attr.role]="overView() ? 'dialog' : null"
                [attr.aria-modal]="overView() ? 'true' : null"
                [attr.aria-label]="overView() ? t('story.emote.wheel.label') : null"
                [cdkTrapFocus]="!!overView()"
                (focusout)="onFocusOut($event)"
                (pointerdown)="onBackdrop($event)"
                (touchstart)="onTouchStart($event)">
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
                            [class.not-theirs]="spoke.locked"
                            [attr.aria-disabled]="spoke.locked || null"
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
                            <span class="name" aria-hidden="true">{{ spoke.name }}</span>
                        </div>
                    }
                    <div class="hint">
                        @if (!picking()) {
                            <p class="hint-text">{{ hint() }}</p>
                        }
                        <!-- The arrange affordance is a BUTTON, not a hidden
                             key: 'E' works for a keyboard player, but touch
                             has no modifier to hide it behind, and a feature
                             only reachable by a key nobody was told about is
                             a feature nobody has. -->
                        <button
                            type="button"
                            class="arrange"
                            [class.armed]="arranging()"
                            [attr.aria-pressed]="arranging()"
                            (pointerdown)="onArrange($event)">
                            {{
                                arranging()
                                    ? t('story.emote.wheel.arrangePick')
                                    : t('story.emote.wheel.arrange')
                            }}
                        </button>
                    </div>
                </div>

                <!-- Slot arranging (doc 23 §11.2). A SECOND listbox rather
                     than a mode of the first: the wheel picks a slot and
                     this picks what goes in it, and one listbox whose
                     options changed meaning under the reader is the kind of
                     thing that makes a screen reader useless. -->
                @if (picking()) {
                    <div
                        #pickerBox
                        class="picker"
                        role="listbox"
                        tabindex="0"
                        [attr.aria-label]="t('story.emote.wheel.pickerLabel')"
                        aria-describedby="emote-picker-hint"
                        [attr.aria-activedescendant]="'emote-pick-' + pickCursor()"
                        (keydown)="onPickerKeyDown($event)">
                        <p class="picker-title">
                            {{ t('story.emote.wheel.pickerFor', { n: slotNumber() }) }}
                        </p>
                        <p id="emote-picker-hint" class="picker-hint hint-text">{{ hint() }}</p>
                        @for (choice of choices(); track choice.id; let i = $index) {
                            <div
                                class="choice"
                                [id]="'emote-pick-' + i"
                                role="option"
                                [class.active]="pickCursor() === i"
                                [attr.aria-selected]="pickCursor() === i"
                                [attr.aria-label]="choice.label"
                                (pointerdown)="onChoice($event, i)">
                                <span class="glyph" aria-hidden="true">{{ choice.glyph }}</span>
                                <span class="name" aria-hidden="true">{{ choice.label }}</span>
                            </div>
                        }
                    </div>
                }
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
                /* Above the virtual gamepad (--pmd-z-touch-deck), as the move wheel is. */
                z-index: var(--pmd-z-wheel);
                display: grid;
                place-items: center;
                background: rgba(0, 0, 0, 0.35);
            }
            /* The pond's full view covers every rung a map's wheel stands on. */
            .wheel-backdrop.over-view {
                z-index: var(--pmd-z-view-wheel);
            }
            /* In the dock beside the chat's icon: the lib's button, at the
               44 real px a finger needs (2.5.8), as the icon is. */
            .emotes-open {
                flex: none;
                min-width: 44px;
                min-height: 44px;
                pointer-events: auto;
            }
            /* Only a tapped wheel takes backdrop input — it is the tap-outside
               target there. On desktop the wheel is a hold, so swallowing clicks
               would just eat gameplay input. */
            .wheel-backdrop.tappable {
                pointer-events: auto;
                touch-action: none;
            }
            .wheel {
                position: relative;
                /*
                 * The ring and its text come from the one magnification
                 * model, the move wheel's way (read
                 * shared/config/ui-scale.config.ts before touching either).
                 *
                 * What it used to be: a 'min(86vmin, 620px)' ring holding
                 * 'clamp(9px, 1.5vmin, 13px)' names. Viewport clamps track
                 * the screen but not the player's setting, and stop at their
                 * caps, so a 1440p monitor got a 620px ring with 13px names
                 * while every other surface drew text at ~40px.
                 *
                 * Text: ONE magnified length, every other size in 'em' off
                 * it. Out here (a sibling of the canvas, no ancestor scale)
                 * '--ui-font-scale' is the ':root' 1, so the design-space
                 * idiom would draw an inert 13px. 13px is the old cap, the
                 * size the names were drawn at on the desktop they were
                 * designed on. No 'max()' floor under it:
                 * MIN_UI_MAGNIFICATION is the single legibility floor.
                 *
                 * Geometry: as wide as the names need ('em', so it grows with
                 * the setting rather than with the monitor), never more than
                 * 86vmin, the share of the screen it took before. vmin is
                 * real here, since nothing zooms this component.
                 */
                width: min(86vmin, 48em);
                height: min(86vmin, 48em);
                font-size: calc(13px * var(--ui-magnification, 3));
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                image-rendering: pixelated;
                pointer-events: auto;
            }
            .spoke {
                position: absolute;
                pointer-events: auto;
                touch-action: manipulation;
                cursor: pointer;
                /* A FIXED size, so a long emote name can never grow a spoke
                   into its neighbour — the move wheel's min-width bug. 22%
                   of the ring clears both axes at eight positions, and the
                   max() floor is WCAG 2.5.8's 44 CSS px on a phone: a floor
                   on the rendered target, so real px rather than em. */
                width: max(22%, 44px);
                min-height: 44px;
                box-sizing: border-box;
                padding: 0.45em;
                background: var(--pmd-panel-bg);
                /* A colour, not a token nested in a shorthand:
                   --hud-panel-border here is itself a whole border shorthand,
                   and --pmd-menu-border below is a border-IMAGE value
                   (url(...) 8); either makes the declaration invalid, so these
                   edges were not drawn. --pmd-info, the colour the fallbacks
                   named, is 11.2:1 over --pmd-panel-bg (WCAG 1.4.11). */
                border: max(2px, 0.08em) solid var(--pmd-info);
                border-radius: 0.6em;
                color: white;
                text-align: center;
                transform: translate(-50%, -50%);
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                gap: 0.15em;
            }
            /* The cursor is a RING and the aria-activedescendant, never
               colour alone (1.4.1). */
            .spoke.active {
                border-color: var(--pmd-gold-bright, #ffd54f);
                box-shadow: 0 0 0 max(3px, 0.12em) var(--pmd-gold, #c8a02a);
            }
            .spoke.not-theirs,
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
                font-size: 1.8em;
                line-height: 1.1;
            }
            .name {
                font-size: 1em;
                line-height: 1.15;
                overflow-wrap: anywhere;
            }
            .spoke.empty .name {
                font-style: italic;
            }
            .picker {
                position: absolute;
                left: 50%;
                top: 50%;
                transform: translate(-50%, -50%);
                width: min(72vmin, 35em);
                max-height: min(64vmin, 32em);
                overflow-y: auto;
                box-sizing: border-box;
                padding: 0.75em;
                background: var(--pmd-panel-bg);
                border: max(2px, 0.08em) solid var(--pmd-info);
                border-radius: 0.75em;
                display: grid;
                grid-template-columns: repeat(auto-fill, minmax(7.4em, 1fr));
                gap: 0.45em;
                pointer-events: auto;
            }
            .picker-title {
                grid-column: 1 / -1;
                margin: 0 0 0.15em;
                font-size: 1.1em;
                line-height: 1.25;
                color: var(--pmd-gold-bright, #ffd54f);
                text-align: center;
            }
            .picker-hint {
                grid-column: 1 / -1;
                text-align: center;
            }
            .choice {
                /* 2.5.8 again: the picker is the surface a finger uses most. */
                min-height: 44px;
                padding: 0.3em;
                box-sizing: border-box;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                gap: 0.15em;
                border: max(2px, 0.08em) solid transparent;
                border-radius: 0.45em;
                color: white;
                cursor: pointer;
                text-align: center;
            }
            .choice.active {
                border-color: var(--pmd-gold-bright, #ffd54f);
                background: rgba(255, 255, 255, 0.12);
            }
            .hint {
                position: absolute;
                left: 50%;
                top: 50%;
                transform: translate(-50%, -50%);
                width: 38%;
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 0.45em;
                text-align: center;
            }
            .hint-text {
                margin: 0;
                font-size: 0.9em;
                line-height: 1.25;
                color: rgba(255, 255, 255, 0.78);
            }
            .arrange {
                pointer-events: auto;
                touch-action: manipulation;
                cursor: pointer;
                /* 2.5.8 */
                min-height: 44px;
                padding: 0.45em 1.1em;
                font: inherit;
                font-size: 1.1em;
                line-height: 1;
                color: white;
                background: var(--pmd-panel-bg);
                border: max(2px, 0.08em) solid var(--pmd-info);
                border-radius: 0.45em;
            }
            /* Armed state is a WORD change as well as a border (1.4.1). */
            .arrange.armed {
                border-color: var(--pmd-gold-bright, #ffd54f);
            }
        `,
    ],
})
export class EmoteWheelComponent {
    protected readonly emotes = inject(EmoteService);
    private readonly dialogService = inject(DialogService);
    private readonly sceneService = inject(SceneService);
    private readonly uiSfx = inject(UiSfxService);
    private readonly turnStore = inject(DungeonTurnStore);
    protected readonly inputDevice = inject(InputDeviceService);
    private readonly gamepad = inject(LibGamepadService);
    private readonly trans = inject(TranslationService);
    private readonly document = inject(DOCUMENT);
    private readonly destroyRef = inject(DestroyRef);
    private readonly dock = inject(HudDockService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

    protected readonly open = signal(false);
    /** Roving focus position — the `aria-activedescendant` target. */
    protected readonly cursor = signal(0);
    /** The full view the open wheel stands over, or null over a map. */
    protected readonly overView = signal<HudDockView | null>(null);
    /** Gives the pad and the arrow keys back to that view. */
    private releaseClaim: (() => void) | null = null;
    /**
     * The full view that lets the wheel open over it now, or null: it says
     * emotes are allowed, nothing else is open over it, and the chat there is
     * not being written in.
     */
    private readonly emoteView = computed(() => {
        const view = this.dock.view();
        if (!view?.emotes?.()) return null;
        return this.dialogService.fullViewCovered() || this.emotes.composing() ? null : view;
    });
    /** One play per hold, so a held key cannot machine-gun the party. */
    private played = false;

    /**
     * Armed to arrange: the next spoke chosen opens the picker instead of
     * playing. Exists for TOUCH, which has no modifier key to hide an
     * alternate action behind — a keyboard player just presses 'E'.
     */
    protected readonly arranging = signal(false);
    /** Arranging mode: which emote goes in the focused slot (§11.2). */
    protected readonly picking = signal(false);
    protected readonly pickCursor = signal(0);
    /** Human slot number for the picker's heading — slots are 1-indexed to a player. */
    protected readonly slotNumber = computed(() => String(this.cursor() + 1));

    protected readonly touch = this.inputDevice.isTouch;
    /** Opened by its button, not by a hold: nothing is let go of, so a play closes it. */
    private readonly latched = signal(false);
    /** Tap to play, tap outside to cancel: on touch, and for whatever pressed the button. */
    protected readonly tapMode = computed(() => this.touch() || this.latched());
    /**
     * The Emotes button, over a full view that allows the wheel now and rests
     * the chat as its icon. With the chat's panel up instead there is a
     * keyboard or a pad to hold.
     */
    protected readonly buttonShown = computed(() => {
        const view = this.dock.view();
        return !!view?.compact() && !!view.emotes?.() && this.emotes.enabled() && !this.emotes.composing();
    });
    private readonly wheelBox = viewChild<ElementRef<HTMLElement>>('wheelBox');
    private readonly pickerBox = viewChild<ElementRef<HTMLElement>>('pickerBox');

    /**
     * What the focused slot may be set to: everything owned, plus a
     * "leave it empty" row FIRST.
     *
     * Empty is a real choice and not an omission — eight slots and six
     * starters means a player who wants a three-spoke wheel has to be able
     * to say so, and "clear" hidden behind a modifier key is a thing nobody
     * finds.
     */
    protected readonly choices = computed<{ id: string; label: string; glyph: string }[]>(() => [
        { id: '', label: this.t('story.emote.wheel.clear'), glyph: '×' },
        ...this.emotes.ownedDefs().map(def => ({
            id: def.id,
            label: this.t(def.nameKey),
            glyph: def.glyph,
        })),
    ]);

    protected readonly hint = computed(() => {
        if (this.inputDevice.isTouch()) return this.t('story.emote.wheel.hintTouch');
        if (this.inputDevice.device() === 'gamepad') {
            return this.t(this.picking() ? 'story.emote.wheel.hintPickerPad' : 'story.emote.wheel.hintPad');
        }
        return this.t(this.picking() ? 'story.emote.wheel.hintPicker' : 'story.emote.wheel.hintKeys');
    });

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
            const name = def ? this.t(def.nameKey) : this.t('story.emote.wheel.empty', { n: String(index + 1) });
            // A face bought for another Pokémon keeps its place and says so.
            const locked = !!def && !this.emotes.canPlay(def.id);
            return {
                index,
                def,
                name,
                locked,
                label: locked
                    ? this.t('story.emote.wheel.notTheirs', { emote: name, species: this.emotes.speakerName() })
                    : name,
                glyph: locked ? '🔒' : (def?.glyph ?? '·'),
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
                    if (this.dock.view()?.takesPadButton?.(HOLD_BUTTON)) return;
                    if (e.type === 'down') this.tryOpen();
                    // Touch LATCHES: the on-screen pill is a tap, not a hold,
                    // so closing on release would shut the wheel before a
                    // finger could reach a spoke (the move wheel's lesson).
                    else if (!this.touch()) this.releaseHold();
                    return;
                }
                // Latched, A closes as it comes UP: the view under the wheel
                // polls the pad, and an A still down would be its press.
                if (e.type === 'up' && e.action === PAD.PLAY && this.latched() && this.played) this.close();
                if (e.type !== 'down' || !this.open()) return;
                if (this.picking()) {
                    if (e.action === PAD.NEXT) this.movePick(1);
                    else if (e.action === PAD.PREV) this.movePick(-1);
                    else if (e.action === PAD.PLAY) this.commitPick();
                    else if (e.action === PAD.CLOSE) this.picking.set(false);
                    return;
                }
                if (e.action === PAD.NEXT) this.move(1);
                else if (e.action === PAD.PREV) this.move(-1);
                else if (e.action === PAD.PLAY) this.playFocused();
                else if (e.action === PAD.CLOSE) this.close();
                else if (e.action === PAD.ARRANGE) this.openPicker();
            });

        // The stick picks a spoke by ANGLE rather than stepping — on a ring
        // of eight, pushing toward one and getting the next one over is the
        // difference between a wheel and a menu.
        this.gamepad
            .analog()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(a => {
                // The picker uses the d-pad; a held stick must not change
                // the destination slot behind it.
                if (!this.open() || this.picking()) return;
                const { x, y } = a.leftStick;
                const DEAD = 0.6;
                if (Math.hypot(x, y) < DEAD) return;
                const count = this.emotes.slotCount;
                const angle = Math.atan2(y, x) + Math.PI / 2;
                const slot = Math.round((angle / (Math.PI * 2)) * count);
                this.cursor.set(((slot % count) + count) % count);
            });

        // Opening moves focus into the ring so the arrow keys land on the
        // listbox, not on whatever had focus behind it (2.4.3). The picker
        // takes focus the same way, and hands it BACK to the ring when it
        // closes — focus must never be left on a removed element.
        effect(() => {
            const target = this.picking()
                ? this.pickerBox()?.nativeElement
                : this.open()
                  ? this.wheelBox()?.nativeElement
                  : null;
            if (target) untracked(() => target.focus());
        });

        // Over a full view the wheel stays only while that view allows it.
        effect(() => {
            if (this.disallowed()) untracked(() => this.close());
        });

        // Keep controller/keyboard selection visible in a scrollable collection.
        effect(() => {
            const picker = this.pickerBox()?.nativeElement;
            const index = this.pickCursor();
            picker?.querySelector<HTMLElement>(`#emote-pick-${index}`)
                ?.scrollIntoView?.({ block: 'nearest' });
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
        // No repeat: a hold is one press, and a repeat of it would open the
        // ring again under a player who had just canceled it.
        this.gamepad.registerAction(PAD.HOLD, { gamepad: { buttons: [HOLD_BUTTON] }, repeat: false });
        this.gamepad.registerAction(PAD.NEXT, {
            gamepad: { buttons: [LibGamepadButton.DPAD_RIGHT, LibGamepadButton.DPAD_DOWN] },
        });
        this.gamepad.registerAction(PAD.PREV, {
            gamepad: { buttons: [LibGamepadButton.DPAD_LEFT, LibGamepadButton.DPAD_UP] },
        });
        this.gamepad.registerAction(PAD.PLAY, { gamepad: { buttons: [LibGamepadButton.A] } });
        this.gamepad.registerAction(PAD.CLOSE, { gamepad: { buttons: [LibGamepadButton.B] } });
        this.gamepad.registerAction(PAD.ARRANGE, { gamepad: { buttons: [LibGamepadButton.X] } });
    }

    // ─── keyboard ───

    /** `V` anywhere opens the ring; everything else is handled on the box. */
    private readonly onDocumentKeyDown = (e: KeyboardEvent): void => {
        if (!isEmoteKey(e) || e.repeat) return;
        if (this.isTypingTarget(e.target)) return;
        this.tryOpen();
    };

    private readonly onDocumentKeyUp = (e: KeyboardEvent): void => {
        if (isEmoteKey(e) && this.open()) this.releaseHold();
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
        else if (key === 'Enter' || key === ' ' || key === 'Spacebar') {
            // A repeat is the press that opened the wheel from its button.
            if (!event.repeat) this.playFocused();
            if (this.latched() && this.played) this.close();
        } else if (key === 'Escape') this.close();
        // 'E' arranges the focused slot. Safe to take while the ring is
        // open: the wheel owns input, so the hub's own interact key is
        // already standing down.
        else if (key.toLowerCase() === 'e') this.openPicker();
        else return;
        // Only for keys we HANDLED: arrows must not also walk the player,
        // and Esc must not also open the town's Tab menu.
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
        if (this.arranging()) {
            this.arranging.set(false);
            this.openPicker();
            return;
        }
        this.play(spoke.index);
        // A tap has no release to close on, so it closes here.
        if (this.tapMode()) this.close();
    }

    /**
     * Arm (or disarm) the arrange gesture. On a keyboard this is the same
     * thing 'E' does in one step — the button exists so touch has a route
     * and so the gesture is DISCOVERABLE at all.
     */
    protected onArrange(event: PointerEvent): void {
        event.preventDefault();
        event.stopPropagation();
        if (this.tapMode()) {
            this.arranging.update(v => !v);
            this.playSound('menuSelect');
            return;
        }
        this.openPicker();
    }

    protected onBackdrop(event: PointerEvent): void {
        if (!this.tapMode()) return;
        event.preventDefault();
        event.stopPropagation();
        this.playSound('menuCancel');
        this.close();
    }

    /**
     * The wheel goes as the finger goes down, so the click that ends the tap
     * would land on whatever it uncovers: Let it go, at the pond. Canceling
     * the touch cancels that click (the move wheel's rule). Not in the
     * arrange list, which a finger scrolls, and which uncovers only the wheel.
     */
    protected onTouchStart(event: Event): void {
        if (!this.pickerBox()?.nativeElement.contains(event.target as Node)) event.preventDefault();
    }

    /**
     * The Emotes button. A step later, when the press's own dispatch is over:
     * the pad's A clicks the button and is the wheel's play too, so only then
     * can the A that is still down be told from the next one.
     */
    protected openFromButton(): void {
        queueMicrotask(() => {
            if (this.destroyRef.destroyed) return;
            this.gamepad.armConfirmGrace([PAD.PLAY], { graceMs: 0 });
            this.tryOpen(true);
        });
    }

    // ─── open / play / close ───

    /**
     * Open only where an emote makes sense and nothing else owns input: not
     * over a dialog (CDK traps focus there) unless it is a full view that
     * allows it (`emoteView`), not while the move wheel or ground menu is
     * up, and not on a pre-game scene — a ring over the title card is noise,
     * not an affordance.
     */
    private tryOpen(latched = false): void {
        if (this.open() || !this.emotes.enabled()) return;
        const view = this.emoteView();
        if (!view && this.dialogService.hasOpenDialogs()) return;
        if (this.turnStore.moveWheelOpen() || this.turnStore.groundMenuOpen() || this.turnStore.hudFocusActive()) return;
        const scene = this.sceneService.getCurrentScene()?.scene?.key;
        if (!scene || !WORLD_SCENES.includes(scene)) return;
        this.played = false;
        this.latched.set(latched);
        this.overView.set(view);
        if (view) {
            this.releaseClaim = this.dialogService.claimInput({
                element: this.host,
                cancel: () => this.close(),
                selfDriven: true,
            });
        }
        this.open.set(true);
        this.emotes.wheelOpen.set(true);
        // The leader or the town look may have changed since the scene began.
        void this.emotes.syncSpeaker();
        this.playSound('menuSelect');
    }

    /**
     * Releasing the hold plays what is focused — the fast path. It is never
     * the ONLY path: Enter does the same thing, so nothing here requires a
     * player to time a release (2.5.1).
     */
    private releaseHold(): void {
        if (!this.open() || this.latched()) return;
        // Arranging is not a hold gesture — letting go of V while the picker
        // is up must not fire whatever the ring happened to be pointing at,
        // and must not close the panel out from under the player either.
        if (this.picking()) return;
        if (!this.played) this.playFocused();
        this.close();
    }

    /**
     * Is the wheel over a full view that no longer allows it? Asked on every
     * play as well as by the effect, which has not run yet when the reel
     * starts and the key comes up in the same moment.
     */
    private disallowed(): boolean {
        const view = this.overView();
        return !!view && this.emoteView() !== view;
    }

    /**
     * Over a full view, focus leaving the wheel means the player went back
     * to the view (a click on Cast past the ring): the wheel goes, sends
     * nothing, and leaves focus where it was put.
     */
    protected onFocusOut(event: FocusEvent): void {
        const to = event.relatedTarget;
        if (this.overView() && to instanceof Node && !this.host.contains(to)) this.close(false);
    }

    private playFocused(): void {
        this.play(this.cursor());
    }

    private play(index: number): void {
        // One per hold: a held key must not machine-gun the party, and the
        // chat throttle would silently eat the repeats anyway.
        if (this.played || this.disallowed()) return;
        const spoke = this.spokes()[index];
        if (!spoke?.def) {
            this.playSound('menuCancel');
            return;
        }
        this.played = this.emotes.playSlot(index);
        this.playSound(this.played ? 'menuConfirm' : 'menuCancel');
    }

    // ─── arranging (doc 23 §11.2) ───

    private openPicker(): void {
        // Start on the row the slot already holds, so "what is in here?" is
        // answered by where the cursor lands rather than by reading.
        const current = this.emotes.slots()[this.cursor()];
        const index = this.choices().findIndex(c => c.id === (current ?? ''));
        this.pickCursor.set(index >= 0 ? index : 0);
        this.picking.set(true);
    }

    /** Public for the same reason `onKeyDown` is: the spec drives it. */
    onPickerKeyDown(event: KeyboardEvent): void {
        if (!this.picking()) return;
        const key = event.key;
        const count = this.choices().length;
        if (key === 'ArrowDown' || key === 'ArrowRight') {
            this.movePick(1);
        } else if (key === 'ArrowUp' || key === 'ArrowLeft') {
            this.movePick(-1);
        } else if (key === 'Home') this.pickCursor.set(0);
        else if (key === 'End') this.pickCursor.set(count - 1);
        else if (key === 'Enter' || key === ' ' || key === 'Spacebar') this.commitPick();
        else if (key === 'Escape') this.picking.set(false);
        else return;
        event.preventDefault();
        event.stopPropagation();
    }

    private movePick(delta: number): void {
        const count = this.choices().length;
        this.pickCursor.update(c => (c + delta + count) % count);
    }

    protected onChoice(event: PointerEvent, index: number): void {
        event.preventDefault();
        event.stopPropagation();
        this.pickCursor.set(index);
        this.commitPick();
    }

    private commitPick(): void {
        const choice = this.choices()[this.pickCursor()];
        if (!choice) return;
        void this.emotes.setSlot(this.cursor(), choice.id || null);
        this.picking.set(false);
        this.playSound('menuConfirm');
    }

    private close(returnFocus = true): void {
        const view = this.overView();
        this.overView.set(null);
        this.releaseClaim?.();
        this.releaseClaim = null;
        this.picking.set(false);
        this.arranging.set(false);
        this.latched.set(false);
        // No early return on !open(): capture is cleared unconditionally, so
        // a stray release can never leave the walker standing down forever.
        this.open.set(false);
        this.emotes.wheelOpen.set(false);
        if (view) this.handBack(view, returnFocus);
    }

    /**
     * The full view gets its input back. A B or a d-pad press made in the
     * wheel and still held is not the view's: B would leave it, and the d-pad
     * would walk its buttons. Focus goes to the view unless something else
     * has taken it, or the view has gone.
     */
    private handBack(view: HudDockView, returnFocus: boolean): void {
        this.dialogService.ignoreHeldCancel();
        this.dialogService.ignoreHeldDirections();
        if (!returnFocus || this.dock.view() !== view) return;
        const active = this.document.activeElement;
        if (!active || active === this.document.body || this.host.contains(active)) view.focusBack();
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

    /** Through `UiSfxService`: never throws, and a blip the boot gave up on is loaded again. */
    private playSound(type: 'menuSelect' | 'menuConfirm' | 'menuCancel'): void {
        this.uiSfx.play(type, { volume: UI_SFX_VOLUME.menuNav });
    }
}
