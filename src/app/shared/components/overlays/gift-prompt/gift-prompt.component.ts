import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LibGameButtonDirective, LibGamepadButton, LibGamepadInputDevice, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { GiftService } from '../../../../core/services/grant/gift.service';
import { InputDeviceService, padGlyph } from '../../../../core/services/input/input-device.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { Scenes } from '../../../enums/scenes';
import { GiftsDialogComponent, type GiftsDialogData } from '../../dialog/gifts-dialog/gifts-dialog.component';

/** The prompt's pad actions, namespaced. */
const PAD = {
    OPEN: 'pmdGiftPromptOpen',
    DISMISS: 'pmdGiftPromptDismiss',
} as const;

/**
 * X opens, B dismisses. On the main menu A confirms the option under the
 * cursor and B, the menu's Back, has nothing to go back to (the menu is one
 * level deep), so B's "no" is free for this. Y is the connection banner's.
 */
export const GIFT_PROMPT_PAD_BUTTONS = { open: LibGamepadButton.X, dismiss: LibGamepadButton.B } as const;

/**
 * "You have a gift waiting" (#3380 follow-up): the main menu's word that the
 * mailbox holds a pending gift, read once a session by
 * `GiftService.promptOnMenu`. Open shows the gifts in the existing dialog;
 * Dismiss hides it for the session. The gift stays pending either way until
 * the player answers it in the dialog.
 *
 * Why it is not inside the menu: the menu's options and description are a
 * design-space column whose fit is arithmetic (`ui-scale.config.spec.ts`
 * holds a full option row above the description on a portrait phone), and a
 * third panel in it would take that row away. So it sits where the app's
 * other notices do, as a sibling of the canvas, and is up only while the
 * main menu is. Top right: the menu is top left, the connection banner top
 * centre, the update prompt bottom left.
 *
 * Every control is a real button, so Tab, Enter and Space and touch reach
 * them as they reach anything. A pad cannot Tab: X opens and B dismisses,
 * shown on the buttons while a pad is in use, and only with no dialog up.
 * A press acts on release, and only if it went down here too, so the B that
 * closed a dialog never dismisses the prompt under it.
 *
 * The live region is always in the DOM and the prompt is inserted into it,
 * so a screen reader announces it once as it appears, where a region that
 * arrives with its text is often not announced at all. The prompt itself is
 * a region named by its line.
 *
 * Screen space: one font size off `--ui-magnification` on the host, `em` for
 * every other length, real px only for the screen-edge margins (with their
 * safe-area insets) and the 24px tap floor. An explicit line-height.
 */
