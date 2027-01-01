import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Subject, NEVER } from 'rxjs';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { PmdHoverDetailDirective } from '../../../../../shared/components/hover-detail/pmd-hover-detail.directive';
import { PmdPointerMediaService } from '../../../../../shared/components/hover-detail/pmd-pointer-media.service';
import { PmdIconGridDirective } from '../../../../../shared/components/cursor-list/pmd-icon-grid.directive';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { MediaMatcher } from '@angular/cdk/layout';
import { FakeMediaMatcher } from '../../../../../../testing/fake-media-matcher';
import { UI_SHORT_SCREEN_QUERY } from '../../../../../shared/config/ui-scale.config';
import { TranslateService } from '@ngx-translate/core';
import {
    KecleonShopDialogComponent,
    formatNextStock,
    formatSeasonEnd,
    waresDayLines,
    waresSeasonLineKey,
    waresSeasonNameKey,
    waresWeekdayKey,
} from './kecleon-shop-dialog.component';
import { WARES_CATALOG, WARES_SEASON_IDS, WARES_WEEKDAYS } from '@singularity/pmd-contracts';
import EN from '../../../../../../../public/i18n/en.json';
import { SaveService } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { ItemGrantService } from '../../../../../core/services/grant/item-grant.service';
import { ProgressService } from '../../../../../core/services/progress/progress.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { CRAFT_RECIPES } from '../../../../../shared/config/craft-recipes.config';
import { convertFurniture, usePacks } from '../../../../../shared/config/pack-assets';
// Built before a test turns the packs on: the table keeps what it was built with, for every spec of the worker.
import '../../../../../shared/config/model-registry';
import { UiSettingsService } from '../../../../../core/services/ui-settings/ui-settings.service';
import { EmoteService } from '../../../../multiplayer/services/emote.service';
import { TownRecordsService } from '../../../../../core/services/town-ledger/town-records.service';
import { HomeTerrainService } from '../../../../home/services/home-terrain.service';
import { View2dOnlyService } from '../../../../home/services/view-2d-only.service';
import { SWATCH_LIST } from '../../../../../shared/config/swatch-registry';
import type { SwatchFitTable } from '../../../../../shared/config/swatch-fit.config';
import { SWATCH_FIT_TABLE } from '../../../../../shared/lib/home-layout/swatch-fit.token';
import { ITEM_CONFIGS } from '../../../../../shared/types/dungeon-item-types';
import { ModelPictureService } from '../../../../../shared/components/item-icon/model-picture.service';
import { FLOWER_ROW_SEED_GENES, flowerColour, flowerSpeciesOf } from '../../../../../shared/config/flower-genetics';
import { DailyCycleService } from '../../../../../core/services/daily-cycle/daily-cycle.service';
import {
    SHOP_PRICING,
    WARES_CATEGORIES,
    dailyShopStock,
    flowerSeedShelf,
    scrollWareId,
    scrollWareRecipe,
    wardrobeWareAccessory,
    waresStockShelves,
    workshopShelf,
} from '../../../../../shared/config/shops/shop.config';
import { WaresStockService } from '../../../services/wares-stock.service';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import type { WaresCheckResult, WaresStock } from '../../../services/wares-stock.service';
import { waresStockFixture } from '../../../../../../testing/wares-stock.fixture';
import { PendingGrantStore } from '../../../../../core/services/grant/pending-grant.store';
import { WardrobeOwnershipService } from '../../../../../core/services/wardrobe/wardrobe-ownership.service';
import type { PmdTownRecords } from '../../../../../core/services/database/database.service';
import type { TownRecordsMutation } from '../../../../../core/services/save/save.service';
import { rankForRp } from '../../../../dungeon/lib/progression';
import { WATERING_CAN_ID, describeItem, getItemDef } from '../../../../../shared/config/item-registry';
import { PrizeHomeLoader } from '../../../../home/services/prize-home.lazy';
import { PlantingGuideService } from '../../../../home/services/planting-guide.service';
import { EmotePreviewArtService } from '../../../../multiplayer/ui/emote-preview/emote-preview-art.service';
import { emotePrice, getEmoteDef, shopEmotes } from '../../../../../shared/config/emotes/emote-registry';

/** The shop's day — what `DailyCycleService` would resolve. */
const TODAY = '2026-09-27';

/**
 * The Kecleon counter after the icon-grid migration (doc 29 §6c).
 *
 * Three things are asserted that are not just "it still renders":
 *
 * - the three tabs share ONE list (the change doc 29 §7 asked for — six
 *   hover handlers across three lists became one cursor), and it is now an
 *   Aria grid, with the single tab stop that buys;
 * - switching tabs sends the cursor home, because a cursor left in a shorter
 *   shelf points at nothing and the grid's page is derived from it;
 * - every cell says in WORDS what the icon cannot — the name, the price, the
 *   stock, and the reason it cannot be pressed — on the cell's own label and
 *   in the Buy panel beside the grid, the one place a ware's details are
 *   shown (owner playtest 2026-11-13). "Not enough Poké" in particular must
 *   never be a dead control (§6c).
 *
 * jsdom has no layout, so `appPmdIconGrid` cannot measure a window and the
 * `BALANCE.iconGrid*` fallbacks stand — which is what keeps the counts here
 * predictable and the whole observable surface DOM attributes and nodes.
 */

const BAG = [
    { itemId: 'oran-berry', qty: 12, stickyQty: 0 },
    { itemId: 'apple', qty: 4, stickyQty: 4 },
];

/**
 * A `WaresStockService` stand-in for the Wares counter: api-time's stock for
 * `day` (`waresStockFixture`, rows from pmd-contracts), open, and every
 * purchase check `'ok'`. Each spec that wants another answer swaps the mock.
 */
function waresStockStub(day: string) {
    return {
        load: vi.fn(async (): Promise<WaresStock> => ({ state: 'open', stock: waresStockFixture(day) })),
        reload: vi.fn(async (): Promise<WaresStock> => ({ state: 'open', stock: waresStockFixture(day) })),
        check: vi.fn(async (): Promise<WaresCheckResult> => 'ok'),
    };
}

/** api-time's rows for `day`, shelved as the counter shelves them, nothing owned. */
const serverShelves = (day: string) =>
    waresStockShelves(waresStockFixture(day).rows, { ownedAccessories: new Set(), knownRecipes: new Set() });

describe('KecleonShopDialogComponent', () => {
    let fixture: ReturnType<typeof TestBed.createComponent<KecleonShopDialogComponent>>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [KecleonShopDialogComponent],
            providers: [
                { provide: DialogRef, useValue: { close: vi.fn() } },
                { provide: DIALOG_DATA, useValue: { kind: 'items' } },
                { provide: TranslateService, useValue: { instant: (key: string) => key } },
                {
                    provide: SaveService,
                    useValue: {
                        profileChanges: () => NEVER,
                        getFavoriteItems: async () => new Set<string>(),
                        getProfile: async () => ({ money: 900, rankPoints: 0 }),
                        getTownLook: async () => ({}),
                        getBag: async () => BAG,
                        canAddToBag: async () => true,
                        spendMoney: async () => true,
                        addToBag: async () => true,
                        deliverToBag: async (_itemId: string, qty: number) => ({ toBag: qty, toStorage: 0, locked: 0 }),
                        removeFromBag: async () => true,
                        earnMoney: async () => undefined,
                        getTownRecords: async () => ({}),
                        mutateTownRecords: async <T>(
                            mutate: (current: PmdTownRecords) => TownRecordsMutation<T>,
                        ): Promise<T> => mutate({} as PmdTownRecords).result,
                    },
                },
                { provide: SyncService, useValue: { markDirty: vi.fn() } },
                { provide: DailyCycleService, useValue: { resolve: async () => ({ dayKey: TODAY }) } },
                { provide: ItemGrantService, useValue: { offerRoomFor: async () => false } },
                { provide: ProgressService, useValue: { clearedIds: () => new Set<string>() } },
            ],
        }).compileComponents();
    });

    async function render(): Promise<HTMLElement> {
        fixture = TestBed.createComponent(KecleonShopDialogComponent);
        fixture.detectChanges();
        // The loads are untracked promises, which zoneless `whenStable()`
        // does not wait for — drain the macrotask queue instead.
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

    function clickTab(el: HTMLElement, name: string): void {
        const tab = [...el.querySelectorAll<HTMLButtonElement>('.tab')].find(
            b => b.textContent!.trim() === name,
        )!;
        tab.click();
        fixture.detectChanges();
    }

    /** Every icon cell on the shelf, in reading order. */
    function cells(el: HTMLElement): HTMLElement[] {
        return [...el.querySelectorAll<HTMLElement>('.grid [role="gridcell"]')];
    }

    function cellButton(el: HTMLElement, at: number): HTMLButtonElement {
        return cells(el)[at].querySelector<HTMLButtonElement>('button')!;
    }

    /** Press one cell: it is selected and the panel's button takes focus. */
    async function openCell(el: HTMLElement, at: number): Promise<void> {
        cellButton(el, at).click();
        fixture.detectChanges();
        await fixture.whenStable();
    }

    const panelTitle = (el: HTMLElement): string =>
        el.querySelector('.panel .panel-title')!.textContent!.trim();
    const panelButton = (el: HTMLElement): HTMLButtonElement =>
        el.querySelector<HTMLButtonElement>('.panel-actions button.action')!;

    /** A pointer event jsdom can build, carrying the type the gate reads. */
    function pointerEnter(target: Element, pointerType: string): void {
        const event = new Event('pointerenter', { bubbles: false });
        Object.defineProperty(event, 'pointerType', { value: pointerType });
        target.dispatchEvent(event);
    }


    /**
     * One shelf's grid exists at a time — the tabs share ONE list in the
     * sense doc 29 §7b meant (one cursor, one rail, one row shape), not by
     * keeping a stale grid alive under a new label.
     */
    it('shows only the selected shelf, with one rail and one tab stop', async () => {
        const el = await render();
        for (const name of ['story.shop.tab.buy', 'story.shop.tab.sell', 'story.shop.tab.buy']) {
            clickTab(el, name);
            expect(el.querySelectorAll('.grid')).toHaveLength(1);
            expect(el.querySelectorAll('app-pmd-cursor-rail')).toHaveLength(1);
            // ONE tab stop for the whole grid — the roving tabindex is the
            // point of picking the Aria grid over a column of buttons.
            expect(el.querySelectorAll('.grid [tabindex="0"]')).toHaveLength(1);
            // The tab strip is really a tab strip: a selected tab, a panel it
            // controls, and the panel named by it.
            const selected = el.querySelector('[role="tab"][aria-selected="true"]')!;
            expect(selected.textContent!.trim()).toBe(name);
            const panel = el.querySelector('[role="tabpanel"]:not([inert])')!;
            expect(panel.getAttribute('aria-labelledby')).toBe(selected.id);
            expect(selected.getAttribute('aria-controls')).toBe(panel.id);
        }
        clickTab(el, 'story.shop.tab.sell');
        expect(cells(el)).toHaveLength(BAG.length);
    });

    it('states real grid semantics, numbered against the whole shelf', async () => {
        const el = await render();
        const grid = el.querySelector('.grid')!;
        expect(grid.getAttribute('role')).toBe('grid');
        expect(grid.getAttribute('aria-label')).toBe('story.shop.list.stock');
        expect(grid.getAttribute('aria-colcount')).toBe(String(BALANCE.iconGridColumns));
        const rows = grid.querySelectorAll('[role="row"]');
        expect(rows.length).toBeGreaterThan(0);
        // The row number counts from the WHOLE list, not from the page.
        expect(rows[0].getAttribute('aria-rowindex')).toBe('1');
        expect(Number(grid.getAttribute('aria-rowcount'))).toBeGreaterThanOrEqual(rows.length);
        expect(cells(el).length).toBeGreaterThan(0);
        expect(cells(el)[0].getAttribute('aria-colindex')).toBe('1');
    });

    it('replaces the scrollbar with a named rail', async () => {
        const el = await render();
        const rail = el.querySelector('app-pmd-cursor-rail')!;
        expect(rail.querySelector('.counter')!.textContent!.trim()).toContain('list_nav.page');
        const chevrons = rail.querySelectorAll('.chev');
        expect(chevrons).toHaveLength(2);
        for (const chev of chevrons) expect(chev.getAttribute('aria-label')).toBeTruthy();
    });

    /**
     * Left where it was, the cursor survives into a shorter tab and points at
     * a ware that is no longer on the shelf — and the grid derives its PAGE
     * from the cursor, so the window would open on a page that is not there.
     */
    it('sends the cursor home when the tab changes', async () => {
        const el = await render();
        const active = () => el.querySelector('.icon.pmd-cursor-active');
        cellButton(el, 1).focus();
        fixture.detectChanges();
        expect(active()).toBe(cellButton(el, 1));

        clickTab(el, 'story.shop.tab.sell');
        await fixture.whenStable();
        fixture.detectChanges();
        expect(active()).toBe(cellButton(el, 0));
        // …and the Aria grid's roving tabindex comes home with it, or the
        // next Tab into the shelf lands where the cursor is not. That is what
        // the per-panel rebuild buys: ngGrid owns its own active cell and has
        // no API to move it, so a grid that survived the switch would keep
        // this on the previous shelf's cell.
        expect(el.querySelector('.grid [tabindex="0"]')).toBe(cellButton(el, 0));
    });

    /**
     * A tabpanel is only a tab stop when it holds nothing focusable (APG);
     * ours holds a roving grid, which is already its own single stop.
     * `@angular/aria` said otherwise unconditionally and had to be patched
     * out (#219); the shared strip's panel is a plain div this dialog writes
     * itself, so it is true by construction now — but it is exactly the kind
     * of thing that comes back when somebody adds a `tabindex` to make
     * scripted focus work, which is why the assertion stays.
     */
    it('keeps the tabpanel out of the tab sequence, leaving the grid as the tab stop', async () => {
        const el = await render();
        const pane = el.querySelector<HTMLElement>('[role="tabpanel"]')!;
        expect(pane.querySelector('[role="grid"]')).not.toBeNull();
        expect(pane.getAttribute('tabindex')).toBeNull();

        // One tab stop on the shelf, and it is the roving cursor's cell.
        const stops = [...pane.querySelectorAll<HTMLElement>('.shelf [tabindex="0"]')];
        expect(stops).toHaveLength(1);
        expect(cells(el)[0].contains(stops[0])).toBe(true);
    });

    /**
     * An icon alone says less than a row ever did, so the name, the price and
     * the stock have to be somewhere a keyboard can reach: the cell's own
     * label, and the Buy panel, which follows the cursor that `(focus)` moves.
     */
    it('names every cell in words, and the Buy panel follows the cursor', async () => {
        const el = await render();
        clickTab(el, 'story.shop.tab.sell');
        const label = cellButton(el, 0).getAttribute('aria-label')!;
        expect(label).toContain('oran-berry');
        expect(label).toContain('story.shop.grid.price');
        expect(label).toContain('story.shop.grid.owned');
        // The tile draws the name beside the icon, the price under it in
        // gold and how many you hold as the badge on the art (the one item
        // tile storage draws too, owner 2026-11-20).
        const tile = cellButton(el, 0);
        expect(tile.classList.contains('pmd-item-tile')).toBe(true);
        expect(tile.querySelector('.name')!.textContent!.trim()).toBe('oran-berry');
        expect(tile.querySelector('.detail.price')!.textContent).toContain('story.shop.grid.price');
        expect(tile.querySelector('.qty')!.textContent!.trim()).toBe('×12');

        // The panel is up before anything is pressed: the cursor's ware.
        expect(panelTitle(el)).toBe('oran-berry');
        cellButton(el, 1).focus();
        fixture.detectChanges();
        expect(panelTitle(el)).toBe('apple');
        expect(el.querySelector('.panel-desc')!.textContent).toBe(describeItem('apple'));
    });

    /**
     * Owner playtest 2026-11-13: "we shouldn't repeat the item details twice.
     * we should keep the details in the Buy panel." The description used to
     * be on the tile, in a hover card, in the footer's info line and in the
     * panel at once; now the panel is the only place it is drawn.
     */
    /**
     * Every shelf is tiles now, whatever its length (owner, 2026-11-20:
     * storage and the shop are to be consistent). Until then a shelf that
     * would page fell back to bare icons with the price as their badge.
     */
    it('draws every ware as an item tile: name beside the icon, price under it', async () => {
        const el = await render();
        expect(el.querySelector('.grid')!.classList.contains('pmd-item-tiles')).toBe(true);
        const tiles = cells(el).map(c => c.querySelector<HTMLButtonElement>('button')!);
        expect(tiles.length).toBeGreaterThan(0);
        for (const tile of tiles) {
            expect(tile.classList.contains('pmd-item-tile')).toBe(true);
            const name = tile.querySelector('.name')!.textContent!.trim();
            expect(name.length).toBeGreaterThan(0);
            // The label starts with the same name, so AT and sight agree.
            expect(tile.getAttribute('aria-label')!.startsWith(`${name}, `)).toBe(true);
            expect(tile.querySelector('.detail.price')).not.toBeNull();
            // The bare-icon price badge is gone with the icon grid.
            expect(tile.querySelector('.tag')).toBeNull();
        }
    });

    it('draws a ware’s description once, in the Buy panel, and opens no hover card', async () => {
        const el = await render();
        const first = cellButton(el, 0);
        first.focus();
        fixture.detectChanges();
        const key = (fixture.componentInstance as unknown as { selected(): { key: string } }).selected().key;
        const description = describeItem(key);
        expect(description.length).toBeGreaterThan(0);
        const occurrences = (el.textContent ?? '').split(description).length - 1;
        expect(occurrences).toBe(1);
        expect(el.querySelector('.panel-desc')!.textContent).toBe(description);
        expect(el.querySelector('.info')).toBeNull();
        expect(el.querySelector('.tile-desc')).toBeNull();
        // The F / Y shortcut stays; its card does not.
        const hover = fixture.debugElement.query(By.directive(PmdHoverDetailDirective));
        expect(hover.injector.get(PmdHoverDetailDirective).hoverDetailPreview()).toBe(false);
    });

    /**
     * A pointer passing over a cell changes nothing: the panel follows the
     * cursor, so a mouse can travel to the panel's Buy button without the
     * panel switching to whatever it crossed, and a tap never pre-selects
     * before its own press (doc 29 §3.4).
     */
    it('keeps the panel on the selected ware while a pointer passes over others', async () => {
        const el = await render();
        clickTab(el, 'story.shop.tab.sell');
        pointerEnter(cellButton(el, 1), 'mouse');
        pointerEnter(cellButton(el, 1), 'touch');
        cellButton(el, 1).dispatchEvent(new Event('pointerover', { bubbles: true }));
        fixture.detectChanges();
        expect(panelTitle(el)).toBe('oran-berry');
    });

    /**
     * A tap or a click on a cell is how a phone reads a ware and buys it: the
     * cell is selected, the panel shows it, and focus is on its button so
     * the next press (or Enter) trades. Escape there goes back to the cell,
     * not out of the counter, and the panel stays.
     */
    it('selects a pressed cell into the panel, focuses its button, and Escape comes back', async () => {
        const el = await render();
        clickTab(el, 'story.shop.tab.sell');
        await openCell(el, 0);
        expect(el.querySelectorAll('.panel')).toHaveLength(1);
        // The grid is still there beside it.
        expect(el.querySelectorAll('.grid')).toHaveLength(1);
        expect(panelTitle(el)).toBe('oran-berry');
        expect(panelButton(el).textContent!.trim()).toBe('story.market.action.sell · story.shop.grid.price');
        expect(document.activeElement).toBe(panelButton(el));

        panelButton(el).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        fixture.detectChanges();
        await fixture.whenStable();
        expect(TestBed.inject(DialogRef).close).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(cellButton(el, 0));
        expect(panelTitle(el)).toBe('oran-berry');
    });

    it('sells through the panel, says so, and keeps focus there while there is more', async () => {
        const save = TestBed.inject(SaveService);
        const remove = vi.spyOn(save, 'removeFromBag');
        const earn = vi.spyOn(save, 'earnMoney');
        const el = await render();
        clickTab(el, 'story.shop.tab.sell');
        await openCell(el, 0);
        panelButton(el).click();
        await settle();
        expect(remove).toHaveBeenCalledWith('oran-berry', 1);
        expect(earn).toHaveBeenCalled();
        expect(el.querySelector('.notice')!.textContent).toContain('story.shop.notice.sold');
        // Still twelve berries in the (stubbed) bag: one more press sells one more.
        expect(document.activeElement).toBe(panelButton(el));
        expect(panelTitle(el)).toBe('oran-berry');
    });

    /**
     * The hover card's move (owner, 2026-09-29) survives the card: F / Y on a
     * focused cell runs the panel's button, focus stays on the cell — and a
     * pile the panel refuses, the shortcut refuses too.
     */
    it('sells the focused ware on F without leaving the shelf', async () => {
        const save = TestBed.inject(SaveService);
        const remove = vi.spyOn(save, 'removeFromBag');
        const el = await render();
        clickTab(el, 'story.shop.tab.sell');
        const f = (at: number) => {
            cellButton(el, at).focus();
            fixture.detectChanges();
            cellButton(el, at).dispatchEvent(
                new KeyboardEvent('keydown', { key: 'f', bubbles: true, cancelable: true }),
            );
        };
        f(1);
        await settle();
        expect(remove).not.toHaveBeenCalled();
        f(0);
        await settle();
        expect(remove).toHaveBeenCalledWith('oran-berry', 1);
        expect(document.activeElement).toBe(cellButton(el, 0));
        expect(el.querySelector('.notice')!.textContent).toContain('story.shop.notice.sold');
    });

    /** The shortcut is named where the button is, in the device's words. */
    it('names the F shortcut after the button, and not for a refused one', async () => {
        const el = await render();
        clickTab(el, 'story.shop.tab.sell');
        expect(el.querySelector('.panel-hint')!.textContent).toContain('story.shop.grid.shortcut');
        cellButton(el, 1).focus();
        fixture.detectChanges();
        expect(el.querySelector('.panel-hint')).toBeNull();
    });

    /**
     * A pile Kecleon will not take IS refused at the control — and the reason
     * is on the line above it, so the button is never dead for a reason
     * nobody stated. Marker AND word, never colour alone (1.4.1).
     */
    it('refuses a fully stuck pile, and says which', async () => {
        const el = await render();
        clickTab(el, 'story.shop.tab.sell');
        // The apple is ×4 with all four stuck.
        const stuck = cellButton(el, 1);
        expect(stuck.classList.contains('blocked')).toBe(true);
        expect(stuck.querySelector('.mark')!.textContent!.trim()).toBe('✕');
        expect(stuck.getAttribute('aria-label')).toContain('story.shop.grid.allStuck');

        // A real press focuses the cell first (jsdom's click() does not).
        stuck.focus();
        await openCell(el, 1);
        expect(panelButton(el).disabled).toBe(true);
        expect(el.querySelector('.panel-sub')!.textContent).toContain('story.shop.grid.allStuck');
        // A disabled button cannot hold focus, so the press leaves it on the cell.
        expect(document.activeElement).toBe(stuck);
    });

    /**
     * §6c's rule: "you can't afford this" is a spoken reason, never a
     * silently disabled control. The ⚠ marker and the words say it before the
     * press; pressing it gets Kecleon's own refusal.
     */
    it('states a shortfall in words and still lets you press Buy', async () => {
        const save = TestBed.inject(SaveService);
        vi.spyOn(save, 'getProfile').mockResolvedValue({
            money: 0,
            rankPoints: 0,
        } as Awaited<ReturnType<SaveService['getProfile']>>);
        vi.spyOn(save, 'spendMoney').mockResolvedValue(false);
        const el = await render();
        const broke = cellButton(el, 0);
        expect(broke.classList.contains('blocked')).toBe(false);
        expect(broke.querySelector('.mark')!.textContent!.trim()).toBe('⚠');
        expect(broke.getAttribute('aria-label')).toContain('story.shop.grid.cantAfford');
        expect(el.querySelector('.panel-sub')!.textContent).toContain('story.shop.grid.cantAfford');

        await openCell(el, 0);
        const buy = panelButton(el);
        expect(buy.disabled).toBe(false);
        buy.click();
        await settle();
        expect(el.querySelector('.notice')!.textContent).toContain('story.shop.refresh.short');
    });

    it('names an empty shelf explicitly and keeps a focus destination', async () => {
        vi.spyOn(TestBed.inject(SaveService), 'getBag').mockResolvedValue([]);
        const el = await render();
        clickTab(el, 'story.shop.tab.sell');
        expect(el.querySelector('.cell.empty')!.textContent).toContain('story.storage.bagEmpty');
        // An empty grid still has somewhere for the roving tabindex to sit,
        // so a controller can walk back out of it.
        expect(el.querySelectorAll('.grid [tabindex="0"]')).toHaveLength(1);
        expect(el.querySelectorAll('app-pmd-cursor-rail')).toHaveLength(1);
    });
});

