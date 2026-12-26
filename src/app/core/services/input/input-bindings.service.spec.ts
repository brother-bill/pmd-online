import { TestBed } from '@angular/core/testing';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import {
    CAMP_3D_CAMERA_ACTIONS,
    CAMP_3D_TURN_ACTIONS,
    DEFAULT_INPUT_BINDINGS,
    DIALOG_PAGE_ACTIONS,
    DIALOG_TAB_ACTIONS,
    HOME_3D_CAMERA_ACTIONS,
    HOME_EDITOR_ACTIONS,
    INPUT_ACTIONS,
    INPUT_ACTION_GROUPS,
    PAD_STICK,
    PLOT_ACTIONS,
    WALK_ACTIONS,
    findBindingConflict,
} from '../../../shared/config/input-bindings.config';
import { INPUT_BINDINGS_STORAGE_KEY, InputBindingsService, upgradeStoredBindings } from './input-bindings.service';

const STORAGE_KEY = 'pmd:input-bindings';

/**
 * The store the home editor (and the plot scene) read instead of naming a
 * key. Before it existed there was nowhere for a remap to LIVE, which is why
 * "the editor ignores my custom bindings" had no fix at the call site.
 *
 * A fresh injector is a page load: it re-reads localStorage in its
 * constructor, so "the remap survives a reload" is testable without a
 * browser (the `UiSettingsService` spec's pattern).
 */
function freshService(): InputBindingsService {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    return TestBed.inject(InputBindingsService);
}

function keydown(key: string, options: KeyboardEventInit = {}): KeyboardEvent {
    return new KeyboardEvent('keydown', { key, ...options });
}

