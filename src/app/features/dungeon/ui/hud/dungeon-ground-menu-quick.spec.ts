import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadService, pressActivationKey } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonGroundMenuComponent } from './dungeon-ground-menu.component';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { PARTY_ROSTER } from '../../../multiplayer/services/party-roster';
import { createEntityStats } from '../../lib/turn-system/entity-stats-factory';
import { enNode } from '../../../../../testing/en-pack';
import { fakeGamepadService } from '../../../../../testing/fake-gamepad';
import { bagLimitFor } from '../../../../shared/config/bag-limits.config';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../../core/services/database/database.testing';
import { SaveService } from '../../../../core/services/save/save.service';
import { QUICK_SLOTS_SETTING } from '../../../../shared/lib/quick-slots/quick-slots';
import { QuickSlotsService } from '../../services/quick-slots/quick-slots.service';
import { HudAnnouncerService } from './hud-announcer.service';

/** How many Oran Berries one bag slot holds. */
const ORAN_STACK = bagLimitFor('oran_berry')!;

/**
 * The bottom bar's doors into the ground menu (doc 69 §3 [I] [J], ticket
 * H4). A quick slot opens its stack's action list, the bag's own page
 * (owner report 2026-12-04: it used the item at once), with the default
 * action under the cursor; Back closes to the floor and hands focus to the
 * slot. "Quick slots use instantly" restores the one-press use through the
 * menu's own Use path. Bag / Menu open the menu where they say. Over the
 * REAL run store, so stacks, sticky rules and the refusal line are the
 * store's own.
 *
 * The player's own slots (#6105, doc 69 D13): an item's "Quick slot…" picks
 * its slot (assign, move, remove), and an empty slot opens the bag in a
 * "choose for slot n" mode, by keyboard, pad and pointer, over the REAL
 * slot store saving into a fake profile.
 */

function lookup(key: string): string {
    const node = enNode(key);
    return typeof node === 'string' ? node : key;
}

function snapshot(id: string, species: string, flags: { isPlayer?: boolean; isAlly?: boolean }, x: number) {
    return {
        id, speciesName: species, pokemonId: '0004', isPlayer: flags.isPlayer ?? false,
        isAlly: flags.isAlly ?? false, position: { x, y: 1 }, moves: ['Scratch'], statuses: [],
        heldItem: null, stats: createEntityStats(species, 10),
    } as never;
}

function render(
    fill: (store: InstanceType<typeof DungeonTurnStore>) => void,
    { dialogUp = false, partner = false, instant = false } = {},
) {
    const submitAction = vi.fn();
    const pad = new Subject<{ type: string; action: string }>();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonGroundMenuComponent],
        providers: [
            { provide: DungeonActionService, useValue: { submitAction, cancelBuffered: () => false, stairsHere: () => false } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DialogService, useValue: { hasOpenDialogs: () => dialogUp, handledPadPress: () => false } },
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
            {
                provide: DatabaseService,
                useValue: fakeDatabaseService({
                    profile: [
                        {
                            id: 'main',
                            teamName: 'Rescue Team',
                            money: 0,
                            rankPoints: 0,
                            storyFlags: {},
                            updatedAt: '2026-12-01T00:00:00.000Z',
                        },
                    ],
                }).service,
            },
        ],
    });
    if (instant) TestBed.inject(UiSettingsService).setQuickSlotsInstant(true);
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.setBagCap(16);
    store.syncEntities([
        snapshot('player', 'Charmander', { isPlayer: true }, 1),
        ...(partner ? [snapshot('partner', 'Squirtle', { isAlly: true }, 2)] : []),
    ]);
    store.setPhase('player');
    fill(store);
    const fixture = TestBed.createComponent(DungeonGroundMenuComponent);
    fixture.detectChanges();
    const menu = fixture.componentInstance;
    const host = () => fixture.nativeElement as HTMLElement;
    const internals = menu as unknown as { menuState: () => string; pendingItemKey: () => string };
    const settle = async () => {
        fixture.detectChanges();
        await fixture.whenStable();
        await Promise.resolve();
        fixture.detectChanges();
    };
    const rows = () => [...host().querySelectorAll<HTMLElement>('.lib-game-menu-item')];
    return {
        fixture,
        store,
        menu,
        submitAction,
        settle,
        rows,
        state: () => internals.menuState(),
        pending: () => internals.pendingItemKey(),
        title: () => host().querySelector('.menu-title')?.textContent?.trim(),
        labels: () => rows().map(row => row.textContent?.trim()),
        focused: () => document.activeElement as HTMLElement | null,
        act: (fn: () => void) => {
            fn();
            fixture.detectChanges();
        },
        /**
         * Enter or Space on the focused row by the browser's rule (the row's
         * click), as a player presses it: jsdom synthesizes no click itself.
         */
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
        pad: (action: string) => pad.next({ type: 'down', action }),
        quick: TestBed.inject(QuickSlotsService),
        announced: () => TestBed.inject(HudAnnouncerService).message(),
        click: async (label: string) => {
            const row = rows().find(r => r.textContent?.trim() === label);
            expect(row, label).toBeDefined();
            row!.click();
            await settle();
        },
        cursorLabel: () => rows().find(row => row.classList.contains('active'))?.textContent?.trim(),
        bagRows: () => [...host().querySelectorAll<HTMLElement>('.item-entry')],
    };
}

