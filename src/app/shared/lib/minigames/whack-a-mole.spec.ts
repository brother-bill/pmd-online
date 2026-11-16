import { describe, expect, it } from 'vitest';
import { DAILY_DIG, type DailyDigConfig } from '../../../features/town/config/daily-dig.config';
import {
    WhackMachine,
    boardValue,
    digSchedule,
    hitPoints,
    moleReward,
    perfectScore,
    tierTargets,
    type DigSchedule,
    type MolePop,
} from './whack-a-mole';

/**
 * The Daily Dig's rules, with no canvas and no clock (doc 34 §Daily Dig).
 *
 * Everything here drives the machine by handing it absolute round positions,
 * exactly as `rhythm-machine.spec.ts` does with song positions — which is the
 * whole reason the presentation is a separate component: a ten-second game is
 * unusable as a test subject if testing it takes ten seconds.
 */

/** A hand-built board, so window arithmetic is read off the numbers. */
const TOY: DigSchedule = {
    seed: 1,
    durationMs: 5_000,
    holes: 9,
    pops: [
        { hole: 0, upMs: 1_000, downMs: 2_000, kind: 'diglett' },
        { hole: 4, upMs: 1_500, downMs: 2_500, kind: 'dugtrio' },
        { hole: 8, upMs: 3_000, downMs: 4_000, kind: 'diglett' },
    ],
};

/** Streak bonuses off, so a points assertion reads as the base value. */
const FLAT: DailyDigConfig = { ...DAILY_DIG, comboBonusMax: 0 };

describe('digSchedule', () => {
    it('is a pure function of the seed', () => {
        expect(digSchedule(12345)).toEqual(digSchedule(12345));
        expect(digSchedule(12345)).not.toEqual(digSchedule(12346));
    });

    it('leaves the caller’s RNG stream where it found it', () => {
        // withSeededRng, not a re-seed: generating a board in the hub must
        // not shift a parked run's dungeon sequence (rng.ts states the rule).
        const before = Math.random;
        digSchedule(7);
        expect(Math.random).toBe(before);
    });

    it('keeps every mole inside the round and after the lead-in', () => {
        for (const seed of [1, 2, 3, 99, 4242]) {
            for (const pop of digSchedule(seed).pops) {
                expect(pop.upMs).toBeGreaterThanOrEqual(DAILY_DIG.leadInMs);
                expect(pop.downMs).toBeGreaterThan(pop.upMs);
                expect(pop.downMs).toBeLessThanOrEqual(DAILY_DIG.durationMs);
                expect(pop.hole).toBeGreaterThanOrEqual(0);
                expect(pop.hole).toBeLessThan(DAILY_DIG.holes);
            }
        }
    });

    it('never stacks two moles on one hole, nor more than maxConcurrent at once', () => {
        for (const seed of [1, 2, 3, 99, 4242]) {
            const pops = digSchedule(seed).pops;
            for (const pop of pops) {
                // Concurrency is a question about an INSTANT, not about
                // pairwise overlap: A-B and B-C can overlap without A-C
                // doing so, and only the instant count is the board's.
                const at = pops.filter(
                    other => other.upMs <= pop.upMs && other.downMs > pop.upMs,
                );
                expect(at.length).toBeLessThanOrEqual(DAILY_DIG.maxConcurrent);
                // One mole per hole at a time IS pairwise, though.
                const sameHole = pops.filter(
                    other =>
                        other.hole === pop.hole &&
                        other.upMs < pop.downMs &&
                        other.downMs > pop.upMs,
                );
                expect(sameHole).toEqual([pop]);
            }
        }
    });

    it('offers a playable number of moles on every day it can draw', () => {
        // Measured over 3,000 seeds when the config was tuned: 12-20 moles
        // worth 12-33 points. Pinned wider than that so ordinary tuning is
        // free, and narrow enough that a change producing a four-mole round
        // (or a wall of forty) fails here rather than shipping.
        for (let seed = 1; seed <= 400; seed++) {
            const board = digSchedule(seed);
            expect(board.pops.length).toBeGreaterThanOrEqual(10);
            expect(board.pops.length).toBeLessThanOrEqual(24);
            expect(boardValue(board)).toBeGreaterThanOrEqual(10);
        }
    });
});

