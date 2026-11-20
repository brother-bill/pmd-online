import { createHash } from 'node:crypto';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';

import untrimmed from '../../../../../testing/fixtures/held-furniture-renderer-proof/dining-untrimmed.json';
import cropped from '../../../../../testing/fixtures/held-furniture-renderer-proof/dining-cropped-rejected.json';
import { FURNITURE_REGISTRY } from '../../../../shared/config/furniture-registry';
import type { FurnitureDef } from '../../../../shared/config/furniture-registry';
import type { PlacedItem, RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { auditRow, measureSilhouette } from '../../lib/projection-audit';
import type { RgbaImage } from '../../../../shared/lib/wardrobe/wardrobe-art';
import { home3dBoxFaces, home3dPiece, HOME_3D_WORLD_PER_PX } from './home-3d-layout';
import type { Home3dBox } from './home-3d-layout';
import { home3dBoxPixels } from './home-3d-box';
import { home3dOpaqueAt } from './home-3d-pick';
import { home3dPieceMesh } from './home-3d-room';

const cleanups: (() => void)[] = [];
afterEach(() => {
    for (const cleanup of cleanups.splice(0).reverse()) cleanup();
    vi.restoreAllMocks();
});

function decoded(record: { width: number; height: number; rgba_base64: string; rgba_sha256: string }): RgbaImage {
    const data = Uint8Array.from(atob(record.rgba_base64), char => char.charCodeAt(0));
    expect(createHash('sha256').update(data).digest('hex')).toBe(record.rgba_sha256);
    return { width: record.width, height: record.height, data };
}

/** Synthetic pixel labels; no generated or accepted furniture art. */
function synthetic(): RgbaImage {
    const width = 48;
    const height = 28;
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const rgba = y < 10 ? [17, 23, 31, 0]
            : y < 20 ? [200, 30, 10, 255]
            : y === 27 ? [20, 120, 50, 255] : [30, 60, 160, 255];
        data.set(rgba, (y * width + x) * 4);
    }
    return { width, height, data };
}

function definition(height = 19, cut = 13.5): FurnitureDef {
    return {
        ...FURNITURE_REGISTRY['dining_table'],
        id: 'synthetic-source-proof', rotations: 4,
        art: { w: 32, h: height }, boxTop: cut,
    };
}

function boxFor(rot: PlacedItem['rot'], def = definition()): Home3dBox {
    const item: PlacedItem = { instanceId: 'source-proof', furnitureId: def.id, x: 2, y: 2, rot, layer: 'object' };
    const room: RoomLayout = { id: 'proof', w: 8, h: 6, placed: [item] };
    const piece = home3dPiece(room, item, id => id === def.id ? def : undefined);
    if (piece?.kind !== 'box') throw new Error('Synthetic lookup must produce the actual box path');
    return piece;
}

function textureFor(image: RgbaImage, flipY: boolean): THREE.DataTexture {
    const stride = image.width * 4;
    const data = new Uint8Array(image.data.length);
    for (let y = 0; y < image.height; y++) {
        const sourceY = flipY ? y : image.height - 1 - y;
        data.set(image.data.subarray(sourceY * stride, (sourceY + 1) * stride), y * stride);
    }
    const texture = new THREE.DataTexture(data, image.width, image.height);
    texture.flipY = flipY;
    cleanups.push(() => texture.dispose());
    return texture;
}

async function loaded(box: Home3dBox, image: RgbaImage, flipY: boolean) {
    const source = textureFor(image, flipY);
    const mesh = home3dPieceMesh(box, { kind: 'image', image: 'diagnostic-only.png', region: null }, {
        load: () => Promise.resolve(source),
    }, () => true);
    expect(mesh.visible).toBe(false);
    await Promise.resolve();
    expect(mesh.visible).toBe(true);
    const material = mesh.material as THREE.MeshBasicMaterial;
    expect(material.map).toBeInstanceOf(THREE.DataTexture);
    expect(material.map).not.toBe(source);
    expect(mesh.geometry.getAttribute('position').count).toBe(20);
    expect(mesh.geometry.getIndex()!.count).toBe(30);
    cleanups.push(() => { mesh.geometry.dispose(); material.dispose(); });
    return { mesh, source, material };
}

function rgbaAt(image: RgbaImage, x: number, y: number): number[] {
    return Array.from(image.data.subarray((y * image.width + x) * 4, (y * image.width + x + 1) * 4));
}

/**
 * Experimental test-only top-UV edit. This is NOT an available production
 * option or accepted renderer correction. Invalid experiments must fail.
 */
