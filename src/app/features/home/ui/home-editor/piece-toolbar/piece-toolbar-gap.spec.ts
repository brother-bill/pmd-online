/**
 * The piece toolbar sits JUST over its piece (8-16 real px), at every zoom,
 * and flips below when there is no room above: a low piece and a tall one,
 * in the 3D room and the 2D room.
 *
 * After #1633 the bar over a driftwood table (cell 3,2) floated ~220 px
 * above it at 2560x1440, ~70 px on a phone: the view measured the piece's
 * PICTURE (a turnaround card whose top 40% is empty canvas) while the room
 * drew its model, 0.85 of a cell high. The 3D chain here is the room's own:
 * a real `Home3dRoom` standing models through `home3dStandModel`, the
 * room's default stage pose, `visibleScreenBox` over `pieceObjects` (what
 * `Home3dScene.pieceScreenBox` runs), `home3dClientBox`, then the bar's own
 * placement through the surface's zoom (`pieceToolbarLocalBox`,
 * `libGameActionBarPlacement`, `PIECE_TOOLBAR_GAP_PX`). The yard runs the
 * same helper over its props' `pieceObjects` (`Camp3dScene.pieceScreenBox`).
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { libGameActionBarPlacement } from '@singularity/ngx-ui';

import { HOME_3D } from '../../../../../shared/config/home-3d.config';
import type { PlacedItem, RoomLayout } from '../../../../../shared/lib/home-layout/placement';
import { placeOrbitCamera } from '../../../../../shared/lib/three/orbit-placement';
import { canvasPointOf, visibleScreenBox, type ScreenBox } from '../../../../../shared/lib/three/visible-bounds';
import { HOME_3D_STAGE } from '../../../config/home-3d-stage.config';
import { frameOpaqueRows, opaqueEdges2d, pieceArtEdges, pieceToolbarBox2d, type OpaqueFrameLike } from '../../../lib/piece-toolbar-anchor-2d';
import { home3dClientBox, home3dScreenBox } from '../../../view-3d/home/home-3d-editor-surface';
import { home3dFrameDistance } from '../../../view-3d/home/home-3d-frame';
import { home3dPiece, home3dPieceCorners, home3dPieces, home3dShell } from '../../../view-3d/home/home-3d-layout';
import { home3dModelSpots } from '../../../view-3d/home/home-3d-models';
import { Home3dRoom, type Home3dModelSource } from '../../../view-3d/home/home-3d-room';
import { PIECE_TOOLBAR_GAP_PX, pieceToolbarLocalBox } from './home-piece-toolbar.component';

const table: PlacedItem = { instanceId: 'drift-1', furnitureId: 'driftwood_table', x: 3, y: 2, rot: 0, layer: 'object' };
const clock: PlacedItem = { instanceId: 'clock-1', furnitureId: 'extra_grandfather_clock', x: 6, y: 2, rot: 0, layer: 'object' };
const ROOM: RoomLayout = { id: 'main', w: 8, h: 6, placed: [table, clock] };

/** Model stand-ins shaped like each piece: a wide low table, a narrow tall clock. */
const models: Home3dModelSource = {
    load: id => Promise.resolve(new THREE.Mesh(
        id === 'driftwood_table' ? new THREE.BoxGeometry(1, 0.35, 0.66) : new THREE.BoxGeometry(0.5, 1.6, 0.4),
        new THREE.MeshBasicMaterial(),
    )),
};

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

/** The gap is held to this, in real px. */
const GAP_MIN = 8;
const GAP_MAX = 16;

/** The bar as it measures on screen: six 44 real px buttons and their padding, in real px. */
const BAR_REAL = { width: 6 * 44 + 7 * 4, height: 44 + 8 };

/** A viewport and the surface's zoom on it (the full view's `zoom`, the UI magnification). */
const SCREENS = [
    { name: '2560x1440', width: 2560, height: 1440, zoom: 1440 / 1080 },
    { name: '390x844 phone', width: 390, height: 844, zoom: 1 },
] as const;

/** Zoom steps from the default framing: all the way in, default, all the way out. */
const DISTANCE_SCALES = [0.55, 1, 1.6] as const;

async function standRoom(): Promise<Home3dRoom> {
    const room = new Home3dRoom(home3dShell(ROOM), home3dPieces(ROOM), {
        floor: { art: null, repeatY: 1 },
        wall: { art: null, repeatY: 1 },
        trim: 0,
        furniture: () => null,
    }, { load: () => Promise.reject(new Error('no art in this spec')) });
    room.syncModels(home3dModelSpots(ROOM), models);
    await settle();
    room.group.updateMatrixWorld(true);
    return room;
}

