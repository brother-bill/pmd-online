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
import type { MoveSlotSnapshot } from '../../lib/turn-system';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { PARTY_ROSTER } from '../../../multiplayer/services/party-roster';
import { createEntityStats } from '../../lib/turn-system/entity-stats-factory';
import { enNode } from '../../../../../testing/en-pack';
import { fakeGamepadService } from '../../../../../testing/fake-gamepad';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../../core/services/database/database.testing';
import { HudAnnouncerService } from './hud-announcer.service';

/**
 * "Restore ‹move›'s PP" (#6373 part 1, owner 2026-12-12): the bag's PP
 * items listed from the MOVE's side, so a dry move is a press or two from
 * being topped up and nothing is spent without one.
 *
 * Over the REAL run store, so the stacks, the sticky rule and the log lines
 * are the store's own, and through the English pack, so the rows read as a
 * player reads them. Reached two ways: a dry row on the Moves page (Back
 * returns to it) and `offerMoveRestore` from the HUD (Back closes to the
 * floor and hands focus back).
 */

function lookup(key: string): string {
    const node = enNode(key);
    return typeof node === 'string' ? node : key;
}

const DRY_EMBER: MoveSlotSnapshot = { name: 'Ember', currentPp: 0, maxPp: 25 };

function snapshot(
    id: string,
    species: string,
    flags: { isPlayer?: boolean; isAlly?: boolean },
    x: number,
    moveSlots: MoveSlotSnapshot[],
) {
    return {
        id, speciesName: species, pokemonId: '0004', isPlayer: flags.isPlayer ?? false,
        isAlly: flags.isAlly ?? false, position: { x, y: 1 }, moves: moveSlots.map(slot => slot.name),
        moveSlots, statuses: [], heldItem: null, stats: createEntityStats(species, 10),
    } as never;
}

function render(
    fill: (store: InstanceType<typeof DungeonTurnStore>) => void,
    {
        dialogUp = false,
        slots = [{ name: 'Scratch', currentPp: 30, maxPp: 35 }, DRY_EMBER] as MoveSlotSnapshot[],
        partnerSlots = null as MoveSlotSnapshot[] | null,
    } = {},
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
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.setBagCap(16);
    store.syncEntities([
        snapshot('player', 'Charmander', { isPlayer: true }, 1, slots),
        ...(partnerSlots ? [snapshot('partner', 'Squirtle', { isAlly: true }, 2, partnerSlots)] : []),
    ]);
    store.setPhase('player');
    fill(store);
    const fixture = TestBed.createComponent(DungeonGroundMenuComponent);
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
    const view = {
        fixture,
        store,
        menu,
        submitAction,
        settle,
        rows,
        state: () => internals.menuState(),
        title: () => host().querySelector('.menu-title')?.textContent?.trim(),
        labels: () => rows().map(row => row.textContent?.trim()),
        cursorLabel: () => rows().find(row => row.classList.contains('active'))?.textContent?.trim(),
        focused: () => document.activeElement as HTMLElement | null,
        announced: () => TestBed.inject(HudAnnouncerService).message(),
        lastMessage: () => view.store.messages().at(-1),
        pad: async (action: string) => {
            pad.next({ type: 'down', action });
            await settle();
        },
        /** Enter or Space on the focused row by the browser's rule (the row's click). */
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
        click: async (label: string) => {
            const row = rows().find(r => r.textContent?.trim().startsWith(label));
            expect(row, label).toBeDefined();
            row!.click();
            await settle();
        },
        /** Menu → Moves, the cursor on `move`. */
        openMoves: async (move = 'Ember') => {
            menu.openFromHud('main');
            await settle();
            await view.click('Moves');
            const at = rows().findIndex(row => row.textContent?.trim().startsWith(move));
            for (let i = 0; i < at; i++) await view.keyOnFocus('ArrowDown');
            expect(view.cursorLabel()?.startsWith(move)).toBe(true);
        },
    };
    return view;
}

/** Leppa, Elixir and Max Elixir in the bag, put in the WRONG order on purpose. */
function threeDrinks(store: InstanceType<typeof DungeonTurnStore>): void {
    store.addToInventory('max_elixir', 1);
    store.addToInventory('elixir', 2);
    store.addToInventory('oran_berry', 1);
    store.addToInventory('leppa_berry', 3);
}