function insetForProof(mesh: THREE.Mesh, box: Home3dBox, image: RgbaImage, inset: number): void {
    const sourceCut = box.cut.top * image.height / (box.h / HOME_3D_WORLD_PER_PX);
    if (!Number.isInteger(inset) || inset <= 0 || inset >= sourceCut) throw new Error('invalid source interval');
    for (let y = 0; y < inset; y++) for (let x = 0; x < image.width; x++) {
        if (image.data[(y * image.width + x) * 4 + 3] !== 0) throw new Error('discarded alpha is nonzero');
    }
    const first = home3dBoxFaces(box).findIndex(face => face.face === 'top') * 4;
    if (first < 0) throw new Error('actual top face missing');
    const uv = mesh.geometry.getAttribute('uv');
    uv.setY(first + 2, 1 - inset / image.height);
    uv.setY(first + 3, 1 - inset / image.height);
    uv.needsUpdate = true;
}

function hitsThroughRearTop(mesh: THREE.Mesh, box: Home3dBox): THREE.Intersection[] {
    const turn = (point: THREE.Vector3) => {
        for (let i = 0; i < box.rot; i++) [point.x, point.z] = [-point.z, point.x];
        return point.add(mesh.position);
    };
    const origin = turn(new THREE.Vector3(0, box.height + box.depth * 2, box.depth * 2));
    const target = turn(new THREE.Vector3(0, box.height / 2, -box.depth / 2));
    mesh.updateMatrixWorld(true);
    return new THREE.Raycaster(origin, target.sub(origin).normalize()).intersectObject(mesh, false);
}

