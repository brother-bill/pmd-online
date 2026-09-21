import { hashString } from '@singularity/pmd-contracts';

import { BALANCE } from '../../config/balance.config';
import { chance, pick, withSeededRng } from '../dungeon/rng';

/**
 * Rock-paper-scissors: the rules, the set, and the opponent's hand
 * (design doc 21 §4 — the hand game, first of the unique hub interactions).
 *
 * Opponent-agnostic on purpose: who is holding their hands behind their back
 * is a row in `rps-opponents.ts`, and it has already moved once (Munchlax to
 * Loudred, 2026-09-20). Nothing below knows a species.
 *
 * Pure and total. No clock, no I/O, no Angular: the caller passes the day
 * key it resolved and the seed it minted, and everything here is a function
 * of those two. That is what makes the whole interaction offline by
 * construction — there is no fetch to fall back from, and a set played with
 * the server down is the same set, scored the same way.
 *
 * ── Two different kinds of randomness, and why they are not the same one ──
 *
 * **The tell is public and day-seeded.** `dailyTell(dayKey)` is the throw the
 * opponent leans on today, drawn from the UTC day key — so every player on
 * Earth gets the same tell on the same day, and an NPC who cannot lie
 * (doc 20 §4) can honestly announce it. Shared content takes the UTC
 * boundary, per `day-key.ts`'s one rule; a pacing cap would take the local
 * one, and this is not a cap.
 *
 * **The hand is private and match-seeded.** Doc 21 §4: "the *outcome* is
 * never seeded — it is a game of choice". A throw derived from public
 * information would be a throw the player could compute, so each set carries
 * its own unpredictable seed (`freshMatchSeed()`, minted the way run and
 * table seeds are) and every hand is drawn from that. Replay is preserved
 * where it matters: the same seed and the same player throws reproduce the
 * same set exactly, which is what the specs assert.
 *
 * Draws come from the shared seeded helpers (`chance`/`pick`), never from a
 * bare `Math.random()`, and each helper consumes exactly one draw —
 * load-bearing, per CLAUDE.md, because an extra or missing draw silently
 * shifts every later hand in the set.
 */

export const RPS_THROWS = ['rock', 'paper', 'scissors'] as const;
export type RpsThrow = (typeof RPS_THROWS)[number];

/** A round, from the player's side. A draw scores for nobody. */
export type RpsOutcome = 'win' | 'loss' | 'draw';

/** What each throw defeats. The whole rulebook. */
const DEFEATS: Record<RpsThrow, RpsThrow> = {
    rock: 'scissors',
    paper: 'rock',
    scissors: 'paper',
};

/** The throw that beats `other` — what a player who heard the tell plays. */
export function counterTo(other: RpsThrow): RpsThrow {
    return RPS_THROWS.find(t => DEFEATS[t] === other)!;
}

/** Judge one round from the player's point of view. */
export function judge(player: RpsThrow, opponent: RpsThrow): RpsOutcome {
    if (player === opponent) return 'draw';
    return DEFEATS[player] === opponent ? 'win' : 'loss';
}

export interface RpsRound {
    player: RpsThrow;
    opponent: RpsThrow;
    outcome: RpsOutcome;
}

export interface RpsMatch {
    /** Private per set; the hands are drawn from it. */
    seed: number;
    /** The throw announced before the set, and leaned on during it. */
    tell: RpsThrow;
    /** How often the opponent honours the tell (0..1). */
    tellBias: number;
    /** Rounds won by each side. Draws score for neither and are replayed. */
    winsNeeded: number;
    rounds: readonly RpsRound[];
    playerScore: number;
    opponentScore: number;
}

/**
 * Rounds a side must take to win the set. Derived, never a second constant:
 * `rpsBestOf` is the only number, so the two can't drift apart.
 */
export function winsNeededFor(bestOf: number = BALANCE.rpsBestOf): number {
    return Math.floor(bestOf / 2) + 1;
}

/**
 * A fresh, unpredictable set seed.
 *
 * The ONE `Math.random()` in this feature, and only to mint a seed — the
 * same pattern `DungeonRunService` uses for a run seed and the table host
 * uses for a table seed. Every draw downstream of it goes through the
 * seeded helpers, so a set is reproducible from its seed even though the
 * player cannot predict it.
 */
export function freshMatchSeed(): number {
    return (Math.random() * 0x7fffffff) | 0;
}

