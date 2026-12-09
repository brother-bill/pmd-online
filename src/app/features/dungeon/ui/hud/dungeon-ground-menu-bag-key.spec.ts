import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonGroundMenuComponent } from './dungeon-ground-menu.component';
import { HudAnnouncerService } from './hud-announcer.service';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { PARTY_ROSTER } from '../../../multiplayer/services/party-roster';
import { createEntityStats } from '../../lib/turn-system/entity-stats-factory';
import {
    DEFAULT_INPUT_BINDINGS,
    DUNGEON_ACTIONS,
    DUNGEON_MENU_ACTIONS,
    INPUT_ACTIONS,
    INPUT_ACTION_GROUPS,
    findBindingConflict,
} from '../../../../shared/config/input-bindings.config';
import { enNode } from '../../../../../testing/en-pack';
import { fakeGamepadService } from '../../../../../testing/fake-gamepad';

/**
 * The bag key (`dhud.bag`, I by default, #6105): the bottom bar's Bag button
 * from the keyboard, so Items, scroll, Use, target is no longer the only way
 * into the bag. Pressed on a floor it opens the bag with the main page under
 * it; pressed again, from any page, it closes the menu. An empty bag opens
 * nothing and says so. A text field keeps its i, and a remap moves the key.
 * Over the REAL run store and the REAL bindings service, so the stacks are
 * the store's and the key is whatever the player bound.
 */

function lookup(key: string): string {
    const node = enNode(key);
    return typeof node === 'string' ? node : key;
}

function snapshot(id: string, species: string, x: number) {
    return {
        id, speciesName: species, pokemonId: '0004', isPlayer: true,
        isAlly: false, position: { x, y: 1 }, moves: ['Scratch'], statuses: [],
        heldItem: null, stats: createEntityStats(species, 10),
    } as never;
}

function render(fill: (store: InstanceType<typeof DungeonTurnStore>) => void = () => undefined) {
    const pad = new Subject<{ type: string; action: string }>();
    const gamepad = fakeGamepadService({ buttonEvents: pad });
    const dialogs = { up: false };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonGroundMenuComponent],
        providers: [
            { provide: DungeonActionService, useValue: { submitAction: vi.fn(), cancelBuffered: () => false, stairsHere: () => false } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DialogService, useValue: { hasOpenDialogs: () => dialogs.up } },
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
            { provide: LibGamepadService, useValue: gamepad },
        ],
    });
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.setBagCap(16);
    store.syncEntities([snapshot('player', 'Charmander', 1)]);
    store.setPhase('player');
    fill(store);
    const fixture = TestBed.createComponent(DungeonGroundMenuComponent);
    fixture.detectChanges();
    const internals = fixture.componentInstance as unknown as { menuState: () => string };
    const settle = async () => {
        fixture.detectChanges();
        await fixture.whenStable();
        await Promise.resolve();
        fixture.detectChanges();
    };
    return {
        store,
        gamepad,
        dialogs,
        settle,
        bindings: TestBed.inject(InputBindingsService),
        announcer: TestBed.inject(HudAnnouncerService),
        state: () => internals.menuState(),
        /** A key where the browser sends it: the focused element, bubbling to the document. */
        key: async (key: string, init: KeyboardEventInit = {}) => {
            const target = (document.activeElement as HTMLElement | null) ?? document.body;
            const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
            target.dispatchEvent(event);
            await settle();
            return event;
        },
        pad: async (action: string) => {
            pad.next({ type: 'down', action });
            await settle();
        },
    };
}

afterEach(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    document.querySelectorAll('[data-bag-key-spec]').forEach(el => el.remove());
});

