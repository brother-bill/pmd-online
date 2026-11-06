import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { BALANCE } from '../../../config/balance.config';
import { RHYTHM_LANES, laneNameKey, type RhythmLane } from '../../../config/rhythm.config';
import type { ActiveNote } from '../../../lib/minigames/rhythm/rhythm-machine';
import { poolNotes, type NotePool } from '../../../lib/minigames/rhythm/rhythm-render';
import { RhythmArrowComponent } from './rhythm-arrow.component';

/**
 * Where "now" is down a lane, as a fraction of the lane's height from the
 * top: the receptor's centre, and where a note's centre is at progress 1.
 * Stated once, here, and handed to the CSS as --rh-hit, so a note and its
 * receptor share one number and can never sit a few pixels apart.
 */
export const RHYTHM_HIT_FRACTION = 0.794;

/** One judgement on screen — the word, the early/late tag, and the burst in its lane. */
export interface RhythmJudgementFlash {
    id: number;
    lane: RhythmLane;
    text: string;
    kind: 'hit' | 'miss';
    judgement: string;
    /** `early` / `late` key, or '' when the hit was dead on (or a miss). */
    timing: string;
}

/**
 * The note highway (doc 26 §10.5, redrawn by doc 72 §5): four lanes, each
 * holding its receptor and its falling notes in ONE box, so a note and the
 * receptor it lands on are centred by the same rule — left 50%, top at
 * their fraction of the lane, translated by half their own size — and line
 * up exactly at any size, horizontally and vertically.
 *
 * The receptors are still the touch path (the class doc of
 * RhythmOverlayComponent): `pointerdown`, never a click, one named button
 * per lane, now ngx-ui's `libGameBtn` (ghost) with its chrome turned off by
 * its own tokens, so the focus ring is the app's and nothing is hand-rolled.
 *
 * Feedback, all decoration on top of the judgement WORD that carries the
 * meaning: the receptor fills in while pressed, a burst ring per hit (two
 * for a perfect), a red wash down a lane for a miss, and the receptors
 * breathe on the beat. Under reduced motion every one of those is an
 * opacity change only — nothing scales, nothing moves but the notes.
 *
 * Stateless: the overlay owns the run and hands over what to draw.
 *
 * ## What a frame costs (owner report 2026-11-06: a hot phone)
 *
 * The notes are the only thing that moves every frame, and they move by
 * `transform` alone: no `top`, so a frame is no layout, and each note is its
 * own compositor layer (`will-change: transform`) while it falls. Down the
 * lane is `cqh`, the lane's own height (it is a size container), which is
 * what lets a transform express "this far down the lane". The arrow's drop
 * shadow is drawn in the SVG, not a `filter`, so nothing re-filters a moving
 * layer. The arrows are POOLED (`poolNotes`): one element per slot, re-used
 * by every note through it, never one built and torn down per note. The
 * beat breath is set on the four receptor arrows, not on this host, where a
 * custom property restyled every element under it each frame.
 *
 * `lowEffects` (`RhythmEffectsService`: touch, or a Low video verdict) takes
 * off what is left that a phone pays for: the blurred glows (a lit
 * receptor's, a perfect's burst, the judgement's halo) and the notes'
 * growth as they fall, which re-rasterises a layer each frame in Safari.
 */