/**
 * Today's tell: the throw the opponent is leaning on, from the UTC day key.
 *
 * Deterministic and total — a malformed key still yields a throw rather
 * than throwing, because there is no sensible "no tell today" state for a
 * character whose entire schtick is announcing his plan. Namespaced (`rps:`)
 * so the draw doesn't correlate with the mission board or the hub visitor,
 * which seed from the same day string.
 */
export function dailyTell(dayKey: string): RpsThrow {
    return withSeededRng(hashString(`rps:${dayKey}`), () => pick(RPS_THROWS));
}

export function startMatch(
    seed: number,
    tell: RpsThrow,
    tellBias: number = BALANCE.rpsTellBias,
    bestOf: number = BALANCE.rpsBestOf,
): RpsMatch {
    return {
        seed,
        tell,
        tellBias,
        winsNeeded: winsNeededFor(bestOf),
        rounds: [],
        playerScore: 0,
        opponentScore: 0,
    };
}

/**
 * The opponent's hand: the announced throw `tellBias` of the time, uniform
 * across all three otherwise.
 *
 * Draws from the AMBIENT stream, so the caller decides what is seeded —
 * `playRound` wraps it in the set's own stream, and a spec can point the
 * stream at a counter.
 *
 * Exactly TWO draws, always, whichever branch wins. The `pick` is evaluated
 * up front rather than inside the `else` on purpose: a branch-dependent draw
 * count would make the stream position depend on the outcome, and then
 * re-tuning `rpsTellBias` (or one honest round early in a set) would shift
 * every later hand. Same discipline as the roll helpers themselves.
 */
export function opponentThrow(tell: RpsThrow, tellBias: number): RpsThrow {
    const honoursTell = chance(tellBias);
    const free = pick(RPS_THROWS);
    return honoursTell ? tell : free;
}

/**
 * Play one round. Pure: returns the next match, never mutates the one given.
 *
 * The hand is drawn on a private stream seeded from `(seed, round index)`,
 * so a set neither reads nor disturbs whatever stream the rest of the game
 * is sitting on — the hub may be holding a parked run's stream, and
 * re-seeding that from a hand game would shift a dungeon's whole sequence
 * (`withSeededRng`'s reason for existing).
 *
 * Playing on after the set is decided is a no-op rather than an error: the
 * UI disables the buttons, and a caller that races a click against the last
 * reveal should get the settled result, not an exception.
 */
export function playRound(match: RpsMatch, player: RpsThrow): RpsMatch {
    if (isDecided(match)) return match;

    const opponent = withSeededRng(roundSeed(match.seed, match.rounds.length), () =>
        opponentThrow(match.tell, match.tellBias),
    );
    const outcome = judge(player, opponent);

    return {
        ...match,
        rounds: [...match.rounds, { player, opponent, outcome }],
        playerScore: match.playerScore + (outcome === 'win' ? 1 : 0),
        opponentScore: match.opponentScore + (outcome === 'loss' ? 1 : 0),
    };
}

/** Stable per-round sub-seed (the floor-seed idiom, same mixing). */
function roundSeed(seed: number, round: number): number {
    let h = 2166136261 ^ seed;
    h = Math.imul(h ^ (round + 1), 16777619);
    h = Math.imul(h ^ (h >>> 13), 16777619);
    return h | 0;
}

export function isDecided(match: RpsMatch): boolean {
    return match.playerScore >= match.winsNeeded || match.opponentScore >= match.winsNeeded;
}

/**
 * What a caller gets back when the set ends.
 *
 * `won` is the field the ticket's callers ask for; everything else is the
 * evidence behind it, so an unlock (when one is designed) can be as coarse
 * as `won` or as fine as "won without dropping a round".
 */
export interface RpsMatchResult {
    won: boolean;
    playerScore: number;
    opponentScore: number;
    /** Every round played, in order — draws included. */
    rounds: readonly RpsRound[];
    /** Opponent this set was played against (`RPS_OPPONENTS` id). */
    opponentId: string;
    /** The throw that was announced before the set. */
    tell: RpsThrow;
    /** Set seed — a result can be replayed from it plus the player throws. */
    seed: number;
}

/** The settled result, or null while the set is still live. */
export function matchResult(match: RpsMatch, opponentId: string): RpsMatchResult | null {
    if (!isDecided(match)) return null;
    return {
        won: match.playerScore >= match.winsNeeded,
        playerScore: match.playerScore,
        opponentScore: match.opponentScore,
        rounds: match.rounds,
        opponentId,
        tell: match.tell,
        seed: match.seed,
    };
}
