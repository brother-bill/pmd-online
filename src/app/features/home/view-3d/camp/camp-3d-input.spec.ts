import { LibGamepadButton } from '@singularity/ngx-ui';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CAMP_3D } from '../../config/camp-3d.config';
import {
    CAMP_3D_CAMERA_ACTIONS,
    DEFAULT_INPUT_BINDINGS,
    INPUT_ACTIONS,
    PAD_STICK,
    eventToken,
    keyToken,
    type InputAction,
    type InputBindingMap,
} from '../../../../shared/config/input-bindings.config';
import { StageSetCamera } from '../../../../shared/lib/three/stage-set-camera';
import { STAGE_SET_CAMERA } from '../../../../shared/config/stage-set-camera.config';
import {
    CAMP_3D_CAMERA_COMMANDS,
    CAMP_3D_WALK_KEYS,
    Camp3dControls,
    bindCamp3dInput,
    camp3dCameraKeyGate,
    camp3dCameraRoutes,
    camp3dEditorKeyGate,
    padRouteTravel,
} from './camp-3d-input';
import { HOME_3D_EDITOR_KEYS, type Home3dPointerIntents } from '../home/home-3d-input';

/**
 * The camp camera's input (ticket #3303, B3D-10) as plain events: keys, the
 * pad (buttons and a right-stick flick), the wheel, a pinch and the
 * buttons, each onto a real `StageSetCamera`.
 */

/** `InputBindingsService`'s two reads, over a binding map. */
function bindingsOf(map: InputBindingMap = DEFAULT_INPUT_BINDINGS) {
    return {
        actionFor: (event: KeyboardEvent, among: readonly InputAction[]) => {
            const token = eventToken(event);
            return among.find(action => map[action].keys.includes(token)) ?? null;
        },
        buttonsFor: (action: InputAction) => map[action].buttons,
    };
}

function key(k: string, init: KeyboardEventInit = {}): KeyboardEvent {
    return new KeyboardEvent('keydown', { key: k, code: init.code ?? `Key${k.toUpperCase()}`, ...init });
}

/** A pad with every button at rest and the sticks centred; `press` and `axes` set what is in. */
function pad(press: Record<number, number> = {}, axes: number[] = [0, 0, 0, 0]): Gamepad {
    const buttons = Array.from({ length: 17 }, (_, i) => {
        const value = press[i] ?? 0;
        return { pressed: value > 0.5, touched: value > 0, value };
    });
    return { buttons, axes, connected: true, id: 'test', index: 0, mapping: 'standard', timestamp: 0 } as unknown as Gamepad;
}

function rig(map?: InputBindingMap) {
    const camera = new StageSetCamera({ reducedMotion: true });
    const controls = new Camp3dControls(camera, camp3dCameraRoutes(bindingsOf(map)));
    // The first frame: the press that opened the view is let go.
    controls.step(0, pad(), true);
    return { camera, controls };
}

const stops = STAGE_SET_CAMERA.stops;
const start = stops.indexOf(STAGE_SET_CAMERA.startAzimuth);

