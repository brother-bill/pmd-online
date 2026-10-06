import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';

import type { RhythmParticipantRow } from '../../../../core/services/rhythm/rhythm-session.service';
import { BALANCE } from '../../../config/balance.config';
import { LANE_GLYPH, RHYTHM_LANES, type RhythmLane } from '../../../config/rhythm.config';
import type { BeatmapNote } from '../../../lib/minigames/rhythm/beatmap';
import type { RhythmJudgement } from '../../../lib/minigames/rhythm/rhythm-scoring';
import type { RhythmHit } from '../../../lib/minigames/rhythm/rhythm-sync';

/** One judged note of somebody else's, placed on their preview lane. */
export interface PeerPip {
    /** The note's index in the chart — stable, so the DOM tracks by it. */
    note: number;
    judgement: RhythmJudgement;
    /** Down the lane, %: 0 is now (the glyph edge), 100 a whole window ago. */
    at: number;
}

export interface PeerLaneColumn {
    lane: RhythmLane;
    glyph: string;
    pips: readonly PeerPip[];
}

/** One dancer's strip, ready to draw: every string already translated. */
export interface PeerLaneView {
    peerId: string;
    name: string;
    /** Their running score and combo, the board's compact line. */
    stats: string;
    lanes: readonly PeerLaneColumn[];
}

/**
 * Which dancers get a preview lane, in strip order: never ourselves, party
 * mates before anybody who has left the party room, and within each, join
 * order — where in the song they came in, then the order the session first
 * heard them (`participants`' own order). At most `max`.
 *
 * Like the board, never by score: a lane that jumps while it is being
 * watched is a lane nobody can watch. A dancer who leaves the RUN keeps
 * their place; one who leaves the party drops behind those still in it.
 */
export function pickPeerLanes(
    rows: readonly RhythmParticipantRow[],
    isPartyMate: (peerId: string) => boolean,
    max: number = BALANCE.stadiumSync.peerLanesShown,
): RhythmParticipantRow[] {
    return rows
        .map((row, heard) => ({ row, heard, mate: isPartyMate(row.peerId) }))
        .filter(entry => !entry.row.self)
        .sort(
            (a, b) =>
                Number(b.mate) - Number(a.mate) ||
                a.row.joinPositionMs - b.row.joinPositionMs ||
                a.heard - b.heard,
        )
        .slice(0, Math.max(0, max))
        .map(entry => entry.row);
}

/**
 * A dancer's hits as pips, per lane, at each NOTE's chart time on OUR song
 * clock: the window is [songMs − windowMs, songMs], sliding. A hit reaches us
 * ~0.5–0.8 s after it happened, so placing it at when it was played (rather
 * than when it arrived) is what puts it where it belongs instead of late.
 * A note our clock has not reached yet (a peer a hair ahead of us, or an
 * early hit) sits on the now edge.
 *
 * `reduced` (prefers-reduced-motion): nothing slides. Each lane shows only
 * its latest hit still inside the window, on the now edge, until it ages out.
 */
export function peerLanePips(
    hits: readonly RhythmHit[],
    notes: readonly BeatmapNote[],
    songMs: number,
    reduced: boolean,
    windowMs: number = BALANCE.stadiumSync.peerLaneWindowMs,
): PeerLaneColumn[] {
    const byLane = new Map<RhythmLane, PeerPip[]>(RHYTHM_LANES.map(lane => [lane, []]));
    const latest = new Map<RhythmLane, number>();
    const seen = new Set<number>();
    for (const hit of hits) {
        const note = notes[hit.note];
        if (!note || seen.has(hit.note)) continue;
        const age = songMs - note.timeMs;
        if (age > windowMs) continue;
        seen.add(hit.note);
        const at = reduced ? 0 : (Math.max(0, age) / windowMs) * 100;
        byLane.get(note.lane)!.push({ note: hit.note, judgement: hit.judgement, at });
        latest.set(note.lane, Math.max(latest.get(note.lane) ?? -1, hit.note));
    }
    return RHYTHM_LANES.map(lane => {
        const pips = byLane.get(lane)!;
        return {
            lane,
            glyph: LANE_GLYPH[lane],
            pips: reduced ? pips.filter(pip => pip.note === latest.get(lane)) : pips,
        };
    });
}