describe('a quick slot opens its stack’s action list, the bag’s own', () => {
    it('opens on the item with its actions, Use under the cursor and holding focus, and uses nothing yet', async () => {
        const view = render(store => {
            store.addToInventory('iron_thorn', 5);
            store.addToInventory('oran_berry', 2);
        });
        view.menu.activateQuickSlot(1);
        await view.settle();
        expect(view.state()).toBe('item-action');
        expect(view.pending()).toBe('oran_berry');
        expect(view.title()).toBe('Oran Berry');
        expect(view.labels()).toEqual(['Use', 'Give', 'Throw', 'Place', 'Quick slot…']);
        expect(view.focused()).toBe(view.rows()[0]);
        expect(view.rows()[0].classList).toContain('active');
        expect(view.submitAction).not.toHaveBeenCalled();
    });

    it('is the list the bag shows when the player picks the same stack', async () => {
        const fromSlot = render(store => store.addToInventory('oran_berry', 2));
        fromSlot.menu.activateQuickSlot(0);
        await fromSlot.settle();
        const slotLabels = fromSlot.labels();

        const fromBag = render(store => store.addToInventory('oran_berry', 2));
        fromBag.act(() => fromBag.menu.openFromHud('items'));
        await fromBag.settle();
        fromBag.fixture.nativeElement.querySelector('.item-entry').click();
        await fromBag.settle();
        expect(fromBag.state()).toBe('item-action');
        expect(fromBag.labels()).toEqual(slotLabels);
    });

    it('Enter on the focused Use uses it as the bag does: on the leader, solo', async () => {
        const view = render(store => store.addToInventory('oran_berry', 2));
        view.menu.activateQuickSlot(0);
        await view.settle();
        await view.press();
        expect(view.submitAction).toHaveBeenCalledWith({ type: 'useItem', itemKey: 'oran_berry' });
        expect(view.state()).toBe('closed');
    });

    it('Use with a partner along asks “on whom?”, as the bag’s Use does', async () => {
        const view = render(store => store.addToInventory('oran_berry', 2), { partner: true });
        view.menu.activateQuickSlot(0);
        await view.settle();
        await view.press();
        expect(view.state()).toBe('use-target');
        expect(view.submitAction).not.toHaveBeenCalled();
        // Back from the picker is the action list, not the floor.
        await view.keyOnFocus('Escape');
        expect(view.state()).toBe('item-action');
    });

    it('throw-only ammunition opens on Throw, the only thing it does, and A throws it', async () => {
        const view = render(store => store.addToInventory('iron_thorn', 5));
        view.menu.activateQuickSlot(0);
        await view.settle();
        expect(view.labels()).toEqual(['Give', 'Throw', 'Place', 'Quick slot…']);
        expect(view.focused()).toBe(view.rows()[1]);
        view.pad('dungeonGroundMenuConfirm');
        await view.settle();
        expect(view.submitAction).toHaveBeenCalledWith({ type: 'throwItem', itemKey: 'iron_thorn' });
    });

    it('Place puts the stack down underfoot as one action and closes (Discord 2026-12-17)', async () => {
        const view = render(store => store.addToInventory('oran_berry', 2));
        view.menu.activateQuickSlot(0);
        await view.settle();
        view.rows()[view.labels().indexOf('Place')].click();
        await view.settle();
        expect(view.submitAction).toHaveBeenCalledWith({ type: 'placeItem', itemKey: 'oran_berry' });
        expect(view.state()).toBe('closed');
    });

    it('Escape closes to the floor, not the bag, and hands focus back to the slot', async () => {
        const view = render(store => store.addToInventory('oran_berry', 2));
        const returnFocus = vi.fn();
        view.menu.activateQuickSlot(0, { returnFocus });
        await view.settle();
        await view.keyOnFocus('Escape');
        expect(view.state()).toBe('closed');
        expect(returnFocus).toHaveBeenCalledTimes(1);
        expect(view.submitAction).not.toHaveBeenCalled();
    });

    it('B and the backdrop close it the same way; an action never pulls focus back', async () => {
        const view = render(store => store.addToInventory('oran_berry', 3));
        const back = vi.fn();
        view.menu.activateQuickSlot(0, { returnFocus: back });
        await view.settle();
        view.pad('dungeonGroundMenuBack');
        await view.settle();
        expect(view.state()).toBe('closed');
        expect(back).toHaveBeenCalledTimes(1);

        view.menu.activateQuickSlot(0, { returnFocus: back });
        await view.settle();
        view.fixture.nativeElement.querySelector('.ground-menu-backdrop').click();
        await view.settle();
        expect(back).toHaveBeenCalledTimes(2);

        view.menu.activateQuickSlot(0, { returnFocus: back });
        await view.settle();
        await view.press();
        expect(view.submitAction).toHaveBeenCalledTimes(1);
        expect(back).toHaveBeenCalledTimes(2);
    });

    it('the pad A that pressed the slot does not also press Use; the next A does', async () => {
        const view = render(store => store.addToInventory('oran_berry', 2));
        // HUD focus mode: the overlay's A clicks the slot, and the same press
        // then reaches the menu's own A, in one go.
        view.menu.activateQuickSlot(0);
        view.pad('dungeonGroundMenuConfirm');
        await view.settle();
        expect(view.state()).toBe('item-action');
        expect(view.submitAction).not.toHaveBeenCalled();
        view.pad('dungeonGroundMenuConfirm');
        await view.settle();
        expect(view.submitAction).toHaveBeenCalledWith({ type: 'useItem', itemKey: 'oran_berry' });
    });

    it('a stuck stack is refused with the bag’s own reason, and the menu stays shut', () => {
        const view = render(store => {
            store.addToInventory('oran_berry', 1);
            store.makeRandomItemSticky();
        });
        const before = view.store.messages().length;
        view.act(() => view.menu.activateQuickSlot(0));
        expect(view.submitAction).not.toHaveBeenCalled();
        expect(view.state()).toBe('closed');
        expect(view.store.messages().length).toBe(before + 1);
    });

    it('works from an open menu page too, back still closes to the floor, and a bag slot with nothing in it does nothing', async () => {
        const view = render(store => store.addToInventory('oran_berry', 1));
        view.act(() => view.menu.openFromHud('main'));
        view.act(() => view.menu.activateQuickSlot(7));
        expect(view.state()).toBe('main');
        view.menu.activateQuickSlot(0);
        await view.settle();
        expect(view.state()).toBe('item-action');
        await view.keyOnFocus('Escape');
        expect(view.state()).toBe('closed');
    });

    it('opens only on the player’s turn', () => {
        const view = render(store => store.addToInventory('oran_berry', 1));
        view.store.setPhase('enemy');
        view.act(() => view.menu.activateQuickSlot(0));
        expect(view.state()).toBe('closed');
    });

    it('does nothing while a dialog owns input', () => {
        const view = render(store => store.addToInventory('oran_berry', 1), { dialogUp: true });
        view.act(() => view.menu.activateQuickSlot(0));
        expect(view.submitAction).not.toHaveBeenCalled();
        expect(view.state()).toBe('closed');
    });
});

