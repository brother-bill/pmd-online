import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { homeSave } from '../../../../testing/fakes/home-save';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { convertFurniture, usePacks } from '../../../shared/config/pack-assets';
import { NOTHING_CONVERTED } from '../lib/furniture-conversion';
import { PACK_HOME_MOST } from '../view-3d/rooms/pack-home';
import { HomeService } from './home.service';
import { PackHomeService } from './pack-home.service';

const OTHER = { id: 'someone-else', x: 1 };
const HOME = { id: 'pack-home', rooms: {}, owned: { '1/Chair': 2 }, tracked: ['1/Lamp'], designs: [], converted: NOTHING_CONVERTED };

function setup(save = homeSave({ money: 500, placed: [OTHER, HOME] })) {
    const markDirty = vi.fn();
    const published = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            { provide: SaveService, useValue: save },
            { provide: SyncService, useValue: { markDirty } },
            { provide: HomeService, useValue: { markDirty: published } },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
        ],
    });
    return { save, markDirty, published, homes: TestBed.inject(PackHomeService) };
}

describe('PackHomeService', () => {
    it('keeps what is saved when it is changed before it was ever loaded', async () => {
        const { save, homes, markDirty } = setup();
        await homes.update(home => ({ ...home, tracked: [...home.tracked, '2/Sofa'] }));
        expect(save.state.placed).toEqual([OTHER, { ...HOME, tracked: ['1/Lamp', '2/Sofa'] }]);
        expect(homes.count('1/Chair')).toBe(2);
        expect(markDirty).toHaveBeenCalledOnce();
    });

    it('takes home what was made, and nothing when it keeps no more kinds', async () => {
        const { save, homes } = setup();
        expect(await homes.add('1/Chair', 3)).toBe(true);
        expect(await homes.add('2/Sofa', 1)).toBe(true);
        expect(save.state.placed[1]).toMatchObject({ owned: { '1/Chair': 5, '2/Sofa': 1 } });
        await homes.update(home => ({ ...home, owned: Object.fromEntries(Array.from({ length: PACK_HOME_MOST.wares }, (_, i) => [`3/${i}`, 1])) }));
        expect(await homes.add('2/Sofa', 1)).toBe(false);
        expect(await homes.add('3/0', 1)).toBe(true);
        expect(save.state.placed[1]).toMatchObject({ owned: { '3/0': 2 } });
    });

    it('is read for the camp without asking for the packs\' list', async () => {
        const { homes } = setup();
        const list = vi.spyOn(globalThis, 'fetch');
        await homes.read();
        expect(homes.count('1/Chair')).toBe(2);
        expect(list).not.toHaveBeenCalled();
    });

    it('keeps where the house and the shop stand, told at once and given to visitors once it is saved', async () => {
        const { save, homes, published } = setup();
        await homes.load();
        const spots = { camp: 'forest', house: { x: 2, y: -1 } };
        homes.keepSpots(spots);
        expect(homes.home().spots).toEqual(spots);
        await vi.waitFor(() => expect(published).toHaveBeenCalledOnce());
        expect(save.state.placed[1]).toEqual({ ...HOME, spots });
        homes.keepSpots(undefined);
        expect(homes.home()).not.toHaveProperty('spots');
        await vi.waitFor(() => expect(published).toHaveBeenCalledTimes(2));
        expect(save.state.placed[1]).toEqual(HOME);
    });

    it('leaves a house between two cells where it stands when something else of the home changes', async () => {
        const { save, homes } = setup();
        const spots = { camp: 'forest', house: { x: 2.3, y: -1.07 }, shop: { x: 0, y: 4 } };
        save.state.placed[1] = { ...HOME, spots };
        await homes.load();
        await homes.update(home => ({ ...home, tracked: ['1/Chair'] }));
        expect(save.state.placed[1]).toMatchObject({ tracked: ['1/Chair'], spots });
        expect(homes.home().spots).toEqual(spots);
    });

    it('gives visitors the home anew once a change to it is in the save, and not for a design room', async () => {
        const { save, homes, published } = setup();
        published.mockImplementation(() => expect(save.state.placed[1]).toMatchObject({ rooms: { 'home-1': { pieces: [] } } }));
        homes.keepRoom('design-1', { pieces: [] });
        homes.keepRoom('home-1', { pieces: [] });
        await vi.waitFor(() => expect(published).toHaveBeenCalledOnce());
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(published).toHaveBeenCalledOnce();
    });

    it('loses none of several changes made at once', async () => {
        const { save, homes } = setup();
        await homes.load();
        await Promise.all([homes.buy('1/Chair', 10), homes.buy('3/Bed', 10), homes.buy('1/Chair', 10)]);
        expect(homes.owned()).toEqual({ '1/Chair': 4, '3/Bed': 1 });
        expect(save.state.placed[1]).toMatchObject({ owned: { '1/Chair': 4, '3/Bed': 1 } });
        expect(save.state.money).toBe(470);
    });

    it('sells nothing to a player who is short', async () => {
        const { save, homes } = setup();
        expect(await homes.buy('3/Bed', 501)).toBe(false);
        expect(save.state.money).toBe(500);
        expect(save.state.placed).toEqual([OTHER, HOME]);
    });

    it('sells no new kind to a home that keeps as many as it can, and still one more of a kind it has', async () => {
        const owned = Object.fromEntries(Array.from({ length: PACK_HOME_MOST.wares }, (_, index) => [`1/Chair${index}`, 1]));
        const { save, homes } = setup(homeSave({ money: 500, placed: [{ ...HOME, owned }] }));
        await homes.load();
        expect(await homes.buy('3/Bed', 10)).toBe(false);
        expect(save.state.money).toBe(500);
        expect(await homes.buy('1/Chair0', 10)).toBe(true);
        expect(homes.count('1/Chair0')).toBe(2);
    });

    it('sells no prize and nothing that is only made, whatever price is named', async () => {
        usePacks();
        convertFurniture();
        try {
            const { save, homes } = setup();
            for (const ware of ['368/R368_Robot_1', '461/R461_Planet_3']) expect(await homes.buy(ware, 0), ware).toBe(false);
            expect(save.state.money).toBe(500);
            expect(await homes.buy('268/R268_Stool_1', 30)).toBe(true);
        } finally {
            convertFurniture(false);
            usePacks(false);
        }
    });

    it('gives the money back when the piece could not be kept', async () => {
        const save = homeSave({ money: 500, placed: [HOME] });
        const { homes } = setup({ ...save, changeHomeIfOwned: async () => { throw new Error('disk full'); } });
        await expect(homes.buy('3/Bed', 100)).rejects.toThrow('disk full');
        expect(save.state.money).toBe(500);
        expect(homes.owned()).toEqual({ '1/Chair': 2 });
    });

    describe('a whole list at once', () => {
        const CHAIR = { ware: '1/Chair', count: 2, price: 50 };
        const BED = { ware: '3/Bed', count: 1, price: 100 };

        it('is paid and taken home in one purchase', async () => {
            const { save, homes, markDirty } = setup();
            await homes.load();
            const buying = vi.spyOn(save, 'buyHomeWares');
            expect(await homes.buyAll([CHAIR, BED])).toBe('bought');
            expect(buying).toHaveBeenCalledOnce();
            expect(save.state.money).toBe(300);
            expect(save.state.placed).toEqual([OTHER, { ...HOME, owned: { '1/Chair': 4, '3/Bed': 1 }, bought: 'mark-1' }]);
            expect(homes.owned()).toEqual({ '1/Chair': 4, '3/Bed': 1 });
            expect(markDirty).toHaveBeenCalledOnce();
        });

        it('is refused whole to a player who is short', async () => {
            const { save, homes, markDirty } = setup();
            await homes.load();
            expect(await homes.buyAll([CHAIR, { ...BED, price: 401 }])).toBe('short');
            expect(save.state).toEqual({ money: 500, placed: [OTHER, HOME] });
            expect(homes.owned()).toEqual({ '1/Chair': 2 });
            expect(markDirty).not.toHaveBeenCalled();
        });

        it('is refused when another tab bought some of it, and what is owned is shown anew', async () => {
            const { save, homes } = setup();
            await homes.load();
            save.state.placed = [{ ...HOME, owned: { '1/Chair': 4 } }];
            expect(await homes.buyAll([CHAIR, BED])).toBe('changed');
            expect(save.state.money).toBe(500);
            expect(homes.owned()).toEqual({ '1/Chair': 4 });
        });

        it('is refused when it is no longer sold at the moment of the write', async () => {
            const { save, homes } = setup();
            await homes.load();
            expect(await homes.buyAll([BED], () => false)).toBe('changed');
            expect(save.state).toEqual({ money: 500, placed: [OTHER, HOME] });
        });

        it('is refused whole when one new kind of it has no space, and more of a kind always fits', async () => {
            const owned = Object.fromEntries(Array.from({ length: PACK_HOME_MOST.wares - 1 }, (_, index) => [`1/Chair${index}`, 1]));
            const { save, homes } = setup(homeSave({ money: 500, placed: [{ ...HOME, owned }] }));
            await homes.load();
            expect(await homes.buyAll([BED, { ...BED, ware: '3/Lamp' }])).toBe('full');
            expect(save.state.money).toBe(500);
            expect(await homes.buyAll([BED, { ...CHAIR, ware: '1/Chair0' }])).toBe('bought');
        });

        it('is refused when the home would be more than a save holds', async () => {
            const { save, homes } = setup(homeSave({ money: 500, placed: [{ id: 'old', text: 'x'.repeat(512 * 1024) }, HOME] }));
            await homes.load();
            expect(await homes.buyAll([BED])).toBe('full');
            expect(save.state.money).toBe(500);
        });

        it('has no wall twice, no kind twice and no number that is none', async () => {
            const { save, homes } = setup(homeSave({ money: 5_000, placed: [{ ...HOME, owned: { 'Wall/4': 1 } }] }));
            await homes.load();
            const wall = { ware: 'Wall/4', count: 1, price: 300 };
            for (const order of [[], [wall], [{ ...wall, ware: 'Floor/7', count: 2 }], [BED, BED], [{ ...BED, count: 0 }], [{ ...BED, count: -1 }], [{ ...BED, count: 100 }], [{ ...BED, price: -5 }]]) expect(await homes.buyAll(order), JSON.stringify(order)).toBe('changed');
            expect(save.state.money).toBe(5_000);
            expect(await homes.buyAll([{ ...wall, ware: 'Floor/7' }])).toBe('bought');
        });
    });
});