function stageCamera(width: number, height: number, scale: number): THREE.PerspectiveCamera {
    const shell = home3dShell(ROOM);
    const aspect = width / height;
    const dist = home3dFrameDistance(shell, { pitches: [HOME_3D_STAGE.pitch], aspect, fitWidth: true }) * scale;
    const camera = new THREE.PerspectiveCamera(HOME_3D.cameraFovDeg, aspect, HOME_3D.cameraNear, HOME_3D.cameraFar);
    placeOrbitCamera(camera, new THREE.Vector3(shell.centre.x, shell.centre.y, shell.centre.z), { dist, polar: HOME_3D_STAGE.pitch, az: 0 });
    camera.updateProjectionMatrix();
    return camera;
}

/** Each drawn vertex's screen y, measured here on its own: the silhouette the eye sees. */
function silhouette(objects: readonly THREE.Object3D[], camera: THREE.Camera, width: number, height: number): { top: number; bottom: number } {
    let top = Infinity;
    let bottom = -Infinity;
    const point = new THREE.Vector3();
    for (const object of objects) object.traverse(node => {
        const mesh = node as THREE.Mesh;
        if (!mesh.isMesh) return;
        const position = mesh.geometry.getAttribute('position');
        for (let i = 0; i < position.count; i++) {
            const at = canvasPointOf(point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld), camera, width, height);
            if (!at) continue;
            top = Math.min(top, at.y);
            bottom = Math.max(bottom, at.y);
        }
    });
    return { top, bottom };
}

/**
 * Where the bar stands for a client-px anchor, in real px, inside a host box
 * at `host` drawn at `zoom`: the component's own arithmetic, then ngx-ui's.
 */
function barFor(anchor: ScreenBox, host: { left: number; top: number; width: number; height: number }, zoom: number) {
    const local = pieceToolbarLocalBox(anchor, host, zoom);
    const bar = { width: BAR_REAL.width / zoom, height: BAR_REAL.height / zoom };
    const at = libGameActionBarPlacement(local, bar, { left: 0, top: 0, width: host.width / zoom, height: host.height / zoom }, PIECE_TOOLBAR_GAP_PX / zoom);
    return { side: at.side, top: host.top + at.top * zoom, bottom: host.top + (at.top + bar.height) * zoom };
}

describe('the piece toolbar sits just over its piece (8-16 px, every zoom)', () => {
    it('holds its gap inside 8-16 real px', () => {
        expect(PIECE_TOOLBAR_GAP_PX).toBeGreaterThanOrEqual(GAP_MIN);
        expect(PIECE_TOOLBAR_GAP_PX).toBeLessThanOrEqual(GAP_MAX);
    });

    for (const screen of SCREENS) {
        for (const scale of DISTANCE_SCALES) {
            it(`3D room, ${screen.name}, distance x${scale}: just over the low table's model and the tall clock's`, async () => {
                const room = await standRoom();
                const camera = stageCamera(screen.width, screen.height, scale);
                const host = { left: 0, top: 0, width: screen.width, height: screen.height };
                for (const item of [table, clock]) {
                    const objects = room.pieceObjects(item.instanceId);
                    // The model stands, the picture is hidden behind it.
                    expect(objects.map(o => o.name)).toEqual([`home-3d-model:${item.instanceId}`]);
                    const box = visibleScreenBox(objects, p => canvasPointOf(p, camera, screen.width, screen.height))!;
                    const seen = silhouette(objects, camera, screen.width, screen.height);
                    expect(box.top).toBeCloseTo(seen.top, 6);
                    const bar = barFor(home3dClientBox(box, host, 1), host, screen.zoom);
                    expect(bar.side).toBe('above');
                    const gap = seen.top - bar.bottom;
                    expect(gap, `${item.furnitureId} gap`).toBeGreaterThanOrEqual(GAP_MIN - 1);
                    expect(gap, `${item.furnitureId} gap`).toBeLessThanOrEqual(GAP_MAX + 1);
                }
                room.dispose();
            });
        }
    }

    it('3D room at 2560x1440: the picture the old anchor measured stood well over the low table\'s model (the #1633 regression)', async () => {
        const room = await standRoom();
        const camera = stageCamera(2560, 1440, 1);
        const project = (p: THREE.Vector3Like) => canvasPointOf(p, camera, 2560, 1440);
        const model = visibleScreenBox(room.pieceObjects(table.instanceId), p => project(p))!;
        const picture = home3dScreenBox(home3dPieceCorners(home3dPiece(ROOM, table)!), project)!;
        expect(model.top - picture.top).toBeGreaterThan(40);
        room.dispose();
    });

    it('3D room: flips below the piece when there is no room above, the same gap off its base', async () => {
        const room = await standRoom();
        const camera = stageCamera(2560, 1440, 1);
        const objects = room.pieceObjects(table.instanceId);
        const box = visibleScreenBox(objects, p => canvasPointOf(p, camera, 2560, 1440))!;
        const seen = silhouette(objects, camera, 2560, 1440);
        // The host box starts just over the piece: no room above it.
        const host = { left: 0, top: box.top - 20, width: 2560, height: 1440 - (box.top - 20) };
        const bar = barFor(home3dClientBox(box, { left: 0, top: 0 }, 1), host, 1440 / 1080);
        expect(bar.side).toBe('below');
        const gap = bar.top - seen.bottom;
        expect(gap).toBeGreaterThanOrEqual(GAP_MIN - 1);
        expect(gap).toBeLessThanOrEqual(GAP_MAX + 1);
        room.dispose();
    });
});

