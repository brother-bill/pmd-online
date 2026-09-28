import { gameplayRng, setGameplayRng, weightedIndex, withSeededRng } from './rng';

/** A stream that answers `values` in order and counts how many it gave. */
function scripted(...values: number[]): { rng: () => number; draws: () => number } {
    let i = 0;
    return {
        rng: () => values[i++],
        draws: () => i,
    };
}

describe('weightedIndex', () => {
    it('consumes exactly one draw', () => {
        const s = scripted(0.5, 0.9);
        weightedIndex([1, 2, 3, 4], s.rng);
        expect(s.draws()).toBe(1);
    });

    it('draws from the gameplay stream by default, once', () => {
        const s = scripted(0.99, 0.1);
        setGameplayRng(s.rng);
        expect(weightedIndex([1, 1])).toBe(1);
        expect(s.draws()).toBe(1);
    });

    it('leaves a seeded stream exactly one draw further on', () => {
        const after = withSeededRng(1234, () => {
            weightedIndex([3, 1, 2]);
            return gameplayRng();
        });
        const secondDraw = withSeededRng(1234, () => {
            gameplayRng();
            return gameplayRng();
        });
        expect(after).toBe(secondDraw);
    });

    it('gives a roll landing exactly on a boundary to the lower entry', () => {
        // total 4: roll 1 exhausts entry 0 to exactly 0, roll 3 exhausts entry 1.
        expect(weightedIndex([1, 2, 1], () => 0.25)).toBe(0);
        expect(weightedIndex([1, 2, 1], () => 0.75)).toBe(1);
        // Just past a boundary moves up.
        expect(weightedIndex([1, 2, 1], () => 0.2500001)).toBe(1);
        expect(weightedIndex([1, 2, 1], () => 0.7500001)).toBe(2);
    });

    it('splits all-equal weights uniformly', () => {
        const weights = [5, 5, 5, 5];
        expect(weightedIndex(weights, () => 0)).toBe(0);
        expect(weightedIndex(weights, () => 0.24)).toBe(0);
        expect(weightedIndex(weights, () => 0.26)).toBe(1);
        expect(weightedIndex(weights, () => 0.51)).toBe(2);
        expect(weightedIndex(weights, () => 0.999999)).toBe(3);
    });

    it('always answers 0 for a single entry', () => {
        for (const r of [0, 0.5, 0.999999]) expect(weightedIndex([7], () => r)).toBe(0);
    });

    it('answers 0 for an all-zero list (roll 0 is absorbed by the first entry)', () => {
        for (const r of [0, 0.5, 0.999999]) expect(weightedIndex([0, 0, 0], () => r)).toBe(0);
    });

    it('skips zero-weight entries that are not first', () => {
        expect(weightedIndex([1, 0, 1], () => 0.75)).toBe(2);
    });

    it('falls back to the last index when the walk never absorbs the roll', () => {
        expect(weightedIndex([1, Number.NaN, 1], () => 0.5)).toBe(2);
    });
});
