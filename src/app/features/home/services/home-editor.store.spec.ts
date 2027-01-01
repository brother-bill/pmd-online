import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import { HomeVisitStore } from './home-visit.store';
import { HomeService } from './home.service';
import { HomeEditorStore } from './home-editor.store';
import { View2dOnlyService } from './view-2d-only.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { FurnitureTransferRecovery } from './furniture-transfer.recovery';
import { BALANCE } from '../../../shared/config/balance.config';
import { EXTERIOR_ID, LAYOUT_RULES_VERSION, PERCH_RULES, exteriorSize, roomDoor, type Cell } from '../../../shared/lib/home-layout/placement';
import { home3dPieces } from '../view-3d/shared/home-3d-layout';
import { SHOVEL_ITEM_ID } from '../../../shared/config/flower-genetics';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { useFurnitureShapes } from '../../../../testing/furniture-shapes';

useFurnitureShapes();

/**
 * An in-memory stand-in for the save layer with the SAME cap semantics the
 * real one has, so "place then pick up leaves storage byte-identical" is a
 * claim about behaviour and not about a mock that always says yes.
 */
class FakeSave {
    home: Record<string, unknown> = { id: 'main', tier: 1 };
    storage: { itemId: string; qty: number; lockedQty: number }[] = [];
    bag: { itemId: string; qty: number }[] = [];
    storageCap = 100;
    bagCap = 8;

    profileChanges() {
        return NEVER;
    }

    async getHome() {
        return this.home as never;
    }

    async updateHome(patch: Record<string, unknown>) {
        this.home = { ...this.home, ...patch, id: 'main' };
        return this.home as never;
    }

    async placeHomeItem(itemId: string, patch: Record<string, unknown>) {
        const before = this.home;
        await this.updateHome(patch);
        let consumed = false;
        try {
            consumed = await this.consumeFromStorage(itemId) || await this.removeFromBag(itemId);
            return consumed;
        } finally {
            if (!consumed) this.home = before;
        }
    }

    /**
     * Mirrors SaveService.takeHomeItem: RESERVE the credit, then drop the
     * layout — and refuse without writing the layout when there is nowhere to
     * put the piece.
     *
     * Deliberately not `bankToStorage`: that is the dungeon-loot path, and its
     * over-cap surplus lands in the withdraw-only locked bin that the
     * placement debit cannot reach. A fake that credits the wrong bin passes
     * while the real editor refuses, which is the bug this spec exists to
     * catch.
     */
    async takeHomeItem(itemId: string, patch: Record<string, unknown>) {
        if (
            !(await this.storeGranted(itemId, 1)) &&
            !(await this.addToBag(itemId, 1, { enforceCap: true }))
        ) {
            return false;
        }
        await this.updateHome(patch);
        return true;
    }

    async getStorage() {
        return this.storage.map(e => ({ ...e }));
    }

    async getBag() {
        return this.bag.map(e => ({ ...e }));
    }

    async consumeFromStorage(itemId: string, qty = 1) {
        const row = this.storage.find(e => e.itemId === itemId);
        if (!row || row.qty < qty) return false;
        row.qty -= qty;
        if (row.qty === 0 && row.lockedQty === 0) {
            this.storage = this.storage.filter(e => e !== row);
        }
        return true;
    }

    async removeFromBag(itemId: string, qty = 1) {
        const row = this.bag.find(e => e.itemId === itemId);
        if (!row || row.qty < qty) return false;
        row.qty -= qty;
        if (row.qty === 0) this.bag = this.bag.filter(e => e !== row);
        return true;
    }

    /** Mirrors SaveService.bankToStorage: what fits stores, the rest locks. */
    async bankToStorage(itemId: string, qty = 1) {
        const used = this.storage.reduce((sum, e) => sum + e.qty, 0);
        const fits = Math.max(0, Math.min(qty, this.storageCap - used));
        const overflow = qty - fits;
        const row = this.storage.find(e => e.itemId === itemId);
        if (row) {
            row.qty += fits;
            row.lockedQty += overflow;
        } else {
            this.storage.push({ itemId, qty: fits, lockedQty: overflow });
        }
    }

    /** Mirrors SaveService.storeGranted: UNDER the cap or not at all. */
    async storeGranted(itemId: string, qty = 1) {
        const used = this.storage.reduce((sum, e) => sum + e.qty, 0);
        if (used + qty > this.storageCap) return false;
        const row = this.storage.find(e => e.itemId === itemId);
        if (row) row.qty += qty;
        else this.storage.push({ itemId, qty, lockedQty: 0 });
        return true;
    }

    /** Mirrors SaveService.addToBag — all-or-nothing under the bag cap. */
    async addToBag(itemId: string, qty = 1, opts: { enforceCap?: boolean } = {}) {
        const row = this.bag.find(e => e.itemId === itemId);
        if (opts.enforceCap && !row && this.bag.length + 1 > this.bagCap) return false;
        if (row) row.qty += qty;
        else this.bag.push({ itemId, qty });
        return true;
    }

    /** Mirrors SaveService.withdrawLockedFromStorage: locked → bag, cap-checked. */
    async withdrawLockedFromStorage(itemId: string, qty = 1) {
        const row = this.storage.find(e => e.itemId === itemId);
        if (!row || row.lockedQty < qty) return false;
        if (!(await this.addToBag(itemId, qty, { enforceCap: true }))) return false;
        row.lockedQty -= qty;
        if (row.qty <= 0 && row.lockedQty <= 0) {
            this.storage = this.storage.filter(e => e !== row);
        }
        return true;
    }

    /** Mirrors SaveService.normalizeStorageOverflow's promote half. */
    async normalizeStorageOverflow() {
        const rows = [...this.storage].sort((a, b) => a.itemId.localeCompare(b.itemId));
        const used = rows.reduce((sum, e) => sum + e.qty, 0);
        let free = this.storageCap - used;
        for (const row of rows) {
            if (free <= 0) break;
            const promote = Math.min(row.lockedQty, free);
            if (promote <= 0) continue;
            free -= promote;
            row.qty += promote;
            row.lockedQty -= promote;
        }
        this.storage = this.storage.filter(e => e.qty > 0 || e.lockedQty > 0);
    }
}

function setup(configure: (save: FakeSave) => void = () => undefined) {
    const save = new FakeSave();
    configure(save);
    const markDirty = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            HomeEditorStore,
            { provide: SaveService, useValue: save },
            { provide: SyncService, useValue: { markDirty } },
            // Recovery is a load-time read of the REAL database; the editor
            // under test is not what it repairs, and letting it reach Dexie
            // from jsdom would open a database no spec asked for.
            { provide: FurnitureTransferRecovery, useValue: { recover: async () => 0 } },
        ],
    });
    return { save, markDirty, store: TestBed.inject(HomeEditorStore) };
}

/** Hold the piece in hand over a cell, and put it down. */
function placeAt(store: HomeEditorStore, cell: Cell): Promise<boolean> {
    store.setCursor(cell);
    return store.place();
}

/** Stock the storeroom with n copies of a piece. */
function stock(save: FakeSave, itemId: string, qty = 1) {
    save.storage.push({ itemId, qty, lockedQty: 0 });
}

afterEach(() => TestBed.resetTestingModule());

describe('HomeEditorStore — placement transaction', () => {
    it('holds the hand, room, cursor and rotation steady while saving', async () => {
        const { save, store } = setup(s => { stock(s, 'table'); stock(s, 'lamp'); });
        await store.loadForView();
        store.select('table');
        store.setCursor({ x: 2, y: 2 });
        store.rotate();
        const before = structuredClone({ rooms: store.rooms(), storage: save.storage });
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        const update = save.updateHome.bind(save);
        vi.spyOn(save, 'updateHome').mockImplementationOnce(async patch => {
            await gate;
            return update(patch);
        });
        const placing = store.place();
        expect(store.saving()).toBe(true);
        store.setCursor({ x: 4, y: 4 });
        store.selectRoom(1);
        store.select('lamp');
        store.select(null);
        store.rotate();
        expect(await store.putAway()).toBe(false);
        expect(await store.undo()).toBe(false);
        expect(await store.place()).toBe(false);
        expect(store.refusal()?.key).toBe('story.home.editor.saving');
        expect(store.rooms()).toEqual(before.rooms);
        expect(save.storage).toEqual(before.storage);
        expect(store.heldFurnitureId()).toBe('table');
        expect(store.activeRoomIndex()).toBe(0);
        expect(store.heldItem()).toMatchObject({ x: 2, y: 2, rot: 1 });
        release();
        expect(await placing).toBe(true);
        expect(store.saving()).toBe(false);
        expect(store.room()!.placed).toMatchObject([{ furnitureId: 'table', x: 2, y: 2, rot: 1 }]);
        expect(store.heldFurnitureId()).toBeNull();
    });

    it.each(['edge', 'door', 'occupied', 'rotated-edge'])(
        'a refused %s placement leaves hand, saved rooms and inventory unchanged', async reason => {
            const { save, store } = setup(s => { stock(s, 'table', 2); });
            await store.loadForView();
            store.select('table');
            if (reason === 'occupied') await placeAt(store, { x: 2, y: 2 });
            if (reason === 'rotated-edge') store.rotate();
            const room = store.room()!;
            const cell = reason === 'door' ? roomDoor(room)
                : reason === 'occupied' ? { x: 2, y: 2 }
                : { x: room.w - 1, y: room.h - 1 };
            store.setCursor(cell);
            expect(store.validity()?.ok).toBe(false);
            const before = structuredClone({ rooms: store.rooms(), home: save.home, storage: save.storage });
            expect(await placeAt(store, cell)).toBe(false);
            expect(store.rooms()).toEqual(before.rooms);
            expect(save.home).toEqual(before.home);
            expect(save.storage).toEqual(before.storage);
            expect(store.heldFurnitureId()).toBe('table');
            expect(store.refusal()?.key).toMatch(/^story\.home\.editor\.blocked\./);
        },
    );

    it('does not spend two copies on overlapping confirms at the same cell', async () => {
        const { save, store } = setup(s => stock(s, 'lamp', 2));
        await store.loadForView();
        store.select('lamp');
        store.setCursor({ x: 2, y: 2 });

        const results = await Promise.all([store.place(), store.place()]);

        expect(results.filter(Boolean)).toHaveLength(1);
        expect(store.room()!.placed).toHaveLength(1);
        expect(save.storage).toEqual([{ itemId: 'lamp', qty: 1, lockedQty: 0 }]);
    });

    it('keeps the hand, inventory, saved room and drawn room on a failed save', async () => {
        const { save, store } = setup(s => stock(s, 'lamp'));
        await store.loadForView();
        store.select('lamp');
        const before = structuredClone({ home: save.home, storage: save.storage, rooms: store.rooms() });
        vi.spyOn(save, 'updateHome').mockRejectedValueOnce(new Error('disk full'));

        expect(await store.place()).toBe(false);

        expect(save.home).toEqual(before.home);
        expect(save.storage).toEqual(before.storage);
        expect(store.rooms()).toEqual(before.rooms);
        expect(store.heldFurnitureId()).toBe('lamp');
        expect(store.canUndo()).toBe(false);
        expect(store.refusal()?.key).toBe('story.home.editor.save-failed');
    });
});

