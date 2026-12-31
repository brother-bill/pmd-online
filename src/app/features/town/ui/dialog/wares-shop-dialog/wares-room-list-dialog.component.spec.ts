import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { wareRoomsForDayKey, type WaresPurchaseCheckRequest } from '@singularity/pmd-contracts';
import { WARE_ROOM_TABLE } from '@singularity/pmd-contracts/ware-rooms';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { homeSave } from '../../../../../../testing/fakes/home-save';
import { enTranslation } from '../../../../../../testing/fakes/translation';
import { ServerClock } from '../../../../../core/services/clock/server-clock.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { HomeService } from '../../../../home/services/home.service';
import { PackHomeService } from '../../../../home/services/pack-home.service';
import type { ConfirmData } from '../../../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import { emptyPackHome } from '../../../../home/view-3d/rooms/pack-home';
import type { CatalogPiece } from '../../../../home/view-3d/rooms/pack-room-decor';
import { ROLLED_ROOMS, waresRoom } from '../../../../home/view-3d/rooms/pack-room-wares';
import { WaresStockService, type WaresCheckResult } from '../../../services/wares-stock.service';
import { WaresRoomListDialogComponent, type WaresRoomListData } from './wares-room-list-dialog.component';

const DAY = '2026-12-22';
const NEXT = '2026-12-23';
const [SOLD] = wareRoomsForDayKey(ROLLED_ROOMS, DAY);
const LATER = ROLLED_ROOMS.map(({ file }) => file).find(file => !wareRoomsForDayKey(ROLLED_ROOMS, DAY).includes(file))!;

/** Two kinds of a room as the server's list has them: a large one, and a small one that stands there three times. */
function furniture(file: number): CatalogPiece[] {
    const { large, small } = WARE_ROOM_TABLE.rooms.find(room => room.file === file)!.wares;
    const piece = (name: string, label: string, side: number, again = 0): CatalogPiece => ({ name: again ? `${name}+${again}` : name, file, label, kind: 'thing', size: [side, side, side], picture: name, repeat: again > 0 });
    return [piece(large![0], 'Sofa 1', 2), piece(small![0], 'Lamp 1', 0.5), piece(small![0], 'Lamp 2', 0.5, 1), piece(small![0], 'Lamp 3', 0.5, 2)];
}
const [SOFA, LAMP] = furniture(SOLD).map(({ picture }) => `${SOLD}/${picture}`);
const [WALL, FLOOR] = [WARE_ROOM_TABLE.walls[0], WARE_ROOM_TABLE.floors[0]];
/** A sofa and three lamps. */
const ALL = 2_400 + 3 * 260;

const check = vi.fn<(request: WaresPurchaseCheckRequest) => Promise<WaresCheckResult>>();
const confirm = vi.fn(async (_data: ConfirmData) => true);
beforeEach(() => { check.mockReset().mockResolvedValue('ok'); confirm.mockReset().mockResolvedValue(true); });
afterEach(() => { TestBed.resetTestingModule(); document.body.innerHTML = ''; });