describe('InputBindingsService', () => {
    beforeEach(() => localStorage.removeItem(STORAGE_KEY));
    afterEach(() => localStorage.removeItem(STORAGE_KEY));

    it('resolves the shipped keys and buttons out of the box', () => {
        const bindings = freshService();
        expect(bindings.actionFor(keydown('ArrowUp'), HOME_EDITOR_ACTIONS)).toBe(
            INPUT_ACTIONS.HOME_UP,
        );
        expect(bindings.actionFor(keydown('Enter'), HOME_EDITOR_ACTIONS)).toBe(
            INPUT_ACTIONS.HOME_CONFIRM,
        );
        expect(bindings.buttonsFor(INPUT_ACTIONS.HOME_CONFIRM)).toEqual([LibGamepadButton.A]);
        expect(bindings.customized()).toBe(false);
    });

    it('uses J for the home view on a fresh device, leaving V to emotes', () => {
        const bindings = freshService();
        expect(bindings.keysFor(INPUT_ACTIONS.HOME_VIEW_3D)).toEqual(['j']);
        expect(bindings.actionFor(keydown('j'), PLOT_ACTIONS)).toBe(INPUT_ACTIONS.HOME_VIEW_3D);
        expect(bindings.actionFor(keydown('v'), PLOT_ACTIONS)).toBeNull();
        expect(bindings.actionForButton(LibGamepadButton.L3, PLOT_ACTIONS)).toBe(INPUT_ACTIONS.HOME_VIEW_3D);
    });

    it('preserves a custom home view key across reloads and resets to J', () => {
        freshService().setBinding(INPUT_ACTIONS.HOME_VIEW_3D, { keys: ['k'] });
        const bindings = freshService();
        expect(bindings.actionFor(keydown('k'), PLOT_ACTIONS)).toBe(INPUT_ACTIONS.HOME_VIEW_3D);
        expect(bindings.actionFor(keydown('j'), PLOT_ACTIONS)).toBeNull();
        expect(bindings.buttonsFor(INPUT_ACTIONS.HOME_VIEW_3D)).toEqual([LibGamepadButton.L3]);
        bindings.reset(INPUT_ACTIONS.HOME_VIEW_3D);
        expect(freshService().keysFor(INPUT_ACTIONS.HOME_VIEW_3D)).toEqual(['j']);
    });

    it('turns the camp camera on comma and full stop and a right-stick flick, free of every walked-camp route (B3D-10)', () => {
        const bindings = freshService();
        expect(bindings.actionFor(keydown(','), CAMP_3D_CAMERA_ACTIONS)).toBe(INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT);
        expect(bindings.actionFor(keydown('.'), CAMP_3D_CAMERA_ACTIONS)).toBe(INPUT_ACTIONS.CAMP_CAMERA_TURN_RIGHT);
        expect(bindings.buttonsFor(INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT)).toEqual([PAD_STICK.RIGHT_LEFT]);
        expect(bindings.buttonsFor(INPUT_ACTIONS.CAMP_CAMERA_TURN_RIGHT)).toEqual([PAD_STICK.RIGHT_RIGHT]);
        // The flicks sit past every button of the standard mapping (META is 16).
        for (const flick of Object.values(PAD_STICK)) expect(flick).toBeGreaterThan(LibGamepadButton.META);
        // The camp's 3D camera is live beside the plot's verbs and the walk:
        // no key or pad route of theirs is a turn's, and a remap is checked
        // against all of them.
        expect(INPUT_ACTION_GROUPS.find(group => group.id === 'camp3d')?.actions).toEqual([
            ...CAMP_3D_CAMERA_ACTIONS, INPUT_ACTIONS.CAMP_HUD_FOCUS, ...PLOT_ACTIONS, ...WALK_ACTIONS,
        ]);
        for (const action of [...CAMP_3D_CAMERA_ACTIONS, INPUT_ACTIONS.CAMP_HUD_FOCUS]) {
            for (const key of DEFAULT_INPUT_BINDINGS[action].keys) {
                expect(bindings.actionFor(keydown(key), [...PLOT_ACTIONS, ...WALK_ACTIONS]), `${action}: ${key}`).toBeNull();
                expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, action, { key })).toBeNull();
            }
            for (const button of DEFAULT_INPUT_BINDINGS[action].buttons) {
                expect(bindings.actionForButton(button, [...PLOT_ACTIONS, ...WALK_ACTIONS]), `${action}: ${button}`).toBeNull();
                expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, action, { button })).toBeNull();
            }
        }
        // A remap survives a reload, and Reset puts the flick back.
        bindings.setBinding(INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT, { keys: ['['], buttons: [LibGamepadButton.DPAD_LEFT] });
        const reloaded = freshService();
        expect(reloaded.actionFor(keydown('['), CAMP_3D_CAMERA_ACTIONS)).toBe(INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT);
        reloaded.reset(INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT);
        expect(freshService().buttonsFor(INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT)).toEqual([PAD_STICK.RIGHT_LEFT]);
    });

    it('takes the 2D camp and house to the notice\'s buttons on F6 and the right stick pushed up (ticket 5258)', () => {
        const bindings = freshService();
        expect(bindings.actionFor(keydown('F6'), [INPUT_ACTIONS.CAMP_HUD_FOCUS])).toBe(INPUT_ACTIONS.CAMP_HUD_FOCUS);
        expect(bindings.buttonsFor(INPUT_ACTIONS.CAMP_HUD_FOCUS)).toEqual([PAD_STICK.RIGHT_UP]);
        // Tab is never a game binding: it is the browser's, and moves focus.
        for (const action of Object.values(INPUT_ACTIONS)) {
            expect(DEFAULT_INPUT_BINDINGS[action].keys.map(key => key.toLowerCase()), action).not.toContain('tab');
        }
    });

    it("checks the camp's turns against the docked editor's keys, which ship clear of them (doc 77 §2.2)", () => {
        const bindings = freshService();
        // Once the yard is edited over the 3D camp, the turns are live beside
        // the docked editor, its 3D camera and its pane tabs and pages.
        const home3d = INPUT_ACTION_GROUPS.find(group => group.id === 'home3d')!;
        const docked = [...HOME_3D_CAMERA_ACTIONS, ...HOME_EDITOR_ACTIONS, ...DIALOG_TAB_ACTIONS, ...DIALOG_PAGE_ACTIONS];
        expect(home3d.actions).toEqual([...docked, ...CAMP_3D_TURN_ACTIONS]);
        // Their rows stay the camp's; the docked editor's section notes them.
        expect(home3d.listedBelow).toEqual(CAMP_3D_TURN_ACTIONS);
        // No editor action ships on comma, full stop or the right stick.
        for (const action of CAMP_3D_TURN_ACTIONS) {
            const { keys, buttons } = DEFAULT_INPUT_BINDINGS[action];
            expect(keys.length + buttons.length, action).toBeGreaterThan(0);
            for (const key of keys) {
                expect(bindings.actionFor(keydown(key), docked), `${action}: ${key}`).toBeNull();
                expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, action, { key })).toBeNull();
            }
            for (const button of buttons) {
                expect(bindings.actionForButton(button, docked), `${action}: ${button}`).toBeNull();
                expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, action, { button })).toBeNull();
            }
        }
        for (const action of docked) {
            for (const key of DEFAULT_INPUT_BINDINGS[action].keys) expect([',', '.'], action).not.toContain(key);
            for (const flick of Object.values(PAD_STICK)) expect(DEFAULT_INPUT_BINDINGS[action].buttons, action).not.toContain(flick);
        }
        // So a remap of either side onto the other's route is refused, by name.
        expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, INPUT_ACTIONS.HOME_ROTATE, { key: ',' }))
            .toEqual({ action: INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT, group: 'home3d' });
        expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, INPUT_ACTIONS.HOME_FREE, { button: PAD_STICK.RIGHT_RIGHT }))
            .toEqual({ action: INPUT_ACTIONS.CAMP_CAMERA_TURN_RIGHT, group: 'home3d' });
        expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT, { key: 'r' }))
            .toEqual({ action: INPUT_ACTIONS.HOME_ROTATE, group: 'home3d' });
        expect(findBindingConflict(DEFAULT_INPUT_BINDINGS, INPUT_ACTIONS.CAMP_CAMERA_TURN_RIGHT, { button: LibGamepadButton.A }))
            .toEqual({ action: INPUT_ACTIONS.HOME_CONFIRM, group: 'home3d' });
    });

    it('normalizes however the key was written', () => {
        const bindings = freshService();
        bindings.setBinding(INPUT_ACTIONS.HOME_ROTATE, { keys: ['K', 'Shift+J', ' '] });
        expect(bindings.keysFor(INPUT_ACTIONS.HOME_ROTATE)).toEqual(['k', 'shift+j', 'space']);
        expect(bindings.actionFor(keydown('K'), HOME_EDITOR_ACTIONS)).toBe(
            INPUT_ACTIONS.HOME_ROTATE,
        );
        expect(bindings.actionFor(keydown(' '), HOME_EDITOR_ACTIONS)).toBe(
            INPUT_ACTIONS.HOME_ROTATE,
        );
    });

    it('drops the default once the player has taken the key', () => {
        const bindings = freshService();
        bindings.setBinding(INPUT_ACTIONS.HOME_ROTATE, { keys: ['k'] });
        expect(bindings.actionFor(keydown('r'), HOME_EDITOR_ACTIONS)).toBeNull();
        expect(bindings.customized()).toBe(true);
    });

    it('prefers the modified binding, and lets an incidental Shift through', () => {
        const bindings = freshService();
        // Shift+R is its own action once a player binds it; R alone is still
        // the other one.
        bindings.setBinding(INPUT_ACTIONS.HOME_UNDO, { keys: ['shift+r'] });
        expect(bindings.actionFor(keydown('R', { shiftKey: true }), HOME_EDITOR_ACTIONS)).toBe(
            INPUT_ACTIONS.HOME_UNDO,
        );
        expect(bindings.actionFor(keydown('r'), HOME_EDITOR_ACTIONS)).toBe(
            INPUT_ACTIONS.HOME_ROTATE,
        );
        // Nothing claims Shift+ArrowUp, so the cursor still moves — a player
        // holding Shift to run does not lose the d-pad's twin.
        expect(
            bindings.actionFor(keydown('ArrowUp', { shiftKey: true }), HOME_EDITOR_ACTIONS),
        ).toBe(INPUT_ACTIONS.HOME_UP);
    });

    it('never steals a ctrl/meta chord from the browser', () => {
        const bindings = freshService();
        // Ctrl+R is a reload, not a rotate; Cmd+ArrowUp is not a cursor move.
        expect(bindings.actionFor(keydown('r', { ctrlKey: true }), HOME_EDITOR_ACTIONS)).toBeNull();
        expect(
            bindings.actionFor(keydown('ArrowUp', { metaKey: true }), HOME_EDITOR_ACTIONS),
        ).toBeNull();
    });

    it('remaps pad buttons too, by index and never by guess', () => {
        const bindings = freshService();
        bindings.setBinding(INPUT_ACTIONS.HOME_CONFIRM, { buttons: [LibGamepadButton.B] });
        expect(bindings.actionForButton(LibGamepadButton.B, HOME_EDITOR_ACTIONS)).toBe(
            INPUT_ACTIONS.HOME_CONFIRM,
        );
        // The keys are untouched by a button-only patch.
        expect(bindings.keysFor(INPUT_ACTIONS.HOME_CONFIRM)).toEqual(['enter']);
    });

    it('survives a reload, and stores only what changed', () => {
        freshService().setBinding(INPUT_ACTIONS.HOME_CONFIRM, { keys: ['z'] });

        const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
        expect(Object.keys(stored.actions)).toEqual([INPUT_ACTIONS.HOME_CONFIRM]);

        const reloaded = freshService();
        expect(reloaded.keysFor(INPUT_ACTIONS.HOME_CONFIRM)).toEqual(['z']);
        expect(reloaded.actionFor(keydown('z'), HOME_EDITOR_ACTIONS)).toBe(
            INPUT_ACTIONS.HOME_CONFIRM,
        );
        // Everything else is still the shipped binding.
        expect(reloaded.keysFor(INPUT_ACTIONS.HOME_ROTATE)).toEqual(['r']);
    });

    it('keeps the defaults when storage is corrupt or hand-edited', () => {
        localStorage.setItem(STORAGE_KEY, '{not json');
        expect(freshService().keysFor(INPUT_ACTIONS.HOME_CONFIRM)).toEqual(['enter']);

        localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify({
                v: 1,
                actions: {
                    'home.confirm': { keys: [7, 'Z'], buttons: ['A'] },
                    'not.an.action': { keys: ['q'] },
                },
            }),
        );
        const bindings = freshService();
        // Neither field parsed WHOLE, so both fall back to the shipped
        // binding — a garbled blob must never leave "place" unreachable.
        expect(bindings.keysFor(INPUT_ACTIONS.HOME_CONFIRM)).toEqual(['enter']);
        expect(bindings.buttonsFor(INPUT_ACTIONS.HOME_CONFIRM)).toEqual([LibGamepadButton.A]);
    });

    it('keeps a deliberate unbind, which is not the same as a broken one', () => {
        const bindings = freshService();
        bindings.setBinding(INPUT_ACTIONS.HOME_UNDO, { keys: [] });
        expect(bindings.keysFor(INPUT_ACTIONS.HOME_UNDO)).toEqual([]);
        expect(bindings.actionFor(keydown('Backspace'), HOME_EDITOR_ACTIONS)).toBeNull();
        expect(freshService().keysFor(INPUT_ACTIONS.HOME_UNDO)).toEqual([]);
    });

    it('resets one action or all of them', () => {
        const bindings = freshService();
        bindings.setBinding(INPUT_ACTIONS.HOME_ROTATE, { keys: ['k'] });
        bindings.setBinding(INPUT_ACTIONS.HOME_UNDO, { keys: ['u'] });

        bindings.reset(INPUT_ACTIONS.HOME_ROTATE);
        expect(bindings.keysFor(INPUT_ACTIONS.HOME_ROTATE)).toEqual(['r']);
        expect(bindings.keysFor(INPUT_ACTIONS.HOME_UNDO)).toEqual(['u']);

        bindings.reset();
        expect(bindings.customized()).toBe(false);
        expect(freshService().customized()).toBe(false);
    });
});