@Component({
    selector: 'app-gift-prompt',
    standalone: true,
    imports: [LibGameButtonDirective],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="live" role="status">
            @if (kind(); as kind) {
            <section class="prompt" aria-labelledby="gift-prompt-line" (focusin)="noteReturn($event)">
                <p class="line" id="gift-prompt-line">{{ t(kind === 'message' ? 'story.gift.prompt.message' : 'story.gift.prompt.gift') }}</p>
                <div class="actions">
                    <button type="button" libGameBtn class="action open" (click)="open()">
                        @if (padHints()) {<span class="glyph" aria-hidden="true">{{ openGlyph }}</span>}
                        {{ t('story.gift.prompt.open') }}
                    </button>
                    <button type="button" libGameBtn variant="secondary" class="action dismiss" (click)="dismiss()">
                        @if (padHints()) {<span class="glyph" aria-hidden="true">{{ dismissGlyph }}</span>}
                        {{ t('story.gift.prompt.dismiss') }}
                    </button>
                </div>
            </section>
            }
        </div>
    `,
    styles: [
        `
            :host {
                font-size: max(12px, calc(12px * var(--ui-magnification, 3)));
            }

            .prompt {
                position: fixed;
                top: max(12px, env(safe-area-inset-top));
                right: max(12px, env(safe-area-inset-right));
                z-index: 70;
                box-sizing: border-box;
                max-width: min(24em, 92vw);
                padding: 0.85em 1em;
                /* The rejoin banner's panel (WCAG 1.4.11 for the edge). */
                border: max(1px, 0.08em) solid rgba(255, 255, 255, 0.5);
                border-radius: 0.5em;
                background: var(--hud-panel-bg, rgba(12, 14, 24, 0.92));
                color: #fff;
                line-height: 1.2;
                /* Only its two buttons take clicks: the painting under it is
                   the menu's backdrop, not something to block. */
                pointer-events: none;
            }

            .line {
                margin: 0 0 0.65em;
                font-size: 1.15em;
                color: var(--pmd-gold);
            }

            .actions {
                display: flex;
                flex-wrap: wrap;
                gap: 0.65em;
            }

            .action {
                pointer-events: auto;
                font-size: 1em;
                /* A tap target, not only a click one (WCAG 2.5.8). */
                min-height: 24px;
            }

            .glyph {
                margin-right: 0.35em;
                color: var(--pmd-gold);
            }
        `,
    ],
})
export class GiftPromptComponent {
    private readonly gifts = inject(GiftService);
    private readonly scenes = inject(SceneService);
    private readonly dialogs = inject(DialogService);
    private readonly trans = inject(TranslationService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly gamepad = inject(LibGamepadService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

    protected readonly openGlyph = padGlyph(GIFT_PROMPT_PAD_BUTTONS.open);
    protected readonly dismissGlyph = padGlyph(GIFT_PROMPT_PAD_BUTTONS.dismiss);

    /** What the prompt says, while it is up: on the main menu, with a gift waiting. */
    protected readonly kind = computed(() =>
        this.scenes.currentScene()?.scene.key === Scenes.MainMenu ? this.gifts.menuPromptKind() : null,
    );

    /** Where focus came from when it entered the prompt, to hand it back on Dismiss. */
    private returnFocus: HTMLElement | null = null;

    /** The pad action whose press went down while the prompt could take it. */
    private armed: string | null = null;

    constructor() {
        this.gamepad.registerAction(PAD.OPEN, { gamepad: { buttons: [GIFT_PROMPT_PAD_BUTTONS.open] } });
        this.gamepad.registerAction(PAD.DISMISS, { gamepad: { buttons: [GIFT_PROMPT_PAD_BUTTONS.dismiss] } });
        const destroyRef = inject(DestroyRef);
        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(destroyRef))
            .subscribe(event => {
                if (event.device === LibGamepadInputDevice.KEYBOARD) return;
                if (event.action !== PAD.OPEN && event.action !== PAD.DISMISS) return;
                if (event.type === 'down') {
                    // A held button repeats `down`; only the first arms it.
                    if (this.armed === null && this.padReaches()) this.armed = event.action;
                    return;
                }
                const armed = this.armed === event.action;
                if (armed) this.armed = null;
                if (!armed || !this.padReaches()) return;
                if (event.action === PAD.OPEN) this.open();
                else this.dismiss();
            });
        destroyRef.onDestroy(() => {
            this.gamepad.unregisterAction(PAD.OPEN);
            this.gamepad.unregisterAction(PAD.DISMISS);
        });
    }

    /** Pad glyphs on the buttons, while a pad is what the player is holding. */
    protected padHints(): boolean {
        return this.inputDevice.device() === 'gamepad';
    }

    protected t(key: string): string {
        return String(this.trans.instant(key));
    }

    protected noteReturn(event: FocusEvent): void {
        const from = event.relatedTarget;
        if (from instanceof HTMLElement && !this.host.nativeElement.contains(from)) this.returnFocus = from;
    }

    /**
     * The gifts it named, in the dialog the square opens for an arrival: the
     * same cards, first focus on Close. When it closes the menu takes focus
     * back itself (its keyboard comes back on with the last dialog gone).
     */
    protected open(): void {
        const gifts = this.gifts.takeMenuPrompt();
        this.returnFocus = null;
        if (gifts.length === 0) return;
        this.dialogs.open<GiftsDialogComponent, GiftsDialogData, void>(GiftsDialogComponent, {
            data: { mode: 'arrival', gifts },
            restoreFocus: false,
        });
    }

    protected dismiss(): void {
        const hadFocus = this.host.nativeElement.contains(document.activeElement);
        const back = this.returnFocus;
        this.returnFocus = null;
        this.gifts.dismissMenuPrompt();
        // The button that had focus is gone with the prompt: hand focus back
        // to where it came from (the menu's option) rather than to the page.
        if (hadFocus && back?.isConnected) back.focus();
    }

    /** The prompt is up and no dialog owns the pad. */
    private padReaches(): boolean {
        return this.kind() !== null && !this.dialogs.hasOpenDialogs();
    }
}
