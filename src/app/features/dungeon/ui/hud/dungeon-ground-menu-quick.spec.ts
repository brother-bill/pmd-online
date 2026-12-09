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

/**
 * The bottom bar's doors into the ground menu (doc 69 §3 [I] [J], ticket
 * H4). A quick slot opens its stack's action list, the bag's own page
 * (owner report 2026-12-04: it used the item at once), with the default
 * action under the cursor; Back closes to the floor and hands focus to the
 * slot. "Quick slots use instantly" restores the one-press use through the
 * menu's own Use path. Bag / Menu open the menu where they say. Over the
 * REAL run store, so stacks, sticky rules and the refusal line are the
 * store's own.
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
        expect(view.labels()).toEqual(['Use', 'Give', 'Throw', 'Quick slot…']);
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
        expect(view.labels()).toEqual(['Give', 'Throw', 'Quick slot…']);
        expect(view.focused()).toBe(view.rows()[1]);
        view.pad('dungeonGroundMenuConfirm');
        await view.settle();
        expect(view.submitAction).toHaveBeenCalledWith({ type: 'throwItem', itemKey: 'iron_thorn' });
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

    it('works from an open menu page too, back still closes to the floor, and an empty slot does nothing', async () => {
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
