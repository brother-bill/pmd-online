import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import type { FurnitureDef } from '../../shared/config/furniture-registry';
import { HOME_3D } from '../../shared/config/home-3d.config';
import { HOME_3D_STAGE } from '../../shared/config/home-3d-stage.config';
import { EXTERIOR_ID, type PlacedItem, type RoomLayout } from '../../shared/lib/home/placement';
import { gridToWorld } from '../../shared/lib/three/grid-world';
import { placeOrbitCamera } from '../../shared/lib/three/orbit-placement';
import { ObjectFrameType } from '../../shared/types/dungeon-object-types';
import { home3dFrameDistance } from './home-3d-frame';
import { home3dCursorRect, home3dPickCell, home3dPieces, home3dShell, type Home3dRay } from './home-3d-layout';
import { Home3dPicker, home3dOpaqueAt } from './home-3d-pick';
import { Home3dRoom } from './home-3d-room';

/**
 * Pointer → cell in the 3D room (ticket #1583, step 3): the mapping the
 * codebase's first `THREE.Raycaster` feeds. The rule is the 2D scene's
 * `worldToCell` in another projection — a cell, never a verdict: outside
 * the room comes back OUTSIDE the room, for `placeAt` to refuse out loud.
 */

const ROOM: RoomLayout = { id: 'main', w: 8, h: 6, placed: [] };
const shell = home3dShell(ROOM);

/** A ray straight down onto a ground point. */
function down(x: number, z: number): Home3dRay {
    return { origin: { x, y: 10, z }, direction: { x: 0, y: -1, z: 0 } };
}

/** The ground point at a cell's centre. */
function centre(col: number, row: number) {
    return gridToWorld(shell.grid, col + 0.5, row + 0.5);
}

const STOPS = HOME_3D_STAGE.editor;

/**
 * The stage camera at one of the editor's stops, framed as the view frames
 * the room (`home3dFrameDistance`), and drawn clear of the docked palette's
 * `inset` (the scene's `setViewOffset`) when there is one.
 */
function camera(
    az: number = STOPS.startYaw,
    polar: number = STOPS.startPitch,
    inset = 0,
    room: RoomLayout = ROOM,
): THREE.PerspectiveCamera {
    const aspect = 16 / 9;
    const cam = new THREE.PerspectiveCamera(HOME_3D.cameraFovDeg, aspect, HOME_3D.cameraNear, HOME_3D.cameraFar);
    const framed = home3dShell(room);
    const pivot = new THREE.Vector3(framed.centre.x, framed.centre.y, framed.centre.z);
    const fit = home3dFrameDistance(framed, { pitches: STOPS.pitchStops, aspect: aspect * (1 - inset), fitWidth: true });
    const dist = Math.min(HOME_3D_STAGE.maxDistance, Math.max(HOME_3D_STAGE.minDistance, fit));
    placeOrbitCamera(cam, pivot, { az, polar, dist });
    if (inset > 0) cam.setViewOffset(1600, 900, (1600 * inset) / 2, 0, 1600, 900);
    cam.updateProjectionMatrix();
    return cam;
}

/** Every stop the editor's camera can stand on: three looks, Plan and Stage. */
const EVERY_STOP = STOPS.yawStops.flatMap(az => STOPS.pitchStops.map(polar => [az, polar] as const));

const RECT = { left: 100, top: 50, width: 1600, height: 900 };