describe('HomeEditorStore — the house door has an owner (owner 2026-11-20: stuck with no Decorate)', () => {
    it('a scene leaving late keeps the door another scene opened since', () => {
        const { store } = setup();
        const outdoors = {};
        const room = {};
        // The room has staged and opened its door; the plot it was entered
        // from is only now shut down by Phaser.
        store.setInsideHouse(true, room);
        store.leaveHouse(outdoors);
        expect(store.insideHouse()).toBe(true);
    });

    it('a scene leaving closes its own door, and a door nobody owns', () => {
        const { store } = setup();
        const room = {};
        store.setInsideHouse(true, room);
        store.leaveHouse(room);
        expect(store.insideHouse()).toBe(false);
        store.setInsideHouse(true);
        store.leaveHouse(room);
        expect(store.insideHouse()).toBe(false);
    });

});

describe('HomeEditorStore — the Decorate entry (decorate-entry.ts)', () => {
    const ROOM = { place: 'room', access: 'open' } as const;
    const YARD = { place: 'yard', access: 'open' } as const;

    it('is hidden with no door and in the plain room, and a walk-in on the camp', () => {
        const { store } = setup();
        expect(store.entry()).toEqual({ kind: 'hidden' });
        store.setHouseDoor(YARD, {}, vi.fn());
        expect(store.entry()).toEqual({ kind: 'walk-in' });
        expect(store.insideHouse()).toBe(false);
        store.setHouseDoor(ROOM, {});
        expect(store.entry()).toEqual({ kind: 'hidden' });
        expect(store.insideHouse()).toBe(true);
    });

    it('a press goes in by the camp\'s own way in, which goes with its door', () => {
        const { store } = setup();
        const walkIn = vi.fn();
        store.setHouseDoor(YARD, {}, walkIn);
        expect(store.pressDecorate()).toBe(true);
        expect(walkIn).toHaveBeenCalledOnce();
        store.setHouseDoor(null);
        expect(store.pressDecorate()).toBe(false);
        expect(walkIn).toHaveBeenCalledOnce();
    });

    it('is hidden in 2D-only mode, and no press gets in (owner 2026-12-21)', () => {
        const { store } = setup();
        const modes = TestBed.inject(View2dOnlyService);
        const walkIn = vi.fn();
        store.setHouseDoor(YARD, {}, walkIn);
        modes.campHeld.set(true);
        expect(store.entry()).toEqual({ kind: 'hidden' });
        expect(store.pressDecorate()).toBe(false);
        expect(walkIn).not.toHaveBeenCalled();
        // Out of the mode (3D tried again and drawn): Decorate is back.
        modes.campHeld.set(false);
        expect(store.entry()).toEqual({ kind: 'walk-in' });
    });

    it('a blocked press says why, beside the button, until the door changes, and never opens', () => {
        const { store } = setup();
        store.setHouseDoor({ place: 'yard', access: 'tent' }, {});
        expect(store.entry()).toEqual({ kind: 'blocked', block: 'tent' });
        expect(store.doorNotice()).toBeNull();
        expect(store.pressDecorate()).toBe(true);
        expect(store.doorNotice()).toMatchObject({ key: 'story.home.editor.no-room' });
        // The same door published again (a rooms re-read) keeps the line…
        store.setHouseDoor({ place: 'yard', access: 'tent' }, {});
        expect(store.doorNotice()).not.toBeNull();
        // …a different one drops it.
        store.setHouseDoor(YARD, {});
        expect(store.doorNotice()).toBeNull();
    });

});

describe('HomeEditorStore — loading', () => {
    it('opens a purchased floor with the same migrated coordinates as the visitor snapshot', async () => {
        const { store } = setup(save => {
            save.home = { id: 'main', tier: 3, rooms: [{ id: 'main', w: 8, h: 6,
                placed: [{ instanceId: 'crate-1', furnitureId: 'crate', x: 2, y: 2, rot: 0 }],
            }] };
        });
        expect(await store.loadForView()).toBe(true);
        expect(store.rooms().map(room => [room.id, room.w, room.h]))
            .toEqual([['main', 12, 8], ['ext', 8, 6], ['yard', 9, 9]]);
        expect(store.rooms()[0].placed[0]).toMatchObject({ instanceId: 'crate-1', x: 4, y: 2 });
        store.selectRoom(1);
        expect(store.room()?.id).toBe('ext');
    });

    it('has no room to load at tier 0', async () => {
        const { store } = setup(save => (save.home = { id: 'main', tier: 0 }));
        expect(await store.loadForView()).toBe(false);
        expect(store.rooms()).toEqual([]);
    });

    it('builds the tier-1 cabin plus a yard', async () => {
        const { store } = setup();
        expect(await store.loadForView()).toBe(true);
        expect(store.rooms().map(r => r.id)).toEqual(['main', EXTERIOR_ID]);
        expect(store.room()).toMatchObject({ id: 'main', w: 8, h: 6 });
    });

    it('grows with the tier', async () => {
        const { store } = setup(save => (save.home = { id: 'main', tier: 3 }));
        await store.loadForView();
        // The yard grows with the tier too since W5a (doc 33 §3): it is the
        // ground within `yardRadiusByTier` cells of the door, so tier 3's
        // radius of 4 is a 9×9 grid with the door dead centre.
        expect(store.rooms().map(r => `${r.id}:${r.w}x${r.h}`)).toEqual([
            'main:12x8',
            'ext:8x6',
            `${EXTERIOR_ID}:9x9`,
        ]);
    });

    it('drops a saved row whose piece this build no longer knows', async () => {
        const { store } = setup(save => {
            save.home = {
                id: 'main',
                tier: 1,
                rooms: [
                    {
                        id: 'main',
                        w: 8,
                        h: 6,
                        placed: [
                            { instanceId: 'lamp-1', furnitureId: 'lamp', x: 2, y: 2, rot: 0 },
                            { instanceId: 'ghost-1', furnitureId: 'from_the_future', x: 3, y: 3 },
                        ],
                    },
                ],
            };
        });
        await store.loadForView();
        expect(store.room()!.placed.map(p => p.furnitureId)).toEqual(['lamp']);
    });

    it('never reissues an instance id a saved room already uses', async () => {
        const { store } = setup(save => {
            stock(save, 'lamp', 1);
            save.home = {
                id: 'main',
                tier: 1,
                rooms: [
                    {
                        id: 'main',
                        w: 8,
                        h: 6,
                        placed: [{ instanceId: 'lamp-7', furnitureId: 'lamp', x: 6, y: 4, rot: 0 }],
                    },
                ],
            };
        });
        await store.loadForView();
        store.select('lamp');
        store.setCursor({ x: 2, y: 2 });
        await store.place();
        const ids = store.room()!.placed.map(p => p.instanceId);
        expect(new Set(ids).size).toBe(ids.length);
        expect(ids).toContain('lamp-8');
    });
});

