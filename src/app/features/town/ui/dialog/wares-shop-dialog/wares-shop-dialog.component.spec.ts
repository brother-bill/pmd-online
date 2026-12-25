import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { wareRoomsForDayKey, type WaresPurchaseCheckRequest } from '@singularity/pmd-contracts';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { enTranslation } from '../../../../../../testing/fakes/translation';
import { AssetService } from '../../../../../core/services/asset.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { GraphicsSettingsService } from '../../../../../core/services/graphics/graphics-settings.service';
import { UiSettingsService } from '../../../../../core/services/ui-settings/ui-settings.service';
import { DECOR_IDLE, type CatalogPiece } from '../../../../home/view-3d/rooms/pack-room-decor';
import type { PackRoomStageDeps } from '../../../../home/view-3d/rooms/pack-room-stage';
import { ROLLED_ROOMS, WARES_ROOMS, waresRoom } from '../../../../home/view-3d/rooms/pack-room-wares';
import { planOf, type PackRoomSet } from '../../../../home/view-3d/rooms/pack-room';
import { homeSave } from '../../../../../../testing/fakes/home-save';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { ServerClock } from '../../../../../core/services/clock/server-clock.service';
import { warePrice } from '../../../../home/view-3d/rooms/pack-room-wares';
import { HomeService } from '../../../../home/services/home.service';
import { RoomSyncService } from '../../../../home/services/room-sync.service';
import { usePacks } from '../../../../../shared/config/pack-assets';
// Built before a test turns the packs on: the table keeps what it was built with, for every spec of the worker.
import '../../../../../shared/config/model-registry';
import { HOME_LOOKS_LOADER, PACK_ROOM_CATALOG_LOADER, PACK_ROOM_STAGE_LOADER } from '../../../../home/ui/rooms/room-view/room-view.component';
import { WaresStockService, type WaresCheckResult } from '../../../services/wares-stock.service';
import { WaresShopDialogComponent } from './wares-shop-dialog.component';

/** The server's word on a sale. */
const check = vi.fn<(request: WaresPurchaseCheckRequest) => Promise<WaresCheckResult>>();
beforeEach(() => { check.mockReset().mockResolvedValue('ok'); });

afterEach(() => {
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
    localStorage.clear();
    usePacks(false);
});

const DAY = '2026-12-22';
/** The rooms in the shop that day; the sofa's is one, the couch's is not. */
const SOLD = wareRoomsForDayKey(ROLLED_ROOMS, DAY);
const FIRST = SOLD[0];
const OTHER = ROLLED_ROOMS.map(({ file }) => file).find(file => !SOLD.includes(file) && file !== WARES_ROOMS[0].parts[0].file)!;
const SHOP = `shop-${SOLD.join('-')}`;
const SOFA: CatalogPiece = { name: 'RA_Sofa_1', file: FIRST, label: 'Sofa 1', kind: 'sofa', size: [2.6, 0.9, 0.9], picture: 'RA_Sofa_1', repeat: false };
const COUCH: CatalogPiece = { name: 'RB_Couch_1', file: OTHER, label: 'Couch 1', kind: 'couch', size: [2.7, 1.4, 0.8], picture: 'RB_Couch_1', repeat: false };
const BUOY: CatalogPiece = { ...COUCH, name: 'R1001_Couch_1', file: 1001, picture: 'R1001_Couch_1' };

const attach = vi.fn((_stage: unknown) => () => undefined);

