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