@Component({
    selector: 'app-rhythm-highway',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, RhythmArrowComponent],
    host: {
        class: 'highway',
        '[class.reduced]': 'reduced()',
        '[class.low-fx]': 'lowEffects()',
        '[style.--rh-hit]': 'hitPct',
        '[style.--rh-hit-f]': 'hitFraction',
    },
    template: `
        @for (lane of lanes; track lane) {
            <div class="lane" [attr.data-lane]="lane">
                <!-- The receptor first, so a note paints over it: the note
                     landing in its socket must stay readable at the moment
                     it is judged. -->
                <button
                    type="button"
                    libGameBtn
                    variant="ghost"
                    class="receptor"
                    [attr.data-lane]="lane"
                    [class.lit]="lit().has(lane)"
                    [attr.aria-label]="t(laneName(lane))"
                    (pointerdown)="tap($event, lane)"
                    (keydown.enter)="tap($event, lane)"
                    (keydown.space)="tap($event, lane)"
                >
                    <app-rhythm-arrow
                        class="receptor-arrow"
                        [lane]="lane"
                        [look]="lit().has(lane) ? 'note' : 'receptor'"
                        [style.--rh-beat]="beatPulse()"
                    />
                </button>
                <div class="falling" aria-hidden="true">
                    @for (flash of flashesByLane()[lane]; track flash.id) {
                        @if (flash.kind === 'miss') {
                            <span class="miss-wash"></span>
                        } @else {
                            <span class="burst" [attr.data-judgement]="flash.judgement"></span>
                        }
                    }
                    <!-- Tracked by SLOT, not by note: the pool (see the class doc). -->
                    @for (slot of pool()[lane]; track $index) {
                        <app-rhythm-arrow
                            class="note"
                            [class.idle]="slot === null"
                            [lane]="lane"
                            [shadow]="true"
                            [style.transform]="slot ? noteTransform(slot.progress) : null"
                            [style.opacity]="slot ? 0.7 + 0.3 * slot.strength : null"
                        />
                    }
                </div>
            </div>
        }

        @for (flash of flashes(); track flash.id) {
            <p class="judgement" [attr.data-judgement]="flash.judgement" aria-hidden="true">
                <span class="judgement-word">{{ flash.text }}</span>
                @if (flash.timing) {
                    <span class="timing">{{ t(flash.timing) }}</span>
                }
            </p>
        }
        @if (combo() >= 2 && !leadIn()) {
            <p class="combo" aria-hidden="true">
                <span class="combo-count">{{ combo() }}</span>
                <span class="combo-word">{{ t('story.rhythm.ui.comboWord') }}</span>
            </p>
        }

        @if (leadIn() && !trouble()) {
            <div class="countdown" aria-hidden="true">
                <div class="title-card">
                    <p class="card-kicker">{{ t('story.rhythm.ui.nowPlaying') }}</p>
                    <p class="card-title">{{ title() }}</p>
                    @if (credit()) {
                        <p class="card-credit">{{ credit() }}</p>
                    }
                </div>
                <span class="countdown-num">{{ countdown() }}</span>
                <span class="countdown-word">{{ t('story.rhythm.ui.getReady') }}</span>
            </div>
        }

        <!-- The shared music stopped (stalled) or was never allowed to start
             (blocked). Over the upper lanes only: the receptors stay clear,
             and tapping one is itself a gesture that retries. Not focused
             when it appears: mid-song a keyboard player's focus is theirs. -->
        @if (trouble(); as trouble) {
            <div class="sync-overlay" [attr.data-trouble]="trouble">
                <p class="sync-text">
                    {{ t(trouble === 'blocked' ? 'story.rhythm.ui.tapToPlay' : 'story.rhythm.sync.stalled') }}
                </p>
                @if (trouble === 'blocked') {
                    <button type="button" libGameBtn class="action" (click)="retry.emit()">
                        {{ t('story.rhythm.sync.startMusic') }}
                    </button>
                }
            </div>
        }
    `,
    styles: [
        `
            :host {
                position: relative;
                display: flex;
                gap: 8px;
                width: var(--rh-highway-w);
                padding: 8px;
                box-sizing: border-box;
                /* A HUD panel deepened to ~0.9: this is read at speed over
                   six moving spotlights, a label is only glanced at. */
                background:
                    linear-gradient(180deg, rgba(6, 10, 26, 0.5) 0%, rgba(6, 10, 26, 0.78) 100%),
                    var(--rh-panel-bg);
                border: var(--rh-panel-border);
                border-radius: var(--rh-radius);
                overflow: hidden;
            }
            .lane {
                position: relative;
                flex: 1 1 0;
                min-width: 0;
                /* A size container, so the arrow is a share of the LANE —
                   its width, capped by its height on a squat phone box. */
                container-type: size;
                --rh-arrow: min(72cqw, 22cqh, 104px);
                border-radius: 3px;
                background: linear-gradient(
                    180deg,
                    transparent 0%,
                    rgba(255, 255, 255, 0.04) 60%,
                    color-mix(in srgb, var(--rh-lane) 16%, transparent) 100%
                );
                box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.1);
            }
            /* The hit band, behind the receptor: "now" is a line under the
               sockets, never one drawn through them. */
            .lane::before {
                content: '';
                position: absolute;
                left: 0;
                right: 0;
                top: var(--rh-hit);
                height: calc(var(--rh-arrow) * 0.9);
                transform: translateY(-50%);
                background: rgba(255, 255, 255, 0.07);
                border-block: 2px solid rgba(255, 255, 255, 0.18);
            }
            [data-lane='left'] {
                --rh-lane: #7fe0ff;
            }
            [data-lane='down'] {
                --rh-lane: var(--pmd-gold, #ffd76a);
            }
            [data-lane='up'] {
                --rh-lane: #ff9de2;
            }
            [data-lane='right'] {
                --rh-lane: #9dffb0;
            }

            /* The receptor: the whole lane's width (a big thumb target),
               centred on the hit line, its arrow centred inside it. 56 design
               px is 24 real px at the magnification floor (2.5.8). */
            .receptor {
                --lib-game-btn-bg: transparent;
                --lib-game-btn-border-width: 0;
                --lib-game-btn-padding: 0;
                --lib-game-btn-min-height: 56px;
                --lib-game-btn-active-x: 0;
                --lib-game-btn-active-y: 0;
                position: absolute;
                left: 0;
                right: 0;
                top: var(--rh-hit);
                transform: translateY(-50%);
                min-width: 56px;
                min-height: 56px;
                height: calc(var(--rh-arrow) + 16px);
                display: flex;
                align-items: center;
                justify-content: center;
                padding: 0;
                border: 0;
                background: transparent;
                color: var(--rh-lane);
                pointer-events: auto;
                touch-action: manipulation;
                cursor: pointer;
            }
            .receptor-arrow {
                width: var(--rh-arrow);
                height: var(--rh-arrow);
                flex: 0 0 auto;
                opacity: 0.82;
                transform: scale(calc(1 + 0.07 * var(--rh-beat, 0)));
            }
            .receptor.lit .receptor-arrow {
                opacity: 1;
                transform: scale(1.1);
                filter: drop-shadow(0 0 10px var(--rh-lane));
            }
            .falling {
                position: absolute;
                inset: 0;
                pointer-events: none;
            }
            /* Placed by transform alone (noteTransform): top-left of the
               lane's centre line, then down it in cqh. */
            .note {
                position: absolute;
                left: 50%;
                top: 0;
                width: var(--rh-arrow);
                height: var(--rh-arrow);
                will-change: transform;
            }
            /* A pooled slot with no note in it: kept, not drawn, no layer. */
            .note.idle {
                visibility: hidden;
                will-change: auto;
            }

            /* Feedback in the lane, centred on the receptor like a note. */
            .burst {
                position: absolute;
                left: 50%;
                top: var(--rh-hit);
                width: calc(var(--rh-arrow) * 1.25);
                height: calc(var(--rh-arrow) * 1.25);
                border: 5px solid var(--rh-lane);
                border-radius: 50%;
                box-sizing: border-box;
                transform: translate(-50%, -50%);
                opacity: 0;
                animation: burst 340ms ease-out;
            }
            .burst[data-judgement='perfect'] {
                border-color: #fff4c4;
                box-shadow:
                    0 0 0 4px var(--rh-lane),
                    0 0 22px var(--rh-lane);
            }
            .miss-wash {
                position: absolute;
                inset: 35% 0 0;
                background: linear-gradient(180deg, transparent, rgba(255, 80, 80, 0.4));
                opacity: 0;
                animation: fade 380ms ease-out;
            }
            @keyframes burst {
                0% {
                    transform: translate(-50%, -50%) scale(0.7);
                    opacity: 1;
                }
                100% {
                    transform: translate(-50%, -50%) scale(1.45);
                    opacity: 0;
                }
            }
            @keyframes fade {
                0% {
                    opacity: 1;
                }
                100% {
                    opacity: 0;
                }
            }

            /* The judgement and the combo: the middle of the highway, where
               the eye already is between notes. */
            .judgement,
            .combo {
                position: absolute;
                left: 0;
                right: 0;
                margin: 0;
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 2px;
                text-align: center;
                text-shadow:
                    3px 3px 0 #000,
                    0 0 18px rgba(0, 0, 0, 0.95);
                pointer-events: none;
            }
            .judgement {
                top: 36%;
                color: #fff;
                animation: judge-pop 520ms ease-out forwards;
            }
            .judgement-word {
                font-size: calc(26px * var(--ui-font-scale, 1));
                line-height: 0.8;
                letter-spacing: 0.04em;
            }
            .timing {
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1;
                color: var(--rh-ink-dim);
                letter-spacing: 0.1em;
            }
            .judgement[data-judgement='perfect'] .judgement-word {
                color: #ffe9a8;
                font-size: calc(31px * var(--ui-font-scale, 1));
            }
            .judgement[data-judgement='great'] .judgement-word {
                color: #9dffb0;
            }
            .judgement[data-judgement='good'] .judgement-word {
                color: #7fe0ff;
            }
            .judgement[data-judgement='miss'] .judgement-word {
                color: #ff8f8f;
            }
            .combo {
                top: 50%;
                opacity: 0.92;
            }
            .combo-count {
                font-size: calc(22px * var(--ui-font-scale, 1));
                line-height: 0.8;
                font-variant-numeric: tabular-nums;
            }
            .combo-word {
                font-size: calc(9px * var(--ui-font-scale, 1));
                line-height: 1;
                letter-spacing: 0.16em;
                color: var(--rh-ink-dim);
            }
            @keyframes judge-pop {
                0% {
                    transform: translateY(8px) scale(0.84);
                    opacity: 0;
                }
                20% {
                    transform: translateY(0) scale(1.08);
                    opacity: 1;
                }
                60% {
                    transform: none;
                    opacity: 1;
                }
                100% {
                    transform: translateY(-10px);
                    opacity: 0;
                }
            }

            /* The count-in, with the song's title card on top. */
            /* Above the receptors, never over them: the player sees where
               the arrows will land while the count runs. */
            .countdown {
                position: absolute;
                inset: 0 0 calc((1 - var(--rh-hit-f)) * 100% + 64px);
                container-type: size;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                gap: 10px;
                padding: 12px;
                background: rgba(4, 6, 18, 0.62);
                text-align: center;
                pointer-events: none;
            }
            .countdown p {
                margin: 0;
            }
            .title-card {
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 6px;
                max-width: 100%;
                padding: 10px 18px;
                border: min(calc(4px * var(--ui-font-scale, 1)), 10px) solid #f8f8f8;
                border-image: var(--pmd-menu-border);
                background: var(--pmd-dialog-frame-bg, rgba(16, 24, 48, 0.97));
                animation: card-in 420ms ease-out;
            }
            .card-kicker {
                color: var(--rh-ink-dim);
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1;
                letter-spacing: 0.14em;
            }
            .card-title {
                color: var(--pmd-gold, #ffd76a);
                font-size: min(calc(24px * var(--ui-font-scale, 1)), calc(var(--rh-bh) * 0.07));
                line-height: 0.85;
            }
            .card-credit {
                color: var(--rh-ink-dim);
                font-size: calc(9px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }
            /* A squat highway (a phone held upright) keeps the count; the
               song's name is in the top bar for the whole run anyway. */
            @container (max-height: 260px) {
                .title-card,
                .countdown-word {
                    display: none;
                }
            }
            @keyframes card-in {
                0% {
                    transform: translateY(-12px);
                    opacity: 0;
                }
                100% {
                    transform: none;
                    opacity: 1;
                }
            }
            .countdown-num {
                width: min(clamp(70px, calc(var(--rh-bh) * 0.12), 132px), 60cqh);
                height: min(clamp(70px, calc(var(--rh-bh) * 0.12), 132px), 60cqh);
                flex: 0 0 auto;
                display: flex;
                align-items: center;
                justify-content: center;
                border: 5px solid var(--pmd-gold, #ffd76a);
                border-radius: 50%;
                color: var(--pmd-gold, #ffd76a);
                font-size: min(calc(48px * var(--ui-font-scale, 1)), calc(var(--rh-bh) * 0.13), 45cqh);
                line-height: 0.7;
                font-variant-numeric: tabular-nums;
            }
            .countdown-word {
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            .sync-overlay {
                position: absolute;
                left: 8px;
                right: 8px;
                top: 10%;
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 10px;
                padding: 10px 12px;
                background: var(--rh-panel-bg);
                border: var(--rh-panel-border);
                border-radius: var(--rh-radius);
                text-align: center;
                pointer-events: none;
            }
            .sync-text {
                margin: 0;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }
            .action {
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.2;
                padding: 8px 16px;
                min-width: 56px;
                min-height: 56px;
                pointer-events: auto;
                touch-action: manipulation;
            }

            /* Reduced motion: decoration goes to opacity only. The notes
               still fall (that IS the game); nothing pulses, pops or grows. */
            :host(.reduced) .receptor-arrow,
            :host(.reduced) .receptor.lit .receptor-arrow {
                transform: none;
                filter: none;
            }
            :host(.reduced) .burst {
                animation-name: fade;
            }
            :host(.reduced) .judgement {
                animation-name: fade;
                animation-timing-function: steps(1, end);
            }
            :host(.reduced) .title-card {
                animation: none;
            }

            /* The lower-effects path (touch, or a Low video verdict): no
               blurred glow anywhere, a hard edge instead of a halo. */
            :host(.low-fx) .receptor.lit .receptor-arrow {
                filter: none;
            }
            :host(.low-fx) .burst[data-judgement='perfect'] {
                box-shadow: 0 0 0 4px var(--rh-lane);
            }
            :host(.low-fx) .judgement,
            :host(.low-fx) .combo {
                text-shadow: 3px 3px 0 #000;
            }
            @media (prefers-reduced-motion: reduce) {
                .receptor-arrow,
                .receptor.lit .receptor-arrow {
                    transform: none;
                }
                .burst,
                .judgement,
                .title-card {
                    animation-name: fade;
                }
            }
        `,
    ],
})
export class RhythmHighwayComponent {
    private readonly trans = inject(TranslationService);

