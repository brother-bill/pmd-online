import { describe, expect, it } from 'vitest';
import { codeSeedOf, isLayoutSource, offlineSeeds, runSeedRecord, runSeedsOf, saltedSeeds } from './run-seeds';

/** A run's public seed and layout seed (doc 87 §9.2.1). */
describe('run seeds', () => {
    it('plays an offline seed as its own layout seed, held as the int32', () => {
        expect(offlineSeeds(0xffffffff)).toEqual({ publicSeed: -1, layoutSeed: -1, layoutSource: 'offline' });
    });

    it('keeps a salted run’s two seeds apart', () => {
        expect(saltedSeeds(7, 0x80000000)).toEqual({ publicSeed: 7, layoutSeed: -0x80000000, layoutSource: 'salted' });
    });

    it('reads a salted record back as salted', () => {
        expect(runSeedsOf({ runSeed: 99, publicSeed: 7, layoutSource: 'salted' })).toEqual(saltedSeeds(7, 99));
    });

    it('reads anything else as the layout seed played offline, which such a run was', () => {
        // A row or a starter from before the fields.
        expect(runSeedsOf({ runSeed: 99 })).toEqual(offlineSeeds(99));
        // An offline record names its layout seed as its public seed, whatever it says.
        expect(runSeedsOf({ runSeed: 99, publicSeed: 7, layoutSource: 'offline' })).toEqual(offlineSeeds(99));
        // A salted word with no readable public seed.
        expect(runSeedsOf({ runSeed: 99, layoutSource: 'salted' })).toEqual(offlineSeeds(99));
        expect(runSeedsOf({ runSeed: 99, publicSeed: 1.5, layoutSource: 'salted' })).toEqual(offlineSeeds(99));
        expect(runSeedsOf({ runSeed: 99, publicSeed: 7, layoutSource: 'unsalted' })).toEqual(offlineSeeds(99));
    });

    it('round-trips through the record a save and a run start carry', () => {
        const seeds = saltedSeeds(-5, 6);
        expect(runSeedsOf({ runSeed: seeds.layoutSeed, ...runSeedRecord(seeds) })).toEqual(seeds);
        const offline = offlineSeeds(8);
        expect(runSeedsOf({ runSeed: offline.layoutSeed, ...runSeedRecord(offline) })).toEqual(offline);
    });

    it('gives a code the public seed, unsigned, and the offline bit', () => {
        expect(codeSeedOf(saltedSeeds(-1, 6))).toEqual({ seed: 0xffffffff, offline: false });
        expect(codeSeedOf(offlineSeeds(-1))).toEqual({ seed: 0xffffffff, offline: true });
    });

    it('knows its two sources', () => {
        expect(isLayoutSource('salted')).toBe(true);
        expect(isLayoutSource('offline')).toBe(true);
        expect(isLayoutSource('Salted')).toBe(false);
        expect(isLayoutSource(undefined)).toBe(false);
    });
});
