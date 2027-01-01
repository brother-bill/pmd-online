import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonGroundMenuComponent } from './dungeon-ground-menu.component';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { createEntityStats } from '../../lib/turn-system/entity-stats-factory';
import { enNode } from '../../../../../testing/en-pack';
import { fakeGamepadService } from '../../../../../testing/fake-gamepad';
import { holdPadButton } from '../../../../../testing/hold-pad-button';
import { HudAnnouncerService } from './hud-announcer.service';
import { resolveQuickSlots } from '../../../../shared/lib/quick-slots/quick-slots';
import { QuickSlotsService } from '../../services/quick-slots/quick-slots.service';
import { slotsUsed } from '../../../../shared/lib/items/item-stacking';

/**
 * The Items page's Sort (doc 85 §9 Q1, owner 2026-12-06), over the REAL run
 * store and en.json: S (the `bag.sort` default), the pad's Y and the title
 * strip's button each order the bag by category then registry order, in one
 * store write that changes nothing but the order, and the cursor and DOM
 * focus stay on the stack they were on. The order itself is
 * `shared/lib/items/bag-sort.spec.ts`.
 */

function lookup(key: string): string {
    const node = enNode(key);
    return typeof node === 'string' ? node : key;
}

/** Picked up in this order: food, berry, seed, orb, throwable, held, shuffled. */
const PICKED_UP = ['power_band', 'escape_orb', 'oran_berry', 'iron_thorn', 'nectar', 'reviver_seed'];
const SORTED = ['nectar', 'oran_berry', 'reviver_seed', 'escape_orb', 'iron_thorn', 'power_band'];

function render(fill: (store: InstanceType<typeof DungeonTurnStore>) => void, realPad = false) {
    const pad = new Subject<{ type: string; action: string }>();
    const submitAction = vi.fn();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonGroundMenuComponent],
        providers: [
            { provide: DungeonActionService, useValue: { submitAction, cancelBuffered: () => false, stairsHere: () => false } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DialogService, useValue: { hasOpenDialogs: () => false, handledPadPress: () => false } },
            { provide: DungeonRunService, useValue: { isActive: () => false } },
            { provide: TranslationService, useValue: { instant: (key: string) => lookup(key) } },
            ...(realPad ? [] : [{ provide: LibGamepadService, useValue: fakeGamepadService({ buttonEvents: pad }) }]),
        ],
    });
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.setBagCap(16);
    store.syncEntities([
        {
            id: 'player', speciesName: 'Charmander', pokemonId: '0004', isPlayer: true,
            isAlly: false, position: { x: 1, y: 1 }, moves: ['Scratch'], statuses: [],
            heldItem: null, stats: createEntityStats('Charmander', 10),
        } as never,
    ]);
    store.setPhase('player');
    fill(store);
    const announce = vi.spyOn(TestBed.inject(HudAnnouncerService), 'announce');

    const fixture = TestBed.createComponent(DungeonGroundMenuComponent);
    fixture.detectChanges();
    const host = () => fixture.nativeElement as HTMLElement;
    const buttons = () => [...host().querySelectorAll<HTMLButtonElement>('button')];
    function key(key: string, init: KeyboardEventInit = {}) {
        document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...init }));
        fixture.detectChanges();
    }
    function click(label: string) {
        const button = buttons().find(b => (b.textContent?.trim() ?? '').startsWith(label));
        expect(button, label).toBeDefined();
        button!.click();
        fixture.detectChanges();
    }
    const rows = () => [...host().querySelectorAll<HTMLElement>('.item-entry')];
    const rowNames = () => rows().map(row => row.querySelector('app-bag-row .name')!.textContent!.trim().toLowerCase());
    const sortButton = () => host().querySelector<HTMLButtonElement>('[data-testid="bag-sort"]');
    const bagKeys = () => store.inventory().map(stack => stack.itemKey);
    return { fixture, store, pad, announce, key, click, rows, rowNames, sortButton, bagKeys };
}

function pickUp(store: InstanceType<typeof DungeonTurnStore>) {
    for (const itemKey of PICKED_UP) expect(store.addToInventory(itemKey, 1)).toBe(true);
}

describe('DungeonTurnStore.sortInventory', () => {
    it('reorders the run bag in one write and changes nothing else', () => {
        const view = render(store => {
            pickUp(store);
            store.addToInventory('oran_berry', 120);
            store.makeInventorySlotSticky(store.inventory().findIndex(s => s.itemKey === 'oran_berry'));
        });
        const before = view.store.inventory();
        expect(view.store.sortInventory()).toBe(true);
        const after = view.store.inventory();

        // Same stacks, same objects: counts and the sticky flag ride along
        expect(after).toHaveLength(before.length);
        expect(new Set(after)).toEqual(new Set(before));
        expect(slotsUsed(after)).toBe(slotsUsed(before));
        expect(after.filter(s => s.sticky)).toEqual(before.filter(s => s.sticky));
        // The berry stacks keep their own order (the stuck pile first, as it was)
        const berries = (list: typeof before) => list.filter(s => s.itemKey === 'oran_berry');
        expect(berries(after)).toEqual(berries(before));
        expect([...new Set(after.map(s => s.itemKey))]).toEqual(SORTED);

        // A sorted bag is left alone, and says so
        expect(view.store.sortInventory()).toBe(false);
        expect(view.store.inventory()).toBe(after);
    });

    it('leaves the quick slots on the same items: a slot names an item, never a bag index (#6105)', () => {
        const view = render(pickUp);
        const quick = TestBed.inject(QuickSlotsService);
        void quick.assign(0, 'oran_berry');
        void quick.assign(1, 'iron_thorn');
        void quick.assign(5, 'power_band');
        const cells = () => resolveQuickSlots(quick.slots(), view.store.inventory());
        const before = cells().map(cell => cell?.itemKey ?? null);
        view.store.sortInventory();
        // The same item in each slot, and each bag index now points at it, wherever it landed
        expect(cells().map(cell => cell?.itemKey ?? null)).toEqual(before);
        for (const cell of cells()) {
            if (cell?.bagIndex == null) continue;
            expect(view.store.inventory()[cell.bagIndex].itemKey).toBe(cell.itemKey);
        }
        expect(cells()[0]?.bagIndex).not.toBeNull();
    });
});

