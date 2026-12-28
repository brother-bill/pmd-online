import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { NEVER } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { SHOVEL_ITEM_ID } from '../../../shared/config/flower-genetics';
import { EXTERIOR_ID, exteriorSize, type PlacedItem, type RoomLayout } from '../../../shared/lib/home-layout/placement';
import type { GardenSeedBag } from '../../../shared/types/records/garden';
import { StoryStateService } from '../../story/services/story-state.service';
import type { BedNews } from '../view-3d/rooms/pack-yard-plot';
import { FurnitureTransferRecovery } from './furniture-transfer.recovery';
import { GardenService } from './garden.service';
import { HomeEditorStore } from './home-editor.store';
import { YardBedsService } from './yard-beds.service';

const ROSE = 'flowers_rose_1';
const DAISY = 'flowers_town_3';
const TABLE = 'crafting_table';
/** A plant bred and grown here, on a one-cell bed. */
const TULIP: PlacedItem = { instanceId: 'tulip-1', furnitureId: DAISY, x: 2, y: 2, rot: 0, layer: 'floor', state: { genes: '222', stage: 'bloom', birthDay: '2026-12-20' } };

async function setup({ yard = [TULIP], inside = [] as PlacedItem[], storage = [] as { itemId: string; qty: number }[], shovel = true, bags = [] as GardenSeedBag[], blocked = new Set<string>(), shown = (room: RoomLayout): RoomLayout => room } = {}) {
    const has = storage.map(each => ({ ...each, lockedQty: 0 }));
    const save = {
        home: { id: 'main', tier: 1, rooms: [{ id: 'main', w: 8, h: 8, placed: inside }, { id: EXTERIOR_ID, ...exteriorSize(1), placed: yard }] } as Record<string, unknown>,
        profileChanges: () => NEVER,
        getHome: async () => save.home,
        updateHome: async (patch: Record<string, unknown>) => (save.home = { ...save.home, ...patch }),
        getStorage: async () => has.filter(({ qty }) => qty > 0).map(each => ({ ...each })),
        getBag: async () => (shovel ? [{ itemId: SHOVEL_ITEM_ID, qty: 1 }] : []),
        placeHomeItem: async (id: string, patch: Record<string, unknown>) => {
            const row = has.find(({ itemId, qty }) => itemId === id && qty > 0);
            if (row) {
                row.qty--;
                await save.updateHome(patch);
            }
            return !!row;
        },
        takeHomeItem: async (id: string, patch: Record<string, unknown>) => {
            const row = has.find(({ itemId }) => itemId === id);
            if (row) row.qty++;
            else has.push({ itemId: id, qty: 1, lockedQty: 0 });
            await save.updateHome(patch);
            return true;
        },
    };
    const garden = {
        seedBags: vi.fn(async () => bags),
        fits: (_room: RoomLayout, item: PlacedItem) => (blocked.has(`${item.x},${item.y}`) ? { ok: false, reason: 'not-your-ground' } : { ok: true }),
        plantSeedBag: vi.fn(async () => ({ ok: true, dayKey: '' })),
    };
    TestBed.configureTestingModule({ providers: [
        { provide: SaveService, useValue: save },
        { provide: SyncService, useValue: { markDirty: vi.fn() } },
        { provide: FurnitureTransferRecovery, useValue: { recover: async () => 0 } },
        { provide: StoryStateService, useValue: { cast: async () => null } },
        { provide: GardenService, useValue: garden },
        { provide: TranslationService, useValue: { instant: (key: string) => key } },
    ] });
    const store = TestBed.inject(HomeEditorStore);
    await store.loadForView();
    const beds = TestBed.inject(YardBedsService);
    await beds.open({ blocked: () => blocked, shown });
    const news: BedNews[] = [];
    beds.watch(each => news.push(each));
    const saved = (room = EXTERIOR_ID): PlacedItem[] => (save.home['rooms'] as RoomLayout[]).find(({ id }) => id === room)!.placed;
    return { beds, store, garden, saved, news, inStorage: (id: string) => has.find(({ itemId }) => itemId === id)?.qty ?? 0 };
}

afterEach(() => TestBed.resetTestingModule());