describe('“Quick slots use instantly” on: one press uses, through the menu’s own Use path', () => {
    it('an Oran Berry on a solo leader is used at once, as the bag would', () => {
        const view = render(
            store => {
                store.addToInventory('iron_thorn', 5);
                store.addToInventory('oran_berry', 2);
            },
            { instant: true },
        );
        view.act(() => view.menu.activateQuickSlot(1));
        expect(view.submitAction).toHaveBeenCalledWith({ type: 'useItem', itemKey: 'oran_berry' });
    });

    it('with a partner it still asks “on whom?” first', () => {
        const view = render(store => store.addToInventory('oran_berry', 2), { partner: true, instant: true });
        view.act(() => view.menu.activateQuickSlot(0));
        expect(view.state()).toBe('use-target');
        expect(view.submitAction).not.toHaveBeenCalled();
    });

    it('throw-only ammunition opens the Throw page instead, and throws nothing yet', () => {
        const view = render(store => store.addToInventory('iron_thorn', 5), { instant: true });
        view.act(() => view.menu.activateQuickSlot(0));
        expect(view.state()).toBe('throw');
        expect(view.submitAction).not.toHaveBeenCalled();
    });

    it('a stuck stack is still refused', () => {
        const view = render(
            store => {
                store.addToInventory('oran_berry', 1);
                store.makeRandomItemSticky();
            },
            { instant: true },
        );
        view.act(() => view.menu.activateQuickSlot(0));
        expect(view.submitAction).not.toHaveBeenCalled();
        expect(view.state()).toBe('closed');
    });
});

