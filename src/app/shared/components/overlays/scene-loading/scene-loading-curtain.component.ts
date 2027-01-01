import { ChangeDetectionStrategy, Component, computed, DestroyRef, ElementRef, inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { CdkTrapFocus } from '@angular/cdk/a11y';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LibGameButtonDirective, LibGamepadButton, LibGamepadService, LibProgressBarComponent } from '@singularity/ngx-ui';
import {
    SceneLoadingService,
    type LoadingText,
} from '../../../../core/services/scene/scene-loading.service';
import { RegionIconComponent } from '../../region-icon/region-icon.component';
import { BALANCE } from '../../../config/balance.config';
import { resolveStartLanguage } from '../../../config/language.config';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { pageBootText, type BootNoticeRow } from '../../../../core/boot/boot-notice-text';
import { injectText } from '../../../../core/services/i18n/inject-text';

const PAD = {
    select: 'loadingCurtainSelect',
    left: 'loadingCurtainLeft',
    right: 'loadingCurtainRight',
} as const;

/**
 * The card's lines when no language pack came: the boot notice's, which the
 * page carries inline. Main menu has no such row, so that button is left out.
 */
const WITHOUT_PACK: Readonly<Record<string, BootNoticeRow>> = {
    'story.loading.retry': 'retry',
    'story.loading.reload': 'reload',
    'story.loading.progress': 'step_download',
    'story.loading.status.loading': 'step_download',
    'story.loading.status.slow': 'slow',
    'story.loading.status.offline': 'slow',
    'story.loading.status.stalled': 'stuck',
    'story.loading.status.stopped': 'stuck',
};

/**
 * The loading curtain (doc 66, concept A, owner 2026-10-28): black over
 * the whole game while a scene stages (faded on over a room left by a
 * door), with the place's title card, and after half a second a status
 * line and a progress bar. A build that throws offers Try again and the
 * way out (Main menu, or the opener's own `exitLabel`), which take the
 * keyboard (Tab, Enter / Space), the pad (D-pad left and right, A) and a
 * click alike. A Phaser loop that stopped under the card (the shell's
 * `game-loop-watch.ts`) offers Reload alone: Try again and the way out are
 * scene handoffs, and a stopped loop would never run them.
 *
 * Focus (doc 66 §2, "Input"): a curtain that is only loading takes none and
 * leaves it where it was, because a scene ready under it keeps its input
 * (§6). When the stall's buttons appear, `cdkTrapFocus` with auto-capture
 * puts focus on the first of them, holds Tab and Shift+Tab inside the pair
 * while they are up, and hands focus back to whatever had it once they go
 * (Try again, Main menu, or the time limit lifting the curtain). The ring is
 * `libGameBtn`'s own gold `:focus` ring, on black.
 *
 * Design space, mounted last in the overlay wrapper so it covers every HUD
 * the incoming scene has already mounted. State is `SceneLoadingService`'s.
 *
 * The title card is always `aria-hidden`: a dungeon floor's card is
 * announced by the message log (FLOOR_CARD), and a town place is read from
 * the status region, the one live region here, which names it in a
 * screen-reader-only prefix. On screen the place shows once, on the card;
 * the status line under it says only "Loading…" (owner playtest
 * 2026-11-04: "West Camp" over "West Camp. Loading…" read twice).
 *
 * The card's words are in the game's face, stated here: nothing above the
 * curtain sets a font, so it drew in the browser's serif (hub UI audit
 * 2026-11-06). On a lift they go first, in the opening share of the fade
 * (`BALANCE.sceneLoading.cardLiftShare`), so the place's name is gone before the scene shows
 * through rather than hanging over it and its HUD.
 *
 * With no language pack at all (the quiz waits under this card for one,
 * PMD-ONLINE-HZ) its lines are the boot notice's (`WITHOUT_PACK`).
 */
