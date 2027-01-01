import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';

import { FURNITURE_REGISTRY } from '../../../../shared/config/furniture-registry';
import { BOX_FACE_FLOOR, BOX_INK_MAX } from '../../../../shared/lib/home-draw/box-views';
import type { PlacedItem } from '../../../../shared/lib/home-layout/placement';
import { turnOnPlan } from '../../../../shared/lib/three/grid-world';
import type { RgbaImage } from '../../../../shared/lib/wardrobe/wardrobe-art';
import { home3dBoxPixels } from './home-3d-box';
import { home3dPiece, type Home3dBox } from './home-3d-layout';
import { home3dOpaqueAt } from './home-3d-pick';
import { home3dPieceMesh } from './home-3d-piece-mesh';
import { useFurnitureShapes } from '../../../../../testing/furniture-shapes';

useFurnitureShapes();

/**
 * The 2026-11-19 room: a dresser, an upright piano and an aquarium against
 * the back wall each showed a flat near-black slab beside the front. Their
 * art is narrower than its canvas (the dresser's stops six source px short
 * of the left edge and seven of the right), and the back was an opaque
 * rectangle as wide as the canvas, in the front's commonest color, which on
 * a dark piece is its own outline ink. Seen past the front's clear margin,
 * that is the slab.
 *
 * Every case below builds the real mesh (atlas and geometry) for a real box
 * row, with synthetic art shaped like the trouble: wide, uneven margins, an
 * ink outline, and more ink than body so the commonest color IS ink.
 */

const INK = [30, 16, 13];
const BODY = [154, 100, 61];
const MARGIN_LEFT = 6;
const MARGIN_RIGHT = 7;

/** Wide-margin art: an ink-outlined body, every other row ink across. */
function wideMarginArt(width: number, height: number): RgbaImage {
    const data = new Uint8Array(width * height * 4);
    const first = MARGIN_LEFT;
    const last = width - 1 - MARGIN_RIGHT;
    for (let y = 0; y < height; y++) for (let x = first; x <= last; x++) {
        const outline = x === first || x === last || y === 0 || y === height - 1 || y % 2 === 0;
        data.set([...(outline ? INK : BODY), 255], (y * width + x) * 4);
    }
    return { width, height, data };
}

const cleanups: (() => void)[] = [];
afterEach(() => {
    for (const cleanup of cleanups.splice(0)) cleanup();
});

function boxFor(id: string, rot: PlacedItem['rot']): Home3dBox {
    const def = FURNITURE_REGISTRY[id];
    const item: PlacedItem = { instanceId: `${id}-${rot}`, furnitureId: id, x: 4, y: 2, rot, layer: def.layer };
    const piece = home3dPiece({ id: 'main', w: 12, h: 6, placed: [item] }, item);
    if (piece?.kind !== 'box') throw new Error(`${id} must be a box`);
    return piece;
}

async function meshFor(box: Home3dBox, image: RgbaImage) {
    const stride = image.width * 4;
    const rows = new Uint8Array(image.data.length);
    for (let y = 0; y < image.height; y++) rows.set(image.data.subarray(y * stride, (y + 1) * stride), y * stride);
    const source = new THREE.DataTexture(rows, image.width, image.height);
    source.flipY = true;
    const mesh = home3dPieceMesh(box, { kind: 'image', image: 'margins.png', region: null }, { load: () => Promise.resolve(source) }, () => true);
    await Promise.resolve();
    expect(mesh.visible).toBe(true);
    const material = mesh.material as THREE.MeshBasicMaterial;
    cleanups.push(() => { mesh.geometry.dispose(); material.dispose(); source.dispose(); });
    mesh.updateMatrixWorld(true);
    return { mesh, atlas: home3dBoxPixels(material.map!) };
}

const FACES = ['top', 'front', 'left', 'right', 'back'] as const;

/** Every atlas texel a quad's uv rectangle covers, under nearest sampling. */
function texelsOf(mesh: THREE.Mesh, atlas: RgbaImage, quad: number): number[][] {
    const uv = mesh.geometry.getAttribute('uv');
    const us = [0, 1, 2, 3].map(i => uv.getX(quad * 4 + i));
    const vs = [0, 1, 2, 3].map(i => uv.getY(quad * 4 + i));
    const x0 = Math.floor(Math.min(...us) * atlas.width + 1e-3);
    const x1 = Math.max(x0 + 1, Math.ceil(Math.max(...us) * atlas.width - 1e-3));
    const y0 = Math.floor((1 - Math.max(...vs)) * atlas.height + 1e-3);
    const y1 = Math.max(y0 + 1, Math.ceil((1 - Math.min(...vs)) * atlas.height - 1e-3));
    const texels: number[][] = [];
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        texels.push(Array.from(atlas.data.subarray((y * atlas.width + x) * 4, (y * atlas.width + x + 1) * 4)));
    }
    return texels;
}

