import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { gameplayRng, setGameplayRng } from '../util/rng';
import { hasSpotPattern, isSpotSeed, rollSpotSeed, spotSeedOf } from './spot-seed';

afterEach(() => vi.restoreAllMocks());

describe('hasSpotPattern', () => {
    it('is Spinda, and nothing else', () => {
        expect(hasSpotPattern('Spinda')).toBe(true);
        for (const other of ['Bulbasaur', 'spinda', 'Spinda-Mega', '', null, undefined]) expect(hasSpotPattern(other)).toBe(false);
    });
});

describe('isSpotSeed', () => {
    it('takes a whole number from 1 to 0xFFFFFFFF, and nothing else', () => {
        for (const seed of [1, 2, 0x7fffffff, 0xffffffff]) expect(isSpotSeed(seed)).toBe(true);
        for (const bad of [0, -1, 1.5, 0x100000000, Number.NaN, Infinity, '7', null, undefined, {}]) {
            expect(isSpotSeed(bad)).toBe(false);
        }
    });
});

describe('rollSpotSeed', () => {
    it('rolls a seed from crypto', () => {
        const roll = vi.spyOn(crypto, 'getRandomValues');
        for (let i = 0; i < 50; i++) expect(isSpotSeed(rollSpotSeed())).toBe(true);
        expect(roll).toHaveBeenCalled();
    });

    it('rolls again on a 0', () => {
        const words = [0, 0, 0xffffffff];
        vi.spyOn(crypto, 'getRandomValues').mockImplementation(<T extends ArrayBufferView | null>(array: T): T => {
            (array as unknown as Uint32Array)[0] = words.shift()!;
            return array;
        });
        expect(rollSpotSeed()).toBe(0xffffffff);
        expect(words).toEqual([]);
    });

    it('never moves the gameplay stream', () => {
        setGameplayRng(mulberry32(7));
        const expected = [gameplayRng(), gameplayRng()];
        setGameplayRng(mulberry32(7));
        const first = gameplayRng();
        rollSpotSeed();
        expect([first, gameplayRng()]).toEqual(expected);
    });
});

describe('spotSeedOf', () => {
    it('reads the stored seed', () => {
        expect(spotSeedOf({ species: 'Spinda', id: 'a', spotSeed: 42 })).toBe(42);
        expect(spotSeedOf({ species: 'Spinda', spotSeed: 0xffffffff })).toBe(0xffffffff);
    });

    it('derives hashString(id) for a Spinda with none, or with one that is not a seed', () => {
        expect(spotSeedOf({ species: 'Spinda', id: 'spinda-1' })).toBe(hashString('spinda-1'));
        expect(spotSeedOf({ species: 'Spinda', id: 'spinda-1', spotSeed: 0 })).toBe(hashString('spinda-1'));
        expect(spotSeedOf({ species: 'Spinda', id: 'spinda-1', spotSeed: null })).toBe(hashString('spinda-1'));
    });

    it('reads a hash of 0 as 1, since 0 is not a seed', () => {
        // FNV-1a runs to 0 on this id: its last character is the hash before it.
        const id = 'spinda-75511534"';
        expect(hashString(id)).toBe(0);
        expect(spotSeedOf({ species: 'Spinda', id })).toBe(1);
    });

    it('is null for another species, whatever it carries, and for a Spinda with no id', () => {
        expect(spotSeedOf({ species: 'Bulbasaur', id: 'b', spotSeed: 42 })).toBeNull();
        expect(spotSeedOf({ species: 'Spinda' })).toBeNull();
        expect(spotSeedOf({ species: 'Spinda', id: '' })).toBeNull();
    });
});