describe('WhackMachine — the clock', () => {
    it('retires a mole the millisecond its window closes, once', () => {
        const machine = new WhackMachine(TOY);
        expect(machine.tick(1_999)).toEqual([]);
        const escaped = machine.tick(2_000);
        expect(escaped).toHaveLength(1);
        expect(escaped[0]).toMatchObject({ kind: 'escaped', hole: 0, mole: 'diglett' });
        // Idempotent: the same position a second time emits nothing.
        expect(machine.tick(2_000)).toEqual([]);
        expect(machine.snapshot(2_000).escaped).toBe(1);
    });

    it('is monotonic — a step backwards resurrects nothing', () => {
        const machine = new WhackMachine(TOY);
        machine.tick(5_000);
        expect(machine.snapshot(5_000).escaped).toBe(3);
        expect(machine.tick(0)).toEqual([]);
        expect(machine.whack(0, 1_500).kind).toBe('miss');
    });

    it('reports the time left and when the round is over', () => {
        const machine = new WhackMachine(TOY);
        expect(machine.snapshot(0).remainingMs).toBe(5_000);
        expect(machine.snapshot(1_250).remainingMs).toBe(3_750);
        expect(machine.finished(4_999)).toBe(false);
        expect(machine.finished(5_000)).toBe(true);
        expect(machine.snapshot(6_000).remainingMs).toBe(0);
    });

    it('lists what is on the board, with each mole’s life 0→1', () => {
        const machine = new WhackMachine(TOY);
        expect(machine.active(999)).toEqual([]);
        expect(machine.active(1_000)).toEqual([
            { index: 0, hole: 0, kind: 'diglett', life: 0 },
        ]);
        expect(machine.active(1_500).map(mole => mole.hole)).toEqual([0, 4]);
        expect(machine.active(1_500)[0].life).toBeCloseTo(0.5, 5);
        expect(machine.active(1_999)[0].life).toBeCloseTo(0.999, 5);
        // Whacked moles leave the board immediately.
        machine.whack(0, 1_600);
        expect(machine.active(1_700).map(mole => mole.hole)).toEqual([4]);
    });
});

describe('WhackMachine — whacking', () => {
    it('scores a mole anywhere inside its window, and not one millisecond outside it', () => {
        expect(new WhackMachine(TOY).whack(0, 999).kind).toBe('miss');
        expect(new WhackMachine(TOY).whack(0, 1_000).kind).toBe('hit');
        expect(new WhackMachine(TOY).whack(0, 1_999).kind).toBe('hit');
        // downMs is exclusive: that is the instant `tick` calls it escaped.
        expect(new WhackMachine(TOY).whack(0, 2_000).kind).toBe('miss');
    });

    it('pays a mole once — the second whack is an empty hole', () => {
        const machine = new WhackMachine(TOY);
        expect(machine.whack(0, 1_100).points).toBe(DAILY_DIG.diglettPoints);
        expect(machine.whack(0, 1_200).kind).toBe('miss');
        expect(machine.snapshot(1_200).score).toBe(DAILY_DIG.diglettPoints);
    });

    it('cannot score a mole a tick already called escaped', () => {
        const machine = new WhackMachine(TOY);
        machine.tick(2_400);
        expect(machine.whack(0, 1_500).kind).toBe('miss');
    });

    it('refuses whacks outside the round entirely', () => {
        const machine = new WhackMachine(TOY);
        expect(machine.whack(0, -1).kind).toBe('miss');
        expect(machine.whack(8, 5_000).kind).toBe('miss');
    });

    it('counts a miss without ever subtracting — the streak is the only cost', () => {
        const machine = new WhackMachine(TOY, FLAT);
        machine.whack(0, 1_100);
        machine.whack(4, 1_600);
        expect(machine.snapshot(1_600).combo).toBe(2);
        const miss = machine.whack(7, 1_700);
        expect(miss).toMatchObject({ kind: 'miss', hole: 7, points: 0, combo: 0 });
        const after = machine.snapshot(1_700);
        expect(after.misses).toBe(1);
        expect(after.combo).toBe(0);
        expect(after.maxCombo).toBe(2);
        expect(after.score).toBe(DAILY_DIG.diglettPoints + DAILY_DIG.dugtrioPoints);
    });

    it('a mole that gets away breaks the streak too', () => {
        const machine = new WhackMachine(TOY, FLAT);
        machine.whack(0, 1_100);
        machine.tick(2_600);
        expect(machine.snapshot(2_600).combo).toBe(0);
        machine.whack(8, 3_100);
        expect(machine.snapshot(3_100).combo).toBe(1);
    });

    it('judges the mole that came up most recently in that hole', () => {
        // Two pops in one hole, back to back — only reachable from a
        // hand-built board, but the machine must not pick the stale one.
        const stacked: DigSchedule = {
            ...TOY,
            pops: [
                { hole: 2, upMs: 1_000, downMs: 1_500, kind: 'diglett' },
                { hole: 2, upMs: 1_400, downMs: 2_000, kind: 'dugtrio' },
            ] satisfies MolePop[],
        };
        const machine = new WhackMachine(stacked, FLAT);
        expect(machine.whack(2, 1_450)).toMatchObject({ mole: 'dugtrio' });
    });
});

