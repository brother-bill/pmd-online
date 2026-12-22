import { mulberry32 } from '@singularity/pmd-contracts';

import { BALANCE } from '../../../shared/config/balance.config';
import {
    chance,
    gameplayRng,
    resetGameplayRng,
    seedGameplayRng,
    withGameplayRng,
} from '../../../shared/lib/util/rng';
import { dungeonFishingPools } from './dungeon-fishing-pools';
import { type DungeonCastContext, drawDungeonCast, rollDungeonCast } from './dungeon-cast-roll';
import { DRAWS_PER_ROLL, rollBite } from './fishing-roll';

const CTX: DungeonCastContext = { def: { themeTags: ['cave'] }, rod: 'old', progressLevel: 0 };
const SEEDS = Array.from({ length: 10_000 }, (_, i) => i * 7919 + 13);

/** The cast of one seed, and how many draws it took. */
function counted(seed: number) {
    const stream = mulberry32(seed);
    let draws = 0;
    const caught = withGameplayRng(() => {
        draws++;
        return stream();
    }, () => drawDungeonCast(CTX));
    return { draws, caught };
}

/** The pond roll a cast makes once something bites, junk and all. */
function pondRollAfterBite(seed: number) {
    return withGameplayRng(mulberry32(seed), () => {
        chance(BALANCE.dungeonFishBiteChance);
        return rollBite({ rod: CTX.rod, pools: dungeonFishingPools(CTX.def), progressLevel: 0, contestSpecies: null });
    });
}

describe('a cast into dungeon water (doc 27 §2.3)', () => {
    afterEach(() => resetGameplayRng());

    const casts = SEEDS.map(seed => ({ seed, ...counted(seed) }));
    const bites = casts.filter(cast => cast.draws > 1);

    it('takes one draw on a miss and six on a bite, never another count', () => {
        expect(new Set(casts.map(cast => cast.draws))).toEqual(new Set([1, 1 + DRAWS_PER_ROLL]));
        expect(1 + DRAWS_PER_ROLL).toBe(6);
        for (const miss of casts.filter(cast => cast.draws === 1)) expect(miss.caught).toBeNull();
    });

    it('bites at the balance rate, within a binomial 99% interval', () => {
        const p = 0.3;
        expect(BALANCE.dungeonFishBiteChance).toBe(p);
        const margin = 2.576 * Math.sqrt((p * (1 - p)) / SEEDS.length);
        expect(Math.abs(bites.length / SEEDS.length - p)).toBeLessThan(margin);
    });

    it('reads junk as nothing, with its draws taken all the same', () => {
        const junk = bites.filter(cast => pondRollAfterBite(cast.seed).kind === 'junk');
        expect(junk.length).toBeGreaterThan(0);
        for (const cast of junk) {
            expect(cast.caught).toBeNull();
            expect(cast.draws).toBe(6);
        }
        // Every other bite is the pond's own roll, whole.
        const landed = bites.filter(cast => !junk.includes(cast));
        expect(landed.length).toBeGreaterThan(0);
        for (const cast of landed) expect(cast.caught).toEqual(pondRollAfterBite(cast.seed));
    });

    it('catches only what the dungeon\'s themes and the player\'s progress allow', () => {
        const pools = dungeonFishingPools(CTX.def);
        for (const { caught } of bites) {
            if (!caught) continue;
            expect(pools[caught.tier]).toContain(caught.entry);
            expect(caught.entry.opensAtLevel).toBe(0);
            expect(caught.isContest).toBe(false);
        }
    });

    it('gives one seed one outcome', () => {
        for (const { seed, caught } of casts.slice(0, 200)) {
            expect(rollDungeonCast(seed, CTX)).toEqual(caught);
        }
    });

    it('leaves the floor\'s gameplay stream where it was', () => {
        const draw = () => Array.from({ length: 5 }, () => gameplayRng());
        seedGameplayRng(42);
        const undisturbed = draw();
        seedGameplayRng(42);
        const first = gameplayRng();
        for (const { seed } of bites.slice(0, 20)) rollDungeonCast(seed, CTX);
        expect([first, ...draw().slice(0, 4)]).toEqual(undisturbed);
    });
});