describe('home3dPickCell — a ray to a cell', () => {
    it('maps a floor point to the cell it is in, as the 2D worldToCell does', () => {
        for (let row = 1; row < ROOM.h; row++) {
            for (let col = 0; col < ROOM.w; col++) {
                const at = centre(col, row);
                expect(home3dPickCell(ROOM, down(at.x, at.z))).toEqual({ x: col, y: row });
            }
        }
    });

    it('puts a point on a shared edge in the +x / +z cell, as Math.floor does in 2D', () => {
        const edge = gridToWorld(shell.grid, 3, 2);
        expect(home3dPickCell(ROOM, down(edge.x, edge.z))).toEqual({ x: 3, y: 2 });
    });

    it('maps a hit on the back wall\'s face to the wall row, at that column', () => {
        const column = centre(5, 0).x;
        // From the open front, level with the middle of the face.
        const ray: Home3dRay = { origin: { x: column, y: shell.faceHeight / 2, z: 5 }, direction: { x: 0, y: 0, z: -1 } };
        expect(home3dPickCell(ROOM, ray)).toEqual({ x: 5, y: 0 });
    });

    it('returns a cell outside the room for a point outside it — the store refuses that, not the picker', () => {
        const right = gridToWorld(shell.grid, ROOM.w + 1.5, 3.5);
        expect(home3dPickCell(ROOM, down(right.x, right.z))).toEqual({ x: ROOM.w + 1, y: 3 });
        const front = gridToWorld(shell.grid, 2.5, ROOM.h + 0.5);
        expect(home3dPickCell(ROOM, down(front.x, front.z))).toEqual({ x: 2, y: ROOM.h });
    });

    it('is null only for a ray that meets neither the floor nor the wall in front of it', () => {
        expect(home3dPickCell(ROOM, { origin: { x: 0, y: 1, z: 0 }, direction: { x: 0, y: 1, z: 0 } })).toBeNull();
        expect(home3dPickCell(ROOM, { origin: { x: 0, y: 1, z: 5 }, direction: { x: 0, y: 0.2, z: 1 } })).toBeNull();
    });
});

describe('Home3dPicker — the raycaster, through a real camera', () => {
    const picker = new Home3dPicker();

    it('has six stops to stand on: three looks, each at Plan and at Stage', () => {
        expect(EVERY_STOP).toHaveLength(6);
    });

    for (const [az, polar] of EVERY_STOP) {
        for (const inset of [0, 0.35]) {
            it(`picks back every cell it projects, at look ${az} and pitch ${polar}${inset ? ', clear of the docked palette' : ''}`, () => {
                const cam = camera(az, polar, inset);
                for (let row = 0; row < ROOM.h; row++) {
                    for (let col = 0; col < ROOM.w; col++) {
                        const at = picker.project(cam, ROOM, RECT, { x: col, y: row });
                        if (inset) expect(at.x, `cell ${col},${row} is under the palette`).toBeLessThan(RECT.left + RECT.width * (1 - inset));
                        expect(picker.pick(cam, ROOM, RECT, at.x, at.y), `cell ${col},${row}`).toEqual({ x: col, y: row });
                    }
                }
            });
        }
    }

    it('picks back every cell of the yard (no wall row) at every stop', () => {
        const yard: RoomLayout = { id: EXTERIOR_ID, w: 12, h: 8, placed: [] };
        for (const [az, polar] of EVERY_STOP) {
            const cam = camera(az, polar, 0.35, yard);
            for (let row = 0; row < yard.h; row++) {
                for (let col = 0; col < yard.w; col++) {
                    const at = picker.project(cam, yard, RECT, { x: col, y: row });
                    expect(picker.pick(cam, yard, RECT, at.x, at.y), `${az},${polar} cell ${col},${row}`).toEqual({ x: col, y: row });
                }
            }
        }
    });

    it('reads client px against the canvas box, so an offset canvas picks the same cell', () => {
        const cam = camera();
        const at = picker.project(cam, ROOM, RECT, { x: 2, y: 3 });
        const moved = { ...RECT, left: RECT.left + 40, top: RECT.top - 30 };
        expect(picker.pick(cam, ROOM, moved, at.x + 40, at.y - 30)).toEqual({ x: 2, y: 3 });
    });

    it('picks nothing on a canvas with no size', () => {
        expect(picker.pick(camera(), ROOM, { ...RECT, width: 0 }, 10, 10)).toBeNull();
    });
});

describe('home3dCursorRect — where the outline goes', () => {
    it('frames a floor footprint on the floor, its cells exactly', () => {
        const rect = home3dCursorRect(ROOM, { x: 2, y: 3 }, 2, 1);
        const from = gridToWorld(shell.grid, 2, 3);
        const to = gridToWorld(shell.grid, 4, 4);
        expect(rect).toEqual({ surface: 'floor', u0: from.x, u1: to.x, v0: from.z, v1: to.z });
    });

    it('frames the wall row on the wall face, floor to the top of the face', () => {
        const rect = home3dCursorRect(ROOM, { x: 1, y: 0 }, 1, 1);
        expect(rect.surface).toBe('wall');
        expect(rect.v0).toBe(0);
        expect(rect.v1).toBeCloseTo(shell.faceHeight, 12);
        expect(rect.u1 - rect.u0).toBeCloseTo(HOME_3D.cellWorld, 12);
    });
});

