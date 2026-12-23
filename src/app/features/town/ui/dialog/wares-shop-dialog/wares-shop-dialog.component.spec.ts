import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { enTranslation } from '../../../../../../testing/fakes/translation';
import { AssetService } from '../../../../../core/services/asset.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { GraphicsSettingsService } from '../../../../../core/services/graphics/graphics-settings.service';
import { UiSettingsService } from '../../../../../core/services/ui-settings/ui-settings.service';
import { DECOR_IDLE, type CatalogPiece } from '../../../../home/view-3d/rooms/pack-room-decor';
import type { PackRoomStageDeps } from '../../../../home/view-3d/rooms/pack-room-stage';
import { SHOP_FLOORS, WARES_ROOMS, waresRoom } from '../../../../home/view-3d/rooms/pack-room-wares';
import { planOf, type PackRoomSet } from '../../../../home/view-3d/rooms/pack-room';
import { homeSave } from '../../../../../../testing/fakes/home-save';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { WaresTodayService } from '../../../../home/services/wares-today.service';
import { warePrice } from '../../../../home/view-3d/rooms/pack-room-wares';
import { RoomSyncService } from '../../../../home/services/room-sync.service';
import { usePacks } from '../../../../../shared/config/pack-assets';
import { HOME_LOOKS_LOADER, PACK_ROOM_CATALOG_LOADER, PACK_ROOM_STAGE_LOADER } from '../../../../home/ui/rooms/room-view/room-view.component';
import { WaresShopDialogComponent } from './wares-shop-dialog.component';

afterEach(() => {
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
    localStorage.clear();
    usePacks(false);
});

const FIRST = WARES_ROOMS[0].parts[0].file;
const OTHER = 201;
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
            { provide: SaveService, useValue: save },
            { provide: SyncService, useValue: { markDirty: vi.fn() } },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
            { provide: RoomSyncService, useValue: { attach } },
            { provide: AssetService, useValue: { getAssetUrl: (path: string) => path } },
            { provide: GraphicsSettingsService, useValue: { device: vi.fn(), settings: vi.fn(), limits: vi.fn(), cover: () => () => undefined } },
            { provide: UiSettingsService, useValue: { reduceMotion: () => false } },
            { provide: DialogService, useValue: { walkFocus: vi.fn(), open } },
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
    const tab = async (name: string): Promise<void> => {
        [...root.querySelectorAll<HTMLElement>('[role="tab"]')].find(each => each.textContent?.includes(name))!.click();
        await settle();
    };
    return { shop, tab, open, root, stage, create, load, settle, click, text };
}

