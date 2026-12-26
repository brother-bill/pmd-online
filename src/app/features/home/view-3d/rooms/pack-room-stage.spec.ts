import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { HOME_3D } from '../../../../shared/config/home-3d.config';
import type { OrbitPose } from '../../../../shared/lib/three/pmd-orbit-camera';
import { CAMP_3D } from '../../config/camp-3d.config';
import { PackRoomFloor, type FloorPoint } from './pack-room';
import { createPackRoomStage, type PackRoomStageDeps } from './pack-room-stage';
import type { PackSet } from './pack-room-set';

/** What of the stage the view is told by: nothing is drawn here. */
interface Inside {
    set: Partial<PackSet> | null;
    leader: FloorPoint;
    decorating: boolean;
    readonly orbit: { readonly goal: OrbitPose; readonly pose: OrbitPose };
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
    it('opens as near as the camp is seen from, with no way there', () => {
        const { stage, inside } = start();
        stage.setFollow(true);
        expect(seen(inside.orbit.goal.dist, HOME_3D.cameraFovDeg)).toBeCloseTo(seen(CAMP_3D.camera.startDistance, CAMP_3D.view.cameraFovDeg));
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

    it('lets whoever was walled in out of the corner once decorating ends', () => {
        // A wall across the room, with the smaller side to the right.
        const { stage, inside } = start((x) => x > 2.9 && x < 3.1);
        const editor = (stage as unknown as { editor: { close(): void } }).editor;
        vi.spyOn(editor, 'close').mockImplementation(() => undefined);
        inside.leader = { x: 4.5, z: 0 };
        inside.decorating = true;
        stage.setDecorating(false);
        expect(inside.leader.x).toBeLessThan(2.9);
    });
});