/**
 * The other dancers' preview lanes (doc 26 §10.6): one compact strip per
 * peer — up to `peerLanesShown` of them, picked by `pickPeerLanes` — with
 * their name, running score and combo, and the four lanes showing their
 * recent judgements as pips, sliding down from the lane glyphs the way a
 * note falls past the hit line.
 *
 * Presentational only, and its own component for the overlay's style budget
 * (angular.json `anyComponentStyle`). The board (`RhythmPartyPanelComponent`)
 * still lists everybody.
 *
 * `aria-hidden`, and announces nothing: the board's rows already carry a
 * sentence per dancer for a screen reader, and these lanes are never the
 * only cue for anything — the player's own judgement and the live region do
 * not change. Not colour-only either (1.4.1): a judgement is a SHAPE (a
 * diamond for perfect, a dot for great, a ring for good, a cross for a miss)
 * before it is a colour, and a lane is its position and its `LANE_GLYPH`.
 *
 * Placement, the board's rules mirrored: on a wide box a column in the
 * stage's RIGHT gutter, beside the score tower (the board has the left one);
 * on a narrow one a strip beside the board's, in the overlay's `.stage-top`
 * row, which takes its height from the highway — never from the receptors,
 * the topbar's Leave or the results. The host is `display: contents` so the
 * container query resolves against the overlay's `rh-box`, as the board's
 * does, and the `--rh-*` tokens are the overlay's, inherited.
 */