describe('the Sudowoodo Wares preview', () => {
    it('opens in the shop\'s hall to walk round, and flips on, to look at and never to change', async () => {
        const { root, stage, create, click } = await mount();
        expect(stage.setBrowsing).toHaveBeenCalledWith(true);
        expect(stage.setFollow).toHaveBeenLastCalledWith(true);
        expect(create.mock.calls[0][0].kept.read('room-1')).toBeNull();
        expect(stage.show).toHaveBeenLastCalledWith(SHOP_FLOORS[0]);
        await click('[data-testid="room-back"]');
        expect(stage.show).toHaveBeenLastCalledWith(WARES_ROOMS.at(-1));
        // A room alone is seen whole.
        expect(stage.setFollow).toHaveBeenLastCalledWith(false);
        await click('[data-testid="room-on"]');
        expect(root.querySelector('[data-testid="room-all"]')!.textContent).toContain('Shop: Living room 1');
    });

    it('has every room for sale on one of its floors, and only once', () => {
        const files = SHOP_FLOORS.flatMap(({ parts: [part] }) => Object.values(part.stock!));
        expect(files.sort((a, b) => a - b)).toEqual(WARES_ROOMS.map(({ parts: [part] }) => part.file).sort((a, b) => a - b));
        expect(new Set(SHOP_FLOORS.map(({ id }) => id)).size).toBe(SHOP_FLOORS.length);
    });

    it('puts a price on what is for sale, and on nothing else', async () => {
        const { stage } = await mount();
        const priceOf = stage.setPrices.mock.lastCall![0] as (file: number, name: string) => string | null;
        expect(priceOf(SOFA.file, SOFA.name)).toContain('Poké');
        expect(priceOf(BUOY.file, BUOY.name)).toBeNull();
    });

    it('lists the pieces of the room the buyer walks into', async () => {
        const { root, create, settle, tab } = await mount();
        await tab('This room');
        const listed = () => [...root.querySelectorAll('[data-piece]')].map(each => each.getAttribute('data-piece'));
        const stock = Object.entries(SHOP_FLOORS[0].parts[0].stock!);
        create.mock.calls[0][0].onRoom!(Number(stock.find(([, file]) => file === FIRST)![0]));
        await settle();
        expect(listed()).toEqual([SOFA.name]);
        create.mock.calls[0][0].onRoom!(Number(stock.find(([, file]) => file !== FIRST)![0]));
        await settle();
        expect(listed()).toEqual([]);
    });

    it('talks to Sudowoodo, who sells the emotes, by a press on them or the button', async () => {
        const { create, click, open } = await mount();
        create.mock.calls[0][0].onSpot({ kind: 'keeper' }, { x: 5, y: 5 }, false);
        await vi.waitFor(() => expect(open).toHaveBeenCalledWith(expect.anything(), { data: { kind: 'wares', tab: 'emotes' } }), 20_000);
        await click('[data-testid="wares-ask"]');
        await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(2), 20_000);
    }, 45_000);

    it('goes back to the floor it came from, by a row of its own', async () => {
        const { root, stage, click } = await mount();
        const back = '[data-testid="wares-back"]';
        expect(root.querySelector(back)).toBeNull();
        await click('[data-testid="room-on"]');
        const floor = stage.show.mock.lastCall as unknown as [PackRoomSet];
        await click('[data-testid="room-all"]');
        await click(`[data-room="${WARES_ROOMS[0].id}"]`);
        await click(back);
        expect(stage.show).toHaveBeenLastCalledWith(floor[0]);
        expect(root.querySelector(back)).toBeNull();
    });

    const choose = (create: Awaited<ReturnType<typeof mount>>['create']) =>
        create.mock.calls[0][0].onDecor({ ...DECOR_IDLE, chosen: 'Sofa', piece: { id: 'x', file: SOFA.file, name: SOFA.name } });

    it('sells what is for sale today: paid once however often it is pressed, and then it is owned', async () => {
        const save = homeSave({ money: warePrice(SOFA) * 2 });
        const { root, create, settle, text } = await mount(true, save);
        vi.spyOn(TestBed.inject(WaresTodayService), 'whyNot').mockReturnValue(null);
        choose(create);
        await settle();
        const buy = root.querySelector<HTMLElement>('[data-testid="wares-buy"]')!;
        expect(buy.getAttribute('aria-disabled')).toBeNull();
        buy.click();
        buy.click();
        await settle();
        expect(save.state.money).toBe(warePrice(SOFA));
        expect(save.state.placed).toEqual([expect.objectContaining({ owned: { [`${SOFA.file}/${SOFA.picture}`]: 1 } })]);
        expect(text('wares-notice')).toContain('Sofa 1 is yours');
        expect(text('wares-card')).toContain('You own 1');
    });

    it('sells nothing to a player who is short, and says by how much', async () => {
        const save = homeSave({ money: warePrice(SOFA) - 1 });
        const { root, create, settle } = await mount(true, save);
        vi.spyOn(TestBed.inject(WaresTodayService), 'whyNot').mockReturnValue(null);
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

    it('says why a piece cannot be bought', async () => {
        const { root, create, settle } = await mount();
        vi.spyOn(TestBed.inject(WaresTodayService), 'whyNot').mockReturnValue('Not for sale today. Back tomorrow.');
        create.mock.calls[0][0].onDecor({ ...DECOR_IDLE, chosen: 'Sofa', piece: { id: 'x', file: SOFA.file, name: SOFA.name } });
        await settle();
        const buy = root.querySelector<HTMLElement>('[data-testid="wares-buy"]')!;
        expect(buy.getAttribute('aria-disabled')).toBe('true');
        buy.dispatchEvent(new Event('focusin'));
        buy.dispatchEvent(new Event('focus'));
        await settle();
        expect(document.querySelector('lib-tooltip-content')?.textContent).toBe('Not for sale today. Back tomorrow.');
    });

    it('tries a wall and a floor on the room the buyer is in', async () => {
        const { stage, create, settle, tab, click, text } = await mount();
        create.mock.calls[0][0].onRoom!(3);
        await settle();
        await tab('All');
        await click('[data-testid="wares-looks"]');
        const third = () => planOf(stage.reshape.mock.lastCall![0])!.rooms.find(({ id }) => id === 3)!;
        await click('app-look-picker [data-look="4"]');
        expect(third().looks.back).toBe(4);
        expect(text('wares-card')).toContain('300 Poké');
        await click('app-look-picker [data-look="7"]');
        // The wall tried before stays.
        expect([third().floor, third().looks.back]).toEqual([7, 4]);
    });

    it('tells a chosen piece\'s name, price, set and size', async () => {
        const { create, settle, text } = await mount();
        expect(text('wares-card')).toContain('press anything');
        create.mock.calls[0][0].onDecor({ ...DECOR_IDLE, chosen: 'Sofa', piece: { id: 'x', file: SOFA.file, name: SOFA.name } });
        await settle();
        for (const part of ['Sofa 1', 'Poké', 'Living room', '2.6 × 0.9 × 0.9 m']) expect(text('wares-card')).toContain(part);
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
        const { root, stage, click, settle } = await mount();
        [...root.querySelectorAll<HTMLElement>('[role="tab"]')].find(each => each.textContent?.trim() === 'All')!.click();
        await settle();
        await click('[data-aisle="seats"]');
        expect([...root.querySelectorAll('[data-piece]')].map(each => each.getAttribute('data-piece')).sort()).toEqual([SOFA.name, COUCH.name].sort());
        await click(`[data-piece="${COUCH.name}"]`);
        expect(stage.showPiece).toHaveBeenLastCalledWith(OTHER, COUCH.name);
    });

    it('counts what the player tracks on its tab, and on the room it is in', async () => {
        const { root, create, settle, click } = await mount();
        const tab = (name: string) => [...root.querySelectorAll<HTMLElement>('[role="tab"]')].find(each => each.textContent?.includes(name))!;
        const count = (name: string) => tab(name).textContent!.replace(/\D/g, '');
        expect(count('Tracked')).toBe('');
        create.mock.calls[0][0].onDecor({ ...DECOR_IDLE, chosen: 'Sofa', piece: { id: 'x', file: SOFA.file, name: SOFA.name } });
        await settle();
        await click('[data-testid="piece-track"]');
        expect([count('Tracked'), count('This room')]).toEqual(['1', '1']);
        tab('Tracked').click();
        await settle();
        expect(root.querySelectorAll('[data-piece]')).toHaveLength(1);
        await click('[data-testid="piece-track"]');
        expect(count('Tracked')).toBe('');
        expect(root.textContent).toContain('Nothing tracked yet');
    });

    it('tracks a whole room, and says how much of it is for sale today', async () => {
        const { root, create, settle, click } = await mount();
        const tab = (name: string) => [...root.querySelectorAll<HTMLElement>('[role="tab"]')].find(each => each.textContent?.includes(name))!;
        await click('[data-testid="room-all"]');
        await click(`[data-room="${waresRoom(SOFA.file)!.id}"]`);
        tab('This room').click();
        await settle();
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
