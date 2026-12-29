import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ApplicationRef, Injector, createComponent, signal, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { wareRoomsForDayKey, type WaresPurchaseCheckRequest } from '@singularity/pmd-contracts';
import { WARE_ROOM_TABLE } from '@singularity/pmd-contracts/ware-rooms';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { homeSave } from '../../../../../../testing/fakes/home-save';
import { enTranslation } from '../../../../../../testing/fakes/translation';
import { ServerClock } from '../../../../../core/services/clock/server-clock.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { isCraftOnly } from '../../../../../shared/config/craft-recipes.config';
import { prizeWallOf } from '../../../../../shared/config/pack-prizes.config';
import type { ShopStockEntry } from '../../../../../shared/config/shops/shop.config';
import { HOME_LOOKS_LOADER, PACK_ROOM_CATALOG_LOADER } from '../../../../home/services/pack-lists';
import { HomeService } from '../../../../home/services/home.service';
import { PIECE_PREVIEW_STAGE_LOADER } from '../../../../home/ui/rooms/piece-preview/piece-preview.component';
import type { CatalogPiece } from '../../../../home/view-3d/rooms/pack-room-decor';
import { ROLLED_ROOMS } from '../../../../home/view-3d/rooms/pack-room-wares';
import { WaresStockService, type WaresCheckResult } from '../../../services/wares-stock.service';
import { QuickWares, type QuickWare } from './quick-wares';
import { WaresCounter, type CounterSale } from './wares-counter';
import { WaresPreviewDialogComponent, type WaresPreviewData } from './wares-preview-dialog.component';
import { WaresQuickDialogComponent } from './wares-quick-dialog.component';
import { WaresSale } from './wares-sale';

const DAY = '2026-12-22';
const NEXT = '2026-12-23';
type Band = keyof typeof BALANCE.furniturePriceBand;
/** What the server has for sale in a day's rooms, with its prices. */
const roomsOn = (day: string) => wareRoomsForDayKey(ROLLED_ROOMS, day).map(file => ({
    file,
    wares: Object.entries(WARE_ROOM_TABLE.rooms.find(room => room.file === file)!.wares).flatMap(([band, names]) => names.map(name => ({ id: `${file}/${name}`, name, price: BALANCE.furniturePriceBand[band as Band].buy })))
        .filter(({ id }) => !prizeWallOf(id) && !isCraftOnly(id)),
}));
const [FIRST, SECOND] = roomsOn(DAY);
const [SOFA, LAMP] = FIRST.wares;

const check = vi.fn<(request: WaresPurchaseCheckRequest) => Promise<WaresCheckResult>>();
beforeEach(() => { check.mockReset().mockResolvedValue('ok'); });
afterEach(() => {
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
});

/** The counter as the shop sees it; its own shelves and tills are `kecleon-shop-dialog.component.spec.ts`'s. */
function fakeCounter() {
    const entry = (itemKey: string, buyPrice: number): ShopStockEntry => ({ itemKey, name: itemKey, qty: 1, buyPrice, sellPrice: 0 });
    const shelves = signal<Record<string, ShopStockEntry[]>>({ wardrobe: [entry('cap', 450)], emotes: [entry('wave', 300)], ground: [entry('terrain', 5_000)], plants: [entry('can', 400), entry('poppy', 50)] });
    const yes = async (_id: string): Promise<CounterSale> => ({ ok: true });
    return {
        state: signal('open'), carried: signal(new Map([['poppy', 2]])), speaker: signal(null), isOnline: true,
        sellable: signal([{ itemId: 'bed', qty: 3, stickyQty: 1, sellPrice: 100 }]), returnable: signal([{ itemId: 'stool', qty: 2, price: 80 }]),
        shelves,
        on: (shelf: string) => shelves()[shelf], isMany: ({ itemKey }: ShopStockEntry) => itemKey === 'poppy',
        nameOf: (id: string) => id[0].toUpperCase() + id.slice(1), wordsOn: (id: string) => `About ${id}`, empty: (key: string) => `No ${key}`,
        artOf: () => 'glyph', glyph: () => '*', bloom: () => null, camps: (id: string) => (id === 'terrain' ? [{ name: 'Forest', picture: '/forest.webp' }, { name: 'Cliff', picture: '/cliff.webp' }] : []),
        buyOne: vi.fn(yes), sellOne: vi.fn(yes), returnOne: vi.fn(yes), openWindow: vi.fn(async () => 'Moved!'), settle: vi.fn(), retry: vi.fn(async () => undefined),
    };
}

