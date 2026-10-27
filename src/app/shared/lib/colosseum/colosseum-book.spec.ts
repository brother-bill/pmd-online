import { BALANCE } from '../../config/balance.config';
import {
    bookProbability,
    estimateFormationOdds,
    formationUpperShare,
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
                    expect(stakeEv(bookProbability(o, side), o.draw, m)).toBeLessThanOrEqual(1 - C.edgeOpen * (1 - o.draw) + 1e-9);
                }
            }
        }
    });

    it('steps multiples (finely near ×1) and clamps them', () => {
        const m = payoutMultiple(odds(0.5), 'red', 0);
        expect(Math.round(m / C.multipleStep) * C.multipleStep).toBeCloseTo(m, 9);
        // Near even money a 0.05 step would be a tenth of the payout: it steps by 0.01.
        const near = payoutMultiple(odds(0.85), 'red', 0);
        expect(near).toBeLessThan(C.multipleFineBelow);
        expect(Math.round(near / C.multipleFineStep) * C.multipleFineStep).toBeCloseTo(near, 9);
        expect(near).toBe(1.1);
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

    it('adds the priced kit lift to the backed side, and pays less for it', () => {
        expect(bookProbability(odds(0.5), 'red', 0.1)).toBeCloseTo(0.6, 9);
        expect(payoutMultiple(odds(0.5), 'red', 3, C.edgeOpen, 0.1)).toBeLessThan(payoutMultiple(odds(0.5), 'red', 3));
    });

    it('prices a kitted line down to ×1.00 at any bout, the Finale too: a sure thing is never a profit', () => {
        expect(payoutMultiple(odds(0.52), 'red', FINALE)).toBeGreaterThanOrEqual(C.finaleMultipleMin);
        const kitted = payoutMultiple(odds(0.52), 'red', FINALE, C.edgeOpen, 0.3);
        expect(kitted).toBeLessThan(C.finaleMultipleMin);
        expect(kitted).toBeGreaterThanOrEqual(C.kitMultipleMin);
        for (const bout of [0, 4, FINALE]) {
            const lock = payoutMultiple(odds(0.6), 'red', bout, C.edgeOpen, 0.39);
            expect(lock).toBe(C.kitMultipleMin);
            // Even if the side cannot lose, the stake comes back and no more.
            expect(stakeEv(1, 0, lock)).toBeLessThanOrEqual(1);
        }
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
        expect(m).toBeLessThan(payoutMultiple(o, 'red', 3) + 1e-9);
        for (let bout = 0; bout < C.ladder.length; bout++) {
            for (let p = 0.05; p <= 0.95; p += 0.05) {
                const q = formationMultiple(odds(p), 'red', bout);
                if (q !== null) expect(stakeEv(p, 0, q)).toBeLessThanOrEqual(1 - C.edgeOpen / 2);
            }
        }
    });

    it('prices any formation short of a lock, down to ×1.01 (owner, 2026-10-27)', () => {
        // The old rule refused these; now they are priced, and never above even money.
        for (const p of [0.9, 0.93, 0.95]) {
            const m = formationMultiple(odds(p), 'red', 0);
            expect(m).not.toBeNull();
            expect(m!).toBeGreaterThanOrEqual(C.multipleMin);
            expect(stakeEv(formationUpperShare(odds(p), 'red'), 0, m!)).toBeLessThanOrEqual(C.formationMaxEv + 1e-9);
        }
        expect(formationMultiple(odds(0.95), 'red', 0)).toBe(C.multipleMin);
        // At three standard errors a 97% side on 400 trials is a lock (below).
        expect(formationMultiple(odds(0.97), 'red', 0)).toBeNull();
        // A 75% Finale side is priced too, under the band, not refused.
        const finale = formationMultiple(odds(0.75), 'red', FINALE)!;
        expect(finale).toBeGreaterThanOrEqual(C.multipleMin);
        expect(stakeEv(formationUpperShare(odds(0.75), 'red'), 0, finale)).toBeLessThanOrEqual(1);
    });

    it('refuses only a lock: a side so sure that even ×1.01 would pay more than it risks', () => {
        expect(formationMultiple(odds(1), 'red', 0)).toBeNull();
        expect(formationMultiple(odds(0.99), 'red', 0)).toBeNull();
        expect(formationMultiple(odds(0.985), 'red', 4)).toBeNull();
        // A side that never loses still carries a margin: it is a lock however many trials.
        expect(formationUpperShare({ ...odds(1), sims: 10_000 }, 'red')).toBe(1);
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
