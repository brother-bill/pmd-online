import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { flatPanelDepth } from '../../../../shared/config/flat-furniture-3d.config';
import { getFurnitureDef } from '../../../../shared/config/furniture-registry';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import type { PlacedItem, RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { isCrispDecal } from '../../../../shared/lib/three/crisp-surface';
import { STAGE_SET_CAMERA, STAGE_SET_MAX_AZIMUTH } from '../../../../shared/config/stage-set-camera.config';
import { HOME_3D_STAGE } from '../../config/home-3d-stage.config';
import type { RgbaImage } from '../../../../shared/lib/wardrobe/wardrobe-art';
import { home3dFurnitureArt } from './home-3d-art';
import { home3dPickCell, home3dPieces, home3dShell, type Home3dWallDecal } from './home-3d-layout';
import { home3dModelSpots } from './home-3d-models';
import { home3dPanelEdges, home3dPanelGeometry } from './home-3d-panel';
import { home3dPieceMesh, Home3dRoom, type Home3dModelSource, type Home3dTextureSource } from './home-3d-room';
import { useFurnitureShapes } from '../../../../../testing/furniture-shapes';

useFurnitureShapes();

/**
 * The room's wall pieces (#4720, the wall rows): 27 rows stand as lit
 * panels with depth, their edges cut from the picture's border, and three
 * hang their model on the face, hidden until it ships.
 */

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

function item(furnitureId: string, x: number, y: number): PlacedItem {
    return { instanceId: `${furnitureId}-${x}-${y}`, furnitureId, x, y, rot: 0, layer: getFurnitureDef(furnitureId)!.layer };
}

const PAINTING = item('painting_large', 2, 0);
const MIRROR = item('wall_mirror', 5, 0);
const WREATH = item('wall_wreath', 7, 0);
const BAG = item('explorer_bag', 9, 0);
const RUG = item('rug_round', 3, 3);
const ROOM: RoomLayout = { id: 'main', w: 12, h: 8, placed: [PAINTING, MIRROR, WREATH, BAG, RUG] };

const INK = [20, 20, 24, 255];
const COLORS: Readonly<Record<string, readonly number[]>> = {
    '.': [0, 0, 0, 0],
    k: INK,
    r: [200, 40, 40, 255],
    g: [40, 160, 60, 255],
};

/** A picture from rows of characters (`COLORS`), top row first, as PNG rows run. */
function picture(rows: readonly string[]): RgbaImage {
    const width = rows[0].length;
    const data = new Uint8Array(width * rows.length * 4);
    rows.forEach((row, y) => [...row].forEach((c, x) => data.set(COLORS[c], (y * width + x) * 4)));
    return { width, height: rows.length, data };
}

/** The picture as a loaded texture: a DataTexture's rows run bottom up. */
function texture(image: RgbaImage): THREE.DataTexture {
    const stride = image.width * 4;
    const data = new Uint8Array(image.data.length);
    for (let y = 0; y < image.height; y++) data.set(image.data.subarray(y * stride, (y + 1) * stride), (image.height - 1 - y) * stride);
    const out = new THREE.DataTexture(data, image.width, image.height);
    out.needsUpdate = true;
    return out;
}

/** Every picture 32 x 32, its left quarter clear and the rest red in an ink ring: the silhouette is not the canvas. */
function textures(): Home3dTextureSource {
    const rows = Array.from({ length: 32 }, (_, y) =>
        Array.from({ length: 32 }, (_, x) => (x < 8 ? '.' : x === 8 || x === 31 || y === 0 || y === 31 ? 'k' : 'r')).join(''));
    return { load: () => Promise.resolve(texture(picture(rows))) };
}

function room(layout: RoomLayout = ROOM, source = textures()): Home3dRoom {
    return new Home3dRoom(home3dShell(layout), home3dPieces(layout), {
        floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0x6b5a48,
        furniture: piece => home3dFurnitureArt(piece.sheet, piece.animated, () => undefined),
    }, source);
}

function meshOf(r: Home3dRoom, instanceId: string): THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial> {
    let found: THREE.Mesh | undefined;
    r.group.traverse(object => {
        if (object instanceof THREE.Mesh && object.userData['instanceId'] === instanceId) found ??= object;
    });
    if (!found) throw new Error(`no mesh for ${instanceId}`);
    return found as THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>;
}

function backWall(r: Home3dRoom): THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial[]> {
    return r.group.getObjectByName('home-3d-back-wall') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial[]>;
}

function wallPiece(id: string): Home3dWallDecal {
    const piece = home3dPieces(ROOM).find(p => p.furnitureId === id);
    if (piece?.kind !== 'wall') throw new Error(`no wall piece ${id}`);
    return piece;
}

/** Each triangle's normal by its winding, against the normal its vertices carry. */
function windingAgrees(geometry: THREE.BufferGeometry): boolean {
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    const index = geometry.getIndex()!;
    const [a, b, c, n] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let i = 0; i < index.count; i += 3) {
        a.fromBufferAttribute(position, index.getX(i));
        b.fromBufferAttribute(position, index.getX(i + 1));
        c.fromBufferAttribute(position, index.getX(i + 2));
        n.fromBufferAttribute(normal, index.getX(i));
        if (b.sub(a).cross(c.sub(a)).dot(n) <= 0) return false;
    }
    return true;
}