describe('HomeEditorStore — inventory truth (doc 22 §4)', () => {
    it('leaves storage byte-identical after place → pick up', async () => {
        const { save, store } = setup(s => stock(s, 'table', 2));
        await store.loadForView();
        const before = await save.getStorage();

        store.select('table');
        store.setCursor({ x: 2, y: 2 });
        expect(await store.place()).toBe(true);
        expect(await save.getStorage()).toEqual([
            { itemId: 'table', qty: 1, lockedQty: 0 },
        ]);

        expect(await store.putAway()).toBe(true);
        expect(await save.getStorage()).toEqual(before);
        expect(store.room()!.placed).toEqual([]);
    });

    it('round-trips the LAST copy without leaving a phantom row behind', async () => {
        const { save, store } = setup(s => stock(s, 'lamp', 1));
        await store.loadForView();
        store.select('lamp');
        store.setCursor({ x: 2, y: 2 });
        await store.place();
        expect(await save.getStorage()).toEqual([]);
        await store.putAway();
        expect(await save.getStorage()).toEqual([{ itemId: 'lamp', qty: 1, lockedQty: 0 }]);
    });

    it('takes from the bag when the storeroom has none — a piece just bought', async () => {
        const { save, store } = setup(s => s.bag.push({ itemId: 'lamp', qty: 1 }));
        await store.loadForView();
        store.select('lamp');
        store.setCursor({ x: 2, y: 2 });
        expect(await store.place()).toBe(true);
        expect(save.bag).toEqual([]);
        // Picking it up files it in the storeroom, where furniture lives
        await store.putAway();
        expect(await save.getStorage()).toEqual([{ itemId: 'lamp', qty: 1, lockedQty: 0 }]);
    });

    it('never places a piece the player does not actually own', async () => {
        const { store } = setup();
        await store.loadForView();
        store.select('table');
        expect(store.heldFurnitureId()).toBeNull();
        expect(store.refusal()?.key).toBe('story.home.editor.none-left');
        expect(await store.place()).toBe(false);
        expect(store.room()!.placed).toEqual([]);
    });

    /**
     * The round trip that was broken (owner report 2026-09-20).
     *
     * A pick-up used to go through `bankToStorage`, so with the storeroom at
     * its rank cap the piece landed in the withdraw-only locked bin — which
     * the placement debit cannot reach. The palette still listed it (the
     * catalogue counts locked copies), so the player saw a piece they owned,
     * pressed place, and were told "you have no {{item}} left". `lockedQty`
     * is saved, so the refresh they tried next reloaded the same dead end.
     */
    it('takes an over-cap pick-up somewhere it can be placed from again', async () => {
        const { save, store } = setup(s => {
            stock(s, 'lamp', 1);
            s.storageCap = 1;
        });
        await store.loadForView();
        store.select('lamp');
        store.setCursor({ x: 2, y: 2 });
        await store.place();
        // Fill the cap while the lamp is out on the floor
        save.storage.push({ itemId: 'apple_red', qty: 1, lockedQty: 0 });
        expect(await store.putAway()).toBe(true);
        // Nowhere under the cap, so the bag — never the locked bin
        expect(await save.getStorage()).not.toContainEqual(
            expect.objectContaining({ itemId: 'lamp' }),
        );
        expect(save.bag).toContainEqual({ itemId: 'lamp', qty: 1 });

        // …and it goes straight back down, which is the whole bug
        store.select('lamp');
        store.setCursor({ x: 4, y: 2 });
        expect(await store.place()).toBe(true);
        expect(store.room()!.placed.map(p => p.furnitureId)).toEqual(['lamp']);
    });

    it('refuses the pick-up when neither storeroom nor bag has room', async () => {
        const { save, store } = setup(s => {
            stock(s, 'lamp', 1);
            s.storageCap = 1;
            s.bagCap = 0;
        });
        await store.loadForView();
        store.select('lamp');
        store.setCursor({ x: 2, y: 2 });
        await store.place();
        save.storage.push({ itemId: 'apple_red', qty: 1, lockedQty: 0 });

        expect(await store.putAway()).toBe(false);
        // The piece is still on the floor, not in a bin nothing can reach
        expect(store.room()!.placed.map(p => p.furnitureId)).toEqual(['lamp']);
        expect(save.bag).toEqual([]);
        expect(store.refusal()).toMatchObject({
            key: 'story.home.editor.no-storage-room',
        });
    });

    it('heals a save already holding a locked copy, once there is room', async () => {
        // Exactly the shape a bitten save carries: owned, unplaceable.
        const { save, store } = setup(s => {
            s.storage.push({ itemId: 'lamp', qty: 0, lockedQty: 1 });
            s.storageCap = 4;
        });
        await store.loadForView();
        store.select('lamp');
        store.setCursor({ x: 2, y: 2 });
        expect(await store.place()).toBe(true);
        expect(save.storage).toEqual([]);
    });

    it('unsticks a locked copy through the bag when the storeroom stays full', async () => {
        const { save, store } = setup(s => {
            s.storage.push({ itemId: 'apple_red', qty: 1, lockedQty: 0 });
            s.storage.push({ itemId: 'lamp', qty: 0, lockedQty: 1 });
            s.storageCap = 1;
        });
        await store.loadForView();
        store.select('lamp');
        store.setCursor({ x: 2, y: 2 });
        expect(await store.place()).toBe(true);
        // One copy left the locked bin; nothing else moved, and the bag slot
        // it passed through is free again.
        expect(save.storage).toEqual([{ itemId: 'apple_red', qty: 1, lockedQty: 0 }]);
        expect(save.bag).toEqual([]);
    });

    it('says the copy is stuck rather than claiming there is none left', async () => {
        const { save, store } = setup(s => {
            s.storage.push({ itemId: 'apple_red', qty: 1, lockedQty: 0 });
            s.storage.push({ itemId: 'lamp', qty: 0, lockedQty: 1 });
            s.storageCap = 1;
            s.bagCap = 0;
        });
        await store.loadForView();
        store.select('lamp');
        store.setCursor({ x: 2, y: 2 });
        expect(await store.place()).toBe(false);
        expect(store.refusal()).toMatchObject({
            key: 'story.home.editor.stuck-in-storage',
        });
        // Refused, not consumed: the copy is still there to rescue later
        expect(save.storage).toContainEqual({ itemId: 'lamp', qty: 0, lockedQty: 1 });
        expect(store.room()!.placed).toEqual([]);
    });

    it('keeps carrying a piece while copies remain, and lets go at the last one', async () => {
        const { store } = setup(s => stock(s, 'lamp', 2));
        await store.loadForView();
        store.select('lamp');
        store.setCursor({ x: 2, y: 2 });
        await store.place();
        expect(store.heldFurnitureId()).toBe('lamp');
        store.setCursor({ x: 4, y: 2 });
        await store.place();
        expect(store.heldFurnitureId()).toBeNull();
    });
});

describe('HomeEditorStore — refusals are announced', () => {
    it('announces the door-path refusal instead of only refusing', async () => {
        const { store } = setup(s => {
            stock(s, 'crate', 1);
            s.home = { id: 'main', tier: 1 };
        });
        await store.loadForView();
        const door = roomDoor(store.room()!);
        store.select('crate');
        store.setCursor(door);
        expect(await store.place()).toBe(false);
        expect(store.refusal()?.key).toBe('story.home.editor.blocked.blocks-door');
        expect(store.room()!.placed).toEqual([]);
    });

    it('refuses at the tier cap and says the cap is the reason', async () => {
        const { store } = setup(s => stock(s, 'lamp', BALANCE.homeSlotsByTier[1] + 2));
        await store.loadForView();
        store.select('lamp');
        // Fill the room row by row, skipping the wall row and the doorway
        let placed = 0;
        for (let y = 1; y < 6 && placed < BALANCE.homeSlotsByTier[1]; y++) {
            for (let x = 0; x < 8 && placed < BALANCE.homeSlotsByTier[1]; x++) {
                store.setCursor({ x, y });
                if (await store.place()) placed++;
                if (!store.heldFurnitureId()) store.select('lamp');
            }
        }
        expect(placed).toBe(BALANCE.homeSlotsByTier[1]);
        store.setCursor({ x: 7, y: 5 });
        expect(await store.place()).toBe(false);
        expect(store.refusal()?.key).toBe('story.home.editor.blocked.slots-full');
    });

    it('lets a bed overlap the art packs\' pieces, but not be where one is, in the yard alone', async () => {
        const { store } = setup(s => stock(s, 'flowers_town_1', 1));
        await store.loadForView();
        const { w, h } = getFurnitureDef('flowers_town_1')!.footprint;
        const middle = { x: 1 + w / 2, y: 1 + h / 2 };
        store.setCoveredGround(new Set(['1,1']), [middle]);
        store.selectRoom(1);
        store.select('flowers_town_1');
        store.setCursor({ x: 1, y: 1 });
        expect(await store.place()).toBe(false);
        expect(store.refusal()?.key).toBe('story.home.editor.blocked.occupied');
        store.setCoveredGround(new Set(['1,1']), [{ ...middle, x: middle.x + 0.1 }]);
        expect(await store.place()).toBe(true);
    });

    it('refuses an indoors piece in the yard', async () => {
        const { store } = setup(s => stock(s, 'bookshelf', 1));
        await store.loadForView();
        store.selectRoom(1); // the yard
        expect(store.room()!.id).toBe(EXTERIOR_ID);
        store.select('bookshelf');
        store.setCursor({ x: 1, y: 1 });
        expect(await store.place()).toBe(false);
        expect(store.refusal()?.key).toBe('story.home.editor.blocked.outdoors-only');
    });
});

