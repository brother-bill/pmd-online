import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ApplicationRef, ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { LibGamepadService } from '@singularity/ngx-ui';
import { Subject } from 'rxjs';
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
import { StorySayService } from '../../../../story/services/story-say.service';
import { WaresStockService, type WaresCheckResult } from '../../../services/wares-stock.service';
import { WaresRoomListDialogComponent, type WaresRoomListData } from './wares-room-list-dialog.component';
import { WARES_COUNTER_LOADER, WaresShopDialogComponent } from './wares-shop-dialog.component';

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

@Component({ selector: 'app-test-counter', changeDetection: ChangeDetectionStrategy.OnPush, template: 'counter' })
class CounterComponent {}
const loadCounter = vi.fn(async (): Promise<unknown> => CounterComponent);
const attach = vi.fn((_stage: unknown) => () => undefined);

/** What `show` answers, for a shop that is slow or does not come. */
const say = vi.fn();
const pad = new Subject<{ action: string; type: 'down' | 'up' }>();

/** What opens over the shop. */
const listClosed = new Subject<void>();
const open = vi.fn((_component: unknown, _config: { data: WaresRoomListData }) => ({ closed: listClosed }));

type Show = () => Promise<{ kind: string }>;

async function mount(allowed = true, save = homeSave(), show: Show = async () => ({ kind: 'shown' })) {
    usePacks(allowed);
    const stage = { show: vi.fn(show), resize: vi.fn(), dispose: vi.fn(), setBrowsing: vi.fn(), setBodies: vi.fn(), showPiece: vi.fn(() => true), setPrices: vi.fn(), talkWith: vi.fn(), setFollow: vi.fn(), setTime: vi.fn(), actionOf: vi.fn(() => null), usePiece: vi.fn(), use: vi.fn(), choosePiece: vi.fn(), reshape: vi.fn(async (_set: PackRoomSet) => true), peopled: () => true };
    const create = vi.fn((_deps: PackRoomStageDeps) => stage);
    const load = vi.fn(async () => create);
    const close = vi.fn();
    TestBed.configureTestingModule({
        imports: [WaresShopDialogComponent],
        providers: [
            { provide: DialogRef, useValue: { close } },
            { provide: PACK_ROOM_STAGE_LOADER, useValue: load },
            { provide: WARES_COUNTER_LOADER, useValue: loadCounter },
            { provide: PACK_ROOM_CATALOG_LOADER, useValue: async () => [SOFA, COUCH, BUOY] },
            { provide: HOME_LOOKS_LOADER, useValue: async () => ({ walls: [{ file: 4, kind: 'paint' }, { file: 368, kind: 'paint' }], floors: [{ file: 7, kind: 'wood' }, { file: 369, kind: 'wood' }], windows: [] }) },
            { provide: ServerClock, useValue: { gameDay: () => DAY, now: () => new Date(`${DAY}T12:00:00Z`), ensureSynced: async () => undefined } },
            { provide: SaveService, useValue: save },
            { provide: WaresStockService, useValue: { check } },
            { provide: SyncService, useValue: { markDirty: vi.fn() } },
            { provide: HomeService, useValue: { markDirty: vi.fn() } },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
            { provide: RoomSyncService, useValue: { attach } },
            { provide: AssetService, useValue: { getAssetUrl: (path: string) => path } },
            { provide: GraphicsSettingsService, useValue: { device: vi.fn(), settings: vi.fn(), limits: vi.fn(), cover: () => () => undefined } },
            { provide: UiSettingsService, useValue: { reduceMotion: () => true, touchButtonsHidden: () => false, scale: () => 1 } },
            { provide: DialogService, useValue: { walkFocus: vi.fn(), claimInput: () => () => undefined, open } },
            { provide: StorySayService, useValue: { say } },
            { provide: LibGamepadService, useValue: { deviceFamily: signal('xbox'), registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => pad } },
            { provide: TranslationService, useValue: enTranslation() },
        ],
    });
    const { componentInstance: shop, nativeElement } = TestBed.createComponent(WaresShopDialogComponent);
    const root = nativeElement as HTMLElement;
    document.body.appendChild(root);
    const settle = async (): Promise<void> => {
        for (let i = 0; i < 4; i++) {
            await TestBed.inject(ApplicationRef).whenStable();
            await new Promise(resolve => setTimeout(resolve, 30));
        }
    };
    await settle();
    const click = async (selector: string): Promise<void> => {
        root.querySelector<HTMLButtonElement>(selector)!.click();
        await settle();
    };
    const text = (id: string) => root.querySelector(`[data-testid="${id}"]`)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    const talk = async (who: 'keeper' | 'helper'): Promise<void> => {
        create.mock.calls[0][0].onSpot({ kind: 'keeper', who }, { x: 5, y: 5 }, false);
        await settle();
    };
    const tab = async (name: string): Promise<void> => {
        [...root.querySelectorAll<HTMLElement>('[role="tab"]')].find(each => each.textContent?.includes(name))!.click();
        await settle();
    };
    return { shop, talk, tab, close, root, stage, create, load, settle, click, text };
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

    it('has today\'s list with Sudowoodo and the rest under Showrooms, and closes one step at a time', async () => {
        const { shop, root, create, stage, settle, text, talk, close, click } = await mount();
        const tabs = () => [...root.querySelectorAll('[role="tab"]')].map(each => each.textContent!.trim());
        await talk('keeper');
        expect(text('wares-about')).toContain('All of this is for sale');
        expect(tabs()).toEqual([]);
        expect(document.activeElement).toBe(root.querySelector('[data-testid="wares-shut"]'));
        expect(shop.mayClose()).toBe(false);
        await settle();
        expect(root.querySelector('.split')!.classList).toContain('shut');

        await click('[data-entry="rooms"]');
        expect(tabs()).toEqual(['Showrooms', 'Tracked']);
        expect(shownRoom(stage)).toBe(WARES_ROOMS[0]);
        // The list first, then the showroom.
        expect(shop.mayClose()).toBe(false);
        await settle();
        expect(root.querySelector('.split')!.classList).toContain('shut');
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
        // Out: all black first, and only then is it closed.
        expect(shop.mayClose()).toBe(false);
        expect(close).not.toHaveBeenCalled();
        await settle();
        expect(close).toHaveBeenCalledOnce();
        expect(shop.mayClose()).toBe(true);
    });

    it('goes into a list opened by keys or a pad, and leaves a mouse where it is', async () => {
        const { root, click, settle } = await mount();
        await click('[data-entry="emotes"]');
        expect(document.activeElement).toBe(root.querySelector('[data-testid="wares-shut"]'));
        const outfits = root.querySelector<HTMLElement>('[data-entry="outfits"]')!;
        outfits.focus();
        outfits.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
        await settle();
        expect(document.activeElement).toBe(outfits);
    });

    it('lets Bonsly chat, and keeps the showrooms to their button', async () => {
        say.mockReset();
        let end: (value: object) => void = () => undefined;
        say.mockImplementation(() => new Promise(resolve => { end = resolve; }));
        const { root, stage, settle, talk } = await mount();
        expect((stage.setPrices.mock.lastCall as unknown[])[1]).toEqual({ keeper: 'Sudowoodo: today\'s furniture' });
        const heard: string[] = [];
        for (let i = 0; i < 12; i++) {
            await talk('helper');
            expect(stage.talkWith).toHaveBeenLastCalledWith(true);
            // Pressed again while the box is up: one box.
            await talk('helper');
            expect(say).toHaveBeenCalledTimes(i + 1);
            const [[{ text, speaker }]] = say.mock.lastCall as [[{ text: string; speaker: object }]];
            expect(speaker).toMatchObject({ dexNo: 438, name: 'Bonsly' });
            expect(text).not.toBe(heard.at(-1));
            heard.push(text);
            end({});
            await settle();
            expect(stage.talkWith).toHaveBeenLastCalledWith(false);
        }
        const lines = ['Papa says I talk too much', 'I like to make myself look busy when we have customers', 'Papa says if I stay quiet long enough, I\'ll evolve!', 'We live here!'];
        for (const line of heard) expect(lines).toContain(line);
        // No list opened.
        expect(root.querySelector('.split')!.classList).toContain('shut');
    }, 15_000);

    it('goes to the row and along it with a pad\'s shoulder buttons, while nothing is open', async () => {
        const { root, settle, click } = await mount();
        const at = () => document.activeElement?.getAttribute('data-entry');
        const next = () => pad.next({ action: 'waresRowNext', type: 'down' });
        // Something else has the focus: not this one's.
        (document.activeElement as HTMLElement | null)?.blur();
        next();
        expect(at()).toBeFalsy();
        const room = root.querySelector<HTMLElement>('#pack-room-walk, [data-testid="pack-room-walk"]')!;
        room.focus();
        next();
        expect(at()).toBe('today');
        next();
        expect(at()).toBe('rooms');
        pad.next({ action: 'waresRowPrev', type: 'down' });
        expect(at()).toBe('today');
        next();
        await click('[data-entry="rooms"]');
        expect(root.querySelector('.split')!.classList).not.toContain('shut');
        // The tabs in there have them now.
        const was = document.activeElement;
        next();
        expect(document.activeElement).toBe(was);
        expect(root.querySelector('app-pmd-tab-strip')).not.toBeNull();
        // And not once it is put away.
        await click('[data-entry="rooms"]');
        await settle();
        expect(root.querySelector('app-pmd-tab-strip')).toBeNull();
        next();
        expect(at()).toBeTruthy();
    });

    it('shows the other rooms one by one, only to look at, and the shop again on its tab', async () => {
        const { root, stage, click, text } = await mount();
        await click('[data-entry="rooms"]');
        expect(shownRoom(stage)).toBe(WARES_ROOMS[0]);
        // A room alone is seen whole.
        expect(stage.setFollow).toHaveBeenLastCalledWith(false);
        expect(text('wares-about')).toContain('Only to look at');
        await click('[data-testid="room-on"]');
        expect(shownRoom(stage)).toBe(WARES_ROOMS[1]);
        // Beside the rooms' names: with it the row along the top is too long for its buttons.
        expect(root.querySelector('app-room-switcher [data-testid="wares-back"]')?.getAttribute('aria-label')).toBe('Back to the shop');
        // Its words are what a narrow view leaves out, never its name.
        expect(root.querySelector('[data-testid="wares-back"] .back-word')?.textContent).toBe('Back to the shop');
        expect(root.querySelector('[data-testid="wares-row"] [data-testid="wares-back"]')).toBeNull();
        await click('[data-testid="wares-back"]');
        expect(shownRoom(stage).id).toBe(SHOP);
        // The rooms open where they were left.
        await click('[data-entry="rooms"]');
        expect(shownRoom(stage)).toBe(WARES_ROOMS[1]);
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
        await click('[data-entry="rooms"]');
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

    it('has everything one press away in the row, and puts it away with a second', async () => {
        const { root, click, text } = await mount();
        expect([...root.querySelectorAll('[data-entry]')].map(each => each.textContent!.trim())).toEqual(['Today\'s furniture', 'Showrooms', 'Workshop', 'Emotes', 'Outfits', 'Ground', 'Seeds, sell']);
        // Somewhere else, and not by its color alone.
        expect([...root.querySelectorAll('[data-entry] app-room-icon')].map(icon => icon.closest('[data-entry]')!.getAttribute('data-entry'))).toEqual(['rooms']);
        for (const [entry, name] of [['today', 'Today\'s furniture'], ['emotes', 'Emotes'], ['ground', 'Ground']]) {
            await click(`[data-entry="${entry}"]`);
            expect(text('wares-panel')).toBe(name);
            expect(root.querySelector(`[data-entry="${entry}"]`)!.getAttribute('aria-pressed')).toBe('true');
        }
        await click('[data-entry="ground"]');
        expect(root.querySelector('.split')!.classList).toContain('shut');
    });

    it.each([['workshop', ['workshop']], ['emotes', ['emotes']], ['outfits', ['wardrobe']], ['ground', ['ground']], ['more', ['plants', 'sell', 'buyback']]] as const)('tells the counter to show only its own shelves for %s', async (entry, beside) => {
        const { shop, click } = await mount();
        await click(`[data-entry="${entry}"]`);
        const { counterOutlet } = shop as unknown as { counterOutlet(): { get(token: unknown, none: null): unknown } };
        expect(counterOutlet().get(DIALOG_DATA, null)).toEqual({ kind: 'wares', beside });
        expect(counterOutlet().get(DialogRef, null)).toBeNull();
    });

    it('says that the counter did not load, and brings it once it does', async () => {
        loadCounter.mockRejectedValueOnce(new Error('no chunk'));
        const { root, click } = await mount();
        await click('[data-entry="emotes"]');
        expect(root.querySelector('.panel.counter')!.textContent).toContain('This did not load.');
        await click('.panel.counter .note + button');
        expect(root.querySelector('app-test-counter')).not.toBeNull();
    });

    it('is left by a press past its walls, once nothing is open', async () => {
        const { create, close, settle, talk, root } = await mount();
        const past = async () => {
            create.mock.calls[0][0].onSpot(null, { x: 5, y: 5 }, false);
            await settle();
        };
        await talk('keeper');
        await past();
        expect(root.querySelector('.split')!.classList).toContain('shut');
        expect(close).not.toHaveBeenCalled();
        await past();
        expect(close).toHaveBeenCalledOnce();
    });

    it('is left by Exit whatever is open', async () => {
        const { click, close } = await mount();
        await click('[data-entry="rooms"]');
        await click('[data-testid="wares-exit"]');
        expect(close).toHaveBeenCalledOnce();
    });

    describe('while the shop is not there', () => {
        afterEach(() => { vi.useRealTimers(); });

        it('sells today\'s furniture from a plain list once it takes too long, and is gone into when it is there', async () => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
            let come!: () => void;
            const save = homeSave({ money: warePrice(SOFA) });
            const mounting = mount(true, save, () => new Promise(done => { come = () => done({ kind: 'shown' }); }));
            await vi.advanceTimersByTimeAsync(5_000);
            const { root, text } = await mounting;
            const flush = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); TestBed.tick(); };
            expect(root.querySelector('app-wares-plain-list')).toBeNull();
            await flush(BALANCE.waresRoomPatienceMs);
            await flush(50);
            const row = root.querySelector('app-wares-plain-list li')!;
            for (const part of ['Sofa 1', warePrice(SOFA).toLocaleString('en'), '2.6 × 0.9 × 0.9 m']) expect(row.textContent).toContain(part);
            expect(root.querySelectorAll('app-wares-plain-list li')).toHaveLength(1);
            expect(root.querySelector('[data-testid="plain-go-in"]')).toBeNull();

            row.querySelector<HTMLElement>('button')!.click();
            await flush(50);
            expect(save.state.money).toBe(0);
            expect(check).toHaveBeenCalledOnce();
            expect(text('plain-notice')).toContain('Sofa 1 is yours');
            expect(root.querySelector('app-wares-plain-list li')!.textContent).toContain('You own 1');

            come();
            vi.useRealTimers();
            await vi.waitFor(() => { TestBed.tick(); expect(root.querySelector('[data-testid="plain-go-in"]')).not.toBeNull(); });
            root.querySelector<HTMLElement>('[data-testid="plain-go-in"]')!.click();
            TestBed.tick();
            expect(root.querySelector('app-wares-plain-list')).toBeNull();
            expect(root.querySelector('.shop')!.hasAttribute('inert')).toBe(false);
        });

        it('says so at once when it cannot be shown, and tries again when asked', async () => {
            let works = false;
            const { root, click, text } = await mount(true, homeSave(), async () => ({ kind: works ? 'shown' : 'unreachable' }));
            expect(text('plain-state')).toContain('did not load');
            works = true;
            await click('[data-testid="plain-retry"]');
            expect(text('plain-state')).toContain('ready');
            await click('[data-testid="plain-go-in"]');
            expect(root.querySelector('app-wares-plain-list')).toBeNull();
        });

        it('offers a showroom that did not come again, in its place', async () => {
            let works = true;
            const { root, click, stage } = await mount(true, homeSave(), async () => ({ kind: works ? 'shown' : 'unreachable' }));
            works = false;
            await click('[data-entry="rooms"]');
            expect(root.querySelector('.middle app-room-cover')!.textContent).toContain('Living room 1 did not load');
            works = true;
            await click('[data-testid="wares-retry"]');
            expect(root.querySelector('[data-testid="wares-retry"]')).toBeNull();
            expect(shownRoom(stage)).toBe(WARES_ROOMS[0]);
        });
    });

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
        const buttons = () => [...root.querySelectorAll('[data-testid="wares-card"] button[data-testid]')].map(each => each.getAttribute('data-testid'));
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
        const { root, stage, click } = await mount();
        await click('[data-entry="rooms"]');
        await click('[data-aisle="seats"]');
        expect([...root.querySelectorAll('[data-piece]')].map(each => each.getAttribute('data-piece')).sort()).toEqual([SOFA.name, COUCH.name].sort());
        await click(`[data-piece="${COUCH.name}"]`);
        expect(stage.showPiece).toHaveBeenLastCalledWith(OTHER, COUCH.name);
    });

    it('counts what the player tracks on its tab', async () => {
        const { root, create, settle, click } = await mount();
        await click('[data-entry="rooms"]');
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

    it('lists the whole room the buyer is in, and has no such button in the hall or beside a card', async () => {
        open.mockClear();
        const { root, create, settle, click } = await mount();
        const button = () => root.querySelector<HTMLElement>('[data-testid="wares-whole-room"]');
        expect(button()).toBeNull();
        create.mock.calls[0][0].onRoom!(2);
        await settle();
        expect(button()!.textContent).toContain('Buy everything in this room');
        await click('[data-testid="wares-whole-room"]');
        const [component, { data }] = open.mock.lastCall!;
        expect(component).toBe(WaresRoomListDialogComponent);
        // The pack has no wall of this room's own: the one that stands in for it is on show.
        expect(data).toMatchObject({ room: waresRoom(FIRST), looks: [{ kind: 'Wall', id: 368 }, { kind: 'Floor', id: 369 }] });
        // From the room the button that opened it is gone from, the keys go back to the picture.
        create.mock.calls[0][0].onRoom!(1);
        await settle();
        listClosed.next();
        await settle();
        expect(document.activeElement).toBe(root.querySelector('app-room-view .keys'));
        create.mock.calls[0][0].onRoom!(2);
        choose(create);
        await settle();
        expect(button()).toBeNull();
    });

    it('lists the wall and the floor the buyer tried on the room', async () => {
        open.mockClear();
        const { create, settle, click, talk } = await mount();
        await talk('keeper');
        create.mock.calls[0][0].onRoom!(3);
        await settle();
        await click('[data-aisle="looks"]');
        await click('app-look-picker [data-look="4"]');
        await click('app-look-picker [data-look="7"]');
        await click('[data-testid="wares-whole-room"]');
        expect(open.mock.lastCall![1].data.looks).toEqual([{ kind: 'Wall', id: 4, name: 'Wall look 1' }, { kind: 'Floor', id: 7, name: 'Floor 1' }]);
    });

    it('lists a showroom, whatever of it is for sale', async () => {
        open.mockClear();
        const { click } = await mount();
        await click('[data-entry="rooms"]');
        await click('[data-testid="wares-whole-room"]');
        // Its walls are the pack's own, which are not sold: no stand-in is on show.
        expect(open.mock.lastCall![1].data).toMatchObject({ room: WARES_ROOMS[0], looks: [] });
    });

    it('tracks a whole room, and says how much of it is for sale today', async () => {
        const { root, create, settle, click } = await mount();
        const tab = (name: string) => [...root.querySelectorAll<HTMLElement>('[role="tab"]')].find(each => each.textContent?.includes(name))!;
        await click('[data-entry="rooms"]');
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

    it('says over a keeper which key talks to them, and that key talks', async () => {
        const { root, create, stage, settle } = await mount();
        const deps = create.mock.calls[0][0];
        const keys = root.querySelector<HTMLButtonElement>('app-room-view .keys')!;
        const press = () => {
            const event = new KeyboardEvent('keydown', { key: 'e', bubbles: true, cancelable: true });
            keys.dispatchEvent(event);
            return event;
        };
        expect(root.querySelector('[data-testid="room-prompt"]')).toBeNull();
        expect(keys.hasAttribute('data-pmd-interact-owner')).toBe(false);
        keys.focus();
        deps.onNear!('talk');
        deps.onPrompt!({ x: 0.5, y: 0.5 });
        await settle();
        expect(root.querySelector('[data-testid="room-prompt"]')!.textContent).toMatch(/E\s*Talk/);
        // The tabs of a list beside it leave the key alone.
        expect(keys.hasAttribute('data-pmd-interact-owner')).toBe(true);
        expect(press().defaultPrevented).toBe(true);
        expect(stage.use).toHaveBeenCalledTimes(1);
        root.querySelector<HTMLElement>('[data-testid="room-prompt"]')!.click();
        expect(stage.use).toHaveBeenCalledTimes(2);
        deps.onPrompt!(null);
        await settle();
        expect(root.querySelector('[data-testid="room-prompt"]')).toBeNull();
    });
});