describe('a wall panel\'s cut (home3dPanelEdges, home3dPanelGeometry)', () => {
    it('stands an edge on every side of the silhouette, the hole of a ring included, one run per line and color', () => {
        const ring = picture(['rrrr', 'r..r', 'r..r', 'rrrr']);
        const edges = home3dPanelEdges(ring);
        expect(edges).toHaveLength(8);
        // The outside: four whole sides.
        expect(edges).toContainEqual(expect.objectContaining({ side: 'left', line: 0, from: 0, to: 4 }));
        expect(edges).toContainEqual(expect.objectContaining({ side: 'right', line: 4, from: 0, to: 4 }));
        expect(edges).toContainEqual(expect.objectContaining({ side: 'top', line: 0, from: 0, to: 4 }));
        expect(edges).toContainEqual(expect.objectContaining({ side: 'bottom', line: 4, from: 0, to: 4 }));
        // The hole's four, facing into it.
        expect(edges).toContainEqual(expect.objectContaining({ side: 'right', line: 1, from: 1, to: 3 }));
        expect(edges).toContainEqual(expect.objectContaining({ side: 'left', line: 3, from: 1, to: 3 }));
        expect(edges).toContainEqual(expect.objectContaining({ side: 'bottom', line: 1, from: 1, to: 3 }));
        expect(edges).toContainEqual(expect.objectContaining({ side: 'top', line: 3, from: 1, to: 3 }));
    });

    it('wears the body color inward past the outline ink, as a box\'s side does, and splits a run where it changes', () => {
        const framed = picture(['kkkkk', 'krrrk', 'kgggk', 'kkkkk']);
        const color = (x: number, y: number) => [...framed.data.subarray((y * 5 + x) * 4, (y * 5 + x) * 4 + 3)];
        const left = home3dPanelEdges(framed).filter(edge => edge.side === 'left');
        expect(left.map(edge => [edge.from, edge.to])).toEqual([[0, 1], [1, 2], [2, 3], [3, 4]]);
        // An all-ink row keeps its ink; the two body rows wear red and green, not the frame's outline.
        expect(color(left[0].texel.x, left[0].texel.y)).toEqual(INK.slice(0, 3));
        expect(color(left[1].texel.x, left[1].texel.y)).toEqual(COLORS['r'].slice(0, 3));
        expect(color(left[2].texel.x, left[2].texel.y)).toEqual(COLORS['g'].slice(0, 3));
        // A clear picture has no edges at all.
        expect(home3dPanelEdges(picture(['..', '..']))).toEqual([]);
    });

    it('stands its front at the piece\'s point and its edges back into the wall, every face wound to its own normal', () => {
        for (const id of ['banner', 'painting_large', 'wall_wreath']) {
            const piece = home3dPieces({ ...ROOM, placed: [item(id, 2, 0)] })[0] as Home3dWallDecal;
            const depth = HOME_3D.wallPanel.depth[flatPanelDepth(getFurnitureDef(id)!)!];
            for (const geometry of [home3dPanelGeometry(piece, null), home3dPanelGeometry(piece, picture(['.rr.', 'rrrr', 'r..r', 'rrrr']))]) {
                geometry.computeBoundingBox();
                const box = geometry.boundingBox!;
                expect(box.max.z, id).toBeCloseTo(0, 6);
                expect(box.min.z, id).toBeCloseTo(-(depth + HOME_3D.wallPanel.embed), 6);
                expect(box.max.x - box.min.x, id).toBeLessThanOrEqual(piece.w + 1e-9);
                expect(box.max.y - box.min.y, id).toBeLessThanOrEqual(piece.h + 1e-9);
                expect(windingAgrees(geometry), id).toBe(true);
                // The front is the one face at z 0 facing out; everything else is an edge, square to the wall.
                const normal = geometry.getAttribute('normal');
                let fronts = 0;
                for (let k = 0; k < normal.count; k++) {
                    if (normal.getZ(k) === 1) fronts++;
                    else expect(normal.getZ(k)).toBe(0);
                }
                expect(fronts).toBe(4);
                geometry.dispose();
            }
        }
    });

    it('reads the wall\'s occlusion at each vertex\'s own place on the face, a flipped panel mirrored', () => {
        const piece = wallPiece('painting_large');
        const uvAt = (x: number, y: number) => [x * 10, y * 10] as const;
        for (const flipX of [false, true]) {
            const geometry = home3dPanelGeometry({ ...piece, flipX }, null, { build: home3dPanelGeometry, occlusion: { map: new THREE.Texture(), uvAt } });
            const position = geometry.getAttribute('position');
            const uv1 = geometry.getAttribute('uv1');
            for (let k = 0; k < position.count; k++) {
                const x = piece.x + (flipX ? -position.getX(k) : position.getX(k));
                expect(uv1.getX(k)).toBeCloseTo(x * 10, 5);
                expect(uv1.getY(k)).toBeCloseTo((piece.y + position.getY(k)) * 10, 5);
            }
        }
    });
});

