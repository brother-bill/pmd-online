import { TestBed } from '@angular/core/testing';
import { makeDb } from '../../../../testing/fake-save-db';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { DatabaseService } from '../database/database.service';
import { guildNightRewardFlag } from '../grant/guild-night-rules';
import { SaveService } from './save.service';

/** Guild night's reward in the save (doc 107 §7): the Poké and its receipt are one write, once. */
describe('SaveService.creditGuildNightReward', () => {
    function setup() {
        const db = makeDb();
        TestBed.configureTestingModule({
            providers: [
                SaveService,
                { provide: DatabaseService, useValue: db.service },
                { provide: PmdAuthService, useValue: { isSignedIn: () => true, user: () => ({ id: 7 }), accountVersion: 1 } },
            ],
        });
        return { db, save: TestBed.inject(SaveService) };
    }

    it('writes the Poké and the receipt together, and finds the receipt the next time', async () => {
        const { db, save } = setup();
        const before = (await save.getProfile()).money;
        const flag = guildNightRewardFlag(5);
        const states: unknown[] = [];
        db.collections.pmdProfile.findOne('main').$.subscribe(doc => {
            const row = doc?.toJSON() as { money: number; storyFlags: Record<string, boolean> };
            states.push([row.money, row.storyFlags[flag] === true]);
        });

        expect(await save.creditGuildNightReward(5, 10_000, () => true)).toBe('credited');
        expect(states).toEqual([[before, false], [before + 10_000, true]]);
        expect(await save.creditGuildNightReward(5, 10_000, () => true)).toBe('already');
        expect((await save.getProfile()).money).toBe(before + 10_000);
        // Another week's reward is another receipt.
        expect(await save.creditGuildNightReward(6, 10_000, () => true)).toBe('credited');
        expect((await save.getProfile()).money).toBe(before + 20_000);
    });

    it('writes nothing for an account or a save that has changed', async () => {
        const { save } = setup();
        const before = (await save.getProfile()).money;
        expect(await save.creditGuildNightReward(5, 10_000, () => false)).toBeNull();
        const profile = await save.getProfile();
        expect(profile.money).toBe(before);
        expect(profile.storyFlags[guildNightRewardFlag(5)]).toBeUndefined();
    });
});
