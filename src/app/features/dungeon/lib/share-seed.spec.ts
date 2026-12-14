import { describe, expect, it } from 'vitest';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import type { DungeonDef } from '../../../shared/config/dungeon-registry';
import { GENERATOR_VERSION } from './dungeon-generator/generator-version';
import type { CapRunKind } from './progression/first-clear-cap';
import { decodeRescueCode, normalizeRescueCode, seedFor } from './rescue-code/rescue-code';
import { mintMissionCode } from './rescue-code/mint';
import { sharedSeedFor } from './share-seed';
import { offlineSeeds, saltedSeeds, type RunSeeds } from '../../../shared/lib/run-seeds/run-seeds';

/**
 * Share seed (owner 2026-12-12): an expedition's seed travels as the
 * expedition code a friend types in, with the seed and the versions beside
 * it; every other run mode has nothing to share. The seed shared is the
 * run's PUBLIC seed, never the layout seed the server's salt made of it, and
 * an offline run says so (doc 87 §9.2.3).
 */
const woods = getDungeonById('tiny-woods')!;

function run(kind: CapRunKind, dungeon: DungeonDef | null, seed: number | RunSeeds) {
    const seeds = typeof seed === 'number' ? saltedSeeds(seed, 0x5a17ed) : seed;
    return { capRunKind: () => kind, dungeon: () => dungeon, runSeeds: () => seeds };
}

const name = (dungeon: DungeonDef) => `name:${dungeon.id}`;

describe('sharedSeedFor', () => {
    it('gives an expedition its seed, unsigned, as an expedition code and the versions', () => {
        const shared = sharedSeedFor(run('expedition', woods, -123456789), name, 'v2026.12.13+abc1234')!;
        expect(shared).toMatchObject({
            dungeon: 'name:tiny-woods',
            seed: -123456789 >>> 0,
            offline: false,
            version: 'v2026.12.13+abc1234',
            generator: GENERATOR_VERSION,
        });
        const decoded = decodeRescueCode(normalizeRescueCode(shared.code));
        expect(decoded.ok).toBe(true);
        if (!decoded.ok) return;
        // The code starts a run on exactly this run's seed, in this dungeon.
        expect(decoded.code.kind).toBe('mission');
        expect(decoded.code.dungeonIndex).toBe(woods.index);
        expect(seedFor(decoded.code)).toBe(-123456789);
        expect(decoded.code.generator).toBe(GENERATOR_VERSION);
        expect(decoded.code.offline).toBe(false);
    });

    it('shares the public seed of a salted run, never its layout seed', () => {
        const shared = sharedSeedFor(run('expedition', woods, saltedSeeds(42, 987654321)), name, 'dev')!;
        expect(shared.seed).toBe(42);
        expect(shared.offline).toBe(false);
        const decoded = decodeRescueCode(normalizeRescueCode(shared.code));
        expect(decoded.ok && decoded.code.seed).toBe(42);
    });

    it('says an offline run is offline, and marks its code so', () => {
        const shared = sharedSeedFor(run('expedition', woods, offlineSeeds(-7)), name, 'dev')!;
        expect(shared).toMatchObject({ seed: -7 >>> 0, offline: true });
        const decoded = decodeRescueCode(normalizeRescueCode(shared.code));
        expect(decoded.ok && decoded.code.offline).toBe(true);
        expect(decoded.ok && seedFor(decoded.code)).toBe(-7);
    });

    it('is the code the rescue board would mint for the same seed', () => {
        const shared = sharedSeedFor(run('expedition', woods, 42), name, 'dev')!;
        expect(normalizeRescueCode(shared.code)).toBe(mintMissionCode('tiny-woods', { seed: 42, offline: false }));
        const offline = sharedSeedFor(run('expedition', woods, offlineSeeds(42)), name, 'dev')!;
        expect(normalizeRescueCode(offline.code)).toBe(mintMissionCode('tiny-woods', { seed: 42, offline: true }));
    });

    it('has nothing to share outside an expedition', () => {
        for (const kind of ['pit', 'raid', 'dojo', 'tutorial', 'story'] as const) {
            expect(sharedSeedFor(run(kind, woods, 42), name, 'dev')).toBeNull();
        }
    });

    it('has nothing to share with no dungeon, or one the registry does not know', () => {
        expect(sharedSeedFor(run('expedition', null, 42), name, 'dev')).toBeNull();
        const stranger = { ...woods, id: 'not-a-dungeon' };
        expect(sharedSeedFor(run('expedition', stranger, 42), name, 'dev')).toBeNull();
    });
});
