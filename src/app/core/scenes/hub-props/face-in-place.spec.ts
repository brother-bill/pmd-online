import { describe, expect, it } from 'vitest';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { faceInPlaceRoutes } from './face-in-place';
import { FACE_IN_PLACE_BUTTON, FACE_IN_PLACE_KEYS } from '../../../shared/config/dungeon-grid/dungeon.config';
import {
    CAMP_3D_CAMERA_ACTIONS,
    DEFAULT_INPUT_BINDINGS,
    INPUT_ACTIONS,
    PLOT_ACTIONS,
    type InputAction,
} from '../../../shared/config/input-bindings.config';

/** What the shipped bindings give these actions. */
function shipped(actions: readonly InputAction[]) {
    return {
        keys: actions.flatMap(action => DEFAULT_INPUT_BINDINGS[action].keys),
        buttons: actions.flatMap(action => DEFAULT_INPUT_BINDINGS[action].buttons),
    };
}

describe('faceInPlaceRoutes', () => {
    it('is the dungeon\'s own hold where the map binds none of it', () => {
        expect(faceInPlaceRoutes([], [])).toEqual({ keys: FACE_IN_PLACE_KEYS, button: FACE_IN_PLACE_BUTTON });
        expect(FACE_IN_PLACE_BUTTON).toBe(LibGamepadButton.Y);
    });

    it('gives up a key or the button the map binds, matching binding tokens in any case', () => {
        expect(faceInPlaceRoutes(['c'], [LibGamepadButton.Y])).toEqual({ keys: ['Z', 'R'], button: null });
        expect(faceInPlaceRoutes(['Z', 'ctrl+r'], [LibGamepadButton.A])).toEqual({ keys: ['C', 'R'], button: LibGamepadButton.Y });
    });

    it('on the camp, as shipped, is Z and R with no pad button: Y opens the editor and C recenters the 3D camera', () => {
        const camp = shipped([...PLOT_ACTIONS, INPUT_ACTIONS.HOME_EDITOR, ...CAMP_3D_CAMERA_ACTIONS, INPUT_ACTIONS.CAMP_HUD_FOCUS]);
        expect(faceInPlaceRoutes(camp.keys, camp.buttons)).toEqual({ keys: ['Z', 'R'], button: null });
    });

    it('in the café between services, as shipped, keeps every key and gives Y to Decorate', () => {
        const cafe = shipped([INPUT_ACTIONS.HOME_EDITOR]);
        expect(faceInPlaceRoutes(cafe.keys, cafe.buttons)).toEqual({ keys: FACE_IN_PLACE_KEYS, button: null });
    });
});
