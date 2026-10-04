import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';

import type { RhythmResult } from '../../../lib/minigames/rhythm/rhythm-scoring';

/** One results-tally row: label, glyph and value in one place. */
interface TallyRow {
    key: string;
    label: string;
    pip: string;
    value: number;
}

/**
 * The Stadium results panel's tally (doc 26 §10.5): the four judgements, the
 * best combo and the score, every row labelled and its glyph decorative.
 *
 * Presentational only, and its own component for `RhythmOverlayComponent`'s
 * style budget (angular.json `anyComponentStyle`, 12 kB), not for reuse. The
 * host is `display: contents`, so the `dl` sits in the results panel exactly
 * as it did when the overlay drew it. The portrait strip's override (two rows
 * of three, smaller type) is the same media query as the overlay's.
 */
@Component({
    selector: 'app-rhythm-result-tally',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <dl class="tally">
            @for (row of rows(); track row.key) {
                <div [attr.data-row]="row.key">
                    <dt>
                        <span class="pip" aria-hidden="true">{{ row.pip }}</span>
                        {{ t(row.label) }}
                    </dt>
                    <dd>{{ row.value }}</dd>
                </div>
            }
        </dl>
    `,
    styles: [
        `
            :host {
                display: contents;
            }
            .tally {
                display: grid;
                grid-template-columns: repeat(2, minmax(0, 1fr));
                gap: 4px 18px;
                margin: 4px 0 10px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.2;
                text-align: left;
            }
            .tally div {
                display: flex;
                justify-content: space-between;
                gap: 14px;
                padding: 3px 8px;
                border-radius: 2px;
                background: rgba(255, 255, 255, 0.07);
            }
            .tally dt,
            .tally dd {
                margin: 0;
            }
            .tally dd {
                font-variant-numeric: tabular-nums;
            }
            .pip {
                margin-right: 7px;
            }
            .tally div[data-row='perfect'] .pip {
                color: #ffe9a8;
            }
            .tally div[data-row='great'] .pip {
                color: #9dffb0;
            }
            .tally div[data-row='good'] .pip {
                color: #7fe0ff;
            }
            .tally div[data-row='miss'] .pip {
                color: #ff8f8f;
            }

            /* The overlay's portrait strip (see its styles): a 6-row tally
               becomes two rows of three. */
            @media (hover: none) and (pointer: coarse) and (orientation: portrait) {
                .tally {
                    grid-template-columns: repeat(3, minmax(0, 1fr));
                    gap: 3px 8px;
                    margin: 0 0 6px;
                    /* Small enough that "Best combo" stays on ONE line: a
                       wrapped row costs another ~43px, which is what put the
                       Again/Leave buttons under the fold when this was 12px. */
                    font-size: calc(10px * var(--ui-font-scale, 1));
                }
                .tally div {
                    padding: 2px 6px;
                    gap: 8px;
                }
            }
        `,
    ],
})
export class RhythmResultTallyComponent {
    private readonly trans = inject(TranslationService);

    /** The finished run the results panel is showing. */
    readonly run = input.required<RhythmResult>();

    protected readonly rows = computed<TallyRow[]>(() => {
        const { tally, maxCombo, score } = this.run();
        return [
            { key: 'perfect', label: 'story.rhythm.ui.judge.perfect', pip: '★', value: tally.perfect },
            { key: 'great', label: 'story.rhythm.ui.judge.great', pip: '◆', value: tally.great },
            { key: 'good', label: 'story.rhythm.ui.judge.good', pip: '●', value: tally.good },
            { key: 'miss', label: 'story.rhythm.ui.judge.miss', pip: '✕', value: tally.miss },
            { key: 'maxCombo', label: 'story.rhythm.ui.maxCombo', pip: '⧉', value: maxCombo },
            { key: 'score', label: 'story.rhythm.ui.finalScore', pip: '⌁', value: score },
        ];
    });

    protected t(key: string): string {
        return this.trans.instant(key);
    }
}
