import { ChangeDetectionStrategy, Component, booleanAttribute, computed, inject, input } from '@angular/core';
import { LibGameGlyphComponent } from '@singularity/ngx-ui';

import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { InputDeviceService, TOUCH_DECK_FAMILY, boundPromptLabel } from '../../../../core/services/input/input-device.service';
import { provideWorldPromptGlyphDevice } from '../../../../core/services/input/input-glyph-device';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { PmdSpeechBubbleComponent } from '../../../../shared/components/speech-bubble/pmd-speech-bubble.component';
import { BALANCE } from '../../../../shared/config/balance.config';
import { INPUT_ACTIONS, type InputAction } from '../../../../shared/config/input-bindings.config';

/**
 * What a 3D view hangs over a thing: the walk-up prompt (gold, with the key
 * to press), a friend-plot sign's words (a small sign, in the 2D road's
 * `PMD_INFO`) or the name of the piece the editor's cursor is on (white).
 */
export type View3dLabelKind = 'prompt' | 'sign' | 'name';

/**
 * The 3D views' one label (owner 2026-11-20, a 1440p monitor: "the interact
 * UI '[E] Your Door' and all similar are really ugly looking. They need to
 * match the higher quality of our game UI hud now. Same issue for the For
 * sale: plot 3/2/1 tooltip signs."). The camp yard and the home room both
 * mount it for every prompt, sign and name chip, so the two cannot drift
 * apart again.
 *
 * - **Look.** A prompt or a name is the game's one speech bubble
 *   (`app-pmd-speech-bubble`, dark: the HUD panel's fill and frame line),
 *   box and tail one outline pointing down at what it names, with no border
 *   across the tail (owner playtest 2026-11-29, the room's seat prompt),
 *   and the game font with an explicit line-height. A sign is a board on a
 *   post. The 2D maps'
 *   prompt is the design it follows: gold game-font words with a dark edge.
 * - **The key.** A prompt's words come in as the 2D prompt wrote them
 *   (`[E] Your Door`, `InputDeviceService.boundPrompt`); the bracket is cut
 *   off (`boundPromptLabel`) and the key is drawn as ngx-ui's
 *   `lib-game-glyph` instead: a key cap on keys and mouse, the pad's own
 *   button on a pad, always for the device the player used last
 *   (`provideWorldPromptGlyphDevice`). On touch it is the touch deck's button
 *   for the action, lettered as the deck letters it (`TOUCH_DECK_FAMILY`),
 *   since the label is not itself something to tap (operator 2026-11-23:
 *   a phone's camp said "[E] To Pokémon Square"). The action is
 *   `HOME_INTERACT` unless the view says otherwise, the one every walk-up
 *   prompt on the plot is bound to (`PlotScene.interactionPrompt`).
 * - **Size.** A canvas sibling in screen space (`ui-scale.config.ts`):
 *   ONE magnified font size on the host, `12px × --ui-magnification` (which
 *   carries the player's text size), never under the HUD dock's text floor
 *   nor `BALANCE.canvasTextMinCssPx` × that text size, the floor every
 *   canvas label a player reads keeps. Every other length is in `em` off it.
 *   Inside the editor's zoomed full view (`inPane`) the same size is divided
 *   by the zoom, so it lands on screen the same either way.
 * - **Where.** The host is placed by the view (`x`, `y`, canvas px of the
 *   point it hangs from) and hangs UP from it. Keeping it off the walker is
 *   the view's (`promptChipFootY`, `labelFootY`), and so is the distance
 *   fade (`fade`, 0-1, `signLabelFade`).
 * - **Motion.** It fades in as it comes and eases its distance fade, both
 *   opacity only; with reduced motion (the game's setting, which starts from
 *   the OS's) neither moves.
 * - **Assistive tech.** `aria-hidden`: each is a visual twin of words the
 *   canvas's name or the docked editor already says.
 */