describe('Camp3dControls (ticket #3303, B3D-10)', () => {
    describe('the default routes', () => {
        it('maps every camera command to its action, the turns the camp\'s own', () => {
            expect(Object.values(CAMP_3D_CAMERA_COMMANDS).sort()).toEqual([...CAMP_3D_CAMERA_ACTIONS].sort());
            expect(DEFAULT_INPUT_BINDINGS[INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT]).toEqual({ keys: [','], buttons: [PAD_STICK.RIGHT_LEFT] });
            expect(DEFAULT_INPUT_BINDINGS[INPUT_ACTIONS.CAMP_CAMERA_TURN_RIGHT]).toEqual({ keys: ['.'], buttons: [PAD_STICK.RIGHT_RIGHT] });
        });

        it('takes no key or pad route the walked camp already answers to', () => {
            const walk = CAMP_3D_WALK_KEYS.map(action => DEFAULT_INPUT_BINDINGS[action]);
            for (const action of CAMP_3D_CAMERA_ACTIONS) {
                for (const k of DEFAULT_INPUT_BINDINGS[action].keys) {
                    expect(walk.some(binding => binding.keys.includes(k)), `${action} key ${k}`).toBe(false);
                }
                for (const b of DEFAULT_INPUT_BINDINGS[action].buttons) {
                    expect(walk.some(binding => binding.buttons.includes(b)), `${action} button ${b}`).toBe(false);
                }
            }
            // …nor the shoulders, which hold the emote ring (LB) and Quick
            // Chat (RB) outdoors without being bindings at all.
            const turns = [INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT, INPUT_ACTIONS.CAMP_CAMERA_TURN_RIGHT];
            for (const action of turns) {
                expect(DEFAULT_INPUT_BINDINGS[action].buttons).not.toContain(LibGamepadButton.LB);
                expect(DEFAULT_INPUT_BINDINGS[action].buttons).not.toContain(LibGamepadButton.RB);
            }
        });
    });

    describe('keys', () => {
        it('comma and full stop turn one stop each way, and the ends hold', () => {
            const { camera, controls } = rig();
            expect(camera.stop).toBe(start);
            expect(controls.keyDown(key(',', { code: 'Comma' }))).toBe(true);
            expect(camera.stop).toBe(start - 1);
            controls.keyDown(key(',', { code: 'Comma' }));
            expect(camera.stop).toBe(0);
            controls.keyDown(key('.', { code: 'Period' }));
            controls.keyDown(key('.', { code: 'Period' }));
            controls.keyDown(key('.', { code: 'Period' }));
            expect(camera.stop).toBe(stops.length - 1);
        });

        it('a held turn key turns once, not once per repeat', () => {
            const { camera, controls } = rig();
            controls.keyDown(key('.', { code: 'Period' }));
            controls.keyDown(key('.', { code: 'Period', repeat: true }));
            expect(camera.stop).toBe(start + 1);
        });

        it('C recentres the stop and the zoom', () => {
            const { camera, controls } = rig();
            controls.keyDown(key(',', { code: 'Comma' }));
            controls.press('zoomOut');
            controls.keyDown(key('c'));
            expect(camera.stop).toBe(start);
            expect(camera.goal.dist).toBe(STAGE_SET_CAMERA.startDistance);
        });

        it('a held zoom key zooms over time and stops on its release, Shift or not', () => {
            const { camera, controls } = rig();
            const from = camera.goal.dist;
            expect(controls.keyDown(key('-', { code: 'Minus' }))).toBe(true);
            controls.step(0.5, null, true);
            expect(camera.goal.dist).toBeCloseTo(from + CAMP_3D.input.zoomPerSec * 0.5);
            // Shift pressed and the key let go: its keyup says '_', its code is the same.
            controls.keyUp({ key: '_', code: 'Minus' });
            const held = camera.goal.dist;
            controls.step(0.5, null, true);
            expect(camera.goal.dist).toBe(held);
        });

        it('answers to a remap, and no longer to the default', () => {
            const map = {
                ...DEFAULT_INPUT_BINDINGS,
                [INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT]: { keys: [keyToken('[')], buttons: [LibGamepadButton.DPAD_LEFT] },
            } as InputBindingMap;
            const { camera, controls } = rig(map);
            expect(controls.keyDown(key(',', { code: 'Comma' }))).toBe(false);
            expect(controls.keyDown(key('[', { code: 'BracketLeft' }))).toBe(true);
            expect(camera.stop).toBe(start - 1);
        });

        it('ignores a key that is no camera key', () => {
            const { camera, controls } = rig();
            expect(controls.keyDown(key('e'))).toBe(false);
            expect(camera.stop).toBe(start);
        });
    });

    describe('the pad', () => {
        it('a right-stick flick turns once per flick, and must come back to rest first', () => {
            const { camera, controls } = rig();
            controls.step(1 / 60, pad({}, [0, 0, 0.9, 0]), true);
            expect(camera.stop).toBe(start + 1);
            // Held over: no second turn.
            controls.step(1 / 60, pad({}, [0, 0, 0.9, 0]), true);
            // Eased off, but not to rest: still the same flick.
            controls.step(1 / 60, pad({}, [0, 0, 0.4, 0]), true);
            controls.step(1 / 60, pad({}, [0, 0, 0.9, 0]), true);
            expect(camera.stop).toBe(start + 1);
            // Back to rest, then left twice.
            controls.step(1 / 60, pad(), true);
            controls.step(1 / 60, pad({}, [0, 0, -0.9, 0]), true);
            controls.step(1 / 60, pad(), true);
            controls.step(1 / 60, pad({}, [0, 0, -0.9, 0]), true);
            expect(camera.stop).toBe(start - 1);
        });

        it('a nudge under the flick line turns nothing', () => {
            const { camera, controls } = rig();
            controls.step(1 / 60, pad({}, [0, 0, CAMP_3D.input.stickFlick - 0.05, 0]), true);
            expect(camera.stop).toBe(start);
        });

        it('a stick already over when the view opens is not a turn until it comes back', () => {
            const camera = new StageSetCamera({ reducedMotion: true });
            const controls = new Camp3dControls(camera, camp3dCameraRoutes(bindingsOf()));
            controls.step(1 / 60, pad({}, [0, 0, 0.9, 0]), true);
            expect(camera.stop).toBe(start);
        });

        it('the triggers zoom only while no list has them, and R3 recentres once a press', () => {
            const { camera, controls } = rig();
            const from = camera.goal.dist;
            controls.step(0.5, pad({ [LibGamepadButton.LT]: 1 }), false);
            expect(camera.goal.dist).toBe(from);
            controls.step(0.5, pad({ [LibGamepadButton.LT]: 1 }), true);
            expect(camera.goal.dist).toBeGreaterThan(from);
            controls.keyDown(key(',', { code: 'Comma' }));
            controls.step(1 / 60, pad({ [LibGamepadButton.R3]: 1 }), true);
            expect(camera.stop).toBe(start);
            expect(camera.goal.dist).toBe(STAGE_SET_CAMERA.startDistance);
            controls.keyDown(key(',', { code: 'Comma' }));
            controls.step(1 / 60, pad({ [LibGamepadButton.R3]: 1 }), true);
            expect(camera.stop).toBe(start - 1);
        });

        it('padRouteTravel reads a button, a trigger\'s travel and a stick flick', () => {
            expect(padRouteTravel(null, LibGamepadButton.A, 0)).toBe(0);
            expect(padRouteTravel(pad({ [LibGamepadButton.A]: 1 }), LibGamepadButton.A, 0)).toBe(1);
            expect(padRouteTravel(pad({ [LibGamepadButton.LT]: 0.4 }), LibGamepadButton.LT, 0.15)).toBe(0.4);
            expect(padRouteTravel(pad({ [LibGamepadButton.LT]: 0.1 }), LibGamepadButton.LT, 0.15)).toBe(0);
            expect(padRouteTravel(pad({}, [0, 0, -0.7, 0]), PAD_STICK.RIGHT_LEFT, 0)).toBeCloseTo(0.7);
            expect(padRouteTravel(pad({}, [0, 0, -0.7, 0]), PAD_STICK.RIGHT_RIGHT, 0)).toBe(0);
            // The left stick is the walker's, never the camera's.
            expect(padRouteTravel(pad({}, [0.9, 0, 0, 0]), PAD_STICK.RIGHT_RIGHT, 0)).toBe(0);
        });
    });

    describe('pointers and buttons', () => {
        it('every button is one step of its gesture', () => {
            const { camera, controls } = rig();
            controls.press('turnRight');
            expect(camera.stop).toBe(start + 1);
            controls.press('turnLeft');
            expect(camera.stop).toBe(start);
            const from = camera.goal.dist;
            controls.press('zoomIn');
            expect(camera.goal.dist).toBe(from - STAGE_SET_CAMERA.zoomPerPress);
            controls.press('zoomOut');
            expect(camera.goal.dist).toBe(from);
        });

        it('the wheel zooms, a pinch zooms, one finger does nothing', () => {
            const { camera, controls } = rig();
            const from = camera.goal.dist;
            controls.wheel(100);
            expect(camera.goal.dist).toBeGreaterThan(from);
            const wheeled = camera.goal.dist;
            controls.pointerDown({ pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 100 });
            controls.pointerMove({ pointerId: 1, pointerType: 'touch', clientX: 200, clientY: 100 });
            expect(camera.goal.dist).toBe(wheeled);
            controls.pointerDown({ pointerId: 2, pointerType: 'touch', clientX: 300, clientY: 100 });
            // Spread: the camera comes in.
            controls.pointerMove({ pointerId: 2, pointerType: 'touch', clientX: 400, clientY: 100 });
            expect(camera.goal.dist).toBeLessThan(wheeled);
            controls.pointerUp({ pointerId: 2, clientX: 400, clientY: 100 });
            const pinched = camera.goal.dist;
            controls.pointerMove({ pointerId: 1, pointerType: 'touch', clientX: 0, clientY: 100 });
            expect(camera.goal.dist).toBe(pinched);
            // A mouse is not a finger.
            controls.pointerDown({ pointerId: 3, pointerType: 'mouse', clientX: 0, clientY: 0 });
            controls.pointerDown({ pointerId: 4, pointerType: 'mouse', clientX: 50, clientY: 0 });
            controls.pointerMove({ pointerId: 4, pointerType: 'mouse', clientX: 300, clientY: 0 });
            expect(camera.goal.dist).toBe(pinched);
        });

        it('tells onPinch each time two fingers zoom, never for one finger or the wheel', () => {
            const camera = new StageSetCamera({ reducedMotion: true });
            const onPinch = vi.fn();
            const controls = new Camp3dControls(camera, camp3dCameraRoutes(bindingsOf()), onPinch);
            controls.wheel(100);
            controls.pointerDown({ pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 100 });
            controls.pointerMove({ pointerId: 1, pointerType: 'touch', clientX: 200, clientY: 100 });
            expect(onPinch).not.toHaveBeenCalled();
            controls.pointerDown({ pointerId: 2, pointerType: 'touch', clientX: 300, clientY: 100 });
            // Two fingers down but not yet moved apart: no zoom, nothing to say.
            controls.pointerMove({ pointerId: 2, pointerType: 'touch', clientX: 300, clientY: 100 });
            expect(onPinch).not.toHaveBeenCalled();
            controls.pointerMove({ pointerId: 2, pointerType: 'touch', clientX: 400, clientY: 100 });
            expect(onPinch).toHaveBeenCalledOnce();
        });

        describe('a tap (doc 77 §6, W2)', () => {
            const SLOP = CAMP_3D.input.tapSlopPx;
            function tapRig() {
                const camera = new StageSetCamera({ reducedMotion: true });
                const onTap = vi.fn();
                const onFace = vi.fn();
                const controls = new Camp3dControls(camera, camp3dCameraRoutes(bindingsOf()), () => undefined, onTap, undefined, onFace);
                return { camera, controls, onTap, onFace };
            }

            it('tells the walk where the tap landed, client px, so the plot can walk there (owner 2026-11-21)', () => {
                const { controls, onTap } = tapRig();
                controls.pointerDown({ pointerId: 1, pointerType: 'mouse', clientX: 40, clientY: 60, button: 0 });
                controls.pointerUp({ pointerId: 1, clientX: 41, clientY: 59 });
                controls.pointerDown({ pointerId: 2, pointerType: 'touch', clientX: 200, clientY: 120 });
                controls.pointerUp({ pointerId: 2, clientX: 200, clientY: 120 });
                expect(onTap.mock.calls).toEqual([[41, 59], [200, 120]]);
            });

            it('a left drag is the camera\'s, never a walk: a press that ends past the slop is no tap, nor one that strayed and came back', () => {
                const { camera, controls, onTap } = tapRig();
                const from = { ...camera.goal };
                controls.pointerDown({ pointerId: 1, pointerType: 'mouse', clientX: 100, clientY: 100, button: 0, buttons: 1 });
                controls.pointerMove({ pointerId: 1, pointerType: 'mouse', clientX: 130, clientY: 100, buttons: 1 });
                controls.pointerUp({ pointerId: 1, clientX: 130, clientY: 100 });
                controls.pointerDown({ pointerId: 2, pointerType: 'mouse', clientX: 100, clientY: 100, button: 0, buttons: 1 });
                controls.pointerMove({ pointerId: 2, pointerType: 'mouse', clientX: 101 + SLOP, clientY: 100, buttons: 1 });
                controls.pointerMove({ pointerId: 2, pointerType: 'mouse', clientX: 100, clientY: 100, buttons: 1 });
                controls.pointerUp({ pointerId: 2, clientX: 100, clientY: 100 });
                expect(onTap).not.toHaveBeenCalled();
                // A drag inside the slop is still a click.
                controls.pointerDown({ pointerId: 3, pointerType: 'mouse', clientX: 100, clientY: 100, button: 0, buttons: 1 });
                controls.pointerMove({ pointerId: 3, pointerType: 'mouse', clientX: 100 + SLOP, clientY: 100, buttons: 1 });
                controls.pointerUp({ pointerId: 3, clientX: 100 + SLOP, clientY: 100 });
                expect(onTap).toHaveBeenCalledOnce();
                expect(camera.goal).toEqual(from);
            });

            it('the held right button faces: its press and every move while held, never a tap, never the camera', () => {
                const { camera, controls, onTap, onFace } = tapRig();
                const from = { ...camera.goal };
                controls.pointerDown({ pointerId: 1, pointerType: 'mouse', clientX: 50, clientY: 50, button: 2, buttons: 2 });
                controls.pointerMove({ pointerId: 1, pointerType: 'mouse', clientX: 80, clientY: 40, buttons: 2 });
                controls.pointerUp({ pointerId: 1, clientX: 80, clientY: 40 });
                expect(onFace.mock.calls).toEqual([[50, 50], [80, 40]]);
                expect(onTap).not.toHaveBeenCalled();
                expect(camera.goal).toEqual(from);
                // Once let go, the mouse moving faces nothing; a touch never faces.
                controls.pointerMove({ pointerId: 1, pointerType: 'mouse', clientX: 90, clientY: 40, buttons: 0 });
                controls.pointerDown({ pointerId: 2, pointerType: 'touch', clientX: 10, clientY: 10, button: 2 });
                controls.pointerUp({ pointerId: 2, clientX: 10, clientY: 10 });
                expect(onFace).toHaveBeenCalledTimes(2);
            });

            it('the canvas keeps the browser\'s menu shut, so the right button can be held', () => {
                const { controls } = tapRig();
                const canvas = document.createElement('canvas');
                const unbind = bindCamp3dInput(canvas, controls, () => true);
                const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
                canvas.dispatchEvent(menu);
                expect(menu.defaultPrevented).toBe(true);
                unbind();
                const after = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
                canvas.dispatchEvent(after);
                expect(after.defaultPrevented).toBe(false);
            });

            it('one finger pressed and let go in one spot is a tap, and moves no camera', () => {
                const { camera, controls, onTap } = tapRig();
                const from = { ...camera.goal };
                controls.pointerDown({ pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 100 });
                controls.pointerMove({ pointerId: 1, pointerType: 'touch', clientX: 100 + SLOP, clientY: 100 });
                controls.pointerUp({ pointerId: 1, clientX: 100 + SLOP, clientY: 100 });
                expect(onTap).toHaveBeenCalledOnce();
                expect(camera.goal).toEqual(from);
            });

            it('a primary click is a tap; a right or middle click is not', () => {
                const { controls, onTap } = tapRig();
                controls.pointerDown({ pointerId: 1, pointerType: 'mouse', clientX: 10, clientY: 10, button: 0 });
                controls.pointerUp({ pointerId: 1, clientX: 10, clientY: 10 });
                expect(onTap).toHaveBeenCalledOnce();
                controls.pointerDown({ pointerId: 1, pointerType: 'mouse', clientX: 10, clientY: 10, button: 2 });
                controls.pointerUp({ pointerId: 1, clientX: 10, clientY: 10 });
                controls.pointerDown({ pointerId: 1, pointerType: 'pen', clientX: 10, clientY: 10, button: 1 });
                controls.pointerUp({ pointerId: 1, clientX: 10, clientY: 10 });
                expect(onTap).toHaveBeenCalledOnce();
            });

            it('a pinch is not a tap, from either finger, even when both come back to where they started', () => {
                const { controls, onTap } = tapRig();
                controls.pointerDown({ pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 100 });
                controls.pointerDown({ pointerId: 2, pointerType: 'touch', clientX: 300, clientY: 100 });
                controls.pointerMove({ pointerId: 2, pointerType: 'touch', clientX: 400, clientY: 100 });
                controls.pointerMove({ pointerId: 2, pointerType: 'touch', clientX: 300, clientY: 100 });
                controls.pointerUp({ pointerId: 2, clientX: 300, clientY: 100 });
                controls.pointerUp({ pointerId: 1, clientX: 100, clientY: 100 });
                expect(onTap).not.toHaveBeenCalled();
                // Two fingers that never moved are still two fingers.
                controls.pointerDown({ pointerId: 3, pointerType: 'touch', clientX: 100, clientY: 100 });
                controls.pointerDown({ pointerId: 4, pointerType: 'touch', clientX: 300, clientY: 100 });
                controls.pointerUp({ pointerId: 3, clientX: 100, clientY: 100 });
                controls.pointerUp({ pointerId: 4, clientX: 300, clientY: 100 });
                expect(onTap).not.toHaveBeenCalled();
            });

            it('a press dragged past the slop, a cancelled press and a blur end in no tap', () => {
                const { controls, onTap } = tapRig();
                controls.pointerDown({ pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 100 });
                controls.pointerMove({ pointerId: 1, pointerType: 'touch', clientX: 101 + SLOP, clientY: 100 });
                // Back in the slop does not make it a tap again.
                controls.pointerUp({ pointerId: 1, clientX: 100, clientY: 100 });
                controls.pointerDown({ pointerId: 2, pointerType: 'touch', clientX: 100, clientY: 100 });
                controls.pointerCancel({ pointerId: 2 });
                controls.pointerUp({ pointerId: 2, clientX: 100, clientY: 100 });
                controls.pointerDown({ pointerId: 3, pointerType: 'mouse', clientX: 100, clientY: 100, button: 0 });
                controls.release();
                controls.pointerUp({ pointerId: 3, clientX: 100, clientY: 100 });
                expect(onTap).not.toHaveBeenCalled();
            });

            it('the canvas forwards a click as a tap and a cancelled touch as none', () => {
                const { controls, onTap } = tapRig();
                const canvas = document.createElement('canvas');
                document.body.appendChild(canvas);
                const unbind = bindCamp3dInput(canvas, controls, () => true);
                const pointer = (type: string, init: Record<string, unknown>) => {
                    const event = new MouseEvent(type, { bubbles: true, ...init });
                    Object.assign(event, { pointerId: init['pointerId'], pointerType: init['pointerType'] });
                    canvas.dispatchEvent(event);
                };
                pointer('pointerdown', { pointerId: 1, pointerType: 'mouse', clientX: 5, clientY: 5, button: 0 });
                pointer('pointerup', { pointerId: 1, pointerType: 'mouse', clientX: 5, clientY: 5, button: 0 });
                expect(onTap).toHaveBeenCalledOnce();
                pointer('pointerdown', { pointerId: 2, pointerType: 'touch', clientX: 5, clientY: 5 });
                pointer('pointercancel', { pointerId: 2, pointerType: 'touch', clientX: 5, clientY: 5 });
                pointer('pointerup', { pointerId: 2, pointerType: 'touch', clientX: 5, clientY: 5 });
                expect(onTap).toHaveBeenCalledOnce();
                unbind();
                canvas.remove();
            });
        });

        it('a blur lets every held key go', () => {
            const { camera, controls } = rig();
            controls.keyDown(key('=', { code: 'Equal' }));
            controls.release();
            const from = camera.goal.dist;
            controls.step(0.5, null, true);
            expect(camera.goal.dist).toBe(from);
        });
    });
});