describe('Bag and Menu open the ground menu where they say', () => {
    it('Bag opens on the bag page; a second press closes it', () => {
        const view = render(store => store.addToInventory('oran_berry', 1));
        view.act(() => view.menu.openFromHud('items'));
        expect(view.state()).toBe('items');
        view.act(() => view.menu.openFromHud('items'));
        expect(view.state()).toBe('closed');
    });

    it('the pad A that pressed Bag does not also pick the first stack', async () => {
        const view = render(store => store.addToInventory('oran_berry', 1));
        view.menu.openFromHud('items');
        view.pad('dungeonGroundMenuConfirm');
        await view.settle();
        expect(view.state()).toBe('items');
    });

    it('Menu opens on the main page', () => {
        const view = render(() => undefined);
        view.act(() => view.menu.openFromHud('main'));
        expect(view.state()).toBe('main');
    });

    it('neither opens over a dialog', () => {
        const view = render(() => undefined, { dialogUp: true });
        view.act(() => view.menu.openFromHud('main'));
        expect(view.state()).toBe('closed');
    });
});

/** Bag → the stack → its action list, the way a player gets there. */
async function openActions(view: ReturnType<typeof render>, stack = 0) {
    view.act(() => view.menu.openFromHud('items'));
    await view.settle();
    view.bagRows()[stack].click();
    await view.settle();
    expect(view.state()).toBe('item-action');
}

