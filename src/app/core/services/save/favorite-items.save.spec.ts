import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { PmdProfileSchema, SAVE_LIMITS } from '@singularity/pmd-contracts';
import { SaveService } from './save.service';
import { DatabaseService } from '../database/database.service';
import { FakeCollection, withFakeLocal } from '../database/database.testing';
import type { PmdProfile } from '../database/database.service';
import { FAVORITE_ITEMS_MAX_LENGTH, FAVORITE_ITEMS_SETTING, KEEP_FAVORITES_SETTING, favoriteItemsOf, favoritesFirst } from './favorite-items';
import { FAVORITE_DUNGEONS_SETTING } from './favorite-dungeons';
import { ITEM_REGISTRY } from '../../../shared/config/item-registry';

/**
 * The starred items (owner 2026-12-26): ids in one string of the profile's
 * synced settings bag, as the starred dungeons are, with a length of its own
 * that refuses the next star before the cloud save would refuse the save.
 */
const BEFORE = '2026-11-01T00:00:00.000Z';

function setup(settings?: PmdProfile['settings']) {
    const profile = {
        id: 'main',
        teamName: 'Rescue Team',
        money: 0,
        rankPoints: 0,
        storyFlags: {},
        updatedAt: BEFORE,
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

describe('SaveService favorite items', () => {
    it('is empty on a save from before them, and reading it writes nothing', async () => {
        const { save } = setup();
        expect(await save.getFavoriteItems()).toEqual(new Set());
        const profile = await save.getProfile();
        expect('settings' in profile).toBe(false);
        expect(profile.updatedAt).toBe(BEFORE);
    });

    it('stars items, two at once included, keeping the rest of the bag and the starred dungeons', async () => {
        const { save } = setup({ other: 'kept', [FAVORITE_DUNGEONS_SETTING]: 'tiny-woods' });
        await Promise.all([save.setFavoriteItem('oran_berry', true), save.setFavoriteItem('reviver_seed', true)]);
        expect(await save.getFavoriteItems()).toEqual(new Set(['oran_berry', 'reviver_seed']));
        expect(await save.getFavoriteDungeons()).toEqual(new Set(['tiny-woods']));
        expect((await save.getProfile()).settings?.['other']).toBe('kept');
    });

    it('the last star taken off leaves no key at all', async () => {
        const { save } = setup({ other: 'kept', [FAVORITE_ITEMS_SETTING]: 'oran_berry' });
        expect(await save.setFavoriteItem('oran_berry', false)).toBe(true);
        expect((await save.getProfile()).settings).toEqual({ other: 'kept' });
    });

    it('writes nothing when it already is as asked', async () => {
        const { save } = setup({ [FAVORITE_ITEMS_SETTING]: 'oran_berry' });
        expect(await save.setFavoriteItem('oran_berry', true)).toBe(true);
        expect(await save.setFavoriteItem('apple_red', false)).toBe(true);
        expect((await save.getProfile()).updatedAt).toBe(BEFORE);
    });

    it('keeps an id only a newer build knows, through a star and a star taken off', async () => {
        const { save } = setup({ [FAVORITE_ITEMS_SETTING]: 'moon_lamp' });
        await save.setFavoriteItem('oran_berry', true);
        expect(await save.getFavoriteItems()).toEqual(new Set(['moon_lamp', 'oran_berry']));
        await save.setFavoriteItem('oran_berry', false);
        expect(await save.getFavoriteItems()).toEqual(new Set(['moon_lamp']));
    });

    it('refuses the star that would not fit, writes nothing for it, and takes one again after a star comes off', async () => {
        const { save } = setup();
        const starred: string[] = [];
        let refused = '';
        for (const id of Object.keys(ITEM_REGISTRY)) {
            if (await save.setFavoriteItem(id, true)) starred.push(id);
            else {
                refused = id;
                break;
            }
        }
        expect(refused).not.toBe('');
        // Every id comes back whole: none holds the separator.
        expect([...(await save.getFavoriteItems())]).toEqual(starred);
        const synced = PmdProfileSchema.parse(await save.getProfile());
        expect(favoriteItemsOf(synced)).toEqual(new Set(starred));

        await save.setFavoriteItem(starred[0], false);
        await save.setFavoriteItem(starred[1], false);
        await save.setFavoriteItem(starred[2], false);
        expect(await save.setFavoriteItem(refused, true)).toBe(true);
    });

    it('drops nothing from a list longer than this build allows, and still takes a star off it', async () => {
        const ids = Array.from({ length: 200 }, (_, i) => `newer_item_${i}`);
        const { save } = setup({ [FAVORITE_ITEMS_SETTING]: ids.join(',') });
        expect(ids.join(',').length).toBeGreaterThan(FAVORITE_ITEMS_MAX_LENGTH);
        expect(await save.setFavoriteItem('oran_berry', true)).toBe(false);
        expect((await save.getFavoriteItems()).size).toBe(200);
        expect(await save.setFavoriteItem(ids[0], false)).toBe(true);
        expect([...(await save.getFavoriteItems())]).toEqual(ids.slice(1));
    });
});

describe('keeping the starred items when the bag is stored (owner 2026-12-29)', () => {
    it('is on until turned off, remembers off, and leaves no key once back on', async () => {
        const { save } = setup({ other: 'kept' });
        expect(await save.getKeepFavorites()).toBe(true);
        await save.setKeepFavorites(true);
        expect((await save.getProfile()).updatedAt).toBe(BEFORE);

        await save.setKeepFavorites(false);
        expect(await save.getKeepFavorites()).toBe(false);
        // The cloud copy takes it as it is
        expect(PmdProfileSchema.parse(await save.getProfile()).settings).toEqual({ other: 'kept', [KEEP_FAVORITES_SETTING]: false });

        await save.setKeepFavorites(true);
        expect((await save.getProfile()).settings).toEqual({ other: 'kept' });
    });
});

describe('the stored string', () => {
    it('reads a value that is not a string as nothing starred', () => {
        expect(favoriteItemsOf({ settings: { [FAVORITE_ITEMS_SETTING]: 7 } })).toEqual(new Set());
        expect(favoriteItemsOf({ settings: { [FAVORITE_ITEMS_SETTING]: '' } })).toEqual(new Set());
        expect(favoriteItemsOf(null)).toEqual(new Set());
    });

    it('no item id holds the separator', () => {
        expect(Object.keys(ITEM_REGISTRY).filter(id => id.includes(','))).toEqual([]);
        expect(FAVORITE_ITEMS_MAX_LENGTH).toBeLessThan(SAVE_LIMITS.settingValueMax);
    });
});

describe('favoritesFirst', () => {
    it('puts the starred rows first, each half in the order it came', () => {
        const rows = ['a', 'b', 'c', 'd'].map(itemId => ({ itemId }));
        const order = (favorites: string[]) => favoritesFirst(rows, new Set(favorites)).map(row => row.itemId);
        expect(order(['d', 'b'])).toEqual(['b', 'd', 'a', 'c']);
        expect(order([])).toEqual(['a', 'b', 'c', 'd']);
        expect(order(['gone'])).toEqual(['a', 'b', 'c', 'd']);
    });
});
