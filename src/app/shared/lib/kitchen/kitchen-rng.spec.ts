import { gameplayRng, randInt, withSeededRng } from '../../../features/dungeon/lib/rng';
import { kitchenRng } from './kitchen-rng';

/**
 * The state-held RNG (doc 45 §3.1.1) must be `rng.ts`'s mulberry32 exactly —
 * same seed, same stream — and must live entirely in the holder, so a copy
 * of the holder (a snapshot) continues the stream from where it was.
 */
describe('kitchenRng', () => {
    it('is the same stream as rng.ts for the same seed', () => {
        for (const seed of [0, 1, 45_2026_0923, -7, 2 ** 31 - 1]) {
            const expected = withSeededRng(seed, () => Array.from({ length: 50 }, () => gameplayRng()));
            const holder = { rng: seed | 0 };
            const draw = kitchenRng(holder);
            expect(Array.from({ length: 50 }, () => draw())).toEqual(expected);
        }
    });

    it('keeps its whole state in the holder — a copied holder continues identically', () => {
        const holder = { rng: 12345 };
        const draw = kitchenRng(holder);
        for (let i = 0; i < 10; i++) draw();
        const copy = { ...holder };
        const a = Array.from({ length: 20 }, () => draw());
        const b = Array.from({ length: 20 }, kitchenRng(copy));
        expect(b).toEqual(a);
        expect(Number.isInteger(holder.rng)).toBe(true);
    });

    it('drives the rng.ts helpers as their explicit stream, one draw each', () => {
        const a = { rng: 9 };
        const b = { rng: 9 };
        randInt(10, kitchenRng(a));
        kitchenRng(b)();
        expect(a.rng).toBe(b.rng);
    });
});