/** The sofa stands once in its room and the lamp three times. */
const CATALOG: CatalogPiece[] = [[SOFA, 2, 0], [LAMP, 0.5, 0], [LAMP, 0.5, 1], [LAMP, 0.5, 2]].map(([ware, side, again]) => {
    const { name } = ware as typeof SOFA;
    return { name: again ? `${name}+${String(again)}` : name, file: FIRST.file, label: name, kind: 'thing', size: [side as number, side as number, side as number], picture: name, repeat: !!again };
});

async function mount({ money = 100_000, catalog = CATALOG }: { money?: number; catalog?: CatalogPiece[] } = {}) {
    const save = homeSave({ money });
    const day = signal(DAY);
    const counter = fakeCounter();
    const over = new Subject<QuickWare | undefined>();
    const dialogs = { open: vi.fn((_component: Type<unknown>, _config: { data: WaresPreviewData }) => ({ closed: over })), confirm: vi.fn(async (_data: { title: string; body: string }, _config?: object) => true), walkFocus: vi.fn(), drivesInput: () => true };
    const loadStage = vi.fn(async (): Promise<never> => { throw new Error('no 3D here'); });
    TestBed.configureTestingModule({
        providers: [
            { provide: DialogRef, useValue: { close: vi.fn(), config: {} } },
            { provide: DialogService, useValue: dialogs },
            { provide: SaveService, useValue: save },
            { provide: SyncService, useValue: { markDirty: vi.fn() } },
            { provide: HomeService, useValue: { markDirty: vi.fn() } },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
            { provide: ServerClock, useValue: { gameDay: day, now: () => new Date(`${day()}T12:00:00Z`), ensureSynced: async () => undefined } },
            { provide: WaresStockService, useValue: { check } },
            { provide: TranslationService, useValue: enTranslation() },
            { provide: PACK_ROOM_CATALOG_LOADER, useValue: async () => catalog },
            { provide: HOME_LOOKS_LOADER, useValue: async () => ({ walls: [{ file: WARE_ROOM_TABLE.walls[0], kind: 'paint' }], floors: [{ file: WARE_ROOM_TABLE.floors[0], kind: 'wood' }], windows: [] }) },
            { provide: PIECE_PREVIEW_STAGE_LOADER, useValue: loadStage },
        ],
    });
    TestBed.overrideComponent(WaresQuickDialogComponent, { set: { providers: [WaresSale, QuickWares, { provide: WaresCounter, useValue: counter }] } });
    const root = TestBed.createComponent(WaresQuickDialogComponent).nativeElement as HTMLElement;
    document.body.appendChild(root);
    const settle = async (): Promise<void> => {
        for (let i = 0; i < 3; i++) {
            await TestBed.inject(ApplicationRef).whenStable();
            await new Promise(resolve => setTimeout(resolve, 0));
        }
    };
    await vi.waitFor(() => { TestBed.tick(); expect(root.querySelector('[data-testid="quick-note"]')?.textContent).not.toBe('Loading…'); });
    await settle();
    const click = async (selector: string): Promise<void> => {
        root.querySelector<HTMLElement>(selector)!.click();
        await settle();
    };
    const tab = async (name: string): Promise<void> => {
        [...root.querySelectorAll<HTMLElement>('[role="tab"]')].find(each => each.textContent!.includes(name))!.click();
        await settle();
    };
    const row = (id: string) => root.querySelector<HTMLElement>(`[data-ware="${id}"]`)!;
    const tick = (id: string) => click(`[data-ware="${id}"] input`);
    const more = (id: string) => click(`[data-ware="${id}"] .lib-game-stepper__step--increase`);
    const text = (id: string): string => root.querySelector(`[data-testid="quick-${id}"]`)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    const listed = (): string[] => [...root.querySelectorAll('[data-ware]')].map(each => each.getAttribute('data-ware')!).sort();
    return { root, save, day, counter, dialogs, over, loadStage, settle, click, tab, row, tick, more, text, listed, pay: () => click('[data-testid="quick-pay"]') };
}

const sorted = (wares: readonly { id: string }[]) => wares.map(({ id }) => id).sort();

