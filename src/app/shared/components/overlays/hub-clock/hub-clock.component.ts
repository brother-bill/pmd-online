import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { GAME_DAY_RULE } from '@singularity/pmd-contracts';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { HubMenuService } from '../../../../core/services/hub-menu/hub-menu.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { TownLightingService } from '../../../../core/services/town-lighting/town-lighting.service';
import { sceneHasTownClock } from '../../../config/scene-registry';
import { lightingPhaseAtTime } from '../../../lib/lighting/lighting-clock';
import type { LightingPhase } from '../../../lib/lighting/lighting-clock';
import { HudDividerComponent } from '../dungeon-hud-overlay/hud-divider.component';

/** Each phase's word, spelled out so the i18n key check sees every key. */
export const HUB_CLOCK_PHASE_KEYS: Readonly<Record<LightingPhase, string>> = {
    dawn: 'story.hub.clock.phase.dawn',
    morning: 'story.hub.clock.phase.morning',
    day: 'story.hub.clock.phase.day',
    evening: 'story.hub.clock.phase.evening',
    dusk: 'story.hub.clock.phase.dusk',
    night: 'story.hub.clock.phase.night',
};

/** How often the readout re-reads the clock. A minute display, read each second so it turns over on time. */
export const HUB_CLOCK_TICK_MS = 1000;

/** The town's time of day as the clock shows it: `9:41 PM`, in the game's own zone and the page's language. */
export function formatTownTime(instant: Date, lang: string): string {
    try {
        return new Intl.DateTimeFormat(lang || 'en', {
            hour: 'numeric',
            minute: '2-digit',
            timeZone: GAME_DAY_RULE.timeZone,
        }).format(instant);
    } catch {
        return new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit', timeZone: GAME_DAY_RULE.timeZone }).format(instant);
    }
}

/**
 * The hub clock (owner 2026-10-27): the server's time and the part of the
 * day the town is in, in one small chip at the top right of the square and
 * the Guild Grounds (`sceneHasTownClock`).
 *
 * One source with the sky. The instant is `TownLightingService.now()` — the
 * same call the outdoor lighting samples, so it is `ServerClock`'s server
 * time, and a developer's pinned hour (Settings → Developer → Time of day)
 * moves the clock with the lamps. It is shown at New York civil time, the
 * zone the lighting reads (#1453), because a local-time clock would tell a
 * player in London it is morning under a night sky. The phase is
 * `lightingPhaseAtTime`, the keyframe stretch the lighting is easing
 * through (`BALANCE.lighting.keyframes[].phase`), under the same live
 * profile (the always-daytime setting makes it `day`, as it makes the sky).
 *
 * A readout, not a control: nothing to focus or press, so it uses no button
 * and no focus style, and it never takes a pointer (`pointer-events: none`,
 * like the café HUD) so a tap meant for the touch deck goes through. It is
 * not a live region either: a screen reader announcing every minute would be
 * noise. The visible text is the accessible text (`time` + phase).
 *
 * Styled as the dungeon HUD's panel family (#3118, doc 69 §3): the visible
 * "Town time" header says whose clock it is (the server's town, not the
 * player's own zone).
 *
 * Design space (`.overlay-wrapper`): raw 1920×1080 px, font sizes times
 * `--ui-font-scale`, so it lands at the same on-screen size as every other
 * HUD line at 1080p, 1440p and on a phone (`ui-scale.config.ts`).
 */