const EMPTY_SLOTS = Array.from({ length: 8 }, (_, i) => `Slot ${i + 1}: empty`);

describe('“Quick slot…” puts an item in one of the eight slots (#6105)', () => {
    it('by keyboard: the picker lists the eight slots, and Enter on one fills it, says so and saves it', async () => {
        const view = render(store => store.addToInventory('oran_berry', 2));
        await openActions(view);
        await view.keyOnFocus('End');
        expect(view.focused()?.textContent?.trim()).toBe('Quick slot…');
        await view.press();
        expect(view.state()).toBe('quick-slot');
        expect(view.title()).toBe('Quick slot: Oran Berry');
        expect(view.labels()).toEqual(EMPTY_SLOTS);
        // The cursor starts on the first empty slot, holding focus
        expect(view.focused()).toBe(view.rows()[0]);
        await view.keyOnFocus('ArrowDown');
        await view.keyOnFocus('ArrowDown');
        await view.press('Enter');
        expect(view.quick.slots()[2]).toBe('oran_berry');
        expect(view.announced()).toBe('Oran Berry is in quick slot 3.');
        // The question is answered: back on the item's actions, on Quick slot…
        expect(view.state()).toBe('item-action');
        expect(view.cursorLabel()).toBe('Quick slot…');
        expect(view.submitAction).not.toHaveBeenCalled();
        const profile = await TestBed.inject(SaveService).getProfile();
        expect(profile.settings?.[QUICK_SLOTS_SETTING]).toBe(',,oran_berry,,,,,');
    });

    it('by pad: the cursor starts on the item’s own slot, and choosing another MOVES it there', async () => {
        const view = render(store => {
            store.addToInventory('oran_berry', 2);
            store.addToInventory('iron_thorn', 3);
        });
        await view.quick.assign(0, 'oran_berry');
        await view.quick.assign(1, 'iron_thorn');
        await openActions(view);
        for (let i = 0; i < 4; i++) view.pad('dungeonGroundMenuDown');
        await view.settle();
        expect(view.cursorLabel()).toBe('Quick slot…');
        view.pad('dungeonGroundMenuConfirm');
        await view.settle();
        expect(view.labels()).toEqual([
            '▶Slot 1: Oran Berry',
            'Slot 2: Iron Thorn',
            ...EMPTY_SLOTS.slice(2),
            'Remove from slot 1',
        ]);
        expect(view.cursorLabel()).toBe('▶Slot 1: Oran Berry');
        for (let i = 0; i < 4; i++) view.pad('dungeonGroundMenuDown');
        view.pad('dungeonGroundMenuConfirm');
        await view.settle();
        expect(view.quick.slots()).toEqual([null, 'iron_thorn', null, null, 'oran_berry', null, null, null]);
        expect(view.announced()).toBe('Oran Berry is in quick slot 5.');
    });

    it('by pointer: “Remove from slot n” empties it, and a slot another item held is replaced', async () => {
        const view = render(store => {
            store.addToInventory('oran_berry', 2);
            store.addToInventory('iron_thorn', 3);
        });
        await view.quick.assign(3, 'oran_berry');
        await view.quick.assign(0, 'iron_thorn');
        await openActions(view);
        await view.click('Quick slot…');
        await view.click('Remove from slot 4');
        expect(view.quick.slots()[3]).toBeNull();
        expect(view.announced()).toBe('Oran Berry is out of quick slot 4.');
        expect(view.state()).toBe('item-action');
        await view.click('Quick slot…');
        // No slot now: no Remove row
        expect(view.labels()).not.toContain('Remove from slot 4');
        await view.click('Slot 1: Iron Thorn');
        expect(view.quick.slots()[0]).toBe('oran_berry');
        expect(view.quick.slots()).not.toContain('iron_thorn');
    });

    it('throw-only ammunition can have a slot', async () => {
        const view = render(store => store.addToInventory('iron_thorn', 5));
        await openActions(view);
        await view.click('Quick slot…');
        await view.click('Slot 8: empty');
        expect(view.quick.slots()[7]).toBe('iron_thorn');
    });

    it('Back (Escape, B) from the picker returns to the item’s actions and assigns nothing', async () => {
        const view = render(store => store.addToInventory('oran_berry', 2));
        await openActions(view);
        await view.click('Quick slot…');
        await view.keyOnFocus('Escape');
        expect(view.state()).toBe('item-action');
        await view.click('Quick slot…');
        view.pad('dungeonGroundMenuBack');
        await view.settle();
        expect(view.state()).toBe('item-action');
        expect(view.quick.slots().every(slot => slot === null)).toBe(true);
    });
});