describe('held furniture source-path proof, not art acceptance', () => {
    it('normalizes both DataTexture row conventions without losing small alpha values', () => {
        const image = synthetic();
        for (const [index, alpha] of [0, 1, 127, 128, 255].entries()) image.data[index * 4 + 3] = alpha;
        for (const flipY of [false, true]) {
            expect(home3dBoxPixels(textureFor(image, flipY))).toEqual(image);
        }
    });

    it('characterizes the canvas reader only, without treating a jsdom mock as browser rendering', () => {
        const image = synthetic();
        const drawImage = vi.fn();
        const getImageData = vi.fn(() => ({ data: new Uint8ClampedArray(image.data) }));
        const context = { drawImage, getImageData, imageSmoothingEnabled: true } as unknown as CanvasRenderingContext2D;
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context);
        const canvas = document.createElement('canvas');
        canvas.width = image.width; canvas.height = image.height;
        const texture = new THREE.Texture(canvas);
        cleanups.push(() => texture.dispose());
        expect(home3dBoxPixels(texture)).toEqual(image);
        expect(drawImage).toHaveBeenCalledWith(canvas, 0, 0);
        expect(getImageData).toHaveBeenCalledWith(0, 0, image.width, image.height);
        expect(context.imageSmoothingEnabled).toBe(false);
    });

    it('isolates top coverage through actual five-face mesh, material, atlas and alpha picking', async () => {
        const image = synthetic();
        for (const rot of [0, 1, 2, 3] as const) for (const flipY of [false, true]) {
            const box = boxFor(rot);
            const { mesh, material } = await loaded(box, image, flipY);
            const geometry = mesh.geometry;
            const before = geometry.clone();
            cleanups.push(() => before.dispose());
            const map = material.map!;
            const atlas = home3dBoxPixels(map);
            expect(atlas.width).toBe(image.width * 2 + 2);
            for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
                expect(rgbaAt(atlas, x, y)).toEqual(rgbaAt(image, x, y));
            }
            expect(rgbaAt(atlas, image.width, 0)).toEqual([99, 90, 99, 255]);
            expect(rgbaAt(atlas, image.width + 1, 1)).toEqual([20, 39, 104, 255]);
            expect(geometry.getAttribute('uv').getX(2)).toBe(Math.fround(image.width / (image.width * 2 + 2)));
            expect(geometry.getAttribute('uv').getY(2)).toBe(1);
            const initialHits = hitsThroughRearTop(mesh, box);
            expect(initialHits[0].faceIndex!).toBeLessThan(2);
            expect(home3dOpaqueAt(initialHits[0])).toBe(false);
            expect(initialHits.find(home3dOpaqueAt)!.faceIndex!).toBeGreaterThanOrEqual(8);
            insetForProof(mesh, box, image, 10);
            const changedHits = hitsThroughRearTop(mesh, box);
            expect(changedHits.find(home3dOpaqueAt)!.faceIndex!).toBeLessThan(2);
            expect(material.map).toBe(map);
            expect(home3dBoxPixels(map)).toEqual(atlas);
            for (const [name, attribute] of Object.entries(before.attributes)) {
                if (name !== 'uv') expect(Array.from(geometry.getAttribute(name).array)).toEqual(Array.from(attribute.array));
            }
            expect(geometry.hasAttribute('normal')).toBe(before.hasAttribute('normal'));
            expect(Array.from(geometry.getIndex()!.array)).toEqual(Array.from(before.getIndex()!.array));
            const uv = geometry.getAttribute('uv');
            const oldUv = before.getAttribute('uv');
            for (let index = 0; index < uv.count; index++) {
                expect(uv.getX(index)).toBe(oldUv.getX(index));
                if (index === 2 || index === 3) expect(uv.getY(index)).toBeCloseTo(1 - 10 / image.height, 6);
                else expect(uv.getY(index)).toBe(oldUv.getY(index));
            }
            geometry.computeBoundingBox(); before.computeBoundingBox();
            expect(geometry.boundingBox).toEqual(before.boundingBox);
            expect(box.height / HOME_3D_WORLD_PER_PX).toBe(5.5);
        }
    });

    it('rejects unsafe diagnostic insets including tiny or partial-width alpha and the cut boundary', async () => {
        const image = synthetic();
        const box = boxFor(0);
        const { mesh } = await loaded(box, image, true);
        const sourceCut = box.cut.top * image.height / (box.h / HOME_3D_WORLD_PER_PX);
        for (const inset of [-1, 0, 0.5, Number.NaN, Number.POSITIVE_INFINITY, sourceCut, Math.ceil(sourceCut)]) {
            expect(() => insetForProof(mesh, box, image, inset)).toThrow('invalid source interval');
        }
        for (const alpha of [1, 127, 128, 255]) {
            const partiallyOpaque = { ...image, data: new Uint8Array(image.data) };
            partiallyOpaque.data[(3 * image.width + image.width - 1) * 4 + 3] = alpha;
            expect(() => insetForProof(mesh, box, partiallyOpaque, 10)).toThrow('discarded alpha is nonzero');
        }
        expect(1 - 10 / image.height).not.toBe(1 - 10 / (box.h / HOME_3D_WORLD_PER_PX));
    });

    it('corroborates the retained rejected pixels without changing their cut, geometry or atlas', async () => {
        const image = decoded(untrimmed);
        expect(image.width).toBe(48); expect(image.height).toBe(28);
        for (let index = 3; index < 10 * image.width * 4; index += 4) expect(image.data[index]).toBe(0);
        for (const rot of [0, 1, 2, 3] as const) {
            const box = boxFor(rot);
            const { mesh, material } = await loaded(box, image, false);
            const before = mesh.geometry.clone();
            cleanups.push(() => before.dispose());
            const atlas = home3dBoxPixels(material.map!);
            const initial = hitsThroughRearTop(mesh, box);
            expect(home3dOpaqueAt(initial[0])).toBe(false);
            // The back is cut to the front's silhouette, so between the legs
            // the ray now passes clean through: no opaque top before the inset.
            expect(initial.find(home3dOpaqueAt)?.faceIndex ?? Infinity).toBeGreaterThanOrEqual(8);
            insetForProof(mesh, box, image, 10);
            expect(hitsThroughRearTop(mesh, box).find(home3dOpaqueAt)!.faceIndex!).toBeLessThan(2);
            expect(Array.from(mesh.geometry.getAttribute('position').array)).toEqual(Array.from(before.getAttribute('position').array));
            expect(home3dBoxPixels(material.map!)).toEqual(atlas);
            expect(box.cut).toEqual({ top: 13.5, bottom: 19 });
            expect(box.height / HOME_3D_WORLD_PER_PX).toBe(5.5);
        }
    });

    it('retains the old crop as rejected: same remaining pixels but different standing geometry and a shallow audit', () => {
        const original = decoded(untrimmed);
        const trimmed = decoded(cropped);
        expect(Array.from(original.data.subarray(10 * original.width * 4))).toEqual(Array.from(trimmed.data));
        const height = 19 * 18 / 28;
        const oldBox = boxFor(0);
        const changedBox = boxFor(0, definition(height, 7));
        expect(oldBox.height).not.toBe(changedBox.height);
        expect(changedBox.height / HOME_3D_WORLD_PER_PX).toBeCloseTo(5.214285714285714);
        const audit = auditRow(definition(height, 7), measureSilhouette(trimmed));
        expect(audit.findings.some(finding => finding.rule === 'shallow')).toBe(true);
        for (let row = 10; row < 28; row++) {
            const before = -19 + (row + 0.5) * 19 / 28;
            const after = -height + (row - 10 + 0.5) * height / 18;
            expect(after).toBeCloseTo(before, 12);
        }
    });

    it('promotes the live dining table to a box only on its accepted front-on redraw (2026-10-16)', () => {
        const item: PlacedItem = { instanceId: 'live', furnitureId: 'dining_table', x: 2, y: 2, rot: 0, layer: 'object' };
        expect(FURNITURE_REGISTRY['dining_table'].baseTexture).toBe('Dining_Table_V2.None');
        expect(FURNITURE_REGISTRY['dining_table'].boxTop).toBe(10);
        expect(FURNITURE_REGISTRY['dining_table'].rotations).toBe(4);
        expect(home3dPiece({ id: 'live', w: 8, h: 6, placed: [item] }, item)!.kind).toBe('box');
    });
});
