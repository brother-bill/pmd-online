import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { homeSave } from '../../../../testing/fakes/home-save';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { convertFurniture, usePacks } from '../../../shared/config/pack-assets';
import { FurnitureTransferJournal } from '../../../shared/lib/save-repair/furniture-transfer.journal';
import { BALANCE } from '../../../shared/config/balance.config';
import { CRAFTED_BEFORE, LOST_RECIPES } from '../lib/furniture-conversion';
import { FurnitureConversionService } from './furniture-conversion.service';
import { HomeService } from './home.service';
import { YARD_ID } from '../view-3d/rooms/pack-yard';
import { PackHomeService } from './pack-home.service';

interface Town { crafting?: { v: 1; known: string[] }; yard?: { tickets: number; refunds?: string[] }; fishing?: { tickets: number } }

function setup({ pending = [] as unknown[] } = {}) {
    const base = homeSave({ money: 100 });
    const receipts = new Set<string>();
    const town: Town = { yard: { tickets: 3 } };
    const rows = { bag: [{ itemId: 'barrel', qty: 1 }], storage: [{ itemId: 'anvil', qty: 1 }, { itemId: 'aquarium', qty: 1 }, { itemId: 'chess_table', qty: 1 }] };
    const save = {
        ...base,
        getBag: async () => rows.bag,
        getStorage: async () => rows.storage,
        creditGiftMoney: vi.fn(async (id: string, amount: number, active: () => boolean) => {
            if (!active()) return null;
            if (receipts.has(id)) return 'already' as const;
            receipts.add(id);
            await base.earnMoney(amount);
            return 'credited' as const;
        }),
        getTownRecords: async () => town,
        mutateTownRecords: async (mutate: (current: Town) => { patch: Town }) => void Object.assign(town, mutate(town).patch),
    };
    const open = vi.fn(() => ({ closed: of(undefined) }));
    TestBed.configureTestingModule({
        providers: [
            { provide: SaveService, useValue: save },
            { provide: SyncService, useValue: { markDirty: vi.fn() } },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
            { provide: FurnitureTransferJournal, useValue: { pending: async () => pending } },
            { provide: DialogService, useValue: { open } },
            { provide: HomeService, useValue: { markDirty: vi.fn() } },
        ],
    });
    return { base, town, rows, open, service: TestBed.inject(FurnitureConversionService), homes: TestBed.inject(PackHomeService) };
}

describe('FurnitureConversionService', () => {
    beforeEach(() => {
        usePacks();
        convertFurniture();
    });
    afterEach(() => {
        usePacks(false);
        convertFurniture(false);
    });

    it('converts, pays and tells once, however often it is asked', async () => {
        const { base, town, open, service, homes } = setup();
        await service.run();
        await service.run();
        expect(homes.count('216/R216_Barrel_1')).toBe(1);
        expect(base.state.money).toBe(950);
        expect(town.yard?.tickets).toBe(33);
        expect(town.fishing?.tickets).toBe(100);
        expect(open).toHaveBeenCalledOnce();
    });

    it('pays once when the game was closed before it could tell', async () => {
        const { base, town, open, service } = setup();
        let asked = 0;
        await service.run(() => ++asked < 3);
        expect(open).not.toHaveBeenCalled();
        await service.run();
        expect(base.state.money).toBe(950);
        expect(town.yard?.tickets).toBe(33);
        expect(open).toHaveBeenCalledOnce();
    });

    it('converts a piece that comes later', async () => {
        const { base, rows, service, homes } = setup();
        await service.run();
        rows.bag.push({ itemId: 'barrel', qty: 2 });
        await service.run();
        expect(homes.count('216/R216_Barrel_1')).toBe(3);
        expect(base.state.money).toBe(950);
    });

    it('converts what a dungeon floor of generator 22 still drops, each into one new piece', async () => {
        const { rows, service, homes } = setup();
        await service.run();
        const before = await homes.load();
        rows.bag.push(...['crate', 'cushion', 'candle'].map(itemId => ({ itemId, qty: 1 })));
        await service.run();
        const { owned } = await homes.load();
        expect(['110/R110_Storage_box_3', '112/R112_Pillow_2', '261/R261_Candle_1'].map(ware => (owned[ware] ?? 0) - (before.owned[ware] ?? 0))).toEqual([1, 1, 1]);
    });

    it('pays each learned recipe back once, and one learned on another device when it arrives', async () => {
        const { base, town, open, service } = setup();
        await service.run();
        const before = base.state.money;
        town.crafting = { v: 1, known: ['patchwork_quilt_bed', 'cloth', 'trophy_bronze', 'from_a_newer_build'] };
        await service.run();
        await service.run();
        expect(base.state.money).toBe(before + BALANCE.crafting.scrollPrice);
        expect(open).toHaveBeenLastCalledWith(expect.anything(), { data: [expect.objectContaining({ from: { [LOST_RECIPES]: 1 } })] });
        town.crafting.known.push('plank_table');
        await service.run();
        expect(base.state.money).toBe(before + 2 * BALANCE.crafting.scrollPrice);
    });

    it('hands an old Crafting Table over without a word, once, and the shelf sells no second one', async () => {
        const { rows, open, service, homes } = setup();
        rows.bag.length = 0;
        rows.storage.length = 0;
        expect(await service.hasTable()).toBe(false);
        rows.storage.push({ itemId: 'crafting_table', qty: 1 });
        // Before it is converted as well.
        expect(await service.hasTable()).toBe(true);
        await service.arrived('crafting_table');
        await service.run();
        expect(homes.count('1606/R1606_Crafting_Table_1')).toBe(1);
        expect(open).not.toHaveBeenCalled();
        expect(await service.hasTable()).toBe(true);
    });

    it('gives a table to a player whose only station was paid back, tells them, and knows it is not out', async () => {
        const { rows, open, service, homes } = setup();
        rows.bag.length = 0;
        rows.storage.splice(0, Infinity, { itemId: 'anvil', qty: 1 });
        expect(await service.hasTable()).toBe(true);
        await service.run();
        await service.run();
        const table = '1606/R1606_Crafting_Table_1';
        expect(homes.count(table)).toBe(1);
        expect(open).toHaveBeenCalledExactlyOnceWith(expect.anything(), { data: [expect.objectContaining({ from: { anvil: 1, [CRAFTED_BEFORE]: 1 } })] });
        expect(await service.tableWaits()).toBe(true);
        await homes.update(home => ({ ...home, rooms: { [YARD_ID]: { pieces: [{ id: 'a', file: 1606, name: 'R1606_Crafting_Table_1', x: 0, y: 0, z: 0, turn: 0, on: null }] } } }));
        expect(await service.tableWaits()).toBe(false);
    });

    it('waits while a piece is on its way between storage and a room', async () => {
        const { base, open, service } = setup({ pending: [{}] });
        await service.run();
        expect(base.state.money).toBe(100);
        expect(open).not.toHaveBeenCalled();
    });

    it('does nothing where it is off', async () => {
        convertFurniture(false);
        const { base, service } = setup();
        await service.run();
        expect(base.state).toEqual({ money: 100, placed: [] });
    });
});