describe('an empty quick slot opens the bag to choose its item (#6105)', () => {
    it('by keyboard: the Items page titled for the slot, and Enter on a stack fills it, closes to the floor and hands focus back', async () => {
        const view = render(store => {
            store.addToInventory('oran_berry', 2);
            store.addToInventory('iron_thorn', 3);
        });
        const returnFocus = vi.fn();
        view.menu.chooseForQuickSlot(2, { returnFocus });
        await view.settle();
        expect(view.state()).toBe('items');
        expect(view.title()).toContain('Choose for quick slot 3');
        expect(view.focused()).toBe(view.bagRows()[0]);
        await view.keyOnFocus('ArrowDown');
        await view.keyOnFocus('Enter');
        expect(view.quick.slots()[2]).toBe('iron_thorn');
        expect(view.state()).toBe('closed');
        expect(view.announced()).toBe('Iron Thorn is in quick slot 3.');
        expect(returnFocus).toHaveBeenCalledTimes(1);
        expect(view.submitAction).not.toHaveBeenCalled();
    });

    it('by pad: the A that pressed the slot picks nothing; the next A picks the cursor’s stack', async () => {
        const view = render(store => {
            store.addToInventory('oran_berry', 2);
            store.addToInventory('iron_thorn', 3);
        });
        view.menu.chooseForQuickSlot(0);
        view.pad('dungeonGroundMenuConfirm');
        await view.settle();
        expect(view.state()).toBe('items');
        expect(view.quick.slots()[0]).toBeNull();
        view.pad('dungeonGroundMenuConfirm');
        await view.settle();
        expect(view.quick.slots()[0]).toBe('oran_berry');
        expect(view.state()).toBe('closed');
    });

    it('by pointer: a click on a stack fills the slot', async () => {
        const view = render(store => store.addToInventory('oran_berry', 2));
        view.menu.chooseForQuickSlot(6);
        await view.settle();
        view.bagRows()[0].click();
        await view.settle();
        expect(view.quick.slots()[6]).toBe('oran_berry');
    });

    it('a stuck stack can be chosen: the slot names the item, and the bag’s rules apply when it is pressed', async () => {
        const view = render(store => {
            store.addToInventory('oran_berry', 1);
            store.makeRandomItemSticky();
        });
        const before = view.store.messages().length;
        view.menu.chooseForQuickSlot(1);
        await view.settle();
        await view.keyOnFocus('Enter');
        expect(view.quick.slots()[1]).toBe('oran_berry');
        expect(view.store.messages().length).toBe(before);
    });

    it('Back (Escape, B, the backdrop) closes to the floor, hands focus back and fills nothing', async () => {
        const view = render(store => store.addToInventory('oran_berry', 2));
        const back = vi.fn();
        view.menu.chooseForQuickSlot(0, { returnFocus: back });
        await view.settle();
        await view.keyOnFocus('Escape');
        expect(view.state()).toBe('closed');
        view.menu.chooseForQuickSlot(0, { returnFocus: back });
        await view.settle();
        view.pad('dungeonGroundMenuBack');
        await view.settle();
        expect(view.state()).toBe('closed');
        view.menu.chooseForQuickSlot(0, { returnFocus: back });
        await view.settle();
        view.fixture.nativeElement.querySelector('.ground-menu-backdrop').click();
        await view.settle();
        expect(back).toHaveBeenCalledTimes(3);
        expect(view.quick.slots()[0]).toBeNull();
    });

    it('the Items page opened afterwards is the plain bag again: a pick opens the stack’s actions', async () => {
        const view = render(store => store.addToInventory('oran_berry', 2));
        view.menu.chooseForQuickSlot(0);
        await view.settle();
        await view.keyOnFocus('Escape');
        await openActions(view);
        expect(view.quick.slots()[0]).toBeNull();
        expect(view.title()).toBe('Oran Berry');
    });

    it('an empty bag opens nothing and says so; nor does a slot that does not exist', () => {
        const view = render(() => undefined);
        view.act(() => view.menu.chooseForQuickSlot(0));
        expect(view.state()).toBe('closed');
        expect(view.announced()).toBe('The bag is empty');
        const full = render(store => store.addToInventory('oran_berry', 1));
        full.act(() => full.menu.chooseForQuickSlot(8));
        expect(full.state()).toBe('closed');
    });

    it('opens only on the player’s turn, and never over a dialog', () => {
        const view = render(store => store.addToInventory('oran_berry', 1));
        view.store.setPhase('enemy');
        view.act(() => view.menu.chooseForQuickSlot(0));
        expect(view.state()).toBe('closed');
        const covered = render(store => store.addToInventory('oran_berry', 1), { dialogUp: true });
        covered.act(() => covered.menu.chooseForQuickSlot(0));
        expect(covered.state()).toBe('closed');
    });
});

