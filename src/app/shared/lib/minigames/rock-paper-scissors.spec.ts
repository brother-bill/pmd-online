import { afterEach, describe, expect, it } from 'vitest';
import { mulberry32 } from '@singularity/pmd-contracts';

import { BALANCE } from '../../config/balance.config';
import { resetGameplayRng, setGameplayRng } from '../../../features/dungeon/lib/rng';
import {
    RPS_THROWS,
    counterTo,
    dailyTell,
    isDecided,
    judge,
    matchResult,
    opponentThrow,
    playRound,
    startMatch,
    winsNeededFor,
    type RpsMatch,
    type RpsThrow,
} from './rock-paper-scissors';

/**
 * The rules, the set, and the draw budget (doc 21 §4).
 *
 * The draw-count assertions are not pedantry: `chance`/`pick` each consume
 * exactly one value from the seeded stream, and every hand after the first
 * is positioned by how many were consumed before it. A branch that spends a
 * different number of draws depending on the outcome would make a set
 * unreplayable from its seed — which is the property the replay test below
 * pins down.
 */

/** A stream that records every draw handed out. */
function countingRng(values: number[] = []) {
    const drawn: number[] = [];
    let index = 0;
    return {
        drawn,
        fn: () => {
            const value = values.length > 0 ? values[index % values.length] : 0.5;
            index++;
            drawn.push(value);
            return value;
        },
    };
}

afterEach(() => resetGameplayRng());

describe('rock-paper-scissors rules', () => {
    it('judges every pairing from the player side', () => {
        expect(judge('rock', 'scissors')).toBe('win');
        expect(judge('paper', 'rock')).toBe('win');
        expect(judge('scissors', 'paper')).toBe('win');

        expect(judge('scissors', 'rock')).toBe('loss');
        expect(judge('rock', 'paper')).toBe('loss');
        expect(judge('paper', 'scissors')).toBe('loss');

        for (const shape of RPS_THROWS) expect(judge(shape, shape)).toBe('draw');
    });

    it('is a strict cycle — every throw beats exactly one and loses to one', () => {
        for (const shape of RPS_THROWS) {
            const beaten = RPS_THROWS.filter(other => judge(shape, other) === 'win');
            const lost = RPS_THROWS.filter(other => judge(shape, other) === 'loss');
            expect(beaten).toHaveLength(1);
            expect(lost).toHaveLength(1);
        }
    });

    it('counterTo names the throw that answers the tell', () => {
        for (const shape of RPS_THROWS) {
            expect(judge(counterTo(shape), shape)).toBe('win');
        }
    });
});

describe('opponentThrow — seeded draws', () => {
    it('consumes exactly two draws, whichever branch it takes', () => {
        for (const roll of [0, 0.49, 0.5, 0.99]) {
            const rng = countingRng([roll]);
            setGameplayRng(rng.fn);
            opponentThrow('rock', 0.5);
            expect(rng.drawn).toHaveLength(2);
        }
    });

    it('plays the tell when the bias draw lands under it', () => {
        // First draw = chance(bias); second = the free pick (scissors here).
        setGameplayRng(countingRng([0.1, 0.9]).fn);
        expect(opponentThrow('rock', 0.5)).toBe('rock');
    });

    it('plays a uniform throw when the bias draw misses', () => {
        setGameplayRng(countingRng([0.9, 0.9]).fn);
        expect(opponentThrow('rock', 0.5)).toBe('scissors');
        setGameplayRng(countingRng([0.9, 0.0]).fn);
        expect(opponentThrow('rock', 0.5)).toBe('rock');
    });

    it('never plays the tell at bias 0, and always plays it at bias 1', () => {
        for (const roll of [0, 0.25, 0.5, 0.75, 0.999]) {
            setGameplayRng(countingRng([roll]).fn);
            expect(opponentThrow('paper', 1)).toBe('paper');
        }
        // At bias 0 the free pick decides; `chance(0)` is false for any draw.
        setGameplayRng(countingRng([0, 0.9]).fn);
        expect(opponentThrow('paper', 0)).toBe('scissors');
    });

    it('honours the tell about two thirds of the time at the shipped bias', () => {
        // 0.5 bias + a uniform third of the remainder = 2/3 effective.
        // Seeded, not Math.random: a distribution assertion that can flake
        // is a distribution assertion nobody trusts.
        setGameplayRng(mulberry32(0xbeef));
        let honoured = 0;
        const total = 6000;
        for (let i = 0; i < total; i++) {
            if (opponentThrow('rock', BALANCE.rpsTellBias) === 'rock') honoured++;
        }
        expect(honoured / total).toBeGreaterThan(0.6);
        expect(honoured / total).toBeLessThan(0.73);
    });
});