describe('HomeEditorStore — undo', () => {
    it('is a single level and says when there is nothing left', async () => {
        const { store } = setup(s => stock(s, 'lamp', 2));
        await store.loadForView();
        store.select('lamp');
        store.setCursor({ x: 2, y: 2 });
        await store.place();
        store.setCursor({ x: 4, y: 2 });
        await store.place();

        expect(await store.undo()).toBe(true);
        expect(store.room()!.placed).toHaveLength(1);
        expect(await store.undo()).toBe(false);
        expect(store.refusal()?.key).toBe('story.home.editor.nothing-to-undo');
        expect(store.room()!.placed).toHaveLength(1);
    });

    it('puts a picked-up piece back exactly where it was', async () => {
        const { save, store } = setup(s => stock(s, 'table', 1));
        await store.loadForView();
        store.select('table');
        store.setCursor({ x: 3, y: 2 });
        await store.place();
        const original = { ...store.room()!.placed[0] };

        await store.putAway();
        expect(await store.undo()).toBe(true);
        expect(store.room()!.placed).toEqual([original]);
        expect(await save.getStorage()).toEqual([]);
    });

});

describe('HomeEditorStore — autosave', () => {
    it('writes the home and marks the sync throttle on every commit', async () => {
        const { save, store, markDirty } = setup(s => stock(s, 'lamp', 1));
        await store.loadForView();
        expect(markDirty).not.toHaveBeenCalled();

        store.select('lamp');
        store.setCursor({ x: 2, y: 2 });
        await store.place();

        expect(markDirty).toHaveBeenCalledTimes(1);
        const rooms = save.home['rooms'] as { id: string; placed: unknown[] }[];
        expect(rooms.find(r => r.id === 'main')!.placed).toHaveLength(1);
        expect(save.home['tier']).toBe(1);

        await store.putAway();
        expect(markDirty).toHaveBeenCalledTimes(2);
    });

    it('writes a saved piece nothing stands any more back untouched, in a build that converts nothing', async () => {
        const kotatsu = { instanceId: 'kotatsu-1', furnitureId: 'kotatsu', x: 1, y: 2, rot: 0, layer: 'object', from: 'an older build' };
        const { save, store } = setup(s => {
            stock(s, 'lamp', 1);
            s.home = { id: 'main', tier: 1, rooms: [{ id: 'main', w: 9, h: 7, placed: [kotatsu] }] };
        });
        await store.loadForView();
        expect(store.room()!.placed).toEqual([]);
        store.select('lamp');
        store.setCursor({ x: 5, y: 3 });
        await store.place();

        const placed = (save.home['rooms'] as { id: string; placed: { furnitureId: string }[] }[]).find(r => r.id === 'main')!.placed;
        expect(placed.map(item => item.furnitureId).sort()).toEqual(['kotatsu', 'lamp']);
        expect(placed.find(item => item.furnitureId === 'kotatsu')).toEqual(kotatsu);
    });

    it('reloads what it saved', async () => {
        const { save, store } = setup(s => stock(s, 'bookshelf', 1));
        await store.loadForView();
        store.select('bookshelf');
        store.setCursor({ x: 4, y: 3 });
        store.rotate();
        await store.place();
        const saved = store.room()!.placed[0];

        await store.loadForView();
        expect(store.room()!.placed).toEqual([saved]);
        expect(save.home['rooms']).toBeDefined();
    });
});