async function mount(allowed = true, save = homeSave()) {
    usePacks(allowed);
    const stage = { show: vi.fn(async () => ({ kind: 'shown' })), resize: vi.fn(), dispose: vi.fn(), setBrowsing: vi.fn(), setBodies: vi.fn(), showPiece: vi.fn(() => true), setPrices: vi.fn(), setFollow: vi.fn(), setTime: vi.fn(), actionOf: vi.fn(() => null), usePiece: vi.fn(), choosePiece: vi.fn(), reshape: vi.fn(async (_set: PackRoomSet) => true) };
    const create = vi.fn((_deps: PackRoomStageDeps) => stage);
    const load = vi.fn(async () => create);
    const open = vi.fn();
    TestBed.configureTestingModule({
        imports: [WaresShopDialogComponent],
        providers: [
            { provide: PACK_ROOM_STAGE_LOADER, useValue: load },
            { provide: PACK_ROOM_CATALOG_LOADER, useValue: async () => [SOFA, COUCH, BUOY] },
            { provide: HOME_LOOKS_LOADER, useValue: async () => ({ walls: [{ file: 4, kind: 'paint' }], floors: [{ file: 7, kind: 'wood' }], windows: [] }) },
            { provide: ServerClock, useValue: { gameDay: () => DAY, now: () => new Date(`${DAY}T12:00:00Z`), ensureSynced: async () => undefined } },
            { provide: SaveService, useValue: save },
            { provide: WaresStockService, useValue: { check } },
            { provide: SyncService, useValue: { markDirty: vi.fn() } },
            { provide: HomeService, useValue: { markDirty: vi.fn() } },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
            { provide: RoomSyncService, useValue: { attach } },
            { provide: AssetService, useValue: { getAssetUrl: (path: string) => path } },
            { provide: GraphicsSettingsService, useValue: { device: vi.fn(), settings: vi.fn(), limits: vi.fn(), cover: () => () => undefined } },
            { provide: UiSettingsService, useValue: { reduceMotion: () => false } },
            { provide: DialogService, useValue: { walkFocus: vi.fn(), open, claimInput: () => () => undefined } },
            { provide: TranslationService, useValue: enTranslation() },
        ],
    });
    const { componentInstance: shop, nativeElement } = TestBed.createComponent(WaresShopDialogComponent);
    const root = nativeElement as HTMLElement;
    document.body.appendChild(root);
    const settle = async (): Promise<void> => {
        for (let i = 0; i < 4; i++) {
            await TestBed.inject(ApplicationRef).whenStable();
            await new Promise(resolve => setTimeout(resolve, 0));
        }
    };
    await settle();
    const click = async (selector: string): Promise<void> => {
        root.querySelector<HTMLButtonElement>(selector)!.click();
        await settle();
    };
    const text = (id: string) => root.querySelector(`[data-testid="${id}"]`)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    const talk = (who: 'keeper' | 'helper'): Promise<void> => click(`[data-desk="${who}"]`);
    const tab = async (name: string): Promise<void> => {
        [...root.querySelectorAll<HTMLElement>('[role="tab"]')].find(each => each.textContent?.includes(name))!.click();
        await settle();
    };
    return { shop, talk, tab, open, root, stage, create, load, settle, click, text };
}

