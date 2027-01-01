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
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { createEntityStats } from '../../lib/turn-system/entity-stats-factory';
import { enNode } from '../../../../../testing/en-pack';
import { fakeGamepadService, type FakeGamepadService } from '../../../../../testing/fake-gamepad';
import { holdPadButton } from '../../../../../testing/hold-pad-button';
import { HudAnnouncerService } from './hud-announcer.service';

/**
 * The bag key (`dhud.bag`, I by default; #6105), over the REAL run store,
 * bindings service and en.json. On a floor with the menu shut it does what
 * the bottom bar's Bag button does (the bag, the main page under it); with
 * the menu open, on any page, it closes it; with an empty bag it opens
 * nothing and says so. It never answers while something else owns input,
 * nor off a field taking typed text, and it follows a remap, key and pad
 * button alike. The binding itself is the Controls dialog spec's.
 */

function lookup(key: string): string {
    const node = enNode(key);
    return typeof node === 'string' ? node : key;
}

const BAG_PAD = 'dungeonGroundMenuBag';

function render({ items = ['oran_berry', 'escape_orb'], realPad = false }: { items?: string[]; realPad?: boolean } = {}) {
    const pad = new Subject<{ type: string; action: string }>();
    const dialogOpen = { value: false };
    const gamepad: FakeGamepadService = fakeGamepadService({ buttonEvents: pad });
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonGroundMenuComponent],
        providers: [
            { provide: DungeonActionService, useValue: { submitAction: vi.fn(), cancelBuffered: () => false, stairsHere: () => false } },
            { provide: SceneService, useValue: { getCurrentScene: () => null } },
            { provide: DialogService, useValue: { hasOpenDialogs: () => dialogOpen.value, handledPadPress: () => false } },
            { provide: DungeonRunService, useValue: { isActive: () => false } },
            { provide: TranslationService, useValue: { instant: (key: string) => lookup(key) } },
            ...(realPad ? [] : [{ provide: LibGamepadService, useValue: gamepad }]),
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
    for (const itemKey of items) expect(store.addToInventory(itemKey, 1)).toBe(true);
    const announce = vi.spyOn(TestBed.inject(HudAnnouncerService), 'announce');
    const bindings = TestBed.inject(InputBindingsService);

    const fixture = TestBed.createComponent(DungeonGroundMenuComponent);
    fixture.detectChanges();
    const menu = fixture.componentInstance as unknown as { menuState(): string };
    function key(key: string, init: KeyboardEventInit = {}, target: EventTarget = document) {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
        target.dispatchEvent(event);
        fixture.detectChanges();
        return event;
    }
    function padPress(action: string) {
        pad.next({ type: 'down', action });
        fixture.detectChanges();
    }
    return { fixture, store, announce, bindings, gamepad, dialogOpen, state: () => menu.menuState(), key, padPress };
}

// localStorage (where a remap is saved) is reset per test by worker-state.setup.ts.
afterEach(() => document.querySelectorAll('[data-spec-field]').forEach(el => el.remove()));

