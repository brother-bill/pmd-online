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

            .tracker {
                position: absolute;
                top: 72px;
                left: 16px;
                max-width: 240px;
                background: rgba(0, 0, 0, 0.6);
                border: 2px solid rgba(255, 255, 255, 0.25);
                border-radius: 4px;
                padding: 6px 10px;
                font-family: 'Pokemon-MD', sans-serif;
                color: white;
                image-rendering: pixelated;
                -webkit-font-smoothing: none;
            }

            .title {
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: #80d8ff;
                margin-bottom: 3px;
            }

            .objective {
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1.4;
            }

            .objective.done {
                color: #a5d6a7;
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