/** A frame whose art fills rows [top, bottom) of `height`, read through a stand-in canvas. */
function paintedFrame(height: number, top: number, bottom: number): { frame: OpaqueFrameLike; doc: Document } {
    const width = 4;
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let y = top; y < bottom; y++) for (let x = 0; x < width; x++) rgba[(y * width + x) * 4 + 3] = 255;
    const context = {
        canvas: { width: 0, height: 0 },
        drawImage: () => undefined,
        getImageData: () => ({ data: rgba }),
    };
    const doc = { createElement: () => ({ getContext: () => context }) } as unknown as Document;
    const frame: OpaqueFrameLike = { source: { image: {} }, cutX: 0, cutY: 0, cutWidth: width, cutHeight: height, realHeight: height, trimmed: false };
    return { frame, doc };
}

describe('the 2D room: the bar stands on the art, not its empty canvas nor the floor cell', () => {
    // World px to client px at 2560x1440: the room's camera zoom times the canvas's scale.
    const PX = 6;
    const cases = [
        // The driftwood table's turnaround frame: 68 px, art in rows 28-67, drawn 45.5 px tall on a 2x2 footprint.
        { name: 'low table', frame: [68, 28, 67] as const, drawn: { left: 100, top: 100, right: 145.5, bottom: 145.5 }, footprint: { left: 100, top: 113.5, right: 148, bottom: 145.5 } },
        // A clock 26 px tall on one cell, art from row 1.
        { name: 'tall clock', frame: [26, 1, 26] as const, drawn: { left: 200, top: 100, right: 216, bottom: 126 }, footprint: { left: 200, top: 102, right: 224, bottom: 126 } },
    ];
    for (const c of cases) {
        it(`${c.name}: 8-16 px over its opaque top`, () => {
            const [height, top, bottom] = c.frame;
            const { frame, doc } = paintedFrame(height, top, bottom);
            const rows = frameOpaqueRows(frame, doc);
            expect(rows).toEqual({ top, bottom, height });
            const art = opaqueEdges2d(c.drawn, rows);
            const world = pieceToolbarBox2d(c.footprint, art, null);
            const client = { left: world.left * PX, top: world.top * PX, right: world.right * PX, bottom: world.bottom * PX };
            const artTop = art.top * PX;
            const bar = barFor(client, { left: 0, top: 0, width: 2560, height: 1440 }, 1440 / 1080);
            expect(bar.side).toBe('above');
            expect(artTop - bar.bottom).toBeGreaterThanOrEqual(GAP_MIN - 1);
            expect(artTop - bar.bottom).toBeLessThanOrEqual(GAP_MAX + 1);
            // Flipped, it clears the outline's base too.
            const flipped = barFor(client, { left: 0, top: client.top - 20, width: 2560, height: 1440 - (client.top - 20) }, 1440 / 1080);
            expect(flipped.side).toBe('below');
            const base = Math.max(art.bottom, c.footprint.bottom) * PX;
            expect(flipped.top - base).toBeGreaterThanOrEqual(GAP_MIN - 1);
            expect(flipped.top - base).toBeLessThanOrEqual(GAP_MAX + 1);
        });
    }

    it('carrying: stands over the outline and its "fits" words, which it must not cover', () => {
        const outline = { left: 10, top: 20, right: 34, bottom: 44 };
        const words = { left: 12, top: 12, right: 32, bottom: 18 };
        expect(pieceToolbarBox2d(outline, null, words)).toEqual({ left: 10, top: 12, right: 34, bottom: 44 });
        expect(pieceToolbarBox2d(outline, null, null)).toEqual(outline);
    });

    it('keeps the whole picture when its texels cannot be read, and reads a frame once', () => {
        const { frame } = paintedFrame(10, 2, 10);
        const blind = { createElement: () => ({ getContext: () => null }) } as unknown as Document;
        expect(frameOpaqueRows(frame, blind)).toBeNull();
        // Cached on the frame: a later readable document does not re-read it.
        expect(frameOpaqueRows(frame, paintedFrame(10, 2, 10).doc)).toBeNull();
        const sprite = { getBounds: () => ({ left: 0, top: 0, right: 10, bottom: 10 }), frame };
        expect(pieceArtEdges(sprite)).toEqual({ left: 0, top: 0, right: 10, bottom: 10 });
    });

    it('adds an atlas trim back: rows count from the frame\'s real top', () => {
        const { frame, doc } = paintedFrame(20, 5, 20);
        const trimmed: OpaqueFrameLike = { ...frame, trimmed: true, realHeight: 40, data: { spriteSourceSize: { y: 10 } } };
        expect(frameOpaqueRows(trimmed, doc)).toEqual({ top: 15, bottom: 30, height: 40 });
    });
});