describe('the bag marks every item that is in a quick slot (owner playtest 2026-12-10)', () => {
    it('with its slot number in words, in the row’s name too, on the bag and where a slot’s item is chosen', async () => {
        const view = render(store => {
            store.addToInventory('oran_berry', 2);
            store.addToInventory('iron_thorn', 3);
            store.addToInventory('pecha_berry', 1);
        });
        await view.quick.assign(4, 'iron_thorn');
        view.act(() => view.menu.openFromHud('items'));
        await view.settle();
        const mark = (row: HTMLElement) => row.querySelector('.quick-mark')?.textContent?.trim() ?? null;
        const [oran, thorn, pecha] = view.bagRows();
        expect(mark(thorn)).toBe('Slot 5');
        // Words on a chip, never color alone; the name says it for a screen reader
        expect(thorn.querySelector('.quick-mark')!.getAttribute('aria-hidden')).toBe('true');
        // On the bag row (doc 85 §4), after the row's own markers, before the count
        expect(thorn.querySelector('app-bag-row .marks .quick-mark')).not.toBeNull();
        expect(thorn.getAttribute('aria-label')).toBe('Iron Thorn, 3, in quick slot 5, 99 a stack');
        expect(mark(oran)).toBeNull();
        expect(oran.getAttribute('aria-label')).toBe(`Oran Berry, 2, ${ORAN_STACK} a stack`);
        expect(mark(pecha)).toBeNull();
        // Bag again closes it
        view.act(() => view.menu.openFromHud('items'));
        expect(view.state()).toBe('closed');
        // Choosing for an empty slot: the same list, the same mark
        view.menu.chooseForQuickSlot(0);
        await view.settle();
        expect(view.title()).toContain('Choose for quick slot 1');
        expect(mark(view.bagRows()[1])).toBe('Slot 5');
        expect(view.bagRows()[1].getAttribute('aria-label')).toBe('Iron Thorn, 3, in quick slot 5, 99 a stack');
        // Moving it to slot 1 moves the mark
        view.bagRows()[1].click();
        await view.settle();
        view.act(() => view.menu.openFromHud('items'));
        await view.settle();
        expect(mark(view.bagRows()[1])).toBe('Slot 1');
    });
});