@Component({
    selector: 'app-rhythm-peer-lanes',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (views().length > 0) {
            <section class="peers" aria-hidden="true">
                @for (peer of views(); track peer.peerId) {
                    <div class="peer" [attr.data-peer]="peer.peerId">
                        <p class="peer-line">
                            <span class="peer-name">{{ peer.name }}</span>
                            <span class="peer-stats">{{ peer.stats }}</span>
                        </p>
                        <div class="track">
                            @for (column of peer.lanes; track column.lane) {
                                <div class="lane" [attr.data-lane]="column.lane">
                                    <span class="lane-glyph">{{ column.glyph }}</span>
                                    <div class="rail">
                                        @for (pip of column.pips; track pip.note) {
                                            <span
                                                class="pip"
                                                [attr.data-judgement]="pip.judgement"
                                                [style.top.%]="pip.at"
                                            ></span>
                                        }
                                    </div>
                                </div>
                            }
                        </div>
                    </div>
                }
            </section>
        }
    `,
    styles: [
        `
            :host {
                display: contents;
            }

            /* Narrow by default: an item of the overlay's .stage-top row,
               beside the board's strip, with the dancers side by side. It
               never sets its own height past the row's, which the overlay
               caps against the highway. */
            .peers {
                box-sizing: border-box;
                flex: 1.2 1 0;
                display: flex;
                gap: 8px;
                min-width: 0;
                min-height: 0;
                max-height: 100%;
                margin: 0;
                padding: 4px 8px;
                background: var(--rh-panel-bg);
                border: var(--rh-panel-border);
                border-radius: var(--rh-radius);
                overflow: hidden;
            }
            .peer {
                flex: 1 1 0;
                display: flex;
                flex-direction: column;
                gap: 2px;
                min-width: 0;
            }
            .peer-line {
                display: flex;
                align-items: baseline;
                justify-content: space-between;
                gap: 6px;
                min-width: 0;
                margin: 0;
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1.1;
                white-space: nowrap;
            }
            .peer-name {
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .peer-stats {
                flex: 0 0 auto;
                color: var(--rh-ink-dim);
                font-variant-numeric: tabular-nums;
            }
            .track {
                display: flex;
                gap: 3px;
                height: 38px;
            }
            .lane {
                flex: 1 1 0;
                display: flex;
                flex-direction: column;
                align-items: center;
                min-width: 0;
                border-radius: 2px;
                background: rgba(255, 255, 255, 0.06);
                box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.14);
            }
            /* The now edge, like a receptor: the pips fall out of it. */
            .lane-glyph {
                flex: 0 0 auto;
                width: 100%;
                border-bottom: 2px solid rgba(255, 255, 255, 0.5);
                color: var(--rh-ink-dim);
                font-size: calc(9px * var(--ui-font-scale, 1));
                line-height: 1.2;
                text-align: center;
            }
            /* Inset by half a pip at each end, so a pip at 0% or 100% is
               whole rather than clipped. */
            .rail {
                position: relative;
                flex: 1 1 auto;
                width: 100%;
                margin: 5px 0;
            }
            /* Shape first, colour second (1.4.1). The colours are the
               overlay's own judgement words'. */
            .pip {
                position: absolute;
                left: 50%;
                box-sizing: border-box;
                width: 10px;
                height: 10px;
                margin: -5px 0 0 -5px;
            }
            .pip[data-judgement='perfect'] {
                width: 9px;
                height: 9px;
                margin: -4.5px 0 0 -4.5px;
                background: #ffe9a8;
                transform: rotate(45deg);
            }
            .pip[data-judgement='great'] {
                border-radius: 50%;
                background: #9dffb0;
            }
            .pip[data-judgement='good'] {
                border: 2px solid #7fe0ff;
                border-radius: 50%;
            }
            .pip[data-judgement='miss']::before,
            .pip[data-judgement='miss']::after {
                content: '';
                position: absolute;
                top: 4px;
                left: -1px;
                width: 12px;
                height: 2px;
                background: #ff8f8f;
                transform: rotate(45deg);
            }
            .pip[data-judgement='miss']::after {
                transform: rotate(-45deg);
            }

            /* Wide boxes: a column in the stage's right gutter, beside the
               score tower and clear of it — the board's left-gutter rule
               mirrored (see its 1560 for where the gutter holds a column).
               100% is the stage, the containing block. */
            @container rh-box (min-width: 1560px) {
                .peers {
                    position: absolute;
                    top: 0;
                    left: calc(100% + 18px);
                    flex-direction: column;
                    gap: 10px;
                    width: min(440px, calc((100cqi - 100%) / 2 - 18px));
                    padding: 8px 10px;
                    overflow: auto;
                }
                .peer {
                    flex: 0 0 auto;
                    gap: 4px;
                }
                .peer-line {
                    font-size: calc(11px * var(--ui-font-scale, 1));
                }
                .track {
                    height: 104px;
                    gap: 6px;
                }
            }
        `,
    ],
})
export class RhythmPeerLanesComponent {
    private readonly trans = inject(TranslationService);

    /** The run's scoreboard rows (`RhythmService.participants`), ourselves included. */
    readonly rows = input.required<readonly RhythmParticipantRow[]>();
    /** `RhythmService.peerHits`. */
    readonly hits = input.required<ReadonlyMap<string, readonly RhythmHit[]>>();
    /** The chart's notes, which a hit's index points into. */
    readonly notes = input.required<readonly BeatmapNote[]>();
    /** Our song clock (`RhythmService.songMs`). */
    readonly songMs = input.required<number>();
    /** prefers-reduced-motion: pips appear in place and do not slide. */
    readonly reduced = input(false);
    /** `RhythmService.isPartyMate`. */
    readonly partyMate = input<(peerId: string) => boolean>(() => true);

    private readonly picked = computed(() => pickPeerLanes(this.rows(), this.partyMate()));

    protected readonly views = computed<PeerLaneView[]>(() => {
        const hits = this.hits();
        const notes = this.notes();
        const songMs = this.songMs();
        const reduced = this.reduced();
        return this.picked().map(row => ({
            peerId: row.peerId,
            name: row.name?.trim() || this.trans.instant('story.rhythm.party.unnamed'),
            stats: this.trans.instant('story.rhythm.party.stats', { score: row.score, combo: row.combo }),
            lanes: peerLanePips(hits.get(row.peerId) ?? [], notes, songMs, reduced),
        }));
    });
}
