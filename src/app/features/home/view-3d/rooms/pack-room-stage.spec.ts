import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { HOME_3D } from '../../../../shared/config/home-3d.config';
import type { OrbitPose } from '../../../../shared/lib/three/pmd-orbit-camera';
import { CAMP_3D } from '../../config/camp-3d.config';
import { PackRoomFloor, type FloorPoint } from './pack-room';
import { createPackRoomStage, type PackRoomStageDeps } from './pack-room-stage';
import { ACTOR_SCALE, type PackSet } from './pack-room-set';

/** What of the stage the view is told by: nothing is drawn here. */
interface Inside {
    set: Partial<PackSet> | null;
    leader: FloorPoint;
    decorating: boolean;
    readonly orbit: { readonly goal: OrbitPose; readonly pose: OrbitPose };
    readonly target: THREE.Vector3;
    readonly panned: { x: number; z: number };
    about(): FloorPoint;
}

function start(blocked: (x: number, z: number) => boolean = () => false) {
    const deps = { canvas: document.createElement('canvas'), keys: document.createElement('button'), reducedMotion: false, onHint: vi.fn() } as unknown as PackRoomStageDeps;
    const stage = createPackRoomStage(deps);
    const inside = stage as unknown as Inside;
    inside.set = { width: 12, depth: 9, floor: new PackRoomFloor(-6, -4.5, 12, 9, blocked), ringed: null, homeRoomAt: () => null };
    inside.leader = { x: 2, z: 1 };
    return { stage, inside };
}

/** How tall something a meter high is in the picture, as a share of it. */
const seen = (dist: number, fov: number): number => 1 / (2 * dist * Math.tan(THREE.MathUtils.degToRad(fov) / 2));

describe('the view of a furnished home', () => {
    it('opens with whoever walks about as large as at the camp, and no way there', () => {
        const { stage, inside } = start();
        stage.setFollow(true);
        const { dist } = inside.orbit.goal;
        const share = (ACTOR_SCALE * seen(dist, HOME_3D.cameraFovDeg)) / seen(CAMP_3D.camera.startDistance, CAMP_3D.view.cameraFovDeg);
        expect(share).toBeGreaterThan(0.9);
        expect(share).toBeLessThan(1.4);
        expect(inside.orbit.pose).toEqual(inside.orbit.goal);
    });

    it('stays exactly as it was when decorating starts, and when it ends', () => {
        const { stage, inside } = start();
        stage.setFollow(true);
        stage.turn(1);
        stage.zoom(1);
        inside.panned.x = 0.4;
        const [goal, at] = [{ ...inside.orbit.goal }, inside.about()];
        stage.setFollow(false, true);
        expect(inside.orbit.goal).toEqual(goal);
        expect(inside.about().x).toBeCloseTo(at.x);
        expect(inside.about().z).toBeCloseTo(at.z);
        inside.leader = { x: -3, z: -2 };
        stage.setFollow(true, true);
        expect(inside.orbit.goal).toEqual(goal);
        expect(inside.about().x).toBeCloseTo(at.x);
        expect(inside.about().z).toBeCloseTo(at.z);
    });

    it('keeps everything as large and where it was on the page while the panel comes beside it', () => {
        const { stage, inside } = start();
        const canvas = (stage as unknown as { deps: PackRoomStageDeps }).deps.canvas;
        const box = vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1600, 900));
        stage.setFollow(true);
        stage.resize(1600, 900, 1);
        const [dist, x] = [inside.orbit.goal.dist, inside.target.x];
        stage.setFollow(false, true);
        box.mockReturnValue(new DOMRect(0, 0, 1000, 810));
        stage.resize(1000, 810, 1);
        // As many pixels to the meter, and the middle not yet moved.
        expect(810 / inside.orbit.pose.dist).toBeCloseTo(900 / dist);
        expect(inside.target.x).not.toBeCloseTo(x);
        stage.setFollow(true, true);
        box.mockReturnValue(new DOMRect(0, 0, 1600, 900));
        stage.resize(1600, 900, 1);
        expect(inside.orbit.goal.dist).toBeCloseTo(dist);
        expect(inside.target.x).toBeCloseTo(x);
    });

    it('lets whoever was walled in out of the corner once decorating ends', () => {
        // Furniture round a corner at the right, and a wall across the room.
        const { stage, inside } = start((x, z) => (x > 2.9 && x < 3.1) || (x > 3 && Math.abs(Math.abs(z) - 0.6) < 0.1));
        const editor = (stage as unknown as { editor: { close(): void } }).editor;
        vi.spyOn(editor, 'close').mockImplementation(() => undefined);
        inside.leader = { x: 4.5, z: 0 };
        inside.decorating = true;
        stage.setDecorating(false);
        expect(inside.leader.x).toBeLessThan(2.9);
        // A room with its door blocked is no corner: nobody is moved out of it.
        inside.leader = { x: 4.5, z: 3 };
        inside.decorating = true;
        stage.setDecorating(false);
        expect(inside.leader).toEqual({ x: 4.5, z: 3 });
    });
});

