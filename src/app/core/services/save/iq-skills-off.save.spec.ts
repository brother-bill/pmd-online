import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { createRxDatabase, type RxJsonSchema } from 'rxdb';
import { SaveService } from './save.service';
import { DatabaseService } from '../database/database.service';
import { FakeCollection, withFakeLocal } from '../database/database.testing';
import { pmdRosterMigrations, pmdRosterSchema } from '../database/database.schema';
import { saveTestStorage, uniqueDbName } from '../database/save-database.testing';
import type { PmdProfile, PmdRosterEntry } from '../database/database.service';
import { IQ_SKILLS, IQ_SKILLS_OFF_MAX, normalizeIqSkillsOff } from '../../../shared/lib/pokemon-data';

/**
 * IQ skills switched off per Pokémon (schema v15, owner 2026-12-10). Through
 * the real `SaveService` the list holds only IQ table names, each once, and
 * is no key at all once every skill is back on; a real RxDB takes the whole
 * table switched off, which is the bound the field declares.
 */
const entry = (overrides: Partial<PmdRosterEntry> & { id: string }): PmdRosterEntry => ({
    species: 'Pikachu',
    dexNo: 25,
    level: 5,
    xp: 0,
    moves: [],
    heldItem: null,
    partySlot: -1,
    isBossRecruit: false,
    recruitedAt: '2026-11-01T00:00:00.000Z',
    ...overrides,
});

function setup(roster: PmdRosterEntry[]) {
    const profile = {
        id: 'main',
        teamName: 'Rescue Team',
        money: 0,
        rankPoints: 0,
        storyFlags: {},
        updatedAt: '2026-11-01T00:00:00.000Z',
    } as PmdProfile;
    const collections = withFakeLocal({
        pmdRoster: new FakeCollection<PmdRosterEntry & Record<string, unknown>>(
            'id',
            roster as (PmdRosterEntry & Record<string, unknown>)[],
        ),
        pmdProfile: new FakeCollection<PmdProfile & Record<string, unknown>>('id', [
            profile as PmdProfile & Record<string, unknown>,
        ]),
        pmdBag: new FakeCollection('itemId', []),
        pmdStorage: new FakeCollection('itemId', []),
        pmdMissions: new FakeCollection('id', []),
        pmdTownRecords: new FakeCollection('id', []),
        pmdUnlockLedger: new FakeCollection('id', []),
    });
    TestBed.configureTestingModule({
        providers: [
            {
                provide: DatabaseService,
                useValue: { collections: async () => collections, listRunStates: async () => [] },
            },
        ],
    });
    return { save: TestBed.inject(SaveService) };
}

afterEach(() => TestBed.resetTestingModule());

describe('SaveService.setIqSkillOn', () => {
    it('switches a skill off on that Pokémon only', async () => {
        const { save } = setup([entry({ id: 'a' }), entry({ id: 'b', species: 'Eevee' })]);
        expect(await save.setIqSkillOn('a', 'Gap Prober', false)).toBe(true);
        const roster = await save.getRoster();
        expect(roster.find(r => r.id === 'a')?.iqSkillsOff).toEqual(['Gap Prober']);
        expect('iqSkillsOff' in roster.find(r => r.id === 'b')!).toBe(false);
    });

    it('keeps the list in the IQ table order, each name once', async () => {
        const { save } = setup([entry({ id: 'a' })]);
        await save.setIqSkillOn('a', 'Gap Prober', false);
        await save.setIqSkillOn('a', 'Item Catcher', false);
        await save.setIqSkillOn('a', 'Gap Prober', false);
        const expected = IQ_SKILLS.filter(s => s.name === 'Gap Prober' || s.name === 'Item Catcher').map(s => s.name);
        expect((await save.getRoster())[0].iqSkillsOff).toEqual(expected);
    });

    it('keeps an empty list when the last skill comes back on, for the other devices, and none where nothing was ever off', async () => {
        const { save } = setup([entry({ id: 'a', iqSkillsOff: ['Gap Prober', 'Item Catcher'] }), entry({ id: 'untouched' })]);
        await save.setIqSkillOn('a', 'Gap Prober', true);
        expect((await save.getRoster())[0].iqSkillsOff).toEqual(['Item Catcher']);
        await save.setIqSkillOn('a', 'Item Catcher', true);
        expect((await save.getRoster())[0].iqSkillsOff).toEqual([]);
        // On again for a skill already on leaves it as it was.
        expect(await save.setIqSkillOn('a', 'Item Catcher', true)).toBe(true);
        expect((await save.getRoster())[0].iqSkillsOff).toEqual([]);

        expect(await save.setIqSkillOn('untouched', 'Item Catcher', true)).toBe(true);
        expect('iqSkillsOff' in (await save.getRoster()).find(r => r.id === 'untouched')!).toBe(false);
    });

    it('refuses a name the IQ table does not have, and says false when the Pokémon is gone', async () => {
        const { save } = setup([entry({ id: 'a' })]);
        expect(await save.setIqSkillOn('a', 'Not A Skill', false)).toBe(false);
        expect('iqSkillsOff' in (await save.getRoster())[0]).toBe(false);
        expect(await save.setIqSkillOn('nobody', 'Gap Prober', false)).toBe(false);
    });

    it('drops a stale name already in the list on the next write', async () => {
        const { save } = setup([entry({ id: 'a', iqSkillsOff: ['Retired Skill'] })]);
        await save.setIqSkillOn('a', 'Item Catcher', false);
        expect((await save.getRoster())[0].iqSkillsOff).toEqual(['Item Catcher']);
    });

    it('keeps everything else the Pokémon carries', async () => {
        const { save } = setup([entry({ id: 'a', nickname: 'Sparky', iq: 200, favorite: true })]);
        await save.setIqSkillOn('a', 'Gap Prober', false);
        expect((await save.getRoster())[0]).toMatchObject({
            nickname: 'Sparky',
            iq: 200,
            favorite: true,
            iqSkillsOff: ['Gap Prober'],
        });
    });
});

describe('iqSkillsOff in a real RxDB', () => {
    it('stores as many skills switched off as the field may hold', async () => {
        expect(normalizeIqSkillsOff(IQ_SKILLS.map(s => s.name))).toHaveLength(Math.min(IQ_SKILLS.length, IQ_SKILLS_OFF_MAX));
        expect(pmdRosterSchema.properties.iqSkillsOff.maxItems).toBe(IQ_SKILLS_OFF_MAX);
        const longest = Math.max(...IQ_SKILLS.map(s => s.name.length));
        expect(longest).toBeLessThanOrEqual(pmdRosterSchema.properties.iqSkillsOff.items.maxLength);

        const db = await createRxDatabase({ name: uniqueDbName('iq-skills-off'), storage: saveTestStorage() });
        try {
            const { pmdRoster } = await db.addCollections({
                pmdRoster: {
                    schema: pmdRosterSchema as RxJsonSchema<PmdRosterEntry>,
                    migrationStrategies: pmdRosterMigrations,
                },
            });
            const all = normalizeIqSkillsOff(IQ_SKILLS.map(s => s.name));
            await pmdRoster.insert(entry({ id: 'a', iqSkillsOff: all }));
            const doc = await pmdRoster.findOne('a').exec();
            expect(doc?.toJSON().iqSkillsOff).toEqual(all);
        } finally {
            await db.remove();
        }
    });
});
