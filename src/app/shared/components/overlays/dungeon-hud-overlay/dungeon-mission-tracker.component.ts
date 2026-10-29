import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system';

/**
 * In-run job tracker (doc 05, 2026-07-15): the accepted missions that
 * target THIS dungeon, pinned under the status bar so nobody has to
 * remember what they signed up for. Lines tick off (✓ + strike-through)
 * as objectives complete mid-run.
 *
 * The tick and the strike-through are presentation only, so a done line
 * also carries a visually hidden "Completed:" before its label (WCAG 1.3.1 /
 * 1.4.1) — a screen reader hears the state, not just the job.
 */
@Component({
    selector: 'app-dungeon-mission-tracker',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (store.missionObjectives().length > 0) {
        <aside class="tracker" [attr.aria-label]="t('dungeon.hud.tracker.aria')">
            <div class="title">{{ t('dungeon.hud.tracker.title') }}</div>
            <ul class="objectives">
                @for (objective of store.missionObjectives(); track objective.label) {
                <li class="objective" [class.done]="objective.done">
                    <span class="tick" aria-hidden="true">{{ objective.done ? '✓' : '•' }}</span>
                    @if (objective.done) {
                    <span class="sr-only">{{ t('dungeon.hud.tracker.done') }} </span>
                    }
                    {{ objective.label }}
                </li>
                }
            </ul>
        </aside>
        }
    `,
    styles: [
        `
            :host {
                display: block;
                pointer-events: none;
            }

            /* Flows inside the HUD's right rail, under the round/roam banner
               (the old absolute top-left spot covered the status panel) */
            .tracker {
                background: var(--dhud-bg);
                border: var(--dhud-frame);
                border-radius: var(--dhud-radius);
                box-shadow: var(--dhud-drop);
                padding: 6px 10px;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                color: white;
                image-rendering: pixelated;
                -webkit-font-smoothing: none;
            }

            .title {
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: var(--pmd-info);
                margin-bottom: 3px;
            }

            .objectives {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .objective {
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1.4;
            }

            .objective.done {
                color: var(--pmd-ok);
                text-decoration: line-through;
                opacity: 0.8;
            }

            .tick {
                display: inline-block;
                width: 10px;
            }

            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                margin: -1px;
                padding: 0;
                overflow: hidden;
                clip: rect(0 0 0 0);
                white-space: nowrap;
                border: 0;
            }
        `,
    ],
})
export class DungeonMissionTrackerComponent {
    protected readonly store = inject(DungeonTurnStore);
    private readonly trans = inject(TranslationService);

    protected t(key: string): string {
        return String(this.trans.instant(key));
    }
}
