import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import {
    armyGateOpen,
    armyStallOpen,
    buyArmyPiece,
    callOffArmy,
    cashOutArmy,
    finalBetStake,
    prizeFor,
    purseCeiling,
    runCeiling,
    settleArmyRun,
    stallPrice,
    startArmyRun,
    takeArmyPiece,
    type ArmyRun,
} from './colosseum-army-run';
import { rollKitPiece } from './colosseum-kit';
import { FINAL_BOUT } from './colosseum-opponents';
import type { BoutOutcome } from './colosseum-run';

const C = BALANCE.colosseum;

/** Play `outcomes` in order (the Final bet on when `bet`), stopping when the run ends. */
function play(outcomes: readonly BoutOutcome[], bet = false, from: ArmyRun = startArmyRun()): ArmyRun {
    let run = from;
    for (const o of outcomes) {
        if (run.over) break;
        run = settleArmyRun(run, o, bet && finalBetStake(run) !== null);
    }
    return run;
}

const wins = (n: number): BoutOutcome[] => Array.from({ length: n }, () => 'win');

describe('the v2 run (doc 64 v2 §1.4, §5)', () => {
    it('starts free: no fee, an empty purse, three hearts', () => {
        expect(startArmyRun()).toEqual({ bout: 0, hearts: 3, purse: 0, army: [], kit: [], over: false, stallSpent: 0 });
    });

    it('pays each won bout its prize into the purse, back-loaded', () => {
        expect(Array.from({ length: FINAL_BOUT }, (_, b) => prizeFor(b))).toEqual([50, 100, 200, 350, 500, 650, 850]);
        expect(prizeFor(FINAL_BOUT)).toBe(1_500);
        const seven = play(wins(7));
        expect(seven).toMatchObject({ bout: 7, purse: 2_700, hearts: 3, over: false });
        expect(purseCeiling(FINAL_BOUT)).toBe(2_700);
    });

    it('pays a flawless run exactly 4,200 without the bet and 6,900 with it, the ceiling', () => {
        expect(play(wins(8))).toMatchObject({ over: true, endReason: 'champion', payout: 4_200 });
        expect(play(wins(8), true)).toMatchObject({ over: true, endReason: 'champion', payout: 6_900 });
        expect(runCeiling()).toBe(6_900);
    });

    it('has 8 bouts at most, and refuses any step once over', () => {
        const done = play(wins(8));
        expect(done.bout).toBe(C.bouts);
        expect(settleArmyRun(done, 'win', false)).toBe(done);
        expect(cashOutArmy(done)).toBe(done);
        // Every run ends by the Final, whatever happens on the way.
        const rng = mulberry32(5);
        for (let i = 0; i < 300; i++) {
            const outcomes = Array.from({ length: 20 }, (): BoutOutcome => (['win', 'lose', 'draw'] as const)[Math.floor(rng() * 3)]!);
            const run = play(outcomes, rng() < 0.5);
            expect(run.over).toBe(true);
            expect(run.bout).toBeLessThanOrEqual(C.bouts);
            expect(run.payout).toBeLessThanOrEqual(runCeiling());
            expect(run.payout).toBeGreaterThanOrEqual(0);
        }
    });

    it('costs a heart per loss and none per draw; the last heart keeps half the purse, rounded down', () => {
        const drawn = play(['win', 'draw', 'draw']);
        expect(drawn).toMatchObject({ hearts: 3, purse: 50, bout: 3 });
        const two = play(['win', 'lose', 'win', 'lose']);
        expect(two).toMatchObject({ hearts: 1, purse: 250, over: false });
        const bust = play(['win', 'lose'], false, play(['win', 'lose', 'win', 'lose']));
        expect(bust).toMatchObject({ over: true, endReason: 'hearts', hearts: 0, purse: 750, payout: 375 });
        expect(play(['win', 'win', 'lose', 'lose', 'lose'])).toMatchObject({ endReason: 'hearts', payout: Math.floor(150 * C.bustKeepShare) });
        // An odd purse rounds down.
        expect(settleArmyRun({ ...startArmyRun(), bout: 3, hearts: 1, purse: 351 }, 'lose', false).payout).toBe(175);
    });

    it('plays the Final once whatever the hearts, and settles it by the table', () => {
        const atFinal = (hearts: number): ArmyRun => ({ ...play(wins(7)), hearts });
        // Won: purse + prize; with the bet, double the purse + prize.
        expect(settleArmyRun(atFinal(1), 'win', false)).toMatchObject({ endReason: 'champion', payout: 4_200 });
        expect(settleArmyRun(atFinal(1), 'win', true)).toMatchObject({ endReason: 'champion', payout: 6_900 });
        // Drawn: a push, no prize, with or without the bet.
        expect(settleArmyRun(atFinal(2), 'draw', false)).toMatchObject({ endReason: 'finalDrawn', payout: 2_700, hearts: 2 });
        expect(settleArmyRun(atFinal(2), 'draw', true)).toMatchObject({ endReason: 'finalDrawn', payout: 2_700 });
        // Lost with the bet: nothing, whatever the hearts.
        for (const hearts of [1, 2, 3]) {
            expect(settleArmyRun(atFinal(hearts), 'lose', true)).toMatchObject({ endReason: 'betLost', payout: 0 });
        }
        // Lost without it: the purse with a heart left, half of it on the last.
        expect(settleArmyRun(atFinal(2), 'lose', false)).toMatchObject({ endReason: 'finalLost', payout: 2_700, hearts: 1 });
        expect(settleArmyRun(atFinal(1), 'lose', false)).toMatchObject({ endReason: 'hearts', payout: 1_350, hearts: 0 });
    });

    it('offers the Final bet on the Final only, on the whole purse, never on an empty one', () => {
        expect(finalBetStake(play(wins(6)))).toBeNull();
        expect(finalBetStake(play(wins(7)))).toBe(2_700);
        const broke = { ...play(['draw', 'draw', 'draw', 'draw', 'draw', 'draw', 'draw']) };
        expect(broke.bout).toBe(FINAL_BOUT);
        expect(finalBetStake(broke)).toBeNull();
        // A bet on an empty purse stakes nothing, so a loss is the plain loss.
        expect(settleArmyRun(broke, 'lose', true)).toMatchObject({ endReason: 'finalLost', payout: 0 });
    });

    it('cashes out the purse between bouts, and calls a card off the same way', () => {
        const run = play(wins(3));
        expect(cashOutArmy(run)).toMatchObject({ over: true, endReason: 'cashOut', payout: 350 });
        expect(callOffArmy(run)).toMatchObject({ over: true, endReason: 'calledOff', payout: 350 });
        expect(cashOutArmy(startArmyRun())).toMatchObject({ over: true, payout: 0 });
    });

    it('opens the gate until today reaches the daily cap of 30,000', () => {
        expect(C.dailyNetWinCap).toBe(30_000);
        expect(armyGateOpen(0)).toBe(true);
        expect(armyGateOpen(29_999)).toBe(true);
        expect(armyGateOpen(30_000)).toBe(false);
        // One run can never reach it alone.
        expect(runCeiling()).toBeLessThan(C.dailyNetWinCap);
    });
});

