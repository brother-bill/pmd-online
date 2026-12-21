import { TestBed } from '@angular/core/testing';
import { SaveService } from './save.service';
import { DatabaseService } from '../database/database.service';
import { fakeDatabaseService } from '../database/database.testing';
import { accessorySettingsKey } from '../../../shared/config/accessories.config';
import { CAMP_LEDGER_FLAG, campAskedFlag } from '../../../shared/lib/camp-housing/camp-housing';
import { FREED_RECORDS_PRUNED_FLAG, orphanRecordKeys, withoutFreedRecords } from './freed-pokemon-records';

/**
 * A freed Pokémon's per-Pokémon profile keys (`freed-pokemon-records.ts`):
 * `removeFromRoster` drops its accessories setting and its camp plea, and one
 * pass per save drops those an older save already left behind.
 */
describe('freed Pokémon records', () => {
    const PROFILE = {
        id: 'main',
        rankPoints: 0,
        money: 0,
        storyFlags: {} as Record<string, boolean>,
        settings: {} as Record<string, string | number | boolean>,
        updatedAt: '',
        heroRosterId: 'hero',
        partnerRosterId: 'partner',
    };

    const mon = (id: string) => ({
        id,
        species: 'Pikachu',
        dexNo: 25,
        level: 12,
        xp: 0,
        moves: [],
        heldItem: null,
        partySlot: -1,
        isBossRecruit: false,
        recruitedAt: '2026-09-01T00:00:00.000Z',
    });

    function harness(profile: Partial<typeof PROFILE>, rosterIds: readonly string[]) {
        const db = fakeDatabaseService({ profile: [{ ...PROFILE, ...profile }], roster: rosterIds.map(mon) });
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [SaveService, { provide: DatabaseService, useValue: db.service }],
        });
        return TestBed.inject(SaveService);
    }

    describe('removeFromRoster', () => {
        it('drops the freed Pokémon’s accessories and camp plea, and nobody else’s', async () => {
            const save = harness(
                {
                    settings: {
                        [accessorySettingsKey('dressed')]: 'straw-hat',
                        [accessorySettingsKey('kept')]: 'straw-hat',
                        uiScale: 2,
                    },
                    storyFlags: {
                        [campAskedFlag('dressed')]: true,
                        [campAskedFlag('kept')]: true,
                        [CAMP_LEDGER_FLAG]: true,
                    },
                },
                ['hero', 'partner', 'dressed', 'kept'],
            );

            const outcome = await save.removeFromRoster(['dressed']);

            expect(outcome.freed.map(entry => entry.id)).toEqual(['dressed']);
            const profile = await save.getProfile();
            expect(profile.settings).toEqual({ [accessorySettingsKey('kept')]: 'straw-hat', uiScale: 2 });
            expect(profile.storyFlags).toEqual({ [campAskedFlag('kept')]: true, [CAMP_LEDGER_FLAG]: true });
        });

        it('leaves a refused anchor’s keys where they are', async () => {
            const save = harness(
                {
                    settings: { [accessorySettingsKey('hero')]: 'straw-hat' },
                    storyFlags: { [campAskedFlag('hero')]: true },
                },
                ['hero', 'partner'],
            );

            const outcome = await save.removeFromRoster(['hero']);

            expect(outcome.refused).toEqual([{ id: 'hero', reason: 'hero' }]);
            const profile = await save.getProfile();
            expect(profile.settings).toEqual({ [accessorySettingsKey('hero')]: 'straw-hat' });
            expect(profile.storyFlags).toEqual({ [campAskedFlag('hero')]: true });
        });
    });

    describe('pruneFreedPokemonRecords', () => {
        it('drops the keys of Pokémon no longer on the roster, once, and stamps the save', async () => {
            const save = harness(
                {
                    settings: {
                        [accessorySettingsKey('gone-1')]: 'straw-hat',
                        [accessorySettingsKey('kept')]: 'straw-hat',
                        townLook: 'kept',
                    },
                    storyFlags: {
                        [campAskedFlag('gone-1')]: true,
                        [campAskedFlag('gone-2')]: true,
                        [campAskedFlag('kept')]: true,
                        [CAMP_LEDGER_FLAG]: true,
                    },
                },
                ['hero', 'partner', 'kept'],
            );

            expect(await save.pruneFreedPokemonRecords()).toBe(3);

            const profile = await save.getProfile();
            expect(profile.settings).toEqual({ [accessorySettingsKey('kept')]: 'straw-hat', townLook: 'kept' });
            expect(profile.storyFlags).toEqual({
                [campAskedFlag('kept')]: true,
                [CAMP_LEDGER_FLAG]: true,
                [FREED_RECORDS_PRUNED_FLAG]: true,
            });

            // Once per save: a key left behind after the stamp stays.
            await save.updateProfile({ storyFlags: { ...profile.storyFlags, [campAskedFlag('gone-3')]: true } });
            expect(await save.pruneFreedPokemonRecords()).toBe(0);
            expect((await save.getProfile()).storyFlags[campAskedFlag('gone-3')]).toBe(true);
        });

        it('leaves a save with no roster yet alone and unstamped', async () => {
            const save = harness({ storyFlags: { [campAskedFlag('gone')]: true } }, []);

            expect(await save.pruneFreedPokemonRecords()).toBe(0);

            expect((await save.getProfile()).storyFlags).toEqual({ [campAskedFlag('gone')]: true });
        });

        it('stamps a save with nothing left behind and changes nothing else', async () => {
            const save = harness({ settings: { uiScale: 2 }, storyFlags: { [campAskedFlag('hero')]: true } }, ['hero']);

            expect(await save.pruneFreedPokemonRecords()).toBe(0);

            const profile = await save.getProfile();
            expect(profile.settings).toEqual({ uiScale: 2 });
            expect(profile.storyFlags).toEqual({ [campAskedFlag('hero')]: true, [FREED_RECORDS_PRUNED_FLAG]: true });
        });
    });

    describe('the pure helpers', () => {
        it('read only the two per-Pokémon prefixes', () => {
            const keys = orphanRecordKeys(
                {
                    settings: { [accessorySettingsKey('gone')]: 'x', accessoriesEnabled: true, townLook: 'gone' },
                    storyFlags: { [campAskedFlag('gone')]: true, 'camp.owned.beach': true, 'camp.askedNot': true },
                },
                new Set(['hero']),
            );

            expect(keys).toEqual({ settings: [accessorySettingsKey('gone')], storyFlags: [campAskedFlag('gone')] });
        });

        it('withoutFreedRecords is null when the freed Pokémon held no keys', () => {
            expect(withoutFreedRecords({ settings: { uiScale: 1 }, storyFlags: { x: true } }, ['gone'])).toBeNull();
            expect(withoutFreedRecords({ storyFlags: {} }, [])).toBeNull();
        });
    });
});
