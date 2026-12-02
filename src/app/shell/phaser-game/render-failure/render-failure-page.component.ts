import { DOCUMENT } from '@angular/common';
import type { ElementRef } from '@angular/core';
import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    afterNextRender,
    computed,
    inject,
    input,
    output,
    viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Platform } from '@angular/cdk/platform';
import { TranslatePipe } from '@ngx-translate/core';
import { LibGameButtonDirective, LibGamepadButton, LibGamepadInputDevice, LibGamepadService } from '@singularity/ngx-ui';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import {
    detectGraphicsBrowser,
    graphicsNoticeKeys,
    type GraphicsBrowser,
} from '../../../shared/lib/rendering/graphics-advice';
import type { RenderFailureReason } from '../webgl-support';

/** The page's pad actions, namespaced. */
const PAD = { RETRY: 'pmdRenderFailureRetry', CANVAS: 'pmdRenderFailureCanvas' } as const;

/** A for Try again, X for the simple graphics: nothing else is on screen to want them. */
export const RENDER_FAILURE_PAD_BUTTONS = { retry: LibGamepadButton.A, canvas: LibGamepadButton.X } as const;

const STEP = {
    firefoxFingerprinting: 'render_failure.steps.firefoxFingerprinting',
    privacy: 'render_failure.steps.privacy',
    otherBrowser: 'render_failure.steps.otherBrowser',
} as const;

/**
 * The things to try, as i18n keys, for this browser and this failure. The
 * acceleration steps are the graphics notice's own (`graphics-advice.ts`),
 * so a browser gets the same directions in both places. A blocked upload is
 * a privacy setting first: Firefox's fingerprinting protection by name,
 * any other browser's in general. Every browser but iOS's (all of them are
 * Safari underneath) ends with "try another browser".
 */
export function renderFailureSteps(browser: GraphicsBrowser, reason: RenderFailureReason): string[] {
    const acceleration = graphicsNoticeKeys({ browser, software: true }).steps;
    const privacy = browser === 'firefox' ? STEP.firefoxFingerprinting : STEP.privacy;
    const steps =
        reason === 'blocked'
            ? [privacy, ...acceleration]
            : [...acceleration, ...(browser === 'firefox' ? [STEP.firefoxFingerprinting] : [])];
    if (browser !== 'ios') steps.push(STEP.otherBrowser);
    return steps;
}

/**
 * The page a player gets instead of the game when this browser cannot draw
 * it with WebGL (`webgl-support.ts`): what is wrong in one sentence, the
 * things to try for their own browser, Try again (a reload: turning on
 * acceleration or a setting takes one anyway), and the game on Phaser's
 * Canvas renderer, without lighting and some effects, for a player who
 * cannot change any of that.
 *
 * Plain on purpose: it renders with no Phaser, no HUD overlay and maybe no
 * game font, from text in the language packs. The message is an alert, so a
 * screen reader reads it out; Try again takes focus so Enter or Space acts at
 * once, and a pad reaches the two buttons through A and X.
 *
 * Screen space, a canvas sibling: ONE font size magnified off
 * `--ui-magnification` on the host and every other length in em
 * (ui-scale.config.ts), an explicit unitless line-height, and it scrolls
 * when a small screen cannot hold the list. `--pmd-z-render-failure` puts it
 * over every canvas sibling and under the boot notice and every dialog.
 */
