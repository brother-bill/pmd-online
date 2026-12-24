import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import { HomeVisitStore } from './home-visit.store';
import { HomeService } from './home.service';
import { HomeEditorStore } from './home-editor.store';
import { View2dOnlyService } from './view-2d-only.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { FurnitureTransferRecovery } from './furniture-transfer.recovery';
import { StoryStateService } from '../../story/services/story-state.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { EXTERIOR_ID, LAYOUT_RULES_VERSION, PERCH_RULES, exteriorSize, roomDoor } from '../../../shared/lib/home-layout/placement';
import { home3dPieces } from '../view-3d/home/home-3d-layout';
import { SWATCH_LIST, swatchRef } from '../../../shared/config/swatch-registry';
import type { SwatchDef } from '../../../shared/config/swatch-registry';
import { swatchOffered, type SwatchFitTable } from '../../../shared/config/swatch-fit.config';
import { SWATCH_FIT_TABLE } from '../../../shared/lib/home-layout/swatch-fit.token';
import { SHOVEL_ITEM_ID } from '../../../shared/config/flower-genetics';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { FURNITURE_REGISTRY } from '../../../shared/config/furniture-registry';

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

/**
 * `fit` seeds the swatch fit table (#4727) when a test needs a grade; left
 * out, the store reads the real `SWATCH_FIT`, and the tests that do so pick
 * their swatch with `offeredSwatch`, so the grading pass cannot break them.
 */
function setup(configure: (save: FakeSave) => void = () => undefined, fit?: SwatchFitTable) {
    const save = new FakeSave();
    configure(save);
    const markDirty = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            HomeEditorStore,
            ...(fit ? [{ provide: SWATCH_FIT_TABLE, useValue: fit }] : []),
            { provide: SaveService, useValue: save },
            { provide: SyncService, useValue: { markDirty } },
            // Recovery is a load-time read of the REAL database; the editor
            // under test is not what it repairs, and letting it reach Dexie
            // from jsdom would open a database no spec asked for.
            { provide: FurnitureTransferRecovery, useValue: { recover: async () => 0 } },
            // The real HomeService is built for its publish throttle; the
            // hero's tent it reads at tier 0 is not what the editor tests.
            { provide: StoryStateService, useValue: { cast: async () => null } },
        ],
    });
    return { save, markDirty, store: TestBed.inject(HomeEditorStore) };
}

/** The first swatch of a section the real fit table offers. */
function offeredSwatch(section: SwatchDef['section']): SwatchDef {
    return SWATCH_LIST.find(s => s.section === section && swatchOffered(s))!;
}

/** Stock the storeroom with n copies of a piece. */
function stock(save: FakeSave, itemId: string, qty = 1) {
    save.storage.push({ itemId, qty, lockedQty: 0 });
}

afterEach(() => TestBed.resetTestingModule());

