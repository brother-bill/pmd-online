import { describe, expect, it } from 'vitest';
import { LibGamepadButton } from '@singularity/ngx-ui';
import {
    DUNGEON_ACTIONS,
    DUNGEON_ITEM_ACTIONS,
    DUNGEON_MOVE_ACTIONS,
    INPUT_ACTIONS,
} from '../../../../shared/config/input-bindings.config';
import {
    HUD_PAD_ACTIONS,
    hudActionForPadName,
    hudInputLive,
    hudPadActionName,
    hudPadButtons,
} from './hud-pad-actions';

/** The pure half of the HUD's pad routes for its bindings (#6105). */
describe('hud-pad-actions', () => {
    it('routes the moves, the quick slots, the map size and the folds, and nothing routed elsewhere', () => {
        expect(HUD_PAD_ACTIONS).toEqual([
            ...DUNGEON_MOVE_ACTIONS,
            ...DUNGEON_ITEM_ACTIONS,
            INPUT_ACTIONS.DUNGEON_MINIMAP,
            INPUT_ACTIONS.DUNGEON_FOLD_PARTY,
            INPUT_ACTIONS.DUNGEON_FOLD_LOG,
            INPUT_ACTIONS.DUNGEON_FOLD_REQUESTS,
        ]);
        // HUD focus and the map's cursor have the overlay's own routes, the
        // bag the ground menu's, Talk the scene's prompt: never twice.
        for (const routed of [
            INPUT_ACTIONS.DUNGEON_HUD_FOCUS,
            INPUT_ACTIONS.DUNGEON_MAP_WALK,
            INPUT_ACTIONS.DUNGEON_TALK,
            INPUT_ACTIONS.DUNGEON_BAG,
        ]) {
            expect(HUD_PAD_ACTIONS, routed).not.toContain(routed);
        }
        expect(HUD_PAD_ACTIONS.every(action => DUNGEON_ACTIONS.includes(action))).toBe(true);
    });

    it('names each route apart from the binding id, and reads the name back', () => {
        const names = HUD_PAD_ACTIONS.map(hudPadActionName);
        expect(new Set(names).size).toBe(HUD_PAD_ACTIONS.length);
        for (const action of HUD_PAD_ACTIONS) {
            expect(hudPadActionName(action)).not.toBe(action);
            expect(hudActionForPadName(hudPadActionName(action))).toBe(action);
        }
        expect(hudActionForPadName(INPUT_ACTIONS.DUNGEON_MOVE_2)).toBeNull();
        expect(hudActionForPadName(hudPadActionName(INPUT_ACTIONS.DUNGEON_HUD_FOCUS))).toBeNull();
        expect(hudActionForPadName('dhudFocusToggle')).toBeNull();
    });

    it('keeps a bound button, and drops the ones the floor uses itself', () => {
        expect(hudPadButtons([LibGamepadButton.B, LibGamepadButton.L3, LibGamepadButton.R3])).toEqual([
            LibGamepadButton.B,
            LibGamepadButton.L3,
            LibGamepadButton.R3,
        ]);
        // A binding saved before the refusal gives way on a floor.
        expect(hudPadButtons([LibGamepadButton.RT, LibGamepadButton.B, LibGamepadButton.A])).toEqual([LibGamepadButton.B]);
        expect(hudPadButtons([])).toEqual([]);
    });

    it('answers only on a live floor with nothing owning input', () => {
        const live = { dungeonActive: true, dialogOpen: false, groundMenuOpen: false, moveWheelOpen: false, cutscene: false };
        expect(hudInputLive(live)).toBe(true);
        for (const owner of ['dungeonActive', 'dialogOpen', 'groundMenuOpen', 'moveWheelOpen', 'cutscene'] as const) {
            expect(hudInputLive({ ...live, [owner]: owner !== 'dungeonActive' }), owner).toBe(false);
        }
    });
});