/**
 * The Wares counter's swatch shelves (doc 22 §5.3), which are gated on the
 * cleared set and nothing else — the owner's 2026-09-23 report was these
 * shelves standing empty for dungeons they had cleared.
 *
 * `clearedIds` here is a WRITABLE signal, because that is the contract the
 * real `ProgressService` now keeps: a cloud restore or a clear landing while
 * the counter is open changes the signal, and the shelf has to follow it
 * without the dialog being reopened.
 */
describe('KecleonShopDialogComponent — Wares swatch shelves', () => {
    let fixture: ReturnType<typeof TestBed.createComponent<KecleonShopDialogComponent>>;
    let money = 900;
    let bag: { itemId: string; qty: number; stickyQty?: number }[] = [];
    const cleared = signal<ReadonlySet<string>>(new Set());
    /**
     * The fit table (#4727), seeded: Tiny Woods' wall is offered whatever the
     * grading pass (T3, #4732) decides, and its floor is unsuited, which is
     * the case the Sell side has to keep listing.
     */
    const fit: SwatchFitTable = { TinyWoods: { wall: 'fine', floor: 'unsuited' } };

    beforeEach(async () => {
        cleared.set(new Set());
        money = 900;
        bag = [];
        await TestBed.configureTestingModule({
            imports: [KecleonShopDialogComponent],
            providers: [
                { provide: SWATCH_FIT_TABLE, useValue: fit },
                { provide: DialogRef, useValue: { close: vi.fn() } },
                { provide: DIALOG_DATA, useValue: { kind: 'wares' } },
                { provide: WaresStockService, useValue: waresStockStub(TODAY) },
                { provide: TranslateService, useValue: { instant: (key: string) => key } },
                {
                    provide: SaveService,
                    useValue: {
                        profileChanges: () => NEVER,
                        getFavoriteItems: async () => new Set<string>(),
                        getProfile: async () => ({ money, rankPoints: 0 }),
                        getTownLook: async () => ({}),
                        getBag: async () => bag.map(entry => ({ stickyQty: 0, ...entry })),
                        getStorage: async () => [],
                        getHome: async () => ({ id: 'main' }),
                        getTownRecords: async () => ({}),
                    },
                },
                { provide: SyncService, useValue: { markDirty: vi.fn() } },
                { provide: DailyCycleService, useValue: { resolve: async () => ({ dayKey: TODAY }) } },
                { provide: ItemGrantService, useValue: { offerRoomFor: async () => false } },
                { provide: ProgressService, useValue: { clearedIds: cleared.asReadonly() } },
                {
                    provide: EmoteService,
                    useValue: { ownedBy: () => new Set<string>() },
                },
                { provide: TownRecordsService, useValue: { garden: async () => ({ wild: [] }) } },
                {
                    provide: HomeTerrainService,
                    useValue: { def: () => ({ nameKey: 'terrain' }), terrain: () => 'meadow', pickOwed: async () => false },
                },
            ],
        }).compileComponents();
    });

    async function render(): Promise<HTMLElement> {
        fixture = TestBed.createComponent(KecleonShopDialogComponent);
        fixture.detectChanges();
        for (let i = 0; i < 3; i++) {
            await new Promise(resolve => setTimeout(resolve, 0));
            fixture.detectChanges();
        }
        return fixture.nativeElement as HTMLElement;
    }

    function openShelf(el: HTMLElement, name: string): void {
        const tab = [...el.querySelectorAll<HTMLButtonElement>('.tab')].find(
            b => b.textContent!.trim() === name,
        )!;
        tab.click();
        fixture.detectChanges();
    }

    const cellLabels = (el: HTMLElement): string[] =>
        [...el.querySelectorAll<HTMLElement>('.grid [role="gridcell"] button')].map(
            b => b.getAttribute('aria-label') ?? '',
        );

    const empty = (el: HTMLElement): string | null =>
        el.querySelector('.cell.empty')?.textContent?.trim() ?? null;

    const tinyWoodsWall = SWATCH_LIST.find(
        s => s.dungeonId === 'tiny-woods' && s.section === 'wall',
    )!;
    /** What the shelf names that swatch's cell — its label leads with it. */
    const tinyWoodsWallName = ITEM_CONFIGS[tinyWoodsWall.id]?.name ?? tinyWoodsWall.id;
    const listsTinyWoodsWall = (el: HTMLElement): boolean =>
        cellLabels(el).some(label => label.startsWith(`${tinyWoodsWallName}, `));

    it.each([
        ['shortcut', 'cancelled'], ['shortcut', 'changed'], ['panel', 'cancelled'], ['panel', 'changed'],
    ] as const)('stands the %s route down while the %s terrain picker is open, then returns to its cell', async (route, outcome) => {
        money = 10_000;
        const media = TestBed.inject(PmdPointerMediaService);
        vi.spyOn(media, 'finePointer').mockReturnValue(true);
        const closed = new Subject<unknown>();
        const dialog = TestBed.inject(DialogService);
        const el = await render();
        openShelf(el, 'story.shop.tab.ground');
        const hover = fixture.debugElement.query(By.directive(PmdHoverDetailDirective)).injector.get(PmdHoverDetailDirective);
        const grid = fixture.debugElement.query(By.directive(PmdIconGridDirective)).injector.get(PmdIconGridDirective);
        const restore = vi.spyOn(grid, 'restoreCursor');
        const cell = el.querySelector<HTMLElement>('[role="gridcell"]')!;
        const button = cell.querySelector<HTMLButtonElement>('button')!;
        button.focus();
        fixture.detectChanges();
        const open = vi.spyOn(dialog, 'open').mockImplementation(
            () => ({ closed, close: vi.fn() }) as unknown as ReturnType<DialogService['open']>,
        );
        let pending: Promise<void>;
        if (route === 'panel') {
            button.click();
            fixture.detectChanges();
            await fixture.whenStable();
            el.querySelector<HTMLButtonElement>('.panel-actions button.action')!.click();
            pending = new Promise(resolve => setTimeout(resolve, 0));
        } else {
            const action = (fixture.componentInstance as unknown as { hoverDetail(): { actions: { run(): unknown }[] } }).hoverDetail().actions[0];
            pending = action.run() as Promise<void>;
        }
        fixture.detectChanges();
        await vi.waitFor(() => expect(open).toHaveBeenCalled());
        // No card, ever, and a second F while the picker is up does nothing.
        expect(hover.isOpen()).toBe(false);
        hover.runPrimary();
        expect(open).toHaveBeenCalledTimes(1);
        expect(open).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ data: { price: BALANCE.terrainRepickPrice } }));
        expect(restore).not.toHaveBeenCalled();
        if (outcome === 'changed') vi.spyOn(TestBed.inject(HomeTerrainService), 'terrain').mockReturnValue('cliff');
        closed.next(undefined);
        closed.complete();
        await pending;
        await new Promise(resolve => setTimeout(resolve, 0));
        fixture.detectChanges();
        await fixture.whenStable();
        expect(el.querySelector('.notice')!.textContent).toContain(outcome === 'changed' ? 'story.home.terrain.ware.moved' : 'story.home.terrain.ware.kept');
        expect(restore).toHaveBeenCalledWith(0);
        expect(hover.isOpen()).toBe(false);
    });

    it('retires the F action when shop destruction closes its owned terrain picker', async () => {
        money = 10_000;
        vi.spyOn(TestBed.inject(PmdPointerMediaService), 'finePointer').mockReturnValue(true);
        const el = await render();
        openShelf(el, 'story.shop.tab.ground');
        const closed = new Subject<unknown>();
        const close = vi.fn(() => { closed.next(undefined); closed.complete(); });
        vi.spyOn(TestBed.inject(DialogService), 'open').mockReturnValue({ closed, close } as unknown as ReturnType<DialogService['open']>);
        const dirty = vi.spyOn(TestBed.inject(SyncService), 'markDirty');
        dirty.mockClear();
        const hover = fixture.debugElement.query(By.directive(PmdHoverDetailDirective)).injector.get(PmdHoverDetailDirective);
        const cell = el.querySelector<HTMLElement>('[role="gridcell"]')!;
        cell.querySelector<HTMLButtonElement>('button')!.focus();
        fixture.detectChanges();
        // Exercise the shared async action wrapper, not only buyGround():
        // it previously registered afterNextRender after this view died.
        hover.runPrimary();
        await vi.waitFor(() => expect(TestBed.inject(DialogService).open).toHaveBeenCalled());
        fixture.destroy();
        await new Promise(resolve => setTimeout(resolve, 0));
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(close).toHaveBeenCalledOnce();
        expect(dirty).not.toHaveBeenCalled();
        expect(hover.isOpen()).toBe(false);
    });

    it('sells no Change of Ground in 2D-only mode, where the camp is the one default camp (owner 2026-12-21)', async () => {
        money = 10_000;
        const own = await render();
        openShelf(own, 'story.shop.tab.ground');
        const withGround = cellLabels(own);
        expect(withGround.some(label => label.startsWith('story.home.terrain.ware.name'))).toBe(true);
        fixture.destroy();
        TestBed.inject(View2dOnlyService).campHeld.set(true);
        const el = await render();
        openShelf(el, 'story.shop.tab.ground');
        expect(cellLabels(el).some(label => label.startsWith('story.home.terrain.ware.name'))).toBe(false);
        expect(cellLabels(el)).toHaveLength(withGround.length - 1);
    });

    it('is kept by Sudowoodo, not a Kecleon (owner 2026-10-13)', async () => {
        const el = await render();
        expect(el.querySelector('h2.title')!.textContent!.trim()).toBe('story.shop.title.wares');
    });

    it('lists the wallpaper of a cleared dungeon', async () => {
        cleared.set(new Set(['tiny-woods']));
        const el = await render();
        openShelf(el, 'story.shop.tab.wallpaper');
        expect(empty(el)).toBeNull();
        expect(listsTinyWoodsWall(el)).toBe(true);
    });

    it('leaves an unsuited floor off the shelf, and still buys an owned one back (#4727)', async () => {
        const tinyWoodsFloor = SWATCH_LIST.find(
            s => s.dungeonId === 'tiny-woods' && s.section === 'floor',
        )!;
        const floorName = ITEM_CONFIGS[tinyWoodsFloor.id]?.name ?? tinyWoodsFloor.id;
        const listsFloor = (el: HTMLElement): boolean =>
            cellLabels(el).some(label => label.startsWith(`${floorName}, `));
        cleared.set(new Set(['tiny-woods']));
        bag = [{ itemId: tinyWoodsFloor.id, qty: 1 }];
        const el = await render();
        openShelf(el, 'story.shop.tab.floor');
        expect(listsFloor(el)).toBe(false);
        openShelf(el, 'story.shop.tab.wallpaper');
        expect(listsTinyWoodsWall(el)).toBe(true);
        openShelf(el, 'story.shop.tab.sell');
        expect(listsFloor(el)).toBe(true);
    });

    it('re-stocks the open shelf when a clear lands, with no reopen', async () => {
        const el = await render();
        openShelf(el, 'story.shop.tab.wallpaper');
        expect(empty(el)).toBe('story.shop.swatches.wallpaper.none-cleared');

        // What a cloud restore (or a clear in another tab) does to the signal.
        cleared.set(new Set(['tiny-woods']));
        fixture.detectChanges();

        expect(empty(el)).toBeNull();
        expect(listsTinyWoodsWall(el)).toBe(true);
    });

    it('says "clear a dungeon" only when nothing is cleared', async () => {
        const el = await render();
        openShelf(el, 'story.shop.tab.wallpaper');
        expect(empty(el)).toBe('story.shop.swatches.wallpaper.none-cleared');
        openShelf(el, 'story.shop.tab.floor');
        // The Floor shelf also carries the day's floor decor from api-time's
        // stock; with nothing cleared it is only empty if that stock has none.
        const floor = empty(el);
        if (floor !== null) expect(floor).toBe('story.shop.swatches.floor.none-cleared');
    });

    it('says the clears counted when none of them makes a swatch', async () => {
        // A clear the registry no longer knows (a renamed dungeon in an old
        // save) is a clear with no swatch: the shelf is empty, and saying
        // "clear a dungeon" to someone who has would be the lie reported.
        cleared.set(new Set(['a-dungeon-that-was-renamed']));
        const el = await render();
        openShelf(el, 'story.shop.tab.wallpaper');
        expect(empty(el)).toBe('story.shop.swatches.wallpaper.none-here');
    });
});