/** Lift and carry: THAT piece is picked up to be moved, turned the way it stood. */
describe('HomeEditorStore — lift and carry', () => {
    /** The saved layout's placements in one room, as the save holds them. */
    function savedIn(save: FakeSave, roomId = 'main'): Record<string, unknown>[] {
        const rooms = (save.home['rooms'] ?? []) as { id: string; placed: Record<string, unknown>[] }[];
        return rooms.find(room => room.id === roomId)?.placed ?? [];
    }

    /** A table set down at (2,2), turned once, with nothing left in the storeroom. */
    async function withPlacedTable(configure: (save: FakeSave) => void = () => undefined) {
        const harness = setup(s => { stock(s, 'table', 1); configure(s); });
        await harness.store.loadForView();
        harness.store.select('table');
        harness.store.setCursor({ x: 2, y: 2 });
        harness.store.rotate();
        expect(await harness.store.place()).toBe(true);
        const table = { ...harness.store.room()!.placed.find(p => p.furnitureId === 'table')! };
        expect(harness.store.heldFurnitureId()).toBeNull();
        return { ...harness, table };
    }

    it('lifts the piece under the cursor with its rotation, out of the room but not out of the save', async () => {
        const { save, store, table } = await withPlacedTable();
        const home = structuredClone(save.home);
        const storage = structuredClone(save.storage);
        store.setCursor({ x: 3, y: 3 }); // any cell of the table, not only its anchor

        expect(store.lift()).toBe(true);

        expect(store.liftedItem()).toEqual(table);
        expect(store.heldFurnitureId()).toBe('table');
        expect(store.heldItem()).toEqual(table);
        // Out of the room in memory: validity does not collide with it.
        expect(store.room()!.placed).toEqual([]);
        expect(store.itemUnderCursor()).toBeUndefined();
        expect(store.validity()?.ok).toBe(true);
        // Nothing written, nothing transferred.
        expect(save.home).toEqual(home);
        expect(save.storage).toEqual(storage);
    });

    it('places a lifted piece in ONE layout write with no inventory transfer', async () => {
        const { save, store, table } = await withPlacedTable();
        store.setCursor({ x: 2, y: 2 });
        store.lift();
        const update = vi.spyOn(save, 'updateHome');
        const placeItem = vi.spyOn(save, 'placeHomeItem');
        const takeItem = vi.spyOn(save, 'takeHomeItem');

        store.setCursor({ x: 4, y: 2 });
        expect(await store.place()).toBe(true);

        expect(update).toHaveBeenCalledTimes(1);
        expect(placeItem).not.toHaveBeenCalled();
        expect(takeItem).not.toHaveBeenCalled();
        expect(save.storage).toEqual([]);
        const moved = { ...table, x: 4, y: 2 };
        expect(store.room()!.placed).toEqual([moved]);
        expect(savedIn(save)).toEqual([moved]);
        expect(store.liftedItem()).toBeNull();
        expect(store.heldFurnitureId()).toBeNull();
    });

    it('turns the carried piece, and sets it down turned', async () => {
        const { save, store, table } = await withPlacedTable();
        store.setCursor({ x: 2, y: 2 });
        store.lift();

        store.rotate();
        expect(store.heldItem()?.rot).toBe((table.rot + 1) % 4);
        expect(await store.place()).toBe(true);

        expect(store.room()!.placed).toEqual([{ ...table, rot: (table.rot + 1) % 4 }]);
        expect(savedIn(save)).toEqual([{ ...table, rot: (table.rot + 1) % 4 }]);
    });

    it('puts a cancelled lift back where it was, turned as it was, without a write', async () => {
        const { save, store, table } = await withPlacedTable();
        store.setCursor({ x: 2, y: 2 });
        store.lift();
        store.rotate();
        store.setCursor({ x: 5, y: 3 });
        const update = vi.spyOn(save, 'updateHome');

        store.select(null);

        expect(store.room()!.placed).toEqual([table]);
        expect(store.liftedItem()).toBeNull();
        expect(store.heldFurnitureId()).toBeNull();
        expect(update).not.toHaveBeenCalled();
        expect(savedIn(save)).toEqual([table]);
    });

    it('keeps carrying, and writes nothing, when the new cell is refused', async () => {
        const { save, store, table } = await withPlacedTable(s => stock(s, 'lamp', 1));
        store.select('lamp');
        await placeAt(store, { x: 5, y: 2 });
        store.setCursor({ x: 2, y: 2 });
        store.lift();
        const home = structuredClone(save.home);

        expect(await placeAt(store, { x: 4, y: 2 })).toBe(false); // over the lamp

        expect(store.refusal()).toMatchObject({ key: 'story.home.editor.blocked.occupied' });
        expect(store.liftedItem()).not.toBeNull();
        expect(store.heldFurnitureId()).toBe('table');
        expect(save.home).toEqual(home);
        expect(savedIn(save)).toContainEqual(table);
    });

    it('keeps carrying on a failed save, with the save still holding the piece where it stood', async () => {
        const { save, store, table } = await withPlacedTable();
        store.setCursor({ x: 2, y: 2 });
        store.lift();
        vi.spyOn(save, 'updateHome').mockRejectedValueOnce(new Error('disk full'));

        store.setCursor({ x: 4, y: 2 });
        expect(await store.place()).toBe(false);

        expect(store.liftedItem()).not.toBeNull();
        expect(store.room()!.placed).toEqual([]);
        expect(savedIn(save)).toEqual([table]);
        store.select(null);
        expect(store.room()!.placed).toEqual([table]);
    });

    it('undoes a move back to the old cell and turn, in one write and no transfer', async () => {
        const { save, store, table } = await withPlacedTable();
        store.setCursor({ x: 2, y: 2 });
        store.lift();
        store.rotate();
        await placeAt(store, { x: 4, y: 2 });
        const placeItem = vi.spyOn(save, 'placeHomeItem');
        const takeItem = vi.spyOn(save, 'takeHomeItem');

        expect(await store.undo()).toBe(true);

        expect(store.room()!.placed).toEqual([table]);
        expect(savedIn(save)).toEqual([table]);
        expect(save.storage).toEqual([]);
        expect(placeItem).not.toHaveBeenCalled();
        expect(takeItem).not.toHaveBeenCalled();
    });

    it('undo while carrying puts the carried piece back first, then walks back the last commit', async () => {
        const { save, store, table } = await withPlacedTable(s => stock(s, 'lamp', 1));
        store.select('lamp');
        await placeAt(store, { x: 5, y: 2 });
        store.setCursor({ x: 2, y: 2 });
        store.lift();

        expect(await store.undo()).toBe(true); // the lamp's placement

        expect(store.liftedItem()).toBeNull();
        expect(store.heldFurnitureId()).toBeNull();
        expect(store.room()!.placed).toEqual([table]);
        expect(savedIn(save)).toEqual([table]);
        expect(save.storage).toEqual([{ itemId: 'lamp', qty: 1, lockedQty: 0 }]);
    });

    it('refuses to lift a piece with something standing on it', async () => {
        const { store, table } = await withPlacedTable(s => stock(s, 'vase', 1));
        store.select('vase');
        expect(await placeAt(store, { x: 2, y: 2 })).toBe(true);
        store.setCursor({ x: 3, y: 3 }); // the table's own cell, not the vase's

        expect(store.lift()).toBe(false);

        expect(store.refusal()).toMatchObject({ key: 'story.home.editor.lift-loaded' });
        expect(store.liftedItem()).toBeNull();
        expect(store.room()!.placed).toContainEqual(table);
    });

    it('says there is nothing to lift on bare floor', async () => {
        const { store } = setup();
        await store.loadForView();
        store.setCursor({ x: 2, y: 2 });
        expect(store.lift()).toBe(false);
        expect(store.refusal()).toMatchObject({ key: 'story.home.editor.nothing-here' });
    });

    /**
     * The failure to avoid: a write made mid-carry that persists the room
     * WITHOUT the piece. Nothing would credit it back, so the player's
     * furniture would simply be gone — a hole where it stood. `pickUp`'s old
     * refusal ordering existed for the same reason.
     */
    it('writes the piece at its ORIGIN on every save made while it is carried', async () => {
        const { save, store, table } = await withPlacedTable();
        store.setCursor({ x: 2, y: 2 });
        store.lift();
        store.rotate();
        store.setCursor({ x: 4, y: 2 });
        const writes: unknown[] = [];
        const update = save.updateHome.bind(save);
        vi.spyOn(save, 'updateHome').mockImplementation(async patch => {
            writes.push(structuredClone(patch));
            return update(patch);
        });

        // A garden roll …
        await store.applyRooms(store.rooms());
        expect(savedIn(save)).toEqual([table]);
        // … a room switch and a roll from over there …
        store.selectRoom(1);
        await store.applyRooms(store.rooms());
        expect(savedIn(save)).toEqual([table]);
        expect(store.liftedItem()).not.toBeNull();
        // … and every one of those writes, not only the last, had it.
        expect(writes.length).toBeGreaterThanOrEqual(2);
        for (const patch of writes) {
            const rooms = (patch as { rooms: { id: string; placed: unknown[] }[] }).rooms;
            expect(rooms.find(room => room.id === 'main')!.placed).toEqual([table]);
        }

        // Letting go puts it back in memory too, and a reload agrees.
        store.select(null);
        expect(store.liftedItem()).toBeNull();
        expect(store.rooms()[0].placed).toEqual([table]);
        await store.loadForView();
        expect(store.room()!.placed).toEqual([table]);
    });

    it('keeps a lifted piece out of rooms a garden roll hands back with it still in them', async () => {
        const { save, store, table } = await withPlacedTable();
        const before = store.rooms();
        store.setCursor({ x: 2, y: 2 });
        store.lift();

        await store.applyRooms(before); // read before the lift, so it holds the table

        expect(store.liftedItem()).not.toBeNull();
        expect(store.room()!.placed).toEqual([]);
        expect(savedIn(save)).toEqual([table]);
        store.setCursor({ x: 4, y: 2 });
        expect(await store.place()).toBe(true);
        expect(store.room()!.placed).toEqual([{ ...table, x: 4, y: 2, rot: table.rot }]);
    });

    it('puts a lifted piece away, and undo sets it back where it was lifted from', async () => {
        const { save, store, table } = await withPlacedTable();
        store.setCursor({ x: 2, y: 2 });
        store.lift();
        store.setCursor({ x: 4, y: 2 });

        expect(await store.putAway()).toBe(true);

        expect(store.liftedItem()).toBeNull();
        expect(store.heldFurnitureId()).toBeNull();
        expect(store.room()!.placed).toEqual([]);
        expect(savedIn(save)).toEqual([]);
        expect(save.storage).toEqual([{ itemId: 'table', qty: 1, lockedQty: 0 }]);

        expect(await store.undo()).toBe(true);
        expect(store.room()!.placed).toEqual([table]);
        expect(savedIn(save)).toEqual([table]);
        expect(save.storage).toEqual([]);
    });

    it('puts away the piece under the cursor with empty hands', async () => {
        const { save, store } = await withPlacedTable();
        store.setCursor({ x: 3, y: 2 });

        expect(await store.putAway()).toBe(true);

        expect(store.room()!.placed).toEqual([]);
        expect(savedIn(save)).toEqual([]);
        expect(save.storage).toEqual([{ itemId: 'table', qty: 1, lockedQty: 0 }]);
    });

    it('refuses to put a lifted piece away with nowhere to put it, and keeps it in hand', async () => {
        const { save, store, table } = await withPlacedTable();
        store.setCursor({ x: 2, y: 2 });
        store.lift();
        save.storageCap = 0;
        save.bagCap = 0;

        expect(await store.putAway()).toBe(false);

        expect(store.refusal()).toMatchObject({ key: 'story.home.editor.no-storage-room' });
        expect(store.liftedItem()).not.toBeNull();
        expect(savedIn(save)).toEqual([table]);
        store.select(null);
        expect(store.room()!.placed).toEqual([table]);
    });

    it('takes a piece from storage instead by putting the lifted one back first', async () => {
        const { store, table } = await withPlacedTable(s => stock(s, 'lamp', 1));
        store.setCursor({ x: 2, y: 2 });
        store.lift();

        store.select('lamp');

        expect(store.liftedItem()).toBeNull();
        expect(store.heldFurnitureId()).toBe('lamp');
        expect(store.heldItem()?.rot).toBe(0);
        expect(store.room()!.placed).toEqual([table]);
    });
});