describe('the quick shop', () => {
    it('has a shelf for everything the shop sells and buys', async () => {
        const { root } = await mount();
        expect([...root.querySelectorAll('[role="tab"]')].map(each => each.textContent!.trim())).toEqual(['Furniture', 'Outfits', 'Emotes', 'Ground', 'Seeds', 'Sell', 'Buy back']);
    });

    it('has today\'s furniture a room at a time at the server\'s prices, then the walls and floors, with a picture of each and no 3D', async () => {
        const { root, listed, click, row, loadStage, text } = await mount();
        expect([...root.querySelectorAll('[data-room]')]).toHaveLength(roomsOn(DAY).length + 1);
        expect(listed()).toEqual(sorted(FIRST.wares));
        expect(row(SOFA.id).textContent).toContain(SOFA.price.toLocaleString('en'));
        expect(row(SOFA.id).querySelector('img')!.getAttribute('src')).toContain(`thumbs/${SOFA.name}.webp`);
        expect(row(LAMP.id).textContent).toContain('3 in this room');
        await click(`[data-room="${SECOND.file}"]`);
        expect(listed()).toEqual(sorted(SECOND.wares));
        await click('[data-room="looks"]');
        expect(listed()).toEqual([`Floor/${WARE_ROOM_TABLE.floors[0]}`, `Wall/${WARE_ROOM_TABLE.walls[0]}`]);
        expect(text('purse')).toBe('You have 100,000 Poké');
        expect(loadStage).not.toHaveBeenCalled();
    });

    it('sells without the packs\' own list, which has only the numbers and sizes', async () => {
        const { listed, row, tick, pay, save } = await mount({ catalog: [] });
        expect(listed()).toEqual(sorted(FIRST.wares));
        expect(row(LAMP.id).textContent).not.toContain('in this room');
        await tick(LAMP.id);
        await pay();
        expect(save.state.placed).toEqual([expect.objectContaining({ owned: { [LAMP.id]: 1 } })]);
    });

    it('takes one of a thing with a tick, and a whole room at once, as many of each as stand there, and puts it back', async () => {
        const { click, tick, text, root } = await mount();
        const whole = '[data-testid="quick-room"]';
        await tick(LAMP.id);
        expect(text('total')).toBe(`Total: ${LAMP.price.toLocaleString('en')} Poké`);
        await click(whole);
        const total = FIRST.wares.reduce((all, { id, price }) => all + price * (id === LAMP.id ? 3 : 1), 0);
        expect(text('total')).toBe(`Total: ${total.toLocaleString('en')} Poké`);
        expect(text('count')).toBe(`Selected: ${FIRST.wares.length + 2}`);
        expect(root.querySelector(whole)!.getAttribute('aria-pressed')).toBe('true');
        await click(whole);
        expect(text('count')).toBe('');
        expect(root.querySelector(whole)!.getAttribute('aria-pressed')).toBe('false');
    });

    it('pays once for what is ticked on every shelf: the furniture as one purchase the server is asked about first, the rest from the counter', async () => {
        const { tick, more, tab, pay, save, counter, text, root } = await mount();
        await tick(SOFA.id);
        await more(SOFA.id);
        await tab('Outfits');
        await tick('cap');
        await tab('Seeds');
        await tick('poppy');
        await more('poppy');
        // A can is bought once.
        await tick('can');
        expect(root.querySelector('[data-ware="can"] lib-game-stepper')).toBeNull();
        expect(text('total')).toBe(`Total: ${(SOFA.price * 2 + 450 + 100 + 400).toLocaleString('en')} Poké`);
        expect([...root.querySelectorAll('[role="tab"]')].slice(0, 5).map(each => each.textContent!.replace(/\D/g, ''))).toEqual(['1', '1', '', '', '2']);
        await pay();
        expect(check.mock.calls).toEqual([[{ dayKey: DAY, itemKey: SOFA.id, qty: 2, buyPrice: SOFA.price }]]);
        expect(save.state.placed).toEqual([expect.objectContaining({ owned: { [SOFA.id]: 2 } })]);
        expect(counter.buyOne.mock.calls.map(([id]) => id)).toEqual(['cap', 'poppy', 'poppy', 'can']);
        expect(text('notice')).toBe('Bought: 6.');
        expect(text('count')).toBe('');
    });

    it('says exactly what was bought when it stops part way, keeps the rest ticked, and buys nothing twice', async () => {
        const { tick, more, tab, pay, counter, text, dialogs, root } = await mount();
        await tick(SOFA.id);
        await tab('Outfits');
        await tick('cap');
        await tab('Seeds');
        await tick('poppy');
        await more('poppy');
        await more('poppy');
        let copies = 0;
        counter.buyOne.mockImplementation(async id => (id === 'poppy' && ++copies > 2 ? { ok: false, why: 'Your bag is full.' } : { ok: true }));
        await pay();
        const [{ title, body }] = dialogs.confirm.mock.lastCall!;
        expect(title).toBe('Not everything was bought');
        expect(body).toMatch(/^Bought: .+, Cap, Poppy ×2\. Not bought: Poppy\. Your bag is full\.$/);
        expect(text('notice')).toBe(body);
        expect(root.querySelector('[data-testid="quick-notice"]')!.classList).toContain('failed');
        expect(text('count')).toBe('Selected: 1');
        expect(text('total')).toBe('Total: 50 Poké');
    });

    it.each([
        ['stale-day', 'stock just changed'],
        ['not-in-stock', 'nothing was paid'],
        ['unreachable', 'nothing was paid'],
    ] as const)('takes nothing for furniture when the server says %s, and says so', async (verdict, words) => {
        check.mockResolvedValue(verdict);
        const { tick, pay, save, text, dialogs } = await mount();
        await tick(SOFA.id);
        await pay();
        expect(save.state).toEqual({ money: 100_000, placed: [] });
        expect(text('notice')).toContain(words);
        expect(text('count')).toBe('Selected: 1');
        // Nothing was bought, so there is nothing to tell apart.
        expect(dialogs.confirm).not.toHaveBeenCalled();
    });

    it('does not sell to a player who is short, and says by how much', async () => {
        const { tick, pay, root, save } = await mount({ money: SOFA.price - 1 });
        await tick(SOFA.id);
        const button = root.querySelector('[data-testid="quick-pay"]')!;
        expect(button.getAttribute('aria-disabled')).toBe('true');
        expect(button.textContent).toContain('You need 1 more Poké');
        await pay();
        expect(check).not.toHaveBeenCalled();
        expect(save.state.money).toBe(SOFA.price - 1);
    });

    it('buys from the player, never a copy that is stuck, and sells back what was sold', async () => {
        const { tab, tick, more, pay, counter, text } = await mount({ money: 0 });
        await tab('Sell');
        await tick('bed');
        await more('bed');
        await more('bed');
        expect(text('total')).toBe('You get: 200 Poké');
        await pay();
        expect(counter.sellOne).toHaveBeenCalledTimes(2);
        expect(text('notice')).toBe('Sold: 2, for 200 Poké.');
        await tab('Buy back');
        await tick('stool');
        expect(text('total')).toBe('Total: 80 Poké');
    });

    it('opens the ground\'s own window, and says how it went', async () => {
        const { tab, click, counter, root, text } = await mount();
        await tab('Ground');
        expect(root.querySelector('[data-ware="terrain"] input')).toBeNull();
        await click('[data-ware="terrain"] [data-control="choose"]');
        expect(counter.openWindow).toHaveBeenCalledWith('terrain');
        expect(text('notice')).toBe('Moved!');
    });

    it('still has furniture and emotes when the stall has no stock, and asks again for the rest', async () => {
        const { tab, counter, settle, text, listed, click } = await mount();
        counter.state.set('closed');
        counter.shelves.update(shelves => ({ ...shelves, wardrobe: [], ground: [], plants: [] }));
        await settle();
        expect(listed().length).toBeGreaterThan(0);
        await tab('Outfits');
        expect(text('note')).toContain('stall is closed');
        await click('[data-testid="quick-retry"]');
        expect(counter.retry).toHaveBeenCalledOnce();
        await tab('Emotes');
        expect(listed()).toEqual(['wave']);
    });

    it('has the next day\'s rooms once the day changes, and nothing ticked that is gone', async () => {
        const { day, settle, listed, tick, text } = await mount();
        await tick(SOFA.id);
        day.set(NEXT);
        await settle();
        const [first] = roomsOn(NEXT);
        expect(listed()).toEqual(sorted(first.wares));
        expect(text('count')).toBe('');
    });

    it('says that the furniture did not come, and brings it when asked again', async () => {
        const read = vi.spyOn(WaresSale.prototype, 'readNames').mockResolvedValueOnce(false);
        const { text, click, listed } = await mount();
        expect(text('note')).toBe('This did not load.');
        await click('[data-testid="quick-retry"]');
        await vi.waitFor(() => { TestBed.tick(); expect(listed()).toEqual(sorted(FIRST.wares)); });
        expect(text('note')).toBe('');
        expect(read).toHaveBeenCalledTimes(2);
        read.mockRestore();
    });

    it('goes along a shelf with the arrows, and on out of it', async () => {
        const { root, tab, dialogs } = await mount();
        await tab('Seeds');
        const key = (name: string) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
        root.querySelector<HTMLElement>('[data-ware="can"] input')!.focus();
        key('ArrowRight');
        expect(document.activeElement).toBe(root.querySelector('[data-ware="can"] [data-control="look"]'));
        key('ArrowRight');
        expect(document.activeElement).toBe(root.querySelector('[data-ware="poppy"] input'));
        key('ArrowRight');
        key('ArrowRight');
        expect(dialogs.walkFocus).toHaveBeenLastCalledWith(1);
    });
});