describe('HomeEditorStore — placement transaction', () => {
    it('holds the hand, room, cursor and rotation steady while saving', async () => {
        const { save, store } = setup(s => { stock(s, 'table'); stock(s, 'lamp'); });
        await store.openEditor();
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
        store.previewAt({ x: 4, y: 4 });
        store.selectRoom(1);
        store.select('lamp');
        store.cancelHeld();
        store.rotate();
        store.close();
        expect(await store.putAway()).toBe(false);
        expect(await store.undo()).toBe(false);
        expect(await store.placeAt({ x: 4, y: 4 })).toBe(false);
        expect(store.announcement()?.key).toBe('story.home.editor.saving');
        expect(store.rooms()).toEqual(before.rooms);
        expect(save.storage).toEqual(before.storage);
        expect(store.heldFurnitureId()).toBe('table');
        expect(store.cursor()).toEqual({ x: 2, y: 2 });
        expect(store.activeRoomIndex()).toBe(0);
        expect(store.rot()).toBe(1);
        expect(store.open()).toBe(true);
        release();
        expect(await placing).toBe(true);
        expect(store.saving()).toBe(false);
        expect(store.room()!.placed).toMatchObject([{ furnitureId: 'table', x: 2, y: 2, rot: 1 }]);
        expect(store.heldFurnitureId()).toBeNull();
    });

    it.each(['edge', 'door', 'occupied', 'rotated-edge'])(
        'a refused %s placement leaves hand, saved rooms and inventory unchanged', async reason => {
            const { save, store } = setup(s => { stock(s, 'table', 2); });
            await store.openEditor();
            store.select('table');
            if (reason === 'occupied') await store.placeAt({ x: 2, y: 2 });
            if (reason === 'rotated-edge') store.rotate();
            const room = store.room()!;
            const cell = reason === 'door' ? roomDoor(room)
                : reason === 'occupied' ? { x: 2, y: 2 }
                : { x: room.w - 1, y: room.h - 1 };
            store.previewAt(cell);
            expect(store.validity()?.ok).toBe(false);
            const before = structuredClone({ rooms: store.rooms(), home: save.home, storage: save.storage });
            expect(await store.placeAt(cell)).toBe(false);
            expect(store.rooms()).toEqual(before.rooms);
            expect(save.home).toEqual(before.home);
            expect(save.storage).toEqual(before.storage);
            expect(store.heldFurnitureId()).toBe('table');
            expect(store.announcement()?.tone).toBe('refusal');
        },
    );

    it("knows a pointer's cursor until anything else moves it, and a preview of the cell it holds writes nothing", async () => {
        // A 3D view holds its camera still for a pointed cursor
        // (`Camp3dScene.setCursor`) and asks every frame (`Camp3dViewComponent.framed`).
        const { store } = setup(s => { stock(s, 'lamp'); stock(s, 'table'); });
        await store.openEditor();
        expect(store.cursorByPointer()).toBe(false);
        store.select('lamp');
        store.previewAt({ x: 3, y: 2 });
        expect(store.cursorByPointer()).toBe(true);
        const pointed = store.cursor();
        store.previewAt({ x: 3, y: 2 });
        expect(store.cursor()).toBe(pointed);
        store.moveCursor(-1, 0);
        expect(store.cursor()).toEqual({ x: 2, y: 2 });
        expect(store.cursorByPointer()).toBe(false);
        // The same cell again, now the key's: the pointer takes it back.
        store.previewAt({ x: 2, y: 2 });
        expect(store.cursorByPointer()).toBe(true);
        expect(await store.placeAt({ x: 2, y: 2 })).toBe(true);
        store.select('table');
        store.setCursor({ x: 1, y: 1 });
        expect(store.cursorByPointer()).toBe(true);
        store.selectRoom(1);
        expect(store.cursorByPointer()).toBe(false);
    });

    it('previews an outside cell without clamping it to a different drop location', async () => {
        const { store } = setup(s => stock(s, 'lamp'));
        await store.openEditor();
        store.select('lamp');
        const outside = { x: store.room()!.w, y: 2 };
        store.previewAt(outside);
        expect(store.cursor()).toEqual(outside);
        expect(store.validityKey()).toBe('story.home.editor.blocked.out-of-bounds');
        expect(await store.confirm()).toBe(false);
        expect(store.heldFurnitureId()).toBe('lamp');
    });

    it('does not spend two copies on overlapping confirms at the same cell', async () => {
        const { save, store } = setup(s => stock(s, 'lamp', 2));
        await store.openEditor();
        store.select('lamp');
        store.setCursor({ x: 2, y: 2 });

        const results = await Promise.all([store.place(), store.place()]);

        expect(results.filter(Boolean)).toHaveLength(1);
        expect(store.room()!.placed).toHaveLength(1);
        expect(save.storage).toEqual([{ itemId: 'lamp', qty: 1, lockedQty: 0 }]);
    });

    it('keeps the hand, inventory, saved room and drawn room on a failed save', async () => {
        const { save, store } = setup(s => stock(s, 'lamp'));
        await store.openEditor();
        store.select('lamp');
        const before = structuredClone({ home: save.home, storage: save.storage, rooms: store.rooms() });
        vi.spyOn(save, 'updateHome').mockRejectedValueOnce(new Error('disk full'));

        expect(await store.place()).toBe(false);

        expect(save.home).toEqual(before.home);
        expect(save.storage).toEqual(before.storage);
        expect(store.rooms()).toEqual(before.rooms);
        expect(store.heldFurnitureId()).toBe('lamp');
        expect(store.canUndo()).toBe(false);
        expect(store.announcement()?.tone).toBe('refusal');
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

    it('closes the editor with its own door, and leaves another scene’s open editor alone', async () => {
        const { store } = setup();
        const room = {};
        store.setInsideHouse(true, room);
        expect(await store.openEditor()).toBe(true);
        store.leaveHouse({});
        expect(store.open()).toBe(true);
        store.leaveHouse(room);
        expect(store.open()).toBe(false);
    });
});

describe('HomeEditorStore — the Decorate entry (decorate-entry.ts)', () => {
    const ROOM = { place: 'room', access: 'open' } as const;
    const YARD = { place: 'yard', access: 'open' } as const;

    it('is hidden with no door, open in the room, a walk-in in the yard, and hidden while the editor is up', async () => {
        const { store } = setup();
        expect(store.entry()).toEqual({ kind: 'hidden' });
        store.setHouseDoor(YARD, {}, vi.fn());
        expect(store.entry()).toEqual({ kind: 'walk-in' });
        expect(store.insideHouse()).toBe(false);
        store.setHouseDoor(ROOM, {});
        expect(store.entry()).toEqual({ kind: 'open' });
        expect(store.insideHouse()).toBe(true);
        expect(await store.openEditor()).toBe(true);
        expect(store.entry()).toEqual({ kind: 'hidden' });
    });

    it('is hidden in 2D-only mode, and no press or other way opens the editor (owner 2026-12-21)', async () => {
        const { store } = setup();
        const modes = TestBed.inject(View2dOnlyService);
        const walkIn = vi.fn();
        store.setHouseDoor(YARD, {}, walkIn);
        modes.campHeld.set(true);
        expect(store.entry()).toEqual({ kind: 'hidden' });
        expect(store.pressDecorate()).toBe(false);
        expect(walkIn).not.toHaveBeenCalled();
        store.setHouseDoor(ROOM, {});
        expect(store.entry(), 'the camp\'s failure locks the room too').toEqual({ kind: 'hidden' });
        expect(await store.openEditor()).toBe(false);
        expect(store.open()).toBe(false);
        modes.campHeld.set(false);
        modes.roomHeld.set(true);
        expect(store.entry()).toEqual({ kind: 'hidden' });
        expect(await store.openEditor()).toBe(false);
        // Out of the mode (3D tried again and drawn): Decorate is back.
        modes.roomHeld.set(false);
        expect(store.entry()).toEqual({ kind: 'open' });
        expect(await store.openEditor()).toBe(true);
    });

    it('a press opens the editor in the room and walks in from the yard, through the scene\'s own way in', async () => {
        const { store } = setup();
        const walkIn = vi.fn();
        store.setHouseDoor(YARD, {}, walkIn);
        expect(store.pressDecorate()).toBe(true);
        expect(walkIn).toHaveBeenCalledOnce();
        expect(store.open()).toBe(false);
        store.setHouseDoor(ROOM, {});
        expect(store.pressDecorate()).toBe(true);
        await vi.waitFor(() => expect(store.open()).toBe(true));
        // A room's door carries no walk-in: the yard's is dropped with its door.
        expect(walkIn).toHaveBeenCalledOnce();
        store.setHouseDoor(null);
        expect(store.pressDecorate()).toBe(false);
    });

    it('a blocked press says why, beside the button, until the door changes, and never opens', () => {
        const { store } = setup();
        store.setHouseDoor({ place: 'room', access: 'tent' }, {});
        expect(store.entry()).toEqual({ kind: 'blocked', block: 'tent' });
        expect(store.doorNotice()).toBeNull();
        expect(store.pressDecorate()).toBe(true);
        expect(store.doorNotice()).toMatchObject({ key: 'story.home.editor.no-room' });
        expect(store.open()).toBe(false);
        // The same door published again (a rooms re-read) keeps the line…
        store.setHouseDoor({ place: 'room', access: 'tent' }, {});
        expect(store.doorNotice()).not.toBeNull();
        // …a different one drops it.
        store.setHouseDoor({ place: 'yard', access: 'tent' }, {});
        expect(store.doorNotice()).toBeNull();
    });

    it('a frozen lot names its host in the reason', () => {
        const { store } = setup();
        store.setPlotTarget({ host: 328, hostName: 'Team 328', slot: 1, mayDecorate: false });
        store.setHouseDoor({ place: 'room', access: 'frozen' }, {});
        store.pressDecorate();
        expect(store.doorNotice()).toMatchObject({ key: 'story.home.plots.editor.frozen', params: { team: 'Team 328' } });
    });

    it('a revoked lot keeps its entry, frozen, rather than taking it away (it is still my lot)', () => {
        const { store } = setup();
        const room = {};
        store.setPlotTarget({ host: 328, hostName: 'Team 328', slot: 1, mayDecorate: true });
        store.setHouseDoor(ROOM, room);
        store.revokePlot();
        expect(store.entry()).toEqual({ kind: 'blocked', block: 'frozen' });
        // …and it is still the room's door: the room's late leave takes it down.
        store.leaveHouse(room);
        expect(store.entry()).toEqual({ kind: 'hidden' });
    });

    it('an open whose home read spans a walk out does not open over the camp (F, then the door)', async () => {
        let release!: () => void;
        const held = new Promise<void>(resolve => { release = resolve; });
        const { store, save } = setup();
        const read = save.getHome.bind(save);
        save.getHome = async () => {
            await held;
            return read();
        };
        const room = {};
        store.setHouseDoor(ROOM, room);
        const opening = store.openEditor();
        // The player walked out while the save was read: the plot's yard door now.
        store.setHouseDoor(null, room);
        store.setHouseDoor(YARD, {}, vi.fn());
        release();
        expect(await opening).toBe(false);
        expect(store.open()).toBe(false);
        expect(store.entry()).toEqual({ kind: 'walk-in' });
    });

    it('an open with no door ever published still opens (a spec, the test API)', async () => {
        const { store } = setup();
        expect(await store.openEditor()).toBe(true);
    });

    it('openOnYard opens the editor on the Yard and says so', async () => {
        const { store } = setup();
        store.setHouseDoor(ROOM, {});
        expect(await store.openOnYard()).toBe(true);
        expect(store.open()).toBe(true);
        expect(store.room()?.id).toBe(EXTERIOR_ID);
        expect(store.announcement()).toMatchObject({ key: 'story.home.editor.room-shown', itemKey: `story.home.room.${EXTERIOR_ID}` });
    });

    it('the player\'s close runs what the yard\'s Decorate armed, once, after the editor is put away (owner 2026-11-21)', async () => {
        const { store } = setup();
        const room = {};
        store.setHouseDoor(ROOM, room);
        expect(await store.openOnYard()).toBe(true);
        const back = vi.fn(() => expect(store.open()).toBe(false));
        store.whenClosed(back, room);
        // Switching tabs, Yard to the house and back, is not a close.
        store.selectRoom(0);
        store.nextRoom();
        expect(back).not.toHaveBeenCalled();
        store.close();
        expect(back).toHaveBeenCalledOnce();
        // Opened again from inside the house: its close stays inside.
        expect(await store.openEditor()).toBe(true);
        store.close();
        expect(back).toHaveBeenCalledOnce();
    });

    it('a door shut under the editor, a forget by its own scene, or a reset drops the walk back; another scene\'s forget does not', async () => {
        const { store } = setup();
        const room = {};
        store.setHouseDoor(ROOM, room);
        await store.openEditor();
        const shut = vi.fn();
        store.whenClosed(shut, room);
        store.setHouseDoor(null, room);
        expect(store.open()).toBe(false);
        expect(shut).not.toHaveBeenCalled();

        store.setHouseDoor(ROOM, room);
        await store.openEditor();
        const kept = vi.fn();
        store.whenClosed(kept, room);
        store.forgetWhenClosed({});
        store.close();
        expect(kept).toHaveBeenCalledOnce();

        await store.openEditor();
        const forgotten = vi.fn();
        store.whenClosed(forgotten, room);
        store.forgetWhenClosed(room);
        store.close();
        await store.openEditor();
        store.whenClosed(forgotten, room);
        // The test API's reset: no owner, everything goes.
        store.forgetWhenClosed();
        store.close();
        expect(forgotten).not.toHaveBeenCalled();
    });

    it('openOnYard opens nothing at tier 0: a tent has no yard either', async () => {
        const { store } = setup(save => { save.home = { id: 'main', tier: 0 }; });
        expect(await store.openOnYard()).toBe(false);
        expect(store.open()).toBe(false);
    });
});

describe('HomeEditorStore — opening', () => {
    it('opens a purchased floor with the same migrated coordinates as the visitor snapshot', async () => {
        const { store } = setup(save => {
            save.home = { id: 'main', tier: 3, rooms: [{ id: 'main', w: 8, h: 6,
                placed: [{ instanceId: 'chest-1', furnitureId: 'chest', x: 2, y: 2, rot: 0 }],
            }] };
        });
        expect(await store.loadForView()).toBe(true);
        expect(store.rooms().map(room => [room.id, room.w, room.h]))
            .toEqual([['main', 12, 8], ['ext', 8, 6], ['yard', 9, 9]]);
        expect(store.rooms()[0].placed[0]).toMatchObject({ instanceId: 'chest-1', x: 4, y: 2 });
        store.selectRoom(1);
        expect(store.room()?.id).toBe('ext');
    });

    it('refuses to open at tier 0 and says why', async () => {
        const { store } = setup(save => (save.home = { id: 'main', tier: 0 }));
        expect(await store.openEditor()).toBe(false);
        expect(store.open()).toBe(false);
        expect(store.announcement()?.key).toBe('story.home.editor.no-room');
    });

    it('builds the tier-1 cabin plus a yard', async () => {
        const { store } = setup();
        expect(await store.openEditor()).toBe(true);
        expect(store.open()).toBe(true);
        expect(store.rooms().map(r => r.id)).toEqual(['main', EXTERIOR_ID]);
        expect(store.room()).toMatchObject({ id: 'main', w: 8, h: 6 });
    });

    it('grows with the tier', async () => {
        const { store } = setup(save => (save.home = { id: 'main', tier: 3 }));
        await store.openEditor();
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
        await store.openEditor();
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
        await store.openEditor();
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
        await store.openEditor();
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
        await store.openEditor();
        store.select('lamp');
        store.setCursor({ x: 2, y: 2 });
        await store.place();
        expect(await save.getStorage()).toEqual([]);
        await store.putAway();
        expect(await save.getStorage()).toEqual([{ itemId: 'lamp', qty: 1, lockedQty: 0 }]);
    });

    it('takes from the bag when the storeroom has none — a piece just bought', async () => {
        const { save, store } = setup(s => s.bag.push({ itemId: 'lamp', qty: 1 }));
        await store.openEditor();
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
        await store.openEditor();
        store.select('table');
        expect(store.heldFurnitureId()).toBeNull();
        expect(store.announcement()?.key).toBe('story.home.editor.none-left');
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
        await store.openEditor();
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
        await store.openEditor();
        store.select('lamp');
        store.setCursor({ x: 2, y: 2 });
        await store.place();
        save.storage.push({ itemId: 'apple_red', qty: 1, lockedQty: 0 });

        expect(await store.putAway()).toBe(false);
        // The piece is still on the floor, not in a bin nothing can reach
        expect(store.room()!.placed.map(p => p.furnitureId)).toEqual(['lamp']);
        expect(save.bag).toEqual([]);
        expect(store.announcement()).toMatchObject({
            key: 'story.home.editor.no-storage-room',
            tone: 'refusal',
        });
    });

    it('heals a save already holding a locked copy, once there is room', async () => {
        // Exactly the shape a bitten save carries: owned, unplaceable.
        const { save, store } = setup(s => {
            s.storage.push({ itemId: 'lamp', qty: 0, lockedQty: 1 });
            s.storageCap = 4;
        });
        await store.openEditor();
        // The open-time rebalance promoted it back under the cap
        expect(save.storage).toEqual([{ itemId: 'lamp', qty: 1, lockedQty: 0 }]);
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
        await store.openEditor();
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
        await store.openEditor();
        store.select('lamp');
        store.setCursor({ x: 2, y: 2 });
        expect(await store.place()).toBe(false);
        expect(store.announcement()).toMatchObject({
            key: 'story.home.editor.stuck-in-storage',
            tone: 'refusal',
        });
        // Refused, not consumed: the copy is still there to rescue later
        expect(save.storage).toContainEqual({ itemId: 'lamp', qty: 0, lockedQty: 1 });
        expect(store.room()!.placed).toEqual([]);
    });

    it('keeps carrying a piece while copies remain, and lets go at the last one', async () => {
        const { store } = setup(s => stock(s, 'lamp', 2));
        await store.openEditor();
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
        await store.openEditor();
        const door = roomDoor(store.room()!);
        store.select('crate');
        store.setCursor(door);
        expect(await store.place()).toBe(false);
        expect(store.announcement()?.key).toBe('story.home.editor.blocked.blocks-door');
        expect(store.room()!.placed).toEqual([]);
    });

    it('exposes live validity as words, not just a tint', async () => {
        const { store } = setup(s => stock(s, 'crate', 1));
        await store.openEditor();
        store.select('crate');
        store.setCursor({ x: 2, y: 2 });
        expect(store.validityKey()).toBe('story.home.editor.fits');
        store.setCursor(roomDoor(store.room()!));
        expect(store.validityKey()).toBe('story.home.editor.blocked.blocks-door');
        store.setCursor({ x: 2, y: 0 });
        expect(store.validityKey()).toBe('story.home.editor.blocked.wall-only-on-wall');
    });

    it('refuses at the tier cap and says the cap is the reason', async () => {
        const { store } = setup(s => stock(s, 'lamp', BALANCE.homeSlotsByTier[1] + 2));
        await store.openEditor();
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
        expect(store.announcement()?.key).toBe('story.home.editor.blocked.slots-full');
    });

    it('puts nothing on the ground the art packs\' pieces cover, in the yard alone', async () => {
        const { store } = setup(s => stock(s, 'flowers_town_1', 1));
        await store.openEditor();
        store.setCoveredGround(new Set(['1,1']));
        store.selectRoom(1);
        store.select('flowers_town_1');
        store.setCursor({ x: 1, y: 1 });
        expect(await store.place()).toBe(false);
        expect(store.announcement()?.key).toBe('story.home.editor.blocked.occupied');
        store.setCoveredGround(new Set());
        expect(await store.place()).toBe(true);
    });

    it('refuses an indoors piece in the yard', async () => {
        const { store } = setup(s => stock(s, 'bookshelf', 1));
        await store.openEditor();
        store.selectRoom(1); // the yard
        expect(store.room()!.id).toBe(EXTERIOR_ID);
        store.select('bookshelf');
        store.setCursor({ x: 1, y: 1 });
        expect(await store.place()).toBe(false);
        expect(store.announcement()?.key).toBe('story.home.editor.blocked.outdoors-only');
    });
});

describe('HomeEditorStore — a full cycle, one input world at a time', () => {
    /**
     * Keyboard: arrows move, R rotates, Enter places, Backspace undoes, Esc
     * is done. The overlay binds keys to exactly these calls, so driving the
     * store IS driving the keyboard (doc 22 §5.5).
     */
    it('completes place → rotate → undo → done by keyboard alone', async () => {
        const { save, store, markDirty } = setup(s => stock(s, 'bed', 1));
        await store.openEditor();
        store.select('bed');

        store.moveCursor(1, 0); // →
        store.moveCursor(0, 1); // ↓
        expect(store.cursor()).toEqual({ x: 2, y: 2 });

        store.rotate(); // R
        expect(store.rot()).toBe(1);
        expect(store.announcement()?.key).toBe('story.home.editor.rotated');

        expect(await store.confirm()).toBe(true); // Enter
        expect(store.room()!.placed).toHaveLength(1);
        expect(store.room()!.placed[0].rot).toBe(1);
        expect(markDirty).toHaveBeenCalled();
        expect((save.home['rooms'] as unknown[]).length).toBeGreaterThan(0);

        expect(await store.undo()).toBe(true); // Backspace
        expect(store.room()!.placed).toEqual([]);
        expect(await save.getStorage()).toEqual([{ itemId: 'bed', qty: 1, lockedQty: 0 }]);

        store.close(); // Esc → Done
        expect(store.open()).toBe(false);
    });

    /**
     * Gamepad: d-pad moves, X rotates, A places, B picks up, START is done.
     * Identical calls — which is the point: no operation is reachable from
     * one input world and not another (doc 22 §10 / WCAG 2.1.1).
     */
    it('completes place → rotate → pick up → done by pad alone', async () => {
        const { save, store } = setup(s => stock(s, 'table', 1));
        await store.openEditor();
        store.select('table'); // Y opens the palette, A picks the row

        store.moveCursor(0, 1); // d-pad down
        store.moveCursor(1, 0); // d-pad right
        store.rotate(); // X
        expect(await store.confirm()).toBe(true); // A

        expect(store.room()!.placed).toHaveLength(1);
        expect(await store.putAway()).toBe(true); // B
        expect(store.room()!.placed).toEqual([]);
        expect(await save.getStorage()).toEqual([{ itemId: 'table', qty: 1, lockedQty: 0 }]);

        store.close(); // START
        expect(store.open()).toBe(false);
    });

    /** Touch: tap-to-move plus an action bar — the same six calls again. */
    it('completes the cycle by tap and action bar alone', async () => {
        const { store } = setup(s => stock(s, 'pot', 1));
        await store.openEditor();
        store.select('pot');
        store.setCursor({ x: 5, y: 3 }); // tap a cell
        expect(await store.place()).toBe(true); // Place button
        expect(await store.undo()).toBe(true); // Undo button
        store.close(); // Done button
        expect(store.open()).toBe(false);
    });
});

describe('HomeEditorStore — undo', () => {
    it('is a single level and says when there is nothing left', async () => {
        const { store } = setup(s => stock(s, 'lamp', 2));
        await store.openEditor();
        store.select('lamp');
        store.setCursor({ x: 2, y: 2 });
        await store.place();
        store.setCursor({ x: 4, y: 2 });
        await store.place();

        expect(await store.undo()).toBe(true);
        expect(store.room()!.placed).toHaveLength(1);
        expect(await store.undo()).toBe(false);
        expect(store.announcement()?.key).toBe('story.home.editor.nothing-to-undo');
        expect(store.room()!.placed).toHaveLength(1);
    });

    it('puts a picked-up piece back exactly where it was', async () => {
        const { save, store } = setup(s => stock(s, 'table', 1));
        await store.openEditor();
        store.select('table');
        store.setCursor({ x: 3, y: 2 });
        await store.place();
        const original = { ...store.room()!.placed[0] };

        await store.putAway();
        expect(await store.undo()).toBe(true);
        expect(store.room()!.placed).toEqual([original]);
        expect(await save.getStorage()).toEqual([]);
    });

    it('reverts a swatch to the previous theme', async () => {
        const wall = offeredSwatch('wall');
        const { store } = setup(s => stock(s, wall.id, 1));
        await store.openEditor();
        expect(store.room()!.wallpaper).toBeUndefined();
        expect(await store.applySwatch(wall.id)).toBe(true);
        expect(store.room()!.wallpaper).toEqual(swatchRef(wall));
        expect(await store.undo()).toBe(true);
        expect(store.room()!.wallpaper).toBeUndefined();
    });
});

describe('HomeEditorStore — the Furniture tab groups by set (#4820 part 5)', () => {
    it('orders rows by set in table order, then by label, with pieces in no set last', async () => {
        const { store } = setup(s => {
            // Stocked out of order on purpose: the storeroom's order is not
            // the palette's.
            for (const id of ['lamp', 'winter_snowman', 'cottage_fern', 'table', 'winter_cocoa', 'cottage_birdhouse']) {
                stock(s, id, 1);
            }
        });
        await store.openEditor();
        const label = (id: string) => FURNITURE_REGISTRY[id].label;
        const byLabel = (ids: string[]) => [...ids].sort((a, b) => label(a).localeCompare(label(b)));
        expect(store.catalogue().map(row => row.furnitureId)).toEqual([
            ...byLabel(['cottage_fern', 'cottage_birdhouse']),
            ...byLabel(['winter_snowman', 'winter_cocoa']),
            ...byLabel(['lamp', 'table']),
        ]);
    });
});

describe('HomeEditorStore — swatches', () => {
    it('refuses a swatch the player has not bought', async () => {
        const floor = offeredSwatch('floor');
        const { store } = setup();
        await store.openEditor();
        expect(await store.applySwatch(floor.id)).toBe(false);
        expect(store.announcement()?.key).toBe('story.home.editor.swatch-locked');
    });

    it('refuses to wallpaper the sky', async () => {
        const wall = offeredSwatch('wall');
        const { store } = setup(s => stock(s, wall.id, 1));
        await store.openEditor();
        store.selectRoom(1);
        expect(await store.applySwatch(wall.id)).toBe(false);
        expect(store.announcement()?.key).toBe('story.home.editor.no-swatch-outdoors');
    });

    it('is a swatch, not a placeable — it never enters the palette', async () => {
        const wall = offeredSwatch('wall');
        const { store } = setup(s => {
            stock(s, wall.id, 1);
            stock(s, 'lamp', 1);
        });
        await store.openEditor();
        expect(store.catalogue().map(r => r.furnitureId)).toEqual(['lamp']);
        expect(store.swatches().map(r => r.swatchId)).toEqual([wall.id]);
    });
});

/**
 * The fit table (#4727), seeded here so the grades are the test's own and
 * not whatever the grading pass decides about a real atlas.
 */
describe('HomeEditorStore — swatch fit', () => {
    const atlasWalls = SWATCH_LIST.filter(s => s.section === 'wall' && s.art.kind === 'atlas');
    const tilesetOf = (def: SwatchDef): string => (def.art.kind === 'atlas' ? def.art.tileset : '');
    const [unsuited, fine, best] = atlasWalls;
    const fit: SwatchFitTable = {
        [tilesetOf(unsuited)]: { wall: 'unsuited', floor: 'fine' },
        [tilesetOf(fine)]: { wall: 'fine', floor: 'fine' },
        [tilesetOf(best)]: { wall: 'best', floor: 'fine' },
    };
    const own = (save: FakeSave) => {
        stock(save, unsuited.id, 1);
        stock(save, fine.id, 1);
        stock(save, best.id, 1);
    };

    it('lists what it offers best first, and leaves an unsuited swatch out', async () => {
        const { store } = setup(own, fit);
        await store.openEditor();
        expect(store.swatches().map(r => r.swatchId)).toEqual([best.id, fine.id]);
    });

    it('refuses to apply an owned but unsuited swatch, and keeps it owned', async () => {
        const { save, store } = setup(own, fit);
        await store.openEditor();
        expect(await store.applySwatch(unsuited.id)).toBe(false);
        expect(store.announcement()?.key).toBe('story.home.editor.swatch-locked');
        expect(store.room()!.wallpaper).toBeUndefined();
        expect(save.storage.find(e => e.itemId === unsuited.id)?.qty).toBe(1);
    });

    it('leaves a room already wearing an unsuited swatch as it is, and undo brings it back', async () => {
        const { store } = setup(save => {
            own(save);
            save.home = { id: 'main', tier: 1, rooms: [{ id: 'main', w: 8, h: 6, placed: [],
                wallpaper: swatchRef(unsuited) }] };
        }, fit);
        await store.openEditor();
        expect(store.room()!.wallpaper).toEqual(swatchRef(unsuited));
        expect(await store.applySwatch(fine.id)).toBe(true);
        expect(store.room()!.wallpaper).toEqual(swatchRef(fine));
        expect(await store.undo()).toBe(true);
        expect(store.room()!.wallpaper).toEqual(swatchRef(unsuited));
    });

    // Owner 2026-12-21 (#7148 item 5): the two animated walls whose strip never
    // reached the CDN are retired, whatever the fit table says.
    it('leaves a retired swatch out and refuses it, while a room wearing one keeps it', async () => {
        const steam = SWATCH_LIST.find(s => s.id === 'swatch_wall_steam')!;
        expect(steam.retired).toBe(true);
        const { save, store } = setup(s => {
            own(s);
            stock(s, steam.id, 1);
            s.home = { id: 'main', tier: 1, rooms: [{ id: 'main', w: 8, h: 6, placed: [],
                wallpaper: swatchRef(steam) }] };
        }, fit);
        await store.openEditor();
        expect(store.swatches().map(r => r.swatchId)).toEqual([best.id, fine.id]);
        expect(store.room()!.wallpaper).toEqual(swatchRef(steam));
        expect(await store.applySwatch(steam.id)).toBe(false);
        expect(store.announcement()?.key).toBe('story.home.editor.swatch-locked');
        expect(save.storage.find(e => e.itemId === steam.id)?.qty).toBe(1);
        expect(await store.applySwatch(fine.id)).toBe(true);
        expect(await store.undo()).toBe(true);
        expect(store.room()!.wallpaper).toEqual(swatchRef(steam));
    });

    // …while the floors stay options, drawn with their dungeon's still tile.
    it('lists and applies a named still floor', async () => {
        const lavaflow = SWATCH_LIST.find(s => s.id === 'swatch_floor_lavaflow')!;
        expect(lavaflow.stillTile).toBe(true);
        const { store } = setup(s => {
            own(s);
            stock(s, lavaflow.id, 1);
        }, fit);
        await store.openEditor();
        expect(store.swatches().map(r => r.swatchId)).toContain(lavaflow.id);
        expect(await store.applySwatch(lavaflow.id)).toBe(true);
        expect(store.room()!.floor).toEqual(swatchRef(lavaflow));
    });
});

describe('HomeEditorStore — autosave', () => {
    it('writes the home and marks the sync throttle on every commit', async () => {
        const { save, store, markDirty } = setup(s => stock(s, 'lamp', 1));
        await store.openEditor();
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

    it('reloads what it saved', async () => {
        const { save, store } = setup(s => stock(s, 'bookshelf', 1));
        await store.openEditor();
        store.select('bookshelf');
        store.setCursor({ x: 4, y: 3 });
        store.rotate();
        await store.place();
        const saved = store.room()!.placed[0];

        store.close();
        await store.openEditor();
        expect(store.room()!.placed).toEqual([saved]);
        expect(save.home['rooms']).toBeDefined();
    });
});

/**
 * Lift and carry: Enter / pad A on a placed piece picks THAT piece up to move
 * it, turned the way it stood. Moving one used to be put away → find it in
 * the palette → take it (rotation forgotten) → turn → place.
 */
describe('HomeEditorStore — lift and carry', () => {
    /** The saved layout's placements in one room, as the save holds them. */
    function savedIn(save: FakeSave, roomId = 'main'): Record<string, unknown>[] {
        const rooms = (save.home['rooms'] ?? []) as { id: string; placed: Record<string, unknown>[] }[];
        return rooms.find(room => room.id === roomId)?.placed ?? [];
    }

    /** A table set down at (2,2), turned once, with nothing left in the storeroom. */
    async function withPlacedTable(configure: (save: FakeSave) => void = () => undefined) {
        const harness = setup(s => { stock(s, 'table', 1); configure(s); });
        await harness.store.openEditor();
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

        expect(await store.confirm()).toBe(true);

        expect(store.lifting()).toBe(true);
        expect(store.heldFurnitureId()).toBe('table');
        expect(store.rot()).toBe(table.rot);
        expect(store.cursor()).toEqual({ x: table.x, y: table.y });
        // Out of the room in memory: neither renderer draws it, validity does
        // not collide with it, and the ghost is where it shows.
        expect(store.room()!.placed).toEqual([]);
        expect(store.itemUnderCursor()).toBeUndefined();
        expect(store.validity()?.ok).toBe(true);
        expect(store.announcement()).toMatchObject({ key: 'story.home.editor.lifted', tone: 'info' });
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
        expect(await store.confirm()).toBe(true);

        expect(update).toHaveBeenCalledTimes(1);
        expect(placeItem).not.toHaveBeenCalled();
        expect(takeItem).not.toHaveBeenCalled();
        expect(save.storage).toEqual([]);
        const moved = { ...table, x: 4, y: 2 };
        expect(store.room()!.placed).toEqual([moved]);
        expect(savedIn(save)).toEqual([moved]);
        expect(store.lifting()).toBe(false);
        expect(store.heldFurnitureId()).toBeNull();
        expect(store.announcement()?.key).toBe('story.home.editor.moved');
    });

    it('turns the carried piece, and sets it down turned', async () => {
        const { save, store, table } = await withPlacedTable();
        store.setCursor({ x: 2, y: 2 });
        store.lift();

        store.rotate();
        expect(store.rot()).toBe((table.rot + 1) % 4);
        expect(store.announcement()?.key).toBe('story.home.editor.rotated');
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

        store.cancelHeld();

        expect(store.room()!.placed).toEqual([table]);
        expect(store.lifting()).toBe(false);
        expect(store.heldFurnitureId()).toBeNull();
        expect(store.rot()).toBe(0);
        expect(store.announcement()?.key).toBe('story.home.editor.lift-cancelled');
        expect(update).not.toHaveBeenCalled();
        expect(savedIn(save)).toEqual([table]);
    });

    it('keeps carrying, and writes nothing, when the new cell is refused', async () => {
        const { save, store, table } = await withPlacedTable(s => stock(s, 'lamp', 1));
        store.select('lamp');
        await store.placeAt({ x: 5, y: 2 });
        store.setCursor({ x: 2, y: 2 });
        store.lift();
        const home = structuredClone(save.home);

        expect(await store.placeAt({ x: 4, y: 2 })).toBe(false); // over the lamp

        expect(store.announcement()).toMatchObject({ key: 'story.home.editor.blocked.occupied', tone: 'refusal' });
        expect(store.lifting()).toBe(true);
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

        expect(store.lifting()).toBe(true);
        expect(store.room()!.placed).toEqual([]);
        expect(savedIn(save)).toEqual([table]);
        store.cancelHeld();
        expect(store.room()!.placed).toEqual([table]);
    });

    it('undoes a move back to the old cell and turn, in one write and no transfer', async () => {
        const { save, store, table } = await withPlacedTable();
        store.setCursor({ x: 2, y: 2 });
        store.lift();
        store.rotate();
        await store.placeAt({ x: 4, y: 2 });
        const placeItem = vi.spyOn(save, 'placeHomeItem');
        const takeItem = vi.spyOn(save, 'takeHomeItem');

        expect(await store.undo()).toBe(true);

        expect(store.room()!.placed).toEqual([table]);
        expect(savedIn(save)).toEqual([table]);
        expect(save.storage).toEqual([]);
        expect(placeItem).not.toHaveBeenCalled();
        expect(takeItem).not.toHaveBeenCalled();
        expect(store.announcement()?.key).toBe('story.home.editor.undone');
    });

    it('undo while carrying puts the carried piece back first, then walks back the last commit', async () => {
        const { save, store, table } = await withPlacedTable(s => stock(s, 'lamp', 1));
        store.select('lamp');
        await store.placeAt({ x: 5, y: 2 });
        store.setCursor({ x: 2, y: 2 });
        store.lift();

        expect(await store.undo()).toBe(true); // the lamp's placement

        expect(store.lifting()).toBe(false);
        expect(store.heldFurnitureId()).toBeNull();
        expect(store.room()!.placed).toEqual([table]);
        expect(savedIn(save)).toEqual([table]);
        expect(save.storage).toEqual([{ itemId: 'lamp', qty: 1, lockedQty: 0 }]);
    });

    it('refuses to lift a piece with something standing on it', async () => {
        const { store, table } = await withPlacedTable(s => stock(s, 'vase', 1));
        store.select('vase');
        expect(await store.placeAt({ x: 2, y: 2 })).toBe(true);
        store.setCursor({ x: 3, y: 3 }); // the table's own cell, not the vase's

        expect(store.lift()).toBe(false);

        expect(store.announcement()).toMatchObject({ key: 'story.home.editor.lift-loaded', tone: 'refusal' });
        expect(store.lifting()).toBe(false);
        expect(store.room()!.placed).toContainEqual(table);
    });

    it('says there is nothing to lift on bare floor', async () => {
        const { store } = setup();
        await store.openEditor();
        store.setCursor({ x: 2, y: 2 });
        expect(await store.confirm()).toBe(false);
        expect(store.announcement()).toMatchObject({ key: 'story.home.editor.nothing-here', tone: 'refusal' });
    });

    /**
     * The failure to avoid: a write made mid-carry that persists the room
     * WITHOUT the piece. Nothing would credit it back, so the player's
     * furniture would simply be gone — a hole where it stood. `pickUp`'s old
     * refusal ordering existed for the same reason.
     */
    it('writes the piece at its ORIGIN on every save made while it is carried', async () => {
        const wall = offeredSwatch('wall');
        const { save, store, table } = await withPlacedTable(s => stock(s, wall.id, 1));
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

        // A swatch …
        expect(await store.applySwatch(wall.id)).toBe(true);
        expect(savedIn(save)).toEqual([table]);
        // … a room switch and a save from over there …
        expect(store.nextRoom()).toBe(true);
        await store.applyRooms(store.rooms());
        expect(savedIn(save)).toEqual([table]);
        expect(store.lifting()).toBe(true);
        // … and every one of those writes, not only the last, had it.
        expect(writes.length).toBeGreaterThanOrEqual(2);
        for (const patch of writes) {
            const rooms = (patch as { rooms: { id: string; placed: unknown[] }[] }).rooms;
            expect(rooms.find(room => room.id === 'main')!.placed).toEqual([table]);
        }

        // Closing the editor puts it back in memory too, and a reload agrees.
        store.close();
        expect(store.lifting()).toBe(false);
        expect(store.rooms()[0].placed).toEqual([table]);
        await store.openEditor();
        expect(store.room()!.placed).toEqual([table]);
    });

    it('keeps a lifted piece out of rooms a garden roll hands back with it still in them', async () => {
        const { save, store, table } = await withPlacedTable();
        const before = store.rooms();
        store.setCursor({ x: 2, y: 2 });
        store.lift();

        await store.applyRooms(before); // read before the lift, so it holds the table

        expect(store.lifting()).toBe(true);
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

        expect(store.lifting()).toBe(false);
        expect(store.heldFurnitureId()).toBeNull();
        expect(store.room()!.placed).toEqual([]);
        expect(savedIn(save)).toEqual([]);
        expect(save.storage).toEqual([{ itemId: 'table', qty: 1, lockedQty: 0 }]);
        expect(store.announcement()?.key).toBe('story.home.editor.picked-up');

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

        expect(store.announcement()).toMatchObject({ key: 'story.home.editor.no-storage-room', tone: 'refusal' });
        expect(store.lifting()).toBe(true);
        expect(savedIn(save)).toEqual([table]);
        store.cancelHeld();
        expect(store.room()!.placed).toEqual([table]);
    });

    it('takes a palette piece instead by putting the lifted one back first', async () => {
        const { store, table } = await withPlacedTable(s => stock(s, 'lamp', 1));
        store.setCursor({ x: 2, y: 2 });
        store.lift();

        store.select('lamp');

        expect(store.lifting()).toBe(false);
        expect(store.heldFurnitureId()).toBe('lamp');
        expect(store.rot()).toBe(0);
        expect(store.room()!.placed).toEqual([table]);
    });
});

/**
 * W3 / playtest 2026-09-15: "when I pick a piece, it's hard to place it down
 * after picking it up. It just dead clicks a lot."
 *
 * A click on the room used to move the cursor and nothing else, so with a
 * chair in hand the gesture that looks exactly like a placement was not one —
 * and nothing anywhere said so. `placeAt` is the pointer's route into the
 * SAME commit the keyboard and the pad take, and every refusal it can give
 * carries the reason in words.
 */
describe('HomeEditorStore — the pointer places, and says why when it cannot', () => {
    it('aims and places in one call, exactly where it was pointed', async () => {
        const { store } = setup(s => stock(s, 'lamp', 1));
        await store.openEditor();
        store.select('lamp');

        expect(await store.placeAt({ x: 3, y: 2 })).toBe(true);

        expect(store.room()!.placed).toMatchObject([{ furnitureId: 'lamp', x: 3, y: 2 }]);
        expect(store.cursor()).toEqual({ x: 3, y: 2 });
        expect(store.announcement()).toMatchObject({
            key: 'story.home.editor.placed',
            tone: 'info',
        });
    });

    it('lands the piece on the FIRST call, not after a second aiming one', async () => {
        const { store } = setup(s => stock(s, 'lamp', 2));
        await store.openEditor();
        store.select('lamp');
        // The cursor starts at (1,1); the target is somewhere else entirely,
        // which is the whole of the bug — the first click used to be spent
        // moving the cursor and the second was the one that placed.
        expect(store.cursor()).not.toEqual({ x: 5, y: 4 });

        expect(await store.placeAt({ x: 5, y: 4 })).toBe(true);
        expect(store.room()!.placed).toHaveLength(1);
    });

    it('refuses OUT LOUD instead of clamping a click past the edge', async () => {
        const { store } = setup(s => stock(s, 'lamp', 1));
        await store.openEditor();
        store.select('lamp');
        const room = store.room()!;

        expect(await store.placeAt({ x: room.w + 3, y: 1 })).toBe(false);

        // Not silently placed at the nearest legal cell, and not silence:
        // `setCursor` clamps, so either of those was the dead click again.
        expect(store.room()!.placed).toEqual([]);
        expect(store.announcement()).toMatchObject({
            key: 'story.home.editor.blocked.out-of-bounds',
            tone: 'refusal',
        });
    });

    it('gives the rules own reason when the cell itself is refused', async () => {
        // A chest, not a lamp: a lamp is a perch row and would go on the table's top (#4859).
        const { store } = setup(s => {
            stock(s, 'chest', 1);
            stock(s, 'table', 1);
        });
        await store.openEditor();
        store.select('table');
        await store.placeAt({ x: 3, y: 3 });

        store.select('chest');
        expect(await store.placeAt({ x: 3, y: 3 })).toBe(false);
        expect(store.announcement()).toMatchObject({
            key: 'story.home.editor.blocked.occupied',
            tone: 'refusal',
        });
    });

    it('says so when there is nothing in hand at all', async () => {
        const { store } = setup(s => stock(s, 'lamp', 1));
        await store.openEditor();

        expect(await store.placeAt({ x: 2, y: 2 })).toBe(false);
        expect(store.announcement()).toMatchObject({
            key: 'story.home.editor.nothing-held',
            tone: 'refusal',
        });
    });

    /**
     * The overlay draws a refusal differently from a result, and it must not
     * have to recognise one by its key prefix — three refusals do not carry
     * `blocked.` at all.
     */
    it('tones every refusal, including the ones outside the blocked. family', async () => {
        const { store } = setup(s => stock(s, 'lamp', 1));
        await store.openEditor();

        await store.putAway(); // nothing under the cursor
        expect(store.announcement()).toMatchObject({
            key: 'story.home.editor.nothing-here',
            tone: 'refusal',
        });

        await store.undo(); // nothing to undo
        expect(store.announcement()).toMatchObject({
            key: 'story.home.editor.nothing-to-undo',
            tone: 'refusal',
        });

        store.select('lamp');
        expect(store.announcement()).toMatchObject({
            key: 'story.home.editor.selected',
            tone: 'info',
        });
    });

    /**
     * A live region only speaks when its content CHANGES, and clicking the
     * same blocked cell twice is exactly what a confused player does. The
     * seq is what lets the overlay make the second one a new string.
     */
    it('bumps the sequence on a repeated refusal, so it can be re-read', async () => {
        const { store } = setup(s => stock(s, 'lamp', 1));
        await store.openEditor();
        store.select('lamp');
        const room = store.room()!;

        await store.placeAt({ x: room.w + 1, y: 0 });
        const first = store.announcement()!;
        await store.placeAt({ x: room.w + 1, y: 0 });
        const second = store.announcement()!;

        expect(second.key).toBe(first.key);
        expect(second.seq).toBe(first.seq + 1);
    });

    /** The pointer is not allowed an ability Enter and pad A do not have. */
    it('reaches the same commit the keyboard route does', async () => {
        const { store } = setup(s => stock(s, 'lamp', 2));
        await store.openEditor();
        store.select('lamp');

        await store.placeAt({ x: 2, y: 2 });
        store.setCursor({ x: 4, y: 2 });
        await store.confirm(); // Enter / pad A

        expect(store.room()!.placed.map(p => ({ x: p.x, y: p.y }))).toEqual([
            { x: 2, y: 2 },
            { x: 4, y: 2 },
        ]);
    });
});

describe('HomeEditorStore — furniture sets (doc 58 §4.2.1)', () => {
    /** Four Woodland Cottage pieces, which is the set's `minPieces`. */
    const COTTAGE = ['cottage_acorn_lamp', 'cottage_birdhouse', 'cottage_fern', 'cottage_honey_pot'];
    const CELLS = [{ x: 2, y: 2 }, { x: 3, y: 2 }, { x: 4, y: 2 }, { x: 5, y: 3 }];

    async function placeEach(store: HomeEditorStore, ids: string[], cells = CELLS) {
        for (const [i, id] of ids.entries()) {
            store.select(id);
            expect(await store.placeAt(cells[i]), id).toBe(true);
        }
    }

    const setCompletions = (keys: string[]) => keys.filter(key => key === 'story.home.editor.set-complete');

    it('announces the completing placement, by key, with the set and its effect as keys', async () => {
        const { store } = setup(s => COTTAGE.forEach(id => stock(s, id)));
        await store.openEditor();
        await placeEach(store, COTTAGE.slice(0, 3));
        expect(store.announcement()?.key).toBe('story.home.editor.placed');

        store.select(COTTAGE[3]);
        expect(await store.placeAt(CELLS[3])).toBe(true);
        expect(store.announcement()).toMatchObject({
            key: 'story.home.editor.set-complete',
            tone: 'info',
            paramKeys: { set: 'story.home.sets.cottage', effect: 'story.home.set-effects.cottage' },
        });
        expect(store.sets().find(p => p.set.id === 'cottage')?.complete).toBe(true);
    });

    it('stays quiet through undo, a hand re-place, a pick-up and its undo', async () => {
        const { store } = setup(s => COTTAGE.forEach(id => stock(s, id)));
        await store.openEditor();
        await placeEach(store, COTTAGE);
        expect(store.announcement()?.key).toBe('story.home.editor.set-complete');

        const heard: string[] = [];
        const step = async (op: () => Promise<boolean>) => {
            expect(await op()).toBe(true);
            heard.push(store.announcement()!.key);
        };
        // Undo the completing piece (the set breaks) …
        await step(() => store.undo());
        expect(store.sets().find(p => p.set.id === 'cottage')?.complete).toBe(false);
        // … and put it straight back by hand: the "redo" there is no button for.
        store.select(COTTAGE[3]);
        await step(() => store.placeAt(CELLS[3]));
        // Pick a member up and undo that: the set goes and comes back again.
        store.setCursor(CELLS[0]);
        await step(() => store.putAway());
        await step(() => store.undo());
        // And once more by hand, for good measure.
        await step(() => store.putAway());
        store.select(COTTAGE[0]);
        await step(() => store.placeAt(CELLS[0]));

        expect(store.sets().find(p => p.set.id === 'cottage')?.complete).toBe(true);
        expect(setCompletions(heard)).toEqual([]);
        expect(heard).toEqual([
            'story.home.editor.undone',
            'story.home.editor.placed',
            'story.home.editor.picked-up',
            'story.home.editor.undone',
            'story.home.editor.picked-up',
            'story.home.editor.placed',
        ]);
    });

    it('never announces a set the room already had when the editor opened', async () => {
        const { store } = setup(s => {
            COTTAGE.forEach(id => stock(s, id));
            stock(s, 'cottage_log_stool');
        });
        await store.openEditor();
        await placeEach(store, COTTAGE);
        store.close();

        // A new session over the finished room: a fifth member, and the
        // set broken and mended, are both just placements.
        expect(await store.openEditor()).toBe(true);
        store.select('cottage_log_stool');
        expect(await store.placeAt({ x: 5, y: 4 })).toBe(true);
        expect(store.announcement()?.key).toBe('story.home.editor.placed');
        store.setCursor(CELLS[1]);
        expect(await store.putAway()).toBe(true);
        store.setCursor(CELLS[2]);
        expect(await store.putAway()).toBe(true);
        store.select(COTTAGE[1]);
        expect(await store.placeAt(CELLS[1])).toBe(true);
        expect(store.announcement()?.key).toBe('story.home.editor.placed');
    });

    it('lists every set for the active room, with what is placed and what is missing', async () => {
        const { store } = setup(s => COTTAGE.forEach(id => stock(s, id)));
        await store.openEditor();
        expect(store.sets().map(p => p.set.id)).toEqual([
            'cottage', 'cafe', 'crystal', 'music', 'spooky', 'winter', 'hearth', 'brook', 'chart', 'burrow', 'ember',
        ]);
        await placeEach(store, COTTAGE.slice(0, 2));
        const cottage = store.sets()[0];
        expect(cottage.placed).toEqual(COTTAGE.slice(0, 2));
        expect(cottage.missing).toEqual(['cottage_fern', 'cottage_honey_pot', 'cottage_log_stool', 'cottage_mushroom_stool']);
        expect(cottage.complete).toBe(false);

        // The yard is its own room with its own progress.
        store.selectRoom(store.rooms().findIndex(r => r.id === EXTERIOR_ID));
        expect(store.sets()[0].placed).toEqual([]);
    });

    it('takes the first missing piece the player owns from a set row', async () => {
        const { store } = setup(s => {
            stock(s, 'cottage_acorn_lamp');
            stock(s, 'cottage_honey_pot');
        });
        await store.openEditor();
        // cottage_birdhouse and cottage_fern come first and are not owned.
        expect(store.takeFromSet('cottage')).toBe(true);
        expect(store.heldFurnitureId()).toBe('cottage_acorn_lamp');
        expect(await store.placeAt(CELLS[0])).toBe(true);
        expect(store.takeFromSet('cottage')).toBe(true);
        expect(store.heldFurnitureId()).toBe('cottage_honey_pot');
    });

    it('says why a set row has nothing to take', async () => {
        const { store } = setup();
        await store.openEditor();
        expect(store.takeFromSet('winter')).toBe(false);
        expect(store.heldFurnitureId()).toBeNull();
        expect(store.announcement()).toMatchObject({
            key: 'story.home.editor.sets.none-owned',
            tone: 'refusal',
            paramKeys: { set: 'story.home.sets.winter' },
        });
    });

    it('says when every member is already in the room', async () => {
        const members = ['music_drum', 'music_gramophone', 'music_guitar', 'music_harp', 'music_stand', 'music_violin'];
        const { store } = setup(s => {
            s.home = {
                id: 'main',
                tier: 1,
                rooms: [{
                    id: 'main', w: 8, h: 6,
                    placed: members.map((id, i) => ({ instanceId: `${id}-${i + 1}`, furnitureId: id, x: 1 + i, y: 2, rot: 0 })),
                }],
            };
        });
        await store.openEditor();
        expect(store.sets().find(p => p.set.id === 'music')).toMatchObject({ complete: true, missing: [] });
        expect(store.takeFromSet('music')).toBe(false);
        expect(store.announcement()).toMatchObject({
            key: 'story.home.editor.sets.all-placed',
            tone: 'refusal',
            paramKeys: { set: 'story.home.sets.music' },
        });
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
        expect(store.announcement()?.key).toBe('story.home.editor.no-storage-room');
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
        expect(store.announcement()).toMatchObject({ key: 'story.home.editor.reconcile-refused', tone: 'refusal' });
        // Opening and subsequent loads must not hide the refusal or attempt a credit.
        await store.openEditor();
        expect(store.announcement()?.key).toBe('story.home.editor.reconcile-refused');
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
        expect(store.announcement()?.key).toBe('story.home.editor.reconcile-refused');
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
        expect(store.announcement()?.key).toBe('story.home.editor.reconcile-refused');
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
        expect(store.announcement()?.key).toBe('story.home.editor.reconcile-refused');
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
        expect(store.announcement()?.key).toBe('story.home.editor.reconcile-refused');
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
        expect(await store.openEditor()).toBe(false);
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

describe('Free placement (doc 73 §6, H2)', () => {
    const rows = (save: FakeSave) => (save.home['rooms'] as { id: string; placed: Record<string, unknown>[] }[])
        .find(room => room.id === 'main')!.placed;

    it('opens in Snap, says each toggle out loud, and is off again after a close', async () => {
        const { store } = setup(s => stock(s, 'crate'));
        await store.openEditor();
        expect(store.freePlacement()).toBe(false);
        store.toggleFreePlacement();
        expect(store.freePlacement()).toBe(true);
        expect(store.announcement()).toMatchObject({ key: 'story.home.editor.free-on', tone: 'info' });
        store.toggleFreePlacement();
        expect(store.announcement()?.key).toBe('story.home.editor.free-off');
        store.toggleFreePlacement();
        store.close();
        expect(store.freePlacement()).toBe(false);
        await store.openEditor();
        expect(store.freePlacement()).toBe(false);
    });

    it('Snap is the editor as it was: whole tiles, quarter-turns, and no heading written', async () => {
        const { save, store } = setup(s => stock(s, 'crate'));
        await store.openEditor();
        store.select('crate');
        store.setCursor({ x: 2, y: 2 });
        store.moveCursor(1, 0);
        store.rotate();
        expect(store.cursor()).toEqual({ x: 3, y: 2 });
        expect(store.announcement()?.key).toBe('story.home.editor.rotated');
        expect(await store.place()).toBe(true);
        expect(rows(save)[0]).toMatchObject({ x: 3, y: 2, rot: 1 });
        expect(rows(save)[0]).not.toHaveProperty('heading');
    });

    it('nudges the piece in hand one art px a press, and empty hands still browse by tiles', async () => {
        const { store } = setup(s => stock(s, 'crate'));
        await store.openEditor();
        store.toggleFreePlacement();
        store.setCursor({ x: 2, y: 2 });
        store.moveCursor(1, 0);
        expect(store.cursor()).toEqual({ x: 3, y: 2 });
        store.select('crate');
        store.moveCursor(1, 0);
        store.moveCursor(0, 1);
        store.moveCursor(0, 1);
        expect(store.cursor()).toEqual({ x: 3 + BALANCE.homeFreeNudgeTiles, y: 2 + 2 * BALANCE.homeFreeNudgeTiles });
        expect(store.cursorCell()).toEqual({ x: 3, y: 2 });
    });

    it('turns 15° a press, names the degrees, and places a float anchor with its heading and rot', async () => {
        const { save, store } = setup(s => stock(s, 'crate'));
        await store.openEditor();
        store.toggleFreePlacement();
        store.select('crate');
        store.setCursor({ x: 2, y: 2 });
        store.moveCursor(1, 0);
        for (let press = 0; press < 4; press++) store.rotate();
        expect(store.heldHeading()).toBe(4 * BALANCE.homeFreeTurnDegrees);
        expect(store.rot()).toBe(1);
        expect(store.announcement()).toMatchObject({
            key: 'story.home.editor.rotated-free',
            itemKey: 'story.home.furniture.crate',
            params: { degrees: '60' },
        });
        expect(store.validity()?.ok).toBe(true);
        expect(await store.place()).toBe(true);
        expect(rows(save)[0]).toMatchObject({ x: 2.0625, y: 2, rot: 1, heading: 60 });
        expect(store.room()!.placed[0]).toMatchObject({ x: 2.0625, y: 2, rot: 1, heading: 60 });
    });

    it('skips the headings a piece has no view for: a two-way fence never faces its back', async () => {
        const { store } = setup(s => stock(s, 'fence'));
        await store.openEditor();
        store.toggleFreePlacement();
        store.select('fence');
        const seen: number[] = [];
        for (let press = 0; press < 16; press++) {
            store.rotate();
            seen.push(store.heldHeading()!);
            expect(store.rot()).toBeLessThan(2);
        }
        expect(seen.slice(0, 9)).toEqual([15, 30, 45, 60, 75, 90, 105, 120, 315]);
    });

    it('a Snap turn of a free heading lands on the next quarter-turn and drops the heading', async () => {
        const { save, store } = setup(s => stock(s, 'crate'));
        await store.openEditor();
        store.toggleFreePlacement();
        store.select('crate');
        store.setCursor({ x: 2, y: 2 });
        store.rotate();
        store.rotate();
        store.toggleFreePlacement();
        store.rotate();
        expect(store.heldHeading()).toBe(90);
        expect(await store.place()).toBe(true);
        expect(rows(save)[0]).toMatchObject({ rot: 1 });
        expect(rows(save)[0]).not.toHaveProperty('heading');
    });

    it('Snap from between grid lines steps to the next line in the direction pressed', async () => {
        const { store } = setup(s => stock(s, 'crate'));
        await store.openEditor();
        store.toggleFreePlacement();
        store.select('crate');
        store.setCursor({ x: 2.25, y: 3.5 });
        expect(store.cursor()).toEqual({ x: 2.25, y: 3.5 });
        // Toggling moves nothing: the piece stays where Free put it.
        store.toggleFreePlacement();
        expect(store.cursor()).toEqual({ x: 2.25, y: 3.5 });
        store.moveCursor(1, 0);
        store.moveCursor(0, -1);
        expect(store.cursor()).toEqual({ x: 3, y: 3 });
        store.moveCursor(-1, 0);
        expect(store.cursor()).toEqual({ x: 2, y: 3 });
    });

    it('puts a pointed Free point on the 1/16-tile quantum', async () => {
        const { store } = setup(s => stock(s, 'crate'));
        await store.openEditor();
        store.toggleFreePlacement();
        store.select('crate');
        store.previewAt({ x: 2.53, y: 3.97 });
        expect(store.cursor()).toEqual({ x: 2.5, y: 4 });
        expect(await store.placeAt({ x: 1.71, y: 2.2 })).toBe(true);
        expect(store.room()!.placed[0]).toMatchObject({ x: 1.6875, y: 2.1875 });
    });

    it('a pointed Free point lands flush on a neighbor or a wall within a quarter tile; nudges stay exact (#4859)', async () => {
        const { save, store } = setup(s => {
            stock(s, 'crate');
            s.home = { id: 'main', tier: 1, rooms: [{ id: 'main', w: 8, h: 6, placed: [
                { instanceId: 'crate-1', furnitureId: 'crate', x: 2, y: 2, rot: 0 },
            ] }] };
        });
        await store.openEditor();
        store.toggleFreePlacement();
        store.select('crate');
        // Hover a sixteenth-and-a-bit off the placed crate's right edge: it sits flush.
        store.previewAt({ x: 3.1875, y: 2.5 });
        expect(store.cursor()).toEqual({ x: 3, y: 2.5 });
        // A key nudge away is one exact art px, and it is not pulled back.
        store.moveCursor(1, 0);
        expect(store.cursor()).toEqual({ x: 3 + BALANCE.homeFreeNudgeTiles, y: 2.5 });
        // A tap near the corner of the left wall and the back wall line goes into the corner.
        store.setCursor({ x: 0.125, y: 1.25 });
        expect(store.cursor()).toEqual({ x: 0, y: 1 });
        // Just past reach, nothing pulls.
        store.setCursor({ x: 0.3125, y: 1.3125 });
        expect(store.cursor()).toEqual({ x: 0.3125, y: 1.3125 });
        // A click places where the snap put it: flush on the right wall.
        expect(await store.placeAt({ x: 6.8125, y: 3.5 })).toBe(true);
        expect(rows(save).find(row => row['instanceId'] !== 'crate-1')).toMatchObject({ x: 7, y: 3.5 });
    });

    it('Snap mode never edge-snaps: a pointed cell is the cell', async () => {
        const { store } = setup(s => stock(s, 'crate'));
        await store.openEditor();
        store.select('crate');
        store.setCursor({ x: 1, y: 1 });
        expect(store.cursor()).toEqual({ x: 1, y: 1 });
    });

    it('a lifted free piece keeps its pose until it is moved, and lifts from any cell it covers', async () => {
        const { save, store } = setup(s => {
            s.home = { id: 'main', tier: 1, rooms: [{ id: 'main', w: 8, h: 6, placed: [
                { instanceId: 'crate-1', furnitureId: 'crate', x: 2.5, y: 2.25, rot: 0, heading: 30 },
            ] }] };
        });
        await store.openEditor();
        store.setCursor({ x: 3, y: 3 });
        expect(store.itemUnderCursor()?.instanceId).toBe('crate-1');
        expect(store.lift()).toBe(true);
        expect(store.cursor()).toEqual({ x: 2.5, y: 2.25 });
        expect(store.heldHeading()).toBe(30);
        expect(store.heldBox()).toMatchObject({ x: 2.5, y: 2.25 });
        expect(await store.place()).toBe(true);
        expect(rows(save)[0]).toMatchObject({ instanceId: 'crate-1', x: 2.5, y: 2.25, rot: 0, heading: 30 });
    });

    it('leaves the garden on its cells: a flower in hand steps whole tiles and lands on its cell', async () => {
        const { save, store } = setup(s => stock(s, 'flowers_town_3'));
        await store.openEditor();
        store.selectRoom(store.rooms().findIndex(room => room.id === EXTERIOR_ID));
        store.toggleFreePlacement();
        store.setCursor({ x: 1, y: 1 });
        store.select('flowers_town_3');
        expect(store.fineSteps()).toBe(false);
        store.moveCursor(1, 0);
        expect(store.cursor()).toEqual({ x: 2, y: 1 });
        store.previewAt({ x: 1.6, y: 1.3 });
        expect(store.heldBox()).toMatchObject({ x: 1, y: 1 });
        expect(await store.place()).toBe(true);
        const yard = (save.home['rooms'] as { id: string; placed: Record<string, unknown>[] }[])
            .find(room => room.id === EXTERIOR_ID)!;
        expect(yard.placed[0]).toMatchObject({ x: 1, y: 1, rot: 0 });
        expect(yard.placed[0]).not.toHaveProperty('heading');
    });

    it('plants a bought bed as a mound, unwatered, at the server clock\'s now (#4607)', async () => {
        const { save, store } = setup(s => { stock(s, 'flowers_lavender_2'); stock(s, 'flowers_town_3'); });
        const clock = TestBed.inject(ServerClock);
        const now = Date.UTC(2026, 10, 22, 20);
        clock.pin({ offsetMs: now - Date.now(), trusted: true });
        await store.openEditor();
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
            await harness.store.openEditor();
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
        expect(bare.store.announcement()).toMatchObject({ key: 'story.home.garden.refused.no-shovel', tone: 'refusal' });
        expect(bare.store.lifting()).toBe(false);
        expect(bare.store.room()!.placed).toEqual(before);

        const dug = await plant(true);
        const flower = dug.store.room()!.placed[0];
        expect(dug.store.lift()).toBe(true);
        dug.store.setCursor({ x: 3, y: 1 });
        expect(await dug.store.place()).toBe(true);
        // Moved whole: the genes, stage and water stamp went with it.
        expect(dug.store.room()!.placed).toEqual([{ ...flower, x: 3, y: 1 }]);
    });

    it('outlines the box the rules test: a bench turned 30° is wider than its quarter-turn', async () => {
        const { store } = setup(s => stock(s, 'bench'));
        await store.openEditor();
        store.toggleFreePlacement();
        store.select('bench');
        store.setCursor({ x: 2, y: 2 });
        store.rotate();
        store.rotate();
        const box = store.heldBox()!;
        expect(box.x).toBe(2);
        expect(box.w).toBeGreaterThan(2);
        expect(box.h).toBeGreaterThan(1);
        expect(box.w * 16 % 1).toBe(0);
    });
});

describe('HomeEditorStore — piece verbs and the piece menu (#4474)', () => {
    const rows = (save: FakeSave) => ((save.home['rooms'] ?? []) as { id: string; placed: Record<string, unknown>[] }[])
        .find(room => room.id === 'main')?.placed ?? [];

    /** A bench (2×1, four turns) at (2,2), and whatever else the storeroom is given. */
    async function withBench(configure: (save: FakeSave) => void = () => undefined) {
        const harness = setup(s => { stock(s, 'bench', 1); configure(s); });
        await harness.store.openEditor();
        harness.store.select('bench');
        expect(await harness.store.placeAt({ x: 2, y: 2 })).toBe(true);
        const bench = { ...harness.store.room()!.placed.find(p => p.furnitureId === 'bench')! };
        harness.store.setCursor({ x: 2, y: 2 });
        return { ...harness, bench };
    }

    describe('the piece menu', () => {
        it('opens on the piece under the cursor, with empty hands only', async () => {
            const { store, bench } = await withBench(s => stock(s, 'crate', 1));
            expect(store.pieceMenu()).toBeNull();
            expect(store.openPieceMenu()).toBe(true);
            expect(store.pieceMenu()).toBe(bench.instanceId);

            store.setCursor({ x: 6, y: 4 });
            expect(store.openPieceMenu()).toBe(false);
            expect(store.announcement()).toMatchObject({ key: 'story.home.editor.nothing-here', tone: 'refusal' });

            store.setCursor({ x: 2, y: 2 });
            store.select('crate');
            expect(store.openPieceMenu()).toBe(false);
            expect(store.announcement()).toMatchObject({ key: 'story.home.editor.nothing-here', tone: 'refusal' });
            expect(store.pieceMenu()).toBeNull();
        });

        it('closes when the cursor leaves the footprint, and stays closed on the way back', async () => {
            const { store, bench } = await withBench();
            store.openPieceMenu();
            store.moveCursor(1, 0); // (3,2): still the bench
            expect(store.pieceMenu()).toBe(bench.instanceId);
            store.moveCursor(1, 0); // (4,2): bare floor
            expect(store.pieceMenu()).toBeNull();
            store.moveCursor(-1, 0);
            expect(store.pieceMenu()).toBeNull();
        });

        it('closes on select, lift, put away, undo, close, selectRoom and nextRoom', async () => {
            const { store } = await withBench(s => stock(s, 'crate', 1));
            const reopen = () => { store.setCursor({ x: 2, y: 2 }); expect(store.openPieceMenu()).toBe(true); };

            reopen();
            store.select('crate');
            expect(store.pieceMenu()).toBeNull();
            store.cancelHeld();
            expect(store.pieceMenu()).toBeNull(); // closed, not merely hidden behind the hand

            reopen();
            expect(store.lift()).toBe(true);
            store.cancelHeld();
            expect(store.pieceMenu()).toBeNull();

            reopen();
            expect(await store.putAway()).toBe(true);
            expect(await store.undo()).toBe(true); // the bench is back where it stood
            expect(store.pieceMenu()).toBeNull();

            reopen();
            expect(await store.rotatePlaced()).toBe(true);
            expect(store.pieceMenu()).not.toBeNull(); // a turn keeps it open
            expect(await store.undo()).toBe(true);
            expect(store.pieceMenu()).toBeNull();

            reopen();
            store.selectRoom(0);
            expect(store.pieceMenu()).toBeNull();
            store.selectRoom(0);
            reopen();
            expect(store.nextRoom()).toBe(true);
            store.selectRoom(0);
            store.setCursor({ x: 2, y: 2 });
            expect(store.pieceMenu()).toBeNull();

            reopen();
            store.close();
            expect(store.pieceMenu()).toBeNull();
        });

        it('a refused verb leaves it open, so the bar can say no and stay', async () => {
            const { store, bench } = await withBench(s => { s.storageCap = 0; s.bagCap = 0; });
            store.openPieceMenu();
            expect(await store.putAway()).toBe(false);
            expect(store.announcement()?.key).toBe('story.home.editor.no-storage-room');
            expect(store.pieceMenu()).toBe(bench.instanceId);
        });
    });

    describe('rotatePlaced', () => {
        it('turns the piece where it stands in Snap: ONE layout write, no transfer, a move undo', async () => {
            const { save, store, bench } = await withBench();
            const update = vi.spyOn(save, 'updateHome');
            const placeItem = vi.spyOn(save, 'placeHomeItem');
            const takeItem = vi.spyOn(save, 'takeHomeItem');
            const storage = structuredClone(save.storage);

            expect(await store.rotatePlaced()).toBe(true);

            const turned = { ...bench, rot: 1 };
            expect(store.room()!.placed).toEqual([turned]);
            expect(rows(save)).toEqual([turned]);
            expect(update).toHaveBeenCalledTimes(1);
            expect(placeItem).not.toHaveBeenCalled();
            expect(takeItem).not.toHaveBeenCalled();
            expect(save.storage).toEqual(storage);
            expect(store.heldFurnitureId()).toBeNull();
            expect(store.lifting()).toBe(false);
            expect(store.announcement()).toMatchObject({
                key: 'story.home.editor.rotated', itemKey: 'story.home.furniture.bench', tone: 'info',
            });

            expect(await store.undo()).toBe(true);
            expect(store.room()!.placed).toEqual([bench]);
            expect(rows(save)).toEqual([bench]);
            expect(update).toHaveBeenCalledTimes(2);
            expect(placeItem).not.toHaveBeenCalled();
            expect(takeItem).not.toHaveBeenCalled();
        });

        it('takes the next Free heading step in Free, and drops it again on a Snap turn', async () => {
            const { save, store, bench } = await withBench();
            store.toggleFreePlacement();
            expect(await store.rotatePlaced()).toBe(true);
            expect(store.room()!.placed[0]).toEqual({ ...bench, rot: 0, heading: BALANCE.homeFreeTurnDegrees });
            expect(rows(save)[0]).toMatchObject({ rot: 0, heading: BALANCE.homeFreeTurnDegrees });
            expect(store.announcement()).toMatchObject({
                key: 'story.home.editor.rotated-free',
                params: { degrees: String(BALANCE.homeFreeTurnDegrees) },
            });

            store.toggleFreePlacement();
            expect(await store.rotatePlaced()).toBe(true);
            expect(store.room()!.placed[0]).toEqual({ ...bench, rot: 1 });
            expect(rows(save)[0]).not.toHaveProperty('heading');
        });

        it('follows a piece whose turn swings it off the cursor, so the menu stays on it', async () => {
            const { store, bench } = await withBench();
            store.setCursor({ x: 3, y: 2 }); // the bench's right half
            store.openPieceMenu();
            expect(await store.rotatePlaced()).toBe(true); // now (2,2)–(2,3)
            expect(store.cursor()).toEqual({ x: 2, y: 2 });
            expect(store.pieceMenu()).toBe(bench.instanceId);
        });

        it('refuses a turn that does not fit with the placement\'s reason, and writes nothing', async () => {
            const { save, store, bench } = await withBench(s => stock(s, 'crate', 1));
            store.select('crate');
            expect(await store.placeAt({ x: 2, y: 3 })).toBe(true);
            store.setCursor({ x: 2, y: 2 });
            store.openPieceMenu();
            const home = structuredClone(save.home);

            expect(await store.rotatePlaced()).toBe(false);

            expect(store.announcement()).toMatchObject({ key: 'story.home.editor.blocked.occupied', tone: 'refusal' });
            expect(store.room()!.placed).toContainEqual(bench);
            expect(save.home).toEqual(home);
            expect(store.lifting()).toBe(false);
            expect(store.pieceMenu()).toBe(bench.instanceId);
        });

        it('refuses a piece that faces one way, and one with something on it', async () => {
            const { store } = await withBench(s => { stock(s, 'lamp', 1); stock(s, 'table', 1); stock(s, 'vase', 1); });
            store.select('lamp');
            await store.placeAt({ x: 6, y: 2 });
            store.setCursor({ x: 6, y: 2 });
            expect(await store.rotatePlaced()).toBe(false);
            expect(store.announcement()).toMatchObject({ key: 'story.home.editor.no-rotation', tone: 'refusal' });

            store.select('table');
            expect(await store.placeAt({ x: 5, y: 3 })).toBe(true);
            store.select('vase');
            expect(await store.placeAt({ x: 5, y: 3 })).toBe(true);
            store.setCursor({ x: 6, y: 4 }); // the table's own cell
            expect(await store.rotatePlaced()).toBe(false);
            expect(store.announcement()).toMatchObject({ key: 'story.home.editor.lift-loaded', tone: 'refusal' });
        });

        it('says there is nothing to turn on bare floor', async () => {
            const { store } = await withBench();
            store.setCursor({ x: 6, y: 4 });
            expect(await store.rotatePlaced()).toBe(false);
            expect(store.announcement()).toMatchObject({ key: 'story.home.editor.nothing-here', tone: 'refusal' });
        });

        it('keeps the piece where it stood on a failed save', async () => {
            const { save, store, bench } = await withBench();
            vi.spyOn(save, 'updateHome').mockRejectedValueOnce(new Error('disk full'));
            expect(await store.rotatePlaced()).toBe(false);
            expect(store.announcement()).toMatchObject({ key: 'story.home.editor.save-failed', tone: 'refusal' });
            expect(store.room()!.placed).toEqual([bench]);
            expect(store.saving()).toBe(false);
        });
    });

    describe('placeAnother', () => {
        it('carries one more of the piece under the cursor, from storage', async () => {
            const { store, save } = await withBench(s => stock(s, 'bench', 1));
            expect(store.canPlaceAnother()).toBe(true);
            store.openPieceMenu();
            expect(store.placeAnother()).toBe(true);
            expect(store.heldFurnitureId()).toBe('bench');
            expect(store.lifting()).toBe(false);
            expect(store.pieceMenu()).toBeNull();
            expect(store.announcement()?.key).toBe('story.home.editor.selected');
            // Nothing debited until it is placed.
            expect(save.storage).toEqual([{ itemId: 'bench', qty: 1, lockedQty: 0 }]);
        });

        it('carries one from the bag too', async () => {
            const { store } = await withBench(s => s.bag.push({ itemId: 'bench', qty: 1 }));
            expect(store.canPlaceAnother()).toBe(true);
            expect(store.placeAnother()).toBe(true);
            expect(store.heldFurnitureId()).toBe('bench');
        });

        it('refuses with none-left when the last copy is the one standing here', async () => {
            const { store } = await withBench();
            expect(store.canPlaceAnother()).toBe(false);
            expect(store.placeAnother()).toBe(false);
            expect(store.announcement()).toMatchObject({
                key: 'story.home.editor.none-left', itemKey: 'story.home.furniture.bench', tone: 'refusal',
            });
            expect(store.heldFurnitureId()).toBeNull();
        });

        it('refuses on bare floor', async () => {
            const { store } = await withBench(s => stock(s, 'bench', 1));
            store.setCursor({ x: 6, y: 4 });
            expect(store.canPlaceAnother()).toBe(false);
            expect(store.placeAnother()).toBe(false);
            expect(store.announcement()?.key).toBe('story.home.editor.nothing-here');
        });
    });
});

describe('HomeEditorStore — the Bag drawer (#4474 part 3)', () => {
    it('opens with the editor, shuts on a take or a lift, and is never open with the editor closed', async () => {
        const { store, save } = setup(s => stock(s, 'table', 2));
        expect(store.bagOpen()).toBe(false);
        await store.openEditor();
        expect(store.bagOpen()).toBe(true);
        store.select('table');
        expect(store.bagOpen()).toBe(false);
        expect(await store.placeAt({ x: 2, y: 2 })).toBe(true);
        // Placing keeps the next copy in hand and the Bag shut.
        expect(store.heldFurnitureId()).toBe('table');
        expect(store.bagOpen()).toBe(false);
        store.cancelHeld();
        expect(store.bagOpen()).toBe(true);
        store.setCursor({ x: 2, y: 2 });
        expect(store.lift()).toBe(true);
        expect(store.bagOpen()).toBe(false);
        store.close();
        expect(store.bagOpen()).toBe(false);
        expect(save).toBeDefined();
    });

    it('a palette piece put back opens the Bag on its row; a lifted one goes to its cell and leaves the Bag shut', async () => {
        const { store } = setup(s => stock(s, 'table', 2));
        await store.openEditor();
        store.select('table');
        const before = store.bagOpening();
        store.cancelHeld();
        expect(store.bagOpen()).toBe(true);
        expect(store.bagOpening()).not.toBe(before);
        expect(store.bagOpening()?.row).toBe('table');

        store.select('table');
        expect(await store.placeAt({ x: 2, y: 2 })).toBe(true);
        store.cancelHeld();
        store.closeBag();
        store.setCursor({ x: 2, y: 2 });
        expect(store.lift()).toBe(true);
        store.cancelHeld();
        expect(store.bagOpen()).toBe(false);
    });

    it('opens and shuts on request, a reopening being a new opening, and not while the editor is closed', async () => {
        const { store } = setup();
        store.openBag();
        expect(store.bagOpen()).toBe(false);
        await store.openEditor();
        store.closeBag();
        expect(store.bagOpen()).toBe(false);
        store.openBag();
        const first = store.bagOpening();
        expect(first).toEqual({ row: null });
        store.openBag('table');
        expect(store.bagOpening()).not.toBe(first);
        expect(store.bagOpening()?.row).toBe('table');
    });
});

/**
 * #4720: "A row that cannot be made right in 3D is hidden from the 3D editor
 * rather than drawn flat." The docked editor asks the store to put back a
 * piece in hand that 3D draws nothing for (`hiddenIn3d`); these are that
 * rule's halves. `carpet_blossom` is the table's one `hidden` row, a rug is
 * drawn flat and a table stands.
 */
describe('HomeEditorStore — a piece 3D cannot draw goes back on the switch (#4720)', () => {
    it('puts a held palette piece back into the Bag, on its row, and says why', async () => {
        const { store } = setup(s => { stock(s, 'carpet_blossom'); stock(s, 'rug_round'); });
        await store.openEditor();
        store.select('carpet_blossom');
        expect(store.bagOpen()).toBe(false);

        expect(store.putBackHiddenIn3d()).toBe(true);

        expect(store.heldFurnitureId()).toBeNull();
        expect(store.bagOpen()).toBe(true);
        expect(store.bagOpening()?.row).toBe('carpet_blossom');
        expect(store.announcement()).toMatchObject({ key: 'story.home.editor.2d-only', tone: 'info' });
        // Nothing left the inventory: the row is still offered, still owned.
        expect(store.catalogue().find(row => row.furnitureId === 'carpet_blossom')?.owned).toBe(1);
    });

    it('leaves a piece 3D draws (flat or standing) in hand, and empty hands alone', async () => {
        const { store } = setup(s => { stock(s, 'rug_round'); stock(s, 'table'); });
        await store.openEditor();
        expect(store.putBackHiddenIn3d()).toBe(false);
        for (const id of ['rug_round', 'table']) {
            store.select(id);
            const said = store.announcement();
            expect(store.putBackHiddenIn3d(), id).toBe(false);
            expect(store.heldFurnitureId()).toBe(id);
            expect(store.announcement()).toBe(said);
        }
    });

    it('leaves a lifted one in hand, to be moved or stored by its cells', async () => {
        const { save, store } = setup(s => stock(s, 'carpet_blossom'));
        await store.openEditor();
        store.select('carpet_blossom');
        expect(await store.placeAt({ x: 2, y: 2 })).toBe(true);
        expect(store.room()!.placed).toHaveLength(1);
        store.setCursor({ x: 2, y: 2 });
        expect(store.lift()).toBe(true);
        store.setCursor({ x: 4, y: 3 });
        const said = store.announcement();
        const update = vi.spyOn(save, 'updateHome');

        expect(store.putBackHiddenIn3d()).toBe(false);

        expect(store.lifting()).toBe(true);
        expect(store.heldFurnitureId()).toBe('carpet_blossom');
        expect(store.announcement()).toBe(said);
        expect(update).not.toHaveBeenCalled();
        // And it goes down where the cursor is, as any lifted piece does.
        expect(await store.place()).toBe(true);
        expect(store.room()!.placed).toEqual([expect.objectContaining({ furnitureId: 'carpet_blossom', x: 4, y: 3 })]);
    });

    it('waits out a save in flight, which the hand belongs to', async () => {
        const { save, store } = setup(s => stock(s, 'carpet_blossom', 2));
        await store.openEditor();
        store.select('carpet_blossom');
        store.setCursor({ x: 2, y: 2 });
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        const update = save.updateHome.bind(save);
        vi.spyOn(save, 'updateHome').mockImplementationOnce(async patch => {
            await gate;
            return update(patch);
        });
        const placing = store.place();
        expect(store.putBackHiddenIn3d()).toBe(false);
        expect(store.heldFurnitureId()).toBe('carpet_blossom');
        release();
        expect(await placing).toBe(true);
        expect(store.putBackHiddenIn3d()).toBe(true);
        expect(store.heldFurnitureId()).toBeNull();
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

    it('is refused when lifted, turned or put away, in words, and nothing moves', async () => {
        const { save, store } = setup(seed);
        await store.openEditor();
        const home = JSON.stringify(save.home);
        const rooms = structuredClone(store.rooms());
        const storage = structuredClone(save.storage);
        const refused = (itemKey: string) => expect(store.announcement()).toMatchObject({
            key: 'story.home.editor.newer-rules', tone: 'refusal', itemKey,
        });

        for (const [cell, itemKey] of [[{ x: 3, y: 3 }, 'story.home.furniture.vase'], [{ x: 6, y: 4 }, 'story.home.furniture.table']] as const) {
            store.setCursor(cell);
            expect(store.lift()).toBe(false);
            refused(itemKey);
            expect(store.lifting()).toBe(false);
            expect(store.heldFurnitureId()).toBeNull();
            expect(await store.rotatePlaced()).toBe(false);
            refused(itemKey);
            expect(await store.putAway()).toBe(false);
            refused(itemKey);
            // Enter / pad A with empty hands is a lift too.
            expect(await store.confirm()).toBe(false);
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
        await store.openEditor();
        store.select('lamp');
        expect(await store.placeAt({ x: 3, y: 1 })).toBe(true);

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
        await store.openEditor();
        expect(JSON.stringify(store.rooms()[0].placed[0])).toBe(JSON.stringify(raised));
        store.setCursor({ x: 3, y: 3 });
        expect(store.lift()).toBe(false);
        expect(store.announcement()?.key).toBe('story.home.editor.newer-rules');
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
    const perched = () => ({ instanceId: 'doll_eevee-2', furnitureId: 'doll_eevee', x: 4, y: 4, rot: 0, layer: 'surface', rules: PERCH_RULES });
    /** The same doll on the floor, as every build before perching wrote it. */
    const floor = () => ({ instanceId: 'doll_eevee-3', furnitureId: 'doll_eevee', x: 1, y: 4, rot: 0, layer: 'object' });
    const rows = (save: FakeSave) => (save.home['rooms'] as { id: string; placed: Record<string, unknown>[] }[])
        .find(room => room.id === 'main')!.placed;
    const seed = (placed: Record<string, unknown>[]) => (save: FakeSave) => {
        save.home = { id: 'main', tier: 1, rooms: [{ id: 'main', w: 8, h: 6, placed }] };
    };

    it('puts a doll on a table as a surface piece, stamped with the perch rules, and on the floor as itself', async () => {
        const { save, store } = setup(s => {
            stock(s, 'table', 1);
            stock(s, 'doll_eevee', 2);
        });
        await store.openEditor();
        store.select('table');
        expect(await store.placeAt({ x: 3, y: 3 })).toBe(true);

        store.select('doll_eevee');
        store.setCursor({ x: 4, y: 4 });
        expect(store.heldOnTop()).toBe(true);
        expect(store.validityKey()).toBe('story.home.editor.fits-on-top');
        expect(await store.placeAt({ x: 4, y: 4 })).toBe(true);
        const onTop = store.room()!.placed.find(item => item.furnitureId === 'doll_eevee')!;
        expect(onTop).toMatchObject({ x: 4, y: 4, layer: 'surface', rules: PERCH_RULES });
        expect(rows(save).find(row => row['instanceId'] === onTop.instanceId)).toMatchObject({ layer: 'surface', rules: PERCH_RULES });

        store.select('doll_eevee');
        store.setCursor({ x: 1, y: 4 });
        expect(store.heldOnTop()).toBe(false);
        expect(store.validityKey()).toBe('story.home.editor.fits');
        expect(await store.placeAt({ x: 1, y: 4 })).toBe(true);
        const onFloor = store.room()!.placed.find(item => item.furnitureId === 'doll_eevee' && item !== onTop)!;
        expect(onFloor.layer).toBe('object');
        expect(onFloor).not.toHaveProperty('rules');
        expect(rows(save).find(row => row['instanceId'] === onFloor.instanceId)).not.toHaveProperty('rules');
    });

    it('says the top is full, not that the table is in the way', async () => {
        const { store } = setup(s => {
            seed([table(), perched(), { ...perched(), instanceId: 'doll_eevee-4', x: 3, y: 3 }])(s);
            stock(s, 'doll_eevee', 1);
        });
        await store.openEditor();
        store.select('doll_eevee');
        store.setCursor({ x: 3, y: 4 });
        expect(store.heldOnTop()).toBe(false);
        expect(store.validityKey()).toBe('story.home.editor.blocked.surface-full');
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
        const doll = home3dPieces(store.rooms()[0]).find(piece => piece.instanceId === 'doll_eevee-2')!;
        expect(doll).toMatchObject({ kind: 'card', surface: true });
    });

    it('keeps the table under a doll, and lets the doll come off it onto the floor without its stamp', async () => {
        const { save, store } = setup(seed([table(), perched()]));
        await store.openEditor();
        store.setCursor({ x: 3, y: 3 });
        expect(store.lift()).toBe(false);
        expect(store.announcement()).toMatchObject({ key: 'story.home.editor.lift-loaded', tone: 'refusal' });

        store.setCursor({ x: 4, y: 4 });
        expect(store.lift()).toBe(true);
        expect(store.heldOnTop()).toBe(true);
        expect(await store.placeAt({ x: 1, y: 4 })).toBe(true);
        const moved = rows(save).find(row => row['instanceId'] === 'doll_eevee-2')!;
        expect(moved).toMatchObject({ x: 1, y: 4, layer: 'object' });
        expect(moved).not.toHaveProperty('rules');
    });
});
