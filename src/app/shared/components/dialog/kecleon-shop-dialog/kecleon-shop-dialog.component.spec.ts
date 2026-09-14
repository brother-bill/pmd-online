import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslateService } from '@ngx-translate/core';
import { KecleonShopDialogComponent } from './kecleon-shop-dialog.component';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { ItemGrantService } from '../../../../core/services/grant/item-grant.service';
import { ProgressService } from '../../../../core/services/progress/progress.service';

/**
 * The Kecleon counter after the retro-list migration (doc 29 §7b).
 *
 * Two things are asserted that are not just "it still renders": the three
 * tabs share ONE cursor list (the change doc 29 §7 asked for — six
 * hover handlers across three lists became one cursor), and switching tabs
 * sends the cursor home, because a stale offset in a shorter list is §3.1's
 * "Page 1 while showing page two" arrived at from the other end.
 *
 * jsdom has no layout, so `pageSize="auto"` declines and the declared
 * `BALANCE.cursorListWindow` fallback stands — which is what keeps the whole
 * observable surface here DOM attributes and node counts.
 */

const BAG = [
    { itemId: 'oran-berry', qty: 12, stickyQty: 0 },
    { itemId: 'apple', qty: 4, stickyQty: 4 },
];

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
                        getProfile: async () => ({ money: 900, rankPoints: 0 }),
                        getLeader: async () => null,
                        getBag: async () => BAG,
                        canAddToBag: async () => true,
                        spendMoney: async () => true,
                        addToBag: async () => true,
                        removeFromBag: async () => true,
                        earnMoney: async () => undefined,
                    },
                },
                { provide: SyncService, useValue: { markDirty: vi.fn() } },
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

    function clickTab(el: HTMLElement, name: string): void {
        const tab = [...el.querySelectorAll<HTMLButtonElement>('.tab')].find(
            b => b.textContent!.trim() === name,
        )!;
        tab.click();
        fixture.detectChanges();
    }

    it('serves all three tabs from ONE cursor list', async () => {
        const el = await render();
        expect(el.querySelectorAll('[appPmdCursorList], [data-pmd-arrow-owner]')).toHaveLength(1);
        expect(el.querySelectorAll('app-pmd-cursor-rail')).toHaveLength(1);

        const list = el.querySelector('.rows')!;
        clickTab(el, 'Sell');
        // Same node, different contents: a per-tab list would have replaced it.
        expect(el.querySelector('.rows')).toBe(list);
        expect(el.querySelectorAll('.rows li button')[0].textContent!.trim()).toBe('Sell');
    });

    it('numbers rows against the whole tab and keeps one tab stop', async () => {
        const el = await render();
        const rows = el.querySelectorAll('.rows li');
        expect(rows.length).toBeGreaterThan(0);
        expect(rows[0].getAttribute('aria-posinset')).toBe('1');
        const total = rows[0].getAttribute('aria-setsize');
        expect(Number(total)).toBeGreaterThanOrEqual(rows.length);

        const stops = el.querySelectorAll('.rows [tabindex="0"]');
        expect(stops).toHaveLength(1);
        expect(stops[0].getAttribute('aria-current')).toBe('true');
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
     * Left where it was, the cursor survives into a shorter tab and drags a
     * stale OFFSET with it — the window then shows page two's rows under a
     * counter reading "Page 1" (doc 29 §3.1).
     */
    it('sends the cursor home when the tab changes', async () => {
        const el = await render();
        const list = el.querySelector('.rows')!;
        // Walk down two rows on the Buy tab…
        const active = () => list.querySelector('li.pmd-cursor-active')!;
        for (let i = 0; i < 2; i++) {
            list.dispatchEvent(
                new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
            );
        }
        fixture.detectChanges();
        expect(active().getAttribute('aria-posinset')).toBe('3');

        clickTab(el, 'Sell');
        expect(active().getAttribute('aria-posinset')).toBe('1');
    });

    /**
     * The info pane used to be driven by a `hovered` signal only a mouse
     * could move, so a keyboard player never saw it change. It reads the
     * LIST's cursor now.
     */
    it('describes the row under the cursor, not the row under the mouse', async () => {
        const el = await render();
        const info = () => el.querySelector('.info')?.textContent!.trim() ?? '';
        const first = info();
        expect(first.length).toBeGreaterThan(0);

        el.querySelector('.rows')!.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
        );
        fixture.detectChanges();
        expect(info()).not.toBe(first);
    });
});