describe('wall panels in the room (#4720)', () => {
    it('stands each panel its depth class proud of the face, clear of it, its edges reaching on behind it', () => {
        const shell = home3dShell(ROOM);
        for (const [id, depth] of [['painting_large', 'framed'], ['wall_mirror', 'framed'], ['wall_wreath', 'relief']] as const) {
            const piece = wallPiece(id);
            expect(piece.panel).toEqual({ kind: depth, depth: HOME_3D.wallPanel.depth[depth] });
            expect(piece.z - shell.wallZ).toBeCloseTo(HOME_3D.wallPanel.depth[depth], 9);
        }
        // Every class stands clear of the face by more than the old decal's lift, thin the least.
        const { thin, framed, relief } = HOME_3D.wallPanel.depth;
        expect(thin).toBeGreaterThan(HOME_3D.wallDecalOffset);
        expect(thin).toBeLessThan(framed);
        expect(framed).toBeLessThan(relief);
        // The edges run on into the wall, never past its back.
        expect(HOME_3D.wallPanel.embed).toBeGreaterThan(0);
        expect(relief + HOME_3D.wallPanel.embed).toBeLessThan(HOME_3D.wallThickness);
    });

    it('draws a panel lit as the wall: its shadows received and none cast, its occlusion map on uv1, crisp-sampled', async () => {
        const r = room();
        try {
            await settle();
            const wall = backWall(r);
            const face = wall.material[4];
            expect(face.aoMap!.channel).toBe(1);
            expect(wall.geometry.getAttribute('uv1')).toBeDefined();
            for (const placed of [PAINTING, MIRROR, WREATH]) {
                const mesh = meshOf(r, placed.instanceId);
                expect(mesh.material, placed.furnitureId).toBeInstanceOf(THREE.MeshLambertMaterial);
                expect(mesh.material.constructor).toBe(face.constructor);
                expect(mesh.receiveShadow, placed.furnitureId).toBe(true);
                expect(wall.receiveShadow).toBe(true);
                expect(mesh.castShadow, placed.furnitureId).toBe(false);
                expect(mesh.material.aoMap, placed.furnitureId).toBe(face.aoMap);
                expect(isCrispDecal(mesh.material), placed.furnitureId).toBe(true);
                expect(mesh.material.map!.premultiplyAlpha).toBe(true);
                expect(mesh.visible).toBe(true);
                // The face's (u, v): from the left, and up from the floor, as the box lays its front.
                const shell = home3dShell(ROOM);
                const left = shell.floor.x - shell.floor.w / 2;
                mesh.updateWorldMatrix(true, false);
                const position = mesh.geometry.getAttribute('position');
                const uv1 = mesh.geometry.getAttribute('uv1');
                const at = new THREE.Vector3();
                for (let k = 0; k < position.count; k++) {
                    at.fromBufferAttribute(position, k).applyMatrix4(mesh.matrixWorld);
                    expect(uv1.getX(k)).toBeCloseTo((at.x - left) / shell.floor.w, 5);
                    expect(uv1.getY(k)).toBeCloseTo(at.y / shell.faceHeight, 5);
                }
            }
            expect(r.counts().wallDecals).toBe(4);
        } finally {
            r.dispose();
        }
    });

    it('cuts the edges to the picture once it is in: the clear quarter of the canvas stands no edge', async () => {
        const r = room();
        try {
            const before = meshOf(r, PAINTING.instanceId).geometry;
            before.computeBoundingBox();
            const piece = wallPiece('painting_large');
            expect(before.boundingBox!.min.x).toBeCloseTo(-piece.w / 2, 9);
            await settle();
            const mesh = meshOf(r, PAINTING.instanceId);
            expect(mesh.geometry).not.toBe(before);
            const position = mesh.geometry.getAttribute('position');
            const normal = mesh.geometry.getAttribute('normal');
            // Every edge vertex stands at or right of the art's own left edge, a quarter in.
            for (let k = 0; k < position.count; k++) {
                if (normal.getZ(k) === 1) continue;
                expect(position.getX(k)).toBeGreaterThanOrEqual(-piece.w / 4 - 1e-6);
            }
            expect(windingAgrees(mesh.geometry)).toBe(true);
        } finally {
            r.dispose();
        }
    });

    it('meets the wall with no gap at any stop: every edge runs from the front on into the wall', () => {
        const shell = home3dShell(ROOM);
        for (const placed of [PAINTING, MIRROR, WREATH]) {
            const piece = wallPiece(placed.furnitureId);
            const geometry = home3dPanelGeometry(piece, picture(['.rr.', 'rrrr', 'r..r', 'rrrr']));
            const position = geometry.getAttribute('position');
            const normal = geometry.getAttribute('normal');
            for (let k = 0; k < position.count; k++) {
                const z = piece.z + position.getZ(k);
                // An edge's vertices are on the front or inside the wall, never in its plane or floating clear of it.
                if (normal.getZ(k) === 0) expect(z === piece.z || z < shell.wallZ, placed.furnitureId).toBe(true);
            }
            geometry.dispose();
        }
        // From the room's own camera (yaw 0) to the widest stop any stage set may take, the strip of wall a
        // relief hides beside its edge is no wider than its depth: its edge covers it, and nothing shows between.
        for (const yaw of [0, ...STAGE_SET_CAMERA.stops, -STAGE_SET_MAX_AZIMUTH, STAGE_SET_MAX_AZIMUTH]) {
            expect(Math.tan(Math.abs(yaw)) * HOME_3D.wallPanel.depth.relief).toBeLessThanOrEqual(HOME_3D.wallPanel.depth.relief + 1e-9);
        }
        expect(HOME_3D_STAGE.pitch).toBeGreaterThan(0);
    });

    it('keeps the cell pick: a ray through a panel\'s middle lands on its own wall cell', () => {
        const shell = home3dShell(ROOM);
        for (const placed of [PAINTING, MIRROR, WREATH]) {
            const piece = wallPiece(placed.furnitureId);
            const hit = home3dPickCell(ROOM, { origin: { x: piece.x, y: piece.y, z: 5 }, direction: { x: 0, y: 0, z: -1 } });
            expect(hit, placed.furnitureId).toEqual({ x: Math.floor(placed.x + getFurnitureDef(placed.furnitureId)!.footprint.w / 2), y: 0 });
            expect(piece.y).toBeLessThan(shell.faceHeight);
        }
    });

    it('draws the editor\'s ghost of a panel as the panel, and a view with no wall (the camp) as the flat picture', () => {
        const piece = wallPiece('wall_mirror');
        const art = home3dFurnitureArt(piece.sheet, piece.animated, () => undefined);
        const ghost = home3dPieceMesh(piece, art, textures(), () => true, { opacity: 0.5, wall: { build: home3dPanelGeometry } });
        expect(ghost.geometry).not.toBeInstanceOf(THREE.PlaneGeometry);
        expect(isCrispDecal(ghost.material as THREE.Material)).toBe(true);
        const flat = home3dPieceMesh(piece, art, textures(), () => true, {});
        expect(flat.geometry).toBeInstanceOf(THREE.PlaneGeometry);
        ghost.geometry.dispose();
        flat.geometry.dispose();
    });
});

