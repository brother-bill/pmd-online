import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslateService } from '@ngx-translate/core';
import { StorageDialogComponent } from './storage-dialog.component';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { BALANCE } from '../../../config/balance.config';
import { ItemGrantService } from '../../../../core/services/grant/item-grant.service';

/** jsdom uses the cursor list's configured row-count fallback (no layout). */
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
    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [StorageDialogComponent],
            providers: [
                { provide: DialogRef, useValue: { close: vi.fn() } },
                {
                    provide: TranslateService,
                    useValue: { instant: (key: string) => key },
                },
                {
                    provide: SaveService,
                    useValue: {
                        normalizeStorageOverflow: async () => undefined,
                        getBag: async () => BAG,
                        getStorage: async () => STORED,
                        getStorageUsage: async () => ({ used: 47, cap: 200 }),
                        depositToStorage: async () => true,
                        withdrawFromStorage: async () => true,
                        withdrawLockedFromStorage: async () => true,
                    },
                },
                { provide: SyncService, useValue: { markDirty: vi.fn() } },
                { provide: ItemGrantService, useValue: { offerRoomFor: async () => false } },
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

    it('shows only the selected list, with one pager and one cursor tab stop', async () => {
        const el = await render();
        for (const side of ['bag', 'vault', 'bag'] as const) {
            await openSide(el, side);
            const total = side === 'bag' ? BAG.length : STORED.length + 1;
            expect(el.querySelectorAll('.rows')).toHaveLength(1);
            expect(el.querySelectorAll(`.rows.${side} li`)).toHaveLength(total);
            expect(el.querySelector('.rows li')!.getAttribute('aria-setsize')).toBe(String(total));
            expect(el.querySelectorAll('.rows [tabindex="0"]')).toHaveLength(1);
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

    it('switches with Left/Right and lets a controller leave the tabs with Down', async () => {
        const walk = vi.spyOn(TestBed.inject(DialogService), 'walkFocus');
        const el = await render();
        const bagTab = el.querySelector<HTMLButtonElement>('[role="tab"]:first-child')!;
        bagTab.focus();
        bagTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        fixture.detectChanges();
        await fixture.whenStable();
        expect(el.querySelector('.rows.vault')).not.toBeNull();
        const vaultTab = el.querySelector<HTMLButtonElement>('[role="tab"]:last-child')!;
        expect(document.activeElement).toBe(vaultTab);
        vaultTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
        expect(walk).toHaveBeenCalledWith(1);
        vaultTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
        fixture.detectChanges();
        await fixture.whenStable();
        expect(el.querySelector('.rows.bag')).not.toBeNull();
    });

    it('pages only the active list and starts the other side at its first row', async () => {
        vi.spyOn(TestBed.inject(SaveService), 'getBag').mockResolvedValue(
            Array.from({ length: BALANCE.cursorListWindow + 3 }, (_, i) => ({
                itemId: `item-${i}`, qty: 1, stickyQty: 0,
            })),
        );
        const el = await render();
        el.querySelector<HTMLButtonElement>('.rows button')!.focus();
        el.querySelector('.rows')!.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }),
        );
        fixture.detectChanges();
        await fixture.whenStable();
        expect(el.querySelector('.pmd-cursor-active')!.getAttribute('aria-posinset'))
            .toBe(String(BALANCE.cursorListWindow + 1));
        await openSide(el, 'vault');
        expect(el.querySelector('.pmd-cursor-active')!.getAttribute('aria-posinset')).toBe('1');
        expect(el.querySelectorAll('app-pmd-cursor-rail')).toHaveLength(1);
    });

    it('names empty lists explicitly and keeps the other side reachable', async () => {
        vi.spyOn(TestBed.inject(SaveService), 'getBag').mockResolvedValue([]);
        vi.spyOn(TestBed.inject(SaveService), 'getStorage').mockResolvedValue([]);
        const el = await render();
        expect(el.querySelector('.empty')!.textContent).toContain('story.storage.bagEmpty');
        expect(el.querySelector('.rows')!.getAttribute('tabindex')).toBe('0');
        await openSide(el, 'vault');
        expect(el.querySelector('.empty')!.textContent).toContain('story.storage.vaultEmpty');
        expect(el.querySelectorAll('app-pmd-cursor-rail')).toHaveLength(1);
    });

    it('keeps sticky deposits disabled and routes regular and locked withdrawals separately', async () => {
        const save = TestBed.inject(SaveService);
        const regular = vi.spyOn(save, 'withdrawFromStorage');
        const locked = vi.spyOn(save, 'withdrawLockedFromStorage');
        const el = await render();
        expect(el.querySelector<HTMLButtonElement>('.rows.bag li:last-child button')!.disabled).toBe(true);
        await openSide(el, 'vault');
        el.querySelector<HTMLButtonElement>('.rows.vault li button')!.click();
        expect(regular).toHaveBeenCalledWith('oran-berry', 1);
        el.querySelector<HTMLButtonElement>('.lockedrow button')!.click();
        expect(locked).toHaveBeenCalledWith('reviver-seed', 1);
        expect(regular).toHaveBeenCalledTimes(1);
        expect(el.querySelector('.lockedrow')!.textContent).not.toContain('Deposit');
    });

    it('shows the empty state after depositing the last item', async () => {
        const save = TestBed.inject(SaveService);
        vi.spyOn(save, 'getBag').mockResolvedValueOnce([BAG[0]]).mockResolvedValue([]);
        const deposit = vi.spyOn(save, 'depositToStorage');
        const el = await render();
        el.querySelector<HTMLButtonElement>('.rows.bag button')!.click();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(el.querySelector('.empty')!.textContent).toContain('story.storage.bagEmpty');
        });
        expect(deposit).toHaveBeenCalledWith('oran-berry', 1);
        expect(TestBed.inject(SyncService).markDirty).toHaveBeenCalled();
        await openSide(el, 'vault');
        expect(el.querySelectorAll('.rows.vault li')).toHaveLength(STORED.length + 1);
    });

    it('still offers room and retries a locked withdrawal when the bag is full', async () => {
        const take = vi.spyOn(TestBed.inject(SaveService), 'withdrawLockedFromStorage')
            .mockResolvedValueOnce(false).mockResolvedValueOnce(true);
        const room = vi.spyOn(TestBed.inject(ItemGrantService), 'offerRoomFor')
            .mockResolvedValue(true);
        const el = await render();
        await openSide(el, 'vault');
        el.querySelector<HTMLButtonElement>('.lockedrow button')!.click();
        await vi.waitFor(() => expect(take).toHaveBeenCalledTimes(2));
        expect(room).toHaveBeenCalledWith('reviver-seed', 1, 'storage');
        fixture.detectChanges();
        expect(el.querySelector('.notice')!.textContent).toContain('locked deliveries');
    });

    /**
     * The locked bin is the tail of the vault list rather than a third
     * windowed list — a third 44px rail for a bin that is empty on most
     * saves. It has to stay distinguishable without colour (1.4.1).
     */
    it('folds the locked bin into the vault list, in words and not colour alone', async () => {
        const el = await render();
        await openSide(el, 'vault');
        const locked = el.querySelector('.rows.vault li.lockedrow');
        expect(locked).not.toBeNull();
        expect(locked!.textContent).toContain('Locked');
        expect(locked!.querySelector('button')!.getAttribute('aria-label')).toContain('locked');
        // …and it is the LAST row, so the stored items keep their positions.
        const rows = el.querySelectorAll('.rows.vault li');
        expect(rows[rows.length - 1]).toBe(locked);
    });

    it('declares the tabs and active list as arrow owners', async () => {
        const el = await render();
        expect(el.querySelectorAll('[data-pmd-arrow-owner]')).toHaveLength(2);
        for (const list of el.querySelectorAll('.rows')) {
            expect(list.getAttribute('role')).toBe('list');
            expect(list.getAttribute('aria-label')).toBeTruthy();
        }
    });

    /** A tap must not fire a hover-preview before its own activation (§3.4). */
    it('previews an item for a mouse, never for a tap', async () => {
        const el = await render();
        await openSide(el, 'vault');
        const button = el.querySelector<HTMLButtonElement>('.rows.vault li button')!;
        const info = () => el.querySelector('.info')!.textContent!.trim();
        const before = info();

        pointerEnter(button, 'touch');
        fixture.detectChanges();
        expect(info()).toBe(before);

        pointerEnter(button, 'mouse');
        fixture.detectChanges();
        expect(info()).not.toBe(before);
        const preview = info();
        await openSide(el, 'bag');
        el.querySelector<HTMLButtonElement>('.rows.bag button')!.focus();
        fixture.detectChanges();
        expect(info()).toBe(preview);
    });
});