describe('the bag key opens the bag directly (#6105)', () => {
    it('I on a floor opens the bag over the main page, and I again closes the menu', async () => {
        const view = render(store => store.addToInventory('oran_berry', 2));
        const press = await view.key('i');
        expect(view.state()).toBe('items');
        expect(press.defaultPrevented).toBe(true);
        await view.key('i');
        expect(view.state()).toBe('closed');
    });

    it('Back from the bag it opened lands on the main page, where Escape would', async () => {
        const view = render(store => store.addToInventory('oran_berry', 2));
        await view.key('i');
        await view.key('Escape');
        expect(view.state()).toBe('main');
    });

    it('closes the menu from any page it is on', async () => {
        const view = render(store => store.addToInventory('oran_berry', 2));
        await view.key('Escape');
        expect(view.state()).toBe('main');
        await view.key('i');
        expect(view.state()).toBe('closed');
    });

    it('with an empty bag opens nothing, and says the bag is empty', async () => {
        const view = render();
        await view.key('i');
        expect(view.state()).toBe('closed');
        expect(view.announcer.message()).toBe('The bag is empty');
        // The menu itself still opens on its own key, and the bag key closes it.
        await view.key('Escape');
        expect(view.state()).toBe('main');
        await view.key('i');
        expect(view.state()).toBe('closed');
    });

    it('an i typed in a text field stays an i', async () => {
        const view = render(store => store.addToInventory('oran_berry', 2));
        const field = document.createElement('input');
        field.type = 'text';
        field.setAttribute('data-bag-key-spec', '');
        document.body.appendChild(field);
        field.focus();
        const press = await view.key('i');
        expect(view.state()).toBe('closed');
        expect(press.defaultPrevented).toBe(false);
    });

    it('is not live while a dialog, the move wheel, a cutscene or HUD focus mode owns input', async () => {
        const view = render(store => store.addToInventory('oran_berry', 2));
        view.dialogs.up = true;
        await view.key('i');
        expect(view.state()).toBe('closed');
        view.dialogs.up = false;
        for (const [hold, release] of [
            [() => view.store.setMoveWheelOpen(true), () => view.store.setMoveWheelOpen(false)],
            [() => view.store.setCutsceneActive(true), () => view.store.setCutsceneActive(false)],
            [() => view.store.setHudFocusActive(true), () => view.store.setHudFocusActive(false)],
        ] as const) {
            hold();
            await view.key('i');
            expect(view.state()).toBe('closed');
            release();
        }
        await view.key('i');
        expect(view.state()).toBe('items');
    });

    it('a held I opens the bag once, not open-shut-open', async () => {
        const view = render(store => store.addToInventory('oran_berry', 2));
        await view.key('i');
        await view.key('i', { repeat: true });
        expect(view.state()).toBe('items');
    });

    it('follows a remap: the new key opens the bag, and I does nothing', async () => {
        const view = render(store => store.addToInventory('oran_berry', 2));
        view.bindings.setBinding(INPUT_ACTIONS.DUNGEON_BAG, { keys: ['k'] });
        await view.key('i');
        expect(view.state()).toBe('closed');
        await view.key('k');
        expect(view.state()).toBe('items');
        await view.key('k');
        expect(view.state()).toBe('closed');
    });

    it('ships with no pad button, and a bound one is registered live and works', async () => {
        const view = render(store => store.addToInventory('oran_berry', 2));
        const registered = () =>
            view.gamepad.registerAction.mock.calls.filter(([name]) => name === 'dungeonGroundMenuBag').at(-1)?.[1];
        expect(registered()).toEqual({ gamepad: { buttons: [] } });
        view.bindings.setBinding(INPUT_ACTIONS.DUNGEON_BAG, { buttons: [LibGamepadButton.RB] });
        await view.settle();
        expect(registered()).toEqual({ gamepad: { buttons: [LibGamepadButton.RB] } });
        await view.pad('dungeonGroundMenuBag');
        expect(view.state()).toBe('items');
        await view.pad('dungeonGroundMenuBag');
        expect(view.state()).toBe('closed');
    });
});

describe('the bag key’s binding', () => {
    it('is I, no button, in the dungeon group but outside the HUD overlay’s matcher', () => {
        expect(DEFAULT_INPUT_BINDINGS[INPUT_ACTIONS.DUNGEON_BAG]).toEqual({ keys: ['i'], buttons: [] });
        expect(DUNGEON_MENU_ACTIONS).toEqual([INPUT_ACTIONS.DUNGEON_BAG]);
        expect(DUNGEON_ACTIONS).not.toContain(INPUT_ACTIONS.DUNGEON_BAG);
        expect(INPUT_ACTION_GROUPS.find(group => group.id === 'dungeon')?.actions).toContain(INPUT_ACTIONS.DUNGEON_BAG);
    });

    it('ships with I free in the dungeon and everywhere', () => {
        expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, INPUT_ACTIONS.DUNGEON_BAG, { key: 'i' })).toBeNull();
        expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, INPUT_ACTIONS.ISSUE_REPORT, { key: 'i' })).toEqual({
            action: INPUT_ACTIONS.DUNGEON_BAG,
            group: 'dungeon',
        });
    });
});
