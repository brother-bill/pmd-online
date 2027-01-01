import { ITEM_CONFIGS } from '../../../../../shared/types/dungeon-item-types';
import { matchesStorageKind } from '../../../../../shared/lib/items/storage-pools';
import { ApplicationRef } from '@angular/core';
import { useBagLimits } from '../../../../../../testing/bag-limits-switch';
import { TestBed } from '@angular/core/testing';
import { PmdIconGridDirective } from '../../../../../shared/components/cursor-list/pmd-icon-grid.directive';
import { By } from '@angular/platform-browser';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { SHORT_SHELF_FOOT_REAL_PX, SHORT_SHELF_MIN_ROWS, StorageDialogComponent } from './storage-dialog.component';
import { FakeMediaMatcher } from '../../../../../../testing/fake-media-matcher';
import { UI_SHORT_SCREEN_QUERY } from '../../../../../shared/config/ui-scale.config';
import {
    FINE_POINTER_QUERY,
    PORTRAIT_DETAIL_QUERY,
} from '../../../../../shared/components/hover-detail/pmd-pointer-media.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { QUICK_SLOT_COUNT } from '../../../../../shared/lib/quick-slots/quick-slots';
import type { BagRefill } from '../../../../../shared/lib/quick-slots/bag-refill';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { bagLimitFor } from '../../../../../shared/config/bag-limits.config';
import { ItemGrantService } from '../../../../../core/services/grant/item-grant.service';
import { PrizeHomeLoader } from '../../../../home/services/prize-home.lazy';
import { PlotLoansService } from '../../../../home/services/plot-loans.service';
import { LibGamepadService } from '@singularity/ngx-ui';
import { Subject, NEVER, of } from 'rxjs';
import { TownItemUseDialogComponent } from '../town-item-use-dialog/town-item-use-dialog.component';
import { describeItem, tmItemId } from '../../../../../shared/config/item-registry';
import { logText } from '../../../../../../testing/log-text';
import { switchablePack } from '../../../../../../testing/switchable-pack';
import { PAGE_LANGUAGE } from '../../../../../core/services/i18n/page-language';
import { InputDeviceService } from '../../../../../core/services/input/input-device.service';
import { EggService } from '../../../services/egg.service';
import { ServerClock } from '../../../../../core/services/clock/server-clock.service';
import type { PmdEgg } from '../../../../../shared/lib/records/egg-records';

/**
 * jsdom has no layout, so `appPmdIconGrid` cannot measure a window and the
 * `BALANCE.iconGrid*` fallbacks stand — which is exactly what makes these
 * counts predictable here. What jsdom DOES prove is the half a screenshot
 * cannot: the grid's semantics, its single tab stop, and that every action
 * still routes to the right SaveService call.
 */
const WINDOW = BALANCE.iconGridColumns * BALANCE.iconGridRows;

const BAG = [
    { itemId: 'oran-berry', qty: 12, stickyQty: 0 },
    { itemId: 'apple', qty: 3, stickyQty: 3 },
];
const STORED = [
    { itemId: 'oran-berry', qty: 40, lockedQty: 0 },
    { itemId: 'apple', qty: 5, lockedQty: 0 },
    { itemId: 'reviver-seed', qty: 2, lockedQty: 4 },
];

/** The player's Egg as each test arranges it; none by default. */
let waitingEgg: PmdEgg | null = null;

function egg(patch: Partial<PmdEgg> = {}): PmdEgg {
    return {
        id: 'mission:m1:egg',
        species: 'pichu',
        gender: 'M',
        floor: 3,
        receivedAt: null,
        place: 'storage',
        steps: 120,
        state: 'waiting',
        rosterId: null,
        itemId: null,
        hatchedAt: null,
        ...patch,
    };
}