describe('who lives in a home', () => {
    function lived(talk: boolean) {
        const { stage, inside } = start();
        const onSpot = vi.fn();
        const deps = (stage as unknown as { deps: Record<string, unknown> & PackRoomStageDeps }).deps;
        Object.assign(deps, { onSpot });
        inside.set = { ...inside.set, inReach: () => null, homeRoomAt: x => (x < 4 ? 1 : 2), group: new THREE.Group(), things: () => [], doorways: () => [], raised: new Map(), seated: new Map() } as Partial<PackSet>;
        const inner = stage as unknown as { home: object; aim(): boolean; places(): FloorPoint[]; moveIn(): void; residents: { bodies: { x: number; z: number; idle: boolean }[] } };
        Object.assign(inner, { home: {}, aim: () => true, places: () => [{ x: 3, z: 1 }, { x: -4, z: -3 }], moveIn: () => undefined });
        stage.setBodies({ species: 'Eevee', variant: {} }, [{ species: 'Bidoof', variant: {} }, { species: 'Marill', variant: {} }], talk);
        return { stage, inside, onSpot, bodies: inner.residents.bodies };
    }

    it('is talked to with the Use key by whoever stands near, and by nobody through a wall or from afar', () => {
        const { stage, inside, onSpot } = lived(true);
        stage.use();
        expect(onSpot).toHaveBeenCalledExactlyOnceWith({ kind: 'resident', index: 0 }, expect.anything(), false);
        inside.leader = { x: 0, z: 1 };
        stage.use();
        inside.leader = { x: 4.2, z: 1 };
        stage.use();
        expect(onSpot).toHaveBeenCalledOnce();
    });

    it('is not talked to where that was not asked for', () => {
        const { stage, onSpot } = lived(false);
        stage.use();
        expect(onSpot).not.toHaveBeenCalled();
    });
});