describe('the garden beds in the yard’s editor', () => {
    it('moves a bed with all that has grown in it, and saves it as it is put down', async () => {
        const { beds, saved, news } = await setup();
        expect(beds.takeUp('tulip-1')).toBe(true);
        expect(beds.inHand()).toMatchObject({ fresh: false, turns: false, trouble: null, grown: true });
        beds.moveBy(1, 2);
        expect(saved()).toEqual([TULIP]);
        expect(await beds.setDown()).toBe(true);
        expect(saved()).toEqual([{ ...TULIP, x: 3, y: 4 }]);
        expect(news).toEqual(['moved', 'moved', 'ground']);
        expect(beds.inHand()).toBeNull();
        expect(await beds.undo()).toBe(true);
        expect(saved()).toEqual([TULIP]);
        expect(beds.canUndo()).toBe(false);
    });

    it('puts one back where it stood, and writes nothing for one put down there', async () => {
        const { beds, store, saved } = await setup();
        const write = vi.spyOn(TestBed.inject(SaveService), 'updateHome');
        beds.takeUp('tulip-1');
        beds.moveBy(2, 0);
        beds.putBack();
        expect(store.rooms().at(-1)!.placed).toEqual([TULIP]);
        beds.takeUp('tulip-1');
        beds.moveBy(1, 0);
        beds.moveBy(-1, 0);
        expect(await beds.setDown()).toBe(true);
        expect(write).not.toHaveBeenCalled();
        expect(saved()).toEqual([TULIP]);
    });

    it('needs the Shovel to move a flower, but not to put it away', async () => {
        const { beds, saved, inStorage } = await setup({ shovel: false });
        beds.takeUp('tulip-1');
        expect(beds.inHand()?.fast).toBe('story.home.garden.refused.no-shovel');
        beds.moveBy(1, 0);
        expect(await beds.setDown()).toBe(false);
        expect(beds.held()).toMatchObject({ x: 2, y: 2, fast: true });
        expect(await beds.putAway()).toBe(true);
        expect(saved()).toEqual([]);
        expect(inStorage(DAISY)).toBe(1);
        expect(await beds.undo()).toBe(true);
        expect(saved()).toEqual([TULIP]);
    });

    it('may not be put down on the house, on another bed or past the yard', async () => {
        const { beds, saved } = await setup({ yard: [TULIP, { ...TULIP, instanceId: 'tulip-2', x: 4 }], blocked: new Set(['3,2']) });
        beds.takeUp('tulip-1');
        beds.moveBy(1, 0);
        expect(beds.inHand()?.trouble).toBe('packRooms.yard.beds.trouble.not-your-ground');
        expect(await beds.setDown()).toBe(false);
        beds.moveBy(1, 0);
        expect(beds.inHand()?.trouble).toBe('story.home.editor.blocked.occupied');
        beds.moveBy(-90, -90);
        expect(beds.held()).toMatchObject({ x: 0, y: 0 });
        expect(saved()).toHaveLength(2);
    });

    it('plants from storage as near as it fits, the next one beside it, and turns what can be turned', async () => {
        const { beds, saved, inStorage, news } = await setup({ storage: [{ itemId: DAISY, qty: 2 }, { itemId: TABLE, qty: 1 }], blocked: new Set(['3,3']) });
        const row = (id: string) => beds.rows().find(({ furnitureId }) => furnitureId === id)!;
        expect(row(DAISY)).toMatchObject({ kind: 'owned', count: 2, flower: { species: 'tulip' } });
        beds.take(row(DAISY), { x: 3, y: 3 });
        const first = beds.held()!;
        expect(Math.hypot(first.x - 3, first.y - 3)).toBe(1);
        expect(beds.drawn()!.placed).toHaveLength(2);
        expect(await beds.setDown()).toBe(true);
        expect(inStorage(DAISY)).toBe(1);
        expect(saved().at(-1)).toMatchObject({ x: first.x, y: first.y, state: { stage: 'seed' } });
        beds.take(row(DAISY), { x: 0, y: 0 });
        const next = beds.held()!;
        expect(Math.hypot(next.x - first.x, next.y - first.y)).toBe(1);
        expect(await beds.putAway()).toBe(true);
        expect(inStorage(DAISY)).toBe(1);
        news.length = 0;
        beds.take(row(TABLE), { x: 5, y: 5 });
        beds.turn();
        expect(beds.drawn()!.placed.at(-1)).toMatchObject({ furnitureId: TABLE, rot: 1 });
        expect(news).toEqual(['looks', 'looks']);
    });

    it('plants a seed bag, which nothing in the game did before', async () => {
        const { beds, garden } = await setup({ yard: [], bags: [{ species: 'rose', genes: '111' }, { species: 'tulip', genes: '222' }, { species: 'rose', genes: '111' }] });
        expect(beds.rows().map(({ kind, count }) => [kind, count])).toEqual([['seed', 2], ['seed', 1]]);
        beds.take(beds.rows()[1], { x: 1, y: 1 });
        expect(beds.inHand()).toMatchObject({ fresh: true, turns: false });
        beds.moveBy(1, 0);
        expect(await beds.setDown()).toBe(true);
        expect(garden.plantSeedBag).toHaveBeenCalledExactlyOnceWith(1, EXTERIOR_ID, { x: 2, y: 1 });
        expect(beds.inHand()).toBeNull();
    });

    it('brings out what stands indoors or past what this camp shows; without the Shovel it only goes to storage', async () => {
        const rose: PlacedItem = { ...TULIP, instanceId: 'rose-1', furnitureId: ROSE, x: 1, y: 3 };
        const shown = (room: RoomLayout): RoomLayout => ({ ...room, placed: [] });
        const { beds, saved } = await setup({ inside: [rose], shown });
        expect(beds.rows().filter(({ kind }) => kind === 'away').map(({ key }) => key)).toEqual(['away/rose-1', 'away/tulip-1']);
        beds.take(beds.rows().find(({ key }) => key === 'away/rose-1')!, { x: 4, y: 4 });
        expect(await beds.setDown()).toBe(true);
        expect(saved().at(-1)).toMatchObject({ instanceId: 'rose-1', state: rose.state });
        expect(saved('main')).toEqual([]);
        TestBed.resetTestingModule();
        const bare = await setup({ inside: [rose], shown, shovel: false });
        bare.beds.take(bare.beds.rows().find(({ key }) => key === 'away/rose-1')!, null);
        expect(bare.beds.inHand()?.fast).toBe('story.home.garden.refused.no-shovel');
        expect(bare.beds.held()).toBeNull();
        expect(await bare.beds.putAway()).toBe(true);
        expect(bare.inStorage(ROSE)).toBe(1);
        expect(bare.saved('main')).toEqual([]);
    });
});