describe('InputBindingsService — on LibGamepadBindingsService (audit LIB-04)', () => {
    beforeEach(() => localStorage.removeItem(STORAGE_KEY));
    afterEach(() => localStorage.removeItem(STORAGE_KEY));

    it('keeps the key every saved remap is under', () => {
        expect(INPUT_BINDINGS_STORAGE_KEY).toBe(STORAGE_KEY);
    });

    it("reads a remap saved in pmd-online's own shape before the move, and saves it back in the lib's", () => {
        localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify({
                v: 1,
                actions: {
                    'home.confirm': { keys: ['Z'], buttons: [LibGamepadButton.B] },
                    'home.undo': { keys: [], buttons: [LibGamepadButton.LT] },
                },
            }),
        );
        const bindings = freshService();
        expect(bindings.keysFor(INPUT_ACTIONS.HOME_CONFIRM)).toEqual(['z']);
        expect(bindings.buttonsFor(INPUT_ACTIONS.HOME_CONFIRM)).toEqual([LibGamepadButton.B]);
        // A deliberate unbind survives the move.
        expect(bindings.keysFor(INPUT_ACTIONS.HOME_UNDO)).toEqual([]);
        expect(bindings.buttonsFor(INPUT_ACTIONS.HOME_UNDO)).toEqual([LibGamepadButton.LT]);

        bindings.setBinding(INPUT_ACTIONS.HOME_ROTATE, { keys: ['k'] });
        const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
        expect(stored.v).toBe(1);
        expect(stored.actions['home.confirm']).toEqual({
            keyboard: ['z'],
            gamepad: { buttons: [LibGamepadButton.B], stick: [] },
        });
        // Only the side that differs from the shipped binding is kept.
        expect(stored.actions['home.rotate']).toEqual({ keyboard: ['k'] });

        const reloaded = freshService();
        expect(reloaded.keysFor(INPUT_ACTIONS.HOME_CONFIRM)).toEqual(['z']);
        expect(reloaded.keysFor(INPUT_ACTIONS.HOME_UNDO)).toEqual([]);
        expect(reloaded.keysFor(INPUT_ACTIONS.HOME_ROTATE)).toEqual(['k']);
    });

    it('upgradeStoredBindings: the old shape to the new, keys normalized, the new shape left as it is', () => {
        expect(JSON.parse(upgradeStoredBindings(JSON.stringify({ v: 1, actions: { a: { keys: ['Shift+P', ' '], buttons: [3] } } })))).toEqual({
            v: 1,
            actions: { a: { keyboard: ['shift+p', 'space'], gamepad: { buttons: [3], stick: [] } } },
        });
        expect(JSON.parse(upgradeStoredBindings(JSON.stringify({ v: 1, actions: { a: { buttons: [3] } } })))).toEqual({
            v: 1,
            actions: { a: { gamepad: { buttons: [3], stick: [] } } },
        });
        const current = { v: 1, actions: { a: { keyboard: ['k'], gamepad: { buttons: [1], stick: [] } } } };
        expect(JSON.parse(upgradeStoredBindings(JSON.stringify(current)))).toEqual(current);
        expect(upgradeStoredBindings('{not json')).toBe('{not json');
    });

    it('a remap never pushes its keys into a same-named LibGamepadService action', () => {
        const bindings = freshService();
        const gamepad = TestBed.inject(LibGamepadService);
        // The Colosseum HUD's registration: pad buttons only, its keys are read in its own listener.
        gamepad.registerAction(INPUT_ACTIONS.HOME_CONFIRM, { gamepad: { buttons: [LibGamepadButton.A] } });
        bindings.setBinding(INPUT_ACTIONS.HOME_CONFIRM, { keys: ['k'], buttons: [LibGamepadButton.Y] });
        bindings.reset();
        expect(gamepad.bindings().get(INPUT_ACTIONS.HOME_CONFIRM)).toEqual({ gamepad: { buttons: [LibGamepadButton.A] } });
    });

    it('hands an untouched action the shipped binding itself', () => {
        const bindings = freshService();
        bindings.setBinding(INPUT_ACTIONS.HOME_ROTATE, { keys: ['k'] });
        expect(bindings.binding(INPUT_ACTIONS.HOME_CONFIRM)).toBe(DEFAULT_INPUT_BINDINGS[INPUT_ACTIONS.HOME_CONFIRM]);
    });
});
