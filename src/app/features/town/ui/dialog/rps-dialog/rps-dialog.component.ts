import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';

import { BALANCE } from '../../../../../shared/config/balance.config';
import { ServerClock } from '../../../../../core/services/clock/server-clock.service';
import { MINIGAME_VISITS } from '../../../../../core/services/play-numbers/minigame-visits';
import {
    DEFAULT_RPS_OPPONENT,
    getRpsOpponent,
    type RpsOpponentDef,
} from '../../../../../shared/config/town/rps-opponents';
import {
    RPS_THROWS,
    dailyTell,
    freshMatchSeed,
    isDecided,
    matchResult,
    playRound,
    startMatch,
    type RpsMatch,
    type RpsMatchResult,
    type RpsOutcome,
    type RpsThrow,
} from '../../../../../shared/lib/minigames/rock-paper-scissors';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

export interface RpsDialogData {
    /** `RPS_OPPONENTS` id. Defaults to the first row. */
    opponentId?: string;
    /** Fixed set seed (replay, specs). Minted fresh per set otherwise. */
    seed?: number;
    /** Game day key the tell is drawn from. Defaults to `ServerClock.gameDay()`. */
    dayKey?: string;
    /**
     * Called the instant a set settles — the delivery that cannot be missed.
     *
     * `ref.closed` carries the same result and is the normal path, but CDK
     * owns Escape and the backdrop, the dialog layer owns the pad's B
     * button, and a scene handoff calls `closeAll()`: every one of those
     * closes with `undefined`, which would silently drop a set the player
     * actually finished. A caller that records anything should use this and
     * treat the close value as a convenience.
     */
    onResult?: (result: RpsMatchResult) => void;
}

/** Literal key maps, not template literals: the story-key scanner reads these. */
const THROW_KEYS: Record<RpsThrow, string> = {
    rock: 'story.rps.throw.rock',
    paper: 'story.rps.throw.paper',
    scissors: 'story.rps.throw.scissors',
};

const RESULT_KEYS: Record<RpsOutcome, string> = {
    win: 'story.rps.ui.result-win',
    loss: 'story.rps.ui.result-loss',
    draw: 'story.rps.ui.result-draw',
};

/** Decoration only — every one of these is mirrored by a keyed word. */
const THROW_GLYPHS: Record<RpsThrow, string> = {
    rock: '✊',
    paper: '✋',
    scissors: '✌',
};

/**
 * Rock-paper-scissors against a member of the cast (design doc 21 §4).
 *
 * Self-contained and callable: open it, and `ref.closed` emits an
 * `RpsMatchResult` (`won`, the score, every round, the seed) or `undefined`
 * if the player walked out mid-set. It gates nothing by itself — what a win
 * unlocks is the progression design's call, and wiring it here would bake a
 * guess into the minigame.
 *
 * **Offline by construction.** Nothing in this dialog or anything under it
 * reads the network: the tell is computed locally from the game day key
 * (doc 21 §6 fallback 1 — the same pure function api-time would run), the
 * hands come from a locally minted seed, and no result is written anywhere
 * until a caller decides to. With the server down the set plays, scores and
 * returns exactly as it does with the server up.
 *
 * **Accessibility (WCAG 2.2 AA).** The three throws are ordinary focusable
 * `.lib-game-btn`s inside the dialog frame, so all three input worlds are
 * already served: Tab/arrows + Enter from a keyboard, `DialogService`'s
 * roving d-pad + A from a controller, and a tap on a 44px target. Outcome
 * is never carried by colour, animation or the hand glyphs — those are
 * `aria-hidden` decoration over keyed words — and every round and set
 * result lands in a `role="status"` live region. The reveal animation is
 * pure ornament: the text is in the DOM before it starts, it moves by
 * `--ui-motion-shift` (0 under the app's reduced-motion opt-out), and
 * nothing is gated on it finishing.
 */