describe('StorageDialogComponent', () => {
    /**
     * Desktop-landscape by default — every query answers false, which is what
     * jsdom's own `matchMedia` would say anyway. The two tests that care
     * about a mouse or a phone flip their query themselves.
     */
    let media: FakeMediaMatcher;

    beforeEach(async () => {
        media = new FakeMediaMatcher();
        waitingEgg = null;
        await TestBed.configureTestingModule({
            imports: [StorageDialogComponent],
            providers: [
                media.provider(),
                { provide: DialogRef, useValue: { close: vi.fn() } },
                // Kangaskhan's counter opens with no data at all; the home
                // chest's block below overrides this with its scope.
                { provide: DIALOG_DATA, useValue: null },
                {
                    provide: TranslateService,
                    useValue: { instant: (key: string) => key },
                },
                // The store-or-refill panel's words
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                {
                    provide: SaveService,
                    useValue: {
                        profileChanges: () => NEVER,
                        normalizeStorageOverflow: async () => undefined,
                        getBag: async () => BAG,
                        getStorage: async () => STORED,
                        getStorageUsage: async () => ({
                            kangaskhan: { used: 47, cap: 200, locked: 4 },
                            home: { used: 0, cap: 500, locked: 0 },
                            materials: { used: 0, cap: 999, locked: 0 },
                            exclusive: { used: 0, cap: 2000, locked: 0 },
                        }),
                        getBagCap: async () => 40,
                        depositToStorage: async () => true,
                        depositBagToStorage: async () => ({
                            moves: [{ itemId: 'oran-berry', qty: 12 }],
                            leftover: { kangaskhan: 0, home: 0, materials: 0, exclusive: 0 },
                            sticky: 3,
                            kept: 0,
                        }),
                        refillQuickSlots: async () => ({ wanted: 0, filled: [], noStorage: [], noRoom: [] }),
                        refillFavorites: async () => ({ wanted: 0, filled: [], noStorage: [], noRoom: [] }),
                        getKeepFavorites: async () => true,
                        setKeepFavorites: async () => undefined,
                        withdrawFromStorage: async () => true,
                        withdrawLockedFromStorage: async () => true,
                        getFavoriteItems: async () => new Set<string>(),
                        setFavoriteItem: async () => true,
                    },
                },
                { provide: SyncService, useValue: { markDirty: vi.fn() } },
                { provide: ItemGrantService, useValue: { offerRoomFor: async () => false, drain: async () => [] } },
                {
                    provide: EggService,
                    useValue: {
                        stampArrival: vi.fn(async () => waitingEgg),
                        waiting: vi.fn(async () => waitingEgg),
                        takeAlong: vi.fn(async () => 'bag'),
                        leaveHere: vi.fn(async () => true),
                    },
                },
            ],
        }).compileComponents();
    });

    let fixture: ReturnType<typeof TestBed.createComponent<StorageDialogComponent>>;

    async function render(): Promise<HTMLElement> {
        fixture = TestBed.createComponent(StorageDialogComponent);
        fixture.detectChanges();
        // refresh() is a chain of untracked promises, which zoneless
        // `whenStable()` does not wait for — drain the macrotask queue.
        for (let i = 0; i < 3; i++) {
            await new Promise(resolve => setTimeout(resolve, 0));
            fixture.detectChanges();
        }
        return fixture.nativeElement as HTMLElement;
    }

    async function settle(): Promise<void> {
        for (let i = 0; i < 3; i++) {
            await new Promise(resolve => setTimeout(resolve, 0));
            fixture.detectChanges();
        }
    }

    /** A pointer event jsdom can build, carrying the type the gate reads. */
    function pointerEnter(target: Element, pointerType: string): void {
        const event = new Event('pointerenter', { bubbles: false });
        Object.defineProperty(event, 'pointerType', { value: pointerType });
        target.dispatchEvent(event);
    }

    /** Open the store-or-refill panel from the bag tab, and answer its element. */
    async function openPack(el: HTMLElement): Promise<HTMLElement> {
        el.querySelector<HTMLButtonElement>('.pack-bag')!.click();
        await settle();
        return document.querySelector<HTMLElement>('app-store-refill-dialog')!;
    }

    afterEach(() => TestBed.inject(DialogService).closeAll());

    async function openSide(el: HTMLElement, side: 'bag' | 'vault'): Promise<void> {
        el.querySelector<HTMLButtonElement>(`[role="tab"]:nth-child(${side === 'bag' ? 1 : 2})`)!.click();
        fixture.detectChanges();
        await fixture.whenStable();
    }

    /** Every icon cell on the page, in reading order. */
    function cells(el: HTMLElement): HTMLElement[] {
        return [...el.querySelectorAll<HTMLElement>('.grid [role="gridcell"]')];
    }

    /**
     * Press one cell: it is selected into the detail pane and focus moves
     * onto the pane's first move, as at the Kecleon counter.
     */
    async function openCell(el: HTMLElement, at: number): Promise<void> {
        cells(el)[at].querySelector<HTMLButtonElement>('button')!.click();
        fixture.detectChanges();
        await fixture.whenStable();
    }

    /** The detail pane's move buttons (the picker's − and + are not moves). */
    function actions(el: HTMLElement): HTMLButtonElement[] {
        return [...el.querySelectorAll<HTMLButtonElement>('.panel-actions button.action')];
    }

    /** The detail pane's heading: the name of the pile it shows. */
    function paneTitle(el: HTMLElement): string {
        return el.querySelector('.panel .panel-title')!.textContent!.trim();
    }

    it('shows only the selected grid, with one pager and one tab stop', async () => {
        const el = await render();
        for (const side of ['bag', 'vault', 'bag'] as const) {
            await openSide(el, side);
            const total = side === 'bag' ? BAG.length : STORED.length + 1;
            expect(el.querySelectorAll('.grid')).toHaveLength(1);
            const grid = el.querySelector('.grid')!;
            expect(grid.getAttribute('role')).toBe('grid');
            expect(cells(el)).toHaveLength(total);
            // One row, because the fallback window is wider than either list.
            expect(grid.querySelectorAll('[role="row"]')).toHaveLength(1);
            expect(grid.querySelector('[role="row"]')!.getAttribute('aria-rowindex')).toBe('1');
            // ONE tab stop for the whole grid — the roving tabindex is the
            // point of picking the Aria grid over a column of buttons.
            expect(grid.querySelectorAll('[tabindex="0"]')).toHaveLength(1);
            const rails = el.querySelectorAll('app-pmd-cursor-rail');
            expect(rails).toHaveLength(1);
            for (const chev of rails[0].querySelectorAll('.chev')) {
                expect(chev.getAttribute('aria-label')).toBeTruthy();
            }
            const selected = el.querySelector('[role="tab"][aria-selected="true"]')!;
            expect(selected.textContent).toContain(`story.storage.${side}`);
            const panel = el.querySelector('[role="tabpanel"]:not([inert])')!;
            expect(panel.getAttribute('aria-labelledby')).toBe(selected.id);
            expect(selected.getAttribute('aria-controls')).toBe(panel.id);
        }
    });

    it('names every cell in words, so the icon is never the only signal', async () => {
        const el = await render();
        // The fixture's ids are not in ITEM_REGISTRY, so the name falls back
        // to the id — which is the point: whatever the name resolves to, the
        // label carries it plus the count the icon's badge shows.
        const label = cells(el)[0].querySelector('button')!.getAttribute('aria-label')!;
        expect(label).toContain('oran-berry');
        expect(label).toContain('×12');
        // …and the detail pane beside the grid shows the cursor's pile for
        // sighted play: the name, the facts and the description.
        expect(paneTitle(el)).toBe('oran-berry');
        expect(el.querySelector('.panel-sub')!.textContent).toContain('×12');
    });

    describe('with bag limits on (doc 104 §8)', () => {
        useBagLimits(true);

        it("a bag pile says how many go to a stack on the tile, in its label and in the pane; storage keeps its own 99", async () => {
            const save = TestBed.inject(SaveService);
            vi.spyOn(save, 'getBag').mockResolvedValue([
                { itemId: 'apple_red', qty: 18, stickyQty: 0 },
                { itemId: 'reviver_seed', qty: 11, stickyQty: 0 },
                { itemId: 'iron', qty: 1, stickyQty: 0 },
            ]);
            vi.spyOn(save, 'getStorage').mockResolvedValue([{ itemId: 'apple_red', qty: 50, lockedQty: 0 }]);
            const el = await render();
            const tiles = () => cells(el).map(c => c.querySelector<HTMLButtonElement>('button')!);
            expect(tiles().map(tile => tile.querySelector('.detail')?.textContent ?? null)).toEqual([
                'story.bag.limit.stack', 'story.bag.limit.stack · story.storage.slots', null,
            ]);
            expect(tiles()[1].getAttribute('aria-label')).toMatch(/×11 · story\.storage\.slots · story\.bag\.limit\.stack$/);
            expect(tiles()[2].getAttribute('aria-label')).toContain('story.storage.stacks-in-storage');
            expect(el.querySelector('.panel-sub')!.textContent).toContain('story.bag.limit.stack');

            [...el.querySelectorAll<HTMLElement>('[role="tab"]')][1].click();
            await settle();
            expect(tiles()[0].getAttribute('aria-label')).toMatch(/×50 · story\.storage\.stacks$/);
            expect(tiles()[0].querySelector('.detail')).toBeNull();
        });
    });

    /**
     * Owner, 2026-12-06 (Discord: 18 Apples are one bag slot, and what does
     * not stack costs one apiece): the bag and every storage limit count a stack of
     * up to 99 as one and each copy of anything else as one, so the label
     * and the pane say which an item is. The tile does not: it would say it
     * on every one.
     */
    it('says whether a pile stacks, in its label and the pane, never on the tile', async () => {
        vi.spyOn(TestBed.inject(SaveService), 'getBag').mockResolvedValue([
            { itemId: 'apple_red', qty: 18, stickyQty: 0 },
            { itemId: 'power_band', qty: 3, stickyQty: 0 },
        ]);
        const el = await render();
        const [apple, band] = cells(el).map(c => c.querySelector<HTMLButtonElement>('button')!);
        expect(apple.getAttribute('aria-label')).toContain('story.bag.limit.stack');
        expect(apple.getAttribute('aria-label')).not.toContain('story.storage.no-stack');
        expect(band.getAttribute('aria-label')).toContain('story.storage.no-stack');
        // Three Power Bands are three slots, and the label says why.
        expect(band.getAttribute('aria-label')).toContain('story.storage.slots');
        for (const tile of [apple, band]) {
            expect(tile.querySelector('.detail')?.textContent ?? '').not.toMatch(/story\.storage\.(stacks|no-stack)/);
        }
        expect(el.querySelector('.panel-sub')!.textContent).toContain('story.bag.limit.stack');
    });

    it('20 Irons are one space in storage and 20 slots in the bag, and the picker stops at the free slots (owner 2026-12-27)', async () => {
        const save = TestBed.inject(SaveService);
        // 25 of the bag's 40 slots are taken
        vi.spyOn(save, 'getBag').mockResolvedValue([{ itemId: 'iron', qty: 25, stickyQty: 0 }]);
        vi.spyOn(save, 'getStorage').mockResolvedValue([{ itemId: 'iron', qty: 20, lockedQty: 0 }]);
        const el = await render();
        const label = () => cells(el)[0].querySelector('button')!.getAttribute('aria-label')!;
        const most = () => el.querySelector('app-pmd-qty [role="spinbutton"]')!.getAttribute('aria-valuemax');
        expect(label()).toMatch(/×25 · story\.storage\.slots · story\.storage\.stacks-in-storage$/);
        // Every one of them fits beside the 20 in storage
        expect(most()).toBe('25');

        await openSide(el, 'vault');
        expect(label()).toMatch(/×20 · story\.storage\.stacks-in-storage$/);
        expect(most()).toBe('15');
    });

    /**
     * Owner, 2026-11-20: "kangaskhan storage UI should be similar to the
     * kecleon shop. having the name next to the icon and quantity is helpful
     * without having to click on individual items." Every cell is the
     * shop's own item tile: the icon, the name beside it, the count as the
     * badge on the art, in a grid the tile fit sizes.
     */
    it('draws every pile as the Kecleon counter\'s tile: icon, name beside it, count', async () => {
        const el = await render();
        const grid = el.querySelector<HTMLElement>('.grid')!;
        expect(grid.classList.contains('pmd-item-tiles')).toBe(true);
        const tiles = cells(el).map(c => c.querySelector<HTMLButtonElement>('button')!);
        expect(tiles).toHaveLength(BAG.length);
        for (const [i, row] of BAG.entries()) {
            const tile = tiles[i];
            expect(tile.classList.contains('pmd-item-tile')).toBe(true);
            // The fixture's ids are not in ITEM_REGISTRY, so the name is the id.
            expect(tile.querySelector('.name')!.textContent!.trim()).toBe(row.itemId);
            expect(tile.querySelector('.qty')!.textContent!.trim()).toBe(`×${row.qty}`);
            // The words are drawn, and the label says them for AT.
            expect(tile.querySelector('.text')!.getAttribute('aria-hidden')).toBe('true');
            expect(tile.getAttribute('aria-label')).toContain(row.itemId);
        }
        // Under the name: what the badge does not say. Twelve unknown-id
        // berries cost more than one bag slot; the apples are all stuck.
        expect(tiles[0].querySelector('.detail')!.textContent).toContain('story.storage.slots');
        expect(tiles[0].querySelector('.detail')!.textContent).not.toContain('×12');
        expect(tiles[1].querySelector('.detail')!.textContent).toContain('story.bag.sticky.marker');

        // The vault's piles are the same tile, with the same count badge.
        await openSide(el, 'vault');
        const vault = cells(el).map(c => c.querySelector<HTMLButtonElement>('button')!);
        expect(vault[0].querySelector('.name')!.textContent!.trim()).toBe('oran-berry');
        expect(vault[0].querySelector('.qty')!.textContent!.trim()).toBe('×40');
    });

    it('says where a piece on loan stands: "on loan at <host>" (doc 22 §6.4)', async () => {
        // A piece on a friend's plot never left the pile (placing on a deed
        // moves nothing), so the count includes it and the words say where.
        TestBed.inject(PlotLoansService).record(5, [{
            host: { userId: 328, teamName: 'Team 328', alias: 'Calm Eevee #328' },
            slot: 1, placed: [{ furnitureId: 'oran-berry' }],
        }]);
        const el = await render();
        const label = cells(el)[0].querySelector('button')!.getAttribute('aria-label')!;
        expect(label).toContain('×12');
        expect(label).toContain('story.storage.on-loan');
        expect(cells(el)[1].querySelector('button')!.getAttribute('aria-label')).not.toContain('story.storage.on-loan');
    });

    it('switches with Left/Right and lets a controller leave the tabs with Down', async () => {
        const walk = vi.spyOn(TestBed.inject(DialogService), 'walkFocus');
        const el = await render();
        const bagTab = el.querySelector<HTMLButtonElement>('[role="tab"]:first-child')!;
        bagTab.focus();
        bagTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        fixture.detectChanges();
        await fixture.whenStable();
        expect(el.querySelector('.grid.vault')).not.toBeNull();
        const vaultTab = el.querySelector<HTMLButtonElement>('[role="tab"]:nth-child(2)')!;
        expect(document.activeElement).toBe(vaultTab);
        vaultTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
        expect(walk).toHaveBeenCalledWith(1);
        vaultTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
        fixture.detectChanges();
        await fixture.whenStable();
        expect(el.querySelector('.grid.bag')).not.toBeNull();
    });

    /**
     * The travelling Pokémon (doc 46) were this counter's third tab until
     * the owner moved them to Chansey's Team Register (2026-12-06): they are
     * Pokémon, and Kangaskhan's counter keeps items. The pane's own spec and
     * the register's cover the tab where it is now. Its third tab is the
     * Eggs tab (doc 91 §3.4).
     */
    it("keeps items and the Egg: Bag, Storage and Eggs, no travelling Pokémon tab", async () => {
        const el = await render();
        const tabs = [...el.querySelectorAll('[role="tab"]')].map(tab => tab.textContent!.trim());
        expect(tabs).toEqual(['story.storage.bag', 'story.storage.vault', 'story.storage.eggs.tab']);
        expect(el.querySelector('app-travelling-pokemon-pane')).toBeNull();
    });

    it('pages only the active grid and starts the other side at its first cell', async () => {
        vi.spyOn(TestBed.inject(SaveService), 'getBag').mockResolvedValue(
            Array.from({ length: WINDOW + 3 }, (_, i) => ({
                itemId: `item-${i}`, qty: 1, stickyQty: 0,
            })),
        );
        const el = await render();
        expect(cells(el)).toHaveLength(WINDOW);
        cells(el)[0].querySelector<HTMLButtonElement>('button')!.focus();
        el.querySelector('.grid')!.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }),
        );
        fixture.detectChanges();
        await fixture.whenStable();
        // Page two: three cells, and the row numbers keep counting from the
        // WHOLE list rather than restarting at one.
        expect(cells(el)).toHaveLength(3);
        expect(el.querySelector('[role="row"]')!.getAttribute('aria-rowindex')).toBe(
            String(BALANCE.iconGridRows + 1),
        );
        await openSide(el, 'vault');
        expect(el.querySelector('.icon.pmd-cursor-active')).toBe(
            cells(el)[0].querySelector('button'),
        );
        expect(el.querySelectorAll('app-pmd-cursor-rail')).toHaveLength(1);
    });

    it('names empty lists explicitly and keeps the other side reachable', async () => {
        vi.spyOn(TestBed.inject(SaveService), 'getBag').mockResolvedValue([]);
        vi.spyOn(TestBed.inject(SaveService), 'getStorage').mockResolvedValue([]);
        const el = await render();
        expect(el.querySelector('.cell.empty')!.textContent).toContain('story.storage.bagEmpty');
        // An empty grid still has a focus destination, so Left/Right and the
        // dialog walk can leave it on a controller.
        expect(el.querySelectorAll('.grid [tabindex="0"]')).toHaveLength(1);
        await openSide(el, 'vault');
        expect(el.querySelector('.cell.empty')!.textContent).toContain('story.storage.vaultEmpty');
        expect(el.querySelectorAll('app-pmd-cursor-rail')).toHaveLength(1);
    });

    it('offers the picked amount and all in the detail pane, and refuses a stuck pile', async () => {
        const el = await render();
        await openCell(el, 0);
        // Oran Berry ×12: deposit the picked amount (one to start), deposit
        // all.
        expect(actions(el).map(b => b.textContent!.trim())).toEqual([
            'story.storage.deposit-some',
            'story.storage.deposit-all',
        ]);
        expect(actions(el)[0].hasAttribute('disabled')).toBe(false);
        // Pressing the cell put focus on the pane's first move, so the next
        // press moves.
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(document.activeElement).toBe(actions(el)[0]);
        });
        // The pane is BESIDE the grid, never instead of it, and has no close
        // of its own: Escape or B goes back to the cell.
        expect(el.querySelectorAll('.grid')).toHaveLength(1);
        expect(el.querySelector('.panel-close')).toBeNull();

        // Apple ×3, all of it stuck: nothing is movable, so there is no
        // "all" at all and the one-move control is refused outright. (A
        // real click focuses the cell it presses; jsdom's click() does not.)
        cells(el)[1].querySelector<HTMLButtonElement>('button')!.focus();
        await openCell(el, 1);
        expect(paneTitle(el)).toBe('apple');
        expect(actions(el)).toHaveLength(1);
        expect(actions(el)[0].disabled).toBe(true);
        // …and no picker: there is nothing to choose between.
        expect(el.querySelector('[role="spinbutton"]')).toBeNull();
        expect(el.querySelector('.panel-sub')!.textContent).toContain('story.bag.sticky.marker');
        // …and no shortcut to name for a refused move.
        expect(el.querySelector('.panel-hint')).toBeNull();
        // A disabled control cannot hold focus, so it goes to the one thing
        // left to press: the favorite star.
        await settle();
        expect(document.activeElement).toBe(el.querySelector('.panel-actions .star'));
    });

    it('routes regular and locked withdrawals separately, one or all', async () => {
        const save = TestBed.inject(SaveService);
        const regular = vi.spyOn(save, 'withdrawFromStorage');
        const locked = vi.spyOn(save, 'withdrawLockedFromStorage');
        const el = await render();
        await openSide(el, 'vault');
        await openCell(el, 0);
        actions(el)[0].click();
        await settle();
        expect(regular).toHaveBeenCalledWith('oran-berry', 1);

        // The locked bin is the tail of the same grid and takes the other
        // route; "all" moves the whole delivery in one go.
        await openCell(el, 3);
        actions(el)[1].click();
        await settle();
        expect(locked).toHaveBeenCalledWith('reviver-seed', 4);
        expect(regular).toHaveBeenCalledTimes(1);
    });

    /**
     * A Gummi or a TM is used on a Pokémon from either side (owner-approved
     * request, 2026-12-04): one more button in the pane, after the moves, and
     * only for those two. It takes the copy from the side it is on, the
     * locked bin included, and the counter reads everything again after.
     */
    it('offers Use for a Gummi or a TM on either side, from that side', async () => {
        const save = TestBed.inject(SaveService);
        const TM = tmItemId('Energy Ball');
        vi.spyOn(save, 'getBag').mockResolvedValue([
            { itemId: 'oran-berry', qty: 2, stickyQty: 0 },
            { itemId: 'grass_gummi', qty: 2, stickyQty: 0 },
            { itemId: 'nectar', qty: 1, stickyQty: 1 },
        ]);
        vi.spyOn(save, 'getStorage').mockResolvedValue([
            { itemId: TM, qty: 1, lockedQty: 0 },
            { itemId: 'wonder_gummi', qty: 0, lockedQty: 2 },
        ]);
        const dialogs = TestBed.inject(DialogService);
        const open = vi
            .spyOn(dialogs, 'open')
            .mockReturnValue({ closed: of(undefined) } as unknown as ReturnType<DialogService['open']>);
        const useButton = (el: HTMLElement) => el.querySelector<HTMLButtonElement>('.panel-actions button.action.use');
        const el = await render();

        // An Oran Berry is about a run: no Use.
        await openCell(el, 0);
        expect(useButton(el)).toBeNull();

        await openCell(el, 1);
        const gummi = useButton(el)!;
        expect(gummi.textContent!.trim()).toBe('story.town_use.use');
        expect(gummi.getAttribute('aria-label')).toBe('story.town_use.use-aria');
        // After the moves: Deposit stays the pane's first button and F / Y.
        expect(actions(el).indexOf(gummi)).toBe(actions(el).length - 1);
        const reads = vi.mocked(save.getBag).mock.calls.length;
        gummi.click();
        await settle();
        expect(open).toHaveBeenLastCalledWith(TownItemUseDialogComponent, {
            data: { itemId: 'grass_gummi', source: 'bag' },
        });
        expect(vi.mocked(save.getBag).mock.calls.length).toBeGreaterThan(reads);

        // All of it stuck: shown, and refused, as its Deposit is.
        await openCell(el, 2);
        expect(useButton(el)!.disabled).toBe(true);

        await openSide(el, 'vault');
        await openCell(el, 0);
        useButton(el)!.click();
        await settle();
        expect(open).toHaveBeenLastCalledWith(TownItemUseDialogComponent, {
            data: { itemId: TM, source: 'storage' },
        });
        await openCell(el, 1);
        useButton(el)!.click();
        await settle();
        expect(open).toHaveBeenLastCalledWith(TownItemUseDialogComponent, {
            data: { itemId: 'wonder_gummi', source: 'storageLocked' },
        });
    });

    /** The picker's number, and a key pressed on whatever holds it. */
    function spin(el: HTMLElement): HTMLElement {
        return el.querySelector<HTMLElement>('app-pmd-qty [role="spinbutton"]')!;
    }

    function press(target: Element, key: string): void {
        target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        fixture.detectChanges();
    }

    /**
     * Owner playtest 2026-09-27: "It's a lot of button presses to
     * withdraw/deposit items, especially multiples." Moving six of twelve
     * used to be six trips through the grid; now it is one number and one
     * press, and the panel stays open for the next.
     */
    it('picks how many to deposit, moves them in one call, and stays open', async () => {
        const save = TestBed.inject(SaveService);
        const deposit = vi.spyOn(save, 'depositToStorage');
        const dirty = TestBed.inject(SyncService).markDirty as ReturnType<typeof vi.fn>;
        const el = await render();
        await openCell(el, 0);

        // Oran Berry ×12 against 153 free: the bound is the pile.
        expect(spin(el).getAttribute('aria-valuemin')).toBe('1');
        expect(spin(el).getAttribute('aria-valuemax')).toBe('12');
        expect(spin(el).getAttribute('aria-valuenow')).toBe('1');
        expect(spin(el).getAttribute('aria-valuetext')).toBe('story.storage.qty.valuetext');

        const [less, more] = el.querySelectorAll<HTMLButtonElement>('.lib-game-stepper__step');
        expect(less.getAttribute('aria-label')).toBe('story.storage.qty.less');
        expect(less.getAttribute('aria-disabled')).toBe('true');
        more.click();
        more.click();
        fixture.detectChanges();
        expect(spin(el).getAttribute('aria-valuenow')).toBe('3');

        // PageUp is ten MORE (the spinbutton's convention) and clamps at the
        // pile; PageDown is ten fewer. Both work from the move button too.
        press(spin(el), 'ArrowUp');
        expect(spin(el).getAttribute('aria-valuenow')).toBe('4');
        press(actions(el)[0], 'PageUp');
        expect(spin(el).getAttribute('aria-valuenow')).toBe('12');
        expect(more.getAttribute('aria-disabled')).toBe('true');
        press(spin(el), 'PageDown');
        expect(spin(el).getAttribute('aria-valuenow')).toBe('2');
        press(spin(el), 'End');
        expect(spin(el).getAttribute('aria-valuenow')).toBe('12');
        press(spin(el), 'Home');
        expect(spin(el).getAttribute('aria-valuenow')).toBe('1');
        press(spin(el), 'ArrowDown');
        expect(spin(el).getAttribute('aria-valuenow')).toBe('1');
        for (let i = 0; i < 4; i++) press(spin(el), 'ArrowUp');

        dirty.mockClear();
        const move = actions(el)[0];
        move.focus();
        move.click();
        await settle();
        expect(deposit).toHaveBeenCalledTimes(1);
        expect(deposit).toHaveBeenCalledWith('oran-berry', 5);
        // One checkpoint for the action, not one per copy
        expect(dirty).toHaveBeenCalledTimes(1);
        expect(el.querySelector('.notice')!.textContent).toContain('story.storage.notice.stored');
        // Copies remain, so the menu stays, on the same pile, with the same
        // amount picked and the focus still on the button that was pressed.
        expect(el.querySelector('.panel')).not.toBeNull();
        expect(spin(el).getAttribute('aria-valuenow')).toBe('5');
        expect(document.activeElement).toBe(actions(el)[0]);
    });

    it('moves the picked amount on Enter from the number itself', async () => {
        const deposit = vi.spyOn(TestBed.inject(SaveService), 'depositToStorage');
        const el = await render();
        await openCell(el, 0);
        press(spin(el), 'ArrowUp');
        press(spin(el), 'Enter');
        await settle();
        expect(deposit).toHaveBeenCalledWith('oran-berry', 2);
    });

    it('clamps a withdrawal to the room in the bag, and keeps "all" as the shortcut', async () => {
        const el = await render();
        await openSide(el, 'vault');
        await openCell(el, 0);
        // 40 stored; the bag has 15 of its 40 slots in use (these test ids
        // are not in the registry, so each copy is a slot of its own).
        expect(spin(el).getAttribute('aria-valuemax')).toBe('25');
        press(spin(el), 'End');
        expect(spin(el).getAttribute('aria-valuenow')).toBe('25');
        expect(actions(el).map(b => b.textContent!.trim())).toEqual([
            'story.storage.withdraw-some',
            'story.storage.withdraw-all',
        ]);
    });

    it('hands Left/Right on the number back to the dialog walk', async () => {
        const walk = vi.spyOn(TestBed.inject(DialogService), 'walkFocus');
        const el = await render();
        await openCell(el, 0);
        expect(spin(el).hasAttribute('data-pmd-arrow-owner')).toBe(true);
        press(spin(el), 'ArrowRight');
        press(spin(el), 'ArrowLeft');
        expect(walk.mock.calls).toEqual([[1], [-1]]);
        expect(spin(el).getAttribute('aria-valuenow')).toBe('1');
    });

    describe('Store or refill (owner 2026-12-29)', () => {
        const press = async (panel: HTMLElement, button: string) => {
            panel.querySelector<HTMLButtonElement>(button)!.click();
            await settle();
        };
        const text = (panel: HTMLElement, at: string) => panel.querySelector(at)!.textContent!.trim();
        const keepSwitch = (panel: HTMLElement) => panel.querySelector<HTMLInputElement>('.keep input')!;
        const dirty = () => TestBed.inject(SyncService).markDirty;

        /** The lines with their numbers and items. */
        function sayParams(): void {
            const instant = (key: string, params?: Record<string, unknown>) =>
                params ? `${key}(${Object.values(params).join('/')})` : key;
            (TestBed.inject(TranslationService) as unknown as { instant: typeof instant }).instant = instant;
        }

        it('is one button on the bag tab, never disabled, and not on the others', async () => {
            vi.spyOn(TestBed.inject(SaveService), 'getBag').mockResolvedValue([]);
            const el = await render();
            expect(text(el, '.pack-bag')).toBe('story.storage.pack.button');
            expect(el.querySelector<HTMLButtonElement>('.pack-bag')!.disabled).toBe(false);
            const panel = await openPack(el);
            expect(text(panel, '.line')).toBe('story.storage.pack.nothing');
            await openSide(el, 'vault');
            expect(el.querySelector('.pack-bag')).toBeNull();
        });

        it('stores the whole bag in one move with one checkpoint, and answers in the panel, which stays open', async () => {
            const save = TestBed.inject(SaveService);
            const bulk = vi.spyOn(save, 'depositBagToStorage');
            const deposit = vi.spyOn(save, 'depositToStorage');
            const el = await render();
            const panel = await openPack(el);
            // Said before the press, and opening it moves nothing
            expect(text(panel, '.line')).toBe('story.storage.bulk.body');
            expect(bulk).not.toHaveBeenCalled();
            expect(panel.querySelector('.store')!.hasAttribute('cdkFocusInitial')).toBe(true);
            panel.querySelector<HTMLButtonElement>('.store')!.focus();

            vi.mocked(dirty()).mockClear();
            panel.querySelector<HTMLButtonElement>('.store')!.click();
            await press(panel, '.store');
            expect(bulk).toHaveBeenCalledTimes(1);
            expect(deposit).not.toHaveBeenCalled();
            expect(dirty()).toHaveBeenCalledTimes(1);
            expect(text(panel, '.notice')).toBe('story.storage.bulk.stored story.storage.bulk.stuck');
            expect(document.activeElement).toBe(panel.querySelector('.store'));
            // Said once: the window behind says it only after the panel closes
            expect(el.querySelector('.notice')).toBeNull();
            TestBed.inject(DialogService).closeAll();
            await settle();
            expect(text(el, '.notice')).toContain('story.storage.bulk.stored');
        });

        it('says up front when the bag will not all fit, and how many did not', async () => {
            const save = TestBed.inject(SaveService);
            // 12 loose berries, 5 free places in the vault (47 stored)
            vi.spyOn(save, 'getStorageUsage').mockResolvedValue({
                kangaskhan: { used: 47, cap: 52, locked: 4 },
                home: { used: 0, cap: 500, locked: 0 },
                materials: { used: 0, cap: 999, locked: 0 },
                exclusive: { used: 0, cap: 2000, locked: 0 },
            });
            vi.spyOn(save, 'depositBagToStorage').mockResolvedValue({
                moves: [{ itemId: 'oran-berry', qty: 5 }],
                leftover: { kangaskhan: 7, home: 0, materials: 0, exclusive: 0 },
                sticky: 3,
                kept: 0,
            });
            const panel = await openPack(await render());
            expect(text(panel, '.line')).toBe('story.storage.bulk.bodyPartial');
            await press(panel, '.store');
            expect(text(panel, '.notice')).toContain('story.storage.bulk.leftover');
        });

        describe('the starred items\' switch', () => {
            const LOOSE = [{ itemId: 'oran-berry', qty: 12, stickyQty: 0 }, { itemId: 'apple', qty: 3, stickyQty: 1 }];

            function starred(...ids: string[]) {
                sayParams();
                const save = TestBed.inject(SaveService);
                vi.spyOn(save, 'getBag').mockResolvedValue(LOOSE);
                vi.spyOn(save, 'getFavoriteItems').mockResolvedValue(new Set(ids));
                return save;
            }

            it('is on at first: the starred items are not counted, said to stay, and kept by the save', async () => {
                const save = starred('apple');
                const bulk = vi.spyOn(save, 'depositBagToStorage').mockResolvedValue({
                    moves: [{ itemId: 'oran-berry', qty: 12 }], leftover: { kangaskhan: 0, home: 0, materials: 0, exclusive: 0 }, sticky: 1, kept: 2,
                });
                const panel = await openPack(await render());
                expect(keepSwitch(panel).checked).toBe(true);
                expect(text(panel, '.line')).toBe('story.storage.bulk.body(12) story.storage.pack.starredStay(2)');
                await press(panel, '.store');
                expect(bulk).toHaveBeenCalledWith(undefined, { keepFavorites: true });
                expect(text(panel, '.notice')).toBe(
                    'story.storage.bulk.stored(12) story.storage.bulk.starred(2) story.storage.bulk.stuck(1)',
                );
            });

            it('turned off, everything goes, and the save remembers it', async () => {
                const save = starred('apple');
                const remember = vi.spyOn(save, 'setKeepFavorites');
                const bulk = vi.spyOn(save, 'depositBagToStorage');
                const panel = await openPack(await render());
                vi.mocked(dirty()).mockClear();
                keepSwitch(panel).click();
                await settle();
                expect(remember).toHaveBeenCalledWith(false);
                expect(dirty()).toHaveBeenCalledTimes(1);
                expect(text(panel, '.line')).toBe('story.storage.bulk.body(14)');
                await press(panel, '.store');
                expect(bulk).toHaveBeenCalledWith(undefined, { keepFavorites: false });
            });

            it('opens as the save has it', async () => {
                vi.spyOn(starred('apple'), 'getKeepFavorites').mockResolvedValue(false);
                const panel = await openPack(await render());
                expect(keepSwitch(panel).checked).toBe(false);
            });

            it('goes back when it could not be saved', async () => {
                vi.spyOn(TestBed.inject(CrashReportService), 'reportRejection').mockReturnValue(() => undefined);
                vi.spyOn(starred('apple'), 'setKeepFavorites').mockRejectedValue(new Error('disk full'));
                const panel = await openPack(await render());
                keepSwitch(panel).click();
                await settle();
                expect(keepSwitch(panel).checked).toBe(true);
            });

            it('with only starred items, says so and stores nothing', async () => {
                const bulk = vi.spyOn(starred('apple', 'oran-berry'), 'depositBagToStorage');
                const panel = await openPack(await render());
                expect(text(panel, '.line')).toBe('story.storage.pack.onlyStarred');
                const store = panel.querySelector<HTMLButtonElement>('.store')!;
                expect([store.disabled, store.getAttribute('aria-disabled')]).toEqual([false, 'true']);
                await press(panel, '.store');
                expect(bulk).not.toHaveBeenCalled();
            });
        });

        describe.each([
            { name: 'Refill quick slots', button: '.refill-quick', method: 'refillQuickSlots', none: 'unset', full: 'full' },
            { name: 'Refill starred items', button: '.refill-starred', method: 'refillFavorites', none: 'starredNone', full: 'starredFull' },
        ] as const)('$name', ({ button, method, none, full }) => {
            /** What the save answers to a press. */
            function refillsWith(answer: BagRefill | Error) {
                sayParams();
                return vi.spyOn(TestBed.inject(SaveService), method).mockImplementation(async () => {
                    if (answer instanceof Error) throw answer;
                    return answer;
                });
            }

            it.each<{ name: string; answer: BagRefill; says: string; saves: number }>([
                {
                    name: 'what came and what fell short, and why',
                    answer: { wanted: 4, filled: [{ itemId: 'berry', qty: 12 }, { itemId: 'band', qty: 1 }], noStorage: ['orb'], noRoom: ['tea', 'seed'] },
                    says: 'story.storage.refill.filled(berry ×12, band ×1) story.storage.refill.noStorage(orb) story.storage.refill.noRoom(tea, seed)',
                    saves: 1,
                },
                {
                    name: 'only what is short when nothing came',
                    answer: { wanted: 1, filled: [], noStorage: ['orb'], noRoom: [] },
                    says: 'story.storage.refill.noStorage(orb)',
                    saves: 0,
                },
                { name: 'that all are full', answer: { wanted: 2, filled: [], noStorage: [], noRoom: [] }, says: `story.storage.refill.${full}`, saves: 0 },
                { name: 'that there is nothing to refill for', answer: { wanted: 0, filled: [], noStorage: [], noRoom: [] }, says: `story.storage.refill.${none}`, saves: 0 },
            ])('says $name, and keeps focus on the button', async ({ answer, says, saves }) => {
                refillsWith(answer);
                const panel = await openPack(await render());
                panel.querySelector<HTMLButtonElement>(button)!.focus();
                await press(panel, button);
                expect(text(panel, '.notice')).toBe(says);
                expect(dirty()).toHaveBeenCalledTimes(saves);
                expect(document.activeElement).toBe(panel.querySelector(button));
            });

            it('a double press asks the save once', async () => {
                const refill = refillsWith({ wanted: 1, filled: [{ itemId: 'berry', qty: 1 }], noStorage: [], noRoom: [] });
                const panel = await openPack(await render());
                panel.querySelector<HTMLButtonElement>(button)!.click();
                await press(panel, button);
                expect(refill).toHaveBeenCalledTimes(1);
            });

            it('says a refill that could not be saved, and lets the player try again', async () => {
                vi.spyOn(TestBed.inject(CrashReportService), 'reportRejection').mockReturnValue(() => undefined);
                const refill = refillsWith(new Error('disk full'));
                const panel = await openPack(await render());
                await press(panel, button);
                expect(text(panel, '.notice')).toBe('story.storage.refill.failed');
                await press(panel, button);
                expect(refill).toHaveBeenCalledTimes(2);
            });

            it('keeps the pane on its pile when a new one lands before it', async () => {
                refillsWith({ wanted: 1, filled: [{ itemId: 'aaa', qty: 1 }], noStorage: [], noRoom: [] });
                const el = await render();
                await openCell(el, 1);
                expect(paneTitle(el)).toBe('apple');
                vi.spyOn(TestBed.inject(SaveService), 'getBag').mockResolvedValue([{ itemId: 'aaa', qty: 1, stickyQty: 0 }, ...BAG]);
                await press(await openPack(el), button);
                expect(cells(el)).toHaveLength(BAG.length + 1);
                expect(paneTitle(el)).toBe('apple');
            });
        });

        it('names as many items as there are quick slots, and counts the rest', async () => {
            sayParams();
            const ids = Array.from({ length: QUICK_SLOT_COUNT + 3 }, (_, i) => `item${i}`);
            vi.spyOn(TestBed.inject(SaveService), 'refillFavorites')
                .mockResolvedValue({ wanted: ids.length, filled: [], noStorage: ids, noRoom: [] });
            const panel = await openPack(await render());
            await press(panel, '.refill-starred');
            expect(text(panel, '.notice')).toBe(`story.storage.refill.noStorage(${ids.slice(0, QUICK_SLOT_COUNT).join(', ')} +3)`);
        });
    });

    it('shows the empty state after depositing the last item', async () => {
        const save = TestBed.inject(SaveService);
        vi.spyOn(save, 'getBag').mockResolvedValueOnce([BAG[0]]).mockResolvedValue([]);
        const deposit = vi.spyOn(save, 'depositToStorage');
        const el = await render();
        await openCell(el, 0);
        actions(el)[0].click();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(el.querySelector('.cell.empty')!.textContent).toContain('story.storage.bagEmpty');
        });
        expect(deposit).toHaveBeenCalledWith('oran-berry', 1);
        expect(TestBed.inject(SyncService).markDirty).toHaveBeenCalled();
        await openSide(el, 'vault');
        expect(cells(el)).toHaveLength(STORED.length + 1);
    });

    it('still offers room and retries a locked withdrawal when the bag is full', async () => {
        const take = vi.spyOn(TestBed.inject(SaveService), 'withdrawLockedFromStorage')
            .mockResolvedValueOnce(false).mockResolvedValueOnce(true);
        const room = vi.spyOn(TestBed.inject(ItemGrantService), 'offerRoomFor')
            .mockResolvedValue(true);
        const el = await render();
        await openSide(el, 'vault');
        await openCell(el, 3);
        actions(el)[0].click();
        await vi.waitFor(() => expect(take).toHaveBeenCalledTimes(2));
        expect(room).toHaveBeenCalledWith('reviver-seed', 1, 'storage');
        fixture.detectChanges();
        expect(el.querySelector('.notice')!.textContent).toContain('story.storage.notice.claimed');
    });

    /**
     * The locked bin is the tail of the vault grid rather than a third
     * windowed list — a third 44px rail for a bin that is empty on most
     * saves. It has to stay distinguishable without colour (1.4.1), which
     * for an icon means the label and the 🔒 marker, not the border tint.
     */
    it('folds the locked bin into the vault grid, in words and not colour alone', async () => {
        const el = await render();
        await openSide(el, 'vault');
        const all = cells(el);
        const locked = all[all.length - 1].querySelector<HTMLButtonElement>('button')!;
        expect(locked.classList.contains('locked')).toBe(true);
        expect(locked.getAttribute('aria-label')).toContain('story.storage.locked');
        expect(locked.querySelector('.mark')).not.toBeNull();
        // The tile says it in words too, under the name.
        expect(locked.querySelector('.detail')!.textContent).toContain('story.storage.locked');
        // …and it is the LAST cell, so the stored items keep their positions.
        expect(all.filter(c => c.querySelector('button.locked'))).toHaveLength(1);
    });

    /**
     * Escape in the pane goes back to the cell. The CDK overlay listens for
     * it on the document, so only stopping propagation keeps a player who is
     * backing out of the pane from closing the whole counter.
     */
    it('comes back to the cell on Escape from the pane, without closing the dialog', async () => {
        const el = await render();
        await openCell(el, 1);
        await openCell(el, 0);
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(document.activeElement).toBe(actions(el)[0]);
        });
        // The overlay's own Escape listener is on the document, so "does it
        // still reach the document" IS the assertion — `cancelBubble` is a
        // reflection jsdom does not keep in step with `stopPropagation`.
        const reachedDocument = vi.fn();
        document.addEventListener('keydown', reachedDocument);
        const event = new KeyboardEvent('keydown', {
            key: 'Escape',
            bubbles: true,
            cancelable: true,
        });
        actions(el)[0].dispatchEvent(event);
        document.removeEventListener('keydown', reachedDocument);
        fixture.detectChanges();
        expect(event.defaultPrevented).toBe(true);
        expect(reachedDocument).not.toHaveBeenCalled();
        expect(TestBed.inject(DialogRef).close).not.toHaveBeenCalled();
        // Focus is back on the cell the pane shows, and the pane stays.
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(document.activeElement).toBe(cells(el)[0].querySelector('button'));
        });
        expect(paneTitle(el)).toBe('oran-berry');
    });

    it('splits base furniture out of the dungeon items with the kind filter', async () => {
        const save = TestBed.inject(SaveService);
        // `stump_chair` is furniture (doc 22 §5.1); the berry is not.
        vi.spyOn(save, 'getBag').mockResolvedValue([
            { itemId: 'oran_berry', qty: 2, stickyQty: 0 },
            { itemId: 'stump_chair', qty: 1, stickyQty: 0 },
        ]);
        const el = await render();
        expect(cells(el)).toHaveLength(2);
        const filter = el.querySelector<HTMLSelectElement>('.filter-input')!;
        expect([...filter.options].map(o => o.value)).toEqual(['all', 'dungeon', 'held', 'exclusive', 'materials', 'crafting', 'furniture']);

        filter.value = 'furniture';
        filter.dispatchEvent(new Event('change'));
        fixture.detectChanges();
        expect(cells(el)).toHaveLength(1);
        expect(cells(el)[0].querySelector('button')!.getAttribute('aria-label')).toContain(
            'Stump Stool',
        );

        filter.value = 'dungeon';
        filter.dispatchEvent(new Event('change'));
        fixture.detectChanges();
        expect(cells(el)).toHaveLength(1);
        expect(cells(el)[0].querySelector('button')!.getAttribute('aria-label')).toContain(
            'Oran Berry',
        );
    });

    /**
     * A tabpanel is only a tab stop when it holds nothing focusable (APG);
     * ours holds a roving grid, which is already its own single stop.
     * `@angular/aria` said otherwise unconditionally and needed patching out
     * (`appPanelNotATabStop`, #219); the shared strip's panel is a plain
     * `<div role="tabpanel">` this dialog writes itself, so it is true by
     * construction now — but it is exactly the kind of thing that comes back
     * when somebody adds a `tabindex` to make scripted focus work, which is
     * why the assertion stays.
     */
    it('keeps the tabpanel out of the tab sequence, leaving the grid as the tab stop', async () => {
        const el = await render();
        const pane = el.querySelector<HTMLElement>('[role="tabpanel"]')!;
        expect(pane.querySelector('[role="grid"]')).not.toBeNull();
        expect(pane.getAttribute('tabindex')).toBeNull();

        // One tab stop inside the grid, and it is the roving cursor's cell;
        // the detail pane beside it holds the moves (and the picker's number).
        const stops = [...pane.querySelectorAll<HTMLElement>('.grid [tabindex="0"]')];
        expect(stops).toHaveLength(1);
        expect(cells(el)[0].contains(stops[0])).toBe(true);
    });

    it('declares the tab strip and the grid as arrow owners', async () => {
        const el = await render();
        // The strip says so itself (and the pane's quantity spinbutton for
        // its own Up/Down); the grid says so by being a role="grid", which
        // DialogService's ARROW_OWNER_SELECTOR already matches.
        const owners = [...el.querySelectorAll('[data-pmd-arrow-owner]')];
        expect(owners.filter(owner => !owner.closest('.panel'))).toHaveLength(1);
        const grid = el.querySelector('.grid')!;
        expect(grid.getAttribute('role')).toBe('grid');
        expect(grid.getAttribute('aria-label')).toBeTruthy();
        expect(grid.getAttribute('aria-rowcount')).toBe('1');
        expect(grid.getAttribute('aria-colcount')).toBe(String(BALANCE.iconGridColumns));
    });

    /**
     * The pane follows the CURSOR, which focus and a press move and a pointer
     * passing over does not, so a mouse can travel to the pane's buttons
     * without the pane switching to whatever it crossed, and a tap never
     * pre-selects before its own activation (§3.4).
     */
    it('keeps the pane on the cursor pile while a pointer passes over others', async () => {
        const el = await render();
        const second = cells(el)[1].querySelector<HTMLButtonElement>('button')!;
        expect(paneTitle(el)).toBe('oran-berry');

        pointerEnter(second, 'touch');
        pointerEnter(second, 'mouse');
        fixture.detectChanges();
        expect(paneTitle(el)).toBe('oran-berry');

        // Focus moves it, which is what keeps the details reachable from a
        // keyboard and a controller.
        second.focus();
        fixture.detectChanges();
        expect(paneTitle(el)).toBe('apple');
        cells(el)[0].querySelector<HTMLButtonElement>('button')!.focus();
        fixture.detectChanges();
        expect(paneTitle(el)).toBe('oran-berry');
    });

    /**
     * One place for an item's details (owner, 2026-11-13, at the Kecleon
     * counter, and storage reads like it since 2026-11-21): the description
     * is the pane's alone. No footer line repeats it, and no hover card pops
     * out over the grid for a mouse.
     */
    it('draws the description once, in the pane, and opens no hover card', async () => {
        media.set(FINE_POINTER_QUERY, true);
        const el = await render();
        const appRef = TestBed.inject(ApplicationRef);
        expect(el.querySelector('.panel-desc')).not.toBeNull();
        expect(el.querySelector('.info')).toBeNull();
        expect(el.querySelector('[role="note"]')).toBeNull();
        vi.useFakeTimers();
        try {
            const button = cells(el)[1].querySelector<HTMLElement>('button')!;
            button.dispatchEvent(new Event('pointerover', { bubbles: true }));
            pointerEnter(button, 'mouse');
            button.focus();
            fixture.detectChanges();
            appRef.tick();
            vi.advanceTimersByTime(BALANCE.hoverDetailOpenDelayMs * 2);
            fixture.detectChanges();
            appRef.tick();
            expect(document.querySelector('app-pmd-hover-detail-panel')).toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });

    /**
     * Portrait on a narrow screen: the pane goes UNDER the shelf, a thumb's
     * reach from it, the Kecleon counter's phone layout (the shared item
     * shelf's), and back beside it for landscape.
     */
    /**
     * A phone held sideways (ticket 5245: the shelf had 34 px at 844x390).
     * On a short screen the chrome folds into two rows: the filter beside
     * the tabs, the counters and the store-or-refill button beside the page rail;
     * the footer band is quiet, and the tiles are the short ones. The title
     * stays: the frame pins it beside the X there (its fill mode). Back on a tall screen everything is where it was.
     */
    it('folds its chrome into two rows on a short screen, and unfolds it again', async () => {
        const el = await render();
        const frame = el.querySelector<HTMLElement>('app-pmd-dialog-frame')!;
        const grid = el.querySelector<HTMLElement>('.grid')!;
        expect(el.querySelector('.head-row .filter')).toBeNull();
        expect(el.querySelector('.pane ~ .filter, .filter')).not.toBeNull();
        expect(el.querySelector('.footer .actions .pack-bag')).not.toBeNull();
        expect(el.querySelector('.shelf-foot.row')).toBeNull();
        expect(el.querySelector('h2.title')!.classList.contains('sr-only')).toBe(false);
        expect(grid.style.getPropertyValue('--pmd-tile-h')).toBe('46px');

        media.set(UI_SHORT_SCREEN_QUERY, true);
        fixture.detectChanges();
        await settle();
        expect(frame.classList.contains('short')).toBe(true);
        expect(frame.classList.contains('quiet-foot')).toBe(true);
        // The title stays on screen: the frame fills a phone and pins it
        // beside the X, a row it keeps either way.
        expect(el.querySelector('h2.title')!.classList.contains('sr-only')).toBe(false);
        expect(el.querySelectorAll('.filter')).toHaveLength(1);
        expect(el.querySelector('.head-row .filter select')).not.toBeNull();
        expect(el.querySelectorAll('lib-game-search')).toHaveLength(1);
        expect(el.querySelector('.head-row lib-game-search')).not.toBeNull();
        const foot = el.querySelector<HTMLElement>('.shelf-foot.row')!;
        expect(foot.querySelector('.section')).not.toBeNull();
        expect(foot.querySelector('app-pmd-cursor-rail')).not.toBeNull();
        expect(foot.querySelector('.pack-bag')).not.toBeNull();
        expect(el.querySelector('.footer .actions')).toBeNull();
        expect(el.querySelectorAll('.pack-bag')).toHaveLength(1);
        expect(el.querySelector<HTMLElement>('.grid')!.style.getPropertyValue('--pmd-tile-h')).toBe('40px');
        // Where the frame fills the phone, the shelf takes what the screen
        // has left (fillBody="rest"), down to two rows of those tiles and
        // the foot row: 2 x 40 + 4 between, a px of slack, 48 real px.
        expect(frame.classList.contains('fill-body-rest')).toBe(true);
        expect(SHORT_SHELF_MIN_ROWS).toBe(2);
        expect(frame.style.getPropertyValue('--pmd-frame-fill-body-min').replace(/\s+/g, ' ')).toBe(
            `calc(85px + ${SHORT_SHELF_FOOT_REAL_PX} * var(--ui-real-px, 1px))`,
        );

        media.set(UI_SHORT_SCREEN_QUERY, false);
        fixture.detectChanges();
        await settle();
        expect(frame.style.getPropertyValue('--pmd-frame-fill-body-min')).toBe('');
        expect(el.querySelector('.head-row .filter')).toBeNull();
        expect(el.querySelector('.head-row lib-game-search')).toBeNull();
        expect(el.querySelectorAll('lib-game-search')).toHaveLength(1);
        expect(el.querySelector('.footer .actions .pack-bag')).not.toBeNull();
        expect(el.querySelector('.shelf-foot.row')).toBeNull();
    });

    it('puts the detail pane under the grid in portrait, and beside it for landscape', async () => {
        const el = await render();
        const shelf = el.querySelector<HTMLElement>('app-pmd-item-shelf')!;
        expect(shelf.classList.contains('stacked')).toBe(false);

        media.set(PORTRAIT_DETAIL_QUERY, true);
        fixture.detectChanges();
        expect(shelf.classList.contains('stacked')).toBe(true);
        expect(el.querySelectorAll('.panel')).toHaveLength(1);
        // After the grid in the document either way: beside it, or under it.
        expect(el.querySelector('.grid')!.compareDocumentPosition(el.querySelector('.panel')!)).toBe(
            Node.DOCUMENT_POSITION_FOLLOWING,
        );

        media.set(PORTRAIT_DETAIL_QUERY, false);
        fixture.detectChanges();
        expect(shelf.classList.contains('stacked')).toBe(false);
    });

    /**
     * The owner's ask (2026-09-29): "its annoying to hover each then click
     * the item then move the cursor down to deposit/withdraw." Y / F moves
     * one copy straight from a focused cell, through the same `act` as the
     * pane's buttons, and the pane's hint names the key. What is asserted is
     * that each input reaches the right SaveService call; the directive's
     * own spec owns the mechanics.
     */
    describe('the shortcut and the pane', () => {
        let pad: Subject<{ action: string; type: 'down' | 'up' }>;

        /**
         * The real DialogService, fed by a pad the test presses. Built
         * BEFORE the dialog, so the service and the grid both subscribe to
         * this stream; `drivesInput` is told yes because no CDK dialog is
         * open around a fixture.
         */
        function wirePad(): DialogService {
            pad = new Subject();
            vi.spyOn(TestBed.inject(LibGamepadService), 'buttonEvents').mockReturnValue(
                pad as unknown as ReturnType<LibGamepadService['buttonEvents']>,
            );
            const dialogs = TestBed.inject(DialogService);
            const drives = dialogs.drivesInput.bind(dialogs);
            vi.spyOn(dialogs, 'drivesInput').mockImplementation(element =>
                element?.classList.contains('grid') ? true : drives(element),
            );
            return dialogs;
        }

        function tick(): void {
            fixture.detectChanges();
            TestBed.inject(ApplicationRef).tick();
        }

        function press(action: string): void {
            pad.next({ action, type: 'down' });
            pad.next({ action, type: 'up' });
            tick();
        }

        /**
         * The counter in a real dialog, with the pane of its first pile open
         * and focus on the pane's first move: one step back is the pile, and
         * only the next one is out of the window.
         */
        for (const [key, back] of [
            ['the pad’s B', () => press('pmdDialogCancel')],
            ['Escape', () => {
                document.activeElement!.dispatchEvent(
                    // The CDK's overlays read keyCode.
                    new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true, cancelable: true }),
                );
                tick();
            }],
        ] as const) {
            it(`steps back from the pane to the open item on ${key}, and closes only from the list`, async () => {
                const dialogs = wirePad();
                const ref = dialogs.open(StorageDialogComponent);
                onTestFinished(() => dialogs.closeAll());
                const closed = vi.fn();
                ref.closed.subscribe(closed);
                const el = ref.overlayRef.overlayElement;
                // `tick` and `settle` look after a fixture; this dialog is the app's.
                fixture = { detectChanges: () => TestBed.inject(ApplicationRef).tick() } as typeof fixture;
                await settle();
                // The vault's third pile, so "the first tile" cannot pass for it.
                el.querySelector<HTMLButtonElement>('[role="tab"]:nth-child(2)')!.click();
                await settle();
                widget(el, 2).focus();
                tick();
                press('pmdDialogConfirm');
                await vi.waitFor(() => expect(document.activeElement).toBe(actions(el)[0]));
                // Any control of the pane, not only the one it opens on.
                press('pmdDialogRight');
                expect(el.querySelector('.panel')!.contains(document.activeElement)).toBe(true);

                back();
                await settle();
                expect(closed).not.toHaveBeenCalled();
                expect(document.activeElement).toBe(widget(el, 2));
                expect(paneTitle(el)).toBe('reviver-seed');

                back();
                await settle();
                expect(closed).toHaveBeenCalledTimes(1);
            });
        }

        /** The save can take a second in a busy town, and the player does not wait for it. */
        it('leaves focus on the item when the player steps back before the move is saved (nightly 2026-12-28)', async () => {
            let saved!: (moved: boolean) => void;
            vi.spyOn(TestBed.inject(SaveService), 'depositToStorage').mockReturnValue(
                new Promise<boolean>(resolve => { saved = resolve; }),
            );
            const dialogs = wirePad();
            const ref = dialogs.open(StorageDialogComponent);
            onTestFinished(() => dialogs.closeAll());
            const closed = vi.fn();
            ref.closed.subscribe(closed);
            const el = ref.overlayRef.overlayElement;
            fixture = { detectChanges: () => TestBed.inject(ApplicationRef).tick() } as typeof fixture;
            await settle();
            widget(el, 0).focus();
            tick();
            press('pmdDialogConfirm');
            await vi.waitFor(() => expect(document.activeElement).toBe(actions(el)[0]));
            press('pmdDialogConfirm');
            press('pmdDialogCancel');
            await settle();
            expect(document.activeElement).toBe(widget(el, 0));

            saved(true);
            await settle();
            expect(el.textContent).toContain('story.storage.notice.stored');
            expect(document.activeElement).toBe(widget(el, 0));
            press('pmdDialogCancel');
            await settle();
            expect(closed).toHaveBeenCalledTimes(1);
        });

        function widget(el: HTMLElement, at: number): HTMLButtonElement {
            return cells(el)[at].querySelector<HTMLButtonElement>('button')!;
        }

        it('refuses the shortcut for a stuck pile and deposits one from a loose one', async () => {
            const deposit = vi.spyOn(TestBed.inject(SaveService), 'depositToStorage');
            wirePad();
            const el = await render();
            widget(el, 1).focus();
            tick();
            // Apple ×3, all stuck: the pane's one move is refused and names
            // no shortcut, and Y moves nothing.
            expect(actions(el)).toHaveLength(1);
            expect(actions(el)[0].textContent!.trim()).toBe('story.storage.deposit');
            expect(actions(el)[0].disabled).toBe(true);
            press('pmdHoverDetailPrimary');
            await settle();
            expect(deposit).not.toHaveBeenCalled();
            expect(document.activeElement).toBe(widget(el, 1));

            widget(el, 0).focus();
            tick();
            // "F on the shelf: Deposit ×1", on its own line after the moves.
            expect(el.querySelector('.panel-actions + .panel-hint-line .panel-hint')!.textContent).toContain('story.shop.grid.shortcut');
            press('pmdHoverDetailPrimary');
            await settle();
            expect(deposit).toHaveBeenCalledWith('oran-berry', 1);
        });

        it('withdraws the focused cell on the pad’s Y and on F, with focus left on the cell', async () => {
            const withdraw = vi.spyOn(TestBed.inject(SaveService), 'withdrawFromStorage');
            wirePad();
            const el = await render();
            await openSide(el, 'vault');
            widget(el, 1).focus();
            tick();

            press('pmdHoverDetailPrimary');
            await settle();
            expect(withdraw).toHaveBeenCalledWith('apple', 1);

            widget(el, 1).dispatchEvent(
                new KeyboardEvent('keydown', { key: 'f', bubbles: true, cancelable: true }),
            );
            await settle();
            expect(withdraw).toHaveBeenCalledTimes(2);
            expect(document.activeElement).toBe(widget(el, 1));
        });

        /** A tap selects the cell into the pane, which carries the moves (and the picker). */
        it('shows the moves in the pane after a tap, with the picker', async () => {
            const withdraw = vi.spyOn(TestBed.inject(SaveService), 'withdrawFromStorage');
            const el = await render();
            await openSide(el, 'vault');
            pointerEnter(widget(el, 0), 'touch');
            await openCell(el, 0);
            expect(document.querySelector('app-pmd-hover-detail-panel')).toBeNull();
            expect(el.querySelector('[role="spinbutton"]')).not.toBeNull();
            expect(actions(el).map(b => b.textContent!.trim())).toEqual([
                'story.storage.withdraw-some',
                'story.storage.withdraw-all',
            ]);
            actions(el)[1].click();
            await settle();
            expect(withdraw).toHaveBeenCalledWith('oran-berry', 40);
        });
    });

    /**
     * The counters (doc 57): the bag's slots on "Your bag", and on "In
     * storage" the two storage limits the filter is showing. Rendered
     * through the REAL en.json, so a counter that lost its key, or a locked
     * note gone back to inline English, fails on the words.
     */
    describe('the limit counters', () => {
        beforeEach(() => {
            TestBed.overrideProvider(TranslationService, { useValue: { instant: logText } });
        });

        /** Each counter on the vault header: its pool, what is shown, what is read out. */
        function counters(el: HTMLElement) {
            return [...el.querySelectorAll<HTMLElement>('h3.section .counter')].map(counter => ({
                pool: counter.dataset['pool'],
                shown: [...counter.querySelectorAll('[aria-hidden="true"]')]
                    .map(node => node.textContent!.trim())
                    .join(' '),
                read: [...counter.querySelectorAll('.sr-only')]
                    .map(node => node.textContent!.trim())
                    .join(' '),
            }));
        }

        function filterTo(el: HTMLElement, kind: string): void {
            const filter = el.querySelector<HTMLSelectElement>('.filter-input')!;
            filter.value = kind;
            filter.dispatchEvent(new Event('change'));
            fixture.detectChanges();
        }

        it('counts the bag in slots against its cap on "Your bag"', async () => {
            // Four full stacks of berries are four slots and a stool is one: five, not one a copy.
            vi.spyOn(TestBed.inject(SaveService), 'getBag').mockResolvedValue([
                { itemId: 'oran_berry', qty: 4 * bagLimitFor('oran_berry')!, stickyQty: 0 },
                { itemId: 'stump_chair', qty: 1, stickyQty: 0 },
            ]);
            const el = await render();
            const head = el.querySelector('h3.section')!;
            expect(head.querySelector('[aria-hidden="true"]')!.textContent!.trim()).toBe(
                logText('capacity.bag', { used: 5, max: 40 }),
            );
            expect(head.querySelector('.sr-only')!.textContent!.trim()).toBe(
                logText('capacity.aria.bag', { used: 5, max: 40 }),
            );
            // The storage limits are the other tab's.
            expect(counters(el)).toEqual([]);
        });

        it('shows every storage limit under "Everything", and each filter its own', async () => {
            vi.spyOn(TestBed.inject(SaveService), 'getStorageUsage').mockResolvedValue({
                kangaskhan: { used: 47, cap: 200, locked: 0 },
                home: { used: 12, cap: 500, locked: 0 },
                materials: { used: 30, cap: 999, locked: 0 },
                exclusive: { used: 95, cap: 2000, locked: 0 },
            });
            const el = await render();
            await openSide(el, 'vault');
            const kangaskhan = {
                pool: 'kangaskhan',
                shown: logText('capacity.kangaskhan', { used: 47, max: 200 }),
                read: logText('capacity.aria.kangaskhan', { used: 47, max: 200 }),
            };
            const exclusive = {
                pool: 'exclusive',
                shown: logText('capacity.exclusive', { used: 95, max: 2000 }),
                read: logText('capacity.aria.exclusive', { used: 95, max: 2000 }),
            };
            const home = {
                pool: 'home',
                shown: logText('capacity.home', { used: 12, max: 500 }),
                read: logText('capacity.aria.home', { used: 12, max: 500 }),
            };
            const materials = {
                pool: 'materials',
                shown: logText('capacity.materials', { used: 30, max: 999 }),
                read: logText('capacity.aria.materials', { used: 30, max: 999 }),
            };
            expect(counters(el)).toEqual([kangaskhan, exclusive, home, materials]);
            expect(el.querySelector('h3.section')!.textContent).toContain(logText('story.storage.vault'));

            filterTo(el, 'furniture');
            expect(counters(el)).toEqual([home]);
            filterTo(el, 'materials');
            expect(counters(el)).toEqual([materials]);
            filterTo(el, 'dungeon');
            expect(counters(el)).toEqual([kangaskhan]);
            filterTo(el, 'held');
            expect(counters(el)).toEqual([kangaskhan]);
            filterTo(el, 'exclusive');
            expect(counters(el)).toEqual([exclusive]);
            filterTo(el, 'crafting');
            expect(counters(el)).toEqual([kangaskhan, home, materials]);
            filterTo(el, 'all');
            expect(counters(el)).toEqual([kangaskhan, exclusive, home, materials]);
        });

        it('gives each limit its own locked note, through the language pack', async () => {
            vi.spyOn(TestBed.inject(SaveService), 'getStorageUsage').mockResolvedValue({
                kangaskhan: { used: 47, cap: 200, locked: 4 },
                home: { used: 500, cap: 500, locked: 2 },
                materials: { used: 0, cap: 999, locked: 0 },
                exclusive: { used: 0, cap: 2000, locked: 0 },
            });
            const el = await render();
            await openSide(el, 'vault');
            const notes = () =>
                [...el.querySelectorAll<HTMLElement>('.counter .locked-note')].map(note => ({
                    pool: note.closest<HTMLElement>('.counter')!.dataset['pool'],
                    text: note.textContent!.trim(),
                }));
            expect(notes()).toEqual([
                { pool: 'kangaskhan', text: `· ${logText('story.storage.lockedNote', { n: 4 })}` },
                { pool: 'home', text: `· ${logText('story.storage.lockedNote', { n: 2 })}` },
            ]);
            const [kangaskhan, , home] = counters(el);
            expect(kangaskhan.read).toContain(logText('capacity.locked', { n: 4 }));
            expect(home.read).toContain(logText('capacity.locked', { n: 2 }));

            // Each note follows its own counter through the filter.
            filterTo(el, 'furniture');
            expect(notes()).toEqual([
                { pool: 'home', text: `· ${logText('story.storage.lockedNote', { n: 2 })}` },
            ]);
        });

        it('shows no locked note on a limit with nothing waiting', async () => {
            vi.spyOn(TestBed.inject(SaveService), 'getStorageUsage').mockResolvedValue({
                kangaskhan: { used: 47, cap: 200, locked: 4 },
                home: { used: 12, cap: 500, locked: 0 },
                materials: { used: 0, cap: 999, locked: 0 },
                exclusive: { used: 0, cap: 2000, locked: 0 },
            });
            const el = await render();
            await openSide(el, 'vault');
            const home = el.querySelector('.counter[data-pool="home"]')!;
            expect(home.querySelector('.locked-note')).toBeNull();
            expect(home.querySelectorAll('.sr-only')).toHaveLength(1);
        });
    });

    /**
     * Withdraw all (owner, 2026-12-06): the pile's total is already in the
     * pane's heading and on the stepper, so the button just says "Withdraw
     * all". Its accessible name still carries the count and the item.
     */
    it('labels Withdraw all without the count, and reads the count out', async () => {
        TestBed.overrideProvider(TranslationService, { useValue: { instant: logText } });
        const el = await render();
        await openSide(el, 'vault');
        await openCell(el, 0);
        const all = actions(el)[1];
        expect(all.textContent!.trim()).toBe('Withdraw all');
        expect(all.getAttribute('aria-label')).toBe(
            logText('story.storage.withdraw-all-aria', { count: 40, item: paneTitle(el) }),
        );
        expect(all.getAttribute('aria-label')).toContain('40');
    });

    describe('the storage subsets', () => {
        const ROWS = [
            { itemId: 'oran_berry', qty: 4, stickyQty: 0 },
            { itemId: 'power_band', qty: 1, stickyQty: 0 },
            { itemId: 'wood', qty: 30, stickyQty: 0 },
            { itemId: 'chisel', qty: 1, stickyQty: 0 },
            { itemId: 'stump_chair', qty: 1, stickyQty: 0 },
            { itemId: 'garden_sunflower', qty: 1, stickyQty: 0 },
            { itemId: 'watering_can', qty: 1, stickyQty: 0 },
            { itemId: 'reviver_seed', qty: 3, stickyQty: 0 },
        ];
        function filter(el: HTMLElement, kind: string): void {
            const select = el.querySelector<HTMLSelectElement>('.filter-input')!;
            select.value = kind;
            select.dispatchEvent(new Event('change'));
            fixture.detectChanges();
        }
        function shownIds(): string[] {
            return fixture.debugElement.query(By.directive(PmdIconGridDirective))
                .injector.get(PmdIconGridDirective).items().map((cell: { itemId: string }) => cell.itemId);
        }
        it('shows actual categories and recipe inputs on both sides and their capacity pools', async () => {
            const save = TestBed.inject(SaveService);
            vi.spyOn(save, 'getBag').mockResolvedValue(ROWS);
            vi.spyOn(save, 'getStorage').mockResolvedValue(ROWS.map(row => ({ ...row, lockedQty: 0 })));
            const el = await render();
            for (const side of ['bag', 'vault'] as const) {
                await openSide(el, side);
                for (const [kind, ids] of [
                    ['all', ROWS.map(row => row.itemId)],
                    ['dungeon', ['oran_berry', 'reviver_seed']],
                    ['held', ['power_band']],
                    // The Oran Berry is a recipe input since crafting v2's berry baskets.
                    ['crafting', ['oran_berry', 'wood', 'chisel', 'watering_can', 'reviver_seed']],
                    ['materials', ['wood']],
                    ['furniture', ['stump_chair', 'garden_sunflower', 'watering_can']],
                ] as const) {
                    filter(el, kind);
                    expect(shownIds()).toEqual(ids);
                    if (side === 'vault') {
                        const pools = [...el.querySelectorAll<HTMLElement>('.counter[data-pool]')].map(node => node.dataset['pool']);
                        expect(pools).toEqual(
                            kind === 'all' ? ['kangaskhan', 'exclusive', 'home', 'materials']
                                : kind === 'crafting' ? ['kangaskhan', 'home', 'materials']
                                : kind === 'furniture' ? ['home']
                                    : kind === 'materials' ? ['materials']
                                        : ['kangaskhan'],
                        );
                    }
                }
            }
        });

        it('lists exclusive items in a view of their own, and a full shelf does not say to rank up', async () => {
            const save = TestBed.inject(SaveService);
            vi.spyOn(save, 'getBag').mockResolvedValue([
                { itemId: 'joy_globe', qty: 1, stickyQty: 0 },
                { itemId: 'power_band', qty: 1, stickyQty: 0 },
            ]);
            vi.spyOn(save, 'depositToStorage').mockResolvedValue(false);
            const el = await render();
            filter(el, 'exclusive');
            expect(shownIds()).toEqual(['joy_globe']);
            filter(el, 'dungeon');
            expect(shownIds()).toEqual([]);
            const dialog = fixture.componentInstance as unknown as {
                deposit(cell: { itemId: string; name: string; qty: number; stickyQty: number }): Promise<void>;
                notice(): string;
            };
            for (const [itemId, line] of [
                ['joy_globe', 'story.storage.notice.shelfFull'],
                ['wood', 'story.storage.notice.shelfFull'],
                ['stump_chair', 'story.storage.home.full'],
                ['power_band', 'story.storage.notice.vaultFull'],
            ]) {
                await dialog.deposit({ itemId, name: itemId, qty: 1, stickyQty: 0 });
                expect(dialog.notice(), itemId).toContain(line);
            }
        });

        it('names an empty filtered view instead of claiming the whole bag is empty', async () => {
            TestBed.overrideProvider(TranslationService, { useValue: { instant: logText } });
            vi.spyOn(TestBed.inject(SaveService), 'getBag').mockResolvedValue([ROWS[0]]);
            const el = await render();
            filter(el, 'furniture');
            expect(cells(el)).toHaveLength(1); // the Aria grid's empty placeholder
            expect(el.querySelector('.cell.empty')!.textContent!.trim()).toBe(logText('story.storage.filter.empty', { kind: logText('story.storage.filter.furniture') }));
        });

        it('says where a Crafting Table that is not out is, at the furniture, at the crafting goods and to a search for it', async () => {
            const tableWaits = vi.fn(async () => true);
            TestBed.overrideProvider(PrizeHomeLoader, { useValue: { tableWaits } });
            const el = await render();
            const note = () => el.querySelector('.notice')?.textContent?.trim();
            expect(note()).toBeUndefined();
            for (const kind of ['furniture', 'crafting']) {
                filter(el, kind);
                expect(note(), kind).toBe('packRooms.stay.tableWaits');
            }
            filter(el, 'dungeon');
            expect(note()).toBeUndefined();
            const look = (query: string) => {
                (fixture.componentInstance as unknown as { setQuery(value: string): void }).setQuery(query);
                fixture.detectChanges();
            };
            look('craft');
            expect(note()).toBe('packRooms.stay.tableWaits');
            look('berry');
            expect(note()).toBeUndefined();
        });

        it('keeps home subsets inside the home pool, including recipe-input exceptions', async () => {
            TestBed.overrideProvider(DIALOG_DATA, { useValue: { scope: 'home' } });
            vi.spyOn(TestBed.inject(SaveService), 'getBag').mockResolvedValue(ROWS);
            const el = await render();
            filter(el, 'crafting');
            expect(shownIds()).toEqual(['wood', 'chisel', 'watering_can']);
            filter(el, 'materials');
            expect(shownIds()).toEqual(['wood']);
            filter(el, 'furniture');
            expect(shownIds()).toEqual(['stump_chair', 'garden_sunflower', 'watering_can']);
            filter(el, 'base');
            expect(shownIds()).toEqual(ROWS.filter(row => !['oran_berry', 'power_band', 'reviver_seed'].includes(row.itemId)).map(row => row.itemId));
        });

        it('resets a paginated cursor and quantity panel, then transfers the visible real item', async () => {
            const save = TestBed.inject(SaveService);
            // Enough real dungeon rows to put the cursor beyond the first page.
            const dungeonIds = Object.keys(ITEM_CONFIGS).filter(id => matchesStorageKind(id, 'dungeon') && !matchesStorageKind(id, 'crafting')).slice(0, WINDOW + 2);
            expect(dungeonIds.length).toBeGreaterThan(WINDOW);
            const rows = [...dungeonIds.map(itemId => ({ itemId, qty: 4, stickyQty: 0 })), ROWS[2]];
            vi.spyOn(save, 'getBag').mockResolvedValue(rows);
            vi.spyOn(save, 'getStorage').mockResolvedValue(rows.map(row => ({ ...row, lockedQty: 0 })));
            const deposit = vi.spyOn(save, 'depositToStorage');
            const withdraw = vi.spyOn(save, 'withdrawFromStorage');
            const el = await render();
            let grid = fixture.debugElement.query(By.directive(PmdIconGridDirective)).injector.get(PmdIconGridDirective);
            grid.pointTo(WINDOW);
            fixture.detectChanges();
            await openCell(el, 0);
            el.querySelectorAll<HTMLButtonElement>('.lib-game-stepper__step')[1].click();
            fixture.detectChanges();
            expect(el.querySelector('[role="spinbutton"]')!.getAttribute('aria-valuenow')).toBe('2');
            filter(el, 'crafting');
            expect(grid.cursor()).toBe(0);
            expect(shownIds()).toEqual(['wood']);
            // The pane now shows the filtered list's first pile, picked from one.
            expect(paneTitle(el)).toBe('Wood');
            expect(el.querySelector('[role="spinbutton"]')!.getAttribute('aria-valuenow')).toBe('1');
            await openCell(el, 0);
            el.querySelectorAll<HTMLButtonElement>('.lib-game-stepper__step')[1].click();
            fixture.detectChanges();
            actions(el)[0].click();
            await settle();
            expect(deposit).toHaveBeenCalledWith('wood', 2);
            await openSide(el, 'vault');
            filter(el, 'all');
            grid = fixture.debugElement.query(By.directive(PmdIconGridDirective)).injector.get(PmdIconGridDirective);
            grid.pointTo(WINDOW);
            fixture.detectChanges();
            filter(el, 'crafting');
            expect(grid.cursor()).toBe(0);
            await openCell(el, 0);
            actions(el)[1].click();
            await settle();
            expect(withdraw).toHaveBeenCalledWith('wood', 30);
        });
    });

    /**
     * The search (owner, 2026-12-09): typing narrows both tabs by item name,
     * within the chosen kind; a clear button and Escape empty it; the empty
     * cell says nothing matches; a pad types through Team Talk's keys under
     * an input claim. The matching itself is `storage-search.spec.ts`'s;
     * this is the dialog's half: the wiring, the words, focus and keys.
     */
    describe('favorites', () => {
        function star(el: HTMLElement): HTMLButtonElement {
            return el.querySelector<HTMLButtonElement>('.panel-actions .star')!;
        }

        /** The open side's piles in reading order, by name. */
        function names(el: HTMLElement): string[] {
            return cells(el).map(c => c.querySelector('.name')!.textContent!.trim());
        }

        function starred(...ids: string[]): void {
            vi.spyOn(TestBed.inject(SaveService), 'getFavoriteItems').mockResolvedValue(new Set(ids));
        }

        it('lists the starred items first on both sides, marked by a glyph and a word', async () => {
            starred('reviver-seed', 'apple', 'an-item-from-a-newer-build');
            const el = await render();
            expect(names(el)).toEqual(['apple', 'oran-berry']);
            const [apple, oran] = cells(el).map(c => c.querySelector('button')!);
            expect(apple.querySelector('.flag.favorite')!.textContent).toBe('★');
            expect(apple.getAttribute('aria-label')).toContain('story.register.cell.favorite');
            expect(oran.querySelector('.flag')).toBeNull();
            expect(oran.getAttribute('aria-label')).not.toContain('story.register.cell.favorite');

            await openSide(el, 'vault');
            // The locked copies are the same item, so they are starred too.
            expect(names(el)).toEqual(['apple', 'reviver-seed', 'reviver-seed', 'oran-berry']);
        });

        it('stars the pile in the pane: written, moved to the top, the pane and focus still on it', async () => {
            const save = vi.spyOn(TestBed.inject(SaveService), 'setFavoriteItem');
            const el = await render();
            await openSide(el, 'vault');
            await openCell(el, 2);
            expect(paneTitle(el)).toBe('reviver-seed');
            expect(star(el).getAttribute('aria-pressed')).toBe('false');
            expect(star(el).textContent!.trim()).toBe('☆');
            expect(star(el).getAttribute('aria-label')).toBe('set_out.row.favorite');
            star(el).focus();
            star(el).click();
            await settle();
            expect(save).toHaveBeenCalledWith('reviver-seed', true);
            expect(TestBed.inject(SyncService).markDirty).toHaveBeenCalledTimes(1);
            expect(names(el)).toEqual(['reviver-seed', 'reviver-seed', 'oran-berry', 'apple']);
            expect(paneTitle(el)).toBe('reviver-seed');
            expect(star(el).getAttribute('aria-pressed')).toBe('true');
            expect(star(el).textContent!.trim()).toBe('★');
            expect(document.activeElement).toBe(star(el));

            star(el).click();
            await settle();
            expect(save).toHaveBeenLastCalledWith('reviver-seed', false);
            expect(names(el)).toEqual(['oran-berry', 'apple', 'reviver-seed', 'reviver-seed']);
            expect(paneTitle(el)).toBe('reviver-seed');
            expect(document.activeElement).toBe(star(el));
        });

        it('takes the star back and says so when there is no room for another', async () => {
            vi.spyOn(TestBed.inject(SaveService), 'setFavoriteItem').mockResolvedValue(false);
            const el = await render();
            await openCell(el, 1);
            star(el).click();
            await settle();
            expect(star(el).getAttribute('aria-pressed')).toBe('false');
            expect(names(el)).toEqual(['oran-berry', 'apple']);
            expect(paneTitle(el)).toBe('apple');
            expect(el.querySelector('.notice')!.textContent).toContain('story.storage.favorite.full');
            expect(TestBed.inject(SyncService).markDirty).not.toHaveBeenCalled();
        });

        it('still lists the items, with a star that does nothing, when the stars could not be read', async () => {
            vi.spyOn(TestBed.inject(SaveService), 'getFavoriteItems').mockRejectedValue(new Error('closed'));
            const save = vi.spyOn(TestBed.inject(SaveService), 'setFavoriteItem');
            const el = await render();
            expect(names(el)).toEqual(['oran-berry', 'apple']);
            await openCell(el, 0);
            expect(star(el).getAttribute('aria-disabled')).toBe('true');
            star(el).click();
            await settle();
            expect(save).not.toHaveBeenCalled();
        });
    });

    describe('the search', () => {
        const ROWS = [
            { itemId: 'oran_berry', qty: 4, stickyQty: 0 },
            { itemId: 'power_band', qty: 1, stickyQty: 0 },
            { itemId: 'wood', qty: 30, stickyQty: 0 },
            { itemId: 'stump_chair', qty: 1, stickyQty: 0 },
            { itemId: 'watering_can', qty: 1, stickyQty: 0 },
            { itemId: 'reviver_seed', qty: 3, stickyQty: 0 },
        ];

        /**
         * The dialog over ROWS on both sides. Stubbed here rather than in a
         * beforeEach, so a test can still override a provider first.
         */
        async function renderRows(): Promise<HTMLElement> {
            const save = TestBed.inject(SaveService);
            vi.spyOn(save, 'getBag').mockResolvedValue(ROWS);
            vi.spyOn(save, 'getStorage').mockResolvedValue(ROWS.map(row => ({ ...row, lockedQty: 0 })));
            return render();
        }

        function field(el: HTMLElement): HTMLInputElement {
            return el.querySelector<HTMLInputElement>('lib-game-search input[type="search"]')!;
        }

        function clearButton(el: HTMLElement): HTMLButtonElement | null {
            return el.querySelector<HTMLButtonElement>('lib-game-search .lib-game-search__clear');
        }

        function type(el: HTMLElement, text: string): void {
            field(el).value = text;
            field(el).dispatchEvent(new Event('input', { bubbles: true }));
            fixture.detectChanges();
        }

        function filter(el: HTMLElement, kind: string): void {
            const select = el.querySelector<HTMLSelectElement>('.filter-input')!;
            select.value = kind;
            select.dispatchEvent(new Event('change'));
            fixture.detectChanges();
        }

        function shownIds(): string[] {
            return fixture.debugElement.query(By.directive(PmdIconGridDirective))
                .injector.get(PmdIconGridDirective).items().map((cell: { itemId: string }) => cell.itemId);
        }

        function status(el: HTMLElement): string {
            return el.querySelector('p.sr-only[role="status"]')!.textContent!.trim();
        }

        it('is a labelled ngx-ui search field beside the kind filter, empty at first', async () => {
            const el = await renderRows();
            const search = el.querySelector('.finders lib-game-search')!;
            expect(search).not.toBeNull();
            expect(search.previousElementSibling!.classList).toContain('filter');
            const label = search.querySelector('label')!;
            expect(label.textContent!.trim()).toBe('story.storage.search.label');
            expect(label.getAttribute('for')).toBe(field(el).id);
            expect(field(el).getAttribute('placeholder')).toBe('story.storage.search.placeholder');
            expect(field(el).value).toBe('');
            expect(clearButton(el)).toBeNull();
            expect(status(el)).toBe('');
            expect(shownIds()).toEqual(ROWS.map(row => row.itemId));
        });

        it('narrows by name as the player types, ignoring case and accents, on both tabs', async () => {
            const el = await renderRows();
            type(el, 'BERRY');
            expect(shownIds()).toEqual(['oran_berry']);
            type(el, 'órán');
            expect(shownIds()).toEqual(['oran_berry']);
            // Every word, in any order.
            type(el, 'seed reviver');
            expect(shownIds()).toEqual(['reviver_seed']);
            // One query for both tabs, as the kind filter is one.
            await openSide(el, 'vault');
            expect(field(el).value).toBe('seed reviver');
            expect(shownIds()).toEqual(['reviver_seed']);
            expect(paneTitle(el)).toBe('Reviver Seed');
        });

        it('searches within the chosen kind, and keeps the query when the kind changes', async () => {
            const el = await renderRows();
            type(el, 'an');
            expect(shownIds()).toEqual(['oran_berry', 'power_band', 'watering_can']);
            filter(el, 'held');
            expect(field(el).value).toBe('an');
            expect(shownIds()).toEqual(['power_band']);
            filter(el, 'dungeon');
            expect(shownIds()).toEqual(['oran_berry']);
            filter(el, 'furniture');
            expect(shownIds()).toEqual(['watering_can']);
            type(el, '');
            expect(shownIds()).toEqual(['stump_chair', 'watering_can']);
        });

        it('says nothing matches, naming the kind when one is chosen, and counts matches for a screen reader', async () => {
            TestBed.overrideProvider(TranslationService, { useValue: { instant: logText } });
            const el = await renderRows();
            type(el, 'an');
            expect(status(el)).toBe(logText('story.storage.search.count', { count: 3 }));
            type(el, '  zzz ');
            expect(cells(el)).toHaveLength(1); // the Aria grid's empty placeholder
            expect(el.querySelector('.cell.empty')!.textContent!.trim()).toBe(
                logText('story.storage.search.empty', { query: 'zzz' }),
            );
            expect(status(el)).toBe(logText('story.storage.search.count', { count: 0 }));
            filter(el, 'held');
            expect(el.querySelector('.cell.empty')!.textContent!.trim()).toBe(
                logText('story.storage.search.emptyKind', {
                    query: 'zzz',
                    kind: logText('story.storage.filter.held'),
                }),
            );
            // No pane for an empty list, so no move can reach a hidden pile.
            expect(el.querySelector('.panel')).toBeNull();
            // Spaces alone are no search: the kind's own empty line is back.
            filter(el, 'materials');
            type(el, '   ');
            expect(shownIds()).toEqual(['wood']);
            expect(status(el)).toBe('');
        });

        it('starts the cursor and the picker again at the first match, and moves the visible pile', async () => {
            const deposit = vi.spyOn(TestBed.inject(SaveService), 'depositToStorage');
            const el = await renderRows();
            await openCell(el, 2);
            expect(paneTitle(el)).toBe('Wood');
            el.querySelectorAll<HTMLButtonElement>('.lib-game-stepper__step')[1].click();
            fixture.detectChanges();
            expect(el.querySelector('[role="spinbutton"]')!.getAttribute('aria-valuenow')).toBe('2');
            type(el, 'seed');
            const grid = fixture.debugElement.query(By.directive(PmdIconGridDirective)).injector.get(PmdIconGridDirective);
            expect(grid.cursor()).toBe(0);
            expect(paneTitle(el)).toBe('Reviver Seed');
            expect(el.querySelector('[role="spinbutton"]')!.getAttribute('aria-valuenow')).toBe('1');
            await openCell(el, 0);
            actions(el)[0].click();
            await settle();
            expect(deposit).toHaveBeenCalledWith('reviver_seed', 1);
        });

        it('clears on its button, with focus back in the field', async () => {
            const el = await renderRows();
            type(el, 'wood');
            expect(shownIds()).toEqual(['wood']);
            clearButton(el)!.focus();
            clearButton(el)!.click();
            fixture.detectChanges();
            expect(field(el).value).toBe('');
            expect(shownIds()).toEqual(ROWS.map(row => row.itemId));
            expect(clearButton(el)).toBeNull();
            expect(document.activeElement).toBe(field(el));
        });

        it('clears on Escape without closing the dialog, and only an empty field lets Escape through', async () => {
            const el = await renderRows();
            const reachedDocument = vi.fn();
            document.addEventListener('keydown', reachedDocument);
            try {
                field(el).focus();
                type(el, 'wood');
                const first = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
                field(el).dispatchEvent(first);
                fixture.detectChanges();
                expect(first.defaultPrevented).toBe(true);
                expect(reachedDocument).not.toHaveBeenCalled();
                expect(field(el).value).toBe('');
                expect(shownIds()).toEqual(ROWS.map(row => row.itemId));
                expect(document.activeElement).toBe(field(el));
                // The second Escape is the dialog's again: it reaches the
                // overlay's document listener, which closes it.
                const second = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
                field(el).dispatchEvent(second);
                expect(second.defaultPrevented).toBe(false);
                expect(reachedDocument).toHaveBeenCalledTimes(1);
            } finally {
                document.removeEventListener('keydown', reachedDocument);
            }
        });

        /**
         * The keyboard walk. jsdom has no Tab, so the walk is the tab
         * sequence in document order: the tabs, the kind filter, the search
         * field, its clear button once something is typed, then the grid's
         * ONE stop. Typing keeps focus in the field, and the caret's keys
         * stay the field's: none of them is taken by the dialog.
         */
        it('walks tabs, filter, search, clear, then the grid, and leaves the caret keys to the field', async () => {
            const el = await renderRows();
            const tabbable = () =>
                [...el.querySelectorAll<HTMLElement>('button, select, input, [tabindex]')].filter(
                    node => node.tabIndex >= 0 && !(node as HTMLButtonElement).disabled && !node.closest('.panel'),
                );
            const describeNode = (node: HTMLElement) =>
                node.getAttribute('role') === 'tab'
                    ? 'tab'
                    : node.tagName === 'SELECT'
                      ? 'filter'
                      : node.matches('input[type="search"]')
                        ? 'search'
                        : node.classList.contains('lib-game-search__clear')
                          ? 'clear'
                          : node.closest('.grid')
                            ? 'grid'
                            : 'later';
            // The rail's arrows and the unpack button come after the grid.
            const order = () => tabbable().map(describeNode);
            expect(order().slice(0, 4)).toEqual(['tab', 'filter', 'search', 'grid']);

            field(el).focus();
            type(el, 'oran');
            expect(document.activeElement).toBe(field(el));
            expect(order().slice(0, 5)).toEqual(['tab', 'filter', 'search', 'clear', 'grid']);
            for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', ' ']) {
                const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
                field(el).dispatchEvent(event);
                expect(event.defaultPrevented).toBe(false);
            }
            expect(document.activeElement).toBe(field(el));
            // The grid's stop is the first match, ready for Enter.
            const stop = el.querySelector<HTMLElement>('.grid [tabindex="0"]')!;
            expect(stop.closest('[role="gridcell"]')).toBe(cells(el)[0]);
            expect(stop.getAttribute('aria-label')).toContain('Oran Berry');
        });

        describe('on a pad', () => {
            /** The real service, told the pad is in use (the device a pad press sets). */
            beforeEach(() => TestBed.inject(InputDeviceService).use('gamepad'));

            it('opens Team Talk’s keys under a claim on A; the keys type the query; B puts them away', async () => {
                const dialogs = TestBed.inject(DialogService);
                const claims: { element: HTMLElement; cancel?: () => void }[] = [];
                vi.spyOn(dialogs, 'claimInput').mockImplementation(claim => {
                    claims.push(claim);
                    return () => claims.splice(claims.indexOf(claim), 1);
                });
                const el = await renderRows();
                field(el).focus();
                // The pad's A is a click on the focused element.
                field(el).click();
                fixture.detectChanges();
                await fixture.whenStable();
                const keys = el.querySelector('app-chat-keyboard');
                expect(keys).not.toBeNull();
                expect(field(el).readOnly).toBe(true);
                expect(claims).toHaveLength(1);
                expect(claims[0].element.contains(keys)).toBe(true);

                // 'o' is a key on the first row; the shelf narrows under it.
                const key = [...keys!.querySelectorAll<HTMLButtonElement>('button')].find(
                    button => button.textContent!.trim() === 'o',
                )!;
                key.click();
                fixture.detectChanges();
                expect(field(el).value).toBe('o');
                // Oran Berry, Power Band, Wood and Stump Stool have an "o".
                expect(shownIds()).toEqual(['oran_berry', 'power_band', 'wood', 'stump_chair']);

                claims[0].cancel!();
                fixture.detectChanges();
                await settle();
                expect(el.querySelector('app-chat-keyboard')).toBeNull();
                expect(claims).toHaveLength(0);
                expect(field(el).readOnly).toBe(false);
                expect(field(el).value).toBe('o');
                expect(document.activeElement).toBe(field(el));
            });

            it('closes the keys on their Done key too, and opens none for a mouse or a keyboard', async () => {
                const el = await renderRows();
                field(el).click();
                fixture.detectChanges();
                await fixture.whenStable();
                const done = el.querySelector<HTMLButtonElement>('app-chat-keyboard [data-edit-key="send"]')!;
                expect(done.textContent!.trim()).toBe('story.storage.search.done');
                done.click();
                fixture.detectChanges();
                expect(el.querySelector('app-chat-keyboard')).toBeNull();

                TestBed.inject(InputDeviceService).use('keyboard');
                field(el).click();
                fixture.detectChanges();
                expect(el.querySelector('app-chat-keyboard')).toBeNull();
                expect(field(el).readOnly).toBe(false);
            });
        });
    });

    describe("item names in the player's language", () => {
        let pack: ReturnType<typeof switchablePack>;

        beforeEach(() => {
            pack = switchablePack('es');
            TestBed.overrideProvider(TranslationService, { useValue: { instant: pack.instant } });
            TestBed.overrideProvider(PAGE_LANGUAGE, { useValue: pack.language });
            const save = TestBed.inject(SaveService);
            const rows = [
                { itemId: 'oran_berry', qty: 4, stickyQty: 0 },
                { itemId: 'power_band', qty: 1, stickyQty: 0 },
            ];
            vi.spyOn(save, 'getBag').mockResolvedValue(rows);
            vi.spyOn(save, 'getStorage').mockResolvedValue([
                { itemId: 'oran_berry', qty: 40, lockedQty: 2 },
                { itemId: 'reviver_seed', qty: 2, lockedQty: 0 },
            ]);
        });

        const names = (el: HTMLElement): string[] =>
            cells(el).map(cell => cell.querySelector('.name')!.textContent!.trim());

        function search(el: HTMLElement, text: string): string[] {
            const field = el.querySelector<HTMLInputElement>('lib-game-search input[type="search"]')!;
            field.value = text;
            field.dispatchEvent(new Event('input', { bubbles: true }));
            fixture.detectChanges();
            return cells(el).flatMap(cell => cell.querySelector('.name')?.textContent!.trim() ?? []);
        }

        it('names both sides, the locked bin and the pane in Spanish, the description still English', async () => {
            const el = await render();
            expect(names(el)).toEqual(['Baya Aranja', 'Lazo Energía']);
            expect(cells(el)[0].querySelector('button')!.getAttribute('aria-label')).toMatch(/^Baya Aranja, /);
            expect(paneTitle(el)).toBe('Baya Aranja');
            const description = el.querySelector('.panel-desc [lang="en"]')!;
            expect(description.textContent).toBe(describeItem('oran_berry'));
            await openSide(el, 'vault');
            expect(names(el)).toEqual(['Baya Aranja', 'Semilla Revivir', 'Baya Aranja']);
        });

        it('finds an item by its Spanish name, in any case, and by the English one', async () => {
            const el = await render();
            for (const query of ['aranja', 'ARANJA', 'baya', 'oran', 'Oran Berry']) {
                expect(search(el, query), query).toEqual(['Baya Aranja']);
            }
            // Accents fold the same way.
            expect(search(el, 'energia')).toEqual(['Lazo Energía']);
            expect(search(el, 'zzz')).toEqual([]);
        });

        it('follows a language switch with the dialog open, the Egg too', async () => {
            waitingEgg = egg();
            const el = await render();
            pack.language.set('en');
            fixture.detectChanges();
            expect(names(el)).toEqual(['Oran Berry', 'Power Band']);
            expect(paneTitle(el)).toBe('Oran Berry');
            el.querySelector<HTMLButtonElement>('[role="tab"]:nth-child(3)')!.click();
            await settle();
            const eggName = () => el.querySelector('.egg-name')!.textContent!.trim();
            expect(eggName()).toBe('Egg');
            pack.language.set('es');
            fixture.detectChanges();
            expect(eggName()).toBe('Huevo');
        });
    });

    describe('the Eggs tab (doc 91 §3.4, §9)', () => {
        beforeEach(() => {
            TestBed.overrideProvider(TranslationService, { useValue: { instant: logText } });
        });

        const eggService = () => TestBed.inject(EggService) as unknown as Record<'takeAlong' | 'leaveHere' | 'stampArrival', ReturnType<typeof vi.fn>>;

        async function openEggs(el: HTMLElement): Promise<void> {
            el.querySelector<HTMLButtonElement>('[role="tab"]:nth-child(3)')!.click();
            await settle();
        }

        function texts(el: HTMLElement, selector: string): string[] {
            return [...el.querySelectorAll(selector)].map(node => node.textContent!.trim());
        }

        it('says so when no Egg is waiting, with no search or filter over it', async () => {
            const el = await render();
            await openEggs(el);
            const tab = el.querySelector('[role="tab"][aria-selected="true"]')!;
            expect(tab.textContent!.trim()).toBe('Eggs');
            const panel = el.querySelector('.eggs-pane')!;
            expect(panel.getAttribute('role')).toBe('tabpanel');
            expect(panel.getAttribute('aria-labelledby')).toBe(tab.id);
            expect(texts(el, '.egg-empty')).toEqual(['No Egg is waiting here.']);
            expect(el.querySelector('.egg-take')).toBeNull();
            expect(el.querySelector('.finders')).toBeNull();
            expect(el.querySelector('.grid')).toBeNull();
            expect(el.querySelector('.pack-bag')).toBeNull();
        });

        it('shows the stored Egg in words and counts it on the tab', async () => {
            waitingEgg = egg();
            const el = await render();
            expect(el.querySelector('[role="tab"]:nth-child(3)')!.textContent).toContain('1');
            await openEggs(el);
            expect(texts(el, '.egg-name')).toEqual(['Egg']);
            expect(texts(el, '.egg-state')).toEqual(['Walked 120 of 250 steps', 'Waiting to hear the time']);
            expect(texts(el, '.egg-note')).toEqual(['Steps only count in your bag.']);
            const take = el.querySelector<HTMLButtonElement>('.egg-take')!;
            expect(take.hasAttribute('libgamebtn')).toBe(true);
            expect(take.textContent!.trim()).toBe('Take along');
            expect(take.getAttribute('aria-label')).toBe('Take the Egg along in your bag');
            // The arrival is stamped as the dialog reads it (§2.1).
            expect(eggService().stampArrival).toHaveBeenCalled();
        });

        it("draws EG-8's Egg, and the Egg's item icon when that cannot be loaded", async () => {
            waitingEgg = egg();
            const el = await render();
            await openEggs(el);
            const art = el.querySelector<HTMLImageElement>('.egg-art img.egg-tab-art')!;
            expect(art.getAttribute('src')).toMatch(/feature\/eggs\/v1\/egg\.png$/);
            expect(art.getAttribute('alt')).toBe('');
            expect(el.querySelector('.egg-art')!.getAttribute('aria-hidden')).toBe('true');
            art.dispatchEvent(new Event('error'));
            await settle();
            expect(el.querySelector('.egg-art img.egg-tab-art')).toBeNull();
            expect(el.querySelector('.egg-art app-item-icon')).not.toBeNull();
        });

        it('says when the stored Egg can hatch, in the player\'s own time', async () => {
            waitingEgg = egg({ receivedAt: Date.parse('2026-12-15T14:00:00Z'), steps: 250 });
            const el = await render();
            await openEggs(el);
            const lines = texts(el, '.egg-state');
            expect(lines[0]).toBe('Walked 250 of 250 steps');
            expect(lines[1]).toMatch(/^Can hatch from \S/);
            // Not yet on the trusted clock: no Hatch (doc 91 §2.3).
            expect(el.querySelector('.egg-hatch')).toBeNull();
        });

        it('gives a ready Egg Hatch, on the trusted clock past its roll (doc 91 §2.3)', async () => {
            TestBed.overrideProvider(ServerClock, {
                useValue: { now: () => new Date('2026-12-17T08:00:00Z'), trusted: () => true },
            });
            waitingEgg = egg({ receivedAt: Date.parse('2026-12-15T14:00:00Z'), steps: 250 });
            const el = await render();
            await openEggs(el);
            expect(texts(el, '.egg-state')).toEqual(['Ready to hatch!']);
            const hatch = el.querySelector<HTMLButtonElement>('.egg-hatch')!;
            expect(hatch.hasAttribute('libgamebtn')).toBe(true);
            expect(hatch.textContent!.trim()).toBe('Hatch');
            expect(hatch.getAttribute('aria-label')).toBe('Hatch the Egg');
        });

        it('Take along moves the Egg into the bag and says so', async () => {
            waitingEgg = egg();
            const sync = TestBed.inject(SyncService);
            const el = await render();
            await openEggs(el);
            eggService().takeAlong.mockImplementation(async () => {
                waitingEgg = egg({ place: 'bag' });
                return 'bag';
            });
            el.querySelector<HTMLButtonElement>('.egg-take')!.click();
            await settle();
            expect(eggService().takeAlong).toHaveBeenCalledTimes(1);
            expect(sync.markDirty).toHaveBeenCalledWith({ soon: true });
            expect(texts(el, '.notice')).toEqual(['The Egg is in your bag now.']);
            expect(texts(el, '.egg-empty')).toEqual(['No Egg is waiting here.']);
            expect(texts(el, '.egg-elsewhere')).toEqual(['Your Egg is in your bag.']);
            // The button went with the Egg: focus is on the tab's words.
            expect(document.activeElement).toBe(el.querySelector('.egg-empty'));
        });

        it('a full bag offers the make-room panel once, then says it is full', async () => {
            waitingEgg = egg();
            const offer = vi.spyOn(TestBed.inject(ItemGrantService), 'offerRoomFor').mockResolvedValue(true);
            eggService().takeAlong.mockResolvedValue('full');
            const el = await render();
            await openEggs(el);
            el.querySelector<HTMLButtonElement>('.egg-take')!.click();
            await settle();
            expect(offer).toHaveBeenCalledExactlyOnceWith('egg', 1, 'storage');
            expect(eggService().takeAlong).toHaveBeenCalledTimes(2);
            expect(texts(el, '.notice')[0]).toContain('Your bag has no free slot');
            expect(el.querySelector('.egg-take')).not.toBeNull();
        });

        it("the bag's Egg is a tile with its state, whose one move is Leave here", async () => {
            waitingEgg = egg({ place: 'bag', steps: 30 });
            vi.spyOn(TestBed.inject(SaveService), 'getBag').mockResolvedValue([
                ...BAG,
                { itemId: 'egg', qty: 1, stickyQty: 0 },
            ]);
            const deposit = vi.spyOn(TestBed.inject(SaveService), 'depositToStorage');
            const el = await render();
            const eggCell = cells(el)[2].querySelector('button')!;
            expect(eggCell.getAttribute('aria-label')).toContain('Egg, ×1 · Walked 30 of 250 steps · Waiting to hear the time');
            await openCell(el, 2);
            expect(actions(el).map(button => button.textContent!.trim())).toEqual(['Leave here']);
            expect(actions(el)[0].getAttribute('aria-label')).toBe('Leave the Egg here with Kangaskhan');
            actions(el)[0].click();
            await settle();
            expect(eggService().leaveHere).toHaveBeenCalledTimes(1);
            expect(deposit).not.toHaveBeenCalled();
            expect(texts(el, '.notice')[0]).toContain('keep your Egg safe');
        });

        it('never unpacks the Egg with the whole bag', async () => {
            waitingEgg = egg({ place: 'bag' });
            vi.spyOn(TestBed.inject(SaveService), 'getBag').mockResolvedValue([
                { itemId: 'egg', qty: 1, stickyQty: 0 },
            ]);
            const el = await render();
            // The bag holds nothing else, so there is nothing to unpack.
            const panel = await openPack(el);
            expect(panel.querySelector('.line')!.textContent).toBe('Nothing in your bag to store.');
            expect(panel.querySelector('.store')!.getAttribute('aria-disabled')).toBe('true');
        });

        it('an Egg item with no waiting Egg has nothing to leave', async () => {
            vi.spyOn(TestBed.inject(SaveService), 'getBag').mockResolvedValue([{ itemId: 'egg', qty: 1, stickyQty: 0 }]);
            const el = await render();
            await openCell(el, 0);
            expect(actions(el)[0].disabled).toBe(true);
        });

        it('the home chest has no Eggs tab', async () => {
            TestBed.overrideProvider(DIALOG_DATA, { useValue: { scope: 'home' } });
            waitingEgg = egg();
            const el = await render();
            expect(texts(el, '[role="tab"]')).toEqual(['Your bag', 'In storage']);
        });
    });

    describe('the home chest (doc 58 §3.2)', () => {
        /**
         * Real registry ids this time, because the scope is decided by the
         * registry: a berry, a seed and a stone are Kangaskhan's; a stool
         * (furniture), wood (material) and a chisel (tool) are the home's.
         */
        const MIXED_BAG = [
            { itemId: 'oran_berry', qty: 4, stickyQty: 0 },
            { itemId: 'stump_chair', qty: 1, stickyQty: 0 },
            { itemId: 'gravelerock', qty: 22, stickyQty: 0 },
            { itemId: 'wood', qty: 30, stickyQty: 0 },
            { itemId: 'chisel', qty: 1, stickyQty: 0 },
        ];
        const MIXED_STORED = [
            { itemId: 'oran_berry', qty: 40, lockedQty: 0 },
            { itemId: 'wood', qty: 12, lockedQty: 0 },
            { itemId: 'reviver_seed', qty: 2, lockedQty: 4 },
            { itemId: 'stump_chair', qty: 0, lockedQty: 2 },
        ];
        const HOME_IDS = new Set(['stump_chair', 'wood', 'chisel']);

        /** Every cell's item id on the open side, read back from its label. */
        function ids(el: HTMLElement): string[] {
            const names: Record<string, string> = {
                'Oran Berry': 'oran_berry',
                'Stump Stool': 'stump_chair',
                Gravelerock: 'gravelerock',
                Wood: 'wood',
                Chisel: 'chisel',
                'Reviver Seed': 'reviver_seed',
            };
            return cells(el).map(cell => {
                const label = cell.querySelector('button')!.getAttribute('aria-label')!;
                const name = label.slice(0, label.indexOf(','));
                expect(names[name], `unexpected cell "${label}"`).toBeDefined();
                return names[name];
            });
        }

        function useScope(scope: 'home' | undefined): void {
            TestBed.overrideProvider(DIALOG_DATA, { useValue: scope ? { scope } : null });
            const save = TestBed.inject(SaveService);
            vi.spyOn(save, 'getBag').mockResolvedValue(MIXED_BAG);
            vi.spyOn(save, 'getStorage').mockResolvedValue(MIXED_STORED);
        }

        it('lists only home-pool rows on both sides, with one line for the rest of the bag', async () => {
            useScope('home');
            const el = await render();
            expect(el.querySelector('h2.title')!.textContent!.trim()).toBe('story.storage.home.title');

            // Bag: the three home items, never the berry or the stones…
            expect(ids(el)).toEqual(['stump_chair', 'wood', 'chisel']);
            // …and the one keyed line that says where those went.
            const note = el.querySelector('.elsewhere')!;
            expect(note.textContent!.trim()).toBe('story.storage.home.awayNote');
            expect(el.querySelectorAll('.elsewhere')).toHaveLength(1);

            // Vault: the stored wood and the locked stools, not the berries
            // or the seeds (stored OR locked).
            await openSide(el, 'vault');
            expect(ids(el)).toEqual(['wood', 'stump_chair']);
            expect(ids(el).every(id => HOME_IDS.has(id))).toBe(true);
            expect(el.querySelector('.elsewhere')).toBeNull();
        });

        it("counts the home limits only, with subset filters and no travelling Pokémon tab", async () => {
            useScope('home');
            const el = await render();
            const tabs = [...el.querySelectorAll('[role="tab"]')].map(tab => tab.textContent!.trim());
            expect(tabs).toEqual(['story.storage.bag', 'story.storage.vault']);
            // Quick slots are Kangaskhan's to fill, in town
            expect(el.querySelector('app-travelling-pokemon-pane')).toBeNull();
            expect([...el.querySelector<HTMLSelectElement>('.filter-input')!.options].map(o => o.value)).toEqual(['base', 'materials', 'crafting', 'furniture']);

            await openSide(el, 'vault');
            const pools = (): (string | undefined)[] => [...el.querySelectorAll<HTMLElement>('h3.section .counter')].map(
                counter => counter.dataset['pool'],
            );
            // Home storage and the materials shelf; never Kangaskhan's,
            // not even under Crafting, whose Reviver Seed the chest does not list.
            expect(pools()).toEqual(['home', 'materials']);
            const select = el.querySelector<HTMLSelectElement>('.filter-input')!;
            for (const [kind, want] of [['materials', ['materials']], ['furniture', ['home']], ['crafting', ['home', 'materials']]] as const) {
                select.value = kind;
                select.dispatchEvent(new Event('change'));
                fixture.detectChanges();
                expect(pools(), kind).toEqual(want);
            }
        });

        it('deposits home items only: one at a time and the whole-bag unpack', async () => {
            useScope('home');
            const save = TestBed.inject(SaveService);
            const deposit = vi.spyOn(save, 'depositToStorage');
            const bulk = vi.spyOn(save, 'depositBagToStorage');
            const el = await render();

            // Every bag cell the chest offers is a home item; take the wood.
            await openCell(el, 1);
            actions(el)[0].click();
            await settle();
            expect(deposit).toHaveBeenCalledWith('wood', 1);

            // The panel speaks the chest's words and asks the save for the
            // home limits alone: home storage and the materials shelf. The
            // switch is here too; the refills are Kangaskhan's, in town.
            expect(el.querySelector('.pack-bag')!.textContent!.trim()).toBe('story.storage.home.bulk.button');
            const panel = await openPack(el);
            expect(panel.querySelector('h2')!.textContent).toBe('story.storage.home.bulk.button');
            expect(panel.querySelector('.line')!.textContent).toBe('story.storage.home.bulk.body');
            expect(panel.querySelector('.keep input')).not.toBeNull();
            expect(panel.querySelector('.refill-quick, .refill-starred')).toBeNull();
            panel.querySelector<HTMLButtonElement>('.store')!.click();
            await settle();
            expect(bulk).toHaveBeenCalledWith(['home', 'materials'], { keepFavorites: true });

            for (const [itemId] of deposit.mock.calls) expect(HOME_IDS.has(itemId)).toBe(true);
        });

        it('refuses a dungeon item even if one reaches the deposit, with the same line', async () => {
            useScope('home');
            const deposit = vi.spyOn(TestBed.inject(SaveService), 'depositToStorage');
            const el = await render();
            const component = fixture.componentInstance as unknown as {
                deposit(cell: { itemId: string; name: string; qty: number; stacks: number; stickyQty: number; locked: boolean }, qty?: number): Promise<void>;
            };
            await component.deposit({ itemId: 'oran_berry', name: 'Oran Berry', qty: 4, stacks: 1, stickyQty: 0, locked: false });
            await settle();
            expect(deposit).not.toHaveBeenCalled();
            expect(el.querySelector('.notice')!.textContent!.trim()).toBe('story.storage.home.awayNote');
        });

        it('says nothing about Kangaskhan when the bag holds only home items', async () => {
            useScope('home');
            vi.spyOn(TestBed.inject(SaveService), 'getBag').mockResolvedValue([
                { itemId: 'wood', qty: 3, stickyQty: 0 },
            ]);
            const el = await render();
            expect(ids(el)).toEqual(['wood']);
            expect(el.querySelector('.elsewhere')).toBeNull();
        });

        it("leaves Kangaskhan's counter reaching everything: every limit, both item tabs and the Eggs tab", async () => {
            useScope(undefined);
            const save = TestBed.inject(SaveService);
            const bulk = vi.spyOn(save, 'depositBagToStorage');
            const el = await render();
            expect(el.querySelector('h2.title')!.textContent!.trim()).toBe('story.storage.kangaskhan.title');
            expect(el.querySelectorAll('[role="tab"]')).toHaveLength(3);
            expect([...el.querySelector<HTMLSelectElement>('.filter-input')!.options].map(o => o.value)).toEqual([
                'all', 'dungeon', 'held', 'exclusive', 'materials', 'crafting', 'furniture',
            ]);
            expect(ids(el)).toEqual(MIXED_BAG.map(row => row.itemId));
            expect(el.querySelector('.elsewhere')).toBeNull();

            const panel = await openPack(el);
            expect(panel.querySelector('.store')!.textContent!.trim()).toBe('story.storage.bulk.button');
            expect(panel.querySelector('.line')!.textContent).toBe('story.storage.bulk.body');
            panel.querySelector<HTMLButtonElement>('.store')!.click();
            await settle();
            expect(bulk).toHaveBeenCalledWith(undefined, { keepFavorites: true });
            TestBed.inject(DialogService).closeAll();

            await openSide(el, 'vault');
            expect(ids(el)).toEqual(['oran_berry', 'wood', 'reviver_seed', 'reviver_seed', 'stump_chair']);
            const pools = [...el.querySelectorAll<HTMLElement>('h3.section .counter')].map(
                counter => counter.dataset['pool'],
            );
            expect(pools).toEqual(['kangaskhan', 'exclusive', 'home', 'materials']);
        });
    });
});