/**
 * The counter remembers what it sold (owner playtest, 2026-09-27):
 *
 * > "The shop refreshes every time I close the dialog talking to Kecleon. It
 * > restocks the same items so you can infinitely get more."
 *
 * The roll is a pure function of the day, so these drive the REAL dialog
 * against a save that keeps its town records between two openings — which
 * is the whole bug: a purchase that only lived in the open dialog's signal.
 */
describe('KecleonShopDialogComponent — what Kecleon sold stays sold', () => {
    let fixture: ReturnType<typeof TestBed.createComponent<KecleonShopDialogComponent>>;

    /** A save whose money and town records outlive one dialog. */
    class CounterSave {
        money = 10_000;
        town = { id: 'main' } as PmdTownRecords;
        profileChanges = () => NEVER;
        getFavoriteItems = async () => new Set<string>();
        getProfile = async () => ({ money: this.money, rankPoints: 0 });
        getTownLook = async () => ({});
        getBag = async () => [];
        canAddToBag = async () => true;
        addToBag = async () => true;
        deliverToBag = async (itemId: string, qty: number) => {
            await (this.addToBag as (itemId: string, qty: number) => Promise<unknown>)(itemId, qty);
            return { toBag: qty, toStorage: 0, locked: 0 };
        };
        spendMoney = async (amount: number) => {
            if (amount > this.money) return false;
            this.money -= amount;
            return true;
        };
        getTownRecords = async () => ({ ...this.town });
        mutateTownRecords = async <T>(
            mutate: (current: PmdTownRecords) => TownRecordsMutation<T>,
        ): Promise<T> => {
            const { patch, result } = mutate({ ...this.town });
            this.town = { ...this.town, ...patch };
            return result;
        };
    }

    /**
     * A day whose first refresh re-rolls a ware the morning already had —
     * the case where "a refresh restocks it" would be visible. Searched for
     * rather than hard-coded, so a change to the roll cannot quietly make
     * the test vacuous.
     */
    const OVERLAP = (() => {
        for (let d = 0; d < 365; d++) {
            const day = new Date(Date.UTC(2026, 8, 27 + d)).toISOString().slice(0, 10);
            const morning = dailyShopStock(day, 0, 'items', 0);
            const refreshed = dailyShopStock(day, 0, 'items', 1);
            const shared = morning.find(m => refreshed.some(r => r.itemKey === m.itemKey));
            if (shared) return { day, morning, refreshed, shared };
        }
        throw new Error('no day in a year rolls the same ware twice — widen the search');
    })();

    let save: CounterSave;

    beforeEach(async () => {
        save = new CounterSave();
        await TestBed.configureTestingModule({
            imports: [KecleonShopDialogComponent],
            providers: [
                { provide: DialogRef, useValue: { close: vi.fn() } },
                { provide: DIALOG_DATA, useValue: { kind: 'items' } },
                {
                    // Params are spelled out so a label's stock count is readable.
                    provide: TranslateService,
                    useValue: {
                        instant: (key: string, params?: object) =>
                            params ? `${key} ${JSON.stringify(params)}` : key,
                    },
                },
                { provide: SaveService, useValue: save },
                { provide: SyncService, useValue: { markDirty: vi.fn() } },
                { provide: ItemGrantService, useValue: { offerRoomFor: async () => false } },
                { provide: ProgressService, useValue: { clearedIds: () => new Set<string>() } },
                {
                    provide: DailyCycleService,
                    useValue: { resolve: async () => ({ dayKey: OVERLAP.day }) },
                },
            ],
        }).compileComponents();
    });

    async function settle(): Promise<void> {
        for (let i = 0; i < 4; i++) {
            await new Promise(resolve => setTimeout(resolve, 0));
            fixture.detectChanges();
        }
    }

    /** Open the counter — a second call is "closed it and talked to him again". */
    async function open(): Promise<HTMLElement> {
        fixture?.destroy();
        fixture = TestBed.createComponent(KecleonShopDialogComponent);
        fixture.detectChanges();
        await settle();
        return fixture.nativeElement as HTMLElement;
    }

    const cellButtons = (el: HTMLElement): HTMLButtonElement[] => [
        ...el.querySelectorAll<HTMLButtonElement>('.grid [role="gridcell"] button'),
    ];

    /** The cell whose label leads with this ware's name. */
    function cellFor(el: HTMLElement, itemKey: string): HTMLButtonElement {
        const name = ITEM_CONFIGS[itemKey]?.name ?? itemKey;
        const cell = cellButtons(el).find(b => b.getAttribute('aria-label')!.startsWith(`${name}, `));
        if (!cell) throw new Error(`${itemKey} is not on the shelf`);
        return cell;
    }

    const stockOf = (el: HTMLElement, itemKey: string): number =>
        Number(/"count":(\d+)/.exec(cellFor(el, itemKey).getAttribute('aria-label')!)![1]);

    async function buy(el: HTMLElement, itemKey: string): Promise<void> {
        cellFor(el, itemKey).click();
        fixture.detectChanges();
        await fixture.whenStable();
        el.querySelector<HTMLButtonElement>('.panel-actions button.action')!.click();
        await settle();
    }

    async function pressRefresh(el: HTMLElement): Promise<void> {
        el.querySelector<HTMLButtonElement>('.refresh')!.click();
        await settle();
    }

    it('keeps the reduced quantity when the counter is reopened', async () => {
        const ware = OVERLAP.morning[0];
        let el = await open();
        expect(stockOf(el, ware.itemKey)).toBe(ware.qty);

        await buy(el, ware.itemKey);
        expect(stockOf(el, ware.itemKey)).toBe(ware.qty - 1);

        el = await open();
        expect(stockOf(el, ware.itemKey)).toBe(ware.qty - 1);
    });

    it('shows a bought-out ware as sold out after a reopen, in words and marker', async () => {
        const ware = OVERLAP.morning[0];
        let el = await open();
        for (let i = 0; i < ware.qty; i++) await buy(el, ware.itemKey);

        el = await open();
        const cell = cellFor(el, ware.itemKey);
        expect(stockOf(el, ware.itemKey)).toBe(0);
        expect(cell.classList.contains('blocked')).toBe(true);
        expect(cell.querySelector('.mark')!.textContent!.trim()).toBe('✕');
        expect(cell.getAttribute('aria-label')).toContain('story.shop.grid.soldOut');
        // Charged for exactly the copies that left the shelf.
        expect(save.money).toBe(10_000 - ware.qty * ware.buyPrice);
    });

    it('does not restore what the previous roll sold when the shop is refreshed', async () => {
        const { shared, refreshed } = OVERLAP;
        let el = await open();
        for (let i = 0; i < shared.qty; i++) await buy(el, shared.itemKey);

        await pressRefresh(el);
        expect(el.querySelector('.notice')!.textContent).toContain('story.shop.refresh.done');
        const rolledAgain = refreshed.find(r => r.itemKey === shared.itemKey)!;
        const left = Math.max(0, rolledAgain.qty - shared.qty);
        expect(stockOf(el, shared.itemKey)).toBe(left);

        // The refresh itself is remembered too: reopening is roll 1, not 0.
        el = await open();
        expect(stockOf(el, shared.itemKey)).toBe(left);
        const onlyInRefresh = refreshed.find(
            r => !OVERLAP.morning.some(m => m.itemKey === r.itemKey),
        );
        if (onlyInRefresh) expect(stockOf(el, onlyInRefresh.itemKey)).toBe(onlyInRefresh.qty);
    });

    it('allows two refreshes a day, then says so instead of vanishing', async () => {
        const el = await open();
        const refresh = () => el.querySelector<HTMLButtonElement>('.refresh')!;
        expect(refresh().getAttribute('aria-label')).toBe(
            'story.shop.refresh.aria {"cost":100,"left":2,"keeper":"story.shop.keeper.kecleon"}',
        );

        await pressRefresh(el);
        expect(refresh().getAttribute('aria-label')).toBe(
            'story.shop.refresh.aria {"cost":150,"left":1,"keeper":"story.shop.keeper.kecleon"}',
        );
        await pressRefresh(el);
        expect(save.money).toBe(10_000 - 100 - 150);
        expect(save.town.shopRefreshes).toEqual({ dateUtc: OVERLAP.day, counts: { items: 2 } });

        // Still a live button, so focus is not dropped from under a keyboard
        // player — pressing it gets Kecleon's answer and charges nothing.
        expect(refresh().disabled).toBe(false);
        expect(refresh().textContent!.trim()).toBe('story.shop.refresh.none');
        await pressRefresh(el);
        expect(el.querySelector('.notice')!.textContent).toContain('story.shop.refresh.spent');
        expect(save.money).toBe(10_000 - 100 - 150);
        expect(save.town.shopRefreshes!.counts.items).toBe(2);
    });

    it('books the sale in the town records against the day and roll on screen', async () => {
        const ware = OVERLAP.morning[0];
        const el = await open();
        await buy(el, ware.itemKey);
        expect(save.town.shopSales).toEqual({
            dateUtc: OVERLAP.day,
            sold: { items: { '0': { [ware.itemKey]: 1 } } },
        });
    });
});

/**
 * The Wardrobe shelf (2026-10-04): today's pieces from api-time's stock, bought with
 * the counter's wallet and owned through the REAL `WardrobeOwnershipService`
 * on a save whose town records persist, so "a bought piece leaves the shelf
 * and stays bought" is asserted end to end.
 */