describe('owner load reconciliation', () => {
    const piece = (instanceId: string, x = 99, rot = 0) => ({
        instanceId, furnitureId: 'lamp', x, y: 2, rot, layer: 'object',
    });
    const seed = (save: FakeSave) => {
        save.home = { id: 'main', tier: 1, rooms: [
            { id: 'main', w: 8, h: 6, placed: [piece('one'), piece('two')] },
            { id: 'future', w: 2, h: 2, placed: [piece('unrelated')] },
        ] };
    };

    it('returns serially with one removal per patch, preserving omitted rows and rooms; reload writes nothing', async () => {
        const { save, store, markDirty } = setup(seed);
        const publish = vi.spyOn(TestBed.inject(HomeService), 'markDirty');
        const notify = vi.spyOn(TestBed.inject(HomeVisitStore), 'notifyHomeChanged');
        const raw = { instanceId: 'unknown', furnitureId: 'future-piece', x: 2, y: 2 };
        const rooms = save.home['rooms'] as { placed: unknown[] }[];
        rooms[0].placed.push(raw);
        const take = vi.spyOn(save, 'takeHomeItem');
        const write = vi.spyOn(save, 'updateHome');
        await store.loadForView();
        expect(take).toHaveBeenCalledTimes(2);
        expect((take.mock.calls[0][1]['rooms'] as { placed: unknown[] }[])[0].placed)
            .toEqual([piece('two'), raw]);
        expect((take.mock.calls[1][1]['rooms'] as { placed: unknown[] }[])[0].placed).toEqual([raw]);
        expect((save.home['rooms'] as unknown[])[1]).toEqual((rooms as unknown[])[1]);
        expect(save.storage).toEqual([{ itemId: 'lamp', qty: 2, lockedQty: 0 }]);
        expect(markDirty).toHaveBeenCalledTimes(2);
        expect(publish).toHaveBeenCalledTimes(2); expect(notify).toHaveBeenCalledTimes(2);
        expect(store.reconciliationNotice()?.params).toEqual({ count: '2' });
        write.mockClear(); take.mockClear();
        await store.loadForView();
        expect(write).not.toHaveBeenCalled(); expect(take).not.toHaveBeenCalled();
        expect(store.reconciliationNotice()?.params).toEqual({ count: '2' });
    });

    it('says the back room\'s new door is why a piece on its step went to storage (owner playtest 2026-11-21)', async () => {
        const { save, store } = setup(save => {
            save.home = { id: 'main', tier: 3, rooms: [
                { id: 'main', w: 12, h: 8, placed: [{ instanceId: 'step', furnitureId: 'lamp', x: 9, y: 1, rot: 0, layer: 'object' }] },
                { id: 'ext', w: 8, h: 6, placed: [] },
            ] };
        });
        await store.loadForView();
        expect(store.rooms()[0].placed).toEqual([]);
        expect(save.storage).toEqual([{ itemId: 'lamp', qty: 1, lockedQty: 0 }]);
        expect(store.reconciliationNotice()).toMatchObject({
            key: 'story.home.editor.reconciled-doorway',
            params: { count: '1' },
        });
    });

    it.each([0, 1])('stops when both destinations fill after %s returns, and retries later', async cap => {
        const { save, store } = setup(seed);
        save.storageCap = cap; save.bagCap = 0;
        const take = vi.spyOn(save, 'takeHomeItem');
        await store.loadForView();
        expect(take).toHaveBeenCalledTimes(cap + 1);
        expect(store.rooms()[0].placed.map(item => item.instanceId)).toEqual(cap ? ['two'] : ['one', 'two']);
        expect(store.refusal()?.key).toBe('story.home.editor.no-storage-room');
        expect(store.reconciliationNotice()?.params).toEqual(cap ? { count: '1' } : undefined);
        save.storageCap = 100;
        await store.loadForView();
        expect(save.storage[0].qty).toBe(2);
    });

    it('persists accepted rotations without inventory transfers or a notice', async () => {
        const { save, store, markDirty } = setup(save => {
            save.home = { id: 'main', tier: 1, rooms: [{ id: 'main', w: 8, h: 6, placed: [piece('rot', 2, 3)] }] };
        });
        const take = vi.spyOn(save, 'takeHomeItem');
        await store.loadForView();
        expect(store.rooms()[0].placed[0].rot).toBe(0);
        expect((save.home['rooms'] as { placed: { rot: number }[] }[])[0].placed[0].rot).toBe(0);
        expect(take).not.toHaveBeenCalled(); expect(markDirty).toHaveBeenCalledOnce();
        expect(store.reconciliationNotice()).toBeNull();
    });

    it('releases the saving guard and stops on an uncertain transfer', async () => {
        const { save, store } = setup(seed);
        const take = vi.spyOn(save, 'takeHomeItem').mockRejectedValueOnce(new Error('disk full'));
        await expect(store.loadForView()).rejects.toThrow('disk full');
        expect(take).toHaveBeenCalledOnce(); expect(store.saving()).toBe(false);
        expect(store.rooms()[0].placed).toHaveLength(2);
        await store.loadForView();
        expect(store.rooms()[0].placed).toHaveLength(0);
    });

    it.each([
        { label: 'a kept placement', main: [piece('duplicate', 2), piece('duplicate')], other: [] },
        { label: 'another evicted placement', main: [piece('duplicate'), piece('duplicate')], other: [] },
        { label: 'an unrelated raw room', main: [piece('duplicate')], other: [piece('duplicate', 2)] },
        { label: 'a hydration-omitted placement', main: [piece('duplicate'), {
            ...piece('duplicate', 2), furnitureId: 'future-piece',
        }], other: [] },
    ])('retains duplicate identities shared with $label without credit or deletion', async ({ main, other }) => {
        const { save, store, markDirty } = setup(save => {
            save.home = { id: 'main', tier: 1, rooms: [
                { id: 'main', w: 8, h: 6, placed: main },
                { id: 'future', w: 2, h: 2, placed: other },
            ] };
        });
        const before = structuredClone(save.home);
        const take = vi.spyOn(save, 'takeHomeItem');
        const write = vi.spyOn(save, 'updateHome');
        await store.loadForView();
        expect(save.home).toEqual(before);
        expect(store.rooms()[0].placed).toHaveLength(main.filter(item => item.furnitureId === 'lamp').length);
        expect(save.storage).toEqual([]); expect(save.bag).toEqual([]);
        expect(take).not.toHaveBeenCalled(); expect(write).not.toHaveBeenCalled();
        expect(markDirty).not.toHaveBeenCalled(); expect(store.reconciliationNotice()).toBeNull();
        expect(store.refusal()).toMatchObject({ key: 'story.home.editor.reconcile-refused' });
        // A subsequent load must not hide the refusal or attempt a credit.
        await store.loadForView();
        expect(store.refusal()?.key).toBe('story.home.editor.reconcile-refused');
        expect(take).not.toHaveBeenCalled(); expect(write).not.toHaveBeenCalled();
        expect(save.home).toEqual(before);
    });

    it.each([undefined, null, '', 7])('refuses an eviction without a real string identity: %s', async instanceId => {
        const { save, store } = setup(save => {
            save.home = { id: 'main', tier: 1, rooms: [{ id: 'main', w: 8, h: 6, placed: [
                { ...piece('unused'), instanceId },
            ] }] };
        });
        const before = structuredClone(save.home);
        const take = vi.spyOn(save, 'takeHomeItem');
        const write = vi.spyOn(save, 'updateHome');
        await store.loadForView();
        expect(save.home).toEqual(before); expect(store.rooms()[0].placed).toHaveLength(1);
        expect(take).not.toHaveBeenCalled(); expect(write).not.toHaveBeenCalled();
        expect(save.storage).toEqual([]); expect(store.saving()).toBe(false);
        expect(store.refusal()?.key).toBe('story.home.editor.reconcile-refused');
    });

    it('does not mistake a missing id for a real fallback-shaped id in an unrelated room', async () => {
        const { save, store } = setup(save => {
            save.home = { id: 'main', tier: 1, rooms: [
                { id: 'main', w: 8, h: 6, placed: [{ ...piece('unused'), instanceId: undefined }] },
                { id: 'future', w: 2, h: 2, placed: [piece('lamp-0', 2)] },
            ] };
        });
        const before = structuredClone(save.home);
        const take = vi.spyOn(save, 'takeHomeItem');
        await store.loadForView();
        expect(save.home).toEqual(before); expect(store.rooms()[0].placed[0].instanceId).toBe('lamp-0');
        expect(take).not.toHaveBeenCalled(); expect(save.storage).toEqual([]);
        expect(store.refusal()?.key).toBe('story.home.editor.reconcile-refused');
    });

    it('refuses ambiguous rotation corrections without changing kept or unrelated placements', async () => {
        const { save, store } = setup(save => {
            save.home = { id: 'main', tier: 1, rooms: [
                { id: 'main', w: 8, h: 6, placed: [piece('duplicate', 2, 3)] },
                { id: 'future', w: 2, h: 2, placed: [piece('duplicate', 2, 1)] },
            ] };
        });
        const before = structuredClone(save.home);
        const write = vi.spyOn(save, 'updateHome');
        await store.loadForView();
        expect(save.home).toEqual(before); expect(store.rooms()[0].placed[0].rot).toBe(3);
        expect(write).not.toHaveBeenCalled(); expect(store.reconciliationNotice()).toBeNull();
        expect(store.refusal()?.key).toBe('story.home.editor.reconcile-refused');
    });

    it('checks all proposed repairs before returning an earlier unique eviction', async () => {
        const { save, store } = setup(save => {
            save.home = { id: 'main', tier: 1, rooms: [
                { id: 'main', w: 8, h: 6, placed: [piece('unique'), piece('duplicate')] },
                { id: 'future', w: 2, h: 2, placed: [piece('duplicate')] },
            ] };
        });
        const before = structuredClone(save.home);
        const take = vi.spyOn(save, 'takeHomeItem');
        await store.loadForView();
        expect(save.home).toEqual(before); expect(store.rooms()[0].placed).toHaveLength(2);
        expect(take).not.toHaveBeenCalled(); expect(save.storage).toEqual([]);
        expect(store.refusal()?.key).toBe('story.home.editor.reconcile-refused');
    });

    it('holds the saving guard across load and refuses overlapping loads and commands', async () => {
        const { save, store } = setup(seed);
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        const original = save.takeHomeItem.bind(save);
        vi.spyOn(save, 'takeHomeItem').mockImplementationOnce(async (id, patch) => {
            await gate;
            return original(id, patch);
        });
        const load = store.loadForView();
        expect(store.saving()).toBe(true);
        expect(await store.loadForView()).toBe(false);
        expect(await store.putAway()).toBe(false);
        release(); await load;
        expect(store.saving()).toBe(false);
    });
});


describe('visitor load reconciliation bypass', () => {
    it('keeps hydration but performs no repair writes or publication', async () => {
        const { save, store, markDirty } = setup(save => {
            save.home = { id: 'main', tier: 1, rooms: [{ id: 'main', w: 8, h: 6, placed: [
                { instanceId: 'outside', furnitureId: 'lamp', x: 99, y: 2, rot: 0 },
            ] }] };
        });
        vi.spyOn(TestBed.inject(HomeVisitStore), 'readOnly').mockReturnValue(true);
        const notify = vi.spyOn(TestBed.inject(HomeVisitStore), 'notifyHomeChanged');
        const publish = vi.spyOn(TestBed.inject(HomeService), 'markDirty');
        const take = vi.spyOn(save, 'takeHomeItem');
        const write = vi.spyOn(save, 'updateHome');
        await store.loadForView();
        expect(store.rooms()[0].placed).toHaveLength(1);
        expect(take).not.toHaveBeenCalled(); expect(write).not.toHaveBeenCalled();
        expect(markDirty).not.toHaveBeenCalled(); expect(notify).not.toHaveBeenCalled();
        expect(publish).not.toHaveBeenCalled(); expect(store.reconciliationNotice()).toBeNull();
    });
});