    readonly notes = input.required<readonly ActiveNote[]>();
    readonly lit = input<ReadonlySet<RhythmLane>>(new Set());
    readonly flashes = input<readonly RhythmJudgementFlash[]>([]);
    readonly combo = input(0);
    readonly leadIn = input(false);
    readonly countdown = input(0);
    readonly trouble = input<'blocked' | 'stalled' | null>(null);
    readonly title = input('');
    readonly credit = input('');
    /**
     * The receptors' breath, 0..1 (1 on the beat): `beatPulseLevel`, already
     * 0 under reduced motion. Stepped, so it restyles a few times a beat.
     */
    readonly beatPulse = input(0);
    readonly reduced = input(false);
    /** The lower-effects path (`RhythmEffectsService`). */
    readonly lowEffects = input(false);

    /** A receptor pressed — by pointer, or Enter/Space on a focused one. */
    readonly tapLane = output<{ event: Event; lane: RhythmLane }>();
    /** The blocked start's "Start the music". */
    readonly retry = output<void>();

    protected readonly lanes = RHYTHM_LANES;
    protected readonly hitPct = `${RHYTHM_HIT_FRACTION * 100}%`;
    protected readonly hitFraction = String(RHYTHM_HIT_FRACTION);

    protected t(key: string, params?: Record<string, string | number>): string {
        return this.trans.instant(key, params);
    }