describe('ground menu — the bag key (dhud.bag, #6105)', () => {
    it('I on a floor opens the bag, with the main page under it', () => {
        const view = render();
        const press = view.key('i');
        expect(view.state()).toBe('items');
        expect(press.defaultPrevented).toBe(true);
        // Back lands where Escape would have opened the menu, then the floor
        view.key('Escape');
        expect(view.state()).toBe('main');
        view.key('Escape');
        expect(view.state()).toBe('closed');
    });

    it('B opens the bag too and closes it again, and held B is one press (Discord QoL request 2026-12-18)', () => {
        const view = render();
        expect(view.bindings.keysFor(INPUT_ACTIONS.DUNGEON_BAG)).toEqual(['i', 'b']);
        const press = view.key('b');
        expect(view.state()).toBe('items');
        expect(press.defaultPrevented).toBe(true);
        // A held B (the old run key) repeats: the repeats are not presses
        view.key('b', { repeat: true });
        expect(view.state()).toBe('items');
        view.key('b');
        expect(view.state()).toBe('closed');
    });

    it('I again closes the menu, from the bag or any other page', () => {
        const view = render();
        view.key('i');
        expect(view.state()).toBe('items');
        view.key('i');
        expect(view.state()).toBe('closed');
        // Opened on its main page by Escape: I closes that too
        view.key('Escape');
        expect(view.state()).toBe('main');
        view.key('i');
        expect(view.state()).toBe('closed');
    });

    it("I on a list page's focused row closes the menu, though the listbox reads letters as typeahead", () => {
        const view = render();
        view.key('Escape');
        expect(view.state()).toBe('main');
        const host = view.fixture.nativeElement as HTMLElement;
        const row = host.querySelector<HTMLElement>('[role="listbox"] [role="option"]');
        expect(row).not.toBeNull();
        // Pressed where a player's I lands: on the row, whose listbox stops a letter's propagation
        const press = view.key('i', {}, row!);
        expect(view.state()).toBe('closed');
        expect(press.defaultPrevented).toBe(true);
    });

    it('I with an empty bag opens nothing, and says the bag is empty', () => {
        const view = render({ items: [] });
        view.key('i');
        expect(view.state()).toBe('closed');
        expect(view.announce).toHaveBeenLastCalledWith('The bag is empty');
    });

    it('an i typed in a text field stays an i', () => {
        const view = render();
        const field = document.createElement('input');
        field.type = 'text';
        field.setAttribute('data-spec-field', '');
        document.body.appendChild(field);
        field.focus();
        const press = view.key('i', {}, field);
        expect(view.state()).toBe('closed');
        expect(press.defaultPrevented).toBe(false);
        // Nor does it close an open menu from there
        view.key('i');
        expect(view.state()).toBe('items');
        view.key('i', {}, field);
        expect(view.state()).toBe('items');
    });

    it('stands down while a dialog, the move wheel, a cutscene or HUD focus mode owns input', () => {
        const view = render();
        view.dialogOpen.value = true;
        view.key('i');
        expect(view.state()).toBe('closed');
        view.dialogOpen.value = false;

        view.store.setMoveWheelOpen(true);
        view.key('i');
        expect(view.state()).toBe('closed');
        view.store.setMoveWheelOpen(false);

        view.store.setCutsceneActive(true);
        view.key('i');
        expect(view.state()).toBe('closed');
        view.store.setCutsceneActive(false);

        view.store.setHudFocusActive(true);
        view.key('i');
        expect(view.state()).toBe('closed');
        view.store.setHudFocusActive(false);

        // A held key's repeats are not presses
        view.key('i', { repeat: true });
        expect(view.state()).toBe('closed');

        view.key('i');
        expect(view.state()).toBe('items');
    });

    it('follows a remap: the new key works and I does not', () => {
        const view = render();
        view.bindings.setBinding(INPUT_ACTIONS.DUNGEON_BAG, { keys: ['k'] });
        view.fixture.detectChanges();
        view.key('i');
        expect(view.state()).toBe('closed');
        view.key('k');
        expect(view.state()).toBe('items');
        view.key('k');
        expect(view.state()).toBe('closed');
    });

    it('takes A once a press, so a held A does not go on through the page it opened', () => {
        const confirm = render().gamepad.registerAction.mock.calls.find(([action]) => action === 'dungeonGroundMenuConfirm')?.[1];
        expect(confirm).toEqual({ gamepad: { buttons: [LibGamepadButton.A] }, repeat: false });
    });

    it('registers the bound pad buttons, none by default, and a remap re-registers them live', () => {
        const view = render();
        const registered = () =>
            view.gamepad.registerAction.mock.calls.filter(([action]) => action === BAG_PAD).at(-1)?.[1];
        expect(registered()).toEqual({ gamepad: { buttons: [] }, repeat: false });

        view.bindings.setBinding(INPUT_ACTIONS.DUNGEON_BAG, { buttons: [LibGamepadButton.L3] });
        view.fixture.detectChanges();
        TestBed.tick();
        expect(registered()).toEqual({ gamepad: { buttons: [LibGamepadButton.L3] }, repeat: false });

        // The bound button opens and closes the bag like the key
        view.padPress(BAG_PAD);
        expect(view.state()).toBe('items');
        view.padPress(BAG_PAD);
        expect(view.state()).toBe('closed');
    });
});

/** Discord 2026-12-24: a turn queue that never ended, and a menu that would not open over it. */
describe('ground menu — a round that is held up', () => {
    it('stays shut in an ordinary enemy phase, and opens once the round is held', () => {
        const view = render();
        view.store.setPhase('world');
        view.key('Escape');
        view.key('i');
        expect(view.state()).toBe('closed');

        view.store.setRoundHeld(true);
        view.key('Escape');
        expect(view.state()).toBe('main');
        view.key('Escape');
        view.key('i');
        expect(view.state()).toBe('items');
    });

    it('never over a cutscene, a dialog, or for a leader who is down', () => {
        const view = render();
        view.store.setPhase('world');
        view.store.setRoundHeld(true);
        view.dialogOpen.value = true;
        view.key('Escape');
        expect(view.state()).toBe('closed');
        view.dialogOpen.value = false;

        view.store.setCutsceneActive(true);
        view.key('Escape');
        expect(view.state()).toBe('closed');
        view.store.setCutsceneActive(false);

        const [leader] = view.store.entities();
        view.store.syncEntities([{ ...leader, stats: { ...leader.stats, hp: 0 } }]);
        view.key('Escape');
        expect(view.state()).toBe('closed');
    });
});

describe('ground menu: a held menu button or key is one press', () => {
    it.each([['START', LibGamepadButton.START], ['X', LibGamepadButton.X]])('the pad\'s %s opens the menu and leaves it open', (_name, button) => {
        const view = render({ realPad: true });
        const states = new Set<string>();
        holdPadButton(TestBed.inject(LibGamepadService), button, () => states.add(view.state()));
        expect([...states]).toEqual(['main']);
        holdPadButton(TestBed.inject(LibGamepadService), button);
        expect(view.state()).toBe('closed');
    });

    it('a pad button bound to the bag opens it and leaves it open', () => {
        const view = render({ realPad: true });
        view.bindings.setBinding(INPUT_ACTIONS.DUNGEON_BAG, { buttons: [LibGamepadButton.L3] });
        view.fixture.detectChanges();
        TestBed.tick();
        const states = new Set<string>();
        holdPadButton(TestBed.inject(LibGamepadService), LibGamepadButton.L3, () => states.add(view.state()));
        expect([...states]).toEqual(['items']);
    });

    it('Escape opens the menu and leaves it open, and the next Escape closes it for good', () => {
        const view = render();
        view.key('Escape');
        for (let i = 0; i < 4; i++) {
            expect(view.key('Escape', { repeat: true }).defaultPrevented).toBe(true);
            expect(view.state()).toBe('main');
        }
        view.key('Escape');
        for (let i = 0; i < 4; i++) {
            view.key('Escape', { repeat: true });
            expect(view.state()).toBe('closed');
        }
    });
});