describe('poses on load (doc 73 H1)', () => {
    const rows = (save: FakeSave) => (save.home['rooms'] as { placed: Record<string, unknown>[] }[])[0].placed;

    it('hydrates a whole-tile row exactly as saved, with no heading added and nothing written', async () => {
        const row = { instanceId: 'crate-1', furnitureId: 'crate', x: 2, y: 2, rot: 1 };
        const { save, store } = setup(save => {
            save.home = { id: 'main', tier: 1, rooms: [{ id: 'main', w: 8, h: 6, placed: [row] }] };
        });
        const write = vi.spyOn(save, 'updateHome');
        await store.loadForView();
        expect(store.rooms()[0].placed).toEqual([{ ...row, layer: 'object' }]);
        expect(store.rooms()[0].placed[0]).not.toHaveProperty('heading');
        expect(write).not.toHaveBeenCalled();
    });

    it('puts a saved anchor on the quantum and writes rot from a saved heading', async () => {
        const { save, store } = setup(save => {
            save.home = { id: 'main', tier: 1, rooms: [{ id: 'main', w: 8, h: 6, placed: [
                { instanceId: 'crate-1', furnitureId: 'crate', x: 2.53, y: 2.25, rot: 0, heading: 181.4 },
            ] }] };
        });
        await store.loadForView();
        expect(store.rooms()[0].placed[0]).toMatchObject({ x: 2.5, y: 2.25, rot: 2, heading: 181 });
        expect(store.reconciliationNotice()).toBeNull();
        expect(save.storage).toEqual([]);
    });

    it('returns a piece with a fractional rot to storage, and says so', async () => {
        const { save, store } = setup(save => {
            save.home = { id: 'main', tier: 1, rooms: [{ id: 'main', w: 8, h: 6, placed: [
                { instanceId: 'crate-1', furnitureId: 'crate', x: 2, y: 2, rot: 1.5 },
                { instanceId: 'crate-2', furnitureId: 'crate', x: 4, y: 2, rot: 1 },
            ] }] };
        });
        await store.loadForView();
        expect(store.rooms()[0].placed.map(item => item.instanceId)).toEqual(['crate-2']);
        expect(save.storage).toEqual([{ itemId: 'crate', qty: 1, lockedQty: 0 }]);
        expect(rows(save).map(row => row['instanceId'])).toEqual(['crate-2']);
        expect(store.reconciliationNotice()?.params).toEqual({ count: '1' });
    });

    it('writes back a turn reconcile corrected, dropping a heading that was not a number', async () => {
        const { save, store } = setup(save => {
            save.home = { id: 'main', tier: 1, rooms: [{ id: 'main', w: 8, h: 6, placed: [
                // A fence has two views; rot 3 turns to the front, as it always has.
                { instanceId: 'fence-1', furnitureId: 'fence', x: 2, y: 2, rot: 3, heading: Number.NaN },
            ] }] };
        });
        await store.loadForView();
        expect(store.rooms()[0].placed[0].rot).toBe(0);
        expect(store.rooms()[0].placed[0]).not.toHaveProperty('heading');
        expect(rows(save)[0]['rot']).toBe(0);
        expect(rows(save)[0]).not.toHaveProperty('heading');
    });

    it('keeps a garden bed on its cell', async () => {
        const { store } = setup(save => {
            save.home = { id: 'main', tier: 1, rooms: [
                { id: 'main', w: 8, h: 6, placed: [] },
                { id: EXTERIOR_ID, ...exteriorSize(1), placed: [
                    { instanceId: 'flowers_town_3-1', furnitureId: 'flowers_town_3', x: 1.75, y: 0.5, rot: 0,
                        state: { genes: '100', stage: 'bloom' } },
                ] },
            ] };
        });
        await store.loadForView();
        const yard = store.rooms().find(room => room.id === EXTERIOR_ID)!;
        expect(yard.placed[0]).toMatchObject({ x: 1, y: 0 });
    });
});

describe('a piece in hand keeps what it is', () => {
    const rows = (save: FakeSave) => (save.home['rooms'] as { placed: Record<string, unknown>[] }[])[0].placed;

    it('a piece saved at a free heading keeps its pose until it is moved, and lifts from any cell it covers', async () => {
        const { save, store } = setup(s => {
            s.home = { id: 'main', tier: 1, rooms: [{ id: 'main', w: 8, h: 6, placed: [
                { instanceId: 'crate-1', furnitureId: 'crate', x: 2.5, y: 2.25, rot: 0, heading: 30 },
            ] }] };
        });
        await store.loadForView();
        store.setCursor({ x: 3, y: 3 });
        expect(store.itemUnderCursor()?.instanceId).toBe('crate-1');
        expect(store.lift()).toBe(true);
        expect(store.heldItem()).toMatchObject({ x: 2.5, y: 2.25, heading: 30 });
        expect(await store.place()).toBe(true);
        expect(rows(save)[0]).toMatchObject({ instanceId: 'crate-1', x: 2.5, y: 2.25, rot: 0, heading: 30 });
    });

    it('plants a bought bed as a mound, unwatered, at the server clock\'s now (#4607)', async () => {
        const { save, store } = setup(s => { stock(s, 'flowers_lavender_2'); stock(s, 'flowers_town_3'); });
        const clock = TestBed.inject(ServerClock);
        const now = Date.UTC(2026, 10, 22, 20);
        clock.pin({ offsetMs: now - Date.now(), trusted: true });
        await store.loadForView();
        store.selectRoom(store.rooms().findIndex(room => room.id === EXTERIOR_ID));
        store.setCursor({ x: 1, y: 1 });
        store.select('flowers_lavender_2');
        expect(await store.place()).toBe(true);
        const yard = () => (save.home['rooms'] as { id: string; placed: Record<string, unknown>[] }[])
            .find(room => room.id === EXTERIOR_ID)!;
        const state = yard().placed[0]['state'] as Record<string, unknown>;
        // Pink lavender's stock, a seed (the dirt mound), never a bloom.
        expect(state).toMatchObject({ genes: '101', stage: 'seed' });
        expect(state['wateredDay']).toBeUndefined();
        expect(Math.abs((state['plantedAt'] as number) - now)).toBeLessThan(60_000);
        // On an untrusted clock it is still a mound, planted at the first trusted settle.
        clock.pin({ trusted: false });
        store.setCursor({ x: 3, y: 1 });
        store.select('flowers_town_3');
        expect(await store.place()).toBe(true);
        const offline = yard().placed[1]['state'] as Record<string, unknown>;
        expect(offline).toMatchObject({ stage: 'seed' });
        expect(offline['plantedAt']).toBeUndefined();
        clock.unpin();
    });

    it('refuses to lift a flower without a Shovel, and lifts it whole with one (v2)', async () => {
        const plant = async (shovel: boolean) => {
            TestBed.resetTestingModule();
            const harness = setup(s => {
                stock(s, 'flowers_town_3');
                if (shovel) s.bag.push({ itemId: SHOVEL_ITEM_ID, qty: 1 });
            });
            await harness.store.loadForView();
            harness.store.selectRoom(harness.store.rooms().findIndex(room => room.id === EXTERIOR_ID));
            harness.store.setCursor({ x: 1, y: 1 });
            harness.store.select('flowers_town_3');
            expect(await harness.store.place()).toBe(true);
            harness.store.setCursor({ x: 1, y: 1 });
            return harness;
        };

        const bare = await plant(false);
        const before = bare.store.room()!.placed;
        expect(bare.store.lift()).toBe(false);
        expect(bare.store.refusal()).toMatchObject({ key: 'story.home.garden.refused.no-shovel' });
        expect(bare.store.liftedItem()).toBeNull();
        expect(bare.store.room()!.placed).toEqual(before);

        const dug = await plant(true);
        const flower = dug.store.room()!.placed[0];
        expect(dug.store.lift()).toBe(true);
        dug.store.setCursor({ x: 3, y: 1 });
        expect(await dug.store.place()).toBe(true);
        // Moved whole: the genes, stage and water stamp went with it.
        expect(dug.store.room()!.placed).toEqual([{ ...flower, x: 3, y: 1 }]);
    });

});

