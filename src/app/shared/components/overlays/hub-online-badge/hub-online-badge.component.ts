import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { HubMenuService } from '../../../../core/services/hub-menu/hub-menu.service';
import { PopulationService } from '../../../../core/services/presence/population.service';
import { SceneLoadingService } from '../../../../core/services/scene/scene-loading.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { BALANCE } from '../../../config/balance.config';
import { Scenes } from '../../../enums/scenes';
import { prefersReducedMotion } from '../../../lib/motion/reduced-motion';
import { onlineBadgeText } from '../../../lib/presence/population';

/**
 * Where a visit's badge is: `waiting` for the square to be seen and a count
 * to show, `entering` (up), `fading` and `hidden` (done for this visit).
 */
export type HubOnlineBadgeState = 'waiting' | 'entering' | 'fading' | 'hidden';

/**
 * "37 online" at the top right of the square, under the hub clock, for a few
 * seconds after each entry (owner 2026-11-03: players need to see the world
 * is alive). It used to be a standing line, "1,234 trainers · 37 online · 12
 * in town" (#3524), which players could not read a meaning into. The full
 * counts, rescue teams and players online, now live in the Zosma row of Play
 * Together and the world roster, beside what they describe.
 *
 * Each `SceneService` publish of the square is a visit (`BaseScene.init`
 * publishes once per visit, a restart included). The badge waits until the
 * loading curtain is off and a count of at least
 * `BALANCE.presence.liveCountShownFrom` has come back, shows for
 * `hubOnlineBadge.shownMs`, then fades over `fadeMs`. Under reduced motion
 * it skips the fade and is simply gone at the same moment. The count is
 * watched only until then, so a player standing in the square is not polled
 * for a figure nobody sees.
 *
 * A readout, like the clock above it: no control, no focus, never takes a
 * pointer, and not a live region (an arrival announcement on every entry
 * would be noise). The visible text is the accessible text.
 *
 * Design space (`.overlay-wrapper`): raw 1920×1080 px, font sizes times
 * `--ui-font-scale`, the hub clock's rule (`ui-scale.config.ts`).
 */
@Component({
    selector: 'app-hub-online-badge',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (shownText(); as text) {
            <p
                class="hub-online"
                data-testid="hub-online"
                [attr.data-state]="state()"
                [style.transition-duration.ms]="fadeMs">
                {{ text }}
            </p>
        }
    `,
    styles: [
        `
            @use '../hub-clock/hub-clock-geometry' as clock;

            :host {
                display: block;
                pointer-events: none;
            }
            .hub-online {
                /* The hub clock's box (_hub-clock-geometry.scss), which this
                   sits under, compact on a phone as the clock is. */
                @include clock.vars;
                position: absolute;
                /* Under the hub clock: its top and its height, and a gap. */
                top: calc(var(--hub-clock-edge) + var(--hub-clock-height) + 6px);
                right: var(--hub-clock-edge);
                margin: 0;
                padding: 2px 10px;
                background: var(--hud-panel-bg, rgba(0, 0, 0, 0.8));
                border: var(--hud-panel-border, 2px solid rgba(255, 255, 255, 0.28));
                border-radius: 4px;
                color: #fff;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1.2;
                text-shadow: var(--hud-text-shadow, 1px 1px 0 rgba(0, 0, 0, 0.85));
                white-space: nowrap;
                font-variant-numeric: tabular-nums;
                opacity: 1;
                transition-property: opacity;
                transition-timing-function: ease-in;
            }
            .hub-online[data-state='fading'] {
                opacity: 0;
            }
            /* The clock moves down under the touch dock in this corner
               (hub-clock.component.ts); the badge moves with it. */
            @media (hover: none) and (pointer: coarse) and (orientation: landscape) {
                .hub-online {
                    top: calc(
                        var(--hub-clock-edge) + var(--hub-clock-height) + 6px + var(--hud-dock-block-size, 0px) /
                            var(--ui-scale, 1)
                    );
                }
            }
        `,
    ],
})
export class HubOnlineBadgeComponent {
    private readonly scenes = inject(SceneService);
    private readonly loading = inject(SceneLoadingService);
    private readonly population = inject(PopulationService);
    private readonly trans = inject(TranslationService);
    private readonly dialogs = inject(DialogService);
    private readonly hubMenu = inject(HubMenuService);

    /**
     * Something is over the square — a dialog (the story box included) or a
     * scripted scene — so the badge steps aside, like the clock above it
     * (owner review, 2026-11-04). A visit waits for it to clear before its
     * few seconds start, and one already up is hidden rather than drawn
     * over the pane or the cutscene.
     */
    private readonly covered = computed(() => this.dialogs.hasOpenDialogs() || this.hubMenu.cutscene());

    protected readonly fadeMs = BALANCE.presence.hubOnlineBadge.fadeMs;

    private readonly _state = signal<HubOnlineBadgeState>('hidden');
    /** This visit's badge; the DOM carries it as `data-state` while it is up. */
    readonly state = this._state.asReadonly();

    private readonly inSquare = computed(() => this.scenes.currentScene()?.scene?.key === Scenes.HubWorld);
    /** The square can be seen: no curtain, or one already fading off it. */
    private readonly seen = computed(() => {
        const curtain = this.loading.curtain();
        return curtain === null || curtain.revealing;
    });
    private readonly text = computed(() =>
        onlineBadgeText(this.population.population(), (key, params) => this.t(key, params), document.documentElement.lang),
    );

    protected readonly shownText = computed(() => {
        const state = this._state();
        if (this.covered()) return '';
        return state === 'entering' || state === 'fading' ? this.text() : '';
    });

    private timer: ReturnType<typeof setTimeout> | undefined;

    constructor() {
        // A visit: every publish of the square starts one, anything else ends it.
        effect(() => {
            const scene = this.scenes.currentScene();
            untracked(() => {
                this.clearTimer();
                this._state.set(scene?.scene?.key === Scenes.HubWorld ? 'waiting' : 'hidden');
            });
        });

        // Watch the count for as long as this visit may still show it.
        const watching = computed(() => this.inSquare() && this._state() !== 'hidden');
        effect(onCleanup => {
            if (!watching()) return;
            onCleanup(this.population.watch());
        });

        // Up once the square is seen with a count to show; the clock starts then.
        effect(() => {
            if (this._state() !== 'waiting' || !this.seen() || this.covered() || !this.text()) return;
            untracked(() => this.enter());
        });

        inject(DestroyRef).onDestroy(() => this.clearTimer());
    }

    private enter(): void {
        this._state.set('entering');
        this.timer = setTimeout(() => {
            if (prefersReducedMotion()) {
                this._state.set('hidden');
                return;
            }
            this._state.set('fading');
            this.timer = setTimeout(() => this._state.set('hidden'), this.fadeMs);
        }, BALANCE.presence.hubOnlineBadge.shownMs);
    }

    private clearTimer(): void {
        if (this.timer !== undefined) clearTimeout(this.timer);
        this.timer = undefined;
    }

    private t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