/**
 * A tall card, four cells high on a one-cell footprint, whose picture has a
 * see-through GAP: the middle columns of its bottom quarter, as between a
 * chair's legs. Row 0 of the data is the picture's top (`flipY`, as an
 * image texture reads).
 */
const TALL: FurnitureDef = {
    id: 'fixture_tall',
    name: 'Fixture tall',
    label: 'Fixture tall',
    nameKey: 'fixture.tall',
    frameType: ObjectFrameType.Single,
    baseTexture: 'Fixture_Tall.None',
    footprint: { w: 1, h: 1 },
    art: { w: 16, h: 64 },
    layer: 'object',
    rotations: 4,
    size: 'small',
    category: 'seating',
    source: 'wares',
    shopWeight: 0,
    tint: 0x8a6a3e,
    itemTexture: 'fixture',
};
const ART = { w: 16, h: 64 };
/** The gap: picture columns [GAP_X0, GAP_X1) of its bottom `GAP_ROWS` rows. */
const GAP_X0 = 4;
const GAP_X1 = 12;
const GAP_ROWS = 16;

function tallTexture(flipY = true): THREE.DataTexture {
    const data = new Uint8Array(ART.w * ART.h * 4).fill(255);
    for (let row = ART.h - GAP_ROWS; row < ART.h; row++) {
        for (let col = GAP_X0; col < GAP_X1; col++) data[(row * ART.w + col) * 4 + 3] = 0;
    }
    if (flipY) {
        const texture = new THREE.DataTexture(data, ART.w, ART.h);
        texture.flipY = true;
        return texture;
    }
    // The same picture stored bottom row first, as a DataTexture is by default.
    const flipped = new Uint8Array(data.length);
    const stride = ART.w * 4;
    for (let row = 0; row < ART.h; row++) flipped.set(data.subarray(row * stride, (row + 1) * stride), (ART.h - 1 - row) * stride);
    return new THREE.DataTexture(flipped, ART.w, ART.h);
}

const ANCHOR = { x: 3, y: 4 };
const TALL_ITEM: PlacedItem = { instanceId: 'fixture_tall-1', furnitureId: TALL.id, ...ANCHOR, rot: 0, layer: 'object' };
const FURNISHED: RoomLayout = { ...ROOM, placed: [TALL_ITEM] };

async function furnished(layout: RoomLayout = FURNISHED, flipY = true): Promise<Home3dRoom> {
    const room = new Home3dRoom(
        home3dShell(layout),
        home3dPieces(layout, id => (id === TALL.id ? TALL : undefined)),
        {
            floor: { art: null, repeatY: 1 },
            wall: { art: null, repeatY: 1 },
            trim: 0,
            furniture: piece => ({ kind: 'image', image: `objects/${piece.sheet}.png`, region: null }),
        },
        { load: () => Promise.resolve(tallTexture(flipY)) },
    );
    // The picture lands on a later tick; until then the card is not drawn.
    await new Promise(resolve => setTimeout(resolve, 0));
    return room;
}

/** Where a point on the tall card's picture (u across, v up, 0..1) is on screen, at this camera. */
function onCard(room: Home3dRoom, cam: THREE.Camera, u: number, v: number): { x: number; y: number } {
    const mesh = room.standingPieces().get(TALL_ITEM.instanceId)!;
    mesh.updateWorldMatrix(true, false);
    const box = new THREE.Box3().setFromBufferAttribute(mesh.geometry.getAttribute('position') as THREE.BufferAttribute);
    const local = new THREE.Vector3(box.min.x + u * (box.max.x - box.min.x), box.min.y + v * (box.max.y - box.min.y), 0);
    const ndc = mesh.localToWorld(local).project(cam);
    return { x: RECT.left + ((ndc.x + 1) / 2) * RECT.width, y: RECT.top + ((1 - ndc.y) / 2) * RECT.height };
}

