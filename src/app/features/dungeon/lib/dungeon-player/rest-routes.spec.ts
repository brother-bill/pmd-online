import { describe, expect, it } from 'vitest';
import { DEFAULT_INPUT_BINDINGS, INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { VIRTUAL_PAD_ID } from '../../../../shared/lib/input/virtual-pad';
import { SHIPPED_REST, restRoutes } from './rest-routes';

const pad = (id: string) => ({ id }) as Gamepad;
const shipped = DEFAULT_INPUT_BINDINGS[INPUT_ACTIONS.DUNGEON_REST];
/** Held on whatever real pad it is asked about. */
const input = { isHeld: (_action: string, on: Gamepad | null) => on !== null, keyPresses: () => 0 };
const idle = { isHeld: () => false, keyPresses: () => 0 };

describe('restRoutes', () => {
    it('ships as the Sprint chord on both sides', () => {
        expect(restRoutes(shipped, idle, null)).toEqual(SHIPPED_REST);
    });

    it('each side is changed on its own', () => {
        expect(restRoutes({ ...shipped, keys: ['n'] }, idle, pad('x'))).toMatchObject({ keyChord: false, padChord: true });
        expect(restRoutes({ ...shipped, buttons: [10] }, idle, pad('x'))).toMatchObject({ keyChord: true, padChord: false });
    });

    it('the touch deck always rests by its own chord, never by a pad\'s button', () => {
        const own = { ...shipped, buttons: [10] };
        expect(restRoutes(own, input, pad('x'))).toMatchObject({ padChord: false, held: true });
        expect(restRoutes(own, input, pad(VIRTUAL_PAD_ID))).toMatchObject({ padChord: true, held: false });
    });
});