@Component({
    selector: 'app-scene-loading-curtain',
    standalone: true,
    imports: [CdkTrapFocus, LibGameButtonDirective, LibProgressBarComponent, RegionIconComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (loading.curtain(); as curtain) {
            <div class="curtain" data-nosnippet
                [attr.lang]="withoutPack() ? startLanguage : null"
                [class.covering]="curtain.coverMs > 0"
                [class.revealing]="curtain.revealing"
                (animationend)="coverEnded($event, curtain.visit)"
                [style.--curtain-cover-ms]="curtain.coverMs + 'ms'"
                [style.--curtain-fade-ms]="curtain.fadeMs + 'ms'"
                [style.--curtain-card-lift-ms]="curtain.fadeMs * cardLiftShare + 'ms'">
                @if (title(); as text) {
                    <div class="card" aria-hidden="true">
                        @if (text.regionId) {
                            <!-- Decorative: the place's name is under it (doc 69 R4) -->
                            <app-region-icon class="region" [region]="text.regionId" [size]="48" />
                        }
                        <span class="place">{{ text.place }}</span>
                        @if (text.detail) {
                            <span class="detail">{{ text.detail }}</span>
                        }
                    </div>
                }
                <div class="status" role="status">
                    @if (statusText(); as line) {
                        <p class="line">
                            @if (spokenPlace(); as place) {
                                <span class="sr-only">{{ place }}. </span>
                            }
                            {{ line }}
                        </p>
                    }
                    @if (showBar()) {
                        <lib-progress-bar class="bar" mode="determinate"
                            [value]="percent()"
                            [ariaLabel]="t('story.loading.progress')" />
                    }
                </div>
                @if (curtain.stalled && !curtain.revealing && (curtain.canRetry || curtain.canExit || curtain.canReload)) {
                    <div class="actions" cdkTrapFocus [cdkTrapFocusAutoCapture]="true">
                        @if (curtain.canReload) {
                            <button type="button" libGameBtn variant="secondary"
                                (click)="loading.reload()">{{ t('story.loading.reload') }}</button>
                        } @else {
                            @if (curtain.canRetry) {
                                <button type="button" libGameBtn variant="secondary"
                                    (click)="loading.retry()">{{ t('story.loading.retry') }}</button>
                            }
                            @if (curtain.canExit && !(curtain.canRetry && withoutPack())) {
                                <button type="button" libGameBtn variant="secondary"
                                    (click)="loading.exit()">{{ exitText() }}</button>
                            }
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
                position: absolute;
                inset: 0;
                pointer-events: none;
            }

            .curtain {
                position: absolute;
                inset: 0;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                gap: 24px;
                padding: 24px;
                background: #000;
                /* Never in the way: a scene ready under the curtain keeps its
                   clicks (the revert of #1172). Only the stall's buttons
                   take the pointer. */
                pointer-events: none;
                text-align: center;
                opacity: 1;
                font-family: var(--ui-font-family);
            }

            /* A door: the room being left fades out under it. Declared
               before the lift so a lifting curtain takes the lift's fade. */
            .curtain.covering {
                animation: curtain-cover var(--curtain-cover-ms) ease-in both;
            }

            .curtain.revealing {
                animation: curtain-lift var(--curtain-fade-ms) ease-out forwards;
            }

            /* The words leave first: gone by the time the black has lifted
               a third, so no name hangs over the scene coming up. */
            .curtain.revealing .card,
            .curtain.revealing .status {
                animation: curtain-lift var(--curtain-card-lift-ms) ease-in forwards;
            }

            .card {
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 10px;
            }

            .card > span {
                color: #fff;
                line-height: 1;
                max-width: 100%;
                overflow-wrap: anywhere;
            }

            .place {
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .detail {
                font-size: calc(22px * var(--ui-font-scale, 1));
                color: var(--pmd-gold-bright);
            }

            /* A fixed box under the title, so the card does not move when
               the status line appears half a second in. */
            .status {
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 12px;
                min-height: calc(12px * var(--ui-font-scale, 1) + 32px);
            }

            .line {
                margin: 0;
                color: #fff;
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1.2;
                max-width: 720px;
            }

            /* lib-progress-bar in the curtain's gold: the fill and the
               border, over the HUD panel's dark track. */
            .bar {
                --lib-pb-color: var(--pmd-gold);
                --lib-pb-track: var(--pmd-panel-bg);
                width: 360px;
                height: 12px;
                border: 2px solid var(--pmd-gold);
                border-radius: 0;
            }

            .actions {
                pointer-events: auto;
                display: flex;
                gap: 24px;
            }

            /* The way out of a load that failed, often on a phone, where the
               card is drawn at a third of its size: a finger's height and
               readable text in real px. */
            .actions button {
                min-height: calc(44px / var(--ui-scale, 1));
                padding-inline: calc(16px / var(--ui-scale, 1));
                font-size: max(calc(10px * var(--ui-font-scale, 1)), calc(14px / var(--ui-scale, 1)));
            }

            @keyframes curtain-cover {
                from { opacity: 0; }
                to { opacity: 1; }
            }

            @keyframes curtain-lift {
                from { opacity: 1; }
                to { opacity: 0; }
            }
        `,
    ],
})
export class SceneLoadingCurtainComponent {
    private readonly words = injectText();
    protected readonly loading = inject(SceneLoadingService);
    private readonly pad = inject(LibGamepadService);
    private readonly document = inject(DOCUMENT);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    protected readonly cardLiftShare = BALANCE.sceneLoading.cardLiftShare;
    protected readonly startLanguage = resolveStartLanguage(
        inject(UiSettingsService).language(),
        this.document.defaultView?.navigator.language,
    );
    private readonly bootText = pageBootText(this.document, this.startLanguage);

    /** The cover fade reached black on screen: a 3D view may go behind it now (`whenCoverPainted`). */
    protected coverEnded(event: AnimationEvent, visit: number): void {
        if (event.target === event.currentTarget && event.animationName.endsWith('curtain-cover')) this.loading.coverPainted(visit);
    }

    protected readonly title = computed(() => {
        const title = this.loading.curtain()?.title;
        if (!title) return null;
        return {
            place: this.text(title.place),
            detail: title.detail ? this.text(title.detail) : null,
            regionId: title.regionId ?? null,
        };
    });

    /** The way out's button: the opener's label, or Main menu. */
    protected readonly exitText = computed(() => {
        const label = this.loading.curtain()?.exitLabel;
        return label ? this.text(label) : this.t('story.loading.exit');
    });

    /** The status line as it shows: the status alone, never the place again. */
    protected readonly statusText = computed(() => {
        const status = this.loading.status();
        return status ? this.t(`story.loading.status.${status}`) : null;
    });

    /**
     * A town place has no log to announce it, so the status region names it
     * for a screen reader (one announcement: "West Camp. Loading…"); on
     * screen the card above already says it. A dungeon floor's card is the
     * log's to announce.
     */
    protected readonly spokenPlace = computed(() => {
        const title = this.title();
        return title && !title.detail ? title.place : null;
    });

    protected readonly percent = computed(() =>
        Math.round((this.loading.curtain()?.progress ?? 0) * 100));

    protected readonly showBar = computed(() => {
        const status = this.loading.status();
        return (status === 'loading' || status === 'slow') && this.loading.curtain()?.progress !== null;
    });

    constructor() {
        const destroy = inject(DestroyRef);
        // The pad walks the stall's buttons by focus, the same cursor the
        // keyboard moves: A presses the focused one, the D-pad steps along
        // the row (and brings focus back to it from anywhere else).
        this.pad.registerAction(PAD.select, { gamepad: { buttons: [LibGamepadButton.A] } });
        this.pad.registerAction(PAD.left, { gamepad: { buttons: [LibGamepadButton.DPAD_LEFT] } });
        this.pad.registerAction(PAD.right, { gamepad: { buttons: [LibGamepadButton.DPAD_RIGHT] } });
        this.pad.buttonEvents().pipe(takeUntilDestroyed(destroy)).subscribe(event => {
            if (event.type !== 'down' || !this.loading.curtain()?.stalled) return;
            const buttons = [...this.host.nativeElement.querySelectorAll<HTMLButtonElement>('.actions button')];
            const active = this.document.activeElement;
            const at = buttons.findIndex(button => button === active);
            if (event.action === PAD.select && at >= 0) buttons[at].click();
            else if (event.action === PAD.left) buttons[Math.max(0, at - 1)]?.focus();
            else if (event.action === PAD.right) buttons[Math.min(buttons.length - 1, at + 1)]?.focus();
        });
        destroy.onDestroy(() => {
            for (const action of Object.values(PAD)) this.pad.unregisterAction(action);
        });
    }

    protected t(key: string, params?: Record<string, unknown>): string {
        const text = this.words(key, params);
        const row = WITHOUT_PACK[key];
        return text === key && row ? this.bootText?.[row] ?? key : text;
    }

    /** No language pack to read, and the page's own words to use instead. */
    protected withoutPack(): boolean {
        const key = 'story.loading.retry';
        return this.bootText !== null && this.words(key) === key;
    }

    private text(line: LoadingText): string {
        return 'text' in line ? line.text : this.t(line.key, line.params);
    }
}