describe('whoever sits or lies in a room', () => {
    /** Beside a seat, with a lamp to point at. */
    function beside(seat: 'sit' | 'lie' = 'sit') {
        const { stage, inside } = start();
        const [onNear, onPrompt, onSpot] = [vi.fn(), vi.fn(), vi.fn()];
        const deps = (stage as unknown as { deps: Record<string, unknown> & PackRoomStageDeps }).deps;
        Object.assign(deps, { onNear, onPrompt, onSpot, onAnchor: vi.fn(), using: (pad: Gamepad | null) => !!pad?.buttons[2]?.pressed });
        const thing = (action: string, kind: 'sit' | 'lie' | null) => ({ box: new THREE.Box3(new THREE.Vector3(1.5, 0, 1.5), new THREE.Vector3(2.5, 0.5, 2.5)), ringed: () => new THREE.Group(), action: () => action, act: vi.fn(() => null), seat: kind });
        const chair = thing(seat, seat);
        const lamp = thing('lightOff', null);
        const pointedAt = vi.fn((): { use: typeof chair | typeof lamp; at: FloorPoint } | null => null);
        inside.set = {
            ...inside.set, inReach: () => chair, pointedAt, pieceOf: () => 'chair', raised: new Map(), seated: new Map(), group: new THREE.Group(),
            keepInSight: () => undefined, underfoot: () => 0,
        } as unknown as Partial<PackSet>;
        const inner = stage as unknown as {
            rest: unknown; pointer: object | null;
            walk(dt: number): void; look(dt: number): void; readPad(pad: Gamepad | null, dt: number): void; onKey(event: KeyboardEvent): string; pressOn(event: PointerEvent): void;
        };
        Object.assign(stage, { aim: () => true, spotAt: () => null, headToFloor: vi.fn(), seatFor: () => ({ x: 2, y: 0.4, z: 2, faceX: 0, faceZ: 1 }), showHandles: () => undefined, showPrices: () => undefined });
        const { lens } = stage as unknown as { lens: THREE.PerspectiveCamera };
        lens.position.set(2, 3, 8);
        lens.lookAt(2, 0, 1);
        lens.updateMatrixWorld();
        const frame = (pad: Gamepad | null = null): void => {
            inner.readPad(pad, 0.02);
            inner.walk(0.02);
            inner.look(0.02);
        };
        const key = (type: 'keydown' | 'keyup', name: string, repeat = false): void => {
            deps.keys.addEventListener(type, event => (type === 'keydown' ? inner.onKey(event) : (stage as unknown as { held: Set<string> }).held.clear()), { once: true });
            deps.keys.dispatchEvent(new KeyboardEvent(type, { key: name, repeat }));
        };
        const tilt = (x: number, y: number, pressed = -1) => ({ axes: [x, y, 0, 0], buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: i === pressed, value: 0 })) }) as unknown as Gamepad;
        const press = (): void => inner.pressOn(new PointerEvent('pointerup', { clientX: 5, clientY: 5 }));
        const sit = (): void => {
            stage.use();
            frame();
        };
        return { stage, inside, inner, deps, chair, lamp, pointedAt, onNear, onPrompt, frame, key, tilt, press, sit };
    }

    it('has nothing over it and no line about itself, sitting or lying, and the words are back once it is up', () => {
        for (const [kind, near] of [['sit', 'seated'], ['lie', 'rise']] as const) {
            const { stage, inner, deps, onNear, onPrompt, sit, frame, pointedAt, chair } = beside(kind);
            frame();
            frame();
            expect(onPrompt).toHaveBeenLastCalledWith(expect.objectContaining({ x: expect.any(Number) }));
            expect(deps.onHint).toHaveBeenLastCalledWith(kind);
            sit();
            // The pointer is still on the seat that was clicked.
            pointedAt.mockReturnValue({ use: chair, at: { x: 2, z: 2 } });
            inner.pointer = { x: 5, y: 5 };
            frame();
            frame();
            expect(onNear).toHaveBeenLastCalledWith(near);
            expect(onPrompt).toHaveBeenLastCalledWith(null);
            expect(deps.onHint).toHaveBeenLastCalledWith(null);
            stage.use();
            frame();
            frame();
            expect(inner.rest).toBeNull();
            expect(onNear).toHaveBeenLastCalledWith(kind);
            expect(onPrompt).toHaveBeenLastCalledWith(expect.objectContaining({ x: expect.any(Number) }));
        }
    });

    it('still names another thing that is pointed at', () => {
        const { inner, deps, sit, frame, pointedAt, lamp } = beside();
        sit();
        pointedAt.mockReturnValue({ use: lamp, at: { x: 2, z: 2 } });
        inner.pointer = { x: 5, y: 5 };
        frame();
        expect(deps.onHint).toHaveBeenLastCalledWith('lightOff');
        expect(inner.rest).not.toBeNull();
    });

    it('gets up by any key that walks, and walks on with it; the camera\'s keys leave it there', () => {
        for (const kind of ['sit', 'lie'] as const) for (const name of ['ArrowLeft', 'ArrowUp', 'w', 'd']) {
            const { inside, inner, sit, frame, key } = beside(kind);
            sit();
            key('keydown', 'z');
            frame();
            key('keyup', 'z');
            expect(inner.rest).not.toBeNull();
            key('keydown', name);
            expect(inner.rest).toBeNull();
            expect(inside.leader).toEqual({ x: 2, z: 1 });
            frame();
            expect(inside.leader).not.toEqual({ x: 2, z: 1 });
        }
    });

    it('gets up by the left stick, but not by a tilt or a key held since before it sat down', () => {
        for (const kind of ['sit', 'lie'] as const) {
            const { inner, stage, frame, tilt } = beside(kind);
            stage.use();
            for (let i = 0; i < 5; i++) frame(tilt(0, -1));
            expect(inner.rest).not.toBeNull();
            frame(tilt(0, 0));
            frame(tilt(-1, 0));
            expect(inner.rest).toBeNull();
        }
        const { inner, stage, frame, key } = beside();
        key('keydown', 'ArrowUp');
        stage.use();
        key('keydown', 'ArrowUp', true);
        frame();
        expect(inner.rest).not.toBeNull();
    });

    it('gets up by the pad\'s own button to use things', () => {
        const { inner, sit, frame, tilt } = beside();
        sit();
        frame(tilt(0, 0, 2));
        expect(inner.rest).toBeNull();
    });

    it('gets up by a click or a tap on the floor, and on its own seat, which it does not go back to', () => {
        const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
        try {
            for (const kind of ['sit', 'lie'] as const) for (const on of ['floor', 'seat']) {
                const { stage, inner, sit, press, pointedAt, chair } = beside(kind);
                now.mockReturnValue(1000);
                sit();
                if (on === 'seat') {
                    pointedAt.mockReturnValue({ use: chair, at: { x: 2, z: 2 } });
                    // A double click's second one is not a wish to get up.
                    now.mockReturnValue(1200);
                    press();
                    expect(inner.rest).not.toBeNull();
                }
                now.mockReturnValue(2000);
                press();
                expect(inner.rest).toBeNull();
                expect((stage as unknown as { errand: unknown }).errand).toBeNull();
            }
        } finally {
            now.mockRestore();
        }
    });
});

