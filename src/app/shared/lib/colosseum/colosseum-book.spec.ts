import { BALANCE } from '../../config/balance.config';
import { bookProbability, payoutMultiple, priceIsHonest, stakeEv, type ColosseumOdds } from './colosseum-book';

const C = BALANCE.colosseum;
const FINALE = C.ladder.length - 1;

const odds = (red: number, draw = 0): ColosseumOdds => ({ red, blue: 1 - red - draw, draw, sims: 400, medianTurns: 20 });

describe('the book', () => {
    it('never pays more than 1 − edge at its own probability (rounding is down)', () => {
        for (let bout = 0; bout < FINALE; bout++) {
            for (let p = 0.1; p <= 0.9; p += 0.01) {
                for (const side of ['red', 'blue'] as const) {
                    const o = odds(p, 0.02);
                    const m = payoutMultiple(o, side, bout);
                    if (m <= C.multipleMin) continue; // clamped at the floor: see priceIsHonest
                    expect(stakeEv(bookProbability(o, side, bout), o.draw, m)).toBeLessThanOrEqual(1 - C.edgeOpen * (1 - o.draw) + 1e-9);
                }
            }
        }
    });

    it('steps multiples and clamps them', () => {
        const m = payoutMultiple(odds(0.5), 'red', 0);
        expect(Math.round(m / C.multipleStep) * C.multipleStep).toBeCloseTo(m, 9);
        expect(payoutMultiple(odds(0.995), 'red', 0)).toBe(C.multipleMin);
        expect(payoutMultiple(odds(0.01), 'red', 0)).toBe(C.multipleMax);
    });

    it('prices the Finale inside double-or-nothing-less-the-house', () => {
        for (let p = 0.3; p <= 0.7; p += 0.02) {
            const m = payoutMultiple(odds(p), 'red', FINALE);
            expect(m).toBeGreaterThanOrEqual(C.finaleMultipleMin);
            expect(m).toBeLessThanOrEqual(C.finaleMultipleMax);
        }
    });

    it('flags a row whose clamp would hand the player an edge', () => {
        expect(priceIsHonest(odds(0.5), FINALE)).toBe(true);
        // A 60/40 Finale at the 1.8 floor returns 1.08 per Poké on the favourite.
        expect(priceIsHonest(odds(0.6), FINALE)).toBe(false);
        expect(priceIsHonest(odds(0.99), 0)).toBe(false);
    });

    it('adds the allowance lift to the backed side', () => {
        const bout = 4;
        expect(bookProbability(odds(0.5), 'red', bout)).toBeCloseTo(0.5 + C.allowancePp[bout]!, 9);
    });

    it('uses the closing edge when asked (the Gallery line)', () => {
        expect(payoutMultiple(odds(0.4), 'red', 2, C.edgeClose)).toBeLessThanOrEqual(payoutMultiple(odds(0.4), 'red', 2));
    });
});
