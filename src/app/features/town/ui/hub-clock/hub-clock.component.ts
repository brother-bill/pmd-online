import type { ElementRef } from '@angular/core';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import { GAME_DAY_RULE } from '@singularity/pmd-contracts';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { HubMenuService } from '../../../../core/services/town-menu/hub-menu.service';
import { TouchDeckService } from '../../../../core/services/touch-device/touch-deck.service';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { TownLightingService } from '../../../../core/services/scene-lighting/town-lighting.service';
import { sceneHasTownClock } from '../../../../shared/config/scene-registry';
import { boxesOverlap, clearanceBoxes, onRenderedFrame } from '../../../../shared/lib/canvas-text/hud-clearance';
import { lightingPhaseAtTime } from '../../../../shared/lib/lighting/lighting-clock';
import type { LightingPhase } from '../../../../shared/lib/lighting/lighting-clock';
import { HudDividerComponent } from '../../../dungeon/ui/hud/hud-divider.component';
import { documentLocale } from '../../../../shared/lib/util/intl-locale';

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
 * time, and a developer's pinned hour (Dev tools → Time and previews → Time of day)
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
 * HUD line at 1080p, 1440p and on a phone (`ui-scale.config.ts`). On a phone
 * (`UI_PHONE_LAYOUT_QUERY`) the panel is compact: `_hub-clock-geometry.scss`.
 *
 * Never over what someone is saying (owner 2026-11-06, on an iPhone). It is
 * the lowest layer of the HUD (`--pmd-z-hud-readout`, the stacking scale in
 * styles.scss), so every other piece of UI paints over it; it leaves while a
 * dialog (the story box) or a cutscene is up; and a speech bubble the game
 * draws on the canvas, which no z-index can lift over HTML, makes it step
 * aside for as long as the two overlap (`hud-clearance.ts`, checked after
 * each rendered frame).
 *
 * Nor over a picture the map claims as a `sight` (the Guild's banner in the
 * hall, owner 2026-12-24). On a phone held upright, where the map does not
 * scroll and large text makes the panel half the screen wide, it stands in
 * the top left corner instead, as long as it is clear of the picture there.
 */
@Component({
    selector: 'app-hub-clock',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [HudDividerComponent],
    template: `
        @if (shown()) {
            <p
                #clock
                class="hub-clock"
                data-hud-obstacle
                data-screen-notice-avoid
                data-testid="hub-clock"
                [attr.data-phase]="phase()"
                [class.beside-dock]="besideDock()"
                [class.far-corner]="farCorner()"
                [class.stepped-aside]="steppedAside()">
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
            @use '../../../dungeon/ui/hud/dungeon-hud-chrome' as chrome;
            @use './hub-clock-geometry' as geometry;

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
                @include geometry.vars;
                position: absolute;
                z-index: var(--pmd-z-hud-readout);
                top: var(--hub-clock-edge);
                right: calc(var(--hub-clock-edge) + env(safe-area-inset-right, 0px) / var(--ui-scale, 1));
                display: flex;
                flex-direction: column;
                align-items: stretch;
                margin: 0;
                overflow: hidden;
                font-size: calc(var(--hub-clock-phase-px) * var(--ui-font-scale, 1));
                line-height: chrome.$line-height;
                white-space: nowrap;
                transition: opacity 150ms ease-out;
            }
            /* A picture to be seen is under the right corner: the left one. */
            .hub-clock.far-corner {
                right: auto;
                left: calc(var(--hub-clock-edge) + env(safe-area-inset-left, 0px) / var(--ui-scale, 1));
            }
            /* A speech bubble is under it: out of the way until it is not. */
            .hub-clock.stepped-aside {
                opacity: 0;
            }
            @media (prefers-reduced-motion: reduce) {
                .hub-clock {
                    transition: none;
                }
            }
            .label {
                @include chrome.header-strip(var(--hub-clock-label-px));
                padding: var(--hub-clock-label-pad-top) var(--hub-clock-pad-x) var(--hub-clock-label-pad-bottom);
                text-transform: uppercase;
                letter-spacing: 0.08em;
            }
            .reading {
                display: flex;
                align-items: center;
                gap: var(--hub-clock-gap);
                padding: var(--hub-clock-reading-pad-top) var(--hub-clock-pad-x) var(--hub-clock-reading-pad-bottom);
            }
            .time {
                font-size: calc(var(--hub-clock-time-px) * var(--ui-font-scale, 1));
                color: var(--dhud-level-text);
                font-variant-numeric: tabular-nums;
            }
            app-hud-divider {
                align-self: stretch;
                min-height: calc(var(--hub-clock-divider-px) * var(--ui-font-scale, 1));
            }
            .phase {
                color: var(--dhud-text-dim);
            }
            /* While the touch buttons are up a touch landscape screen docks
               the HUD dock (Friends, the 3D view) in this same top-right
               corner (hud-dock.component.ts), so the clock stands LEFT of it, by the inline reach the dock
               publishes. It used to sit under it, by the block reach, and
               on a phone the chat panel (44px controls, a log that grows
               with each line) pushed it down onto the deck's R (hub audit
               2026-11-06). Beside the row, the panel's height is not the
               clock's business. Screen px; over --ui-scale, design px. With
               the buttons hidden the dock is at the bottom and the clock has
               the corner (TouchDeckService.corners). */
            @media (hover: none) and (pointer: coarse) and (orientation: landscape) {
                .hub-clock.beside-dock {
                    right: calc(var(--hub-clock-edge) + var(--hud-dock-inline-size, 0px) / var(--ui-scale, 1));
                }
            }
        `,
    ],
})
export class HubClockComponent {
    /** The touch buttons are up over the game's corners, so the HUD dock is in this one. */
    protected readonly besideDock = inject(TouchDeckService).corners;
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
    protected readonly time = computed(() => formatTownTime(this.instant(), documentLocale(document)));
    protected readonly isoTime = computed(() => this.instant().toISOString());

