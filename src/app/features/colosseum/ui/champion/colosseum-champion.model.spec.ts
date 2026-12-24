import { describe, expect, it } from 'vitest';
import type { ArmyMember } from '../../lib/colosseum-army';
import { purseCeiling, settleArmyRun, startArmyRun, type ArmyRun, type BoutOutcome } from '../../lib/colosseum-army-run';
import { FINAL_BOUT } from '../../lib/colosseum-opponents';
import { championView } from './colosseum-champion.model';

/**
 * The Champion screen's payout (doc 64 polish, finding 3), over the run's
 * own settle: the lines are what `settleArmyRun` paid, taken apart.
 */

const ARMY: ArmyMember[] = [
    { species: 'Machop', from: 'starter' },
    { species: 'Gyarados', from: 'defeated', shiny: true },
];

/** A run that has played the Final with `purse` in hand. */
function final(outcome: BoutOutcome, bet: boolean, purse = 1900): ArmyRun {
    const run: ArmyRun = { ...startArmyRun(ARMY[0]!), army: ARMY, bout: FINAL_BOUT, purse };
    return settleArmyRun(run, outcome, bet);
}

const sum = (lines: readonly { amount: number }[]) => lines.reduce((n, l) => n + l.amount, 0);

describe('championView', () => {
    it('without the bet: the purse and the Final\'s prize', () => {
        const view = championView(final('win', false), false)!;
        expect(view.lines).toEqual([
            { kind: 'purse', amount: 1900 },
            { kind: 'prize', amount: 1500 },
        ]);
        expect(view.total).toBe(3400);
    });

    it('with the bet: a line of its own for what it added, 5,300 P in all', () => {
        const view = championView(final('win', true), true)!;
        expect(view.lines).toEqual([
            { kind: 'purse', amount: 1900 },
            { kind: 'bet', amount: 1900 },
            { kind: 'prize', amount: 1500 },
        ]);
        expect(view.total).toBe(5300);
    });

    it('the lines add up to what was paid, whatever the purse', () => {
        for (const purse of [0, 50, 733, purseCeiling(FINAL_BOUT)]) {
            for (const bet of [false, true]) {
                // An empty purse has nothing to stake (`finalBetStake`).
                const staked = bet && purse > 0;
                const run = final('win', staked, purse);
                const view = championView(run, staked)!;
                expect(sum(view.lines)).toBe(run.payout);
                expect(view.total).toBe(run.payout);
            }
        }
    });

    it('shows the whole army, coats and all', () => {
        expect(championView(final('win', false), false)!.team).toEqual(ARMY);
    });

    it('is only for a champion', () => {
        expect(championView(final('lose', false), false)).toBeNull();
        expect(championView(final('lose', true), true)).toBeNull();
        expect(championView(final('draw', true), true)).toBeNull();
        expect(championView(startArmyRun(ARMY[0]!), false)).toBeNull();
    });
});
