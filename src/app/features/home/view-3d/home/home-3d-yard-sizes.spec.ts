import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { HOME_LIMITS } from '@singularity/pmd-contracts';

import { HOME_3D_STAGE } from '../../config/home-3d-stage.config';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { YARD_PLOTS, YARD_PLOT_MAX_SIDE } from '../../../../shared/config/home/yard-plots.config';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import { EXTERIOR_ID, yardDoorCell, type RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { placeOrbitCamera } from '../../../../shared/lib/three/orbit-placement';
import { home3dFrameDistance } from './home-3d-frame';
import { home3dShell, home3dYardShell } from './home-3d-layout';
import { Home3dStageCamera } from './home-3d-stage-camera';
import { home3dYardDistance } from './home-3d-view.component';

/**
 * The room scene's 3D yard pane at every yard size (#4606, the 3D yard
 * ticket): the shell `home3dShell` lays for a bought 13×9 strip, the
 * 15×15 size every camp tops out at today, and the 17×17 and 19×19 rows no
 * camp sells yet (#6142, `roomy-camps`), so the pane holds them before one
 * does; and the stage camera framing it in walk mode on a desktop
 * and on a phone either way up, within `HOME_3D_STAGE`'s clamps, so the
 * fitted distance is the one the camera keeps.
 */

/** The canvases walk mode frames a yard on (no palette docked in walk mode). */
const FRAMES = [
    { name: 'desktop 1600×900', aspect: 1600 / 900, landscape: true },
    { name: 'phone on its side 844×350', aspect: 844 / 350, landscape: true },
    { name: 'phone upright 390×640', aspect: 390 / 640, landscape: false },
] as const;

/** The largest structure picture the registry stands (112 px square), feet on the yard's door. */
function houseOn(room: Pick<RoomLayout, 'w' | 'h'>) {
    const door = yardDoorCell(room);
    return { w: 112, h: 112, door: { x: (door.x + 0.5) * CELL_PX, y: (door.y + 0.5) * CELL_PX } };
}

const SIZE_IDS: readonly string[] = ['farm-strip', 'full', 'broad', 'grand'];
const SIZES = YARD_PLOTS.filter(plot => SIZE_IDS.includes(plot.id));

it('names the 13×9 strip, the 15×15, 17×17 and 19×19 rows, all under the contract\'s room side', () => {
    expect(SIZES.map(plot => [plot.w, plot.h])).toEqual([[13, 9], [15, 15], [17, 17], [19, 19]]);
    expect(YARD_PLOT_MAX_SIDE).toBeLessThan(HOME_LIMITS.maxRoomSide);
});

it('fits the largest square the yard table allows under the clamp, so a camp raised to any row frames it whole (#6142)', () => {
    const room: RoomLayout = { id: EXTERIOR_ID, w: YARD_PLOT_MAX_SIDE, h: YARD_PLOT_MAX_SIDE, placed: [] };
    const shell = home3dShell(room);
    const yard = home3dYardShell(room, null, houseOn(room));
    for (const frame of FRAMES.filter(entry => entry.landscape)) {
        // The fit searches under `maxDistance` and returns it when nothing nearer holds: strictly under it is a real fit.
        expect(home3dYardDistance(shell, yard, frame.aspect), frame.name).toBeLessThan(HOME_3D_STAGE.maxDistance);
    }
});

describe.each(SIZES.map(plot => [plot.id, plot] as const))('the %s yard in the room scene', (_id, plot) => {
    const room: RoomLayout = { id: EXTERIOR_ID, w: plot.w, h: plot.h, placed: [] };
    const shell = home3dShell(room);
    const yard = home3dYardShell(room, null, houseOn(room));

    it('lays ground on every row, no wall, and spans the yard\'s larger side', () => {
        expect(shell.outdoors).toBe(true);
        expect(shell.faceHeight).toBe(0);
        expect(shell.floor.cells).toEqual({ w: plot.w, h: plot.h });
        expect(shell.floor.w).toBeCloseTo(plot.w * HOME_3D.cellWorld, 9);
        expect(shell.floor.d).toBeCloseTo(plot.h * HOME_3D.cellWorld, 9);
        expect(shell.span).toBeCloseTo(Math.max(plot.w, plot.h) * HOME_3D.cellWorld, 9);
        // The pane holds the floor.
        expect(yard.pane.w).toBeGreaterThanOrEqual(shell.floor.w);
        expect(yard.pane.d).toBeGreaterThanOrEqual(shell.floor.d);
    });

    for (const frame of FRAMES) {
        it(`${frame.name}: the stage camera frames it within its clamps`, () => {
            // Walk mode on its side fits the yard, its pane and the facade (`home3dYardDistance`); upright, the depth, and follows along x.
            const dist = frame.landscape
                ? home3dYardDistance(shell, yard, frame.aspect)
                : home3dFrameDistance(shell, { pitches: [HOME_3D_STAGE.pitch], aspect: frame.aspect, fitWidth: false });
            expect(dist).toBeGreaterThanOrEqual(HOME_3D_STAGE.minDistance);
            expect(dist).toBeLessThan(HOME_3D_STAGE.maxDistance);
            // The camera keeps the fitted distance: no clamp moves it.
            const camera = new Home3dStageCamera({ reducedMotion: true, startDistance: dist });
            camera.fitTo(dist);
            expect(camera.goal.dist).toBeCloseTo(dist, 9);

            // And at it, the floor's four corners (and on its side the facade) are on screen, the margin clear.
            const lens = new THREE.PerspectiveCamera(HOME_3D.cameraFovDeg, frame.aspect, HOME_3D.cameraNear, HOME_3D.cameraFar);
            placeOrbitCamera(lens, new THREE.Vector3(shell.centre.x, shell.centre.y, shell.centre.z), { az: 0, polar: HOME_3D_STAGE.pitch, dist });
            const { floor } = shell;
            const points = [-1, 1].flatMap(sx => [-1, 1].map(sz => new THREE.Vector3(floor.x + (sx * floor.w) / 2, 0, floor.z + (sz * floor.d) / 2)));
            if (frame.landscape) {
                const house = yard.house!;
                for (const x of [house.x - house.w / 2, house.x + house.w / 2]) for (const y of [0, house.h]) points.push(new THREE.Vector3(x, y, house.z));
            }
            const limit = 1 - HOME_3D.frameMargin + 1e-6;
            for (const point of points) {
                const at = point.clone().project(lens);
                expect(Math.abs(at.y), `${point.x},${point.y},${point.z}`).toBeLessThanOrEqual(limit);
                if (frame.landscape) expect(Math.abs(at.x), `${point.x},${point.y},${point.z}`).toBeLessThanOrEqual(limit);
                expect(at.z).toBeGreaterThan(-1);
                expect(at.z).toBeLessThan(1);
            }
        });
    }
});