describe('Home3dPicker.pickPiece — a click on a piece\'s picture', () => {
    const picker = new Home3dPicker();

    for (const [az, polar] of EVERY_STOP) {
        it(`aims a ray through a tall card's top at its anchor cell, not the floor behind it, at look ${az} and pitch ${polar}`, async () => {
            const room = await furnished();
            try {
                const cam = camera(az, polar);
                room.faceView(az);
                const top = onCard(room, cam, 0.5, 0.9);
                expect(top.x).toBeGreaterThan(RECT.left);
                expect(top.x).toBeLessThan(RECT.left + RECT.width);
                expect(top.y).toBeGreaterThan(RECT.top);
                expect(picker.pickPiece(cam, FURNISHED, RECT, top.x, top.y, room.standingPieces()))
                    .toEqual({ cell: ANCHOR, instanceId: TALL_ITEM.instanceId });
                // The floor alone aims somewhere else: the bug this pick fixes.
                expect(picker.pick(cam, FURNISHED, RECT, top.x, top.y)).not.toEqual(ANCHOR);
            } finally {
                room.dispose();
            }
        });

        it(`lets a ray through the card's see-through gap fall to the floor, at look ${az} and pitch ${polar}`, async () => {
            const room = await furnished();
            try {
                const cam = camera(az, polar);
                room.faceView(az);
                const gap = onCard(room, cam, 0.5, 0.12);
                const floor = picker.pick(cam, FURNISHED, RECT, gap.x, gap.y);
                expect(floor).not.toBeNull();
                expect(picker.pickPiece(cam, FURNISHED, RECT, gap.x, gap.y, room.standingPieces())).toEqual({ cell: floor, instanceId: null });
                // A leg beside the gap is the picture: the card again.
                const leg = onCard(room, cam, 1 / 16, 0.12);
                expect(picker.pickPiece(cam, FURNISHED, RECT, leg.x, leg.y, room.standingPieces())?.instanceId).toBe(TALL_ITEM.instanceId);
            } finally {
                room.dispose();
            }
        });
    }

    it('reads a picture stored bottom row first (a DataTexture\'s own order) the same way', async () => {
        const room = await furnished(FURNISHED, false);
        try {
            const cam = camera();
            room.faceView(STOPS.startYaw);
            const gap = onCard(room, cam, 0.5, 0.12);
            const top = onCard(room, cam, 0.5, 0.9);
            expect(picker.pickPiece(cam, FURNISHED, RECT, gap.x, gap.y, room.standingPieces())?.instanceId).toBeNull();
            expect(picker.pickPiece(cam, FURNISHED, RECT, top.x, top.y, room.standingPieces())?.instanceId).toBe(TALL_ITEM.instanceId);
        } finally {
            room.dispose();
        }
    });

    it('takes the NEAREST picture when one card stands in front of another', async () => {
        const behind: PlacedItem = { ...TALL_ITEM, instanceId: 'fixture_tall-2', y: ANCHOR.y - 2 };
        const layout: RoomLayout = { ...ROOM, placed: [behind, TALL_ITEM] };
        const room = await furnished(layout);
        try {
            const cam = camera(STOPS.startYaw, STOPS.pitchStops[STOPS.pitchStops.length - 1]);
            room.faceView(STOPS.startYaw);
            const front = onCard(room, cam, 0.5, 0.5);
            expect(picker.pickPiece(cam, layout, RECT, front.x, front.y, room.standingPieces())?.instanceId).toBe(TALL_ITEM.instanceId);
        } finally {
            room.dispose();
        }
    });

    it('sees no piece that is not drawn yet, or that the room no longer holds', async () => {
        const room = await furnished();
        try {
            const cam = camera();
            room.faceView(STOPS.startYaw);
            const top = onCard(room, cam, 0.5, 0.9);
            const floor = picker.pick(cam, FURNISHED, RECT, top.x, top.y);
            expect(picker.pickPiece(cam, { ...FURNISHED, placed: [] }, RECT, top.x, top.y, room.standingPieces())).toEqual({ cell: floor, instanceId: null });
            room.standingPieces().get(TALL_ITEM.instanceId)!.visible = false;
            expect(picker.pickPiece(cam, FURNISHED, RECT, top.x, top.y, room.standingPieces())).toEqual({ cell: floor, instanceId: null });
        } finally {
            room.dispose();
        }
    });

    it('hits a piece with no picture (its tint, while the art failed) on its bounds', () => {
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ alphaTest: 0.5 }));
        const hit = { object: mesh, uv: new THREE.Vector2(0.5, 0.1), distance: 1, point: new THREE.Vector3() } as THREE.Intersection;
        expect(home3dOpaqueAt(hit)).toBe(true);
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
    });
});