describe('KecleonShopDialogComponent — the Wardrobe shelf', () => {
    let fixture: ReturnType<typeof TestBed.createComponent<KecleonShopDialogComponent>>;
    const DAY = '2026-10-04';

    class WardrobeSave {
        money = 5_000;
        town = { id: 'main' } as PmdTownRecords;
        profileChanges = () => NEVER;
        getFavoriteItems = async () => new Set<string>();
        getProfile = async () => ({ money: this.money, rankPoints: 0 });
        getTownLook = async () => ({});
        getBag = async () => [];
        getStorage = async () => [];
        getHome = async () => ({ id: 'main' });
        addToBag = vi.fn(async () => true);
        deliverToBag = async (itemId: string, qty: number) => {
            await (this.addToBag as (itemId: string, qty: number) => Promise<unknown>)(itemId, qty);
            return { toBag: qty, toStorage: 0, locked: 0 };
        };
        spendMoney = async (amount: number) => {
            if (amount > this.money) return false;
            this.money -= amount;
            return true;
        };
        getTownRecords = async () => ({ ...this.town });
        mutateTownRecords = async <T>(
            mutate: (current: PmdTownRecords) => TownRecordsMutation<T>,
        ): Promise<T> => {
            const { patch, result } = mutate({ ...this.town });
            this.town = { ...this.town, ...patch };
            return result;
        };
    }
    let save: WardrobeSave;

    beforeEach(async () => {
        save = new WardrobeSave();
        await TestBed.configureTestingModule({
            imports: [KecleonShopDialogComponent],
            providers: [
                { provide: DialogRef, useValue: { close: vi.fn() } },
                { provide: DIALOG_DATA, useValue: { kind: 'wares' } },
                {
                    provide: TranslateService,
                    useValue: {
                        instant: (key: string, params?: object) =>
                            params ? `${key} ${JSON.stringify(params)}` : key,
                    },
                },
                { provide: SaveService, useValue: save },
                { provide: SyncService, useValue: { markDirty: vi.fn() } },
                { provide: DailyCycleService, useValue: { resolve: async () => ({ dayKey: DAY }) } },
                { provide: WaresStockService, useValue: waresStockStub(DAY) },
                { provide: ItemGrantService, useValue: { offerRoomFor: async () => false } },
                { provide: ProgressService, useValue: { clearedIds: () => new Set<string>() } },
                {
                    provide: EmoteService,
                    useValue: { ownedBy: () => new Set<string>() },
                },
                { provide: TownRecordsService, useValue: { garden: async () => ({ wild: [] }) } },
                {
                    provide: HomeTerrainService,
                    useValue: { def: () => ({ nameKey: 'terrain' }), terrain: () => 'meadow', pickOwed: async () => false },
                },
            ],
        }).compileComponents();
    });
    afterEach(() => fixture?.destroy());

    async function settle(): Promise<void> {
        for (let i = 0; i < 4; i++) {
            await new Promise(resolve => setTimeout(resolve, 0));
            fixture.detectChanges();
        }
    }

    async function openWardrobe(): Promise<HTMLElement> {
        fixture?.destroy();
        fixture = TestBed.createComponent(KecleonShopDialogComponent);
        fixture.detectChanges();
        await settle();
        const el = fixture.nativeElement as HTMLElement;
        [...el.querySelectorAll<HTMLButtonElement>('.tab')].find(b => b.textContent!.trim() === 'story.shop.tab.wardrobe')!.click();
        fixture.detectChanges();
        return el;
    }

    const cells = (el: HTMLElement): HTMLButtonElement[] => [
        ...el.querySelectorAll<HTMLButtonElement>('.grid [role="gridcell"] button'),
    ];
    const today = serverShelves(DAY).wardrobe;
    const pieceOf = (index: number) => wardrobeWareAccessory(today[index].itemKey)!;

    it("lists today's server pieces by translated name and price, each drawn from its own pixels", async () => {
        const el = await openWardrobe();
        const labels = cells(el).map(b => b.getAttribute('aria-label')!);
        expect(labels).toHaveLength(today.length);
        today.forEach((entry, i) => {
            expect(labels[i]).toContain(`story.wardrobe.${pieceOf(i).id}, `);
            expect(labels[i]).toContain(`"price":${entry.buyPrice}`);
        });
        expect(cells(el)[0].querySelector('svg.accessory rect')).not.toBeNull();
        expect(el.querySelector('.panel-desc')?.textContent).toContain('story.shop.wardrobe.info');
    });

    it('buys a piece into the wardrobe, never the bag, and takes it off the shelf for good', async () => {
        let el = await openWardrobe();
        const first = pieceOf(0);
        cells(el)[0].click();
        fixture.detectChanges();
        await fixture.whenStable();
        el.querySelector<HTMLButtonElement>('.panel-actions button.action')!.click();
        await settle();

        expect(save.money).toBe(5_000 - today[0].buyPrice);
        expect(save.addToBag).not.toHaveBeenCalled();
        expect(save.town.wardrobe).toEqual({ v: 1, owned: [first.id] });
        expect(TestBed.inject(WardrobeOwnershipService).owned().has(first.id)).toBe(true);
        expect(el.querySelector('.notice')!.textContent).toContain('story.shop.wardrobe.bought');
        expect(cells(el)).toHaveLength(today.length - 1);
        // The piece left the shelf, so the panel now shows the NEXT one, and
        // focus went back to the shelf: a second Enter must not buy that.
        await fixture.whenStable();
        expect(el.querySelector('.panel .panel-title')!.textContent).toContain(`story.wardrobe.${pieceOf(1).id}`);
        expect(document.activeElement).toBe(cells(el)[0]);

        el = await openWardrobe();
        expect(cells(el).map(b => b.getAttribute('aria-label')).join()).not.toContain(`story.wardrobe.${first.id},`);
    });

    it('refuses when short, and grants nothing', async () => {
        save.money = 10;
        const el = await openWardrobe();
        cells(el)[0].click();
        fixture.detectChanges();
        await fixture.whenStable();
        el.querySelector<HTMLButtonElement>('.panel-actions button.action')!.click();
        await settle();
        expect(el.querySelector('.notice')!.textContent).toContain('story.shop.refresh.short');
        expect(save.town.wardrobe).toBeUndefined();
        expect(cells(el)).toHaveLength(today.length);
    });
});


