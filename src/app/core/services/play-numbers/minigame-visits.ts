import { InjectionToken } from '@angular/core';
import type { PlayMinigame, PlayMinigameEnd } from '@singularity/pmd-contracts';

/** How one round went for this player; `done` is a round with no winner. */
export type RoundResult = Exclude<PlayMinigameEnd, 'left'>;

/**
 * One visit to a minigame, from sitting down to getting up. A round is
 * whatever that game plays to a result: a toss, a hand, a dig, a set, a
 * board, a song, a cast, a café day, a bout, a watch, a spar game. Fishing
 * inside a dungeon opens none: it is part of the run.
 *
 * Every call returns at once and never throws, and one on a closed visit
 * does nothing, so a round that ends after the player has gone is no visit
 * of its own.
 */
export interface MinigameVisit {
    /** A round began, with this many players in it. Said again for the same round, it is still one. */
    roundStarted(players?: number): void;
    /** The round that began is over. With none under way it says nothing. */
    roundEnded(result: RoundResult, players?: number): void;
    /** The round under way was never really played: it counts for nothing. */
    roundCalledOff(): void;
    /** The player is gone. A round still under way makes the visit `left`; a visit with no round is not one. */
    close(): void;
}

/** The rounds of one visit, and what they come to. */
export class VisitTally {
    private readonly results: Record<RoundResult, number> = { won: 0, lost: 0, drawn: 0, done: 0 };
    private players = 1;
    private inRound = false;

    roundStarted(players = 1): void {
        this.inRound = true;
        this.players = Math.max(this.players, players);
    }

    roundEnded(result: RoundResult, players = 1): void {
        if (!this.inRound) return;
        this.inRound = false;
        this.players = Math.max(this.players, players);
        this.results[result]++;
    }

    roundCalledOff(): void {
        this.inRound = false;
    }

    /**
     * How the visit ended if the player gets up now, or null when nothing was
     * played. More rounds won than lost is a visit won, and the other way
     * round. With no winner in any of them it is `done`.
     */
    over(): { end: PlayMinigameEnd; rounds: number; players: number } | null {
        const { won, lost, drawn, done } = this.results;
        const rounds = won + lost + drawn + done;
        if (rounds === 0 && !this.inRound) return null;
        return { end: this.inRound ? 'left' : winnerOf(won, lost, drawn), rounds, players: this.players };
    }
}

function winnerOf(won: number, lost: number, drawn: number): RoundResult {
    if (won !== lost) return won > lost ? 'won' : 'lost';
    return won + drawn > 0 ? 'drawn' : 'done';
}

/**
 * Where the minigames say how a visit went, for the player numbers
 * (`MinigameVisitsService`). It decides no payout, record or ticket.
 *
 * Without a provider nobody listens, which is every spec that builds one
 * game alone.
 */
export interface MinigameVisits {
    open(game: PlayMinigame): MinigameVisit;
}

export const UNHEARD_VISIT: MinigameVisit = {
    roundStarted: () => undefined,
    roundEnded: () => undefined,
    roundCalledOff: () => undefined,
    close: () => undefined,
};

export const MINIGAME_VISITS = new InjectionToken<MinigameVisits>('MINIGAME_VISITS', {
    providedIn: 'root',
    factory: () => ({ open: () => UNHEARD_VISIT }),
});