async function mount({ money = 10_000, owned = {}, file = SOLD }: { money?: number; owned?: Record<string, number>; file?: number } = {}) {
    const save = homeSave({ money, placed: [{ ...emptyPackHome(), owned }] });
    const day = signal(DAY);
    const data: WaresRoomListData = { room: waresRoom(file)!, name: 'Kitchen 2', catalog: [...furniture(SOLD), ...furniture(LATER)], looks: [{ kind: 'Wall', id: WALL, name: 'Wall 5' }, { kind: 'Floor', id: FLOOR, name: 'Floor 6' }] };
    TestBed.configureTestingModule({
        providers: [
            { provide: DIALOG_DATA, useValue: data },
            { provide: DialogRef, useValue: { close: vi.fn() } },
            { provide: SaveService, useValue: save },
            { provide: SyncService, useValue: { markDirty: vi.fn() } },
            { provide: HomeService, useValue: { markDirty: vi.fn() } },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
            { provide: ServerClock, useValue: { gameDay: day, now: () => new Date(`${day()}T12:00:00Z`), ensureSynced: async () => undefined } },
            { provide: WaresStockService, useValue: { check } },
            { provide: DialogService, useValue: { confirm } },
            { provide: TranslationService, useValue: enTranslation() },
        ],
    });
    await TestBed.inject(PackHomeService).load();
    const root = TestBed.createComponent(WaresRoomListDialogComponent).nativeElement as HTMLElement;
    document.body.appendChild(root);
    const settle = async (): Promise<void> => {
        for (let i = 0; i < 3; i++) {
            await TestBed.inject(ApplicationRef).whenStable();
            await new Promise(resolve => setTimeout(resolve, 0));
        }
    };
    await settle();
    const text = (id: string): string => root.querySelector(`[data-testid="room-list-${id}"]`)!.textContent!.replace(/\s+/g, ' ').trim();
    const click = async (selector: string): Promise<void> => {
        root.querySelector<HTMLElement>(selector)!.click();
        await settle();
    };
    const row = (ware: string): HTMLElement => root.querySelector<HTMLElement>(`[data-ware="${ware}"]`)!;
    const box = (ware: string) => row(ware).querySelector<HTMLInputElement>('input[type=checkbox]');
    const count = (ware: string): number => Number(row(ware).querySelector('[role="spinbutton"]')!.getAttribute('aria-valuenow'));
    const press = (id: string) => click(`[data-testid="room-list-${id}"]`);
    const step = (ware: string, way: 'increase' | 'decrease') => click(`[data-ware="${ware}"] .lib-game-stepper__step--${way}`);
    const canBuy = (): boolean => !root.querySelector('[data-testid="room-list-buy"]')!.hasAttribute('aria-disabled');
    const kept = (): Record<string, number> => (save.state.placed[0] as { owned: Record<string, number> }).owned;
    return { root, save, day, settle, text, click, row, box, count, press, step, canBuy, kept };
}

