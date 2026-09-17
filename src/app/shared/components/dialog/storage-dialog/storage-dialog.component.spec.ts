import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslateService } from '@ngx-translate/core';
import { StorageDialogComponent } from './storage-dialog.component';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { ItemGrantService } from '../../../../core/services/grant/item-grant.service';

/**
 * Kangaskhan Storage after the retro-list migration (doc 29 §7a): two cursor
 * lists in ONE dialog, which is the case §3.3's refcount and focus filter
 * were written for and the case §7 said needed a decision before shipping.
 *
 * jsdom has no layout, so `pageSize="auto"` declines its measurement here and
 * the declared `BALANCE.cursorListWindow` fallback stands — which is exactly
 * what makes the index arithmetic testable: everything asserted below is a
 * DOM attribute or a node count.
 */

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

    it('windows both lists and numbers each row against its OWN list', async () => {
        const el = await render();
        const bagRows = el.querySelectorAll('.rows.bag li');
        const vaultRows = el.querySelectorAll('.rows.vault li');
        expect(bagRows).toHaveLength(BAG.length);
        expect(vaultRows).toHaveLength(STORED.length + 1); // + the locked copy
        // aria-setsize is that list's total, not the dialog's — two lists,
        // two independent set positions.
        expect(bagRows[0].getAttribute('aria-setsize')).toBe(String(BAG.length));
        expect(vaultRows[0].getAttribute('aria-setsize')).toBe(String(STORED.length + 1));
        expect(vaultRows[0].getAttribute('aria-posinset')).toBe('1');
    });

    it('shares one visible frame pager while retaining each list description', async () => {
        const el = await render();
        const rails = Array.from(el.querySelectorAll<HTMLElement>('app-pmd-cursor-rail'))
            .filter(rail => rail.style.display !== 'none');
        expect(rails).toHaveLength(1);
        expect(rails[0].closest('.frame-foot')).not.toBeNull();
        for (const rail of rails) {
            expect(rail.querySelector('.counter')!.textContent!.trim()).toContain('list_nav.page');
            // Named buttons, not glyph-named ones (4.1.2).
            const chevrons = rail.querySelectorAll('.chev');
            expect(chevrons).toHaveLength(2);
            for (const chev of chevrons) expect(chev.getAttribute('aria-label')).toBeTruthy();
        }
    });

    it('is exactly two tab stops — one cursor row per list', async () => {
        const el = await render();
        const stops = el.querySelectorAll('.rows [tabindex="0"]');
        expect(stops).toHaveLength(2);
        expect(el.querySelectorAll('.rows.bag [tabindex="0"]')).toHaveLength(1);
        expect(el.querySelectorAll('.rows.vault [tabindex="0"]')).toHaveLength(1);
        for (const stop of stops) expect(stop.getAttribute('aria-current')).toBe('true');
    });

    /**
     * The locked bin is the tail of the vault list rather than a third
     * windowed list — a third 44px rail for a bin that is empty on most
     * saves. It has to stay distinguishable without colour (1.4.1).
     */
    it('folds the locked bin into the vault list, in words and not colour alone', async () => {
        const el = await render();
        const locked = el.querySelector('.rows.vault li.lockedrow');
        expect(locked).not.toBeNull();
        expect(locked!.textContent).toContain('Locked');
        expect(locked!.querySelector('button')!.getAttribute('aria-label')).toContain('locked');
        // …and it is the LAST row, so the stored items keep their positions.
        const rows = el.querySelectorAll('.rows.vault li');
        expect(rows[rows.length - 1]).toBe(locked);
    });

    it('declares both lists as arrow owners, so DialogService hands them the keys', async () => {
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
        const button = el.querySelector<HTMLButtonElement>('.rows.vault li button')!;
        const info = () => el.querySelector('.info')!.textContent!.trim();
        const before = info();

        pointerEnter(button, 'touch');
        fixture.detectChanges();
        expect(info()).toBe(before);

        pointerEnter(button, 'mouse');
        fixture.detectChanges();
        expect(info()).not.toBe(before);
    });
});
