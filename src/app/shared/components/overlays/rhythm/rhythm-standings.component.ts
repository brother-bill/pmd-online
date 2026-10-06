import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';

import type {
    RhythmParticipantRow,
    RhythmRowStatus,
} from '../../../../core/services/rhythm/rhythm-session.service';

/**
 * A standings row's state, as the results say it: `dancing` until the
 * dancer's final row arrives (the board's `ready` and `playing` both), then
 * where they ended up.
 */
export type RhythmStandingState = 'dancing' | 'finished' | 'left' | 'failed';

/** One standings row, ready to draw: every string already translated. */
export interface RhythmStandingView {
    peerId: string;
    self: boolean;
    state: RhythmStandingState;
    /** Competition rank by score: equal scores share a place (1, 2, 2, 4). */
    rank: number;
    name: string;
    statusText: string;
    score: number;
    /** `judged/accountable`, e.g. `45/98`. */
    notes: string;
    maxCombo: number;
    /** "came in at 0:42" for a late joiner, or null. */
    cameIn: string | null;
}

/** A row paired with its place. */
export interface RhythmStanding {
    row: RhythmParticipantRow;
    rank: number;
}

export function standingState(status: RhythmRowStatus): RhythmStandingState {
    return status === 'ready' || status === 'playing' ? 'dancing' : status;
}

/**
 * The standings' order: score, best first, with the peer id breaking a tie so
 * the order is the same on every client and every frame. Ties share a place.
 */
export function rankStandings(rows: readonly RhythmParticipantRow[]): RhythmStanding[] {
    const sorted = [...rows].sort((a, b) => {
        if (a.score !== b.score) return b.score - a.score;
        return a.peerId < b.peerId ? -1 : a.peerId > b.peerId ? 1 : 0;
    });
    const out: RhythmStanding[] = [];
    sorted.forEach((row, index) => {
        const previous = out[index - 1];
        const rank = previous && previous.row.score === row.score ? previous.rank : index + 1;
        out.push({ row, rank });
    });
    return out;
}

/** Every dancer's final row is in: nobody is still dancing. */
export function standingsSettled(rows: readonly RhythmParticipantRow[]): boolean {
    return rows.every(row => standingState(row.status) !== 'dancing');
}

/**
 * Our final place, once it IS final — or null while anybody is still
 * dancing, or when there is nobody to place against.
 */
export function ownPlacing(
    rows: readonly RhythmParticipantRow[],
): { rank: number; of: number } | null {
    if (rows.length < 2 || !standingsSettled(rows)) return null;
    const own = rankStandings(rows).find(standing => standing.row.self);
    return own ? { rank: own.rank, of: rows.length } : null;
}

/**
 * The live region's "You placed 2nd of 4." key, by English ordinal category.
 *
 * Always ENGLISH's rules, on purpose: the suffix is the only thing that varies
 * by category, and the es and ja packs carry the same sentence under all four
 * keys, so the category only has to be right for the one language that uses it.
 */
const PLACED_KEY: Readonly<Record<Intl.LDMLPluralRule, string>> = {
    zero: 'story.rhythm.standings.placed.other',
    one: 'story.rhythm.standings.placed.one',
    two: 'story.rhythm.standings.placed.two',
    few: 'story.rhythm.standings.placed.few',
    many: 'story.rhythm.standings.placed.other',
    other: 'story.rhythm.standings.placed.other',
};
const ORDINAL = new Intl.PluralRules('en', { type: 'ordinal' });

export function placedKey(rank: number): string {
    return PLACED_KEY[ORDINAL.select(rank)];
}

/**
 * The shared run's final standings, in the Stadium's results panel (doc 26
 * §10.6): every dancer's place, score, notes, best combo and state, as a
 * real table.
 *
 * Presentational only. The overlay builds the rows (`rankStandings`), says
 * the final placing once in its own live region, and owns every focus
 * decision; this draws what it is handed. Nothing in it is focusable, so a
 * row moving up while a dancer is still going can never move focus — Again
 * keeps it. Its own component for `RhythmOverlayComponent`'s style budget
 * (angular.json `anyComponentStyle`, 12 kB), not for reuse.
 *
 * The scores are cosmetic, reported by each dancer's own game, and the table
 * says so under it (the brief: say they are self-reported).
 */
