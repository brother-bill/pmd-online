import { TestBed } from '@angular/core/testing';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import {
    CAFE_PLAN_ACTIONS,
    CAMP_3D_CAMERA_ACTIONS,
    DEFAULT_INPUT_BINDINGS,
    FIXED_ACTIONS,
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
        expect(bindings.actionFor(keydown('ArrowUp'), CAFE_PLAN_ACTIONS)).toBe(
            INPUT_ACTIONS.HOME_UP,
        );
        expect(bindings.actionFor(keydown('Enter'), CAFE_PLAN_ACTIONS)).toBe(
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
            ...CAMP_3D_CAMERA_ACTIONS, INPUT_ACTIONS.CAMP_HUD_FOCUS, INPUT_ACTIONS.HOME_EDITOR, ...PLOT_ACTIONS, ...WALK_ACTIONS,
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

    it('normalizes however the key was written', () => {
        const bindings = freshService();
        bindings.setBinding(INPUT_ACTIONS.HOME_ROTATE, { keys: ['K', 'Shift+J', ' '] });
        expect(bindings.keysFor(INPUT_ACTIONS.HOME_ROTATE)).toEqual(['k', 'shift+j', 'space']);
        expect(bindings.actionFor(keydown('K'), CAFE_PLAN_ACTIONS)).toBe(
            INPUT_ACTIONS.HOME_ROTATE,
        );
        expect(bindings.actionFor(keydown(' '), CAFE_PLAN_ACTIONS)).toBe(
            INPUT_ACTIONS.HOME_ROTATE,
        );
    });

    it('drops the default once the player has taken the key', () => {
        const bindings = freshService();
        bindings.setBinding(INPUT_ACTIONS.HOME_ROTATE, { keys: ['k'] });
        expect(bindings.actionFor(keydown('r'), CAFE_PLAN_ACTIONS)).toBeNull();
        expect(bindings.customized()).toBe(true);
    });

    it('prefers the modified binding, and lets an incidental Shift through', () => {
        const bindings = freshService();
        // Shift+R is its own action once a player binds it; R alone is still
        // the other one.
        bindings.setBinding(INPUT_ACTIONS.HOME_BACK, { keys: ['shift+r'] });
        expect(bindings.actionFor(keydown('R', { shiftKey: true }), CAFE_PLAN_ACTIONS)).toBe(
            INPUT_ACTIONS.HOME_BACK,
        );
        expect(bindings.actionFor(keydown('r'), CAFE_PLAN_ACTIONS)).toBe(
            INPUT_ACTIONS.HOME_ROTATE,
        );
        // Nothing claims Shift+ArrowUp, so the cursor still moves — a player
        // holding Shift to run does not lose the d-pad's twin.
        expect(
            bindings.actionFor(keydown('ArrowUp', { shiftKey: true }), CAFE_PLAN_ACTIONS),
        ).toBe(INPUT_ACTIONS.HOME_UP);
    });

    it('never steals a ctrl/meta chord from the browser', () => {
        const bindings = freshService();
        // Ctrl+R is a reload, not a rotate; Cmd+ArrowUp is not a cursor move.
        expect(bindings.actionFor(keydown('r', { ctrlKey: true }), CAFE_PLAN_ACTIONS)).toBeNull();
        expect(
            bindings.actionFor(keydown('ArrowUp', { metaKey: true }), CAFE_PLAN_ACTIONS),
        ).toBeNull();
    });

    it('remaps pad buttons too, by index and never by guess', () => {
        const bindings = freshService();
        bindings.setBinding(INPUT_ACTIONS.HOME_ROTATE, { buttons: [LibGamepadButton.L3] });
        expect(bindings.actionForButton(LibGamepadButton.L3, CAFE_PLAN_ACTIONS)).toBe(
            INPUT_ACTIONS.HOME_ROTATE,
        );
        // The keys are untouched by a button-only patch.
        expect(bindings.keysFor(INPUT_ACTIONS.HOME_ROTATE)).toEqual(['r']);
    });

    it('survives a reload, and stores only what changed', () => {
        freshService().setBinding(INPUT_ACTIONS.HOME_BACK, { keys: ['z'] });

        const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
        expect(Object.keys(stored.actions)).toEqual([INPUT_ACTIONS.HOME_BACK]);

        const reloaded = freshService();
        expect(reloaded.keysFor(INPUT_ACTIONS.HOME_BACK)).toEqual(['z']);
        expect(reloaded.actionFor(keydown('z'), CAFE_PLAN_ACTIONS)).toBe(
            INPUT_ACTIONS.HOME_BACK,
        );
        // Everything else is still the shipped binding.
        expect(reloaded.keysFor(INPUT_ACTIONS.HOME_ROTATE)).toEqual(['r']);
    });

    it('keeps the defaults when storage is corrupt or hand-edited', () => {
        localStorage.setItem(STORAGE_KEY, '{not json');
        expect(freshService().keysFor(INPUT_ACTIONS.HOME_BACK)).toEqual(['escape']);

        localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify({
                v: 1,
                actions: {
                    'home.back': { keys: [7, 'Z'], buttons: ['A'] },
                    'not.an.action': { keys: ['q'] },
                },
            }),
        );
        const bindings = freshService();
        // Neither field parsed WHOLE, so both fall back to the shipped
        // binding — a garbled blob must never leave "back" unreachable.
        expect(bindings.keysFor(INPUT_ACTIONS.HOME_BACK)).toEqual(['escape']);
        expect(bindings.buttonsFor(INPUT_ACTIONS.HOME_BACK)).toEqual([LibGamepadButton.B]);
    });

    it('keeps a deliberate unbind, which is not the same as a broken one', () => {
        const bindings = freshService();
        bindings.setBinding(INPUT_ACTIONS.HOME_BACK, { keys: [] });
        expect(bindings.keysFor(INPUT_ACTIONS.HOME_BACK)).toEqual([]);
        expect(bindings.actionFor(keydown('Escape'), CAFE_PLAN_ACTIONS)).toBeNull();
        expect(freshService().keysFor(INPUT_ACTIONS.HOME_BACK)).toEqual([]);
    });

    it('never changes an action nobody can change, whatever was saved for it while it had a row', () => {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, actions: {
            'home.up': { keys: ['w'], buttons: [LibGamepadButton.Y] },
            'home.confirm': { keys: [], buttons: [] },
            'home.undo': { keys: ['u'] },
        } }));
        const bindings = freshService();
        bindings.setBinding(INPUT_ACTIONS.HOME_LEFT, { keys: ['a'] });
        for (const action of FIXED_ACTIONS) expect(bindings.binding(action), action).toBe(DEFAULT_INPUT_BINDINGS[action]);
        // Their keys are kept from everything live beside them.
        expect(findBindingConflict(bindings.bindings(), INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT, { key: 'ArrowLeft' }))
            .toEqual({ action: INPUT_ACTIONS.HOME_LEFT, group: 'camp3d' });
        expect(findBindingConflict(bindings.bindings(), INPUT_ACTIONS.HOME_ROTATE, { key: 'Enter' }))
            .toEqual({ action: INPUT_ACTIONS.HOME_CONFIRM, group: 'cafePlan' });
    });

    it('resets one action or all of them', () => {
        const bindings = freshService();
        bindings.setBinding(INPUT_ACTIONS.HOME_ROTATE, { keys: ['k'] });
        bindings.setBinding(INPUT_ACTIONS.HOME_BACK, { keys: ['u'] });

        bindings.reset(INPUT_ACTIONS.HOME_ROTATE);
        expect(bindings.keysFor(INPUT_ACTIONS.HOME_ROTATE)).toEqual(['r']);
        expect(bindings.keysFor(INPUT_ACTIONS.HOME_BACK)).toEqual(['u']);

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
                    'home.back': { keys: ['Z'], buttons: [LibGamepadButton.L3] },
                    'home.residents': { keys: [], buttons: [LibGamepadButton.LT] },
                },
            }),
        );
        const bindings = freshService();
        expect(bindings.keysFor(INPUT_ACTIONS.HOME_BACK)).toEqual(['z']);
        expect(bindings.buttonsFor(INPUT_ACTIONS.HOME_BACK)).toEqual([LibGamepadButton.L3]);
        // A deliberate unbind survives the move.
        expect(bindings.keysFor(INPUT_ACTIONS.HOME_RESIDENTS)).toEqual([]);
        expect(bindings.buttonsFor(INPUT_ACTIONS.HOME_RESIDENTS)).toEqual([LibGamepadButton.LT]);

        bindings.setBinding(INPUT_ACTIONS.HOME_ROTATE, { keys: ['k'] });
        const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
        expect(stored.v).toBe(1);
        expect(stored.actions['home.back']).toEqual({
            keyboard: ['z'],
            gamepad: { buttons: [LibGamepadButton.L3], stick: [] },
        });
        // Only the side that differs from the shipped binding is kept.
        expect(stored.actions['home.rotate']).toEqual({ keyboard: ['k'] });

        const reloaded = freshService();
        expect(reloaded.keysFor(INPUT_ACTIONS.HOME_BACK)).toEqual(['z']);
        expect(reloaded.keysFor(INPUT_ACTIONS.HOME_RESIDENTS)).toEqual([]);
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
        gamepad.registerAction(INPUT_ACTIONS.HOME_BACK, { gamepad: { buttons: [LibGamepadButton.A] } });
        bindings.setBinding(INPUT_ACTIONS.HOME_BACK, { keys: ['k'], buttons: [LibGamepadButton.Y] });
        bindings.reset();
        expect(gamepad.bindings().get(INPUT_ACTIONS.HOME_BACK)).toEqual({ gamepad: { buttons: [LibGamepadButton.A] } });
    });

    it('hands an untouched action the shipped binding itself', () => {
        const bindings = freshService();
        bindings.setBinding(INPUT_ACTIONS.HOME_ROTATE, { keys: ['k'] });
        expect(bindings.binding(INPUT_ACTIONS.HOME_CONFIRM)).toBe(DEFAULT_INPUT_BINDINGS[INPUT_ACTIONS.HOME_CONFIRM]);
    });
});