describe('the v2 kit: Spoils and the stall', () => {
    const piece = (rarity: 'common' | 'uncommon' | 'rare' | 'legendary', id = 'p') => rollKitPiece(mulberry32(3), id, rarity);

    it('takes a piece into a free slot, and swaps one only into a full kit', () => {
        let run = startArmyRun();
        for (let i = 0; i < C.kitSlots; i++) run = takeArmyPiece(run, piece('common', `p${i}`))!;
        expect(run.kit).toHaveLength(C.kitSlots);
        expect(takeArmyPiece(run, piece('rare', 'x'))).toBeNull();
        expect(takeArmyPiece(run, piece('rare', 'x'), 1)!.kit[1]!.id).toBe('x');
        expect(takeArmyPiece(startArmyRun(), piece('rare', 'x'), 0)).toBeNull();
    });

    it('opens before bouts 4 and 7, sells from the purse at fixed prices, never a legendary', () => {
        const opens = Array.from({ length: C.bouts }, (_, bout) => armyStallOpen({ ...startArmyRun(), bout }));
        expect(opens.map((o, b) => (o ? b : -1)).filter(b => b >= 0)).toEqual([3, 6]);
        expect([stallPrice('common'), stallPrice('uncommon'), stallPrice('rare'), stallPrice('legendary')]).toEqual([150, 300, 600, null]);
        const run = play(wins(3));
        expect(run.purse).toBe(350);
        const bought = buyArmyPiece(run, piece('uncommon'))!;
        expect(bought).toMatchObject({ purse: 50, stallSpent: 300 });
        expect(buyArmyPiece(run, piece('rare'))).toBeNull();
        expect(buyArmyPiece(run, piece('legendary'))).toBeNull();
        expect(buyArmyPiece(play(wins(2)), piece('common'))).toBeNull();
    });
});