describe('scoring', () => {
    it('pays Dugtrio more than Diglett', () => {
        expect(hitPoints('diglett', 1)).toBe(DAILY_DIG.diglettPoints);
        expect(hitPoints('dugtrio', 1)).toBe(DAILY_DIG.dugtrioPoints);
    });

    it('adds a streak bonus every comboStep hits, capped', () => {
        const { comboStep, comboBonusMax, diglettPoints } = DAILY_DIG;
        expect(hitPoints('diglett', comboStep)).toBe(diglettPoints);
        expect(hitPoints('diglett', comboStep + 1)).toBe(diglettPoints + 1);
        expect(hitPoints('diglett', comboStep * 2 + 1)).toBe(diglettPoints + 2);
        expect(hitPoints('diglett', comboStep * 50)).toBe(diglettPoints + comboBonusMax);
    });

    it('perfectScore is exactly what a flawless round actually scores', () => {
        const board = digSchedule(4242);
        const machine = new WhackMachine(board);
        for (const pop of board.pops) machine.whack(pop.hole, pop.upMs);
        expect(machine.result().score).toBe(perfectScore(board));
        expect(machine.result()).toMatchObject({
            seed: 4242,
            hits: board.pops.length,
            escaped: 0,
            misses: 0,
            pops: board.pops.length,
        });
    });
});

describe('tierTargets', () => {
    it('prices every band in whole points, richest first', () => {
        const board = digSchedule(4242);
        const targets = tierTargets(board);
        expect(targets.map(band => band.tier)).toEqual(['gold', 'silver', 'bronze', 'none']);
        expect(targets[0].target).toBeGreaterThan(targets[1].target);
        expect(targets[1].target).toBeGreaterThan(targets[2].target);
        expect(targets[3].target).toBe(0);
        for (const band of targets) expect(Number.isInteger(band.target)).toBe(true);
        expect(targets[0].item).toBe(true);
        expect(targets[1].item).toBe(false);
    });

    it('is reachable on every board it can draw, without the streak bonus', () => {
        // The promise the dialog makes before the round: the advertised
        // target is a number of moles you could actually hit. Measured
        // against the flat value, so it holds on a broken run too.
        for (let seed = 1; seed <= 400; seed++) {
            const board = digSchedule(seed);
            const flat = boardValue(board);
            for (const band of tierTargets(board)) {
                expect(band.target).toBeLessThanOrEqual(flat);
            }
            // …and the streak is upside on top of that, never the road in.
            expect(perfectScore(board)).toBeGreaterThan(flat);
        }
    });

    it('never lets a paying band be free', () => {
        const thin: DigSchedule = { ...TOY, pops: [TOY.pops[0]] };
        for (const band of tierTargets(thin)) {
            if (band.tier !== 'none') expect(band.target).toBeGreaterThanOrEqual(1);
        }
        expect(moleReward(0, thin, { itemId: 'x', money: 100 }).tier).toBe('none');
    });
});

describe('moleReward', () => {
    const pot = { itemId: 'oran_berry', money: 300 };
    const board = digSchedule(4242);
    const target = (tier: string) => tierTargets(board).find(band => band.tier === tier)!.target;

    it('hands the item over only at the top band', () => {
        expect(moleReward(target('gold'), board, pot)).toEqual({
            tier: 'gold',
            itemId: 'oran_berry',
            money: 300,
        });
        expect(moleReward(target('gold') - 1, board, pot).itemId).toBeNull();
    });

    it('walks the bands richest first', () => {
        expect(moleReward(target('silver'), board, pot)).toEqual({
            tier: 'silver',
            itemId: null,
            money: 300,
        });
        expect(moleReward(target('bronze'), board, pot)).toEqual({
            tier: 'bronze',
            itemId: null,
            money: 150,
        });
        expect(moleReward(0, board, pot)).toEqual({ tier: 'none', itemId: null, money: 0 });
    });

    it('always pays whole Poké, and never a negative one', () => {
        const odd = moleReward(target('bronze'), board, { itemId: 'x', money: 333 });
        expect(odd.money).toBe(166);
        expect(Number.isInteger(odd.money)).toBe(true);
        expect(moleReward(-5, board, pot).money).toBe(0);
    });

    it('is total — every possible score lands in a band', () => {
        for (let score = 0; score <= 60; score++) {
            expect(moleReward(score, board, pot).tier).toBeTruthy();
        }
    });
});
