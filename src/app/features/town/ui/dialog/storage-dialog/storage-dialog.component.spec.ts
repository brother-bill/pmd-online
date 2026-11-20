import { ITEM_CONFIGS } from '../../../../../shared/types/dungeon-item-types';
import { matchesStorageKind } from '../../../../../shared/lib/items/storage-pools';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PmdIconGridDirective } from '../../../../../shared/components/cursor-list/pmd-icon-grid.directive';
import { By } from '@angular/platform-browser';
import { onTestFinished } from 'vitest';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslateService } from '@ngx-translate/core';
import { StorageDialogComponent } from './storage-dialog.component';
import { FakeMediaMatcher } from '../../../../../../testing/fake-media-matcher';
import {
    FINE_POINTER_QUERY,
    PORTRAIT_DETAIL_QUERY,
} from '../../../../../shared/components/hover-detail/pmd-pointer-media.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { PmdHoverDetailDirective } from '../../../../../shared/components/hover-detail/pmd-hover-detail.directive';
import type { PlacementRect } from '../../../../../shared/components/hover-detail/hover-detail-placement';
import { ItemGrantService } from '../../../../../core/services/grant/item-grant.service';
import { PlotLoansService } from '../../../../home/services/plot-loans.service';
import { LibGamepadService } from '@singularity/ngx-ui';
import { Subject, NEVER } from 'rxjs';
import { logText } from '../../../../../../testing/log-text';
import { MinecraftTransferService } from '../../../../../core/services/transfer/minecraft-transfer.service';
import type { MinecraftListState } from '../../../../../core/services/transfer/minecraft-transfer.service';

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

