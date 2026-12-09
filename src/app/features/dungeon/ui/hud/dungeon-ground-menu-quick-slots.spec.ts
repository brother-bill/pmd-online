import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadService, pressActivationKey } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonGroundMenuComponent } from './dungeon-ground-menu.component';
import { HudAnnouncerService } from './hud-announcer.service';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { quickSlotsStub } from '../../services/quick-slots/quick-slots.testing';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { PARTY_ROSTER } from '../../../multiplayer/services/party-roster';
import { createEntityStats } from '../../lib/turn-system/entity-stats-factory';
import { enNode } from '../../../../../testing/en-pack';
import { fakeGamepadService } from '../../../../../testing/fake-gamepad';

/**
 * Filling the quick slots from the ground menu (#6105, doc 69 D13), over the
 * REAL run store and en.json, with the slot store stubbed by the model's own
 * rules (`quickSlotsStub`; its save round trip is its own spec):
 *
 * - "Quick slot…" in an item's action list opens the picker, "Slot 1: Oran
 *   Berry" … "Slot 8: empty", plus "Remove from slot n" when the item has
 *   one. A row assigns (moving the item), says so, and goes back past the
 *   action list: to the bag, or the floor when a quick slot opened it.
 * - An empty quick slot opens the bag in "choose for slot n" mode: picking
 *   a stack (sticky and throw-only ones too) fills the slot and closes to
 *   the floor; Back closes to the floor. Both hand focus back to the slot.
 *
 * Each by the keyboard, the pad (d-pad, A, B) and the pointer.
 */

const ORAN = 'Oran Berry';
const SEED = 'Reviver Seed';

function lookup(key: string): string {
    const node = enNode(key);
    return typeof node === 'string' ? node : key;
}

function snapshot(id: string, species: string) {
    return {
        id, speciesName: species, pokemonId: '0004', isPlayer: true, isAlly: false,
        position: { x: 1, y: 1 }, moves: ['Scratch'], statuses: [], heldItem: null,
        stats: createEntityStats(species, 10),
    } as never;
}

function render(
    fill: (store: InstanceType<typeof DungeonTurnStore>) => void,
    { assigned = [] as (string | null)[], dialogUp = false } = {},
) {
    const submitAction = vi.fn();
    const pad = new Subject<{ type: string; action: string }>();
    const quickSlots = quickSlotsStub(assigned);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonGroundMenuComponent],
        providers: [
            quickSlots.provider,
            { provide: DungeonActionService, useValue: { submitAction, cancelBuffered: () => false, stairsHere: () => false } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DialogService, useValue: { hasOpenDialogs: () => dialogUp } },
            { provide: DungeonRunService, useValue: { isActive: () => false } },
            { provide: PARTY_ROSTER, useValue: { isActive: () => false, peers: () => [] } },
            {
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: Record<string, unknown>) =>
                        lookup(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) =>
                            String(params?.[name] ?? `{{${name}}}`),
                        ),
                },
            },
            { provide: LibGamepadService, useValue: fakeGamepadService({ buttonEvents: pad }) },
        ],
    });
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.setBagCap(16);
    store.syncEntities([snapshot('player', 'Charmander')]);
    store.setPhase('player');
    fill(store);
    const fixture = TestBed.createComponent(DungeonGroundMenuComponent);
    document.body.append(fixture.nativeElement);
    fixture.detectChanges();
    const menu = fixture.componentInstance;
    const host = () => fixture.nativeElement as HTMLElement;
    const internals = menu as unknown as { menuState: () => string };
    const settle = async () => {
        fixture.detectChanges();
        await fixture.whenStable();
        await Promise.resolve();
        fixture.detectChanges();
    };
    const rows = () => [...host().querySelectorAll<HTMLElement>('.lib-game-menu-item')];
    const stacks = () => [...host().querySelectorAll<HTMLElement>('.item-entry')];
    return {
        fixture,
        store,
        menu,
        quickSlots,
        submitAction,
        settle,
        rows,
        stacks,
        state: () => internals.menuState(),
        title: () => host().querySelector('.menu-title')?.textContent?.trim(),
        labels: () => rows().map(row => row.textContent?.trim()),
        focused: () => document.activeElement as HTMLElement | null,
        said: () => TestBed.inject(HudAnnouncerService).message(),
        /** The bag row the cursor is on. */
        bagCursor: () => host().querySelector('.item-entry[aria-current="true"] .item-name')?.textContent?.trim(),
        /** Enter or Space on the focused control, by the browser's rule (its click). */
        press: async (key: 'Enter' | ' ' = 'Enter') => {
            expect(pressActivationKey(document.activeElement as HTMLElement, key)).toBe(true);
            await settle();
        },
        /** A key where the browser sends it: the focused element. */
        keyOnFocus: async (key: string) => {
            ((document.activeElement as HTMLElement | null) ?? document.body).dispatchEvent(
                new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
            );
            await settle();
        },
        pad: async (action: string) => {
            pad.next({ type: 'down', action });
            await settle();
        },
        host,
    };
}