describe('the list of a room\'s furniture', () => {
    it('has a line for each kind with how many stand there, its price and how many are owned; what is missing is on it', async () => {
        const { row, box, count, text, canBuy } = await mount({ owned: { [LAMP]: 1 } });
        expect(row(LAMP).textContent).toContain('Lamp 1');
        expect(row(LAMP).textContent).toContain('3 in this room · 260 Poké each · You own 1');
        expect([count(SOFA), count(LAMP)]).toEqual([1, 2]);
        // Theirs to add.
        expect([box(`Wall/${WALL}`)!.checked, box(`Floor/${FLOOR}`)!.checked]).toEqual([false, false]);
        expect(text('total')).toBe(`Total: ${(2_400 + 2 * 260).toLocaleString('en')} Poké`);
        expect(text('money')).toBe('You have 10,000 Poké');
        expect(text('left')).toBe('Left after this: 7,080 Poké');
        expect(canBuy()).toBe(true);
    });

    it('leaves off what the player has enough of, and puts a set more on when asked', async () => {
        const { box, count, click, text, canBuy } = await mount({ owned: { [LAMP]: 3, [SOFA]: 1 } });
        expect([box(SOFA)!.checked, box(LAMP)!.checked]).toEqual([false, false]);
        expect(text('buy')).toBe('Nothing chosen');
        expect(canBuy()).toBe(false);
        await click(`[data-ware="${LAMP}"] input`);
        expect(count(LAMP)).toBe(3);
        expect(canBuy()).toBe(true);
    });

    it('takes a line off, changes its number, and has all or none of them', async () => {
        const { box, count, click, press, step, text } = await mount();
        await click(`[data-ware="${SOFA}"] input`);
        expect(text('total')).toBe('Total: 780 Poké');
        await step(LAMP, 'decrease');
        await step(LAMP, 'decrease');
        expect(text('total')).toBe('Total: 260 Poké');
        await step(LAMP, 'decrease');
        expect(box(LAMP)!.checked).toBe(false);
        await step(LAMP, 'increase');
        expect(box(LAMP)!.checked).toBe(true);
        await press('all');
        // The number that was chosen stays.
        expect([count(SOFA), count(LAMP), box(`Wall/${WALL}`)!.checked]).toEqual([1, 1, true]);
        expect(text('total')).toBe('Total: 3,260 Poké');
        await press('none');
        expect(text('total')).toBe('Total: 0 Poké');
    });

    it('buys all of it in one purchase, once however often it is pressed', async () => {
        const { save, root, settle, kept, text, count, canBuy } = await mount();
        const buying = vi.spyOn(save, 'buyHomeWares');
        const buy = root.querySelector<HTMLElement>('[data-testid="room-list-buy"]')!;
        buy.click();
        buy.click();
        await settle();
        buy.click();
        await vi.waitFor(() => expect(text('notice')).toBe('Bought: 4. It is all waiting at home.'));
        await settle();
        buy.click();
        await settle();
        expect(buying).toHaveBeenCalledOnce();
        expect(check).toHaveBeenCalledOnce();
        expect(save.state.money).toBe(10_000 - ALL);
        expect(kept()).toEqual({ [SOFA]: 1, [LAMP]: 3 });
        // Nothing is on the list to be bought again.
        expect([count(SOFA), count(LAMP), canBuy()]).toEqual([0, 0, false]);
        expect(text('money')).toBe('You have 6,820 Poké');
    });

    it('asks before it pays for several, with how many and for how much, and pays nothing on No', async () => {
        const { save, press, click, count } = await mount();
        confirm.mockResolvedValueOnce(false);
        await press('buy');
        expect(confirm).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ body: `Buy 4 items for ${ALL.toLocaleString('en')} Poké?`, confirmLabel: 'Buy', defaultTo: 'cancel' }));
        expect(check).not.toHaveBeenCalled();
        expect([save.state.money, count(LAMP)]).toEqual([10_000, 3]);
        await click(`[data-ware="${SOFA}"] input`);
        confirm.mockResolvedValueOnce(false);
        await press('buy');
        expect(confirm.mock.lastCall![0].body).toBe('Buy Lamp 1 ×3 for 780 Poké?');
    });

    it('buys a wall and a floor once', async () => {
        const { save, click, press, row, box, text, kept } = await mount();
        await press('none');
        await click(`[data-ware="Wall/${WALL}"] input`);
        expect(row(`Wall/${WALL}`).querySelector('lib-game-stepper')).toBeNull();
        await press('buy');
        await vi.waitFor(() => expect(text('notice')).toContain('Bought: 1'));
        // One thing for one press is not asked about.
        expect(confirm).not.toHaveBeenCalled();
        expect(kept()).toEqual({ [`Wall/${WALL}`]: 1 });
        expect(save.state.money).toBe(9_700);
        expect(box(`Wall/${WALL}`)).toBeNull();
        expect(row(`Wall/${WALL}`).textContent).toContain('You own this one already');
    });

    it('says on the button how much is missing, and buys once enough is taken off', async () => {
        const { save, press, click, text, canBuy, kept } = await mount({ money: ALL - 1 });
        expect(text('buy')).toBe('You need 1 more Poké.');
        expect(text('left')).toBe('Left after this: -1 Poké');
        await press('buy');
        expect(save.state.money).toBe(ALL - 1);
        expect(check).not.toHaveBeenCalled();
        await click(`[data-ware="${SOFA}"] input`);
        expect(canBuy()).toBe(true);
        await press('buy');
        await vi.waitFor(() => expect(kept()).toEqual({ [LAMP]: 3 }));
    });

    it('closes its lines when the day ends with the list open, and sells nothing of them', async () => {
        const { save, day, settle, row, box, text, press, canBuy } = await mount();
        day.set(NEXT);
        await settle();
        expect(text('notice')).toContain('stock just changed');
        expect(box(SOFA)).toBeNull();
        expect(row(SOFA).textContent).toMatch(/Not for sale today\. Back/);
        expect(text('total')).toBe('Total: 0 Poké');
        expect(canBuy()).toBe(false);
        await press('buy');
        expect(save.state.money).toBe(10_000);
    });

    it('sells nothing when the day ends while the server is asked', async () => {
        const { save, day, settle, press, text, kept } = await mount();
        let answer: (said: WaresCheckResult) => void = () => undefined;
        check.mockImplementation(() => new Promise(resolve => { answer = resolve; }));
        await press('buy');
        await vi.waitFor(() => expect(check).toHaveBeenCalledOnce());
        day.set(NEXT);
        answer('ok');
        await settle();
        expect(text('notice')).toContain('stock just changed');
        expect(save.state.money).toBe(10_000);
        expect(kept()).toEqual({});
    });

    it.each([['stale-day', 'stock just changed'], ['unreachable', 'nothing was paid']] as const)('takes nothing when the server says %s, and may be tried again', async (verdict, words) => {
        check.mockResolvedValue(verdict);
        const { save, press, text, canBuy, count } = await mount();
        await press('buy');
        await vi.waitFor(() => expect(text('notice')).toContain(words));
        expect(save.state.money).toBe(10_000);
        expect([canBuy(), count(SOFA)]).toEqual([true, 1]);
    });

    it('sells nothing the server\'s list does not have, and says which', async () => {
        const { save, press, row, text } = await mount({ file: SOLD });
        const { rooms } = WARE_ROOM_TABLE;
        const [large] = rooms.find(({ file }) => file === SOLD)!.wares.large as string[];
        const find = vi.spyOn(rooms, 'find').mockReturnValue({ file: SOLD, kind: 'x', wares: { small: [LAMP.split('/')[1]] } });
        try {
            await press('buy');
            await vi.waitFor(() => expect(text('notice')).toContain('stock just changed'));
        } finally {
            find.mockRestore();
        }
        expect(check).not.toHaveBeenCalled();
        expect(save.state.money).toBe(10_000);
        expect(row(`${SOLD}/${large}`).textContent).toContain('Not for sale today.');
        expect(text('total')).toBe('Total: 780 Poké');
    });

    it('does not charge again for what another tab bought, and lists only what is still missing', async () => {
        const { save, press, text, count, kept } = await mount();
        save.state.placed = [{ ...emptyPackHome(), owned: { [LAMP]: 2 } }];
        await press('buy');
        await vi.waitFor(() => expect(text('notice')).toContain('stock just changed'));
        expect(save.state.money).toBe(10_000);
        expect([count(SOFA), count(LAMP)]).toEqual([1, 1]);
        await press('buy');
        await vi.waitFor(() => expect(kept()).toEqual({ [SOFA]: 1, [LAMP]: 3 }));
    });

    it('says which lines a full home has no space for before anything is paid', async () => {
        const owned = Object.fromEntries(Array.from({ length: 1_999 }, (_, index) => [`1/${index}`, 1]));
        const { save, press, click, row, text, canBuy } = await mount({ owned });
        expect(row(SOFA).textContent).not.toContain('No space');
        expect(row(LAMP).textContent).toContain('No space for it. A home keeps 2,000 kinds of furniture.');
        expect(text('buy')).toBe('Take off what has no space: 1');
        await press('buy');
        expect(save.state.money).toBe(10_000);
        await click(`[data-ware="${LAMP}"] input`);
        expect(canBuy()).toBe(true);
    });

    it('opens in a showroom too: says when the room is sold, sells its wall, and tracks it', async () => {
        const { root, press, row, box, text, canBuy } = await mount({ file: LATER });
        expect(text('later')).toContain('Nothing here is for sale until its room comes to the shop');
        for (const { picture } of furniture(LATER)) {
            expect(box(`${LATER}/${picture}`)).toBeNull();
            expect(row(`${LATER}/${picture}`).textContent).toMatch(/Not for sale today\. Back/);
        }
        expect(canBuy()).toBe(false);
        await press('all');
        expect(text('total')).toBe('Total: 600 Poké');
        await press('track');
        expect(root.querySelector('[data-testid="room-list-track"]')!.getAttribute('aria-pressed')).toBe('true');
    });
});