describe('StorageDialogComponent', () => {
    /**
     * Desktop-landscape by default — every query answers false, which is what
     * jsdom's own `matchMedia` would say anyway. The two tests that care
     * about a mouse or a phone flip their query themselves.
     */
    let media: FakeMediaMatcher;
    /** What api-time says about Minecraft travel as the dialog opens. */
    let minecraftList: ReturnType<typeof vi.fn<() => Promise<MinecraftListState>>>;

    beforeEach(async () => {
        media = new FakeMediaMatcher();
        minecraftList = vi.fn(async (): Promise<MinecraftListState> => ({ kind: 'signed-out' }));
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
                        }),
                        getBagCap: async () => 40,
                        depositToStorage: async () => true,
                        depositBagToStorage: async () => ({
                            moves: [{ itemId: 'oran-berry', qty: 12 }],
                            leftover: { kangaskhan: 0, home: 0 },
                            sticky: 3,
                        }),
                        withdrawFromStorage: async () => true,
                        withdrawLockedFromStorage: async () => true,
                    },
                },
                { provide: SyncService, useValue: { markDirty: vi.fn() } },
                { provide: ItemGrantService, useValue: { offerRoomFor: async () => false, drain: async () => [] } },
                { provide: MinecraftTransferService, useValue: { list: () => minecraftList() } },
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

    async function openSide(el: HTMLElement, side: 'bag' | 'vault'): Promise<void> {
        el.querySelector<HTMLButtonElement>(`[role="tab"]:nth-child(${side === 'bag' ? 1 : 2})`)!.click();
        fixture.detectChanges();
        await fixture.whenStable();
    }

    /** Every icon cell on the page, in reading order. */
    function cells(el: HTMLElement): HTMLElement[] {
        return [...el.querySelectorAll<HTMLElement>('.grid [role="gridcell"]')];
    }

    /** Open one cell's action menu — the only way to act on an item now. */
    async function openCell(el: HTMLElement, at: number): Promise<void> {
        cells(el)[at].querySelector<HTMLButtonElement>('button')!.click();
        fixture.detectChanges();
        await fixture.whenStable();
    }

    /** The action menu's move buttons (its close is the × in the corner). */
    function actions(el: HTMLElement): HTMLButtonElement[] {
        return [...el.querySelectorAll<HTMLButtonElement>('.panel-actions button')];
    }

    /** Close the action menu the way the × does. */
    async function closeMenu(el: HTMLElement): Promise<void> {
        el.querySelector<HTMLButtonElement>('.panel-close')!.click();
        fixture.detectChanges();
        await fixture.whenStable();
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
        // …and the footer preview carries the same thing for sighted play.
        expect(el.querySelector('.info')!.textContent).toContain('oran-berry');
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
            host: { userId: 328, teamName: 'Team 328', alias: 'Calm Eevee #328', aliasAvatar: 'Eevee', leaderSpecies: null, rankTier: 2 },
            slot: 1, mayDecorate: true, version: 2,
            placed: [{ instanceId: 'oran-berry-1', furnitureId: 'oran-berry', x: 1, y: 1, rot: 0, layer: 'object' }],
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
     * One Travelling tab for brobot and Minecraft (owner, 2026-10-20). The
     * dialog asks about Minecraft as it opens and hands the pane its answer;
     * the pane's own spec covers the list, the badge and the filter.
     */
    describe('Minecraft travel', () => {
        const tabLabels = (el: HTMLElement) =>
            [...el.querySelectorAll('[role="tab"]')].map(tab => tab.textContent!.trim());

        async function openTravelling(el: HTMLElement): Promise<Element> {
            el.querySelector<HTMLButtonElement>('[role="tab"]:nth-child(3)')!.click();
            await settle();
            return el.querySelector('[role="tabpanel"]')!;
        }

        it('joins the Travelling tab once api-time says it is available, with no tab of its own', async () => {
            minecraftList.mockResolvedValue({ kind: 'unlinked' });
            const el = await render();
            expect(tabLabels(el)).toEqual(['story.storage.bag', 'story.storage.vault', 'transfer.pane.tab']);

            const panel = await openTravelling(el);
            const pane = panel.querySelector('app-travelling-pokemon-pane')!;
            // The pane starts from the dialog's answer: no second request.
            expect(pane.textContent).toContain('minecraftTravel.pane.unlinked');
            expect(pane.querySelector('.filters')).not.toBeNull();
            expect(minecraftList).toHaveBeenCalledTimes(1);
        });

        it.each<MinecraftListState['kind']>(['not-available', 'signed-out', 'offline', 'unavailable'])(
            'leaves the Travelling tab to brobot when the answer is %s',
            async kind => {
                minecraftList.mockResolvedValue({ kind } as MinecraftListState);
                const el = await render();
                expect(tabLabels(el)).toHaveLength(3);
                const pane = (await openTravelling(el)).querySelector('app-travelling-pokemon-pane')!;
                expect(pane.querySelector('.filters')).toBeNull();
                expect(pane.textContent).not.toContain('minecraftTravel');
            },
        );
    });

    it('puts the travelling Pokémon on a third tab, in place of the item grid (doc 46)', async () => {
        const el = await render();
        const travelTab = el.querySelector<HTMLButtonElement>('[role="tab"]:nth-child(3)')!;
        expect(travelTab.textContent).toContain('transfer.pane.tab');
        travelTab.click();
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();

        const panel = el.querySelector('[role="tabpanel"]')!;
        expect(panel.querySelector('app-travelling-pokemon-pane')).not.toBeNull();
        expect(panel.querySelector('.grid')).toBeNull();
        // The kind filter and the item preview are about items.
        expect(el.querySelector('.filter')).toBeNull();
        expect(el.querySelector('.footer .info')).toBeNull();
        // Signed out in this fixture: the pane says so rather than fetching.
        expect(panel.textContent).toContain('transfer.pane.signedOut');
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

    it('offers the picked amount and all in the action menu, and refuses a stuck pile', async () => {
        const el = await render();
        await openCell(el, 0);
        // Oran Berry ×12: deposit the picked amount (one to start), deposit
        // all, back.
        expect(actions(el).map(b => b.textContent!.trim())).toEqual([
            'story.storage.deposit-some',
            'story.storage.deposit-all',
        ]);
        expect(el.querySelector('.panel-actions button')!.hasAttribute('disabled')).toBe(false);
        // The menu sits OVER the grid rather than replacing it, so the grid
        // is still there to go back to — and the × is what closes it.
        expect(el.querySelectorAll('.grid')).toHaveLength(1);
        await closeMenu(el);
        expect(el.querySelector('.panel')).toBeNull();

        // Apple ×3, all of it stuck: nothing is movable, so there is no
        // "all" at all and the one-move control is refused outright.
        await openCell(el, 1);
        expect(actions(el)).toHaveLength(1);
        expect(actions(el)[0].disabled).toBe(true);
        // …and no picker: there is nothing to choose between.
        expect(el.querySelector('[role="spinbutton"]')).toBeNull();
        expect(el.querySelector('.panel-sub')!.textContent).toContain('story.bag.sticky.marker');
        // …and focus still lands somewhere. A menu whose ONLY action is
        // refused has no enabled control to take it, so without the
        // `.panel-close` fallback focus drops to <body> and the next Tab
        // restarts at the top of the dialog — in precisely the state where
        // the player most needs a way out.
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(document.activeElement).toBe(el.querySelector('.panel-close'));
        });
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

    /** The picker's number, and a key pressed on whatever holds it. */
    function spin(el: HTMLElement): HTMLElement {
        return el.querySelector<HTMLElement>('.qty-picker [role="spinbutton"]')!;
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

        const [less, more] = el.querySelectorAll<HTMLButtonElement>('.qty-step');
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

    it('unpacks the whole bag in one confirmed move, with one checkpoint', async () => {
        const save = TestBed.inject(SaveService);
        const bulk = vi.spyOn(save, 'depositBagToStorage');
        const deposit = vi.spyOn(save, 'depositToStorage');
        const confirm = vi.spyOn(TestBed.inject(DialogService), 'confirm');
        const dirty = TestBed.inject(SyncService).markDirty as ReturnType<typeof vi.fn>;
        const el = await render();
        const button = el.querySelector<HTMLButtonElement>('.deposit-bag')!;
        expect(button.textContent!.trim()).toBe('story.storage.bulk.button');

        // Asked first, and a "no" moves nothing
        confirm.mockResolvedValueOnce(false);
        button.click();
        await settle();
        expect(confirm).toHaveBeenCalledTimes(1);
        expect(confirm.mock.calls[0][0].body).toBe('story.storage.bulk.body');
        expect(bulk).not.toHaveBeenCalled();

        dirty.mockClear();
        confirm.mockResolvedValueOnce(true);
        button.click();
        await settle();
        expect(bulk).toHaveBeenCalledTimes(1);
        expect(deposit).not.toHaveBeenCalled();
        expect(dirty).toHaveBeenCalledTimes(1);
        const notice = el.querySelector('.notice')!.textContent!;
        expect(notice).toContain('story.storage.bulk.stored');
        expect(notice).toContain('story.storage.bulk.stuck');
        expect(notice).not.toContain('story.storage.bulk.leftover');

        // Only on the bag tab
        await openSide(el, 'vault');
        expect(el.querySelector('.deposit-bag')).toBeNull();
    });

    it('warns up front when the bag will not all fit, and says how many did not', async () => {
        const save = TestBed.inject(SaveService);
        // 12 loose berries, 5 free places in the vault (47 stored)
        vi.spyOn(save, 'getStorageUsage').mockResolvedValue({
            kangaskhan: { used: 47, cap: 52, locked: 4 },
            home: { used: 0, cap: 500, locked: 0 },
        });
        vi.spyOn(save, 'depositBagToStorage').mockResolvedValue({
            moves: [{ itemId: 'oran-berry', qty: 5 }],
            leftover: { kangaskhan: 7, home: 0 },
            sticky: 3,
        });
        const confirm = vi.spyOn(TestBed.inject(DialogService), 'confirm').mockResolvedValue(true);
        const el = await render();
        el.querySelector<HTMLButtonElement>('.deposit-bag')!.click();
        await settle();
        expect(confirm.mock.calls[0][0].body).toBe('story.storage.bulk.bodyPartial');
        expect(el.querySelector('.notice')!.textContent).toContain('story.storage.bulk.leftover');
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
     * Escape belongs to the MENU while one is open. The CDK overlay listens
     * for it on the document, so only stopping propagation keeps a player
     * who is backing out of an item menu from closing the whole counter.
     */
    it('closes the menu on Escape without closing the dialog', async () => {
        const el = await render();
        await openCell(el, 0);
        expect(el.querySelector('.panel')).not.toBeNull();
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
        el.querySelector('.panel')!.dispatchEvent(event);
        document.removeEventListener('keydown', reachedDocument);
        fixture.detectChanges();
        expect(event.defaultPrevented).toBe(true);
        expect(reachedDocument).not.toHaveBeenCalled();
        expect(el.querySelector('.panel')).toBeNull();
        expect(TestBed.inject(DialogRef).close).not.toHaveBeenCalled();
        // …and the grid it was over never went away.
        expect(el.querySelectorAll('.grid')).toHaveLength(1);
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
        expect([...filter.options].map(o => o.value)).toEqual(['all', 'dungeon', 'held', 'crafting', 'furniture']);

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

        // One tab stop inside the pane, and it is the roving cursor's cell.
        const stops = [...pane.querySelectorAll<HTMLElement>('[tabindex="0"]')];
        expect(stops).toHaveLength(1);
        expect(cells(el)[0].contains(stops[0])).toBe(true);
    });

    it('declares the tab strip and the grid as arrow owners', async () => {
        const el = await render();
        // The strip says so itself; the grid says so by being a role="grid",
        // which DialogService's ARROW_OWNER_SELECTOR already matches.
        expect(el.querySelectorAll('[data-pmd-arrow-owner]')).toHaveLength(1);
        const grid = el.querySelector('.grid')!;
        expect(grid.getAttribute('role')).toBe('grid');
        expect(grid.getAttribute('aria-label')).toBeTruthy();
        expect(grid.getAttribute('aria-rowcount')).toBe('1');
        expect(grid.getAttribute('aria-colcount')).toBe(String(BALANCE.iconGridColumns));
    });

    /** A tap must not fire a hover-preview before its own activation (§3.4). */
    it('previews an item for a mouse, never for a tap', async () => {
        const el = await render();
        const second = cells(el)[1].querySelector<HTMLButtonElement>('button')!;
        const info = () => el.querySelector('.info')!.textContent!.trim();
        const before = info();

        pointerEnter(second, 'touch');
        fixture.detectChanges();
        expect(info()).toBe(before);

        pointerEnter(second, 'mouse');
        fixture.detectChanges();
        expect(info()).not.toBe(before);
        const preview = info();

        // …and focus does the same thing hover does, which is what keeps the
        // name reachable from a keyboard and a controller.
        cells(el)[0].querySelector<HTMLButtonElement>('button')!.focus();
        fixture.detectChanges();
        expect(info()).toBe(before);
        second.focus();
        fixture.detectChanges();
        expect(info()).toBe(preview);
    });

    /**
     * The owner's ask (2026-09-22): "it should just automatically pop out the
     * panel that appears when clicking on them… That is easier than looking
     * at the bottom of the screen." So the words in the popout have to BE the
     * words in the pane — both are derived from the one cursor, and this is
     * the assertion that keeps them that way.
     */
    it('pops the cursor cell out under it, saying exactly what the pane says', async () => {
        media.set(FINE_POINTER_QUERY, true);
        const el = await render();
        const appRef = TestBed.inject(ApplicationRef);
        vi.useFakeTimers();
        try {
            const button = cells(el)[1].querySelector<HTMLElement>('button')!;
            button.dispatchEvent(new Event('pointerover', { bubbles: true }));
            pointerEnter(button, 'mouse');
            fixture.detectChanges();
            appRef.tick();
            vi.advanceTimersByTime(BALANCE.hoverDetailOpenDelayMs);
            fixture.detectChanges();
            appRef.tick();

            const card = document.querySelector<HTMLElement>('app-pmd-hover-detail-panel')!;
            expect(card.closest('.cdk-overlay-pane')).not.toBeNull();
            // The pane reads "<name> — <description>"; the card splits the
            // same two facts over two lines and adds the count the cell's
            // badge shows. Nothing in the pane is missing from the card.
            const pane = el.querySelector('.info')!.textContent!;
            const [name, description] = pane.split(' — ');
            expect(card.textContent).toContain(name.trim());
            expect(card.textContent).toContain(description.trim());
            // Decorative only: the cell's own label is what AT reads, so the
            // card's words must not be a second thing to announce.
            expect(card.querySelector('.info')!.getAttribute('aria-hidden')).toBe('true');
        } finally {
            vi.useRealTimers();
        }
    });

    /**
     * The owner's report (2026-09-23): in this dialog the card painted UNDER
     * the grid, and a top-row item's card opened several rows below it.
     *
     * jsdom has neither layout nor a popover API, so both are supplied: the
     * vault's first three cells are laid out one per row (rows 1-3 of a grid whose
     * last row ends near the bottom of jsdom's 768px viewport), and
     * `showPopover` records which hosts CDK promotes to the top layer. The
     * real `:popover-open` is `scripts/probe-hover-detail.cjs`'s to show.
     */
    it('opens the card in the top layer, directly under the hovered cell, flipping at the bottom', async () => {
        media.set(FINE_POINTER_QUERY, true);
        const shown: HTMLElement[] = [];
        const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
        proto['showPopover'] = function (this: HTMLElement) {
            shown.push(this);
        };
        onTestFinished(() => {
            delete proto['showPopover'];
        });

        const el = await render();
        await openSide(el, 'vault');
        const appRef = TestBed.inject(ApplicationRef);
        const hover = fixture.debugElement
            .query(By.directive(PmdHoverDetailDirective))
            .injector.get(PmdHoverDetailDirective);
        const stub = (element: Element, rect: PlacementRect) => {
            element.getBoundingClientRect = () =>
                ({ ...rect, width: rect.right - rect.left, height: rect.bottom - rect.top }) as DOMRect;
        };
        // One cell per row: 100px cells, 150px apart. Row 3 ends 50px from
        // the bottom of the viewport — no room for the card under it.
        const bottom = window.innerHeight - 50;
        const rowRect = (row: number): PlacementRect => ({
            left: 40,
            right: 140,
            top: bottom - 100 - (2 - row) * 150,
            bottom: bottom - (2 - row) * 150,
        });
        const CARD = { width: 300, height: 120 };
        const GAP = BALANCE.hoverDetailGapPx;

        vi.useFakeTimers();
        try {
            // Rows 1-3 are the vault's first three cells (the locked
            // Reviver Seeds are a fourth, which nothing here hovers).
            const vault = cells(el).slice(0, 3);
            expect(vault).toHaveLength(3);
            stub(el.querySelector('.grid')!, { left: 40, top: rowRect(0).top, right: 900, bottom });
            vault.forEach((cell, row) => stub(cell, rowRect(row)));

            const hoverRow = (row: number) => {
                const button = vault[row].querySelector<HTMLElement>('button')!;
                button.dispatchEvent(new Event('pointerover', { bubbles: true }));
                pointerEnter(button, 'mouse');
                fixture.detectChanges();
                appRef.tick();
                vi.advanceTimersByTime(BALANCE.hoverDetailOpenDelayMs);
                fixture.detectChanges();
                appRef.tick();
            };

            hoverRow(0);
            const card = document.querySelector<HTMLElement>('app-pmd-hover-detail-panel')!;
            const host = card.closest('.cdk-overlay-pane')!.parentElement!;
            expect(host.getAttribute('popover')).toBe('manual');
            expect(shown.at(-1)).toBe(host);

            // Measured from here on — the card is built by the first open.
            stub(card, { left: 0, top: 0, right: CARD.width, bottom: CARD.height });
            hover.dismiss();
            hoverRow(0);
            expect(hover.placement()).toMatchObject({ side: 'below', top: rowRect(0).bottom + GAP });

            hoverRow(1);
            expect(hover.placement()).toMatchObject({ side: 'below', top: rowRect(1).bottom + GAP });

            hoverRow(2);
            const flipped = hover.placement()!;
            expect(flipped.side).toBe('above');
            expect(flipped.top + CARD.height).toBe(rowRect(2).top - GAP);
            // Every re-anchor is a new pane, promoted over everything else.
            expect(shown.at(-1)).toBe(card.closest('.cdk-overlay-pane')!.parentElement);
        } finally {
            vi.useRealTimers();
        }
    });

    /**
     * Portrait on a narrow screen: same pane, same words, one row above the
     * grid instead of the length of a phone away in the footer — and ONE of
     * them, because `role="note"` twice is two things to read.
     */
    it('moves the detail pane above the grid in portrait, and back for landscape', async () => {
        const el = await render();
        expect(el.querySelector('.foot-row .info')).not.toBeNull();
        expect(el.querySelector('.pane .info-top')).toBeNull();

        media.set(PORTRAIT_DETAIL_QUERY, true);
        fixture.detectChanges();
        const near = el.querySelector('.pane .info-top')!;
        expect(near).not.toBeNull();
        expect(el.querySelector('.foot-row .info')).toBeNull();
        expect(el.querySelectorAll('[role="note"]')).toHaveLength(1);
        expect(near.textContent).toContain('oran-berry');
        // Above the grid, not below it — the point of the move.
        expect(near.compareDocumentPosition(el.querySelector('.grid')!)).toBe(
            Node.DOCUMENT_POSITION_FOLLOWING,
        );

        media.set(PORTRAIT_DETAIL_QUERY, false);
        fixture.detectChanges();
        expect(el.querySelector('.foot-row .info')).not.toBeNull();
        expect(el.querySelector('.pane .info-top')).toBeNull();
    });

    /**
     * The owner's ask (2026-09-29): "can we add the withdraw and deposit
     * buttons in the panel that appears when hovering too? … Should be
     * reachable via controller too." The card's moves are the sub-panel's —
     * the same `act` — so what is asserted is that each input reaches the
     * right SaveService call. The directive's own spec owns the mechanics.
     */
    describe('moves on the hover card', () => {
        let pad: Subject<{ action: string; type: 'down' | 'up' }>;

        /**
         * The real DialogService, fed by a pad the test presses. Built
         * BEFORE the dialog, so the service and the card both subscribe to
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

        function card(): HTMLElement | null {
            const panel = document.querySelector<HTMLElement>('app-pmd-hover-detail-panel');
            return panel?.closest('.cdk-overlay-pane') ? panel : null;
        }

        function cardButtons(): HTMLButtonElement[] {
            return [...(card()?.querySelectorAll<HTMLButtonElement>('.actions button') ?? [])];
        }

        function widget(el: HTMLElement, at: number): HTMLButtonElement {
            return cells(el)[at].querySelector<HTMLButtonElement>('button')!;
        }

        it('withdraws from the card: hover, travel onto it, click Withdraw', async () => {
            media.set(FINE_POINTER_QUERY, true);
            const withdraw = vi.spyOn(TestBed.inject(SaveService), 'withdrawFromStorage');
            const el = await render();
            await openSide(el, 'vault');
            vi.useFakeTimers();
            try {
                const button = widget(el, 0);
                button.dispatchEvent(new Event('pointerover', { bubbles: true }));
                pointerEnter(button, 'mouse');
                tick();
                vi.advanceTimersByTime(BALANCE.hoverDetailOpenDelayMs);
                tick();
                // Off the cell and onto the card, inside the grace.
                el.querySelector('.grid')!.dispatchEvent(new Event('pointerleave'));
                vi.advanceTimersByTime(BALANCE.hoverDetailDismissGraceMs - 1);
                card()!.dispatchEvent(new Event('pointerenter'));
                vi.advanceTimersByTime(BALANCE.hoverDetailDismissGraceMs);
                tick();
            } finally {
                vi.useRealTimers();
            }
            // Oran Berry ×40 in the vault: one (the primary) and all of it.
            expect(cardButtons().map(b => b.textContent!.trim())).toEqual([
                'story.storage.withdraw-some',
                'story.storage.withdraw-all',
            ]);
            expect(cardButtons()[0].getAttribute('aria-label')).toBe('story.storage.withdraw-one');
            cardButtons()[0].click();
            await settle();
            expect(withdraw).toHaveBeenCalledWith('oran-berry', 1);
            cardButtons()[1].click();
            await settle();
            expect(withdraw).toHaveBeenLastCalledWith('oran-berry', 40);
            // The existing menu is untouched by any of it.
            expect(el.querySelector('.panel')).toBeNull();
        });

        it('offers Deposit on the bag side, refused for a stuck pile', async () => {
            media.set(FINE_POINTER_QUERY, true);
            const deposit = vi.spyOn(TestBed.inject(SaveService), 'depositToStorage');
            wirePad();
            const el = await render();
            widget(el, 1).focus();
            tick();
            // Focus opens the card after the same delay a hover does.
            await vi.waitFor(() => {
                tick();
                expect(card()).not.toBeNull();
            });
            // Apple ×3, all stuck: one refused move and no "all".
            expect(cardButtons()).toHaveLength(1);
            expect(cardButtons()[0].textContent!.trim()).toBe('story.storage.deposit');
            expect(cardButtons()[0].disabled).toBe(true);
            press('pmdHoverDetailPrimary');
            // …and X has nothing to take focus to, so it stays on the cell.
            press('pmdHoverDetailActions');
            await settle();
            expect(deposit).not.toHaveBeenCalled();
            expect(document.activeElement).toBe(widget(el, 1));

            widget(el, 0).focus();
            tick();
            press('pmdHoverDetailPrimary');
            await settle();
            expect(deposit).toHaveBeenCalledWith('oran-berry', 1);
        });

        it('withdraws the focused cell on the pad’s Y and on F, without opening anything', async () => {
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
            expect(el.querySelector('.panel')).toBeNull();
        });

        it('takes focus into the card on X, presses with A, and comes back on B', async () => {
            media.set(FINE_POINTER_QUERY, true);
            const withdraw = vi.spyOn(TestBed.inject(SaveService), 'withdrawFromStorage');
            const close = TestBed.inject(DialogRef).close as ReturnType<typeof vi.fn>;
            wirePad();
            const el = await render();
            await openSide(el, 'vault');
            widget(el, 0).focus();
            tick();

            press('pmdHoverDetailActions');
            expect(document.activeElement).toBe(cardButtons()[0]);

            // A is DialogService's own confirm, scoped to the card by the
            // claim the card made when focus arrived.
            press('pmdDialogConfirm');
            await settle();
            expect(withdraw).toHaveBeenCalledWith('oran-berry', 1);

            // B comes back to the cell — and does NOT close the counter.
            press('pmdDialogCancel');
            expect(document.activeElement).toBe(widget(el, 0));
            expect(close).not.toHaveBeenCalled();
            expect(card()).not.toBeNull();
        });

        /**
         * A tap has no hover, and the card stays off on touch: the tap opens
         * the cell's own menu, which carries the same moves (and the picker).
         */
        it('shows the moves on a tap through the action menu, never the card', async () => {
            const withdraw = vi.spyOn(TestBed.inject(SaveService), 'withdrawFromStorage');
            const el = await render();
            await openSide(el, 'vault');
            pointerEnter(widget(el, 0), 'touch');
            await openCell(el, 0);
            expect(card()).toBeNull();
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
            TestBed.overrideProvider(TranslateService, { useValue: { instant: logText } });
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
            // 120 berries are two slots and a stool is one: three, not 121.
            vi.spyOn(TestBed.inject(SaveService), 'getBag').mockResolvedValue([
                { itemId: 'oran_berry', qty: 120, stickyQty: 0 },
                { itemId: 'stump_chair', qty: 1, stickyQty: 0 },
            ]);
            const el = await render();
            const head = el.querySelector('h3.section')!;
            expect(head.querySelector('[aria-hidden="true"]')!.textContent!.trim()).toBe(
                logText('capacity.bag', { used: 3, max: 40 }),
            );
            expect(head.querySelector('.sr-only')!.textContent!.trim()).toBe(
                logText('capacity.aria.bag', { used: 3, max: 40 }),
            );
            // The storage limits are the other tab's.
            expect(counters(el)).toEqual([]);
        });

        it('shows both storage limits under "Everything", and each filter its own', async () => {
            vi.spyOn(TestBed.inject(SaveService), 'getStorageUsage').mockResolvedValue({
                kangaskhan: { used: 47, cap: 200, locked: 0 },
                home: { used: 12, cap: 500, locked: 0 },
            });
            const el = await render();
            await openSide(el, 'vault');
            const kangaskhan = {
                pool: 'kangaskhan',
                shown: logText('capacity.kangaskhan', { used: 47, max: 200 }),
                read: logText('capacity.aria.kangaskhan', { used: 47, max: 200 }),
            };
            const home = {
                pool: 'home',
                shown: logText('capacity.home', { used: 12, max: 500 }),
                read: logText('capacity.aria.home', { used: 12, max: 500 }),
            };
            expect(counters(el)).toEqual([kangaskhan, home]);
            expect(el.querySelector('h3.section')!.textContent).toContain(logText('story.storage.vault'));

            filterTo(el, 'furniture');
            expect(counters(el)).toEqual([home]);
            filterTo(el, 'dungeon');
            expect(counters(el)).toEqual([kangaskhan]);
            filterTo(el, 'held');
            expect(counters(el)).toEqual([kangaskhan]);
            filterTo(el, 'all');
            expect(counters(el)).toEqual([kangaskhan, home]);
        });

        it('gives each limit its own locked note, through the language pack', async () => {
            vi.spyOn(TestBed.inject(SaveService), 'getStorageUsage').mockResolvedValue({
                kangaskhan: { used: 47, cap: 200, locked: 4 },
                home: { used: 500, cap: 500, locked: 2 },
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
            const [kangaskhan, home] = counters(el);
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
            });
            const el = await render();
            await openSide(el, 'vault');
            const home = el.querySelector('.counter[data-pool="home"]')!;
            expect(home.querySelector('.locked-note')).toBeNull();
            expect(home.querySelectorAll('.sr-only')).toHaveLength(1);
        });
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
                    ['furniture', ['stump_chair', 'garden_sunflower', 'watering_can']],
                ] as const) {
                    filter(el, kind);
                    expect(shownIds()).toEqual(ids);
                    if (side === 'vault') {
                        const pools = [...el.querySelectorAll<HTMLElement>('.counter[data-pool]')].map(node => node.dataset['pool']);
                        expect(pools).toEqual(kind === 'all' || kind === 'crafting' ? ['kangaskhan', 'home'] : kind === 'furniture' ? ['home'] : ['kangaskhan']);
                    }
                }
            }
        });

        it('names an empty filtered view instead of claiming the whole bag is empty', async () => {
            TestBed.overrideProvider(TranslateService, { useValue: { instant: logText } });
            vi.spyOn(TestBed.inject(SaveService), 'getBag').mockResolvedValue([ROWS[0]]);
            const el = await render();
            filter(el, 'furniture');
            expect(cells(el)).toHaveLength(1); // the Aria grid's empty placeholder
            expect(el.querySelector('.cell.empty')!.textContent!.trim()).toBe(logText('story.storage.filter.empty', { kind: logText('story.storage.filter.furniture') }));
        });

        it('keeps home subsets inside the home pool, including recipe-input exceptions', async () => {
            TestBed.overrideProvider(DIALOG_DATA, { useValue: { scope: 'home' } });
            vi.spyOn(TestBed.inject(SaveService), 'getBag').mockResolvedValue(ROWS);
            const el = await render();
            filter(el, 'crafting');
            expect(shownIds()).toEqual(['wood', 'chisel', 'watering_can']);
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
            el.querySelectorAll<HTMLButtonElement>('.qty-step')[1].click();
            fixture.detectChanges();
            filter(el, 'crafting');
            expect(el.querySelector('.panel')).toBeNull();
            expect(grid.cursor()).toBe(0);
            expect(shownIds()).toEqual(['wood']);
            await openCell(el, 0);
            expect(el.querySelector('[role="spinbutton"]')!.getAttribute('aria-valuenow')).toBe('1');
            el.querySelectorAll<HTMLButtonElement>('.qty-step')[1].click();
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

        it("counts the home limit only, with subset filters and no travelling Pokémon tab", async () => {
            useScope('home');
            const el = await render();
            const tabs = [...el.querySelectorAll('[role="tab"]')].map(tab => tab.textContent!.trim());
            expect(tabs).toEqual(['story.storage.bag', 'story.storage.vault']);
            expect(el.querySelector('app-travelling-pokemon-pane')).toBeNull();
            // Nor a Minecraft one, so the chest never asks.
            expect(minecraftList).not.toHaveBeenCalled();
            expect([...el.querySelector<HTMLSelectElement>('.filter-input')!.options].map(o => o.value)).toEqual(['base', 'crafting', 'furniture']);

            await openSide(el, 'vault');
            const pools = [...el.querySelectorAll<HTMLElement>('h3.section .counter')].map(
                counter => counter.dataset['pool'],
            );
            expect(pools).toEqual(['home']);
        });

        it('deposits home items only: one at a time and the whole-bag unpack', async () => {
            useScope('home');
            const save = TestBed.inject(SaveService);
            const deposit = vi.spyOn(save, 'depositToStorage');
            const bulk = vi.spyOn(save, 'depositBagToStorage');
            const confirm = vi.spyOn(TestBed.inject(DialogService), 'confirm').mockResolvedValue(true);
            const el = await render();

            // Every bag cell the chest offers is a home item; take the wood.
            await openCell(el, 1);
            actions(el)[0].click();
            await settle();
            expect(deposit).toHaveBeenCalledWith('wood', 1);

            // The unpack asks in the chest's words, counts only the 32 loose
            // home copies (1 stool + 30 wood + 1 chisel), and asks the save
            // for the home pool alone.
            el.querySelector<HTMLButtonElement>('.deposit-bag')!.click();
            await settle();
            expect(el.querySelector('.deposit-bag')!.textContent!.trim()).toBe(
                'story.storage.home.bulk.button',
            );
            expect(confirm.mock.calls[0][0].title).toBe('story.storage.home.bulk.title');
            expect(confirm.mock.calls[0][0].body).toBe('story.storage.home.bulk.body');
            expect(bulk).toHaveBeenCalledWith('home');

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

        it("leaves Kangaskhan's counter as it was: everything, both limits, three tabs", async () => {
            useScope(undefined);
            const save = TestBed.inject(SaveService);
            const bulk = vi.spyOn(save, 'depositBagToStorage');
            const confirm = vi.spyOn(TestBed.inject(DialogService), 'confirm').mockResolvedValue(true);
            const el = await render();
            expect(el.querySelector('h2.title')!.textContent!.trim()).toBe('Kangaskhan Storage');
            expect(el.querySelectorAll('[role="tab"]')).toHaveLength(3);
            expect([...el.querySelector<HTMLSelectElement>('.filter-input')!.options].map(o => o.value)).toEqual([
                'all', 'dungeon', 'held', 'crafting', 'furniture',
            ]);
            expect(ids(el)).toEqual(MIXED_BAG.map(row => row.itemId));
            expect(el.querySelector('.elsewhere')).toBeNull();

            el.querySelector<HTMLButtonElement>('.deposit-bag')!.click();
            await settle();
            expect(el.querySelector('.deposit-bag')!.textContent!.trim()).toBe('story.storage.bulk.button');
            expect(confirm.mock.calls[0][0].body).toBe('story.storage.bulk.body');
            expect(bulk).toHaveBeenCalledWith(undefined);

            await openSide(el, 'vault');
            expect(ids(el)).toEqual(['oran_berry', 'wood', 'reviver_seed', 'reviver_seed', 'stump_chair']);
            const pools = [...el.querySelectorAll<HTMLElement>('h3.section .counter')].map(
                counter => counter.dataset['pool'],
            );
            expect(pools).toEqual(['kangaskhan', 'home']);
        });
    });
});
