import { TestBed } from '@angular/core/testing';
import { SPECIES_CATALOG } from '@singularity/pmd-contracts';
import { MISSING_SPRITE_DEX_NOS } from '../../../shared/config/sprite-coverage';
import { DatabaseService } from '../database/database.service';
import { FakeDatabaseService } from '../sync/restore-db.testing';
import { SaveService } from './save.service';

/**
 * A recruit is saved under its species' own dex number. It was read off the
 * sprite id, which is '0000' for a species the CDN has no sprite of, so a
 * recruited Tranquill was stored as number 0 (browser probe, 2026-12-24).
 * Rows already saved that way: `database/dex-no-repair.spec.ts`.
 */
describe('SaveService.addToRoster: the dex number of a species with no sprite', () => {
    function setup(): SaveService {
        TestBed.configureTestingModule({
            providers: [{ provide: DatabaseService, useValue: new FakeDatabaseService() }],
        });
        return TestBed.inject(SaveService);
    }

    it('is the species’ own, for every species in MISSING_SPRITE_DEX_NOS and its formes', async () => {
        const save = setup();
        const spriteLess = SPECIES_CATALOG.filter(entry => MISSING_SPRITE_DEX_NOS.has(entry.dexNo) && !entry.battleOnly);
        expect(new Set(spriteLess.map(entry => entry.dexNo))).toEqual(new Set(MISSING_SPRITE_DEX_NOS));

        for (const { name, dexNo } of spriteLess) {
            const recruit = await save.addToRoster(name, 20, { id: `recruit-${name}`, toStorage: true });
            expect(recruit.dexNo, name).toBe(dexNo);
        }
        const stored = new Map((await save.getRoster()).map(entry => [entry.species, entry.dexNo]));
        expect(stored).toEqual(new Map(spriteLess.map(entry => [entry.name, entry.dexNo])));
    });

    it('is unchanged for a species with a sprite, a forme included', async () => {
        const save = setup();
        expect((await save.addToRoster('Pikachu', 5, { id: 'a' })).dexNo).toBe(25);
        expect((await save.addToRoster('Raichu-Alola', 5, { id: 'b' })).dexNo).toBe(26);
    });
});
