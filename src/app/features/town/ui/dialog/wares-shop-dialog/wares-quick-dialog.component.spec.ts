import { DialogRef } from '@angular/cdk/dialog';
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
import { SaveService } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { isCraftOnly } from '../../../../../shared/config/craft-recipes.config';
import { prizeWallOf } from '../../../../../shared/config/pack-prizes.config';
import { HomeService } from '../../../../home/services/home.service';
import { ROLLED_ROOMS } from '../../../../home/view-3d/rooms/pack-room-wares';
import { WaresStockService, type WaresCheckResult } from '../../../services/wares-stock.service';
import { WaresQuickDialogComponent } from './wares-quick-dialog.component';
import { WaresSale } from './wares-sale';

const DAY = '2026-12-22';
const NEXT = '2026-12-23';
/** What the server has for sale on a day, with its prices. */
const soldOn = (day: string) => {
    const files = wareRoomsForDayKey(ROLLED_ROOMS, day);
    return WARE_ROOM_TABLE.rooms.filter(({ file }) => files.includes(file)).flatMap(({ file, wares }) =>
        Object.entries(wares).flatMap(([band, names]) => names.map(name => ({ id: `${file}/${name}`, price: BALANCE.furniturePriceBand[band as keyof typeof wares].buy }))))
        .filter(({ id }) => !prizeWallOf(id) && !isCraftOnly(id));
};
const LARGE = BALANCE.furniturePriceBand.large.buy;
const SOFA = soldOn(DAY).find(({ price }) => price === LARGE)!;

const check = vi.fn<(request: WaresPurchaseCheckRequest) => Promise<WaresCheckResult>>();
const fetched = vi.fn(async () => { throw new Error('no file is asked for'); });
beforeEach(() => {
    check.mockReset().mockResolvedValue('ok');
    fetched.mockClear();
    vi.stubGlobal('fetch', fetched);
});
afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
});

async function mount(money = LARGE) {
    const save = homeSave({ money });
    const day = signal(DAY);
    const ensureSynced = vi.fn(async () => undefined);
    TestBed.configureTestingModule({
        providers: [
            { provide: DialogRef, useValue: { close: vi.fn(), config: {} } },
            { provide: SaveService, useValue: save },
            { provide: SyncService, useValue: { markDirty: vi.fn() } },
            { provide: HomeService, useValue: { markDirty: vi.fn() } },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
            { provide: ServerClock, useValue: { gameDay: day, now: () => new Date(`${day()}T12:00:00Z`), ensureSynced } },
            { provide: WaresStockService, useValue: { check } },
            { provide: TranslationService, useValue: enTranslation() },
        ],
    });
    const root = TestBed.createComponent(WaresQuickDialogComponent).nativeElement as HTMLElement;
    document.body.appendChild(root);
    const settle = async (): Promise<void> => {
        for (let i = 0; i < 3; i++) {
            await TestBed.inject(ApplicationRef).whenStable();
            await new Promise(resolve => setTimeout(resolve, 0));
        }
    };
    await vi.waitFor(() => { TestBed.tick(); expect(root.querySelector('[data-testid="quick-state"]')?.textContent).not.toBe('Loading…'); });
    await settle();
    const buy = (ware: string): HTMLButtonElement => root.querySelector<HTMLButtonElement>(`[data-ware="${ware}"] button`)!;
    const press = async (button: HTMLElement): Promise<void> => {
        button.click();
        await settle();
    };
    const listed = (): string[] => [...root.querySelectorAll('[data-ware]')].map(row => row.getAttribute('data-ware')!).sort();
    const text = (id: string): string => root.querySelector(`[data-testid="quick-${id}"]`)?.textContent?.trim() ?? '';
    return { root, save, day, ensureSynced, settle, buy, press, listed, text };
}

describe('the quick shop', () => {
    it('lists all that is for sale today, at the server\'s prices, with no file of the packs asked for', async () => {
        const { root, listed, buy } = await mount();
        expect(listed()).toEqual(soldOn(DAY).map(({ id }) => id).sort());
        expect(buy(SOFA.id).getAttribute('aria-label')).toContain(`for ${LARGE.toLocaleString('en')} Poké`);
        expect(fetched).not.toHaveBeenCalled();
        expect(root.querySelector('app-room-view')).toBeNull();
        // The window has the name, the way out and the last word; the list is only its rows.
        expect(root.querySelector('h2')!.textContent).toBe('Quick shop');
        expect(root.querySelectorAll('[data-testid^="plain-"]')).toHaveLength(0);
    });

    it('sells by the shop\'s own sale: the server is asked first, it is paid once, and then it is owned', async () => {
        const { root, save, buy, press, text } = await mount();
        const button = buy(SOFA.id);
        button.click();
        await press(button);
        expect(check.mock.calls).toEqual([[{ dayKey: DAY, itemKey: SOFA.id, qty: 1, buyPrice: LARGE }]]);
        expect(save.state.money).toBe(0);
        expect(save.state.placed).toEqual([expect.objectContaining({ owned: { [SOFA.id]: 1 } })]);
        expect(text('notice')).toContain('is yours');
        expect(text('purse')).toBe('You have 0 Poké');
        expect(root.querySelector(`[data-ware="${SOFA.id}"]`)!.textContent).toContain('You own 1');
        // Nothing left to pay with: said on the row, and a press buys nothing.
        expect(button.getAttribute('aria-disabled')).toBe('true');
        await press(button);
        expect(check).toHaveBeenCalledOnce();
    });

    it.each([
        ['stale-day', 'stock just changed'],
        ['not-in-stock', 'Nothing was paid'],
        ['unreachable', 'Nothing was paid'],
    ] as const)('takes nothing when the server says %s, and says so', async (verdict, words) => {
        check.mockResolvedValue(verdict);
        const { root, save, buy, press, text } = await mount();
        await press(buy(SOFA.id));
        expect(save.state).toEqual({ money: LARGE, placed: [] });
        expect(text('notice')).toContain(words);
        expect(root.querySelector('[data-testid="quick-notice"]')!.classList).toContain('failed');
        expect(buy(SOFA.id).getAttribute('aria-disabled')).toBeNull();
    });

    it('has the next day\'s furniture once the day changes', async () => {
        const { day, settle, listed } = await mount();
        day.set(NEXT);
        await settle();
        expect(listed()).toEqual(soldOn(NEXT).map(({ id }) => id).sort());
    });

    it('says that the list did not come, and brings it when asked again', async () => {
        const read = vi.spyOn(WaresSale.prototype, 'readNames').mockResolvedValueOnce(false);
        const { root, press, text, listed } = await mount();
        expect(text('state')).toBe('This did not load.');
        await press(root.querySelector<HTMLElement>('[data-testid="quick-retry"]')!);
        await vi.waitFor(() => { TestBed.tick(); expect(listed().length).toBeGreaterThan(0); });
        expect(read).toHaveBeenCalledTimes(2);
        expect(root.querySelector('[data-testid="quick-retry"]')).toBeNull();
    });
});