describe('the Moves page: a dry move opens “Restore ‹move›’s PP”', () => {
    it('a dry row is not disabled, and its name says it can be restored', async () => {
        const view = render(threeDrinks);
        await view.openMoves();
        const ember = view.rows()[1];
        expect(ember.getAttribute('aria-disabled')).not.toBe('true');
        expect(ember.getAttribute('aria-label')).toBe('Ember, Fire, Special, power 40, 0 of 25 PP, no PP, choose to restore');
        expect(ember.querySelector('app-move-row .state.alert')!.textContent!.trim()).toBe('No PP');
        // A row with PP left has no state
        expect(view.rows()[0].getAttribute('aria-label')).toBe('Scratch, Normal, Physical, power 40, 30 of 35 PP');
        expect(view.rows()[0].querySelector('app-move-row .state')).toBeNull();
    });

    it('choosing it lists the PP items, Leppa Berry before Elixir and Max Elixir last, the cursor on the Leppa Berry', async () => {
        const view = render(threeDrinks);
        await view.openMoves();
        await view.press();
        expect(view.state()).toBe('restore-pp');
        expect(view.title()).toBe('Restore Ember’s PP');
        expect(view.labels()).toEqual([
            'Leppa Berryx3, +10 PP',
            'Elixirx2, +10 PP',
            'Max Elixirx1, every move',
        ]);
        expect(view.rows()[0].getAttribute('aria-label')).toBe('Leppa Berry, 3 in the bag, restores 10 PP');
        expect(view.rows()[2].getAttribute('aria-label')).toBe(
            'Max Elixir, 1 in the bag, restores the PP of every move',
        );
        expect(view.cursorLabel()).toBe('Leppa Berryx3, +10 PP');
        expect(view.focused()).toBe(view.rows()[0]);
        expect(view.submitAction).not.toHaveBeenCalled();
    });

    it('Back returns to the Moves page, the cursor on the dry move, and spends nothing', async () => {
        const view = render(threeDrinks);
        await view.openMoves();
        await view.press();
        await view.keyOnFocus('Escape');
        expect(view.state()).toBe('moves');
        expect(view.cursorLabel()?.startsWith('Ember')).toBe(true);

        await view.press();
        expect(view.state()).toBe('restore-pp');
        await view.pad('dungeonGroundMenuBack');
        expect(view.state()).toBe('moves');
        expect(view.submitAction).not.toHaveBeenCalled();
    });

    it('Enter on a row uses that item on the move, and closes the menu', async () => {
        const view = render(threeDrinks);
        await view.openMoves();
        await view.press();
        await view.press();
        expect(view.submitAction).toHaveBeenCalledWith({
            type: 'useItem', itemKey: 'leppa_berry', targetMove: 'Ember',
        });
        expect(view.state()).toBe('closed');
    });

    it('Space and a click do the same', async () => {
        const bySpace = render(threeDrinks);
        await bySpace.openMoves();
        await bySpace.press();
        await bySpace.keyOnFocus('ArrowDown');
        await bySpace.press(' ');
        expect(bySpace.submitAction).toHaveBeenCalledWith({
            type: 'useItem', itemKey: 'elixir', targetMove: 'Ember',
        });

        const byClick = render(threeDrinks);
        await byClick.openMoves();
        await byClick.press();
        await byClick.click('Elixir');
        expect(byClick.submitAction).toHaveBeenCalledWith({
            type: 'useItem', itemKey: 'elixir', targetMove: 'Ember',
        });
    });

    it('the pad walks the page and A confirms; Max Elixir goes without a move', async () => {
        const view = render(threeDrinks);
        await view.openMoves();
        await view.pad('dungeonGroundMenuConfirm');
        expect(view.state()).toBe('restore-pp');
        await view.pad('dungeonGroundMenuDown');
        await view.pad('dungeonGroundMenuDown');
        expect(view.cursorLabel()).toBe('Max Elixirx1, every move');
        await view.pad('dungeonGroundMenuConfirm');
        expect(view.submitAction).toHaveBeenCalledWith({ type: 'useItem', itemKey: 'max_elixir' });
        expect(view.state()).toBe('closed');
    });

    it('a pile that is only stuck is listed, refused with the bag’s reason, and costs no turn', async () => {
        const view = render(store => {
            store.addToInventory('leppa_berry', 2);
            store.makeRandomItemSticky();
            store.addToInventory('elixir', 1);
        });
        await view.openMoves();
        await view.press();
        expect(view.labels()).toEqual(['Leppa Berryx2, stuck', 'Elixirx1, +10 PP']);
        const stuck = view.rows()[0];
        expect(stuck.getAttribute('aria-disabled')).toBe('true');
        expect(stuck.getAttribute('aria-label')).toBe('Leppa Berry, 2 in the bag, stuck to the bag');
        // The cursor opens on the first item that can be spent
        expect(view.cursorLabel()).toBe('Elixirx1, +10 PP');

        stuck.click();
        await view.settle();
        expect(view.submitAction).not.toHaveBeenCalled();
        expect(view.state()).toBe('restore-pp');
        expect(view.lastMessage()).toMatchObject({
            key: 'story.bag.sticky.blocked',
            params: { item: 'Leppa Berry' },
        });
    });

    it('with no PP item in the bag it opens nothing, says so, and costs no turn', async () => {
        const view = render(store => store.addToInventory('oran_berry', 1));
        await view.openMoves();
        await view.press();
        expect(view.state()).toBe('moves');
        expect(view.announced()).toBe('No item in your bag restores PP.');
        expect(view.lastMessage()).toMatchObject({ key: 'story.bag.restore-pp.none' });
        expect(view.submitAction).not.toHaveBeenCalled();
    });

    it('a sealed or locked move with no PP stays refused', async () => {
        const view = render(threeDrinks, {
            slots: [
                { name: 'Scratch', currentPp: 0, maxPp: 35, sealed: true },
                { name: 'Ember', currentPp: 0, maxPp: 25, lockedBy: 'taunt' },
            ],
        });
        await view.openMoves('Scratch');
        expect(view.rows()[0].getAttribute('aria-disabled')).toBe('true');
        expect(view.rows()[1].getAttribute('aria-disabled')).toBe('true');
        await view.pad('dungeonGroundMenuConfirm');
        expect(view.state()).toBe('moves');
        expect(view.submitAction).not.toHaveBeenCalled();
    });
});