const PAD = {
    up: 'dungeonGroundMenuUp',
    down: 'dungeonGroundMenuDown',
    confirm: 'dungeonGroundMenuConfirm',
    back: 'dungeonGroundMenuBack',
} as const;

afterEach(() => {
    document.body.querySelectorAll('app-dungeon-ground-menu, [ng-version]').forEach(n => n.remove());
    TestBed.resetTestingModule();
});

/** The bag, then the stack named `item`, then its action list's "Quick slot…" row, all by the keyboard. */
async function openPickerFromBag(view: ReturnType<typeof render>, item: string) {
    view.menu.openFromHud('items');
    await view.settle();
    const at = view.stacks().findIndex(row => row.textContent?.includes(item));
    expect(at).toBeGreaterThanOrEqual(0);
    for (let i = 0; i < at; i++) await view.keyOnFocus('ArrowDown');
    await view.keyOnFocus('Enter');
    expect(view.state()).toBe('item-action');
    await view.keyOnFocus('End');
    expect(view.focused()?.textContent?.trim()).toBe('Quick slot…');
    await view.press();
    expect(view.state()).toBe('quick-slot');
}

describe('“Quick slot…” in an item’s action list', () => {
    it('opens the picker: one row per slot saying what it holds, titled for the item, rows a finger tall', async () => {
        const view = render(
            store => {
                store.addToInventory('reviver_seed', 1);
                store.addToInventory('oran_berry', 2);
            },
            { assigned: [null, 'reviver_seed'] },
        );
        await openPickerFromBag(view, ORAN);
        expect(view.title()).toBe(`Quick slot for ${ORAN}`);
        expect(view.labels()).toEqual([
            'Slot 1: empty',
            `Slot 2: ${SEED}`,
            'Slot 3: empty',
            'Slot 4: empty',
            'Slot 5: empty',
            'Slot 6: empty',
            'Slot 7: empty',
            'Slot 8: empty',
        ]);
        // The listbox's rows are 44 CSS px or more on this page (the class
        // sets the row token; jsdom has no layout to measure)
        expect(view.host().querySelector('lib-game-menu')!.classList).toContain('tall-rows');
        expect(view.focused()).toBe(view.rows()[0]);
        expect(view.submitAction).not.toHaveBeenCalled();
    });

    it('by the keyboard: a row assigns the item, says so, and lands back on the bag on that stack', async () => {
        const view = render(store => {
            store.addToInventory('reviver_seed', 1);
            store.addToInventory('oran_berry', 2);
        });
        await openPickerFromBag(view, ORAN);
        await view.keyOnFocus('ArrowDown');
        await view.keyOnFocus('ArrowDown');
        await view.press(' ');
        expect(view.quickSlots.slots()[2]).toBe('oran_berry');
        expect(view.said()).toBe(`${ORAN} is in quick slot 3.`);
        expect(view.state()).toBe('items');
        expect(view.bagCursor()).toContain(ORAN);
        // Free: no turn spent
        expect(view.submitAction).not.toHaveBeenCalled();
    });

    it('by the pointer: a tapped row assigns', async () => {
        const view = render(store => store.addToInventory('oran_berry', 2));
        await openPickerFromBag(view, ORAN);
        view.rows()[5].click();
        await view.settle();
        expect(view.quickSlots.slots()[5]).toBe('oran_berry');
        expect(view.state()).toBe('items');
    });

    it('by the pad, from a list a quick slot opened: d-pad and A assign, then the floor, focus back to the slot', async () => {
        const view = render(store => store.addToInventory('oran_berry', 2), { assigned: [null, 'oran_berry'] });
        const returnFocus = vi.fn();
        view.menu.activateQuickSlot(0, { returnFocus });
        await view.settle();
        expect(view.labels()).toEqual(['Use', 'Give', 'Throw', 'Quick slot…']);
        for (let i = 0; i < 3; i++) await view.pad(PAD.down);
        await view.pad(PAD.confirm);
        expect(view.state()).toBe('quick-slot');
        // The cursor starts on the slot the item already holds
        expect(view.focused()?.textContent?.trim()).toBe(`Slot 2: ${ORAN}`);
        await view.pad(PAD.down);
        await view.pad(PAD.confirm);
        // Moved: slot 3 holds it, slot 2 is empty
        expect(view.quickSlots.slots().slice(0, 3)).toEqual([null, null, 'oran_berry']);
        expect(view.state()).toBe('closed');
        expect(returnFocus).toHaveBeenCalledTimes(1);
    });

    it('moving an item onto another’s slot replaces that one', async () => {
        const view = render(
            store => {
                store.addToInventory('reviver_seed', 1);
                store.addToInventory('oran_berry', 2);
            },
            { assigned: ['oran_berry', 'reviver_seed'] },
        );
        await openPickerFromBag(view, ORAN);
        view.rows()[1].click();
        await view.settle();
        expect(view.quickSlots.slots().slice(0, 2)).toEqual([null, 'oran_berry']);
    });

    it('offers “Remove from slot n” only when the item has a slot, and it empties that slot', async () => {
        const none = render(store => store.addToInventory('oran_berry', 2));
        await openPickerFromBag(none, ORAN);
        expect(none.labels()).toHaveLength(8);

        const view = render(store => store.addToInventory('oran_berry', 2), { assigned: [null, null, null, 'oran_berry'] });
        await openPickerFromBag(view, ORAN);
        expect(view.labels()).toHaveLength(9);
        expect(view.labels()[8]).toBe('Remove from slot 4');
        await view.keyOnFocus('End');
        await view.press();
        expect(view.quickSlots.slots()[3]).toBeNull();
        expect(view.said()).toBe(`${ORAN} is no longer in a quick slot.`);
        expect(view.state()).toBe('items');
    });

    it('B backs out of the picker to the action list, assigning nothing', async () => {
        const view = render(store => store.addToInventory('oran_berry', 2));
        await openPickerFromBag(view, ORAN);
        await view.pad(PAD.back);
        expect(view.state()).toBe('item-action');
        expect(view.quickSlots.slots().every(slot => slot === null)).toBe(true);
    });

    it('is offered for throw-only ammunition too', async () => {
        const view = render(store => store.addToInventory('iron_thorn', 5));
        await openPickerFromBag(view, 'Iron Thorn');
        view.rows()[0].click();
        await view.settle();
        expect(view.quickSlots.slots()[0]).toBe('iron_thorn');
    });
});

