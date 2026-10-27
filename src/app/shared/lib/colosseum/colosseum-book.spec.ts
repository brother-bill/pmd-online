import { BALANCE } from '../../config/balance.config';
import {
    bookProbability,
    estimateFormationOdds,
    formationMultiple,
    formationSeed,
    payoutMultiple,
    priceIsHonest,
    stakeEv,
    type ColosseumOdds,
} from './colosseum-book';
import { spawnTiles } from './colosseum-sim';
import type { ColosseumMatchup } from './colosseum-types';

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

describe('the book on a placed formation (doc 64 §1.6)', () => {
    it('prices the measured share plus K standard errors, never past the edge', () => {
        const o = odds(0.5);
        const se = Math.sqrt((0.5 * 0.5) / o.sims);
        const m = formationMultiple(o, 'red', 3)!;
        // At the book's own (margined) probability the stake returns at most 1 − edge.
        expect(stakeEv(0.5 + C.formationNoiseK * se, o.draw, m)).toBeLessThanOrEqual(1 - C.edgeOpen + 1e-9);
        // The margin pays less than the bank's line would at the same share without it.
        expect(m).toBeLessThan(payoutMultiple({ ...o, red: 0.5 - C.allowancePp[3]! }, 'red', 3) + 1e-9);
        for (let bout = 0; bout < C.ladder.length; bout++) {
            for (let p = 0.05; p <= 0.95; p += 0.05) {
                const q = formationMultiple(odds(p), 'red', bout);
                if (q !== null) expect(stakeEv(p, 0, q)).toBeLessThanOrEqual(1 - C.edgeOpen / 2);
            }
        }
    });

    it('refuses a placement that makes the side a near-certainty', () => {
        expect(formationMultiple(odds(0.99), 'red', 0)).toBeNull();
        expect(formationMultiple(odds(0.75), 'red', FINALE)).toBeNull();
    });

    it('simulates the placement on its own seed: the same placement, the same odds', async () => {
        console.debug = () => undefined;
        const pit = { w: 12, h: 8 };
        const m: ColosseumMatchup = {
            id: 'p',
            bout: 0,
            archetype: 'swarm',
            red: [
                { species: 'Rattata', level: 8, moves: ['Tackle'] },
                { species: 'Rattata', level: 8, moves: ['Tackle'] },
            ],
            blue: [{ species: 'Geodude', level: 9, moves: ['Tackle'] }],
            pit,
        };
        const tiles = spawnTiles(2, pit, 'red').map(t => ({ x: t.x - 1, y: t.y }));
        const progress: number[] = [];
        const a = await estimateFormationOdds(m, 'red', tiles, {}, { sims: 12, sliceMs: 0, onProgress: d => progress.push(d) });
        const b = await estimateFormationOdds(m, 'red', tiles, {}, { sims: 12 });
        expect(a).toEqual(b);
        expect(a!.red + a!.blue + a!.draw).toBeCloseTo(1, 9);
        expect(progress.at(-1)).toBe(1);
        expect(progress.length).toBeGreaterThan(1);
        expect(formationSeed(m, 'red', tiles)).not.toBe(formationSeed(m, 'red', spawnTiles(2, pit, 'red')));
        await expect(estimateFormationOdds(m, 'red', tiles, {}, { sims: 12, cancelled: () => true })).resolves.toBeNull();
    });
});