describe('dailyTell', () => {
    it('is stable for a day key and does not touch the ambient stream', () => {
        const rng = countingRng();
        setGameplayRng(rng.fn);
        const first = dailyTell('2026-09-11');
        const second = dailyTell('2026-09-11');
        expect(second).toBe(first);
        // withSeededRng runs on its own stream and hands the old one back.
        expect(rng.drawn).toHaveLength(0);
    });

    it('moves across days and covers all three throws over a month', () => {
        const seen = new Set<RpsThrow>();
        for (let day = 1; day <= 30; day++) {
            seen.add(dailyTell(`2026-09-${String(day).padStart(2, '0')}`));
        }
        expect(seen.size).toBe(3);
    });

    it('answers for a malformed key rather than throwing', () => {
        expect(RPS_THROWS).toContain(dailyTell(''));
        expect(RPS_THROWS).toContain(dailyTell('not-a-day'));
    });
});

describe('the set', () => {
    const play = (match: RpsMatch, throws: RpsThrow[]): RpsMatch =>
        throws.reduce((current, shape) => playRound(current, shape), match);

    it('needs a simple majority of the best-of', () => {
        expect(winsNeededFor(3)).toBe(2);
        expect(winsNeededFor(5)).toBe(3);
        expect(winsNeededFor(1)).toBe(1);
        expect(startMatch(1, 'rock').winsNeeded).toBe(winsNeededFor(BALANCE.rpsBestOf));
    });

    it('ships an odd best-of, so a set cannot end level', () => {
        expect(BALANCE.rpsBestOf % 2).toBe(1);
    });

    it('scores wins and losses and leaves draws unscored', () => {
        // Bias 1: the opponent always plays the tell, so each round's
        // outcome is decided purely by what the player throws.
        const match = play(startMatch(7, 'rock', 1), ['rock', 'paper']);
        expect(match.rounds.map(round => round.outcome)).toEqual(['draw', 'win']);
        expect(match.playerScore).toBe(1);
        expect(match.opponentScore).toBe(0);
        expect(isDecided(match)).toBe(false);
    });

    it('replays draws instead of ending on them', () => {
        const match = play(startMatch(7, 'rock', 1), ['rock', 'rock', 'rock', 'paper', 'paper']);
        expect(match.rounds).toHaveLength(5);
        expect(match.playerScore).toBe(2);
        expect(isDecided(match)).toBe(true);
    });

    it('settles once a side reaches the needed wins and ignores later throws', () => {
        const won = play(startMatch(7, 'rock', 1), ['paper', 'paper']);
        expect(isDecided(won)).toBe(true);
        const after = playRound(won, 'paper');
        expect(after).toBe(won);
        expect(after.rounds).toHaveLength(2);
    });

    it('reports a win, its score and its rounds to the caller', () => {
        const won = play(startMatch(7, 'rock', 1), ['paper', 'paper']);
        const result = matchResult(won, 'loudred');
        expect(result).toEqual({
            won: true,
            playerScore: 2,
            opponentScore: 0,
            rounds: won.rounds,
            opponentId: 'loudred',
            tell: 'rock',
            seed: 7,
        });
    });

    it('reports a loss the same way', () => {
        const lost = play(startMatch(7, 'rock', 1), ['scissors', 'scissors']);
        expect(matchResult(lost, 'loudred')?.won).toBe(false);
        expect(matchResult(lost, 'loudred')?.opponentScore).toBe(2);
    });

    it('has no result while the set is live', () => {
        expect(matchResult(startMatch(7, 'rock'), 'loudred')).toBeNull();
        expect(matchResult(play(startMatch(7, 'rock', 1), ['paper']), 'loudred')).toBeNull();
    });

    it('never mutates the match it was handed', () => {
        const start = startMatch(7, 'rock', 1);
        playRound(start, 'paper');
        expect(start.rounds).toHaveLength(0);
        expect(start.playerScore).toBe(0);
    });
});

describe('determinism', () => {
    it('replays a set exactly from its seed and the player throws', () => {
        const throws: RpsThrow[] = ['rock', 'paper', 'scissors', 'rock', 'paper'];
        const run = () =>
            throws.reduce((match, shape) => playRound(match, shape), startMatch(0x51ed, 'paper'));
        expect(run().rounds).toEqual(run().rounds);
    });

    it('draws hands on its own stream, leaving the ambient one untouched', () => {
        const rng = countingRng();
        setGameplayRng(rng.fn);
        playRound(startMatch(99, 'rock'), 'paper');
        expect(rng.drawn).toHaveLength(0);
    });

    it('gives a different hand sequence to different seeds', () => {
        const handsFor = (seed: number) => {
            let match = startMatch(seed, 'rock', 0.5);
            for (let i = 0; i < 8; i++) match = playRound({ ...match, playerScore: 0, opponentScore: 0 }, 'rock');
            return match.rounds.map(round => round.opponent).join(',');
        };
        expect(handsFor(1)).not.toBe(handsFor(2));
    });

    it('uses a distinct stream per round, so a set is not one throw repeated', () => {
        // Bias 0 removes the tell, leaving the per-round seed as the only
        // source of variety; eight rounds of one hand would mean the round
        // index never reached the seed.
        let match = startMatch(0x1234, 'rock', 0);
        const hands: RpsThrow[] = [];
        for (let i = 0; i < 8; i++) {
            match = playRound({ ...match, playerScore: 0, opponentScore: 0 }, 'rock');
            hands.push(match.rounds.at(-1)!.opponent);
        }
        expect(new Set(hands).size).toBeGreaterThan(1);
    });
});
