import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { HOME_3D_STAGE } from '../../config/home-3d-stage.config';
import type { Cell, RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { gridToWorld } from '../../../../shared/lib/three/grid-world';
import { placeOrbitCamera } from '../../../../shared/lib/three/orbit-placement';
import { atRoomDoor } from '../../scenes/room-map';
import { buildHome3dDiorama, type Home3dDiorama } from './home-3d-diorama';
import { home3dFrameDistance } from './home-3d-frame';
import { home3dDoorway, home3dPieces, home3dShell, type Home3dShell } from './home-3d-layout';
import { Home3dRoom } from './home-3d-room';

/**
 * The way out of the 3D room (owner 2026-11-20: "I can't tell where the door
 * to the house is when im indoors"): a doorway in the cut front wall on the
 * cell where [E] Leave fires, which is `atRoomDoor` — the predicate the room
 * scene asks before it offers Leave. Checked on an even room and an odd one,
 * whose doors fall on different columns (left of centre on an even width).
 */

const ROOMS: readonly RoomLayout[] = [
    { id: 'main', w: 12, h: 8, placed: [] },
    { id: 'den', w: 7, h: 5, placed: [] },
];
const { diorama: config } = HOME_3D;
const { door } = config;
const EPS = 1e-6;

/** The one cell of the room where [E] Leave fires. */
function leaveCell(room: RoomLayout): Cell {
    const cells: Cell[] = [];
    for (let y = 0; y < room.h; y++) for (let x = 0; x < room.w; x++) if (atRoomDoor(room, { x, y })) cells.push({ x, y });
    expect(cells).toHaveLength(1);
    return cells[0];
}

function build(shell: Home3dShell): Home3dDiorama {
    return buildHome3dDiorama(shell, shell.floor.x - shell.floor.w / 2, shell.faceHeight);
}

function vertices(built: Home3dDiorama): THREE.Vector3[] {
    const mesh = built.group.getObjectByName('home-3d-diorama-wood') as THREE.Mesh;
    const position = mesh.geometry.getAttribute('position');
    return Array.from({ length: position.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(position, i));
}

function named(built: Home3dDiorama, name: string): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial & THREE.MeshLambertMaterial> {
    const mesh = built.group.getObjectByName(name);
    expect(mesh, name).toBeInstanceOf(THREE.Mesh);
    return mesh as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial & THREE.MeshLambertMaterial>;
}

describe('the 3D room\'s doorway', () => {
    for (const room of ROOMS) {
        describe(`a ${room.w}×${room.h} room`, () => {
            const shell = home3dShell(room);
            const cell = leaveCell(room);
            const centre = gridToWorld(shell.grid, cell.x + 0.5, cell.y + 0.5);
            const frontEdge = gridToWorld(shell.grid, cell.x, cell.y + 1).z;

            it('stands on the cell where [E] Leave fires, on its front edge', () => {
                const doorway = home3dDoorway(shell);
                expect(doorway.x).toBeCloseTo(centre.x, 9);
                expect(doorway.left).toBeCloseTo(gridToWorld(shell.grid, cell.x, 0).x, 9);
                expect(doorway.right).toBeCloseTo(gridToWorld(shell.grid, cell.x + 1, 0).x, 9);
                expect(doorway.front).toBeCloseTo(frontEdge, 9);
                expect(doorway.stepFront).toBeCloseTo(frontEdge + config.lipThickness + door.step.depth, 9);

                const built = build(shell);
                try {
                    const spill = named(built, 'home-3d-door-spill');
                    expect(spill.position.x).toBeCloseTo(centre.x, 9);
                    // The spill's front edge is the opening, and it reaches in over the door cell.
                    const box = new THREE.Box3().setFromObject(spill);
                    expect(box.max.z).toBeCloseTo(frontEdge, 6);
                    expect(box.min.z).toBeLessThan(centre.z);
                    const lantern = named(built, 'home-3d-door-lantern');
                    expect(lantern.position.x).toBeCloseTo(doorway.right + door.jamb.w / 2, 9);
                } finally {
                    built.dispose();
                }
            });

            it('breaks the lip on that cell between two jambs, with a threshold in the gap', () => {
                const { left, right } = home3dDoorway(shell);
                const built = build(shell);
                try {
                    const wood = vertices(built);
                    const onLip = (v: THREE.Vector3) => v.z >= frontEdge - EPS && v.z <= frontEdge + config.lipThickness + EPS;
                    const lipTops = wood.filter(v => onLip(v) && Math.abs(v.y - config.lipHeight) < EPS);
                    // The lip stops at the jambs: no run of it crosses the opening.
                    for (const v of lipTops) expect(v.x > left - door.jamb.w + EPS && v.x < right + door.jamb.w - EPS, `lip at ${v.x}`).toBe(false);
                    // A threshold, low, spans the opening from edge to edge.
                    const sill = wood.filter(v => onLip(v) && Math.abs(v.y - door.threshold.h) < EPS);
                    expect(sill.some(v => Math.abs(v.x - left) < EPS)).toBe(true);
                    expect(sill.some(v => Math.abs(v.x - right) < EPS)).toBe(true);
                    expect(door.threshold.h).toBeLessThan(config.lipHeight);
                    // A jamb either side, its top above the lip, against the cell's edge.
                    for (const [from, to] of [[left - door.jamb.w, left], [right, right + door.jamb.w]]) {
                        const top = wood.filter(v => onLip(v) && v.x >= from - EPS && v.x <= to + EPS && Math.abs(v.y - door.jamb.h) < EPS);
                        expect(top.length, `jamb at ${from}`).toBeGreaterThan(0);
                    }
                    expect(door.jamb.h).toBeGreaterThan(config.lipHeight);
                    // The lip still runs on either side of the doorway.
                    expect(lipTops.some(v => v.x < left - door.jamb.w + EPS)).toBe(cell.x > 0);
                    expect(lipTops.some(v => v.x > right + door.jamb.w - EPS)).toBe(true);
                } finally {
                    built.dispose();
                }
            });

            it('takes no cell from the walker or the furniture: nothing of it stands inside the floor', () => {
                const { x, left, right } = home3dDoorway(shell);
                const built = build(shell);
                try {
                    const near = vertices(built).filter(v => v.x > left - door.jamb.w * 2 && v.x < right + door.jamb.w * 2 && v.z > frontEdge - shell.grid.cellWorld * 2);
                    expect(near.length).toBeGreaterThan(0);
                    for (const v of near) if (v.y > EPS) expect(v.z, `(${v.x}, ${v.y})`).toBeGreaterThanOrEqual(frontEdge - EPS);
                    // The spill is light on the floor, under the editor's cursor, and nobody's collider.
                    const spill = named(built, 'home-3d-door-spill');
                    expect(spill.position.y).toBeLessThan(HOME_3D.cursor.lift);
                    expect(spill.material.depthWrite).toBe(false);
                    expect(spill.position.x).toBe(x);
                } finally {
                    built.dispose();
                }
            });

            it('is in the picture the stage camera frames, wide or as a portrait walk', () => {
                const built = build(shell);
                try {
                    built.group.updateMatrixWorld(true);
                    const lantern = new THREE.Box3().setFromObject(named(built, 'home-3d-door-lantern'));
                    const { stepFront } = home3dDoorway(shell);
                    const points = [
                        new THREE.Vector3(centre.x, -door.step.drop, stepFront),
                        new THREE.Vector3(lantern.max.x, lantern.max.y, lantern.max.z),
                    ];
                    for (const [aspect, fitWidth] of [[16 / 9, true], [0.5, false]] as const) {
                        const dist = home3dFrameDistance(shell, { pitches: [HOME_3D_STAGE.pitch], aspect, fitWidth });
                        const camera = new THREE.PerspectiveCamera(HOME_3D.cameraFovDeg, aspect, HOME_3D.cameraNear, HOME_3D.cameraFar);
                        // A portrait walk follows the leader along x: stand it over the door, as it is on arrival.
                        const pivot = new THREE.Vector3(fitWidth ? shell.centre.x : centre.x, shell.centre.y, shell.centre.z);
                        placeOrbitCamera(camera, pivot, { az: 0, polar: HOME_3D_STAGE.pitch, dist });
                        camera.updateProjectionMatrix();
                        for (const point of points) {
                            const ndc = point.clone().project(camera);
                            expect(Math.abs(ndc.x), `x at aspect ${aspect}`).toBeLessThan(1);
                            expect(Math.abs(ndc.y), `y at aspect ${aspect}`).toBeLessThan(1);
                        }
                    }
                } finally {
                    built.dispose();
                }
            });
        });
    }

    it('lights a little at night: the lantern glows and the spill warms and brightens', () => {
        const built = build(home3dShell(ROOMS[0]));
        try {
            const spill = named(built, 'home-3d-door-spill').material;
            const lantern = named(built, 'home-3d-door-lantern').material;
            built.setDaylight(1);
            expect(lantern.emissive.getHex()).toBe(0x000000);
            expect(spill.opacity).toBeCloseTo(door.spill.dayAlpha, 6);
            expect(spill.color.getHex()).toBe(door.spill.dayColour);
            built.setDaylight(0);
            expect(lantern.emissive.getHex()).toBe(door.lantern.glow);
            expect(spill.opacity).toBeCloseTo(door.spill.nightAlpha, 6);
            expect(spill.color.getHex()).toBe(door.spill.nightColour);
            expect(door.spill.nightAlpha).toBeGreaterThan(door.spill.dayAlpha);
            // Subtle: never brighter than the window's own patch by day.
            expect(door.spill.nightAlpha).toBeLessThanOrEqual(config.window.patchAlpha + 0.05);
        } finally {
            built.dispose();
        }
    });

    it('comes with a room\'s walls and goes with the room', () => {
        const shell = home3dShell(ROOMS[1]);
        const room = new Home3dRoom(shell, home3dPieces(ROOMS[1]), {
            floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0x6b5a48, furniture: () => null,
        }, { load: () => Promise.reject(new Error('no art in this spec')) });
        const spill = room.group.getObjectByName('home-3d-door-spill') as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
        expect(spill).toBeInstanceOf(THREE.Mesh);
        expect(room.group.getObjectByName('home-3d-door-lantern')).toBeInstanceOf(THREE.Mesh);
        let freed = 0;
        spill.geometry.addEventListener('dispose', () => freed++);
        spill.material.addEventListener('dispose', () => freed++);
        room.dispose();
        expect(freed).toBe(2);
    });
});
