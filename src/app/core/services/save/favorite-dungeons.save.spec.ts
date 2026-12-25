import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { PmdProfileSchema } from '@singularity/pmd-contracts';
import { SaveService } from './save.service';
import { DatabaseService } from '../database/database.service';
import { FakeCollection, withFakeLocal } from '../database/database.testing';
import type { PmdProfile } from '../database/database.service';
import { FAVORITE_DUNGEONS_SETTING, favoriteDungeonsOf } from './favorite-dungeons';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';

/**
 * The starred dungeons (owner 2026-12-24): ids in one string of the
 * profile's synced settings bag, so a save from before them reads as none
 * starred and needs no migration.
 */
function setup(settings?: PmdProfile['settings']) {
    const profile = {
        id: 'main',
        teamName: 'Rescue Team',
        money: 0,
        rankPoints: 0,
        storyFlags: {},
        updatedAt: '2026-11-01T00:00:00.000Z',
        ...(settings ? { settings } : {}),
    } as PmdProfile;
    const collections = withFakeLocal({
        pmdProfile: new FakeCollection<PmdProfile & Record<string, unknown>>('id', [
            profile as PmdProfile & Record<string, unknown>,
        ]),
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

describe('SaveService favorite dungeons', () => {
    it('is empty on a save from before them, and reading it writes nothing', async () => {
        const { save } = setup();
        expect(await save.getFavoriteDungeons()).toEqual(new Set());
        const profile = await save.getProfile();
        expect('settings' in profile).toBe(false);
        expect(profile.updatedAt).toBe('2026-11-01T00:00:00.000Z');
    });

    it('stars a dungeon, keeping the others and the rest of the bag', async () => {
        const { save } = setup({ other: 'kept' });
        await save.setFavoriteDungeon('tiny-woods', true);
        await save.setFavoriteDungeon('mt-thunder', true);
        expect(await save.getFavoriteDungeons()).toEqual(new Set(['tiny-woods', 'mt-thunder']));
        expect((await save.getProfile()).settings?.['other']).toBe('kept');
    });

    it('two stars pressed at once both land', async () => {
        const { save } = setup();
        await Promise.all([save.setFavoriteDungeon('tiny-woods', true), save.setFavoriteDungeon('mt-thunder', true)]);
        expect(await save.getFavoriteDungeons()).toEqual(new Set(['tiny-woods', 'mt-thunder']));
    });

    it('the last star taken off leaves no key at all', async () => {
        const { save } = setup({ other: 'kept', [FAVORITE_DUNGEONS_SETTING]: 'tiny-woods' });
        await save.setFavoriteDungeon('tiny-woods', false);
        expect((await save.getProfile()).settings).toEqual({ other: 'kept' });
    });

    it('writes nothing when it already is as asked', async () => {
        const { save } = setup({ [FAVORITE_DUNGEONS_SETTING]: 'tiny-woods' });
        await save.setFavoriteDungeon('tiny-woods', true);
        await save.setFavoriteDungeon('mt-thunder', false);
        expect((await save.getProfile()).updatedAt).toBe('2026-11-01T00:00:00.000Z');
    });

    it('keeps an id only a newer build knows', async () => {
        const { save } = setup({ [FAVORITE_DUNGEONS_SETTING]: 'moon-cellar' });
        await save.setFavoriteDungeon('tiny-woods', true);
        expect(await save.getFavoriteDungeons()).toEqual(new Set(['moon-cellar', 'tiny-woods']));
    });
});

describe('the stored string', () => {
    it('reads a value that is not a string as nothing starred', () => {
        expect(favoriteDungeonsOf({ settings: { [FAVORITE_DUNGEONS_SETTING]: 7 } })).toEqual(new Set());
        expect(favoriteDungeonsOf({ settings: { [FAVORITE_DUNGEONS_SETTING]: '' } })).toEqual(new Set());
        expect(favoriteDungeonsOf(null)).toEqual(new Set());
    });

    it('holds every dungeon at once, through the cloud save contract', async () => {
        const { save } = setup();
        for (const { id } of DUNGEON_REGISTRY) await save.setFavoriteDungeon(id, true);
        // Every id comes back whole: none holds the separator.
        expect([...(await save.getFavoriteDungeons())]).toEqual(DUNGEON_REGISTRY.map(def => def.id));
        const synced = PmdProfileSchema.parse(await save.getProfile());
        expect(favoriteDungeonsOf(synced)).toEqual(new Set(DUNGEON_REGISTRY.map(def => def.id)));
    });
});