describe('an empty quick slot opens the bag to choose for it', () => {
    it('is the Items page titled for the slot; Enter on a stack fills it and closes to the floor, focus back', async () => {
        const view = render(store => {
            store.addToInventory('reviver_seed', 1);
            store.addToInventory('oran_berry', 2);
        });
        const returnFocus = vi.fn();
        view.menu.chooseForQuickSlot(2, { returnFocus });
        await view.settle();
        expect(view.state()).toBe('items');
        expect(view.title()).toContain('Choose for quick slot 3');
        expect(view.host().querySelector('.menu-scroll')?.getAttribute('aria-label')).toBe('Choose for quick slot 3');
        // The bag's rows take Enter through the menu's own keys, as the bag always has
        await view.keyOnFocus('ArrowDown');
        await view.keyOnFocus('Enter');
        expect(view.quickSlots.slots()[2]).toBe('oran_berry');
        expect(view.said()).toBe(`${ORAN} is in quick slot 3.`);
        expect(view.state()).toBe('closed');
        expect(returnFocus).toHaveBeenCalledTimes(1);
        expect(view.submitAction).not.toHaveBeenCalled();
    });

    it('by the pad: the A that pressed the slot picks nothing; the d-pad and the next A do', async () => {
        const view = render(store => {
            store.addToInventory('reviver_seed', 1);
            store.addToInventory('oran_berry', 2);
        });
        view.menu.chooseForQuickSlot(0);
        await view.pad(PAD.confirm);
        expect(view.state()).toBe('items');
        await view.pad(PAD.down);
        await view.pad(PAD.confirm);
        expect(view.quickSlots.slots()[0]).toBe('oran_berry');
        expect(view.state()).toBe('closed');
    });

    it('by the pointer: a tapped stack fills it, sticky and throw-only ones too', async () => {
        const view = render(store => {
            store.addToInventory('iron_thorn', 5);
            store.addToInventory('oran_berry', 1);
            store.makeInventorySlotSticky(1);
        });
        view.menu.chooseForQuickSlot(4);
        await view.settle();
        view.stacks()[1].click();
        await view.settle();
        expect(view.quickSlots.slots()[4]).toBe('oran_berry');
        view.menu.chooseForQuickSlot(5);
        await view.settle();
        view.stacks()[0].click();
        await view.settle();
        expect(view.quickSlots.slots()[5]).toBe('iron_thorn');
    });

    it('Back (Escape or B) closes to the floor, fills nothing, and hands focus back', async () => {
        const view = render(store => store.addToInventory('oran_berry', 2));
        const returnFocus = vi.fn();
        view.menu.chooseForQuickSlot(1, { returnFocus });
        await view.settle();
        await view.keyOnFocus('Escape');
        expect(view.state()).toBe('closed');
        expect(returnFocus).toHaveBeenCalledTimes(1);
        view.menu.chooseForQuickSlot(1, { returnFocus });
        await view.settle();
        await view.pad(PAD.back);
        expect(view.state()).toBe('closed');
        expect(returnFocus).toHaveBeenCalledTimes(2);
        expect(view.quickSlots.slots().every(slot => slot === null)).toBe(true);
    });

    it('the bag opened the usual way afterwards is the plain bag again', async () => {
        const view = render(store => store.addToInventory('oran_berry', 2));
        view.menu.chooseForQuickSlot(1);
        await view.settle();
        await view.keyOnFocus('Escape');
        view.menu.openFromHud('items');
        await view.settle();
        expect(view.title()).toContain('Items');
        view.stacks()[0].click();
        await view.settle();
        expect(view.state()).toBe('item-action');
        expect(view.quickSlots.slots().every(slot => slot === null)).toBe(true);
    });

    it('an empty bag opens nothing and says so', () => {
        const view = render(() => undefined);
        view.menu.chooseForQuickSlot(0);
        expect(view.state()).toBe('closed');
        expect(view.said()).toBe('The bag is empty');
    });

    it('opens only on the player’s turn, never over a dialog, and never for a slot out of range', async () => {
        const view = render(store => store.addToInventory('oran_berry', 1));
        view.store.setPhase('enemy');
        view.menu.chooseForQuickSlot(0);
        expect(view.state()).toBe('closed');
        view.store.setPhase('player');
        view.menu.chooseForQuickSlot(8);
        expect(view.state()).toBe('closed');

        const covered = render(store => store.addToInventory('oran_berry', 1), { dialogUp: true });
        covered.menu.chooseForQuickSlot(0);
        expect(covered.state()).toBe('closed');
    });
});
