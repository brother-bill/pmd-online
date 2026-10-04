import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';

import type { RhythmRowStatus } from '../../../../core/services/rhythm/rhythm-session.service';

/** One dance-party row, ready to draw: every string already translated. */
export interface PartyRowView {
    peerId: string;
    self: boolean;
    status: RhythmRowStatus;
    name: string;
    statusText: string;
    /** The compact second line: score, combo, and where they came in. */
    stats: string;
    /** The whole row as one sentence, for a screen reader. */
    summary: string;
}

/**
 * Where the board is stamped: under the joining panel (`joining`, a child of
 * the overlay's `.rhythm` column) or in the stage (`stage`, a child of
 * `.stage`, beside the towers and the highway).
 */
export type RhythmPartyPlacement = 'joining' | 'stage';

/**
 * The Stadium's dance-party board (doc 26 §10.6) — see "Dancing with the
 * party" in `RhythmOverlayComponent`'s class doc for what it shows and why.
 *
 * Presentational only. The overlay owns the rows, the note, the one live
 * region and every announcement; this draws what it is handed. It is its own
 * component for the overlay's style budget (angular.json `anyComponentStyle`,
 * 12 kB), not because it is reused.
 *
 * The host is `display: contents`, so `section.party` is still a direct flex
 * item of `.rhythm` or `.stage` and lays out exactly as it did when the
 * overlay stamped it from an `ng-template`. The rules that used to read the
 * parent (`.rhythm > .party`, `.stage > .party`) read `placement` instead,
 * and the wide layout's container query still resolves against the
 * overlay's `rh-box`: a host with no box cannot be a container, and nothing
 * between it and `.rhythm` is one. The `--rh-*` tokens are the overlay's,
 * inherited.
 */
@Component({
    selector: 'app-rhythm-party-panel',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[attr.data-placement]': 'placement()' },
    template: `
        <!-- NOT a live region: the scores in it change every few frames. -->
        <section class="party" aria-labelledby="rh-party-title">
            <h2 class="party-title" id="rh-party-title">
                {{ t('story.rhythm.party.title') }}
            </h2>
            @if (note(); as note) {
                <p class="party-note">{{ t(note) }}</p>
            }
            @if (rows().length > 0) {
                <ol class="party-list">
                    @for (row of rows(); track row.peerId) {
                        <li class="party-row" [class.self]="row.self" [attr.data-status]="row.status">
                            <!-- One sentence for a screen reader;
                                 the compact two lines are for eyes. -->
                            <span class="sr-only">{{ row.summary }}</span>
                            <span class="party-line" aria-hidden="true">
                                <span class="party-name">{{ row.name }}</span>
                                <span class="party-state">{{ row.statusText }}</span>
                            </span>
                            <span class="party-stats" aria-hidden="true">{{ row.stats }}</span>
                        </li>
                    }
                </ol>
            }
        </section>
    `,
    styles: [
        `
            :host {
                display: contents;
            }
            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                overflow: hidden;
                clip-path: inset(50%);
                white-space: nowrap;
            }

            /* Narrow by default: a strip across the top of the stage, as
               wide as the towers + highway under it (width 0 + min-width
               100% keeps a long row of names from widening the stage), with
               the dancers side by side. The wide layout is the container
               query below. Every colour here is trim: a row's status is a
               WORD, and the player's own row says "You". */
            .party {
                box-sizing: border-box;
                flex: 0 1 auto;
                display: flex;
                flex-direction: column;
                gap: 4px;
                width: 0;
                min-width: 100%;
                /* The highway keeps the larger share, whatever the party
                   size: past this the list scrolls instead. */
                max-height: 42%;
                min-height: 0;
                padding: 5px 10px;
                background: var(--rh-panel-bg);
                border: var(--rh-panel-border);
                border-radius: var(--rh-radius);
                text-align: left;
                pointer-events: auto;
            }
            .party-title {
                margin: 0;
                color: var(--rh-ink-dim);
                font-size: calc(11px * var(--ui-font-scale, 1));
                font-weight: normal;
                line-height: 1;
                letter-spacing: 0.04em;
            }
            .party-note {
                margin: 0;
                color: var(--pmd-warn);
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }
            .party-list {
                display: flex;
                gap: 6px;
                min-height: 0;
                margin: 0;
                padding: 0;
                list-style: none;
                overflow: auto;
                overscroll-behavior: contain;
            }
            .party-row {
                flex: 0 0 auto;
                display: flex;
                flex-direction: column;
                gap: 2px;
                min-width: 0;
                max-width: 100%;
                padding: 3px 8px;
                border-left: 3px solid transparent;
                border-radius: 2px;
                background: rgba(255, 255, 255, 0.07);
            }
            .party-row.self {
                border-left-color: var(--pmd-gold, #ffd76a);
                background: rgba(255, 215, 106, 0.1);
            }
            .party-line {
                display: flex;
                align-items: baseline;
                justify-content: space-between;
                gap: 10px;
                min-width: 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.1;
                white-space: nowrap;
            }
            .party-name {
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .party-row.self .party-name {
                color: var(--pmd-gold, #ffd76a);
            }
            .party-state {
                flex: 0 0 auto;
                color: var(--pmd-info);
                font-size: calc(10px * var(--ui-font-scale, 1));
            }
            .party-row[data-status='playing'] .party-state,
            .party-row[data-status='finished'] .party-state {
                color: var(--pmd-ok);
            }
            .party-row[data-status='left'] .party-state,
            .party-row[data-status='failed'] .party-state {
                color: var(--pmd-warn);
            }
            /* A row that left keeps its place and its last score (so nobody
               else's row jumps), and loses only its emphasis. */
            .party-row[data-status='left'],
            .party-row[data-status='failed'] {
                background: none;
                border-left-style: dashed;
            }
            .party-stats {
                color: var(--rh-ink-dim);
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1.1;
                white-space: nowrap;
                font-variant-numeric: tabular-nums;
            }
            /* Under the joining panel there is no stage to fit: the panel's
               width, and the dancers wrap instead of scrolling. */
            :host([data-placement='joining']) .party {
                flex: 0 0 auto;
                width: min(660px, calc(var(--rh-bw) * 0.92));
                min-width: 0;
                max-height: none;
            }
            :host([data-placement='joining']) .party-list {
                flex-wrap: wrap;
            }

            /* Wide boxes: a column in the stage's left gutter, beside the
               combo tower and clear of it, the highway untouched. 1560 is
               the box content width (the box less 32px of padding) where
               that gutter first holds a 2-line row at body size: (box -
               stage) / 2 - 18px, ~300 design px. The width formula is that
               gutter — 100% here is the stage, its containing block. */
            @container rh-box (min-width: 1560px) {
                :host([data-placement='stage']) .party {
                    position: absolute;
                    top: 0;
                    right: calc(100% + 18px);
                    width: min(440px, calc((100cqi - 100%) / 2 - 18px));
                    min-width: 0;
                    max-height: 100%;
                }
                :host([data-placement='stage']) .party-list {
                    flex-direction: column;
                }
            }
        `,
    ],
})
export class RhythmPartyPanelComponent {
    private readonly trans = inject(TranslationService);

    /** The board's rows, in board order (`orderPartyRows`), already translated. */
    readonly rows = input.required<readonly PartyRowView[]>();
    /** An i18n key for the line under the title — why this run is not shared — or null. */
    readonly note = input<string | null>(null);
    readonly placement = input.required<RhythmPartyPlacement>();

    protected t(key: string): string {
        return this.trans.instant(key);
    }
}