describe('a camp turned all the way round (owner 2026-12-25)', () => {
    const { turnPerSec, dragRadPerPx } = CAMP_3D.input;

    function free(intents?: Home3dPointerIntents) {
        const camera = new StageSetCamera({ reducedMotion: true, config: CAMP_3D.camera });
        const onTap = vi.fn();
        const onFace = vi.fn();
        const controls = new Camp3dControls(camera, camp3dCameraRoutes(bindingsOf()), undefined, onTap, intents, onFace);
        controls.step(0, pad(), true);
        return { camera, controls, onTap, onFace };
    }
    const at = (id: number, x: number, extra: { button?: number; buttons?: number; pointerType?: string } = {}) => ({ pointerId: id, pointerType: 'mouse', clientX: x, clientY: 10, ...extra });

    it('a held key turns until it is let go', () => {
        const { camera, controls } = free();
        controls.keyDown(key('.', { code: 'Period' }));
        controls.step(0.5, pad(), true);
        expect(camera.goal.az).toBeCloseTo(turnPerSec / 2, 9);
        controls.keyUp({ key: '.', code: 'Period' });
        controls.step(0.5, pad(), true);
        expect(camera.goal.az).toBeCloseTo(turnPerSec / 2, 9);
    });

    it('the right stick turns as far as it is pushed, and a resting one not at all', () => {
        const { camera, controls } = free();
        controls.step(1, pad({}, [0, 0, -0.5, 0]), true);
        expect(camera.goal.az).toBeCloseTo(-turnPerSec / 2, 9);
        controls.step(1, pad({}, [0, 0, 0.1, 0]), true);
        expect(camera.goal.az).toBeCloseTo(-turnPerSec / 2, 9);
    });

    it('a button press is an eighth of a turn', () => {
        const { camera, controls } = free();
        controls.press('turnRight');
        expect(camera.goal.az).toBeCloseTo(CAMP_3D.camera.free.step, 9);
    });

    for (const pointerType of ['mouse', 'touch']) {
        it(`a ${pointerType} drag turns the camp with the pointer and walks nowhere; a tap still walks`, () => {
            const { camera, controls, onTap } = free();
            controls.pointerDown(at(1, 100, { pointerType }));
            controls.pointerMove(at(1, 200, { pointerType, buttons: 1 }));
            controls.pointerUp({ pointerId: 1, clientX: 200, clientY: 10 });
            expect(camera.goal.az).toBeCloseTo(-100 * dragRadPerPx, 9);
            expect(onTap).not.toHaveBeenCalled();
            controls.pointerDown(at(2, 50, { pointerType }));
            controls.pointerUp({ pointerId: 2, clientX: 50, clientY: 10 });
            expect(onTap).toHaveBeenCalledOnce();
        });
    }

    it('walking, the held right button still faces the leader and turns nothing', () => {
        const { camera, controls, onFace } = free();
        controls.pointerDown(at(1, 100, { button: 2 }));
        controls.pointerMove(at(1, 200, { buttons: 2 }));
        expect(onFace).toHaveBeenCalledTimes(2);
        expect(camera.goal.az).toBe(0);
    });

    it('in the editor a right drag turns, and a primary drag stays the editor\'s', () => {
        const hover = vi.fn();
        const { camera, controls } = free({ hover, tap: vi.fn() });
        controls.pointerDown(at(1, 100));
        controls.pointerMove(at(1, 200, { buttons: 1 }));
        controls.pointerUp({ pointerId: 1, clientX: 200, clientY: 10 });
        expect(hover).toHaveBeenCalledOnce();
        expect(camera.goal.az).toBe(0);
        controls.pointerDown(at(1, 100, { button: 2 }));
        controls.pointerMove(at(1, 200, { buttons: 2 }));
        expect(camera.goal.az).toBeCloseTo(-100 * dragRadPerPx, 9);
    });
});