    protected laneName(lane: RhythmLane): string {
        return laneNameKey(lane);
    }

    /** Each lane's note slots, grown as needed and never shrunk (`poolNotes`). */
    protected readonly pool = linkedSignal<readonly ActiveNote[], NotePool>({
        source: this.notes,
        computation: (notes, previous) => poolNotes(notes, previous?.value ?? null, BALANCE.stadiumRender.minNoteSlots),
    });

    protected readonly flashesByLane = computed(() => {
        const out = {} as Record<RhythmLane, RhythmJudgementFlash[]>;
        for (const lane of RHYTHM_LANES) out[lane] = [];
        for (const flash of this.flashes()) out[flash.lane].push(flash);
        return out;
    });

    /**
     * Progress → the note's centre down the lane, %. At 1 it is exactly the
     * receptor's centre (RHYTHM_HIT_FRACTION); a late note keeps falling.
     */
    protected notePercent(progress: number): number {
        return Math.min(99, progress * RHYTHM_HIT_FRACTION * 100);
    }

    /**
     * Down the lane (`cqh`: a percent of the lane's height), centred on its
     * own middle like the receptor, and growing as it falls: the last 150ms
     * decide the judgement, so that is where it changes most. No growth
     * under reduced motion or on the lower-effects path.
     */
    protected noteTransform(progress: number): string {
        const down = `translateY(${this.notePercent(progress).toFixed(2)}cqh) translate(-50%, -50%)`;
        if (this.reduced() || this.lowEffects()) return down;
        const scale = 0.8 + 0.2 * Math.max(0, Math.min(1, progress));
        return `${down} scale(${scale.toFixed(3)})`;
    }

    protected tap(event: Event, lane: RhythmLane): void {
        this.tapLane.emit({ event, lane });
    }
}
