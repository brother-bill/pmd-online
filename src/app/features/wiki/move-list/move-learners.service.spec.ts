import { TestBed } from '@angular/core/testing';
import type { SpawnIndex } from '../lib/spawn-index';
import { moveLearners } from '../lib/move-facts';
import { WikiSpawnIndexService } from '../spawn-finder/spawn-index.service';
import { WikiMoveLearnersService } from './move-learners.service';
import { pmdGenerations } from '../../../shared/lib/pokemon-data';

/** More than two batches of the dex, in its order. */
const SPECIES = [...pmdGenerations.get(9).species].slice(0, 90).map(species => species.name);
const index = { species: SPECIES.map(name => ({ name })) } as unknown as SpawnIndex;

function service(load: () => Promise<SpawnIndex>): WikiMoveLearnersService {
    TestBed.configureTestingModule({ providers: [{ provide: WikiSpawnIndexService, useValue: { load } }] });
    return TestBed.inject(WikiMoveLearnersService);
}

describe('WikiMoveLearnersService', () => {
    it('reads in batches what one reading of every Pokémon says, once', async () => {
        const learners = service(async () => index);
        const first = learners.load();
        expect(learners.load()).toBe(first);
        expect(await first).toEqual(await moveLearners(SPECIES));
    });

    it('names the Pokémon A to Z', async () => {
        const names = await service(async () => index).species();
        expect(names).toHaveLength(SPECIES.length);
        expect(names).toEqual([...SPECIES].sort((a, b) => a.localeCompare(b, 'en')));
    });

    it('asks again after a failure', async () => {
        const load = vi.fn<() => Promise<SpawnIndex>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(index);
        const learners = service(load);
        await expect(learners.load()).rejects.toThrow('offline');
        expect((await learners.load()).size).toBeGreaterThan(0);
    });
});