const isBlack = (texel: number[]) => Math.max(texel[0], texel[1], texel[2]) <= BOX_INK_MAX;

/** A ray straight at the front, in the box's own frame (x across the art, y up), turned with it. */
function raysAtFront(mesh: THREE.Mesh, box: Home3dBox, x: number, y: number): THREE.Intersection[] {
    const origin = turnOnPlan(x, box.depth * 3, box.heading);
    const direction = turnOnPlan(0, -1, box.heading);
    const ray = new THREE.Raycaster(
        new THREE.Vector3(origin.x + mesh.position.x, y + mesh.position.y, origin.z + mesh.position.z),
        new THREE.Vector3(direction.x, 0, direction.z).normalize(),
    );
    return ray.intersectObject(mesh, false);
}

describe('3D box faces never draw opaque black beside wide-margin art', () => {
    for (const [id, height] of [['dresser', 37], ['piano_upright', 42], ['aquarium', 42]] as const) {
        it(`${id}: sides and back take the art's edge colors and silhouette at all four headings`, async () => {
            const image = wideMarginArt(48, height);
            for (const rot of [0, 1, 2, 3] as const) {
                const box = boxFor(id, rot);
                expect(box.heading).toBe(rot * 90);
                const { mesh, atlas } = await meshFor(box, image);
                for (const [quad, face] of FACES.entries()) {
                    const texels = texelsOf(mesh, atlas, quad);
                    const opaque = texels.filter(texel => texel[3] >= 128);
                    // No face samples a region that is all black and opaque.
                    if (opaque.length) expect(opaque.every(isBlack), `${id} rot ${rot} ${face}`).toBe(false);
                    if (face === 'left' || face === 'right' || face === 'back') {
                        expect(opaque.length, `${id} rot ${rot} ${face}`).toBeGreaterThan(0);
                        for (const texel of opaque) {
                            expect(Math.max(texel[0], texel[1], texel[2]), `${id} rot ${rot} ${face}`).toBeGreaterThanOrEqual(BOX_FACE_FLOOR);
                        }
                    }
                }
                // The back is the front's silhouette, mirrored: clear wherever the front is.
                const backRows = Math.round(texelsOf(mesh, atlas, 4).length / image.width);
                for (let y = 0; y < backRows; y++) for (let x = 0; x < image.width; x++) {
                    const front = image.width - 1 - x;
                    const opaque = atlas.data[(y * atlas.width + image.width + x) * 4 + 3] >= 128;
                    expect(opaque, `${id} rot ${rot} back ${x},${y}`).toBe(front >= MARGIN_LEFT && front <= image.width - 1 - MARGIN_RIGHT);
                }
                // The sides stand on the art's edges, not the canvas's.
                const position = mesh.geometry.getAttribute('position');
                const across = (vertex: number) => {
                    const back = turnOnPlan(position.getX(vertex), position.getZ(vertex), -box.heading);
                    return back.x;
                };
                const pxToWorld = box.w / image.width;
                expect(across(8)).toBeCloseTo(-box.w / 2 + MARGIN_LEFT * pxToWorld, 6);
                expect(across(12)).toBeCloseTo(box.w / 2 - MARGIN_RIGHT * pxToWorld, 6);
                // Straight through the margin beside the front: nothing opaque, on any face.
                for (const column of [1, MARGIN_LEFT - 1, image.width - MARGIN_RIGHT, image.width - 2]) {
                    const x = -box.w / 2 + (column + 0.5) * pxToWorld;
                    expect(raysAtFront(mesh, box, x, box.height / 2).filter(home3dOpaqueAt), `${id} rot ${rot} col ${column}`).toEqual([]);
                }
                // Through the body: the front, opaque.
                const hit = raysAtFront(mesh, box, 0, box.height / 2).find(home3dOpaqueAt);
                expect(hit?.faceIndex === 2 || hit?.faceIndex === 3, `${id} rot ${rot}`).toBe(true);
            }
        });
    }

    it('does not draw a side or back whose source strip is fully transparent', async () => {
        const image = wideMarginArt(48, 37);
        const box = boxFor('dresser', 0);
        // Clear everything below the top: the front strip has no texel left.
        const top = Math.floor(box.cut.top * image.height / 25);
        image.data.fill(0, top * image.width * 4);
        const { mesh, atlas } = await meshFor(box, image);
        for (const quad of [2, 3, 4]) {
            expect(texelsOf(mesh, atlas, quad).every(texel => texel[3] === 0), FACES[quad]).toBe(true);
        }
    });
});