@Component({
    selector: 'app-render-failure-page',
    standalone: true,
    imports: [LibGameButtonDirective, TranslatePipe],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <section class="page" role="alert" aria-labelledby="render-failure-title" data-nosnippet [attr.data-reason]="reason()">
            <div class="panel">
                <h1 id="render-failure-title" class="title">{{ 'render_failure.title' | translate }}</h1>
                <p class="body">{{ body() | translate }}</p>
                <p class="how">{{ 'title.graphics.dialog.howToFix' | translate }}</p>
                <ul class="steps">
                    @for (step of steps(); track step) {
                    <li>{{ step | translate }}</li>
                    }
                </ul>
                <div class="actions">
                    <button #retryButton type="button" libGameBtn class="action" (click)="retry.emit()">
                        @if (padHints()) {<span class="glyph" aria-hidden="true">{{ retryGlyph() }}</span>}
                        {{ 'render_failure.retry' | translate }}
                    </button>
                    <button type="button" libGameBtn variant="secondary" class="action" (click)="playCanvas.emit()">
                        @if (padHints()) {<span class="glyph" aria-hidden="true">{{ canvasGlyph() }}</span>}
                        {{ 'render_failure.canvas' | translate }}
                    </button>
                </div>
                <p class="note">{{ 'render_failure.canvasNote' | translate }}</p>
            </div>
        </section>
    `,
    styles: [
        `
            :host {
                font-size: max(12px, calc(12px * var(--ui-magnification, 3)));
            }

            .page {
                position: fixed;
                inset: 0;
                z-index: var(--pmd-z-render-failure);
                box-sizing: border-box;
                display: flex;
                align-items: safe center;
                justify-content: center;
                overflow-y: auto;
                padding: max(16px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right))
                    max(16px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
                background: #000;
                color: #fff;
                /* The system's own face: the game font may never have loaded on a page like this. */
                font-family: system-ui, sans-serif;
                /* UI_FALLBACK_LINE_HEIGHT: the game font may not be loaded, and the Japanese lines are the fallback face's. */
                line-height: 1.2;
            }

            .panel {
                box-sizing: border-box;
                width: min(46em, 100%);
                padding: 1.25em 1.5em;
                /* The boot notice's panel: white at 0.5 over --pmd-panel-bg is 5.2:1 for the edge (WCAG 1.4.11). */
                border: max(1px, 0.08em) solid rgba(255, 255, 255, 0.5);
                border-radius: 0.5em;
                background: var(--pmd-panel-bg);
            }

            .title {
                margin: 0 0 0.6em;
                font-size: 1.5em;
                color: var(--pmd-warn);
            }

            .body,
            .how,
            .note {
                margin: 0 0 0.6em;
                font-size: 1.1em;
            }

            .how {
                color: var(--pmd-gold);
            }

            .steps {
                margin: 0 0 1em;
                padding-left: 1.4em;
                font-size: 1em;
            }

            .steps li + li {
                margin-top: 0.45em;
            }

            .actions {
                display: flex;
                flex-wrap: wrap;
                gap: 0.85em;
                margin-bottom: 0.85em;
            }

            .action {
                flex: 0 0 auto;
                font-size: 1.1em;
                /* A tap target, not only a click one (WCAG 2.5.8). */
                min-height: 44px;
            }

            .note {
                margin: 0;
                font-size: 0.95em;
                opacity: 0.85;
            }

            .glyph {
                margin-right: 0.35em;
                color: var(--pmd-gold);
            }
        `,
    ],
})
export class RenderFailurePageComponent {
    readonly reason = input.required<RenderFailureReason>();
    /** Try again: the host reloads the page. */
    readonly retry = output();
    /** Play on Phaser's Canvas renderer. */
    readonly playCanvas = output();

    private readonly platform = inject(Platform);
    private readonly document = inject(DOCUMENT);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly gamepad = inject(LibGamepadService);
    private readonly retryButton = viewChild<ElementRef<HTMLButtonElement>>('retryButton');

    private readonly browser = detectGraphicsBrowser(this.platform, {
        userAgent: this.document.defaultView?.navigator.userAgent ?? '',
        maxTouchPoints: this.document.defaultView?.navigator.maxTouchPoints ?? 0,
    });

    protected readonly body = computed(() =>
        this.reason() === 'blocked' ? 'render_failure.bodyBlocked' : 'render_failure.bodyNoWebgl',
    );
    protected readonly steps = computed(() => renderFailureSteps(this.browser, this.reason()));
    protected readonly retryGlyph = computed(() => this.inputDevice.padGlyph(RENDER_FAILURE_PAD_BUTTONS.retry));
    protected readonly canvasGlyph = computed(() => this.inputDevice.padGlyph(RENDER_FAILURE_PAD_BUTTONS.canvas));

    constructor() {
        afterNextRender(() => this.retryButton()?.nativeElement.focus());
        this.gamepad.registerAction(PAD.RETRY, { gamepad: { buttons: [RENDER_FAILURE_PAD_BUTTONS.retry] } });
        this.gamepad.registerAction(PAD.CANVAS, { gamepad: { buttons: [RENDER_FAILURE_PAD_BUTTONS.canvas] } });
        const destroyRef = inject(DestroyRef);
        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(destroyRef))
            .subscribe(event => {
                // On release, once per press: a held button repeats `down`.
                if (event.type !== 'up' || event.device === LibGamepadInputDevice.KEYBOARD) return;
                if (event.action === PAD.RETRY) this.retry.emit();
                else if (event.action === PAD.CANVAS) this.playCanvas.emit();
            });
        destroyRef.onDestroy(() => {
            this.gamepad.unregisterAction(PAD.RETRY);
            this.gamepad.unregisterAction(PAD.CANVAS);
        });
    }

    /** Pad glyphs on the buttons, while a pad is what the player is holding. */
    protected padHints(): boolean {
        return this.inputDevice.device() === 'gamepad';
    }
}
