import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { PopulationService } from '../../../../core/services/presence/population.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { Scenes } from '../../../enums/scenes';
import { populationLine } from '../../../lib/presence/population';

/**
 * The square's player counter (#3524): "1,234 trainers · 37 online · 12 in
 * town", in a small line under the hub clock at the top right.
 *
 * Pokémon Square only (the hub), where the town count means something; the
 * title screen draws the same line without the town part
 * (`TitleScene`). It watches `PopulationService` only while it is shown,
 * so the count is not read from a dungeon. Nothing is drawn until a count
 * has come back.
 *
 * A readout, like the clock above it: no control, no focus, never takes a
 * pointer, and not a live region (a count that changes every minute would
 * be noise). The visible text is the accessible text.
 *
 * Design space (`.overlay-wrapper`): raw 1920×1080 px, font sizes times
 * `--ui-font-scale`, the hub clock's rule (`ui-scale.config.ts`).
 */
@Component({
    selector: 'app-hub-population',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (line(); as text) {
            <p class="hub-population" data-testid="hub-population">{{ text }}</p>
        }
    `,
    styles: [
        `
            :host {
                display: block;
                pointer-events: none;
            }
            .hub-population {
                position: absolute;
                /* Under the hub clock: its top, its 20px time line at 1.2,
                   its 4px padding and 2px border each side, and a gap. */
                top: calc(16px + 24px * var(--ui-font-scale, 1) + 12px + 6px);
                right: 16px;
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
            }
            /* The clock moves down under the touch dock in this corner
               (hub-clock.component.ts); the counter moves with it. */
            @media (hover: none) and (pointer: coarse) and (orientation: landscape) {
                .hub-population {
                    top: calc(
                        16px + 24px * var(--ui-font-scale, 1) + 12px + 6px + var(--hud-dock-block-size, 0px) /
                            var(--ui-scale, 1)
                    );
                }
            }
        `,
    ],
})
export class HubPopulationComponent {
    private readonly scenes = inject(SceneService);
    private readonly population = inject(PopulationService);
    private readonly trans = inject(TranslationService);

    protected readonly shown = computed(() => this.scenes.currentScene()?.scene?.key === Scenes.HubWorld);

    protected readonly line = computed(() =>
        this.shown()
            ? populationLine(this.population.population(), { town: true }, (key, params) => this.t(key, params), document.documentElement.lang)
            : '',
    );

    constructor() {
        effect(onCleanup => {
            if (!this.shown()) return;
            onCleanup(this.population.watch());
        });
    }

    private t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
