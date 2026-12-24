import { isLegendarySpecies } from '../../app/shared/lib/pokemon-data/legendary';
import { baseStatTotal } from '../../app/features/colosseum/lib/colosseum-kit-effects';
import { ownRefusal } from '../../app/features/colosseum/lib/colosseum-own';
import { bestBuilds, buildEntry, ordinaryPool, ordinaryRoster } from './own-bots';

/** What the harness's `owner` and `ownerMax` bots bring (doc 64 §15.5). The bots themselves are `pnpm sim:colosseum runs`. */

const noPick = { bout: 0, army: [], card: new Set<string>() };

describe('the ordinary roster', () => {
    it('is twelve different species with their Lv 30 moves, the same ones for a run seed', async () => {
        const pool = await ordinaryPool();
        const roster = ordinaryRoster(pool, 7);
        expect(new Set(roster.map(e => e.species)).size).toBe(12);
        expect(roster.some(e => isLegendarySpecies(e.species))).toBe(false);
        for (const { species, moves } of roster) expect(moves).toEqual(pool.find(p => p.species === species)!.moves);
        expect(ordinaryRoster(pool, 7)).toEqual(roster);
        expect(ordinaryRoster(pool, 8)).not.toEqual(roster);
    });
});

describe('the best builds', () => {
    it('are species under the size with up to four moves the arena takes, ranked by the caller\'s sims', async () => {
        const builds = await bestBuilds(340, 12, b => (b.species === 'Magnemite' ? 1 : 0));
        expect(builds[0]!.species).toBe('Magnemite');
        expect(new Set(builds.map(b => b.species)).size).toBe(builds.length);
        for (const b of builds) {
            expect(baseStatTotal(b)).toBeLessThan(340);
            expect(b.moves.length).toBeLessThanOrEqual(4);
            expect(ownRefusal(buildEntry(b), noPick), b.species).toBeNull();
        }
    });
});