describe('HomeEditorStore — a layout from newer placement rules (#4859)', () => {
    const newer = LAYOUT_RULES_VERSION + 1;
    /**
     * Rows a later build wrote under looser rules: a vase standing on the
     * floor with no table under it (`needs-surface` today), and a table
     * turned and raised. Key order, a height, a layer the registry would
     * not pick and fields this build has never heard of, all as stored.
     */
    const vase = () => ({ rules: newer, tilt: 12, instanceId: 'vase-7', furnitureId: 'vase', x: 3, y: 3, z: 0.5, rot: 0, layer: 'surface' });
    const table = () => ({ instanceId: 'table-8', furnitureId: 'table', x: 5, y: 3, rot: 1, layer: 'object', z: 1, rules: newer, stack: ['vase-7'] });
    /** Today's row, with a height a later build gave it. */
    const lamp = () => ({ instanceId: 'lamp-1', furnitureId: 'lamp', x: 1, y: 2, rot: 0, layer: 'object', z: 2 });
    const rows = (save: FakeSave) => (save.home['rooms'] as { id: string; placed: Record<string, unknown>[] }[])
        .find(room => room.id === 'main')!.placed;
    const seed = (save: FakeSave) => {
        save.home = { id: 'main', tier: 1, rooms: [{ id: 'main', w: 8, h: 6, placed: [vase(), lamp(), table()] }] };
        stock(save, 'lamp', 1);
    };

    it('survives the load and its reconcile byte for byte, and is drawn', async () => {
        const { save, store, markDirty } = setup(seed);
        const before = JSON.stringify(save.home);
        const take = vi.spyOn(save, 'takeHomeItem');
        const write = vi.spyOn(save, 'updateHome');

        await store.loadForView();

        expect(JSON.stringify(save.home)).toBe(before);
        expect(take).not.toHaveBeenCalled();
        expect(write).not.toHaveBeenCalled();
        expect(markDirty).not.toHaveBeenCalled();
        expect(store.reconciliationNotice()).toBeNull();
        const placed = store.rooms()[0].placed;
        expect(JSON.stringify(placed[0])).toBe(JSON.stringify(vase()));
        expect(JSON.stringify(placed[2])).toBe(JSON.stringify(table()));
        // Today's row is rebuilt as before, and keeps its height.
        expect(placed[1]).toEqual(lamp());
        // The 3D room has a piece for each; the 2D room draws every row the store holds.
        expect(home3dPieces(store.rooms()[0]).map(piece => piece.instanceId)).toEqual(['vase-7', 'lamp-1', 'table-8']);
    });

    it('is refused when lifted or put away, in words, and nothing moves', async () => {
        const { save, store } = setup(seed);
        await store.loadForView();
        const home = JSON.stringify(save.home);
        const rooms = structuredClone(store.rooms());
        const storage = structuredClone(save.storage);
        const refused = (itemKey: string) => expect(store.refusal()).toMatchObject({
            key: 'story.home.editor.newer-rules', itemKey,
        });

        for (const [cell, itemKey] of [[{ x: 3, y: 3 }, 'story.home.furniture.vase'], [{ x: 6, y: 4 }, 'story.home.furniture.table']] as const) {
            store.setCursor(cell);
            expect(store.lift()).toBe(false);
            refused(itemKey);
            expect(store.liftedItem()).toBeNull();
            expect(store.heldFurnitureId()).toBeNull();
            expect(await store.putAway()).toBe(false);
            refused(itemKey);
        }

        expect(JSON.stringify(save.home)).toBe(home);
        expect(store.rooms()).toEqual(rooms);
        expect(save.storage).toEqual(storage);
        // Today's piece beside them still lifts.
        store.setCursor({ x: 1, y: 2 });
        expect(store.lift()).toBe(true);
    });

    it('is saved back exactly as stored when the player changes something else', async () => {
        const { save, store } = setup(seed);
        await store.loadForView();
        store.select('lamp');
        expect(await placeAt(store, { x: 3, y: 1 })).toBe(true);

        const saved = rows(save);
        expect(saved).toHaveLength(4);
        expect(JSON.stringify(saved[0])).toBe(JSON.stringify(vase()));
        expect(JSON.stringify(saved[2])).toBe(JSON.stringify(table()));
        expect(saved[1]).toEqual(lamp());
    });

    it('is found under the cursor on a layer this build has no name for', async () => {
        const raised = { ...vase(), layer: 'shelf' };
        const { save, store } = setup(save => {
            save.home = { id: 'main', tier: 1, rooms: [{ id: 'main', w: 8, h: 6, placed: [raised] }] };
        });
        await store.loadForView();
        expect(JSON.stringify(store.rooms()[0].placed[0])).toBe(JSON.stringify(raised));
        store.setCursor({ x: 3, y: 3 });
        expect(store.lift()).toBe(false);
        expect(store.refusal()?.key).toBe('story.home.editor.newer-rules');
        expect(JSON.stringify(rows(save)[0])).toBe(JSON.stringify(raised));
    });

    it("forces today's layer back on a row stamped with these rules, as before", async () => {
        const { store } = setup(save => {
            save.home = { id: 'main', tier: 1, rooms: [{ id: 'main', w: 8, h: 6, placed: [
                // A wall: the one layer other than its own a lamp could claim is a top (#4859).
                { ...lamp(), layer: 'wall', rules: LAYOUT_RULES_VERSION, tilt: 12 },
            ] }] };
        });
        await store.loadForView();
        expect(store.rooms()[0].placed).toEqual([lamp()]);
    });
});

describe('HomeEditorStore — small decor on a top (#4859, perch rows)', () => {
    const table = () => ({ instanceId: 'table-1', furnitureId: 'table', x: 3, y: 3, rot: 0, layer: 'object' });
    /** A doll on the table's top, in the shape the editor writes it. */
    const perched = () => ({ instanceId: 'lamp-2', furnitureId: 'lamp', x: 4, y: 4, rot: 0, layer: 'surface', rules: PERCH_RULES });
    /** The same doll on the floor, as every build before perching wrote it. */
    const floor = () => ({ instanceId: 'lamp-3', furnitureId: 'lamp', x: 1, y: 4, rot: 0, layer: 'object' });
    const rows = (save: FakeSave) => (save.home['rooms'] as { id: string; placed: Record<string, unknown>[] }[])
        .find(room => room.id === 'main')!.placed;
    const seed = (placed: Record<string, unknown>[]) => (save: FakeSave) => {
        save.home = { id: 'main', tier: 1, rooms: [{ id: 'main', w: 8, h: 6, placed }] };
    };

    it('puts a doll on a table as a surface piece, stamped with the perch rules, and on the floor as itself', async () => {
        const { save, store } = setup(s => {
            stock(s, 'table', 1);
            stock(s, 'lamp', 2);
        });
        await store.loadForView();
        store.select('table');
        expect(await placeAt(store, { x: 3, y: 3 })).toBe(true);

        store.select('lamp');
        store.setCursor({ x: 4, y: 4 });
        expect(store.heldItem()?.layer).toBe('surface');
        expect(await placeAt(store, { x: 4, y: 4 })).toBe(true);
        const onTop = store.room()!.placed.find(item => item.furnitureId === 'lamp')!;
        expect(onTop).toMatchObject({ x: 4, y: 4, layer: 'surface', rules: PERCH_RULES });
        expect(rows(save).find(row => row['instanceId'] === onTop.instanceId)).toMatchObject({ layer: 'surface', rules: PERCH_RULES });

        store.select('lamp');
        store.setCursor({ x: 1, y: 4 });
        expect(store.heldItem()?.layer).toBe('object');
        expect(await placeAt(store, { x: 1, y: 4 })).toBe(true);
        const onFloor = store.room()!.placed.find(item => item.furnitureId === 'lamp' && item !== onTop)!;
        expect(onFloor.layer).toBe('object');
        expect(onFloor).not.toHaveProperty('rules');
        expect(rows(save).find(row => row['instanceId'] === onFloor.instanceId)).not.toHaveProperty('rules');
    });

    it('says the top is full, not that the table is in the way', async () => {
        const { store } = setup(s => {
            seed([table(), perched(), { ...perched(), instanceId: 'lamp-4', x: 3, y: 3 }])(s);
            stock(s, 'lamp', 1);
        });
        await store.loadForView();
        store.select('lamp');
        store.setCursor({ x: 3, y: 4 });
        expect(store.heldItem()?.layer).toBe('object');
        expect(store.validity()).toEqual({ ok: false, reason: 'surface-full' });
    });

    it('leaves an old save with a doll on the floor exactly as it was', async () => {
        const { save, store, markDirty } = setup(seed([table(), floor()]));
        const before = JSON.stringify(save.home);
        const write = vi.spyOn(save, 'updateHome');
        const take = vi.spyOn(save, 'takeHomeItem');
        await store.loadForView();
        expect(store.rooms()[0].placed).toEqual([table(), floor()]);
        expect(JSON.stringify(save.home)).toBe(before);
        expect(write).not.toHaveBeenCalled();
        expect(take).not.toHaveBeenCalled();
        expect(markDirty).not.toHaveBeenCalled();
        expect(store.reconciliationNotice()).toBeNull();
    });

    it('keeps a perched doll through the load and its reconcile, and draws it on the top', async () => {
        const { save, store, markDirty } = setup(seed([table(), perched()]));
        const before = JSON.stringify(save.home);
        const write = vi.spyOn(save, 'updateHome');
        const take = vi.spyOn(save, 'takeHomeItem');
        await store.loadForView();
        expect(store.rooms()[0].placed).toEqual([table(), perched()]);
        expect(JSON.stringify(save.home)).toBe(before);
        expect(write).not.toHaveBeenCalled();
        expect(take).not.toHaveBeenCalled();
        expect(markDirty).not.toHaveBeenCalled();
        expect(store.reconciliationNotice()).toBeNull();
        const doll = home3dPieces(store.rooms()[0]).find(piece => piece.instanceId === 'lamp-2')!;
        expect(doll).toMatchObject({ kind: 'card', surface: true });
    });

    it('keeps the table under a doll, and lets the doll come off it onto the floor without its stamp', async () => {
        const { save, store } = setup(seed([table(), perched()]));
        await store.loadForView();
        store.setCursor({ x: 3, y: 3 });
        expect(store.lift()).toBe(false);
        expect(store.refusal()).toMatchObject({ key: 'story.home.editor.lift-loaded' });

        store.setCursor({ x: 4, y: 4 });
        expect(store.lift()).toBe(true);
        expect(store.heldItem()?.layer).toBe('surface');
        expect(await placeAt(store, { x: 1, y: 4 })).toBe(true);
        const moved = rows(save).find(row => row['instanceId'] === 'lamp-2')!;
        expect(moved).toMatchObject({ x: 1, y: 4, layer: 'object' });
        expect(moved).not.toHaveProperty('rules');
    });
});
