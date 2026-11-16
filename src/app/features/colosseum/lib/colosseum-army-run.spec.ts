import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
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
    type BoutOutcome,
} from './colosseum-army-run';
import type { ArmyMember } from './colosseum-army';
import { rollKitPiece } from './colosseum-kit';
import { FINAL_BOUT } from './colosseum-opponents';

const C = BALANCE.colosseum;

const STARTER: ArmyMember = { species: 'Machop', from: 'starter' };
const fresh = (): ArmyRun => startArmyRun(STARTER);

/** Play `outcomes` in order (the Final bet on when `bet`), stopping when the run ends. */
function play(outcomes: readonly BoutOutcome[], bet = false, from: ArmyRun = fresh()): ArmyRun {
    let run = from;
    for (const o of outcomes) {
        if (run.over) break;
        run = settleArmyRun(run, o, bet && finalBetStake(run) !== null);
    }
    return run;
}

const wins = (n: number): BoutOutcome[] => Array.from({ length: n }, () => 'win');

describe('the v2.1 run (doc 64 v2 §1.4, §5; owner 2026-10-29)', () => {
    it('starts with its one starter, the fee it was entered for, an empty purse and two hearts', () => {
        // Owner, 2026-11-04: 100 (was 300, "300 feels like a lot").
        expect(C.entryFee).toBe(100);
        // Owner, 2026-10-30: "3 hearts is too much. 2 hearts is enough".
        expect(fresh()).toEqual({ bout: 0, hearts: 2, purse: 0, fee: 100, army: [STARTER], kit: [], over: false, stallSpent: 0 });
        expect(startArmyRun(STARTER, 500).fee).toBe(500);
        // The run keeps its own copy of the starter.
        expect(fresh().army[0]).not.toBe(STARTER);
        // No starter yet: the run waits on the player's pick of one (§1.2 R1).
        expect(startArmyRun(null).army).toEqual([]);
    });

    it('pays each won bout its prize into the purse, back-loaded', () => {
        expect(Array.from({ length: FINAL_BOUT }, (_, b) => prizeFor(b))).toEqual([50, 200, 350, 550, 800]);
        expect(prizeFor(FINAL_BOUT)).toBe(1_500);
        const five = play(wins(5));
        expect(five).toMatchObject({ bout: 5, purse: 1_950, hearts: 2, over: false });
        expect(purseCeiling(FINAL_BOUT)).toBe(1_950);
    });

    it('pays a flawless run exactly 3,450 without the bet and 5,400 with it, the ceiling', () => {
        expect(play(wins(6))).toMatchObject({ over: true, endReason: 'champion', payout: 3_450 });
        expect(play(wins(6), true)).toMatchObject({ over: true, endReason: 'champion', payout: 5_400 });
        expect(runCeiling()).toBe(5_400);
    });

    it('with the fee, cashing out after bout 1 still loses 50, and every extra bout won nets more (§5.1 E1)', () => {
        const net = (k: number) => cashOutArmy(play(wins(k))).payout! - C.entryFee;
        expect(net(0)).toBe(-100);
        expect(net(1)).toBe(-50);
        expect(net(2)).toBe(150);
        for (let k = 1; k < FINAL_BOUT; k++) expect(net(k + 1)).toBeGreaterThan(net(k));
        expect(play(wins(6)).payout! - C.entryFee).toBe(3_350);
    });

    it('has 6 bouts at most, and refuses any step once over', () => {
        const done = play(wins(6));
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
        expect(drawn).toMatchObject({ hearts: 2, purse: 50, bout: 3 });
        const one = play(['win', 'lose', 'win']);
        expect(one).toMatchObject({ hearts: 1, purse: 400, over: false });
        const bust = play(['win', 'lose'], false, one);
        expect(bust).toMatchObject({ over: true, endReason: 'hearts', hearts: 0, purse: 950, payout: 475 });
        // The second loss ends the run: the bouts after it are never played.
        const twoLost = play(['win', 'win', 'lose', 'lose', 'win']);
        expect(twoLost).toMatchObject({ endReason: 'hearts', bout: 4, payout: Math.floor(250 * C.bustKeepShare) });
        // An odd purse rounds down.
        expect(settleArmyRun({ ...fresh(), bout: 3, hearts: 1, purse: 351 }, 'lose', false).payout).toBe(175);
    });

    it('plays the Final once whatever the hearts, and settles it by the table', () => {
        const atFinal = (hearts: number): ArmyRun => ({ ...play(wins(5)), hearts });
        // Won: purse + prize; with the bet, double the purse + prize.
        expect(settleArmyRun(atFinal(1), 'win', false)).toMatchObject({ endReason: 'champion', payout: 3_450 });
        expect(settleArmyRun(atFinal(1), 'win', true)).toMatchObject({ endReason: 'champion', payout: 5_400 });
        // Drawn: a push, no prize, with or without the bet.
        expect(settleArmyRun(atFinal(2), 'draw', false)).toMatchObject({ endReason: 'finalDrawn', payout: 1_950, hearts: 2 });
        expect(settleArmyRun(atFinal(2), 'draw', true)).toMatchObject({ endReason: 'finalDrawn', payout: 1_950 });
        // Lost with the bet: nothing, whatever the hearts.
        for (const hearts of [1, 2]) {
            expect(settleArmyRun(atFinal(hearts), 'lose', true)).toMatchObject({ endReason: 'betLost', payout: 0 });
        }
        // Lost without it: the purse with a heart left, half of it on the last.
        expect(settleArmyRun(atFinal(2), 'lose', false)).toMatchObject({ endReason: 'finalLost', payout: 1_950, hearts: 1 });
        expect(settleArmyRun(atFinal(1), 'lose', false)).toMatchObject({ endReason: 'hearts', payout: 975, hearts: 0 });
    });

    it('offers one bet a run: on the Final only, the whole purse, double or nothing, never on an empty purse', () => {
        for (let k = 0; k < FINAL_BOUT; k++) expect(finalBetStake(play(wins(k))), `before bout ${k + 1}`).toBeNull();
        expect(finalBetStake(play(wins(5)))).toBe(1_950);
        expect(C.finalBetMultiple).toBe(2);
        const broke = play(['draw', 'draw', 'draw', 'draw', 'draw']);
        expect(broke.bout).toBe(FINAL_BOUT);
        expect(finalBetStake(broke)).toBeNull();
        // A bet on an empty purse stakes nothing, so a loss is the plain loss.
        expect(settleArmyRun(broke, 'lose', true)).toMatchObject({ endReason: 'finalLost', payout: 0 });
    });

    it('cashes out the purse between bouts; a called-off card also returns the fee', () => {
        const run = play(wins(3));
        expect(cashOutArmy(run)).toMatchObject({ over: true, endReason: 'cashOut', payout: 600 });
        expect(callOffArmy(run)).toMatchObject({ over: true, endReason: 'calledOff', payout: 600 + C.entryFee });
        expect(callOffArmy(startArmyRun(STARTER, 200))).toMatchObject({ payout: 200 });
        expect(cashOutArmy(fresh())).toMatchObject({ over: true, payout: 0 });
    });

    it('opens the gate until today reaches the daily cap of 30,000', () => {
        expect(C.dailyNetWinCap).toBe(30_000);
        expect(armyGateOpen(-500)).toBe(true);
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
        let run = fresh();
        for (let i = 0; i < C.kitSlots; i++) run = takeArmyPiece(run, piece('common', `p${i}`))!;
        expect(run.kit).toHaveLength(C.kitSlots);
        expect(takeArmyPiece(run, piece('rare', 'x'))).toBeNull();
        expect(takeArmyPiece(run, piece('rare', 'x'), 1)!.kit[1]!.id).toBe('x');
        expect(takeArmyPiece(fresh(), piece('rare', 'x'), 0)).toBeNull();
    });

    it('opens before bouts 3 and 5, sells from the purse at fixed prices, never a legendary', () => {
        const opens = Array.from({ length: C.bouts }, (_, bout) => armyStallOpen({ ...fresh(), bout }));
        expect(opens.map((o, b) => (o ? b : -1)).filter(b => b >= 0)).toEqual([2, 4]);
        expect([stallPrice('common'), stallPrice('uncommon'), stallPrice('rare'), stallPrice('legendary')]).toEqual([150, 300, 600, null]);
        const run = play(wins(2));
        expect(run.purse).toBe(250);
        expect(buyArmyPiece(run, piece('common'))).toMatchObject({ purse: 100, stallSpent: 150 });
        // The purse may be spent to exactly 0, never below it.
        expect(buyArmyPiece(run, piece('uncommon'))).toBeNull();
        expect(buyArmyPiece({ ...run, purse: 300 }, piece('uncommon'))).toMatchObject({ purse: 0, stallSpent: 300 });
        expect(buyArmyPiece(run, piece('rare'))).toBeNull();
        expect(buyArmyPiece(run, piece('legendary'))).toBeNull();
        expect(buyArmyPiece(play(wins(3)), piece('common'))).toBeNull();
    });
});