describe('offerMoveRestore: the page opened from the HUD', () => {
    it('opens on the page itself, the cursor on the first single-move item', async () => {
        const view = render(threeDrinks);
        // True when the page opened: the HUD keeps focus mode on the card when not.
        expect(view.menu.offerMoveRestore('Ember')).toBe(true);
        await view.settle();
        expect(view.state()).toBe('restore-pp');
        expect(view.title()).toBe('Restore Ember’s PP');
        expect(view.cursorLabel()).toBe('Leppa Berryx3, +10 PP');
        expect(view.focused()).toBe(view.rows()[0]);
    });

    it('Back closes to the floor, not to a menu the player never saw, and hands focus back', async () => {
        const view = render(threeDrinks);
        const returnFocus = vi.fn();
        view.menu.offerMoveRestore('Ember', { returnFocus });
        await view.settle();
        await view.keyOnFocus('Escape');
        expect(view.state()).toBe('closed');
        expect(returnFocus).toHaveBeenCalledTimes(1);

        view.menu.offerMoveRestore('Ember', { returnFocus });
        await view.settle();
        await view.keyOnFocus('Backspace');
        expect(returnFocus).toHaveBeenCalledTimes(2);

        view.menu.offerMoveRestore('Ember', { returnFocus });
        await view.settle();
        await view.pad('dungeonGroundMenuBack');
        expect(returnFocus).toHaveBeenCalledTimes(3);

        view.menu.offerMoveRestore('Ember', { returnFocus });
        await view.settle();
        (view.fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.ground-menu-backdrop')!.click();
        await view.settle();
        expect(view.state()).toBe('closed');
        expect(returnFocus).toHaveBeenCalledTimes(4);
        expect(view.submitAction).not.toHaveBeenCalled();
    });

    it('the pad A that opened it does not also spend the item; the next A does', async () => {
        const view = render(threeDrinks);
        const returnFocus = vi.fn();
        view.menu.offerMoveRestore('Ember', { returnFocus });
        await view.pad('dungeonGroundMenuConfirm');
        expect(view.submitAction).not.toHaveBeenCalled();
        await view.pad('dungeonGroundMenuConfirm');
        expect(view.submitAction).toHaveBeenCalledWith({
            type: 'useItem', itemKey: 'leppa_berry', targetMove: 'Ember',
        });
        // Using the item is not backing out: focus is not pulled back
        expect(returnFocus).not.toHaveBeenCalled();
    });

    it('with no PP item in the bag the menu stays shut, says so, and costs no turn', () => {
        const view = render(store => store.addToInventory('oran_berry', 1));
        const before = view.store.messages().length;
        expect(view.menu.offerMoveRestore('Ember')).toBe(false);
        view.fixture.detectChanges();
        expect(view.state()).toBe('closed');
        expect(view.announced()).toBe('No item in your bag restores PP.');
        expect(view.store.messages().length).toBe(before + 1);
        expect(view.lastMessage()).toMatchObject({ key: 'story.bag.restore-pp.none' });
        expect(view.submitAction).not.toHaveBeenCalled();
    });

    it('a full move opens nothing either, and says the PP is already full', () => {
        const view = render(threeDrinks, { slots: [{ name: 'Scratch', currentPp: 35, maxPp: 35 }, DRY_EMBER] });
        view.menu.offerMoveRestore('Scratch');
        expect(view.state()).toBe('closed');
        expect(view.lastMessage()).toMatchObject({
            key: 'story.bag.target.refused',
            params: { name: 'Scratch', reason: { key: 'story.bag.target.pp-full' } },
        });
    });

    it('opens only on the player’s turn, never over a dialog, and not for a move the leader lacks', () => {
        const offTurn = render(threeDrinks);
        offTurn.store.setPhase('enemy');
        expect(offTurn.menu.offerMoveRestore('Ember')).toBe(false);
        expect(offTurn.state()).toBe('closed');

        const covered = render(threeDrinks, { dialogUp: true });
        covered.menu.offerMoveRestore('Ember');
        expect(covered.state()).toBe('closed');

        const unknown = render(threeDrinks);
        unknown.menu.offerMoveRestore('Surf');
        expect(unknown.state()).toBe('closed');
        expect(unknown.submitAction).not.toHaveBeenCalled();
    });
});

describe('cursor defaults on the bag’s paths (#6373 option B)', () => {
    it('“Restore which move?” opens on the emptiest move', async () => {
        const view = render(store => store.addToInventory('elixir', 1), {
            slots: [
                { name: 'Scratch', currentPp: 30, maxPp: 35 },
                { name: 'Ember', currentPp: 3, maxPp: 25 },
                { name: 'Smokescreen', currentPp: 10, maxPp: 20 },
            ],
        });
        view.menu.activateQuickSlot(0);
        await view.settle();
        await view.press();
        expect(view.state()).toBe('restore-move');
        expect(view.cursorLabel()?.startsWith('Ember')).toBe(true);
        await view.press();
        expect(view.submitAction).toHaveBeenCalledWith({
            type: 'useItem', itemKey: 'elixir', targetMove: 'Ember',
        });
    });

    it('a PP item asks “on whom?” with the cursor on the member whose emptiest move is the emptiest', async () => {
        const view = render(store => store.addToInventory('max_elixir', 1), {
            slots: [{ name: 'Scratch', currentPp: 20, maxPp: 35 }],
            partnerSlots: [
                { name: 'Tackle', currentPp: 35, maxPp: 35 },
                { name: 'Water Gun', currentPp: 2, maxPp: 25 },
            ],
        });
        view.menu.activateQuickSlot(0);
        await view.settle();
        await view.press();
        expect(view.state()).toBe('use-target');
        expect(view.cursorLabel()?.startsWith('Squirtle')).toBe(true);
    });

    it('every other item keeps the leader on row 0', async () => {
        const view = render(store => store.addToInventory('oran_berry', 1), {
            slots: [{ name: 'Scratch', currentPp: 20, maxPp: 35 }],
            partnerSlots: [{ name: 'Water Gun', currentPp: 0, maxPp: 25 }],
        });
        view.menu.activateQuickSlot(0);
        await view.settle();
        await view.press();
        expect(view.state()).toBe('use-target');
        expect(view.cursorLabel()?.startsWith('Charmander')).toBe(true);
    });
});