@Component({
    selector: 'app-rhythm-standings',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <!-- NOT a live region: a dancer still going updates it every few
             frames. The placing is said once, by the overlay. -->
        <table class="standings">
            <caption>{{ t('story.rhythm.standings.title') }}</caption>
            <thead>
                <tr>
                    <th scope="col">{{ t('story.rhythm.standings.col.rank') }}</th>
                    <th scope="col" class="name">{{ t('story.rhythm.standings.col.name') }}</th>
                    <th scope="col">{{ t('story.rhythm.standings.col.score') }}</th>
                    <th scope="col">{{ t('story.rhythm.standings.col.notes') }}</th>
                    <th scope="col">{{ t('story.rhythm.standings.col.combo') }}</th>
                    <th scope="col">{{ t('story.rhythm.standings.col.status') }}</th>
                </tr>
            </thead>
            <tbody>
                @for (row of rows(); track row.peerId) {
                    <tr [class.self]="row.self" [attr.data-state]="row.state">
                        <td class="num">{{ row.rank }}</td>
                        <th scope="row" class="name">
                            {{ row.name }}
                            @if (row.cameIn) {
                                <span class="came-in">{{ row.cameIn }}</span>
                            }
                        </th>
                        <td class="num">{{ row.score }}</td>
                        <td class="num">{{ row.notes }}</td>
                        <td class="num">{{ row.maxCombo }}</td>
                        <td class="state">{{ row.statusText }}</td>
                    </tr>
                }
            </tbody>
        </table>
        <p class="reported">{{ t('story.rhythm.standings.selfReported') }}</p>
    `,
    styles: [
        `
            /* Design space, like the overlay: font sizes x --ui-font-scale,
               the --rh-* tokens inherited from it. */
            :host {
                display: block;
                margin: 10px 0 0;
                text-align: left;
            }
            .standings {
                width: 100%;
                border-collapse: separate;
                border-spacing: 0 3px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }
            caption {
                margin-bottom: 2px;
                color: var(--rh-ink-dim);
                font-size: calc(11px * var(--ui-font-scale, 1));
                letter-spacing: 0.04em;
                text-align: left;
            }
            th,
            td {
                padding: 3px 8px;
                font-weight: normal;
                text-align: right;
                white-space: nowrap;
            }
            thead th {
                color: var(--rh-ink-dim);
                font-size: calc(10px * var(--ui-font-scale, 1));
            }
            .name {
                width: 100%;
                text-align: left;
                white-space: normal;
            }
            .num {
                font-variant-numeric: tabular-nums;
            }
            tbody tr {
                background: rgba(255, 255, 255, 0.07);
            }
            tbody tr > :first-child {
                border-left: 3px solid transparent;
            }
            /* Our row: "You", and gold trim. The word is the marker. */
            tbody tr.self {
                background: rgba(255, 215, 106, 0.1);
            }
            tbody tr.self > :first-child {
                border-left-color: var(--pmd-gold, #ffd76a);
            }
            tbody tr.self .name {
                color: var(--pmd-gold, #ffd76a);
            }
            .came-in {
                display: block;
                color: var(--rh-ink-dim);
                font-size: calc(10px * var(--ui-font-scale, 1));
            }
            /* The state is a WORD; these are trim. */
            .state {
                color: var(--pmd-info);
            }
            tr[data-state='finished'] .state {
                color: var(--pmd-ok);
            }
            tr[data-state='left'] .state,
            tr[data-state='failed'] .state {
                color: var(--pmd-warn);
            }
            .reported {
                margin: 2px 0 0;
                color: var(--rh-ink-dim);
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            /* The overlay's portrait strip: tighter, so the panel scrolls
               less. */
            @media (hover: none) and (pointer: coarse) and (orientation: portrait) {
                :host {
                    margin-top: 6px;
                }
                .standings {
                    font-size: calc(10px * var(--ui-font-scale, 1));
                    border-spacing: 0 2px;
                }
                th,
                td {
                    padding: 2px 5px;
                }
            }
        `,
    ],
})
export class RhythmStandingsComponent {
    private readonly trans = inject(TranslationService);

    /** The standings, best first (`rankStandings`), already translated. */
    readonly rows = input.required<readonly RhythmStandingView[]>();

    protected t(key: string): string {
        return this.trans.instant(key);
    }
}