@Component({
    selector: 'app-view-3d-label',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameGlyphComponent, PmdSpeechBubbleComponent],
    // The glyph follows InputDeviceService (touch draws none, or the key
    // while the touch buttons are hidden by their shortcut), in a spec too.
    providers: [provideWorldPromptGlyphDevice()],
    host: {
        'aria-hidden': 'true',
        '[attr.data-kind]': 'kind()',
        '[class.in-pane]': 'inPane()',
        '[class.still]': 'ui.reduceMotion()',
        '[style.left.px]': 'x()',
        '[style.top.px]': 'y()',
        '[style.opacity]': 'fade() < 1 ? fade() : null',
        '[style.--view3d-label-floor]': 'floor()',
    },
    template: `
        @if (kind() === 'sign') {
            <span class="panel"><span class="words">{{ words() }}</span></span>
            <span class="post"></span>
        } @else {
            <app-pmd-speech-bubble class="panel" tone="dark">
                @if (kind() === 'prompt') {
                    @if (device.promptDevice() === 'touch') {
                        <lib-game-glyph class="key" data-touch decorative [button]="buttons()[0]" [family]="deckFamily" />
                    } @else {
                        <lib-game-glyph class="key" decorative [keys]="keys()" [buttons]="buttons()" />
                    }
                }
                <span class="words">{{ words() }}</span>
            </app-pmd-speech-bubble>
        }
    `,
    styles: [`
        /* A canvas sibling (ui-scale.config.ts, screen space): one magnified
           font size here, em for every other length. */
        :host {
            position: absolute;
            display: flex;
            flex-direction: column;
            align-items: center;
            transform: translate(-50%, -100%);
            pointer-events: none;
            white-space: nowrap;
            font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
            font-size: max(var(--view3d-label-floor, 14px), var(--pmd-hud-text-floor, 12px), calc(12px * var(--ui-magnification, 3)));
            line-height: 1.2;
            transition: opacity 180ms ease-out;
            animation: view3d-label-in 180ms ease-out;
        }
        /* In the editor's zoomed full view: the same on-screen size, through the zoom's inverse. */
        :host(.in-pane) {
            font-size: calc(max(var(--view3d-label-floor, 14px), var(--pmd-hud-text-floor, 12px), calc(12px * var(--ui-magnification, 3))) * var(--ui-dialog-zoom-inv, 0.3333));
        }
        :host(.still) { transition: none; animation: none; }
        @keyframes view3d-label-in { from { opacity: 0; } }

        .panel {
            display: inline-flex;
            align-items: center;
            gap: 0.4em;
            box-sizing: border-box;
            padding: 0.28em 0.6em;
            color: var(--pmd-gold);
            text-shadow: var(--hud-text-shadow);
            --pmd-bubble-shadow: drop-shadow(0 0.12em 0.25em rgba(0, 0, 0, 0.45));
        }
        .words { display: block; }

        /* A slot's sign: a little board on a post, square-cornered, lettered
           as the 2D road letters it (PMD_INFO), with a rail of that color.
           A sign, not a speech bubble: its post stands under the board. */
        :host([data-kind='sign']) .panel {
            background: var(--pmd-panel-bg);
            border: var(--hud-panel-border);
            border-top: 0.16em solid var(--pmd-info);
            border-radius: 0.15em;
            box-shadow: 0 0.12em 0.5em rgba(0, 0, 0, 0.45);
            color: var(--pmd-info);
        }
        .post {
            width: 0.18em;
            height: 0.4em;
            background: var(--pmd-panel-bg);
        }

        /* A piece's name in the editor: plain white words. */
        :host([data-kind='name']) .panel { color: #fff; }

        @media (forced-colors: active) {
            :host([data-kind='sign']) .panel { border-color: CanvasText; }
            .post { display: none; }
        }
    `],
})
export class View3dLabelComponent {
    protected readonly ui = inject(UiSettingsService);
    protected readonly device = inject(InputDeviceService);
    private readonly bindings = inject(InputBindingsService);
    protected readonly deckFamily = TOUCH_DECK_FAMILY;

    /** Which label this is; only a prompt draws a key. */
    readonly kind = input<View3dLabelKind>('prompt');
    /** The words. A prompt's may carry its binding (`[E] Your Door`); the bracket is dropped for the glyph. */
    readonly text = input.required<string>();
    /** Canvas px of the point it hangs from (its tail's tip). */
    readonly x = input.required<number>();
    readonly y = input.required<number>();
    /** How much of it shows, 0-1: the view's distance fade. */
    readonly fade = input(1);
    /** The action whose key a prompt draws. */
    readonly action = input<InputAction>(INPUT_ACTIONS.HOME_INTERACT);
    /** Mounted inside the editor's zoomed full view rather than beside the canvas. */
    readonly inPane = input(false, { transform: booleanAttribute });

    protected readonly words = computed(() => (this.kind() === 'prompt' ? boundPromptLabel(this.text()) : this.text()));

    protected readonly keys = computed(() => {
        this.bindings.bindings();
        return this.bindings.keysFor(this.action());
    });

    protected readonly buttons = computed(() => {
        this.bindings.bindings();
        return this.bindings.buttonsFor(this.action());
    });

    /** The canvas-label floor, times the player's text size, for the host's `max()`. */
    protected readonly floor = computed(() => `${BALANCE.canvasTextMinCssPx * this.ui.scale()}px`);
}