describe('KecleonShopDialogComponent — the Workshop shelf (doc 53 §2.3)', () => {
    let fixture: ReturnType<typeof TestBed.createComponent<KecleonShopDialogComponent>>;
    const DAY = '2026-10-05';

    class WorkshopSave {
        money = 5_000;
        bag: { itemId: string; qty: number; stickyQty?: number }[] = [];
        storage: { itemId: string; qty: number; lockedQty: number }[] = [];
        rooms: Record<string, unknown>[] = [];
        town = { id: 'main' } as PmdTownRecords;
        profileChanges = () => NEVER;
        getFavoriteItems = async () => new Set<string>();
        getProfile = async () => ({ money: this.money, rankPoints: 0 });
        getTownLook = async () => ({});
        getBag = async () => this.bag.map(row => ({ stickyQty: 0, ...row }));
        getStorage = async () => this.storage;
        getHome = async () => ({ id: 'main', rooms: this.rooms });
        canAddToBag = vi.fn(async () => true);
        addToBag = vi.fn(async (itemId: string, qty = 1) => {
            const row = this.bag.find(r => r.itemId === itemId);
            if (row) row.qty += qty;
            else this.bag.push({ itemId, qty });
            return true;
        });
        deliverToBag = async (itemId: string, qty: number) => {
            await (this.addToBag as (itemId: string, qty: number) => Promise<unknown>)(itemId, qty);
            return { toBag: qty, toStorage: 0, locked: 0 };
        };
        spendMoney = async (amount: number) => {
            if (amount > this.money) return false;
            this.money -= amount;
            return true;
        };
        removeFromBag = vi.fn(async (itemId: string, qty = 1) => {
            const row = this.bag.find(r => r.itemId === itemId);
            if (!row || row.qty < qty) return false;
            row.qty -= qty;
            this.bag = this.bag.filter(r => r.qty > 0);
            return true;
        });
        earnMoney = vi.fn(async (amount: number) => {
            this.money += amount;
        });
        getTownRecords = async () => ({ ...this.town });
        mutateTownRecords = async <T>(
            mutate: (current: PmdTownRecords) => TownRecordsMutation<T>,
        ): Promise<T> => {
            const { patch, result } = mutate({ ...this.town });
            this.town = { ...this.town, ...patch };
            return result;
        };
    }
    let save: WorkshopSave;

    beforeEach(async () => {
        save = new WorkshopSave();
        await TestBed.configureTestingModule({
            imports: [KecleonShopDialogComponent],
            providers: [
                { provide: DialogRef, useValue: { close: vi.fn() } },
                { provide: DIALOG_DATA, useValue: { kind: 'wares' } },
                {
                    provide: TranslateService,
                    useValue: {
                        instant: (key: string, params?: object) =>
                            params ? `${key} ${JSON.stringify(params)}` : key,
                    },
                },
                { provide: SaveService, useValue: save },
                { provide: SyncService, useValue: { markDirty: vi.fn() } },
                { provide: DailyCycleService, useValue: { resolve: async () => ({ dayKey: DAY }) } },
                { provide: WaresStockService, useValue: waresStockStub(DAY) },
                { provide: ItemGrantService, useValue: { offerRoomFor: async () => false } },
                { provide: PendingGrantStore, useValue: {} },
                { provide: ProgressService, useValue: { clearedIds: () => new Set<string>() } },
                {
                    provide: EmoteService,
                    useValue: { ownedBy: () => new Set<string>() },
                },
                { provide: TownRecordsService, useValue: { garden: async () => ({ wild: [] }) } },
                {
                    provide: HomeTerrainService,
                    useValue: { def: () => ({ nameKey: 'terrain' }), terrain: () => 'meadow', pickOwed: async () => false },
                },
            ],
        }).compileComponents();
    });
    afterEach(() => fixture?.destroy());

    async function settle(): Promise<void> {
        for (let i = 0; i < 4; i++) {
            await new Promise(resolve => setTimeout(resolve, 0));
            fixture.detectChanges();
        }
    }

    async function openWorkshop(): Promise<HTMLElement> {
        fixture?.destroy();
        fixture = TestBed.createComponent(KecleonShopDialogComponent);
        fixture.detectChanges();
        await settle();
        const el = fixture.nativeElement as HTMLElement;
        [...el.querySelectorAll<HTMLButtonElement>('.tab')].find(b => b.textContent!.trim() === 'story.shop.tab.workshop')!.click();
        fixture.detectChanges();
        return el;
    }

    const labels = (el: HTMLElement): string[] =>
        [...el.querySelectorAll<HTMLButtonElement>('.grid [role="gridcell"] button')].map(
            b => b.getAttribute('aria-label')!,
        );

    async function buy(el: HTMLElement, name: string): Promise<void> {
        const index = labels(el).findIndex(label => label.startsWith(name));
        expect(index, `${name} is not on the shelf`).toBeGreaterThanOrEqual(0);
        el.querySelectorAll<HTMLButtonElement>('.grid [role="gridcell"] button')[index].click();
        fixture.detectChanges();
        await fixture.whenStable();
        el.querySelector<HTMLButtonElement>('.panel-actions button.action')!.click();
        await settle();
    }

    /** What the Workshop tab shows to a player who owns none of it: the save's rows, then the server's scrolls. */
    const shelf = () => [
        ...workshopShelf({ ownedStations: new Set(), ownedTools: new Set() }),
        ...serverShelves(DAY).scrolls,
    ];
    /**
     * Every row of the open shelf, on every page. jsdom draws only the first
     * window of cells, and the day's scrolls (`WARES_CONFIG.scrollsPerDay`)
     * can run past it, so a count of the whole shelf reads the rows.
     */
    const shelfKeys = (): string[] =>
        (fixture.componentInstance as unknown as { rows(): { key: string }[] }).rows().map(row => row.key);

    it('opens on this shelf alone from Sudowoodo\'s menu: a window by its name, with nothing to switch to', async () => {
        TestBed.overrideProvider(DIALOG_DATA, { useValue: { kind: 'wares', only: ['workshop'] } });
        fixture = TestBed.createComponent(KecleonShopDialogComponent);
        const el = fixture.nativeElement as HTMLElement;
        document.body.appendChild(el);
        fixture.detectChanges();
        await settle();
        expect(el.querySelector('h2.title')!.textContent!.trim()).toBe('story.shop.tab.workshop');
        expect([...el.querySelectorAll('.tab')].map(tab => tab.textContent!.trim())).toEqual(['story.shop.tab.workshop']);
        expect(el.querySelector('app-pmd-tab-strip')!.classList).toContain('single');
        // With no tab on show, the keys start on the first ware.
        expect(document.activeElement?.getAttribute('aria-label')).toMatch(/^Crafting Table, /);
        // A window of its own, not the panel of the walk-in shop.
        expect(el.classList).not.toContain('beside');
        expect(shelfKeys()).toEqual(shelf().map(entry => entry.itemKey));
    });

    it('leads with the Crafting Table and sells none of the stations it took over', async () => {
        const today = labels(await openWorkshop());
        expect(today[0]).toMatch(/^Crafting Table, /);
        expect(today.some(label => /^(Anvil|Loom|Spinning Wheel|Sewing Machine|Potter's Wheel), /.test(label))).toBe(false);
    });

    it('stocks the table, the basic tools, bundles and the day\'s scrolls on its own tab', async () => {
        const el = await openWorkshop();
        const today = labels(el);
        expect(shelfKeys()).toEqual(shelf().map(entry => entry.itemKey));
        expect(today[0]).toMatch(/^Crafting Table, /);
        expect(today.some(label => label.startsWith(`Wood ×${BALANCE.crafting.workshopBundle}, `))).toBe(true);
        expect(today.some(label => label.startsWith('story.shop.workshop.scroll.name'))).toBe(true);
    });

    it('sells a bundle as one press: the whole bundle into the bag, at the bundle price', async () => {
        const el = await openWorkshop();
        const bundle = BALANCE.crafting.workshopBundle;
        await buy(el, `Wood ×${bundle}`);
        // A row built from the save is not api-time's stock: no check.
        expect((TestBed.inject(WaresStockService) as unknown as ReturnType<typeof waresStockStub>).check).not.toHaveBeenCalled();
        expect(save.canAddToBag).toHaveBeenCalledWith('wood', bundle);
        expect(save.addToBag).toHaveBeenCalledWith('wood', bundle);
        expect(save.money).toBe(5_000 - BALANCE.crafting.materialPrice.common.buy * bundle);
        // A bundle never runs out.
        expect(labels(el).some(label => label.startsWith(`Wood ×${bundle}, `))).toBe(true);
    });

    it('teaches a scroll into the known set, never the bag, and takes its row off', async () => {
        const el = await openWorkshop();
        const scroll = shelf().find(entry => scrollWareRecipe(entry.itemKey))!;
        const recipe = scrollWareRecipe(scroll.itemKey)!;
        const before = shelfKeys();
        await buy(el, `story.shop.workshop.scroll.name`);
        expect(save.money).toBe(5_000 - BALANCE.crafting.scrollPrice);
        expect(save.addToBag).not.toHaveBeenCalled();
        expect(save.town.crafting?.known).toContain(recipe.id);
        expect(el.querySelector('.notice')!.textContent).toContain('story.shop.workshop.scroll.bought');
        expect(shelfKeys()).toEqual(before.filter(key => key !== scroll.itemKey));
    });

    it('buys back a piece Kecleon no longer sells, at its unchanged price (doc 53 §13 Q2)', async () => {
        // The bed has a recipe, so api-time never stocks it; owning one still sells.
        expect(waresStockFixture(DAY).rows.some(row => row.itemKey === 'bed')).toBe(false);
        save.bag = [{ itemId: 'bed', qty: 1 }];
        const el = await openWorkshop();
        [...el.querySelectorAll<HTMLButtonElement>('.tab')].find(b => b.textContent!.trim() === 'story.shop.tab.sell')!.click();
        fixture.detectChanges();
        await buy(el, 'Bed');
        expect(save.removeFromBag).toHaveBeenCalledWith('bed', 1);
        expect(save.money).toBe(5_000 + SHOP_PRICING['bed'].sellPrice);
    });

    /**
     * `WARES_CONFIG.scrollsPerDay` is 8 (doc 53 §15, raised from 5): eight
     * once overflowed the Workshop's first page of twelve cells, which is
     * why the count waited on the shelf paging. A new player owns nothing,
     * so the table, every tool and every bundle is up beside them: the rail
     * has to count a second page, and the cursor has to reach every scroll,
     * on either page.
     */
    it('pages a new player\'s shelf of eight scrolls, and every scroll can be reached', async () => {
        const scrollRows = WARES_CATALOG.filter(row => row.kind === 'scroll' && scrollWareRecipe(row.id))
            .slice(0, 8)
            .map(row => ({ itemKey: row.id, shelf: row.shelf, buyPrice: row.buyPrice, qty: 1, seasonal: false }));
        expect(scrollRows).toHaveLength(8);
        const wares = TestBed.inject(WaresStockService) as unknown as ReturnType<typeof waresStockStub>;
        const stock = { ...waresStockFixture(DAY), rows: scrollRows };
        wares.load.mockImplementation(async () => ({ state: 'open', stock }));
        wares.reload.mockImplementation(async () => ({ state: 'open', stock }));

        const el = await openWorkshop();
        const shop = fixture.componentInstance as unknown as {
            rows(): { key: string; name: string }[];
            shelfFocus: { point(index: number): void };
        };
        const saveRows = workshopShelf({ ownedStations: new Set(), ownedTools: new Set() });
        expect(shop.rows().map(row => row.key)).toEqual([
            ...saveRows.map(entry => entry.itemKey),
            ...scrollRows.map(row => row.itemKey),
        ]);
        const page = BALANCE.iconGridColumns * BALANCE.iconGridRows;
        expect(shop.rows().length).toBeGreaterThan(page);

        const counter = () => el.querySelector('app-pmd-cursor-rail .counter')!.textContent!.trim();
        expect(counter()).toBe('list_nav.page {"page":1,"pages":2}');
        // The first page is drawn whole.
        expect(labels(el)).toHaveLength(page);

        for (const row of scrollRows) {
            const at = shop.rows().findIndex(shelfRow => shelfRow.key === row.itemKey);
            shop.shelfFocus.point(at);
            fixture.detectChanges();
            await fixture.whenStable();
            fixture.detectChanges();
            const name = shop.rows()[at].name;
            expect(counter(), row.itemKey).toBe(`list_nav.page {"page":${Math.floor(at / page) + 1},"pages":2}`);
            expect(labels(el).some(label => label.startsWith(`${name}, `)), `${row.itemKey} is not drawn`).toBe(true);
            expect(el.querySelector('.panel .panel-title')!.textContent!.trim(), row.itemKey).toBe(name);
        }
    });

    it('takes the table off once it is placed, and a tool once it is in storage', async () => {
        save.rooms = [
            {
                id: 'main',
                placed: [
                    { instanceId: 't-1', furnitureId: 'crafting_table' },
                ],
            },
        ];
        save.storage = [{ itemId: 'saw', qty: 1, lockedQty: 0 }];
        const el = await openWorkshop();
        expect(labels(el).some(label => label.startsWith('Crafting Table, '))).toBe(false);
        expect(labels(el).some(label => label.startsWith('Saw, '))).toBe(false);
        expect(labels(el).some(label => label.startsWith('Hammer, '))).toBe(true);
    });

    describe('where homes are of the packs’ pieces', () => {
        const home = { hasTable: vi.fn(async () => false), tableWaits: vi.fn(async () => false), buyPiece: vi.fn(async (_ware: string, _price: number): Promise<'bought' | 'short' | 'full'> => 'bought') };
        beforeEach(() => {
            usePacks();
            convertFurniture();
            home.hasTable.mockReset().mockResolvedValue(false);
            home.tableWaits.mockReset().mockResolvedValue(false);
            home.buyPiece.mockReset().mockResolvedValue('bought');
            TestBed.overrideProvider(PrizeHomeLoader, { useValue: home });
        });
        afterEach(() => {
            usePacks(false);
            convertFurniture(false);
        });

        it('sells the table at its price straight to the home, whatever the bag has room for, and then no more', async () => {
            const el = await openWorkshop();
            save.canAddToBag.mockResolvedValue(false);
            const price = workshopShelf({ ownedStations: new Set(), ownedTools: new Set() })[0].buyPrice;
            expect(price).toBe(850);
            home.buyPiece.mockImplementation(async () => {
                home.hasTable.mockResolvedValue(true);
                return 'bought';
            });
            await buy(el, 'Crafting Table');
            expect(home.buyPiece).toHaveBeenCalledExactlyOnceWith('1606/R1606_Crafting_Table_1', price);
            expect(save.addToBag).not.toHaveBeenCalled();
            expect(el.querySelector('.notice')!.textContent).toContain('story.shop.notice.bought_home');
            expect(labels(el).some(label => label.startsWith('Crafting Table, '))).toBe(false);
        });

        it('sells none to whoever has one, also when that was only learned at the till', async () => {
            const el = await openWorkshop();
            home.hasTable.mockResolvedValue(true);
            await buy(el, 'Crafting Table');
            expect(home.buyPiece).not.toHaveBeenCalled();
            expect(labels(el).some(label => label.startsWith('Crafting Table, '))).toBe(false);
        });

        it('says where the table is to whoever has one and has not put it out', async () => {
            home.hasTable.mockResolvedValue(true);
            home.tableWaits.mockResolvedValue(true);
            const el = await openWorkshop();
            expect(el.querySelector('.notice')!.textContent).toContain('packRooms.stay.tableWaits');
        });

        it('says so when the player is short', async () => {
            const el = await openWorkshop();
            home.buyPiece.mockResolvedValue('short');
            await buy(el, 'Crafting Table');
            expect(el.querySelector('.notice')!.textContent).toContain('story.shop.refresh.short');
        });
    });
});

describe('KecleonShopDialogComponent — the bag counter (#1580)', () => {
    let fixture: ReturnType<typeof TestBed.createComponent<KecleonShopDialogComponent>>;

    /** A save whose bag a buy really fills, so the header has something to move. */
    class BagSave {
        money = 10_000;
        bag: { itemId: string; qty: number; stickyQty: number }[] = [
            // Unstackable, so three slots
            { itemId: 'power_band', qty: 3, stickyQty: 0 },
        ];
        fits = true;
        profileChanges = () => NEVER;
        getFavoriteItems = async () => new Set<string>();
        getProfile = async () => ({ money: this.money, rankPoints: 0 });
        getTownLook = async () => ({});
        getBag = async () => this.bag.map(row => ({ ...row }));
        canAddToBag = vi.fn(async () => this.fits);
        addToBag = vi.fn(async (itemId: string, qty: number) => {
            const row = this.bag.find(r => r.itemId === itemId);
            if (row) row.qty += qty;
            else this.bag.push({ itemId, qty, stickyQty: 0 });
            return true;
        });
        deliverToBag = async (itemId: string, qty: number) => {
            await (this.addToBag as (itemId: string, qty: number) => Promise<unknown>)(itemId, qty);
            return { toBag: qty, toStorage: 0, locked: 0 };
        };
        spendMoney = vi.fn(async (amount: number) => {
            if (amount > this.money) return false;
            this.money -= amount;
            return true;
        });
        getTownRecords = async () => ({ id: 'main' }) as PmdTownRecords;
        mutateTownRecords = async <T>(
            mutate: (current: PmdTownRecords) => TownRecordsMutation<T>,
        ): Promise<T> => mutate({ id: 'main' } as PmdTownRecords).result;
    }

    const CAP = rankForRp(0).bagSlots;
    let save: BagSave;
    let offerRoomFor: ReturnType<typeof vi.fn>;

    beforeEach(async () => {
        save = new BagSave();
        offerRoomFor = vi.fn(async () => false);
        await TestBed.configureTestingModule({
            imports: [KecleonShopDialogComponent],
            providers: [
                { provide: DialogRef, useValue: { close: vi.fn() } },
                { provide: DIALOG_DATA, useValue: { kind: 'items' } },
                {
                    provide: TranslateService,
                    useValue: {
                        instant: (key: string, params?: Record<string, unknown>) =>
                            key.startsWith('capacity.') && params
                                ? `${key}:${params['used']}/${params['max']}`
                                : key,
                    },
                },
                { provide: SaveService, useValue: save },
                { provide: SyncService, useValue: { markDirty: vi.fn() } },
                { provide: ItemGrantService, useValue: { offerRoomFor } },
                { provide: ProgressService, useValue: { clearedIds: () => new Set<string>() } },
                { provide: DailyCycleService, useValue: { resolve: async () => ({ dayKey: TODAY }) } },
            ],
        }).compileComponents();
    });

    afterEach(() => fixture?.destroy());

    async function settle(): Promise<void> {
        for (let i = 0; i < 4; i++) {
            await new Promise(resolve => setTimeout(resolve, 0));
            fixture.detectChanges();
        }
    }

    async function open(): Promise<HTMLElement> {
        fixture = TestBed.createComponent(KecleonShopDialogComponent);
        fixture.detectChanges();
        await settle();
        return fixture.nativeElement as HTMLElement;
    }

    /** The header counter: what it shows, and what a screen reader hears. */
    function counter(el: HTMLElement): { shown: string; spoken: string } {
        const node = el.querySelector('.money .capacity');
        expect(node, el.innerHTML).not.toBeNull();
        return {
            shown: node!.querySelector('[aria-hidden="true"]')!.textContent!.trim(),
            spoken: node!.querySelector('.sr-only')!.textContent!.trim(),
        };
    }

    /**
     * A ware that takes exactly one fresh slot: not one already in the bag,
     * and not ammo, which sells by a random handful.
     */
    const WARE = dailyShopStock(TODAY, 0, 'items', 0).find(
        w => w.itemKey !== 'power_band' && getItemDef(w.itemKey)?.category !== 'throwable',
    )!;

    async function buyWare(el: HTMLElement): Promise<void> {
        const name = ITEM_CONFIGS[WARE.itemKey]?.name ?? WARE.itemKey;
        const cell = [...el.querySelectorAll<HTMLButtonElement>('.grid [role="gridcell"] button')].find(b =>
            b.getAttribute('aria-label')!.startsWith(`${name}, `),
        )!;
        cell.click();
        fixture.detectChanges();
        await fixture.whenStable();
        el.querySelector<HTMLButtonElement>('.panel-actions button.action')!.click();
        await settle();
    }

    it('shows the whole bag in slots beside the purse, and moves after a buy', async () => {
        const el = await open();
        expect(counter(el)).toEqual({
            shown: `capacity.bag:3/${CAP}`,
            spoken: `capacity.aria.bag:3/${CAP}`,
        });

        await buyWare(el);
        expect(save.addToBag).toHaveBeenCalledWith(WARE.itemKey, expect.any(Number));
        expect(counter(el).shown).toBe(`capacity.bag:4/${CAP}`);
    });

    it("says Kecleon's keyed full-bag line, and charges nothing", async () => {
        save.fits = false;
        const el = await open();
        await buyWare(el);

        expect(offerRoomFor).toHaveBeenCalled();
        expect(el.querySelector('.notice')!.textContent!.trim()).toBe('story.shop.bagFull');
        expect(save.spendMoney).not.toHaveBeenCalled();
        expect(save.addToBag).not.toHaveBeenCalled();
        expect(counter(el).shown).toBe(`capacity.bag:3/${CAP}`);
    });

    it('re-reads the counter after the make-room offer, even when the ware still does not fit', async () => {
        save.fits = false;
        // The panel put one Power Band away, but that was not room enough
        offerRoomFor.mockImplementation(async () => {
            save.bag[0].qty -= 1;
            return true;
        });
        const el = await open();
        await buyWare(el);

        expect(el.querySelector('.notice')!.textContent!.trim()).toBe('story.shop.bagFull');
        expect(counter(el).shown).toBe(`capacity.bag:2/${CAP}`);
    });
});

/**
 * Sudowoodo Wares on api-time's day stock (#4598): the furniture, Wardrobe
 * and scroll rows come from `WaresStockService.load()`, never a roll on the
 * device; there is no Refresh; a closed `load()` turns the shelves into one
 * closed panel with Try again, while Sell still works; and a server row is
 * sold only after `check()` says `'ok'`.
 *
 * The stock here is HAND-PICKED (a bench, one Wardrobe piece, one scroll),
 * not a day's roll, so "the shelf shows what the server sent" cannot pass by
 * the server and a client roll happening to agree.
 */
describe("KecleonShopDialogComponent — Sudowoodo Wares on api-time's stock (#4598)", () => {
    let fixture: ReturnType<typeof TestBed.createComponent<KecleonShopDialogComponent>>;
    /** The server's game day, deliberately not `DailyCycleService`'s. */
    const SERVER_DAY = '2026-11-23';
    const CLIENT_DAY = '2026-11-22';

    const fixtureRows = waresStockFixture(SERVER_DAY).rows;
    const piece = fixtureRows.find(row => row.shelf === 'wardrobe')!;
    const scroll = fixtureRows.find(row => row.shelf === 'workshop')!;
    const bench = { itemKey: 'bench', shelf: 'seating', buyPrice: 850, qty: 3, seasonal: false };
    const STOCK = { ...waresStockFixture(SERVER_DAY), rows: [bench, piece, scroll] };

    class WaresSave {
        money = 10_000;
        bag: { itemId: string; qty: number; stickyQty: number }[] = [];
        town = { id: 'main' } as PmdTownRecords;
        profileChanges = () => NEVER;
        getFavoriteItems = async () => new Set<string>();
        getProfile = async () => ({ money: this.money, rankPoints: 0 });
        getTownLook = async () => ({});
        getBag = async () => this.bag;
        getStorage = async () => [];
        getHome = async (): Promise<{ id: string; rooms: Record<string, unknown>[] }> => ({ id: 'main', rooms: [] });
        canAddToBag = async () => true;
        addToBag = vi.fn(async () => true);
        deliverToBag = async (itemId: string, qty: number) => {
            await (this.addToBag as (itemId: string, qty: number) => Promise<unknown>)(itemId, qty);
            return { toBag: qty, toStorage: 0, locked: 0 };
        };
        removeFromBag = vi.fn(async () => true);
        earnMoney = vi.fn(async () => undefined);
        spendMoney = vi.fn(async (amount: number) => {
            if (amount > this.money) return false;
            this.money -= amount;
            return true;
        });
        getTownRecords = async () => ({ ...this.town });
        mutateTownRecords = async <T>(
            mutate: (current: PmdTownRecords) => TownRecordsMutation<T>,
        ): Promise<T> => {
            const { patch, result } = mutate({ ...this.town });
            this.town = { ...this.town, ...patch };
            return result;
        };
    }
    let save: WaresSave;
    let wares: ReturnType<typeof waresStockStub>;
    /** Sudowoodo's portrait off a stand-in CDN: dex 0185's base face. */
    const PORTRAIT_URL = 'portraits/0185/0000/Normal.png';
    const portraits = {
        getManifest: vi.fn(async (dexId: string) =>
            dexId === '0185' ? { variants: { '0000': { traits: ['Normal'] } } } : null,
        ),
        preloadTraits: vi.fn(async () => undefined),
        buildImageUrl: vi.fn(() => PORTRAIT_URL),
    };

    beforeEach(async () => {
        save = new WaresSave();
        wares = waresStockStub(SERVER_DAY);
        wares.load.mockImplementation(async () => ({ state: 'open', stock: STOCK }));
        wares.reload.mockImplementation(async () => ({ state: 'open', stock: STOCK }));
        await TestBed.configureTestingModule({
            imports: [KecleonShopDialogComponent],
            providers: [
                { provide: DialogRef, useValue: { close: vi.fn() } },
                { provide: DIALOG_DATA, useValue: { kind: 'wares' } },
                { provide: PortraitLoaderService, useValue: portraits },
                {
                    provide: TranslateService,
                    useValue: {
                        instant: (key: string, params?: object) =>
                            params ? `${key} ${JSON.stringify(params)}` : key,
                    },
                },
                { provide: SaveService, useValue: save },
                { provide: SyncService, useValue: { markDirty: vi.fn() } },
                { provide: DailyCycleService, useValue: { resolve: async () => ({ dayKey: CLIENT_DAY }) } },
                { provide: WaresStockService, useValue: wares },
                { provide: ItemGrantService, useValue: { offerRoomFor: async () => false } },
                { provide: PendingGrantStore, useValue: {} },
                { provide: ProgressService, useValue: { clearedIds: () => new Set<string>() } },
                {
                    provide: EmoteService,
                    useValue: { ownedBy: () => new Set<string>(), grantPurchase: async () => undefined },
                },
                { provide: TownRecordsService, useValue: { garden: async () => ({ wild: [] }) } },
                {
                    provide: HomeTerrainService,
                    useValue: { def: () => ({ nameKey: 'terrain' }), terrain: () => 'meadow', pickOwed: async () => false },
                },
            ],
        }).compileComponents();
    });
    afterEach(() => fixture?.destroy());

    async function settle(): Promise<void> {
        for (let i = 0; i < 4; i++) {
            await new Promise(resolve => setTimeout(resolve, 0));
            fixture.detectChanges();
        }
    }

    async function open(): Promise<HTMLElement> {
        fixture?.destroy();
        fixture = TestBed.createComponent(KecleonShopDialogComponent);
        fixture.detectChanges();
        await settle();
        return fixture.nativeElement as HTMLElement;
    }

    function openShelf(el: HTMLElement, name: string): void {
        [...el.querySelectorAll<HTMLButtonElement>('.tab')].find(b => b.textContent!.trim() === name)!.click();
        fixture.detectChanges();
    }

    const labels = (el: HTMLElement): string[] =>
        [...el.querySelectorAll<HTMLButtonElement>('.grid [role="gridcell"] button')].map(
            b => b.getAttribute('aria-label')!,
        );
    const empty = (el: HTMLElement): string | null =>
        el.querySelector('.cell.empty')?.textContent?.trim() ?? null;
    const notice = (el: HTMLElement): string => el.querySelector('.notice')?.textContent ?? '';

    /** Buy the first cell of the open shelf through its panel. */
    async function buyFirst(el: HTMLElement): Promise<void> {
        el.querySelector<HTMLButtonElement>('.grid [role="gridcell"] button')!.click();
        fixture.detectChanges();
        await fixture.whenStable();
        el.querySelector<HTMLButtonElement>('.panel-actions button.action')!.click();
        await settle();
    }

    const pieceName = `story.wardrobe.${wardrobeWareAccessory(piece.itemKey)!.id}`;

    it('leaves furniture, wallpaper and floors to the shop the player walks round, once the art packs are on', async () => {
        usePacks();
        const teaches = (makes: 'item' | 'furniture', id?: string) => {
            const recipe = CRAFT_RECIPES.find(({ learn, output }) => learn === 'scroll' && output.kind === makes && (!id || output.id === id))!;
            return { ...scroll, itemKey: scrollWareId(recipe.id) };
        };
        const scrolls = [teaches('furniture'), teaches('furniture', 'crop_bed_reviver'), teaches('item')];
        wares.load.mockImplementation(async () => ({ state: 'open', stock: { ...STOCK, rows: [bench, piece, ...scrolls] } }));
        try {
            const el = await open();
            const tabs = [...el.querySelectorAll('.tab')].map(tab => tab.textContent!.trim().replace('story.shop.tab.', ''));
            expect(tabs).toEqual(['plants', 'workshop', 'ground', 'wardrobe', 'emotes', 'sell', 'buyback']);
            const shown: string[] = [];
            for (const tab of ['plants', 'workshop', 'ground', 'wardrobe', 'emotes']) {
                openShelf(el, `story.shop.tab.${tab}`);
                shown.push(...labels(el));
            }
            expect(shown.some(label => label.includes(pieceName))).toBe(true);
            expect(shown.filter(label => label.startsWith('Bench, '))).toEqual([]);
            // Of the recipes, a garden bed's and a material's, and no old furniture's.
            expect(shown.filter(label => label.startsWith('story.shop.workshop.scroll.name'))).toHaveLength(2);
            // The day's set is furniture; when the stock changes still matters.
            expect(el.querySelector('.weekday')).toBeNull();
            expect(el.querySelector('.next-stock')).not.toBeNull();
        } finally {
            usePacks(false);
        }
    });

    it('puts the server rows on their shelves, at the server price and quantity, and nothing rolled', async () => {
        const el = await open();
        expect(wares.load).toHaveBeenCalledOnce();
        openShelf(el, 'story.shop.tab.seating');
        expect(labels(el)).toHaveLength(1);
        expect(labels(el)[0]).toMatch(/^Bench, /);
        expect(labels(el)[0]).toContain('"price":850');
        expect(labels(el)[0]).toContain('"count":3');
        openShelf(el, 'story.shop.tab.tables');
        expect(labels(el)).toEqual([]);
        openShelf(el, 'story.shop.tab.wardrobe');
        expect(labels(el)).toHaveLength(1);
        expect(labels(el)[0]).toContain(`${pieceName}, `);
        openShelf(el, 'story.shop.tab.workshop');
        const scrolls = labels(el).filter(label => label.startsWith('story.shop.workshop.scroll.name'));
        expect(scrolls).toHaveLength(1);
        expect(scrolls[0]).toContain(`"price":${scroll.buyPrice}`);
    });

    it('checks a server row before the till, at its list price, and books the sale on the server day at index 0', async () => {
        const el = await open();
        openShelf(el, 'story.shop.tab.seating');
        await buyFirst(el);
        expect(wares.check).toHaveBeenCalledWith({ dayKey: SERVER_DAY, itemKey: 'bench', qty: 1, buyPrice: 850 });
        expect(save.money).toBe(10_000 - 850);
        expect(save.addToBag).toHaveBeenCalledWith('bench', 1);
        expect(save.town.shopSales).toEqual({ dateUtc: SERVER_DAY, sold: { wares: { '0': { bench: 1 } } } });

        // Reopened: the same server rows, less what was sold. No restock.
        const again = await open();
        openShelf(again, 'story.shop.tab.seating');
        expect(labels(again)[0]).toContain('"count":2');
    });

    it('checks a Wardrobe piece and a scroll too, since both are rows of the server stock', async () => {
        const el = await open();
        openShelf(el, 'story.shop.tab.wardrobe');
        await buyFirst(el);
        expect(wares.check).toHaveBeenLastCalledWith({
            dayKey: SERVER_DAY,
            itemKey: piece.itemKey,
            qty: 1,
            buyPrice: piece.buyPrice,
        });
        expect(notice(el)).toContain('story.shop.wardrobe.bought');
        openShelf(el, 'story.shop.tab.workshop');
        const index = labels(el).findIndex(label => label.startsWith('story.shop.workshop.scroll.name'));
        el.querySelectorAll<HTMLButtonElement>('.grid [role="gridcell"] button')[index].click();
        fixture.detectChanges();
        await fixture.whenStable();
        el.querySelector<HTMLButtonElement>('.panel-actions button.action')!.click();
        await settle();
        expect(wares.check).toHaveBeenLastCalledWith({
            dayKey: SERVER_DAY,
            itemKey: scroll.itemKey,
            qty: 1,
            buyPrice: scroll.buyPrice,
        });
        expect(notice(el)).toContain('story.shop.workshop.scroll.bought');
    });

    it("reloads the stock on 'stale-day', says it changed, and charges and books nothing", async () => {
        wares.check.mockResolvedValueOnce('stale-day');
        const el = await open();
        openShelf(el, 'story.shop.tab.seating');
        await buyFirst(el);
        expect(wares.load).toHaveBeenCalledTimes(2);
        expect(notice(el)).toContain('story.shop.wares.changed');
        expect(save.spendMoney).not.toHaveBeenCalled();
        expect(save.addToBag).not.toHaveBeenCalled();
        expect(save.town.shopSales).toBeUndefined();
        expect(labels(el)[0]).toContain('"count":3');
    });

    it("refuses with the closed line on 'unreachable', and grants nothing", async () => {
        wares.check.mockResolvedValueOnce('unreachable');
        const el = await open();
        openShelf(el, 'story.shop.tab.wardrobe');
        await buyFirst(el);
        expect(notice(el)).toContain('story.shop.wares.closed');
        expect(save.spendMoney).not.toHaveBeenCalled();
        expect(save.town.wardrobe).toBeUndefined();
        expect(labels(el)).toHaveLength(1);
    });

    it.each(['not-in-stock', 'price-mismatch', 'over-stock'] as const)(
        "refuses '%s' with a line naming it",
        async code => {
            wares.check.mockResolvedValueOnce(code);
            const el = await open();
            openShelf(el, 'story.shop.tab.seating');
            await buyFirst(el);
            expect(notice(el)).toContain(`story.shop.wares.refused {"code":"${code}"}`);
            expect(save.spendMoney).not.toHaveBeenCalled();
            expect(save.addToBag).not.toHaveBeenCalled();
        },
    );

    it('asks api-time nothing when the player is short, and says so', async () => {
        save.money = 10;
        const el = await open();
        openShelf(el, 'story.shop.tab.seating');
        await buyFirst(el);
        expect(wares.check).not.toHaveBeenCalled();
        expect(notice(el)).toContain('story.shop.refresh.short');
    });

    it.each([
        ['wares', false],
        ['items', true],
        ['tms', true],
    ] as const)('draws a Refresh at the %s counter: %s', async (kind, refreshes) => {
        TestBed.overrideProvider(DIALOG_DATA, { useValue: { kind } });
        const el = await open();
        expect(el.querySelector('.refresh') !== null).toBe(refreshes);
        expect([...el.querySelectorAll('button')].some(b => /refresh/i.test(b.textContent ?? ''))).toBe(refreshes);
        // Only the Wares ask api-time for their stock.
        expect(wares.load).toHaveBeenCalledTimes(kind === 'wares' ? 1 : 0);
    });

    const tabNames = (el: HTMLElement): string[] =>
        [...el.querySelectorAll<HTMLButtonElement>('.tab')].map(b => b.textContent!.trim());
    const retryButton = (el: HTMLElement): HTMLButtonElement | null =>
        el.querySelector<HTMLButtonElement>('.closed-state button.closed-retry');
    const CLOSED_TAB = 'story.shop.wares.closed_state.tab';
    const CLOSED_LINE = 'story.shop.wares.closed_state.message';

    it.each(['unreachable', 'refused', 'malformed'] as const)(
        'is one closed panel when the stock is %s: the line once, Try again, no shelves, no pager',
        async reason => {
            wares.load.mockImplementation(async () => ({ state: 'closed', reason }));
            const el = await open();
            expect(el.querySelector('h2.title')!.textContent!.trim()).toBe('story.shop.title.wares');
            // The shelves give way to ONE tab, plus the emotes, Sell and Buy back.
            expect(tabNames(el)).toEqual([CLOSED_TAB, 'story.shop.tab.emotes', 'story.shop.tab.sell', 'story.shop.tab.buyback']);
            expect(el.querySelector('.tab[aria-selected="true"]')!.textContent!.trim()).toBe(CLOSED_TAB);
            // The line, once, in the body; nothing in the footer.
            const message = el.querySelector('.closed-state .closed-message')!;
            expect(message.textContent!.trim()).toBe(CLOSED_LINE);
            expect(message.getAttribute('role')).toBe('status');
            expect(el.textContent!.split(CLOSED_LINE).length - 1).toBe(1);
            // …and not the old footer line (`story.shop.wares.closed`) anywhere.
            expect(el.textContent).not.toMatch(/story\.shop\.wares\.closed(?!_)/);
            expect(el.querySelector('.notice')).toBeNull();
            // No grid, so no empty cell and no "Page 1 / 1" under it.
            expect(el.querySelector('.grid')).toBeNull();
            expect(el.querySelector('app-pmd-cursor-rail')).toBeNull();
            expect(el.querySelector('.cell.empty')).toBeNull();
            // Try again is a real ngx-ui button.
            const retry = retryButton(el)!;
            expect(retry.textContent!.trim()).toBe('story.shop.wares.closed_state.retry');
            expect(retry.hasAttribute('libgamebtn')).toBe(true);
            expect(retry.disabled).toBe(false);
            expect(el.querySelector('.refresh')).toBeNull();
            expect(wares.check).not.toHaveBeenCalled();
        },
    );

    it("draws Sudowoodo's portrait beside the closed line, and leaves it out when the CDN has none", async () => {
        wares.load.mockImplementation(async () => ({ state: 'closed', reason: 'unreachable' }));
        const el = await open();
        const img = el.querySelector<HTMLImageElement>('.closed-state img.closed-portrait')!;
        expect(img.getAttribute('src')).toBe(PORTRAIT_URL);
        // Decoration: the line names him.
        expect(img.getAttribute('alt')).toBe('');
        expect(portraits.getManifest).toHaveBeenCalledWith('0185');

        portraits.getManifest.mockResolvedValueOnce(null);
        const bare = await open();
        expect(bare.querySelector('.closed-state img')).toBeNull();
        expect(retryButton(bare)).not.toBeNull();
    });

    it('on a phone held sideways, the closed panel is one row: the line and Try again, no portrait, and the body scrolls', async () => {
        // 844x390 (operator, 2026-11-22): stacked and centered, the panel was
        // taller than the pane under the tabs, so it rose over the strip and
        // Try again was cut off the bottom. The geometry is
        // ui-scale-probe.spec.ts's; this is the switch it turns on.
        const media = new FakeMediaMatcher({ [UI_SHORT_SCREEN_QUERY]: true });
        TestBed.overrideProvider(MediaMatcher, { useValue: media });
        wares.load.mockImplementation(async () => ({ state: 'closed', reason: 'unreachable' }));
        const el = await open();
        const panel = el.querySelector<HTMLElement>('.closed-state')!;
        const frame = el.querySelector('app-pmd-dialog-frame')!;
        expect(panel.classList.contains('compact')).toBe(true);
        // Sudowoodo's face is on the CDN, and still left out of the row.
        expect(portraits.getManifest).toHaveBeenCalledWith('0185');
        expect(panel.querySelector('img')).toBeNull();
        const row = [...panel.children];
        expect(row).toHaveLength(2);
        expect(row[0].matches('p.closed-message')).toBe(true);
        expect(row[1].matches('button.closed-retry')).toBe(true);
        expect(frame.classList.contains('scroll-none')).toBe(false);

        // Sell is a grid again, windowed: nothing scrolls there.
        openShelf(el, 'story.shop.tab.sell');
        await settle();
        expect(frame.classList.contains('scroll-none')).toBe(true);
        openShelf(el, CLOSED_TAB);
        await settle();
        expect(frame.classList.contains('scroll-none')).toBe(false);

        // Turned upright (not short): the stacked panel, portrait first.
        media.set(UI_SHORT_SCREEN_QUERY, false);
        await settle();
        const upright = el.querySelector<HTMLElement>('.closed-state')!;
        expect(upright.classList.contains('compact')).toBe(false);
        expect(upright.firstElementChild!.matches('img.closed-portrait')).toBe(true);
        expect(frame.classList.contains('scroll-none')).toBe(true);
    });

    it('still buys back at a closed stall: Sell needs no stock list', async () => {
        wares.load.mockImplementation(async () => ({ state: 'closed', reason: 'refused' }));
        save.bag = [{ itemId: 'bench', qty: 1, stickyQty: 0 }];
        const el = await open();
        openShelf(el, 'story.shop.tab.sell');
        expect(labels(el)).toHaveLength(1);
        expect(labels(el)[0]).toMatch(/^Bench, /);
        expect(el.querySelector('.closed-state')).toBeNull();
        await buyFirst(el);
        expect(save.removeFromBag).toHaveBeenCalledWith('bench', 1);
        expect(save.earnMoney).toHaveBeenCalled();
        expect(notice(el)).toContain('story.shop.notice.sold {"item":"Bench"');
        expect(wares.check).not.toHaveBeenCalled();
        // And back to the closed panel.
        openShelf(el, CLOSED_TAB);
        expect(retryButton(el)).not.toBeNull();
    });

    it('still sells emotes at a closed stall: they are never server stock', async () => {
        wares.load.mockImplementation(async () => ({ state: 'closed', reason: 'unreachable' }));
        const el = await open();
        openShelf(el, 'story.shop.tab.emotes');
        await settle();
        expect(el.querySelector('.closed-state')).toBeNull();
        expect(labels(el).length).toBeGreaterThan(0);
        await buyFirst(el);
        expect(save.spendMoney).toHaveBeenCalled();
        expect(wares.check).not.toHaveBeenCalled();
    });

    it('Try again asks api-time afresh and, on an answer, brings every shelf back with focus on the first', async () => {
        wares.load.mockImplementation(async () => ({ state: 'closed', reason: 'unreachable' }));
        const el = await open();
        retryButton(el)!.click();
        await settle();
        expect(wares.reload).toHaveBeenCalledOnce();
        expect(tabNames(el)).toEqual([
            ...WARES_CATEGORIES.map(c => 'story.shop.tab.' + c.key),
            'story.shop.tab.sell',
            'story.shop.tab.buyback',
        ]);
        expect(el.querySelector('.tab[aria-selected="true"]')!.textContent!.trim()).toBe('story.shop.tab.seating');
        expect(document.activeElement).toBe(el.querySelector('.tab[aria-selected="true"]'));
        expect(el.querySelector('.closed-state')).toBeNull();
        expect(labels(el)[0]).toMatch(/^Bench, /);
        expect(el.querySelector('.wares-day')!.classList.contains('shown')).toBe(true);
    });

    it('Try again that fails too keeps the closed panel, its one line and its button', async () => {
        wares.load.mockImplementation(async () => ({ state: 'closed', reason: 'unreachable' }));
        let answer!: (stock: WaresStock) => void;
        wares.reload.mockImplementation(() => new Promise<WaresStock>(resolve => (answer = resolve)));
        const el = await open();
        retryButton(el)!.click();
        fixture.detectChanges();
        // While it asks, the line says so and a second press joins the first.
        expect(el.querySelector('.closed-message')!.textContent!.trim()).toBe(
            'story.shop.wares.closed_state.retrying',
        );
        expect(retryButton(el)!.getAttribute('aria-busy')).toBe('true');
        retryButton(el)!.click();
        expect(wares.reload).toHaveBeenCalledOnce();
        answer({ state: 'closed', reason: 'refused' });
        await settle();
        expect(tabNames(el)).toEqual([CLOSED_TAB, 'story.shop.tab.emotes', 'story.shop.tab.sell', 'story.shop.tab.buyback']);
        expect(el.querySelector('.closed-message')!.textContent!.trim()).toBe(CLOSED_LINE);
        expect(retryButton(el)!.hasAttribute('aria-busy')).toBe(false);
        expect(el.querySelector('.notice')).toBeNull();
    });

    // ─── the day's heading (#4598) ───

    const dayLine = (el: HTMLElement, line: 'weekday' | 'season' | 'next-stock'): string | null =>
        el.querySelector(`.wares-day .${line}`)?.textContent?.trim() ?? null;

    /** A week of game days, Monday first, none inside a listed season. */
    const WEEK = [
        ['2026-11-23', 'monday'],
        ['2026-11-24', 'tuesday'],
        ['2026-11-25', 'wednesday'],
        ['2026-11-26', 'thursday'],
        ['2026-11-27', 'friday'],
        ['2026-11-28', 'saturday'],
        ['2026-11-29', 'sunday'],
    ] as const;

    it.each(WEEK)("heads %s's counter with the %s set", async (day, weekday) => {
        wares.load.mockImplementation(async () => ({ state: 'open', stock: waresStockFixture(day) }));
        const el = await open();
        expect(dayLine(el, 'weekday')).toBe(`story.shop.wares.weekday.${weekday}`);
        // Under the title, in the header the frame projects.
        const head = el.querySelector('.wares-day')!;
        expect(head.hasAttribute('pmddialogheader')).toBe(true);
        expect(el.querySelector('h2.title')!.nextElementSibling).toBe(head);
    });

    it('says when the stock changes, from nextRotationAt, and draws no season line on an everyday day', async () => {
        const el = await open();
        const line = dayLine(el, 'next-stock')!;
        expect(line).toMatch(/^story\.shop\.wares\.next_stock \{"time":".+"\}$/);
        const time = (JSON.parse(line.slice(line.indexOf('{'))) as { time: string }).time;
        // In the page's language and the player's zone: the same instant,
        // formatted here the way the dialog is documented to.
        const expected = new Intl.DateTimeFormat(document.documentElement.lang || 'en', {
            weekday: 'short',
            hour: 'numeric',
            minute: '2-digit',
        }).format(new Date(STOCK.nextRotationAt));
        expect(time).toBe(expected);
        expect(STOCK.season).toBeNull();
        expect(dayLine(el, 'season')).toBeNull();
        // An everyday row says no season.
        openShelf(el, 'story.shop.tab.seating');
        expect(labels(el)[0]).not.toContain('story.shop.wares.seasonal_row');
    });

    it('draws the season line, ending on season.endsDayKey, only when the stock has a season', async () => {
        const seasonal = waresStockFixture(SERVER_DAY, { season: 'halloween' });
        expect(seasonal.season).toEqual({ id: 'halloween', endsDayKey: '2026-10-31' });
        wares.load.mockImplementation(async () => ({ state: 'open', stock: seasonal }));
        const el = await open();
        const until = new Intl.DateTimeFormat(document.documentElement.lang || 'en', {
            month: 'short',
            day: 'numeric',
            timeZone: 'UTC',
        }).format(new Date(Date.UTC(2026, 9, 31)));
        expect(dayLine(el, 'season')).toBe(`story.shop.wares.season.halloween {"until":"${until}"}`);
        // In the weekday's place: one line says what kind of day it is.
        expect(dayLine(el, 'weekday')).toBeNull();
        expect(dayLine(el, 'next-stock')).toContain('story.shop.wares.next_stock');
    });

    it("says which season a seasonal row is, on its cell label", async () => {
        const seasonal = waresStockFixture(SERVER_DAY, { season: 'halloween' });
        expect(seasonal.rows.find(row => row.itemKey === 'wardrobe:witch-hat')?.seasonal).toBe(true);
        wares.load.mockImplementation(async () => ({ state: 'open', stock: seasonal }));
        const el = await open();
        openShelf(el, 'story.shop.tab.wardrobe');
        const said = 'story.shop.wares.seasonal_row {"season":"story.shop.wares.season_name.halloween"}';
        const witch = `story.wardrobe.${wardrobeWareAccessory('wardrobe:witch-hat')!.id}`;
        const at = labels(el).findIndex(label => label.startsWith(`${witch}, `));
        expect(at).toBeGreaterThanOrEqual(0);
        expect(labels(el)[at]).toContain(said);
        // Every other Wardrobe piece on the shelf today is an everyday one.
        expect(labels(el).filter(label => label.includes(said))).toHaveLength(1);
    });

    describe('a furniture shelf groups by set (#4820 part 5)', () => {
        const row = (itemKey: string) => ({ itemKey, shelf: 'seating', buyPrice: 300, qty: 2, seasonal: false });
        // Out of order on purpose: the server's order is not the shelf's.
        const SEATS = {
            ...waresStockFixture(SERVER_DAY),
            rows: ['bench', 'crystal_stool', 'cottage_mushroom_stool', 'cottage_log_stool'].map(row),
        };
        const progress = (set: string, owned: number) =>
            `story.shop.wares.set_progress {"set":"story.home.sets.${set}","owned":${owned},"total":6}`;

        beforeEach(() => {
            wares.load.mockImplementation(async () => ({ state: 'open', stock: SEATS }));
            // One Woodland Cottage piece in the bag and one placed at home:
            // a placed piece left the bag for the room, and is still owned.
            save.bag = [{ itemId: 'cottage_log_stool', qty: 1, stickyQty: 0 }];
            save.getHome = async () => ({
                id: 'main',
                rooms: [{
                    id: 'main', w: 8, h: 6,
                    placed: [{ instanceId: 'fern-1', furnitureId: 'cottage_fern', x: 1, y: 1, rot: 0 }],
                }],
            });
        });

        it("orders the day's cells by set, in table order, then by name, with pieces in no set last", async () => {
            const el = await open();
            openShelf(el, 'story.shop.tab.seating');
            expect(labels(el).map(label => label.split(', ')[0])).toEqual([
                'Log Stool',
                'Mushroom Stool',
                'Gem Stool',
                'Bench',
            ]);
        });

        it("names the set and the player's progress on it in the cell's label and the Buy panel, in words", async () => {
            const el = await open();
            openShelf(el, 'story.shop.tab.seating');
            const [log, mushroom, gem, bench] = labels(el);
            expect(log).toContain(progress('cottage', 2));
            expect(mushroom).toContain(progress('cottage', 2));
            expect(gem).toContain(progress('crystal', 0));
            expect(bench).not.toContain('story.shop.wares.set_progress');

            el.querySelectorAll<HTMLButtonElement>('.grid [role="gridcell"] button')[2].click();
            fixture.detectChanges();
            await fixture.whenStable();
            expect(el.querySelector('.panel')!.textContent).toContain(progress('crystal', 0));
        });

        it('counts a piece bought here toward its set', async () => {
            const el = await open();
            openShelf(el, 'story.shop.tab.seating');
            // The Mushroom Stool, second on the shelf, lands in the bag.
            save.addToBag.mockImplementation(async () => {
                save.bag = [...save.bag, { itemId: 'cottage_mushroom_stool', qty: 1, stickyQty: 0 }];
                return true;
            });
            el.querySelectorAll<HTMLButtonElement>('.grid [role="gridcell"] button')[1].click();
            fixture.detectChanges();
            await fixture.whenStable();
            el.querySelector<HTMLButtonElement>('.panel-actions button.action')!.click();
            await settle();
            expect(labels(el)[0]).toContain(progress('cottage', 3));
        });
    });

    it.each(['unreachable', 'refused', 'malformed'] as const)(
        'draws none of the three lines while the counter is closed (%s)',
        async reason => {
            wares.load.mockImplementation(async () => ({ state: 'closed', reason }));
            const el = await open();
            expect(el.querySelector('.wares-day')!.classList.contains('shown')).toBe(false);
            expect(el.querySelector('.wares-day')!.children).toHaveLength(0);
        },
    );

    it('draws none of the three lines while the stock is loading', async () => {
        wares.load.mockImplementation(() => new Promise<WaresStock>(() => undefined));
        const el = await open();
        expect(el.querySelector('.wares-day')!.classList.contains('shown')).toBe(false);
        expect(el.querySelector('.wares-day')!.children).toHaveLength(0);
    });

    it('draws none of the three lines at a Kecleon counter', async () => {
        TestBed.overrideProvider(DIALOG_DATA, { useValue: { kind: 'items' } });
        const el = await open();
        expect(el.querySelector('.wares-day')!.classList.contains('shown')).toBe(false);
        expect(el.querySelector('.wares-day')!.children).toHaveLength(0);
    });

    it('says the shelves are loading, Sell included, until the stock answers', async () => {
        let answer!: (stock: WaresStock) => void;
        wares.load.mockImplementation(() => new Promise<WaresStock>(resolve => (answer = resolve)));
        save.bag = [{ itemId: 'bench', qty: 1, stickyQty: 0 }];
        const el = await open();
        openShelf(el, 'story.shop.tab.ground');
        expect(labels(el)).toEqual([]);
        expect(empty(el)).toContain('story.shop.loading');
        openShelf(el, 'story.shop.tab.sell');
        expect(labels(el)).toEqual([]);
        answer({ state: 'open', stock: STOCK });
        await settle();
        expect(labels(el)).toHaveLength(1);
        openShelf(el, 'story.shop.tab.ground');
        expect(labels(el).length).toBeGreaterThan(0);
    });
});

/**
 * The Emotes shelf (owner playtest 2026-11-21: "some icons are used as
 * emojis, but others use pokemon portraits, so it should be more detailed in
 * the description for the wares/emotes as to what is being bought").
 *
 * Every emote cell draws the emote as it will look over the player's head
 * (`app-emote-preview`, never a bare glyph), and the Buy panel says what
 * KIND of ware the cursor is on, previews the emote on a stage, and says in
 * words what the purchase is and where it is used. The preview's own art
 * (portrait, sprite strip, particle) is `emote-preview.component.spec.ts`'s;
 * here its loader is a stand-in that resolves nothing, which is the CDN-down
 * case: every preview falls back to the glyph bubble, as the scene does.
 */
describe('KecleonShopDialogComponent — Wares emote shelf', () => {
    let fixture: ReturnType<typeof TestBed.createComponent<KecleonShopDialogComponent>>;
    let leader: { species: string; shiny?: boolean } | null = { species: 'Pikachu' };

    let emotes: { ownedBy: ReturnType<typeof vi.fn>; grantPurchase: ReturnType<typeof vi.fn> };

    beforeEach(async () => {
        leader = { species: 'Pikachu' };
        // Pikachu already has its Crying Face.
        emotes = { ownedBy: vi.fn(who => new Set(who ? ['portrait.crying'] : [])), grantPurchase: vi.fn(async () => undefined) };
        await TestBed.configureTestingModule({
            imports: [KecleonShopDialogComponent],
            providers: [
                { provide: DialogRef, useValue: { close: vi.fn() } },
                { provide: DIALOG_DATA, useValue: { kind: 'wares' } },
                { provide: WaresStockService, useValue: waresStockStub(TODAY) },
                {
                    provide: TranslateService,
                    useValue: {
                        instant: (key: string, params?: object) =>
                            params ? `${key} ${JSON.stringify(params)}` : key,
                    },
                },
                {
                    provide: SaveService,
                    useValue: {
                        profileChanges: () => NEVER,
                        getFavoriteItems: async () => new Set<string>(),
                        getProfile: async () => ({ money: 900, rankPoints: 0 }),
                        getTownLook: async () => ({ leader: leader ?? undefined, look: leader ?? undefined }),
                        getBag: async () => [],
                        spendMoney: async () => true,
                        getStorage: async () => [],
                        getHome: async () => ({ id: 'main' }),
                        getTownRecords: async () => ({}),
                    },
                },
                { provide: SyncService, useValue: { markDirty: vi.fn() } },
                { provide: DailyCycleService, useValue: { resolve: async () => ({ dayKey: TODAY }) } },
                { provide: ItemGrantService, useValue: { offerRoomFor: async () => false } },
                { provide: ProgressService, useValue: { clearedIds: () => new Set<string>() } },
                {
                    provide: EmoteService,
                    useValue: emotes,
                },
                { provide: TownRecordsService, useValue: { garden: async () => ({ wild: [] }) } },
                {
                    provide: HomeTerrainService,
                    useValue: { def: () => ({ nameKey: 'terrain' }), terrain: () => 'meadow', pickOwed: async () => false },
                },
                {
                    provide: EmotePreviewArtService,
                    useValue: {
                        spriteStrip: async () => null,
                        portraitUrl: async () => null,
                        particle: async () => null,
                        standingSheet: async () => null,
                    },
                },
            ],
        }).compileComponents();
    });
    afterEach(() => fixture?.destroy());

    async function openShelf(name: string): Promise<HTMLElement> {
        fixture = TestBed.createComponent(KecleonShopDialogComponent);
        fixture.detectChanges();
        for (let i = 0; i < 4; i++) {
            await new Promise(resolve => setTimeout(resolve, 0));
            fixture.detectChanges();
        }
        const el = fixture.nativeElement as HTMLElement;
        [...el.querySelectorAll<HTMLButtonElement>('.tab')].find(b => b.textContent!.trim() === name)!.click();
        fixture.detectChanges();
        await fixture.whenStable();
        return el;
    }

    const cellButtons = (el: HTMLElement): HTMLButtonElement[] => [
        ...el.querySelectorAll<HTMLButtonElement>('.grid [role="gridcell"] button'),
    ];

    /**
     * Point the cursor at the shelf's row for `emoteId` (the arrows' route:
     * jsdom has no layout, so only the first page of cells is drawn) and
     * return the panel.
     */
    async function select(el: HTMLElement, emoteId: string): Promise<HTMLElement> {
        const shop = fixture.componentInstance as unknown as {
            rows(): { key: string }[];
            shelfFocus: { point(index: number): void };
        };
        const at = shop.rows().findIndex(row => row.key === emoteId);
        expect(at, `${emoteId} is not on the shelf`).toBeGreaterThanOrEqual(0);
        shop.shelfFocus.point(at);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        return el.querySelector<HTMLElement>('.panel')!;
    }

    it('draws every emote cell as the emote itself, never a bare glyph', async () => {
        const el = await openShelf('story.shop.tab.emotes');
        const buttons = cellButtons(el);
        expect(buttons.length).toBeGreaterThan(0);
        for (const button of buttons) {
            const label = button.getAttribute('aria-label')!;
            expect(button.querySelector('app-emote-preview'), label).not.toBeNull();
            expect(button.querySelector('.art.glyph'), label).toBeNull();
        }
        // Each preview knows which emote it is drawing.
        const shown = [...el.querySelectorAll('.grid app-emote-preview')].map(p => p.getAttribute('data-emote-kind'));
        const faces = shopEmotes().filter(def => def.kind === 'portrait' && def.id !== 'portrait.crying');
        expect(shown.slice(0, faces.length)).toEqual(faces.slice(0, shown.length).map(() => 'portrait'));
    });

    it('draws the faces on a stand-in when nobody leads yet, rather than waiting forever', async () => {
        leader = null;
        const asked = vi.spyOn(TestBed.inject(EmotePreviewArtService), 'portraitUrl');
        const el = await openShelf('story.shop.tab.emotes');
        expect(asked).toHaveBeenCalledWith(expect.objectContaining({ species: 'Pikachu' }), expect.anything());
        expect(el.querySelector('.grid [data-emote-art="loading"]')).toBeNull();
    });

    it('has a Play button for the emote only where nothing moves by itself', async () => {
        const reduced = signal(true);
        TestBed.overrideProvider(UiSettingsService, { useValue: { reduceMotion: reduced } });
        const el = await openShelf('story.shop.tab.emotes');
        await select(el, 'portrait.happy');
        const play = () => el.querySelector<HTMLButtonElement>('[data-testid="emote-play"]');
        const stage = () => el.querySelector('app-emote-preview.stage')!.classList;
        expect(play()!.getAttribute('aria-label')).toContain('story.shop.emote.play_aria');
        expect(stage()).not.toContain('pops');
        play()!.click();
        fixture.detectChanges();
        expect(stage()).toContain('pops');
        expect(play()!.getAttribute('aria-label')).toContain('story.shop.emote.stop_aria');
        // Another emote is still until it is asked for too.
        await select(el, 'anim.bounce');
        expect(stage()).not.toContain('pops');
        reduced.set(false);
        fixture.detectChanges();
        expect(play()).toBeNull();
    });

    it('lists every face before any other emote (owner, 2026-12-21)', async () => {
        await openShelf('story.shop.tab.emotes');
        const kinds = (fixture.componentInstance as unknown as { rows(): { key: string }[] })
            .rows().map(row => getEmoteDef(row.key)!.kind);
        // All but the face this Pokémon has.
        expect(kinds).toHaveLength(shopEmotes().length - 1);
        expect(kinds.lastIndexOf('portrait')).toBe(kinds.filter(kind => kind === 'portrait').length - 1);
    });

    it('sells a face to the Pokémon on the stage, and says whose it is', async () => {
        const el = await openShelf('story.shop.tab.emotes');
        const panel = await select(el, 'portrait.sad');
        expect(panel.querySelector('.panel-kind')!.textContent!.trim()).toBe('story.shop.emote.face {"species":"Pikachu"}');
        // Pikachu has Happy, so it is not on its shelf; the shelf asked for Pikachu.
        expect(emotes.ownedBy).toHaveBeenLastCalledWith(expect.objectContaining({ species: 'Pikachu' }));
        const keys = (fixture.componentInstance as unknown as { rows(): { key: string }[] }).rows().map(row => row.key);
        expect(keys).not.toContain('portrait.crying');
        panel.querySelector<HTMLButtonElement>('.panel-actions button.action')!.click();
        await vi.waitFor(() =>
            expect(emotes.grantPurchase).toHaveBeenCalledWith('portrait.sad', expect.objectContaining({ species: 'Pikachu' })),
        );
    });

    it.each([
        ['portrait.happy', 'story.shop.emote.portrait'],
        ['anim.bounce', 'story.shop.emote.anim'],
        ['emoji.exclaim', 'story.shop.emote.emojiMark'],
        ['emoji.star', 'story.shop.emote.emoji'],
    ])('stages %s with its name and price alone, and reads out what it is (%s)', async (emoteId, sentence) => {
        const el = await openShelf('story.shop.tab.emotes');
        const panel = await select(el, emoteId);
        const price = emotePrice(getEmoteDef(emoteId)!);
        expect(panel.querySelector('.panel-sub')!.textContent).toBe(`story.shop.grid.price {"price":${price}}`);
        expect(panel.querySelector('.thumb'), 'the stage is the picture').toBeNull();
        expect(panel.querySelector('.panel-desc')!.classList.contains('sr-only')).toBe(true);
        const stage = panel.querySelector('app-emote-preview.stage')!;
        expect(stage, 'the Buy panel has no stage preview').not.toBeNull();
        expect(stage.getAttribute('data-emote-kind')).toBe(getEmoteDef(emoteId)!.kind);
        const description = panel.querySelector('.panel-desc')!.textContent!;
        expect(description).toContain(sentence);
        // Named on the player's own Pokémon, with the emote's own name…
        expect(description).toContain('story.shop.emote.who');
        expect(description).toContain('Pikachu');
        expect(description).toContain(`story.emote.${emoteId}`);
        // …and then how it is kept and used: the wheel, on its real key.
        expect(description).toContain('story.shop.emote.use {"key":"V"}');
    });

    it('says "your Pokémon" before the save names a leader', async () => {
        leader = null;
        const el = await openShelf('story.shop.tab.emotes');
        const panel = await select(el, 'portrait.happy');
        expect(panel.querySelector('.panel-desc')!.textContent).toContain('story.shop.emote.whoAny');
    });

    it('keeps the words where no picture says it (the Ground), and stages nothing there', async () => {
        const el = await openShelf('story.shop.tab.ground');
        cellButtons(el)[0].click();
        fixture.detectChanges();
        await fixture.whenStable();
        expect(el.querySelector('.panel .panel-kind')).toBeNull();
        expect(el.querySelector('.panel .panel-desc')!.classList.contains('sr-only')).toBe(false);
        expect(el.querySelector('.panel app-emote-preview')).toBeNull();
        // No preview box at all off the Emotes shelf (the slot is opt-in).
        expect(el.querySelector('.panel .panel-preview')).toBeNull();
    });
});

/** A translator that shows the key and its params, so a line says what it was built from. */
const tr = (key: string, params?: Record<string, string | number>): string =>
    params ? `${key} ${JSON.stringify(params)}` : key;

/**
 * Spaces as plain spaces: ICU puts a narrow no-break space before AM / PM in
 * some versions and a plain one in others.
 */
const plain = (text: string | null): string | null => text?.replace(/\s/g, ' ') ?? null;

/** The English pack's value at a dotted key. */
function enRow(key: string): unknown {
    return key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], EN);
}

describe('the Wares day lines (#4598)', () => {
    const STOCK = {
        weekday: 'monday' as const,
        season: null,
        // 02:00 in New York on Tuesday 24 November 2026 (EST, UTC-5).
        nextRotationAt: '2026-11-24T07:00:00.000Z',
    };

    it('heads the counter with the weekday set, and the time the stock changes', () => {
        const lines = waresDayLines(STOCK, tr, 'en', 'America/New_York');
        expect(lines.weekday).toBe('story.shop.wares.weekday.monday');
        expect(lines.season).toBeNull();
        expect(plain(lines.nextStock)).toBe('story.shop.wares.next_stock {"time":"Tue 2:00 AM"}');
    });

    it("formats the time in the player's zone and the active language", () => {
        expect(plain(formatNextStock(STOCK.nextRotationAt, 'en', 'Europe/London'))).toBe('Tue 7:00 AM');
        expect(plain(formatNextStock(STOCK.nextRotationAt, 'en', 'Pacific/Honolulu'))).toBe('Mon 9:00 PM');
        expect(formatNextStock(STOCK.nextRotationAt, 'ja', 'Asia/Tokyo')).toBe(
            new Intl.DateTimeFormat('ja', { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Tokyo' }).format(
                new Date(STOCK.nextRotationAt),
            ),
        );
        // Left out, the zone is the device's own.
        expect(formatNextStock(STOCK.nextRotationAt, 'en')).toBe(
            new Intl.DateTimeFormat('en', { weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(
                new Date(STOCK.nextRotationAt),
            ),
        );
    });

    it('draws the season line only with a season, ending on its endsDayKey', () => {
        const lines = waresDayLines({ ...STOCK, season: { id: 'halloween', endsDayKey: '2026-10-31' } }, tr, 'en');
        expect(lines.season).toBe('story.shop.wares.season.halloween {"until":"Oct 31"}');
    });

    it('reads a season end as a date label, never moved by the zone', () => {
        // The last day of winter-holidays is the 26th wherever the player is.
        expect(formatSeasonEnd('2026-12-26', 'en')).toBe('Dec 26');
        expect(formatSeasonEnd('2027-01-04', 'es')).toBe(
            new Intl.DateTimeFormat('es', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(
                new Date(Date.UTC(2027, 0, 4)),
            ),
        );
    });

    it('hands back what it cannot read rather than an Invalid Date', () => {
        expect(formatSeasonEnd('soon', 'en')).toBe('soon');
        expect(formatNextStock('later', 'en')).toBe('later');
    });

    it('falls back to English for a language tag the runtime refuses', () => {
        expect(formatSeasonEnd('2026-10-31', 'not a tag!')).toBe('Oct 31');
    });

    it('has an English row for every weekday and every season the contract knows', () => {
        for (const weekday of WARES_WEEKDAYS) expect(typeof enRow(waresWeekdayKey(weekday)), weekday).toBe('string');
        for (const id of WARES_SEASON_IDS) {
            expect(enRow(waresSeasonLineKey(id)), id).toMatch(/\{\{until\}\}/);
            expect(typeof enRow(waresSeasonNameKey(id)), id).toBe('string');
        }
        expect(enRow('story.shop.wares.next_stock')).toMatch(/\{\{time\}\}/);
        expect(enRow('story.shop.wares.seasonal_row')).toMatch(/\{\{season\}\}/);
        expect(enRow('story.shop.wares.weekday.monday')).toBe('Monday Items');
    });
});

/**
 * The planting guide (#4607): buying a watering can at the Wares counter
 * asks `PlantingGuideService.maybeShow` (which decides whether this save has
 * seen it), once the press has put focus back on the shelf, so the guide
 * stacks over the counter and closing it returns there.
 */
describe('KecleonShopDialogComponent — the planting guide after a watering can (#4607)', () => {
    let fixture: ReturnType<typeof TestBed.createComponent<KecleonShopDialogComponent>>;
    const DAY = '2026-10-05';
    let bag: { itemId: string; qty: number; stickyQty: number }[];
    let maybeShow: ReturnType<typeof vi.fn>;

    beforeEach(async () => {
        bag = [];
        maybeShow = vi.fn(async () => true);
        const town = { id: 'main' } as PmdTownRecords;
        await TestBed.configureTestingModule({
            imports: [KecleonShopDialogComponent],
            providers: [
                { provide: DialogRef, useValue: { close: vi.fn() } },
                { provide: DIALOG_DATA, useValue: { kind: 'wares' } },
                { provide: TranslateService, useValue: { instant: (key: string) => key } },
                {
                    provide: SaveService,
                    useValue: {
                        profileChanges: () => NEVER,
                        getFavoriteItems: async () => new Set<string>(),
                        getProfile: async () => ({ money: 5_000, rankPoints: 0 }),
                        getTownLook: async () => ({}),
                        getBag: async () => bag,
                        getStorage: async () => [],
                        getHome: async () => ({ id: 'main', rooms: [] }),
                        canAddToBag: async () => true,
                        spendMoney: async () => true,
                        addToBag: vi.fn(async (itemId: string, qty = 1) => {
                            bag.push({ itemId, qty, stickyQty: 0 });
                            return true;
                        }),
                        deliverToBag: async (itemId: string, qty: number) => {
                            bag.push({ itemId, qty, stickyQty: 0 });
                            return { toBag: qty, toStorage: 0, locked: 0 };
                        },
                        getTownRecords: async () => town,
                        mutateTownRecords: async <T>(
                            mutate: (current: PmdTownRecords) => TownRecordsMutation<T>,
                        ): Promise<T> => mutate(town).result,
                    },
                },
                { provide: SyncService, useValue: { markDirty: vi.fn() } },
                { provide: DailyCycleService, useValue: { resolve: async () => ({ dayKey: DAY }) } },
                { provide: WaresStockService, useValue: waresStockStub(DAY) },
                { provide: ItemGrantService, useValue: { offerRoomFor: async () => false } },
                { provide: PendingGrantStore, useValue: {} },
                { provide: ProgressService, useValue: { clearedIds: () => new Set<string>() } },
                {
                    provide: EmoteService,
                    useValue: { ownedBy: () => new Set<string>() },
                },
                { provide: TownRecordsService, useValue: { garden: async () => ({ wild: [] }) } },
                {
                    provide: HomeTerrainService,
                    useValue: { def: () => ({ nameKey: 'terrain' }), terrain: () => 'meadow', pickOwed: async () => false },
                },
                { provide: PlantingGuideService, useValue: { maybeShow } },
            ],
        }).compileComponents();
    });
    afterEach(() => fixture?.destroy());

    async function settle(): Promise<void> {
        for (let i = 0; i < 4; i++) {
            await new Promise(resolve => setTimeout(resolve, 0));
            fixture.detectChanges();
        }
    }

    async function openPlants(): Promise<HTMLElement> {
        fixture = TestBed.createComponent(KecleonShopDialogComponent);
        fixture.detectChanges();
        await settle();
        const el = fixture.nativeElement as HTMLElement;
        [...el.querySelectorAll<HTMLButtonElement>('.tab')].find(b => b.textContent!.trim() === 'story.shop.tab.plants')!.click();
        fixture.detectChanges();
        return el;
    }

    const cells = (el: HTMLElement): HTMLButtonElement[] => [
        ...el.querySelectorAll<HTMLButtonElement>('.grid [role="gridcell"] button'),
    ];

    it('shows the flower a bed of seeds grows into, in its own color, and nothing for a can', async () => {
        const flower = vi.spyOn(TestBed.inject(ModelPictureService), 'flower').mockResolvedValue('blob:flower');
        const el = await openPlants();
        const press = async (name: string) => {
            cells(el).find(cell => cell.getAttribute('aria-label')!.startsWith(name))!.click();
            await settle();
        };
        const [seeds] = flowerSeedShelf(DAY), species = flowerSpeciesOf(seeds.itemKey)!;
        await press(seeds.name);
        expect(el.querySelector('[data-testid="seed-preview"] img')?.getAttribute('src')).toBe('blob:flower');
        expect(flower).toHaveBeenLastCalledWith(species, flowerColour(species, FLOWER_ROW_SEED_GENES[seeds.itemKey]));
        await press(ITEM_CONFIGS[WATERING_CAN_ID]?.name ?? getItemDef(WATERING_CAN_ID)!.name);
        expect(el.querySelector('[data-testid="seed-preview"]')).toBeNull();
    });

    it('asks for the guide once a watering can is bought, after focus is back on the shelf', async () => {
        const el = await openPlants();
        const canName = ITEM_CONFIGS[WATERING_CAN_ID]?.name ?? getItemDef(WATERING_CAN_ID)!.name;
        const at = cells(el).findIndex(cell => cell.getAttribute('aria-label')!.startsWith(canName));
        expect(at, 'the Watering Can is on the Plants shelf').toBeGreaterThanOrEqual(0);
        cells(el)[at].click();
        fixture.detectChanges();
        await fixture.whenStable();
        expect(maybeShow).not.toHaveBeenCalled();

        el.querySelector<HTMLButtonElement>('.panel-actions button.action')!.click();
        await settle();
        await fixture.whenStable();

        expect(bag.map(row => row.itemId)).toEqual([WATERING_CAN_ID]);
        expect(maybeShow).toHaveBeenCalledOnce();
        // The can left the shelf (the next tier is up), and focus went back
        // to the shelf before the guide was asked for: that is where the
        // CDK sends it when the guide closes.
        expect(el.contains(document.activeElement)).toBe(true);
        expect(el.querySelector('.panel')!.contains(document.activeElement)).toBe(false);
    });
});
