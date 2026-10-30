import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system';

/**
 * The mark at the head of each row, by state: a checklist's tick and its
 * empty ring. A done job and an open one differ by this glyph and by the
 * strike-through as well as by colour (WCAG 1.4.1), so the two still read
 * apart in greyscale. Both come from the fallback face (the game font has
 * neither), so they are drawn at the same weight; the game font's own
 * bullet was a single pixel at HUD size.
 */
export const OBJECTIVE_MARK = { done: '✓', open: '○' } as const;

/**
 * In-run job tracker (doc 05, 2026-07-15): the accepted missions that
 * target THIS dungeon, pinned under the status bar so nobody has to
 * remember what they signed up for. Lines tick off (○ becomes ✓, plus a
 * strike-through) as objectives complete mid-run.
 *
 * The tick and the strike-through are presentation only, so a done line
 * also carries a visually hidden "Completed:" before its label (WCAG 1.3.1 /
 * 1.4.1) — a screen reader hears the state, not just the job.
 *
 * A panel of the HUD family (#3114): `chrome.panel-frame`, the title on a
 * header strip, rows in `--dhud-text` and a done row in `--pmd-ok`, every
 * pair held to AA over a white floor in `ui-colours.config.spec.ts`.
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
                    <span class="mark" aria-hidden="true">{{
                        objective.done ? mark.done : mark.open
                    }}</span>
                    <span class="label">
                        @if (objective.done) {
                        <span class="sr-only">{{ t('dungeon.hud.tracker.done') }} </span>
                        }
                        {{ objective.label }}
                    </span>
                </li>
                }
            </ul>
        </aside>
        }
    `,
    styles: [
        `
            @use './dungeon-hud-chrome' as chrome;

            :host {
                display: block;
                pointer-events: none;
            }

            /* Flows inside the HUD's right rail, under the round/roam banner
               (the old absolute top-left spot covered the status panel). The
               rail clips it first when a long party fills the rail. */
            .tracker {
                @include chrome.panel-frame;
            }

            /* The card's title row, in the header tokens like the leader
               strip's floor plate */
            .title {
                @include chrome.header-strip(11px, top);
                padding: 3px 10px;
            }

            /* Rows sit well apart and a wrapped label's lines close
               together, so a long job reads as one row, not two */
            .objectives {
                display: flex;
                flex-direction: column;
                gap: 8px;
                list-style: none;
                margin: 0;
                padding: 5px 10px 7px;
            }

            /* The mark sits in a column of its own, so a label that wraps
               lines up under its first word rather than under the mark */
            .objective {
                display: flex;
                gap: 6px;
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: chrome.$line-height;
            }

            .mark {
                flex: none;
                width: 1em;
                text-align: center;
            }

            /* The game font draws well inside its em box, so a unitless 1
               still clears its glyphs; the mark keeps the row's own box */
            .label {
                min-width: 0;
                line-height: 1;
                overflow-wrap: anywhere;
            }

            .objective.done {
                color: var(--pmd-ok);
            }

            .objective.done .label {
                text-decoration: line-through;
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
    protected readonly mark = OBJECTIVE_MARK;

    protected t(key: string): string {
        return String(this.trans.instant(key));
    }
}