describe('the Sudowoodo Wares preview', () => {
    const shownRoom = (stage: { show: { mock: { lastCall?: unknown[] } } }) => (stage.show.mock.lastCall as [PackRoomSet])[0];
    const listed = (root: HTMLElement) => [...root.querySelectorAll('[data-piece]')].map(each => each.getAttribute('data-piece'));

    const choose = (create: Awaited<ReturnType<typeof mount>>['create']) =>
        create.mock.calls[0][0].onDecor({ ...DECOR_IDLE, chosen: 'Sofa', piece: { id: 'x', file: SOFA.file, name: SOFA.name } });

    it('opens in today\'s shop to walk round, and changes nothing in it', async () => {
        const { stage, create, root } = await mount();
        expect(stage.setBrowsing).toHaveBeenCalledWith(true);
        expect(stage.setFollow).toHaveBeenLastCalledWith(true);
        expect(create.mock.calls[0][0].kept.read('room-1')).toBeNull();
        expect(shownRoom(stage).id).toBe(SHOP);
        expect(Object.values(shownRoom(stage).parts[0].stock!)).toEqual(SOLD);
        // Nothing but the shop: no list, no card.
        expect(root.querySelector('.split')!.classList).toContain('shut');
        for (const none of ['app-room-switcher', 'app-ware-bar']) expect(root.querySelector(none)).toBeNull();
    });

    it('has today\'s list with Sudowoodo and the rest with Bonsly, and closes one step at a time', async () => {
        const { shop, root, create, stage, settle, text } = await mount();
        const press = async (who: 'keeper' | 'helper') => {
            create.mock.calls[0][0].onSpot({ kind: 'keeper', who }, { x: 5, y: 5 }, false);
            await settle();
        };
        const tabs = () => [...root.querySelectorAll('[role="tab"]')].map(each => each.textContent!.trim());
        await press('keeper');
        expect(text('wares-about')).toContain('All of this is for sale');
        expect(tabs()).toEqual([]);
        expect(document.activeElement).toBe(root.querySelector('[data-testid="wares-back"]'));
        expect(shop.mayClose()).toBe(false);
        await settle();
        expect(root.querySelector('.split')!.classList).toContain('shut');

        await press('helper');
        expect(tabs()).toEqual(['Showrooms', 'Tracked']);
        expect(shownRoom(stage)).toBe(WARES_ROOMS[0]);
        expect(shop.mayClose()).toBe(false);
        await settle();
        expect(shownRoom(stage).id).toBe(SHOP);

        // A piece taken up is put back first.
        choose(create);
        await settle();
        expect(root.querySelector('app-ware-bar.card')).not.toBeNull();
        expect(shop.mayClose()).toBe(false);
        expect(stage.choosePiece).toHaveBeenLastCalledWith(null);
        create.mock.calls[0][0].onDecor(DECOR_IDLE);
        await settle();
        expect(root.querySelector('app-ware-bar')).toBeNull();
        expect(shop.mayClose()).toBe(true);
    });

    it('shows the other rooms one by one, only to look at, and the shop again on its tab', async () => {
        const { root, stage, click, talk, text } = await mount();
        await talk('helper');
        expect(shownRoom(stage)).toBe(WARES_ROOMS[0]);
        // A room alone is seen whole.
        expect(stage.setFollow).toHaveBeenLastCalledWith(false);
        expect(text('wares-about')).toContain('Only to look at');
        await click('[data-testid="room-on"]');
        expect(shownRoom(stage)).toBe(WARES_ROOMS[1]);
        await click('[data-testid="wares-back"]');
        expect(shownRoom(stage).id).toBe(SHOP);
        // The rooms open where they were left.
        await talk('helper');
        expect(shownRoom(stage)).toBe(WARES_ROOMS[1]);
        expect(root.querySelector('[data-testid="wares-ask"]')).toBeNull();
    });

    it('puts a price tag on what can be bought today, and on nothing else', async () => {
        const { stage } = await mount();
        const priceOf = stage.setPrices.mock.lastCall![0] as (file: number, name: string) => string | null;
        expect(priceOf(SOFA.file, SOFA.name)).toContain('Poké');
        expect(priceOf(COUCH.file, COUCH.name)).toBeNull();
        expect(priceOf(BUOY.file, BUOY.name)).toBeNull();
    });

    it('lists what is for sale with its price, and the rest with when it is', async () => {
        const { root, talk, click } = await mount();
        await talk('keeper');
        expect(listed(root)).toEqual([SOFA.name]);
        expect(root.querySelector('[data-piece]')!.textContent).toContain(warePrice(SOFA).toLocaleString('en'));
        await click('[data-testid="wares-back"]');
        await talk('helper');
        await click('[data-aisle="all"]');
        const couch = root.querySelector(`[data-piece="${COUCH.name}"]`)!;
        expect(couch.textContent).toMatch(/In \d+ d/);
        expect(couch.classList).toContain('later');
        expect(root.querySelector(`[data-piece="${SOFA.name}"]`)!.classList).not.toContain('later');
    });

    it('says so when the shop has no such piece today, and looks in the showrooms', async () => {
        const { shop, root, settle, click, talk } = await mount();
        await talk('keeper');
        (shop as unknown as { search(query: string): void }).search('couch');
        await settle();
        expect(listed(root)).toEqual([]);
        await click('[data-testid="wares-elsewhere"]');
        expect(listed(root)).toEqual([COUCH.name]);
    });

    it('has the emotes with Sudowoodo', async () => {
        const { talk, click, open } = await mount();
        await talk('keeper');
        await click('[data-testid="wares-ask"]');
        await vi.waitFor(() => expect(open).toHaveBeenCalledWith(expect.anything(), { data: { kind: 'wares', tab: 'emotes' } }), 20_000);
    }, 45_000);

    it('sells what is for sale today: paid once however often it is pressed, and then it is owned', async () => {
        const save = homeSave({ money: warePrice(SOFA) * 2 });
        const { root, create, settle, text } = await mount(true, save);
        choose(create);
        await settle();
        const buy = root.querySelector<HTMLElement>('[data-testid="wares-buy"]')!;
        expect(buy.getAttribute('aria-disabled')).toBeNull();
        buy.click();
        buy.click();
        await settle();
        expect(save.state.money).toBe(warePrice(SOFA));
        expect(save.state.placed).toEqual([expect.objectContaining({ owned: { [`${SOFA.file}/${SOFA.picture}`]: 1 } })]);
        expect(text('wares-state')).toContain('Sofa 1 is yours');
        expect(root.querySelector('[data-testid="wares-state"]')!.className).toMatch(/\bsale\b/);
        expect(text('wares-card')).toContain('You own 1');
        expect(check.mock.calls).toEqual([[{ dayKey: DAY, itemKey: `${SOFA.file}/${SOFA.picture}`, qty: 1, buyPrice: warePrice(SOFA) }]]);
    });

    it.each([
        ['stale-day', 'stock just changed'],
        ['not-in-stock', 'Nothing was paid'],
        ['unreachable', 'Nothing was paid'],
    ] as const)('takes nothing when the server says %s, and says so', async (verdict, words) => {
        check.mockResolvedValue(verdict);
        const save = homeSave({ money: warePrice(SOFA) });
        const { root, create, settle, text } = await mount(true, save);
        choose(create);
        await settle();
        root.querySelector<HTMLElement>('[data-testid="wares-buy"]')!.click();
        await settle();
        expect(save.state).toEqual({ money: warePrice(SOFA), placed: [] });
        expect(text('wares-state')).toContain(words);
        expect(root.querySelector('[data-testid="wares-state"]')!.className).toMatch(/\bfailed\b/);
        // Free to try again.
        expect(root.querySelector('[data-testid="wares-buy"]')!.getAttribute('aria-disabled')).toBeNull();
    });

    it('sells nothing to a player who is short, and says by how much', async () => {
        const save = homeSave({ money: warePrice(SOFA) - 1 });
        const { root, create, settle } = await mount(true, save);
        choose(create);
        await settle();
        root.querySelector<HTMLElement>('[data-testid="wares-buy"]')!.click();
        await settle();
        expect(root.querySelector('[data-testid="wares-buy"]')!.getAttribute('aria-disabled')).toBe('true');
        expect(save.state).toEqual({ money: warePrice(SOFA) - 1, placed: [] });
    });

    it('sells a wall once, for every room', async () => {
        const save = homeSave({ money: BALANCE.wallpaperPrice * 3 });
        const { shop, root, settle } = await mount(true, save);
        (shop as unknown as { tried: { set(tried: object): void } }).tried.set({ kind: 'Wall', id: 4 });
        await settle();
        for (let i = 0; i < 2; i++) {
            root.querySelector<HTMLElement>('[data-testid="wares-buy"]')!.click();
            await settle();
        }
        expect(save.state.money).toBe(BALANCE.wallpaperPrice * 2);
        expect(save.state.placed).toEqual([expect.objectContaining({ owned: { 'Wall/4': 1 } })]);
    });

    it('keeps Buy in its place whatever is chosen, and says in words why a piece cannot be bought', async () => {
        const { root, create, settle, text, talk } = await mount(true, homeSave({ money: 1_000_000 }));
        await talk('keeper');
        const buttons = () => [...root.querySelectorAll('[data-testid="wares-card"] button')].map(each => each.getAttribute('data-testid'));
        const before = buttons();
        const buy = root.querySelector<HTMLElement>('[data-testid="wares-buy"]')!;
        expect(buy.getAttribute('aria-disabled')).toBe('true');
        create.mock.calls[0][0].onDecor({ ...DECOR_IDLE, chosen: 'Couch', piece: { id: 'x', file: COUCH.file, name: COUCH.name } });
        await settle();
        expect(buttons()).toEqual(before);
        expect(buy.getAttribute('aria-disabled')).toBe('true');
        expect(text('wares-state')).toMatch(/Not for sale today\. Back/);
        choose(create);
        await settle();
        expect(buttons()).toEqual(before);
        expect(buy.getAttribute('aria-disabled')).toBeNull();
        expect(text('wares-state')).toBe('For sale today');
    });

    it('tries a wall and a floor on the room the buyer is in', async () => {
        const { stage, create, settle, click, text, talk } = await mount();
        await talk('keeper');
        create.mock.calls[0][0].onRoom!(3);
        await settle();
        await click('[data-aisle="looks"]');
        const third = () => planOf(stage.reshape.mock.lastCall![0])!.rooms.find(({ id }) => id === 3)!;
        await click('app-look-picker [data-look="4"]');
        expect(third().looks.back).toBe(4);
        expect(text('wares-card')).toContain('300 Poké');
        await click('app-look-picker [data-look="7"]');
        // The wall tried before stays.
        expect([third().floor, third().looks.back]).toEqual([7, 4]);
    });

    it('tells a chosen piece\'s name, price, set and size', async () => {
        const { create, settle, text, talk } = await mount();
        await talk('keeper');
        expect(text('wares-card')).toContain('Choose a piece');
        create.mock.calls[0][0].onDecor({ ...DECOR_IDLE, chosen: 'Sofa', piece: { id: 'x', file: SOFA.file, name: SOFA.name } });
        await settle();
        for (const part of ['Sofa 1', 'Poké', '2.6 × 0.9 × 0.9 m']) expect(text('wares-card')).toContain(part);
    });

    it('shows one like it in the room that one belongs to', async () => {
        const { root, stage, create, settle, click } = await mount();
        create.mock.calls[0][0].onDecor({ ...DECOR_IDLE, chosen: 'Sofa', piece: { id: 'x', file: SOFA.file, name: SOFA.name } });
        await settle();
        await click('[data-testid="wares-alike"]');
        // A pack that is only on show has nothing for sale.
        expect(root.querySelector(`[data-piece="${BUOY.name}"]`)).toBeNull();
        await click(`[data-piece="${COUCH.name}"]`);
        expect(stage.show).toHaveBeenLastCalledWith(waresRoom(OTHER));
        expect(stage.showPiece).toHaveBeenLastCalledWith(OTHER, COUCH.name);
    });

    it('lists its pieces by department, and nothing that is only on show', async () => {
        const { root, stage, click, talk } = await mount();
        await talk('helper');
        await click('[data-aisle="seats"]');
        expect([...root.querySelectorAll('[data-piece]')].map(each => each.getAttribute('data-piece')).sort()).toEqual([SOFA.name, COUCH.name].sort());
        await click(`[data-piece="${COUCH.name}"]`);
        expect(stage.showPiece).toHaveBeenLastCalledWith(OTHER, COUCH.name);
    });

    it('counts what the player tracks on its tab', async () => {
        const { root, create, settle, click, talk } = await mount();
        await talk('helper');
        const tab = (name: string) => [...root.querySelectorAll<HTMLElement>('[role="tab"]')].find(each => each.textContent?.includes(name))!;
        const count = (name: string) => tab(name).textContent!.replace(/\D/g, '');
        expect(count('Tracked')).toBe('');
        create.mock.calls[0][0].onDecor({ ...DECOR_IDLE, chosen: 'Sofa', piece: { id: 'x', file: SOFA.file, name: SOFA.name } });
        await settle();
        await click('[data-testid="piece-track"]');
        expect(count('Tracked')).toBe('1');
        tab('Tracked').click();
        await settle();
        expect(root.querySelectorAll('[data-piece]')).toHaveLength(1);
        await click('[data-testid="piece-track"]');
        expect(count('Tracked')).toBe('');
        expect(root.textContent).toContain('Nothing tracked yet');
    });

    it('tracks a whole room, and says how much of it is for sale today', async () => {
        const { root, create, settle, click, talk } = await mount();
        const tab = (name: string) => [...root.querySelectorAll<HTMLElement>('[role="tab"]')].find(each => each.textContent?.includes(name))!;
        await talk('helper');
        await click('[data-testid="room-all"]');
        await click(`[data-room="${waresRoom(SOFA.file)!.id}"]`);
        await click('[data-testid="wares-track-room"]');
        expect(root.querySelector('[data-testid="wares-track-room"]')!.getAttribute('aria-pressed')).toBe('true');
        create.mock.calls[0][0].onDecor({ ...DECOR_IDLE, chosen: 'Sofa', piece: { id: 'x', file: SOFA.file, name: SOFA.name } });
        await settle();
        expect(root.querySelector('[data-testid="wares-card"]')!.textContent).toContain('For your room:');
        tab('Tracked').click();
        await settle();
        expect(root.querySelector('[data-design]')!.textContent).toMatch(/\d+ of \d+ for sale today/);
        expect(root.querySelectorAll('[data-piece]').length).toBeGreaterThan(0);
    });

    it('behind a closed gate it loads nothing', async () => {
        const { load, text } = await mount(false);
        expect(text('wares-locked')).not.toBe('');
        expect(load).not.toHaveBeenCalled();
    });
});