describe('the preview panel', () => {
    /** The panel over the shop, as `preview` opened it last. */
    async function openPanel({ dialogs, settle }: Awaited<ReturnType<typeof mount>>) {
        const [component, { data }] = dialogs.open.mock.lastCall!;
        expect(component).toBe(WaresPreviewDialogComponent);
        const close = vi.fn();
        const app = TestBed.inject(ApplicationRef);
        const elementInjector = Injector.create({ parent: app.injector, providers: [{ provide: DIALOG_DATA, useValue: data }, { provide: DialogRef, useValue: { close, config: {} } }] });
        const { hostView, location } = createComponent(WaresPreviewDialogComponent, { environmentInjector: app.injector, elementInjector });
        const panel = location.nativeElement as HTMLElement;
        document.body.appendChild(panel);
        app.attachView(hostView);
        await settle();
        return { data, panel, close };
    }

    it('shows the camps a change of ground can go to, and leaves the choosing to the ground\'s own window', async () => {
        const shop = await mount();
        await shop.tab('Ground');
        await shop.click('[data-ware="terrain"] [data-control="look"]');
        const { data, panel, close } = await openPanel(shop);
        expect([...panel.querySelectorAll('.camps li')].map(camp => camp.textContent!.trim())).toEqual(['Forest', 'Cliff']);
        panel.querySelector<HTMLElement>('[data-testid="preview-choose"]')!.click();
        expect(close).toHaveBeenCalledExactlyOnceWith(data.wares[0]);
        shop.over.next(data.wares[0]);
        await shop.settle();
        expect(shop.counter.openWindow).toHaveBeenCalledExactlyOnceWith('terrain');
        expect(shop.text('notice')).toBe('Moved!');
    });

    it('shows a ware by itself, goes to the next and round again, and ticks it; without 3D it is a picture', async () => {
        const shop = await mount();
        const { click, loadStage, root, settle } = shop;
        await click(`[data-ware="${SOFA.id}"] [data-control="look"]`);
        // Nothing of 3D before the panel is there.
        expect(loadStage).not.toHaveBeenCalled();
        const { data, panel } = await openPanel(shop);
        expect(data.wares[data.at].id).toBe(SOFA.id);
        const name = () => panel.querySelector('h2')!.textContent;
        const first = name();
        expect(loadStage).toHaveBeenCalledOnce();
        expect(panel.querySelector('[data-preview]')!.getAttribute('data-preview')).toBe('flat');
        expect(panel.textContent).toContain('Shown as a picture.');
        expect(panel.querySelector('[data-testid="preview-purse"]')!.textContent).toBe('You have 100,000 Poké');
        panel.querySelector<HTMLElement>('[data-testid="preview-take"]')!.click();
        await settle();
        expect(root.querySelector<HTMLInputElement>(`[data-ware="${SOFA.id}"] input`)!.checked).toBe(true);
        panel.querySelector<HTMLElement>('[data-testid="preview-next"]')!.click();
        await settle();
        expect(name()).not.toBe(first);
        for (const _ of [0, 1]) panel.querySelector<HTMLElement>('[data-testid="preview-prev"]')!.click();
        await settle();
        expect(name()).toBe(data.wares.at(-1)!.name);
    });
});