    private readonly clock = viewChild<ElementRef<HTMLElement>>('clock');
    /** A speech bubble on the canvas overlaps the panel this frame. */
    protected readonly steppedAside = signal(false);
    /** Upright, a picture of the map is under the right corner and not under the left. */
    protected readonly farCorner = signal(false);
    private readonly upright = inject(TouchDeviceService).isPortraitTouch;

    constructor() {
        const bump = () => this.tick.update(n => n + 1);
        const timer = setInterval(bump, HUB_CLOCK_TICK_MS);
        const unsubscribe = this.lighting.subscribe(bump);
        inject(DestroyRef).onDestroy(() => {
            clearInterval(timer);
            unsubscribe();
        });
        // After each frame the game renders, is a bubble under the panel?
        // The panel stays laid out while it has stepped aside (opacity, not
        // removal), so its box is still there to test, and it comes back the
        // frame the bubble moves off it or goes.
        effect(onCleanup => {
            const game = this.scenes.currentScene()?.game;
            if (!game) return;
            onCleanup(onRenderedFrame(game, () => {
                this.steppedAside.set(this.bubbleUnder(game));
                this.farCorner.set(this.sightUnder(game));
            }));
        });
    }

    private bubbleUnder(game: unknown): boolean {
        const el = this.clock()?.nativeElement;
        if (!el) return false;
        const boxes = clearanceBoxes(game);
        if (boxes.length === 0) return false;
        const own = el.getBoundingClientRect();
        return boxes.some(box => boxesOverlap(own, box));
    }

    /** Asked of the right corner wherever the panel stands now, so it never swaps back and forth. */
    private sightUnder(game: unknown): boolean {
        const el = this.clock()?.nativeElement;
        const box = el?.offsetParent?.getBoundingClientRect();
        if (!el || !box || !this.upright()) return false;
        const sights = clearanceBoxes(game, 'sight');
        if (sights.length === 0) return false;
        const own = el.getBoundingClientRect();
        const across = { left: box.left + box.right - own.right, right: box.left + box.right - own.left, top: own.top, bottom: own.bottom };
        const [right, left] = this.farCorner() ? [across, own] : [own, across];
        return sights.some(sight => boxesOverlap(right, sight)) && !sights.some(sight => boxesOverlap(left, sight));
    }

    protected t(key: string): string {
        const value = this.trans.instant(key);
        return typeof value === 'string' ? value : key;
    }
}