describe('ground menu — Sort on the Items page (doc 85 §9 Q1)', () => {
    it('shows a Sort button in the title strip, named with its key', () => {
        const view = render(pickUp);
        view.key('Escape');
        view.click('Items');
        const sort = view.sortButton();
        expect(sort).not.toBeNull();
        expect(sort!.textContent).toContain('Sort');
        expect(sort!.getAttribute('aria-keyshortcuts')).toBe('S');
        // A pointer control: the list keeps focus, the key does it from there
        expect(sort!.getAttribute('tabindex')).toBe('-1');
        expect(sort!.closest('.menu-title')).not.toBeNull();
    });

    it('S sorts, keeps the cursor and focus on the same stack, and says so', () => {
        const view = render(pickUp);
        view.key('Escape');
        view.click('Items');
        expect(view.rowNames()).toEqual(['power band', 'escape orb', 'oran berry', 'iron thorn', 'nectar', 'reviver seed']);
        // Cursor onto the Nectar (row 5), which sorts to the top
        for (let i = 0; i < 4; i++) view.key('ArrowDown');
        expect(document.activeElement?.getAttribute('aria-label')).toMatch(/nectar/i);

        view.key('s');
        expect(view.bagKeys()).toEqual(SORTED);
        expect(view.rowNames()).toEqual(['nectar', 'oran berry', 'reviver seed', 'escape orb', 'iron thorn', 'power band']);
        const current = view.rows().find(row => row.getAttribute('aria-current') === 'true');
        expect(current?.getAttribute('aria-label')).toMatch(/nectar/i);
        expect(document.activeElement).toBe(current);
        expect(view.announce).toHaveBeenLastCalledWith('Bag sorted.');

        // Again: nothing to do, and it says that instead
        view.key('s');
        expect(view.bagKeys()).toEqual(SORTED);
        expect(view.announce).toHaveBeenLastCalledWith('The bag is already in order.');
    });

    it('the pad (Y by default) and the button sort too', () => {
        const view = render(pickUp);
        view.key('Escape');
        view.click('Items');
        view.pad.next({ type: 'down', action: 'dungeonGroundMenuSort' });
        view.fixture.detectChanges();
        expect(view.bagKeys()).toEqual(SORTED);

        const fresh = render(pickUp);
        fresh.key('Escape');
        fresh.click('Items');
        fresh.sortButton()!.click();
        fresh.fixture.detectChanges();
        expect(fresh.bagKeys()).toEqual(SORTED);
        // Focus stayed in the bag list
        expect(document.activeElement?.classList.contains('item-entry')).toBe(true);
    });

    it('a held Y sorts once: it does not go on to say the bag is already in order', () => {
        const view = render(pickUp, true);
        view.key('Escape');
        view.click('Items');
        view.announce.mockClear();
        holdPadButton(TestBed.inject(LibGamepadService), LibGamepadButton.Y);
        expect(view.bagKeys()).toEqual(SORTED);
        expect(view.announce.mock.calls.map(([line]) => line)).toEqual(['Bag sorted.']);
    });

    it('is the Items page only: Throw has no Sort, and S there does nothing', () => {
        const view = render(pickUp);
        view.key('Escape');
        // Throw is a quick slot's page for ammunition (the paging spec opens it the same way)
        (view.fixture.componentInstance as unknown as { openThrow(): void }).openThrow();
        view.fixture.detectChanges();
        expect(view.fixture.nativeElement.querySelector('.menu-title')?.textContent).toContain('Throw');
        expect(view.sortButton()).toBeNull();
        view.key('s');
        expect(view.bagKeys()).toEqual(PICKED_UP);
        // Nor with the menu shut
        view.key('Escape');
        view.key('Escape');
        view.key('s');
        expect(view.bagKeys()).toEqual(PICKED_UP);
    });

    it('takes no turn and sends nothing', () => {
        const view = render(pickUp);
        const turn = view.store.turnNumber();
        view.key('Escape');
        view.click('Items');
        view.key('s');
        expect(view.store.turnNumber()).toBe(turn);
        expect(TestBed.inject(DungeonActionService).submitAction).not.toHaveBeenCalled();
    });
});