@Component({
    selector: 'app-hub-clock',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [HudDividerComponent],
    template: `
        @if (shown()) {
            <p class="hub-clock" data-testid="hub-clock" [attr.data-phase]="phase()">
                <span class="label">{{ t('story.hub.clock.label') }}</span>
                <span class="reading">
                    <time class="time" [attr.datetime]="isoTime()">{{ time() }}</time>
                    <app-hud-divider axis="y" />
                    <span class="phase">{{ t(phaseKey()) }}</span>
                </span>
            </p>
        }
    `,
    styles: [
        `
            @use '../dungeon-hud-overlay/dungeon-hud-chrome' as chrome;

            :host {
                display: block;
                pointer-events: none;
            }
            /* The dungeon HUD's panel family (#3118): the same opaque night
               blue gradient, soft frame, radius and drop, a gold header word
               naming it as the town's time, the time in the family's gold
               level colour and a gem divider before the phase. */
            .hub-clock {
                @include chrome.panel-frame;
                position: absolute;
                top: 16px;
                right: 16px;
                display: flex;
                flex-direction: column;
                align-items: stretch;
                margin: 0;
                overflow: hidden;
                font-size: calc(16px * var(--ui-font-scale, 1));
                line-height: chrome.$line-height;
                white-space: nowrap;
            }
            .label {
                @include chrome.header-strip(11px);
                padding: 3px 12px 2px; /* hub-online-badge.component.ts adds these up */
                text-transform: uppercase;
                letter-spacing: 0.08em;
            }
            .reading {
                display: flex;
                align-items: center;
                gap: 8px;
                padding: 4px 12px 5px;
            }
            .time {
                font-size: calc(20px * var(--ui-font-scale, 1));
                color: var(--dhud-level-text);
                font-variant-numeric: tabular-nums;
            }
            app-hud-divider {
                align-self: stretch;
                min-height: calc(18px * var(--ui-font-scale, 1));
            }
            .phase {
                color: var(--dhud-text-dim);
            }
            /* A touch landscape screen docks the HUD dock (the chat pill
               first) in this same top-right corner (hud-dock.component.ts),
               so the clock sits under it, by the reach the dock publishes.
               That is screen px; over --ui-scale it is design px. */
            @media (hover: none) and (pointer: coarse) and (orientation: landscape) {
                .hub-clock {
                    top: calc(16px + var(--hud-dock-block-size, 0px) / var(--ui-scale, 1));
                }
            }
        `,
    ],
})
export class HubClockComponent {
    private readonly scenes = inject(SceneService);
    private readonly lighting = inject(TownLightingService);
    private readonly trans = inject(TranslationService);

    /** Bumped each tick and whenever the lighting's clock moves (a sync, a pinned hour). */
    private readonly tick = signal(0);

    private readonly dialogs = inject(DialogService);
    private readonly hubMenu = inject(HubMenuService);

    /**
     * On a town map, and only while nothing is over it: a dialog (the story
     * box included) or a scripted scene. A see-through pane let the clock
     * read through and past its corner, and a cutscene's painted backdrop
     * is no place for a HUD readout (owner review, 2026-11-04).
     */
    protected readonly shown = computed(
        () =>
            sceneHasTownClock(this.scenes.currentScene()?.scene?.key) &&
            !this.dialogs.hasOpenDialogs() &&
            !this.hubMenu.cutscene(),
    );

    private readonly instant = computed(() => {
        this.tick();
        return this.lighting.now();
    });

    protected readonly phase = computed<LightingPhase>(() => {
        this.tick();
        return lightingPhaseAtTime(this.instant(), this.lighting.profile({}));
    });
    protected readonly phaseKey = computed(() => HUB_CLOCK_PHASE_KEYS[this.phase()]);
    protected readonly time = computed(() => formatTownTime(this.instant(), document.documentElement.lang));
    protected readonly isoTime = computed(() => this.instant().toISOString());

    constructor() {
        const bump = () => this.tick.update(n => n + 1);
        const timer = setInterval(bump, HUB_CLOCK_TICK_MS);
        const unsubscribe = this.lighting.subscribe(bump);
        inject(DestroyRef).onDestroy(() => {
            clearInterval(timer);
            unsubscribe();
        });
    }

    protected t(key: string): string {
        const value = this.trans.instant(key);
        return typeof value === 'string' ? value : key;
    }
}
