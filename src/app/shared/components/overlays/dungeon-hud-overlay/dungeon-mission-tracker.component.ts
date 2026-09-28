import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system';

/**
 * In-run job tracker (doc 05, 2026-07-15): the accepted missions that
 * target THIS dungeon, pinned under the status bar so nobody has to
 * remember what they signed up for. Lines tick off (✓ + strike-through)
 * as objectives complete mid-run.
 */
@Component({
    selector: 'app-dungeon-mission-tracker',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (store.missionObjectives().length > 0) {
        <aside class="tracker" aria-label="Accepted jobs in this dungeon">
            <div class="title">Jobs</div>
            @for (objective of store.missionObjectives(); track objective.label) {
            <div class="objective" [class.done]="objective.done">
                <span class="tick" aria-hidden="true">{{ objective.done ? '✓' : '•' }}</span>
                {{ objective.label }}
            </div>
            }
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
                background: rgba(0, 0, 0, 0.6);
                border: var(--hud-panel-border);
                border-radius: 4px;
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
        `,
    ],
})
export class DungeonMissionTrackerComponent {
    protected readonly store = inject(DungeonTurnStore);
}