@Component({
    selector: 'app-rps-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.rps.title')">
            <h2 class="title" pmdDialogHeader>{{ t('story.rps.title') }}</h2>

            <p class="speaker" pmdDialogHeader>
                <span class="who">{{ line(opponentKey('name')) }}:</span>
                {{ speakerLine() }}
            </p>

            <p class="tell">
                <span class="tell-label">{{ t('story.rps.ui.tell-label') }}</span>
                {{ line(opponentKey('tell'), { throw: throwName(match().tell) }) }}
            </p>

            <p class="score">
                {{
                    t('story.rps.ui.score', {
                        you: match().playerScore,
                        them: match().opponentScore,
                        opponent: line(opponentKey('name')),
                    })
                }}
                <span class="first-to">
                    {{ t('story.rps.ui.first-to', { n: match().winsNeeded }) }}
                </span>
            </p>

            <!-- The board: last round's two hands, as words plus decoration.
                 Tracked by round so each round mints new elements and the
                 deal animation replays; nothing reads the animation. -->
            <div class="table" [style.--rps-reveal-ms]="revealMs + 'ms'">
                @for (hand of hands(); track hand.id) {
                    <div class="hand">
                        <span class="hand-glyph" aria-hidden="true">{{ glyph(hand.throw) }}</span>
                        <span class="hand-text">
                            {{
                                t('story.rps.ui.threw', { who: hand.who, throw: throwName(hand.throw) })
                            }}
                        </span>
                    </div>
                } @empty {
                    <p class="empty">{{ t('story.rps.ui.choose') }}</p>
                }
            </div>

            <!-- The one announcement channel: round result, then set result. -->
            <p class="announce" role="status">{{ announcement() }}</p>

            <div class="footer" pmdDialogFooter>
                @if (!decided()) {
                    <ul class="throws" [attr.aria-label]="t('story.rps.ui.choose')">
                        @for (option of throws; track option) {
                            <li>
                                <button
                                    type="button"
                                    libGameBtn variant="secondary" class="throw"
                                    [attr.aria-label]="throwName(option)"
                                    (click)="throwHand(option)"
                                >
                                    <span class="throw-glyph" aria-hidden="true">
                                        {{ glyph(option) }}
                                    </span>
                                    <span class="throw-text">{{ throwName(option) }}</span>
                                </button>
                            </li>
                        }
                    </ul>
                } @else {
                    <button type="button" libGameBtn class="action" (click)="playAgain()">
                        {{ t('story.rps.ui.again') }}
                    </button>
                }
                <button type="button" libGameBtn variant="secondary" class="action" (click)="leave()">
                    {{ decided() ? t('story.rps.ui.done') : t('story.rps.ui.leave') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 380px;
            }
            .title {
                margin: 0 0 4px;
                font-size: calc(14px * var(--ui-font-scale, 1));
            }
            .speaker {
                margin: 0 0 8px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }
            .who {
                color: var(--pmd-gold-bright);
            }
            .tell {
                margin: 0 0 6px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                border-left: 2px solid var(--pmd-gold);
                padding-left: 6px;
            }
            .tell-label {
                display: block;
                font-size: max(var(--ui-text-floor, 0px), calc(9px * var(--ui-font-scale, 1)));
                text-transform: uppercase;
                letter-spacing: 0.08em;
                opacity: 0.8;
            }
            .score {
                margin: 0 0 8px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                color: var(--pmd-gold-bright);
            }
            .first-to {
                display: block;
                color: inherit;
                opacity: 0.75;
                font-size: max(var(--ui-text-floor, 0px), calc(9px * var(--ui-font-scale, 1)));
            }
            .table {
                display: flex;
                flex-direction: column;
                gap: 4px;
                min-height: calc(46px * var(--ui-font-scale, 1));
                margin-bottom: 6px;
            }
            .hand {
                display: flex;
                align-items: center;
                gap: 8px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                /* Line box stated, never left to normal: this row mixes the
                   game font with a fallback-face glyph inside a zoomed pane,
                   and a re-resolved normal line box stops tracking the
                   viewport (CLAUDE.md). */
                line-height: 1.2;
            }
            .hand-glyph,
            .throw-glyph {
                /* The hand glyphs are not in Pokemon-MD, so they are sized by
                   the fallback face. An explicit line box keeps that from
                   re-rounding the row's height at every magnification
                   (CLAUDE.md — line boxes in screen space). */
                font-family: sans-serif;
                line-height: 1.2;
                font-size: calc(14px * var(--ui-font-scale, 1));
            }
            /* Decoration only: the hand's words are already in the DOM, and
               --ui-motion-shift (0 under the reduced-motion opt-out) takes
               the movement out while leaving the fade. */
            .hand {
                animation: rps-deal var(--rps-reveal-ms, 550ms) ease-out;
            }
            @keyframes rps-deal {
                from {
                    opacity: 0;
                    transform: translateX(calc(-12px * var(--ui-motion-shift, 1)));
                }
                to {
                    opacity: 1;
                    transform: none;
                }
            }
            .empty {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                opacity: 0.8;
            }
            .announce {
                margin: 0 0 6px;
                min-height: calc(13px * var(--ui-font-scale, 1));
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                color: var(--pmd-gold-bright);
            }
            .footer {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                flex-wrap: wrap;
            }
            .throws {
                display: flex;
                gap: 6px;
                list-style: none;
                margin: 0;
                padding: 0;
            }
            .throw {
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 2px;
                /* 44px pointer target (WCAG 2.5.8) before the pane zoom. */
                min-width: calc(44 * var(--ui-real-px, 1px));
                min-height: calc(44 * var(--ui-real-px, 1px));
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                padding: 6px 8px;
            }
            .action {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                padding: 6px 12px;
            }
        `,
    ],
})
export class RpsDialogComponent {
    protected readonly dialogRef = inject<DialogRef<RpsMatchResult | undefined>>(DialogRef);
    private readonly data = inject<RpsDialogData | undefined>(DIALOG_DATA, { optional: true });
    private readonly trans = inject(TranslationService);
    private readonly serverClock = inject(ServerClock);
    /** This talk with the opponent, for the player numbers. A round of it is a whole set. */
    private readonly visit = inject(MINIGAME_VISITS).open('rock-paper-scissors');

    protected readonly throws = RPS_THROWS;
    protected readonly revealMs = BALANCE.rpsRevealMs;

    private readonly opponent: RpsOpponentDef =
        getRpsOpponent(this.data?.opponentId ?? '') ?? DEFAULT_RPS_OPPONENT;
    /**
     * The day the tell belongs to, resolved ONCE at open. The game day,
     * because the tell is shared content — everyone playing today hears the
     * same one (game-day.ts's rule), and it is computed here rather than
     * fetched, so a player with no connection gets today's real tell rather
     * than an error or a stall.
     */
    private readonly dayKey = this.data?.dayKey ?? this.serverClock.gameDay();

    protected readonly match = signal<RpsMatch>(this.freshMatch());
    protected readonly announcement = signal('');
    /** The last decided set — what `close()` hands back to the caller. */
    private result: RpsMatchResult | undefined;

    protected readonly decided = computed(() => isDecided(this.match()));

    /** The two hands of the last round, or empty before the first throw. */
    protected readonly hands = computed(() => {
        const match = this.match();
        const index = match.rounds.length;
        const round = index > 0 ? match.rounds[index - 1] : undefined;
        if (!round) return [];
        return [
            { id: `${index}-you`, who: this.t('story.rps.ui.you'), throw: round.player },
            {
                id: `${index}-them`,
                who: this.line(this.opponentKey('name')),
                throw: round.opponent,
            },
        ];
    });

    /** Whose line is showing: greeting → round reaction → set reaction. */
    protected readonly speakerLine = computed(() => {
        const match = this.match();
        if (isDecided(match)) {
            return this.line(
                this.opponentKey(match.playerScore >= match.winsNeeded ? 'set-win' : 'set-loss'),
            );
        }
        const last = match.rounds[match.rounds.length - 1];
        if (!last) return this.line(this.opponentKey('greet'));
        const reaction =
            last.outcome === 'win'
                ? 'round-win'
                : last.outcome === 'loss'
                  ? 'round-loss'
                  : 'round-draw';
        return `${this.line(this.opponentKey(reaction))} ${this.line(this.opponentKey('taunt'))}`;
    });

    constructor() {
        inject(DestroyRef).onDestroy(() => this.visit.close());
    }

    protected throwHand(option: RpsThrow): void {
        const next = playRound(this.match(), option);
        this.match.set(next);

        const round = next.rounds[next.rounds.length - 1];
        if (!round) return;
        this.visit.roundStarted();
        const opponentName = this.line(this.opponentKey('name'));
        // One sentence, everything in it: both hands, the round's result and
        // the running score. A live region that only says "you win" leaves a
        // screen-reader user re-reading the panel for the score.
        const parts = [
            this.t('story.rps.ui.threw', {
                who: this.t('story.rps.ui.you'),
                throw: this.throwName(round.player),
            }),
            this.t('story.rps.ui.threw', {
                who: opponentName,
                throw: this.throwName(round.opponent),
            }),
            this.t(RESULT_KEYS[round.outcome], { opponent: opponentName }),
            this.t('story.rps.ui.score', {
                you: next.playerScore,
                them: next.opponentScore,
                opponent: opponentName,
            }),
        ];

        if (isDecided(next)) {
            const won = next.playerScore >= next.winsNeeded;
            this.visit.roundEnded(won ? 'won' : 'lost');
            parts.push(
                this.t(won ? 'story.rps.ui.set-win' : 'story.rps.ui.set-loss', {
                    you: next.playerScore,
                    them: next.opponentScore,
                    opponent: opponentName,
                }),
            );
            this.result = matchResult(next, this.opponent.id) ?? undefined;
            if (this.result) this.data?.onResult?.(this.result);
        }
        this.announcement.set(parts.join(' '));
    }

    /** A new set, same opponent, same tell — his want is the rematch. */
    protected playAgain(): void {
        this.match.set(this.freshMatch());
        this.announcement.set(this.line(this.opponentKey('again')));
    }

    /**
     * Hand the caller the last DECIDED set, or `undefined` when the player
     * left mid-set. An abandoned set is not a loss: nothing here may quietly
     * report a result the player did not play out.
     */
    protected leave(): void {
        this.dialogRef.close(this.result);
    }

    protected throwName(option: RpsThrow): string {
        return this.t(THROW_KEYS[option]);
    }

    protected glyph(option: RpsThrow): string {
        return THROW_GLYPHS[option];
    }

    /**
     * One opponent line. Dynamic family (doc 14 §3): built from the row's
     * `keyBase`, which `validate-story-keys` reads out of `rps-opponents.ts`
     * and checks suffix by suffix.
     */
    protected opponentKey(suffix: string): string {
        return `${this.opponent.keyBase}.${suffix}`;
    }

    protected line(key: string, params?: Record<string, string | number>): string {
        return this.t(key, params);
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    private freshMatch(): RpsMatch {
        return startMatch(
            this.data?.seed ?? freshMatchSeed(),
            dailyTell(this.dayKey),
            this.opponent.tellBias,
        );
    }
}