describe('the camera key gate', () => {
    it('never takes a walk, verb or report key, typed text, or a key while something is raised over the view', () => {
        let driving = true;
        const gate = camp3dCameraKeyGate(bindingsOf(), () => driving);
        expect(gate(key(','))).toBe(true);
        expect(gate(key('e'))).toBe(false);
        expect(gate(key('j'))).toBe(false);
        expect(gate(new KeyboardEvent('keydown', { key: 'ArrowUp' }))).toBe(false);
        expect(gate(new KeyboardEvent('keydown', { key: 'F8' }))).toBe(false);
        const input = document.createElement('input');
        const typed = key(',');
        Object.defineProperty(typed, 'target', { value: input });
        expect(gate(typed)).toBe(false);
        driving = false;
        expect(gate(key(','))).toBe(false);
    });
});

describe('the editor over the yard (doc 77 §2.3)', () => {
    const SLOP = CAMP_3D.input.tapSlopPx;

    /** Every intent the controls call, in order, as `name(x,y)`. */
    function editorRig(opts: { arms?: boolean } = {}) {
        const camera = new StageSetCamera({ reducedMotion: true });
        const calls: string[] = [];
        const onTap = vi.fn();
        const onPinch = vi.fn();
        const intents: Home3dPointerIntents = {
            hover: (x, y) => calls.push(`hover(${x},${y})`),
            tap: (x, y) => calls.push(`tap(${x},${y})`),
            leave: () => calls.push('leave'),
            press: (x, y) => {
                calls.push(`press(${x},${y})`);
                return opts.arms ?? false;
            },
            drag: (x, y) => calls.push(`drag(${x},${y})`),
            drop: (x, y) => calls.push(`drop(${x},${y})`),
        };
        const controls = new Camp3dControls(camera, camp3dCameraRoutes(bindingsOf()), onPinch, onTap, intents);
        controls.step(0, pad(), true);
        return { camera, controls, calls, onTap, onPinch };
    }

    const mouse = (id: number, x: number, y: number, extra: { button?: number; buttons?: number } = {}) => ({
        pointerId: id,
        pointerType: 'mouse',
        clientX: x,
        clientY: y,
        ...extra,
    });
    const finger = (id: number, x: number, y: number) => ({ pointerId: id, pointerType: 'touch', clientX: x, clientY: y });

    it('a mouse or pen moving with no button down hovers, and leaving the canvas is leave; a finger does neither', () => {
        const { controls, calls } = editorRig();
        controls.pointerMove(mouse(1, 10, 20));
        controls.pointerMove({ ...mouse(2, 30, 40), pointerType: 'pen' });
        // A button held from outside the canvas is no hover.
        controls.pointerMove(mouse(1, 50, 50, { buttons: 1 }));
        controls.pointerMove(finger(3, 60, 60));
        controls.pointerLeave({ pointerType: 'mouse' });
        controls.pointerLeave({ pointerType: 'touch' });
        expect(calls).toEqual(['hover(10,20)', 'hover(30,40)', 'leave']);
    });

    it('a primary click and a lone finger within the slop tap where they let go, and never tell the walk', () => {
        const { camera, controls, calls, onTap } = editorRig();
        const from = { ...camera.goal };
        controls.pointerDown(mouse(1, 10, 10, { button: 0 }));
        controls.pointerUp({ pointerId: 1, clientX: 10 + SLOP, clientY: 10 });
        controls.pointerDown(finger(2, 100, 100));
        controls.pointerMove(finger(2, 100, 100 + SLOP));
        controls.pointerUp({ pointerId: 2, clientX: 100, clientY: 100 + SLOP });
        expect(calls).toEqual(['press(10,10)', `tap(${10 + SLOP},10)`, 'press(100,100)', `tap(100,${100 + SLOP})`]);
        expect(onTap).not.toHaveBeenCalled();
        expect(camera.goal).toEqual(from);
    });

    it('a held primary moving hovers, as the room previews a pressed click', () => {
        const { controls, calls } = editorRig();
        controls.pointerDown(mouse(1, 10, 10));
        controls.pointerMove(mouse(1, 12, 10, { buttons: 1 }));
        controls.pointerUp({ pointerId: 1, clientX: 12, clientY: 10 });
        expect(calls).toEqual(['press(10,10)', 'hover(12,10)', 'tap(12,10)']);
    });

    it('a right or middle click, a press moved past the slop (even back), a cancel and a blur are no tap', () => {
        const { controls, calls } = editorRig();
        controls.pointerDown(mouse(1, 10, 10, { button: 2 }));
        controls.pointerUp({ pointerId: 1, clientX: 10, clientY: 10 });
        controls.pointerDown(mouse(1, 10, 10, { button: 1 }));
        controls.pointerUp({ pointerId: 1, clientX: 10, clientY: 10 });
        controls.pointerDown(finger(2, 100, 100));
        controls.pointerMove(finger(2, 101 + SLOP, 100));
        controls.pointerMove(finger(2, 100, 100));
        controls.pointerUp({ pointerId: 2, clientX: 100, clientY: 100 });
        controls.pointerDown(finger(3, 100, 100));
        controls.pointerCancel({ pointerId: 3 });
        controls.pointerUp({ pointerId: 3, clientX: 100, clientY: 100 });
        controls.pointerDown(mouse(4, 100, 100));
        controls.release();
        controls.pointerUp({ pointerId: 4, clientX: 100, clientY: 100 });
        expect(calls.filter(call => call.startsWith('tap'))).toEqual([]);
        // A right press is no primary press either: it is never offered to `press`.
        expect(calls.filter(call => call.startsWith('press'))).toEqual(['press(100,100)', 'press(100,100)', 'press(100,100)']);
    });

    it('a right drag turns and slides nothing', () => {
        const { camera, controls } = editorRig();
        const from = { ...camera.goal };
        controls.pointerDown(mouse(1, 10, 10, { button: 2 }));
        controls.pointerMove(mouse(1, 300, 10, { buttons: 2 }));
        controls.pointerUp({ pointerId: 1, clientX: 300, clientY: 10 });
        expect(camera.goal).toEqual(from);
        expect(camera.stop).toBe(start);
    });

    it('an armed press drags and drops, moved or not, and is never a tap', () => {
        const { controls, calls } = editorRig({ arms: true });
        controls.pointerDown(finger(1, 10, 10));
        controls.pointerMove(finger(1, 40, 10));
        controls.pointerMove(finger(1, 80, 20));
        controls.pointerUp({ pointerId: 1, clientX: 80, clientY: 20 });
        controls.pointerDown(mouse(2, 5, 5));
        controls.pointerUp({ pointerId: 2, clientX: 5, clientY: 5 });
        expect(calls).toEqual(['press(10,10)', 'drag(40,10)', 'drag(80,20)', 'drop(80,20)', 'press(5,5)', 'drop(5,5)']);
    });

    it('a second finger disarms the drag and pinches: nothing drops, nothing taps, and the camera zooms', () => {
        const { camera, controls, calls, onPinch } = editorRig({ arms: true });
        const from = camera.goal.dist;
        controls.pointerDown(finger(1, 100, 100));
        controls.pointerDown(finger(2, 300, 100));
        // Neither finger drags now; the spread zooms in.
        controls.pointerMove(finger(1, 50, 100));
        controls.pointerMove(finger(2, 400, 100));
        controls.pointerUp({ pointerId: 1, clientX: 50, clientY: 100 });
        controls.pointerUp({ pointerId: 2, clientX: 400, clientY: 100 });
        expect(calls).toEqual(['press(100,100)']);
        expect(camera.goal.dist).toBeLessThan(from);
        expect(onPinch).toHaveBeenCalledTimes(2);
        // Two fingers that never moved still tap neither.
        controls.pointerDown(finger(3, 100, 100));
        controls.pointerDown(finger(4, 300, 100));
        controls.pointerUp({ pointerId: 4, clientX: 300, clientY: 100 });
        controls.pointerUp({ pointerId: 3, clientX: 100, clientY: 100 });
        expect(calls).toEqual(['press(100,100)', 'press(100,100)']);
    });

    it('a cancel with another finger still down ends that gesture as no tap; the next lone press taps again', () => {
        const { controls, calls } = editorRig();
        controls.pointerDown(finger(1, 10, 10));
        controls.pointerDown(finger(2, 90, 10));
        controls.pointerCancel({ pointerId: 2 });
        controls.pointerUp({ pointerId: 1, clientX: 10, clientY: 10 });
        controls.pointerDown(finger(3, 20, 20));
        controls.pointerUp({ pointerId: 3, clientX: 20, clientY: 20 });
        expect(calls).toEqual(['press(10,10)', 'press(20,20)', 'tap(20,20)']);
    });

    it('only the first pointer down is offered the press', () => {
        const { controls, calls } = editorRig({ arms: true });
        controls.pointerDown(mouse(1, 10, 10));
        controls.pointerDown(mouse(2, 20, 20));
        controls.pointerUp({ pointerId: 2, clientX: 20, clientY: 20 });
        controls.pointerUp({ pointerId: 1, clientX: 10, clientY: 10 });
        expect(calls).toEqual(['press(10,10)', 'tap(20,20)', 'drop(10,10)']);
    });

    it('keys, the pad and the wheel stay the camera\'s', () => {
        const { camera, controls } = editorRig();
        controls.keyDown(key('.', { code: 'Period' }));
        expect(camera.stop).toBe(start + 1);
        const from = camera.goal.dist;
        controls.wheel(100);
        expect(camera.goal.dist).toBeGreaterThan(from);
    });

    it('the canvas forwards a hover, a leave and a captured press to the editor', () => {
        const { controls, calls } = editorRig();
        const canvas = document.createElement('canvas');
        document.body.append(canvas);
        const captured: number[] = [];
        canvas.setPointerCapture = (id: number) => void captured.push(id);
        const unbind = bindCamp3dInput(canvas, controls, () => true);
        const pointer = (type: string, init: Record<string, unknown>) => {
            const event = new MouseEvent(type, { bubbles: true, ...init });
            Object.assign(event, { pointerId: init['pointerId'], pointerType: init['pointerType'] });
            canvas.dispatchEvent(event);
        };
        pointer('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 3, clientY: 4 });
        pointer('pointerdown', { pointerId: 1, pointerType: 'mouse', clientX: 5, clientY: 5, button: 0 });
        pointer('pointerup', { pointerId: 1, pointerType: 'mouse', clientX: 5, clientY: 5, button: 0 });
        pointer('pointerleave', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 0 });
        expect(calls).toEqual(['hover(3,4)', 'press(5,5)', 'tap(5,5)', 'leave']);
        expect(captured).toEqual([1]);
        unbind();
        pointer('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 3, clientY: 4 });
        expect(calls).toHaveLength(4);
        canvas.remove();
    });

    it('the walk\'s canvas captures nothing', () => {
        const camera = new StageSetCamera({ reducedMotion: true });
        const controls = new Camp3dControls(camera, camp3dCameraRoutes(bindingsOf()));
        expect(controls.editsYard).toBe(false);
        const canvas = document.createElement('canvas');
        const capture = vi.fn();
        canvas.setPointerCapture = capture;
        const unbind = bindCamp3dInput(canvas, controls, () => true);
        const down = new MouseEvent('pointerdown', { button: 0 });
        Object.assign(down, { pointerId: 1, pointerType: 'mouse' });
        canvas.dispatchEvent(down);
        expect(capture).not.toHaveBeenCalled();
        unbind();
    });
});

describe('the editor key gate (doc 77 §2.3)', () => {
    it('never passes a key bound to an editor, tab, page or report action', () => {
        const gate = camp3dEditorKeyGate(bindingsOf(), () => true);
        for (const action of HOME_3D_EDITOR_KEYS) {
            for (const k of DEFAULT_INPUT_BINDINGS[action].keys) {
                expect(gate(new KeyboardEvent('keydown', { key: k })), `${action} key ${k}`).toBe(false);
            }
        }
    });

    it('passes the turns, the zoom and the recentre, which the camera then takes', () => {
        const gate = camp3dEditorKeyGate(bindingsOf(), () => true);
        const camera = new StageSetCamera({ reducedMotion: true });
        const controls = new Camp3dControls(camera, camp3dCameraRoutes(bindingsOf()), undefined, undefined, { hover: () => undefined, tap: () => undefined });
        for (const action of CAMP_3D_CAMERA_ACTIONS) {
            for (const k of DEFAULT_INPUT_BINDINGS[action].keys) {
                const event = new KeyboardEvent('keydown', { key: k });
                expect(gate(event), `${action} key ${k}`).toBe(true);
                expect(controls.keyDown(event), `${action} key ${k}`).toBe(true);
            }
        }
    });

    it('a camera action remapped onto an editor key loses it to the editor', () => {
        const map = {
            ...DEFAULT_INPUT_BINDINGS,
            [INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT]: { keys: [keyToken('r')], buttons: [PAD_STICK.RIGHT_LEFT] },
        } as InputBindingMap;
        const gate = camp3dEditorKeyGate(bindingsOf(map), () => true);
        expect(gate(key('r'))).toBe(false);
        expect(gate(key('.', { code: 'Period' }))).toBe(true);
    });

    it('never passes typed text, or anything while the view is not driving', () => {
        let driving = true;
        const gate = camp3dEditorKeyGate(bindingsOf(), () => driving);
        const input = document.createElement('input');
        const typed = key(',');
        Object.defineProperty(typed, 'target', { value: input });
        expect(gate(typed)).toBe(false);
        expect(gate(key(','))).toBe(true);
        driving = false;
        expect(gate(key(','))).toBe(false);
        expect(gate(key('='))).toBe(false);
    });
});

describe('bindCamp3dInput', () => {
    afterEach(() => document.body.replaceChildren());

    it('stops a camera key before the page sees it, lets every other key through, and unbinds', () => {
        const canvas = document.createElement('canvas');
        document.body.append(canvas);
        const camera = new StageSetCamera({ reducedMotion: true });
        const controls = new Camp3dControls(camera, camp3dCameraRoutes(bindingsOf()));
        const unbind = bindCamp3dInput(canvas, controls, () => true);
        const seen = vi.fn();
        window.addEventListener('keydown', seen);
        const turn = new KeyboardEvent('keydown', { key: '.', code: 'Period', bubbles: true, cancelable: true });
        document.body.dispatchEvent(turn);
        expect(turn.defaultPrevented).toBe(true);
        expect(seen).not.toHaveBeenCalled();
        expect(camera.stop).toBe(start + 1);
        const walk = new KeyboardEvent('keydown', { key: 'e', bubbles: true, cancelable: true });
        document.body.dispatchEvent(walk);
        expect(walk.defaultPrevented).toBe(false);
        expect(seen).toHaveBeenCalledOnce();
        const wheel = new WheelEvent('wheel', { deltaY: 100, cancelable: true });
        const from = camera.goal.dist;
        canvas.dispatchEvent(wheel);
        expect(wheel.defaultPrevented).toBe(true);
        expect(camera.goal.dist).toBeGreaterThan(from);
        unbind();
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '.', code: 'Period', bubbles: true }));
        expect(camera.stop).toBe(start + 1);
        window.removeEventListener('keydown', seen);
    });

    it('leaves a Ctrl chord to the browser', () => {
        const canvas = document.createElement('canvas');
        const camera = new StageSetCamera({ reducedMotion: true });
        const controls = new Camp3dControls(camera, camp3dCameraRoutes(bindingsOf()));
        const unbind = bindCamp3dInput(canvas, controls, () => true);
        const chord = new KeyboardEvent('keydown', { key: '.', ctrlKey: true, bubbles: true, cancelable: true });
        document.body.dispatchEvent(chord);
        expect(chord.defaultPrevented).toBe(false);
        expect(camera.stop).toBe(start);
        unbind();
    });
});