describe('choosing several pieces in the view', () => {
    function decorating() {
        const { stage, inside } = start();
        const deps = (stage as unknown as { deps: Record<string, unknown> & PackRoomStageDeps }).deps;
        deps.canvas.setPointerCapture = vi.fn();
        const onBox = vi.fn();
        const onPutAway = vi.fn();
        Object.assign(deps, { onBox, onPutAway, onSpot: vi.fn(), onDecor: vi.fn() });
        const editor = {
            all: [] as string[], choosing: false, holding: false, grouped: false, arranged: [], pointedAt: null as string | null,
            at: vi.fn(() => 'chair'), isOnChosen: vi.fn(() => false), toggle: vi.fn(), addAll: vi.fn(), setSeveral: vi.fn(), choose: vi.fn(), press: vi.fn(), next: vi.fn(), cancel: vi.fn(), take: vi.fn(),
        };
        const plain = vi.fn();
        Object.assign(stage, { editor, pressOn: plain, aim: () => true, middlesOnScreen: () => [{ id: 'chair', x: 50, y: 50 }, { id: 'lamp', x: 300, y: 50 }] });
        inside.decorating = true;
        vi.spyOn(deps.canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 200));
        const send = (type: string, x: number, y: number, more: PointerEventInit = {}): void => {
            deps.canvas.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', button: 0, bubbles: true, ...more }));
        };
        const key = (init: KeyboardEventInit): boolean => (stage as unknown as { decorKey(event: KeyboardEvent): boolean }).decorKey(new KeyboardEvent('keydown', init));
        const orbit = (stage as unknown as { orbit: { dragging: boolean; readonly goal: OrbitPose } }).orbit;
        return { stage, editor, send, key, plain, onBox, onPutAway, orbit };
    }

    it('adds a piece with Ctrl or Cmd and a click, and a plain click stays a plain click', () => {
        const { editor, send, plain } = decorating();
        for (const held of [{ ctrlKey: true }, { metaKey: true }]) {
            send('pointerdown', 50, 50, held);
            send('pointerup', 51, 50, held);
        }
        expect(editor.toggle).toHaveBeenCalledTimes(2);
        expect(editor.toggle).toHaveBeenCalledWith('chair');
        expect(plain).not.toHaveBeenCalled();
        send('pointerdown', 50, 50);
        send('pointerup', 50, 50);
        expect(plain).toHaveBeenCalledOnce();
        expect(editor.toggle).toHaveBeenCalledTimes(2);
    });

    it('draws a box with Ctrl and a drag: no turn of the view, and the pieces in it are added', () => {
        const { editor, send, onBox, orbit } = decorating();
        const goal = { ...orbit.goal };
        send('pointerdown', 100, 100, { ctrlKey: true });
        send('pointermove', 20, 20, { ctrlKey: true });
        expect(onBox).toHaveBeenLastCalledWith({ x: 0.05, y: 0.1, w: 0.2, h: 0.4 });
        expect(orbit.dragging).toBe(false);
        send('pointerup', 20, 20, { ctrlKey: true });
        expect(editor.addAll).toHaveBeenCalledWith(['chair']);
        expect(editor.toggle).not.toHaveBeenCalled();
        expect(onBox).toHaveBeenLastCalledWith(null);
        expect(orbit.goal).toEqual(goal);
    });

    it('needs no key while it is on: a tap adds, a finger draws, and a second finger is the camera\'s', () => {
        const { stage, editor, send, plain, onBox, orbit } = decorating();
        editor.choosing = true;
        const finger = { pointerType: 'touch' };
        send('pointerdown', 50, 50, finger);
        send('pointerup', 50, 50, finger);
        expect(editor.toggle).toHaveBeenCalledWith('chair');
        send('pointerdown', 100, 100, finger);
        send('pointermove', 60, 60, finger);
        send('pointerdown', 200, 100, { ...finger, pointerId: 2 });
        expect(onBox).toHaveBeenLastCalledWith(null);
        expect(orbit.dragging).toBe(true);
        send('pointerup', 60, 60, finger);
        send('pointerup', 200, 100, { ...finger, pointerId: 2 });
        expect(editor.addAll).not.toHaveBeenCalled();
        expect(orbit.dragging).toBe(false);
        expect(plain).not.toHaveBeenCalled();
        // On a chosen piece: a tap takes it out, and a drag moves them all.
        editor.isOnChosen.mockReturnValue(true);
        send('pointerdown', 50, 50, finger);
        send('pointerup', 50, 50, finger);
        expect(editor.toggle).toHaveBeenCalledTimes(2);
        // Two fingers on chosen pieces are the camera's as well.
        send('pointerdown', 50, 50, finger);
        send('pointerdown', 90, 50, { ...finger, pointerId: 2 });
        send('pointermove', 95, 50, { ...finger, pointerId: 2 });
        expect(orbit.dragging).toBe(true);
        expect((stage as unknown as { drag: unknown }).drag).toBeNull();
    });

    it('goes from piece to piece by the arrows, and is left by Escape before anything else', () => {
        const { stage, editor, key, onPutAway } = decorating();
        editor.choosing = true;
        key({ key: 'ArrowRight' });
        key({ key: 'ArrowLeft' });
        expect(editor.next.mock.calls.map(([, way]) => way as number)).toEqual([1, -1]);
        editor.pointedAt = 'chair';
        stage.use();
        expect(editor.toggle).toHaveBeenCalledWith('chair');
        editor.all = ['chair', 'lamp'];
        editor.grouped = true;
        key({ key: 'Escape' });
        expect(editor.setSeveral).toHaveBeenCalledWith(false);
        expect(editor.choose).not.toHaveBeenCalled();
        editor.choosing = false;
        key({ key: 'Escape' });
        expect(editor.choose).toHaveBeenCalledWith(null);
        // More than one is asked about first.
        key({ key: 'Delete' });
        expect(onPutAway).toHaveBeenCalledOnce();
    });
});