describe('wall models in the room (#4720)', () => {
    /** A bag 1 x 1.625 x 0.2: as tall as its picture is for its width. */
    const bag: Home3dModelSource = {
        load: () => Promise.resolve(new THREE.Mesh(new THREE.BoxGeometry(1, 1.625, 0.2), new THREE.MeshBasicMaterial())),
    };

    it('asks the row\'s own slot, hung where the 2D room hangs the picture', () => {
        const shell = home3dShell(ROOM);
        const piece = wallPiece('explorer_bag');
        expect(piece.pictureless).toBe(true);
        expect(piece.panel).toBeUndefined();
        const spot = home3dModelSpots(ROOM).find(s => s.instanceId === BAG.instanceId)!;
        expect(spot).toMatchObject({
            modelId: 'explorer_bag', x: piece.x, z: shell.wallZ, w: HOME_3D.cellWorld, d: HOME_3D.wallPanel.modelDepth,
            maxH: piece.h, heading: 0, wall: { y: piece.y - piece.h / 2 },
        });
        // The panels ask for nothing.
        expect(home3dModelSpots(ROOM).map(s => s.instanceId)).toEqual([BAG.instanceId]);
    });

    it('stands nothing while the slot is a placeholder: no model, and its picture never drawn', async () => {
        const r = room();
        try {
            r.syncModels(home3dModelSpots(ROOM), { load: () => Promise.resolve(null) });
            await settle();
            expect(r.modelled()).toEqual([]);
            expect(meshOf(r, BAG.instanceId).material.visible).toBe(false);
            expect(r.pieceObjects(BAG.instanceId)).toEqual([]);
        } finally {
            r.dispose();
        }
    });

    it('hangs a shipped model on the face: back flat on it, front +Z, fitted to the footprint\'s width and the art\'s height', async () => {
        const r = room();
        const shell = home3dShell(ROOM);
        const piece = wallPiece('explorer_bag');
        try {
            r.syncModels(home3dModelSpots(ROOM), bag);
            await settle();
            expect(r.modelled()).toEqual([BAG.instanceId]);
            const holder = r.group.getObjectByName(`home-3d-model:${BAG.instanceId}`)!;
            const box = new THREE.Box3().setFromObject(holder);
            expect(box.min.z).toBeCloseTo(shell.wallZ, 6);
            expect(box.max.z - box.min.z).toBeLessThanOrEqual(HOME_3D.wallPanel.modelDepth + 1e-6);
            expect(box.max.x - box.min.x).toBeCloseTo(HOME_3D.cellWorld, 6);
            expect((box.min.x + box.max.x) / 2).toBeCloseTo(piece.x, 6);
            expect(box.min.y).toBeCloseTo(piece.y - piece.h / 2, 6);
            expect(box.max.y).toBeCloseTo(piece.y + piece.h / 2, 6);
            expect(meshOf(r, BAG.instanceId).material.visible).toBe(false);
        } finally {
            r.dispose();
        }
    });

    it('never stretches a model: one too deep for the cap is shrunk whole and centered up the picture', async () => {
        const r = room({ ...ROOM, placed: [BAG] });
        const piece = wallPiece('explorer_bag');
        try {
            r.syncModels(home3dModelSpots({ ...ROOM, placed: [BAG] }), {
                load: () => Promise.resolve(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial())),
            });
            await settle();
            const box = new THREE.Box3().setFromObject(r.group.getObjectByName(`home-3d-model:${BAG.instanceId}`)!);
            const size = box.getSize(new THREE.Vector3());
            expect(size.x).toBeCloseTo(HOME_3D.wallPanel.modelDepth, 6);
            expect(size.y).toBeCloseTo(size.x, 6);
            expect(size.z).toBeCloseTo(size.x, 6);
            expect((box.min.y + box.max.y) / 2).toBeCloseTo(piece.y, 6);
        } finally {
            r.dispose();
        }
    });

    it('stands the ghost\'s model on the face too, as the placed piece will stand', async () => {
        const r = room({ ...ROOM, placed: [] });
        try {
            const spot = home3dModelSpots(ROOM).find(s => s.instanceId === BAG.instanceId)!;
            const model = await bag.load(spot.modelId);
            const holder = r.standGhostModel(model!, spot);
            expect(holder.position.y).toBeCloseTo(spot.wall!.y, 9);
            expect(holder.position.z).toBeCloseTo(spot.z, 9);
            holder.position.set(0, 0, 0);
            r.placeGhostModel(holder, spot);
            expect(holder.position.toArray()).toEqual([spot.x, spot.wall!.y, spot.z]);
        } finally {
            r.dispose();
        }
    });
});
