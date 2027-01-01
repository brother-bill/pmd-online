import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { FURNITURE_REGISTRY } from '../../../../shared/config/furniture-registry';
import { furniture3dKind } from '../../../../shared/lib/home-layout/furniture-3d-kind';
import type { PlacedItem, RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { home3dPiece, HOME_3D_WORLD_PER_PX, type Home3dBox } from './home-3d-layout';
import { home3dBoxAtlas, home3dBoxPixels, home3dBoxSourceInset, home3dFiveFaceBoxGeometry } from './home-3d-box';
import type { RgbaImage } from '../../../../shared/lib/wardrobe/wardrobe-art';
import { home3dPieceMesh } from './home-3d-piece-mesh';
import { useFurnitureShapes } from '../../../../../testing/furniture-shapes';

useFurnitureShapes();

describe('home 3D boxes from the cut registry rows', () => {
    it('draws every real box at every rotation with complete geometry and one textured material', async () => {
        const defs = Object.values(FURNITURE_REGISTRY).filter(def => furniture3dKind(def) === 'box');
        expect(defs.length).toBeGreaterThan(0);
        for (const def of defs) {
            for (const rot of [0, 1, 2, 3] as const) {
                const placed: PlacedItem = { instanceId: `${def.id}-${rot}`, furnitureId: def.id, x: 2, y: 2, rot, layer: def.layer };
                const room: RoomLayout = { id: 'main', w: 8, h: 6, placed: [placed] };
                const piece = home3dPiece(room, placed)!;
                expect(piece.kind, def.id).toBe('box');
                const texture = new THREE.DataTexture(new Uint8Array(32 * 32 * 4).fill(255), 32, 32);
                texture.flipY = true;
                const mesh = home3dPieceMesh(piece, { kind: 'image', image: 'fixture.png', region: null }, {
                    load: () => Promise.resolve(texture),
                }, () => true);
                expect(mesh.visible).toBe(false);
                await Promise.resolve();
                expect(mesh.visible).toBe(true);
                expect(mesh.geometry.getIndex()!.count).toBe(30);
                expect(mesh.geometry.groups).toHaveLength(0);
                for (const name of ['position', 'uv', 'color']) {
                    const attribute = mesh.geometry.getAttribute(name);
                    expect(attribute.count, `${def.id}: ${name}`).toBe(20);
                    expect(Array.from(attribute.array).every(Number.isFinite)).toBe(true);
                }
                expect(Array.from(mesh.geometry.getAttribute('uv').array).every(value => value >= 0 && value <= 1), def.id).toBe(true);
                expect(Array.isArray(mesh.material)).toBe(false);
                const material = mesh.material as THREE.MeshBasicMaterial;
                expect(material.map).toBeInstanceOf(THREE.DataTexture);
                expect(material.map).not.toBe(texture);
                expect(material.vertexColors).toBe(true);
                expect(material.alphaTest).toBe(0.5);
                mesh.geometry.computeBoundingBox();
                expect(mesh.geometry.boundingBox!.max.y, def.id).toBeGreaterThan(0);
                mesh.geometry.dispose();
                material.dispose();
                texture.dispose();
            }
        }
    });
});

describe('five-face box renderer', () => {
    it('uses one mesh, one material and five quads at every rotation', async () => {
        const def = FURNITURE_REGISTRY['table'];
        for (const rot of [0, 1, 2, 3] as const) {
            const placed: PlacedItem = { instanceId: 'box', furnitureId: def.id, x: 2, y: 2, rot, layer: def.layer };
            const room: RoomLayout = { id: 'main', w: 8, h: 6, placed: [placed] };
            const box = home3dPiece(room, placed)!;
            if (box.kind !== 'box') throw new Error('expected box');
            const data = new Uint8Array(32 * 32 * 4).fill(255);
            data.set([123, 45, 67, 255], 0);
            const source = new THREE.DataTexture(data, 32, 32);
            source.flipY = true;
            const mesh = home3dPieceMesh(box, { kind: 'image', image: 'fixture.png', region: null }, { load: () => Promise.resolve(source) }, () => true);
            await Promise.resolve();
            expect(mesh.geometry.getAttribute('position').count).toBe(20);
            expect(mesh.geometry.getIndex()!.count).toBe(30);
            expect(mesh.geometry.groups).toHaveLength(0);
            const position = mesh.geometry.getAttribute('position');
            let x = box.w / 2;
            let z = -box.depth / 2;
            for (let i = 0; i < rot; i++) [x, z] = [-z, x];
            expect(position.getX(16)).toBeCloseTo(x, 6);
            expect(position.getY(16)).toBe(0);
            expect(position.getZ(16)).toBeCloseTo(z, 6);
            const uv = mesh.geometry.getAttribute('uv');
            expect([uv.getX(16), uv.getX(17), uv.getY(18)]).toEqual([32 / 66, 64 / 66, 1].map(Math.fround));
            expect(Array.isArray(mesh.material)).toBe(false);
            const material = mesh.material as THREE.MeshBasicMaterial;
            const atlas = material.map!.image as { width: number; data: Uint8Array };
            expect(atlas.width).toBe(66);
            expect(Array.from(atlas.data.slice(31 * 66 * 4, 31 * 66 * 4 + 4))).toEqual([123, 45, 67, 255]);
            expect(mesh.position.toArray()).toEqual([box.x, box.y, box.z]);
            mesh.geometry.dispose();
            material.dispose();
            source.dispose();
        }
    });

    it('releases its atlas with the material, while keeping the cached source alive', async () => {
        const placed: PlacedItem = { instanceId: 'box', furnitureId: 'table', x: 2, y: 2, rot: 2, layer: 'object' };
        const box = home3dPiece({ id: 'main', w: 8, h: 6, placed: [placed] }, placed)!;
        const source = new THREE.DataTexture(new Uint8Array(32 * 32 * 4).fill(255), 32, 32);
        const sourceDisposed = vi.spyOn(source, 'dispose');
        const mesh = home3dPieceMesh(box, { kind: 'image', image: 'fixture.png', region: null }, { load: () => Promise.resolve(source) }, () => true);
        const initial = vi.spyOn(mesh.geometry, 'dispose');
        await Promise.resolve();
        expect(initial).toHaveBeenCalledOnce();
        const material = mesh.material as THREE.MeshBasicMaterial;
        const atlasDisposed = vi.spyOn(material.map!, 'dispose');
        mesh.geometry.dispose();
        material.dispose();
        material.dispose();
        expect(atlasDisposed).toHaveBeenCalledOnce();
        expect(sourceDisposed).not.toHaveBeenCalled();
        source.dispose();
    });

    it('does not compose a late image after the mesh has been disposed', async () => {
        const placed: PlacedItem = { instanceId: 'box', furnitureId: 'table', x: 2, y: 2, rot: 0, layer: 'object' };
        const box = home3dPiece({ id: 'main', w: 8, h: 6, placed: [placed] }, placed)!;
        let resolve!: (texture: THREE.Texture) => void;
        const pending = new Promise<THREE.Texture>(done => { resolve = done; });
        const mesh = home3dPieceMesh(box, { kind: 'image', image: 'fixture.png', region: null }, { load: () => pending }, () => true);
        const material = mesh.material as THREE.MeshBasicMaterial;
        mesh.geometry.dispose();
        material.dispose();
        const source = new THREE.DataTexture(new Uint8Array(32 * 32 * 4).fill(255), 32, 32);
        resolve(source);
        await Promise.resolve();
        expect(material.map).toBeNull();
        expect(mesh.visible).toBe(false);
        source.dispose();
    });

});

describe('validated opt-in source padding', () => {
    it('waits for actual source alpha before changing only the top UV', async () => {
        const def = {
            ...FURNITURE_REGISTRY['dining_table'], id: 'opt-in-fixture', rotations: 4 as const,
            art: { w: 32, h: 19 }, boxTop: 13.5, boxTopSourceInset: 10,
        };
        const item: PlacedItem = { instanceId: 'inset', furnitureId: def.id, x: 2, y: 2, rot: 0, layer: 'object' };
        const piece = home3dPiece({ id: 'main', w: 8, h: 6, placed: [item] }, item, () => def)!;
        const data = new Uint8Array(48 * 28 * 4).fill(255);
        for (let y = 0; y < 10; y++) for (let x = 0; x < 48; x++) data[(y * 48 + x) * 4 + 3] = 0;
        const source = new THREE.DataTexture(data, 48, 28);
        source.flipY = true;
        let finish!: (texture: THREE.Texture) => void;
        const pending = new Promise<THREE.Texture>(resolve => { finish = resolve; });
        const mesh = home3dPieceMesh(piece, { kind: 'image', image: 'fixture.png', region: null }, { load: () => pending }, () => true);
        const material = mesh.material as THREE.MeshBasicMaterial;
        expect(mesh.visible).toBe(false);
        expect(mesh.geometry.getAttribute('uv').getY(2)).toBe(1);
        finish(source);
        await Promise.resolve();
        try {
            expect(mesh.visible).toBe(true);
            expect(mesh.geometry.getAttribute('uv').getY(2)).toBeCloseTo(1 - 10 / 28, 6);
        } finally {
            mesh.geometry.dispose(); material.dispose(); source.dispose();
        }
    });
});

function insetBox(inset: number | undefined, rot: PlacedItem['rot'] = 0): Home3dBox {
    const def = {
        ...FURNITURE_REGISTRY['dining_table'], id: 'inset-fixture', rotations: 4 as const,
        art: { w: 32, h: 19 }, boxTop: 13.5,
        ...(inset !== undefined ? { boxTopSourceInset: inset } : {}),
    };
    const item: PlacedItem = { instanceId: 'inset', furnitureId: def.id, x: 2, y: 2, rot, layer: 'object' };
    const piece = home3dPiece({ id: 'main', w: 8, h: 6, placed: [item] }, item, () => def)!;
    if (piece.kind !== 'box') throw new Error('fixture must use actual box path');
    return piece;
}

function insetPixels(height = 28): RgbaImage {
    const width = 48;
    const data = new Uint8Array(width * height * 4).fill(255);
    for (let y = 0; y < Math.min(10, height); y++) for (let x = 0; x < width; x++) {
        data[(y * width + x) * 4 + 3] = 0;
    }
    return { width, height, data };
}

function insetTexture(pixels: RgbaImage, flipY: boolean): THREE.DataTexture {
    const data = new Uint8Array(pixels.data.length);
    const stride = pixels.width * 4;
    for (let y = 0; y < pixels.height; y++) {
        const sourceY = flipY ? y : pixels.height - 1 - y;
        data.set(pixels.data.subarray(sourceY * stride, (sourceY + 1) * stride), y * stride);
    }
    const texture = new THREE.DataTexture(data, pixels.width, pixels.height);
    texture.flipY = flipY;
    return texture;
}

describe('top source inset validation and loaded rendering', () => {
    it('validates every skipped source alpha byte and the native cut interval', () => {
        const image = insetPixels();
        expect(home3dBoxSourceInset(insetBox(10), image)).toBe(10);
        for (const value of [undefined, 0, -1, 0.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 20, 28]) {
            expect(home3dBoxSourceInset(insetBox(value), image)).toBe(0);
        }
        for (const alpha of [1, 127, 128, 255]) {
            const changed = { ...image, data: new Uint8Array(image.data) };
            changed.data[(9 * image.width + image.width - 1) * 4 + 3] = alpha;
            expect(home3dBoxSourceInset(insetBox(10), changed)).toBe(0);
        }
        // Ten source rows do not fit before a cut at 13.5 display px in this
        // shorter source. Comparing directly with the display cut is wrong.
        expect(home3dBoxSourceInset(insetBox(10), insetPixels(14))).toBe(0);
        const clear = { ...image, data: new Uint8Array(image.data.length) };
        const boundary = { ...insetBox(20), h: 28 * HOME_3D_WORLD_PER_PX, cut: { top: 20, bottom: 28 } };
        expect(home3dBoxSourceInset(boundary, clear)).toBe(0);
        expect(home3dBoxSourceInset(insetBox(10), { ...image, data: new Uint8Array(4) })).toBe(0);
        expect(home3dBoxSourceInset(insetBox(10), { ...image, width: 0 })).toBe(0);
        expect(home3dBoxSourceInset(insetBox(10), { ...image, height: 0 })).toBe(0);
    });

    it('preserves all non-top buffers, source/atlas bytes and standing geometry at every turn and row convention', async () => {
        const image = insetPixels();
        for (const rot of [0, 1, 2, 3] as const) for (const flipY of [false, true]) {
            const box = insetBox(10, rot);
            const legacy = home3dFiveFaceBoxGeometry(box, { width: image.width, height: image.height, left: 0, right: image.width });
            const source = insetTexture(image, flipY);
            const cachedDisposed = vi.spyOn(source, 'dispose');
            const mesh = home3dPieceMesh(box, { kind: 'image', image: 'inset.png', region: null }, { load: () => Promise.resolve(source) }, () => true);
            await Promise.resolve();
            const material = mesh.material as THREE.MeshBasicMaterial;
            const atlas = material.map!;
            const atlasDisposed = vi.spyOn(atlas, 'dispose');
            try {
                expect(mesh.visible).toBe(true);
                expect(home3dBoxPixels(source)).toEqual(image);
                expect(home3dBoxPixels(atlas)).toEqual(home3dBoxAtlas(box, image));
                for (const name of ['position', 'color']) {
                    expect(Array.from(mesh.geometry.getAttribute(name).array)).toEqual(Array.from(legacy.getAttribute(name).array));
                }
                expect(Array.from(mesh.geometry.getIndex()!.array)).toEqual(Array.from(legacy.getIndex()!.array));
                const before = legacy.getAttribute('uv');
                const after = mesh.geometry.getAttribute('uv');
                for (let index = 0; index < after.count; index++) {
                    expect(after.getX(index)).toBe(before.getX(index));
                    if (index === 2 || index === 3) expect(after.getY(index)).toBeCloseTo(1 - 10 / image.height, 6);
                    else expect(after.getY(index)).toBe(before.getY(index));
                }
                mesh.geometry.computeBoundingBox(); legacy.computeBoundingBox();
                expect(mesh.geometry.boundingBox).toEqual(legacy.boundingBox);
                expect(box.height / HOME_3D_WORLD_PER_PX).toBe(5.5);
                expect(box.cut).toEqual({ top: 13.5, bottom: 19 });
                expect(mesh.position.toArray()).toEqual([box.x, box.y, box.z]);
                expect(material.alphaTest).toBe(0.5);
                expect(material.vertexColors).toBe(true);
            } finally {
                mesh.geometry.dispose(); legacy.dispose(); material.dispose(); material.dispose();
                expect(atlasDisposed).toHaveBeenCalledOnce();
                expect(cachedDisposed).not.toHaveBeenCalled();
                source.dispose();
            }
        }
    });

    it('retains the loaded legacy UV range for absent, zero, invalid or partially opaque declarations', async () => {
        const cases = [undefined, 0, -1, 0.5, Number.NaN, Number.POSITIVE_INFINITY, 20].map(inset => ({ inset, alpha: 0 }));
        cases.push(...[1, 127, 255].map(alpha => ({ inset: 10, alpha })));
        for (const { inset, alpha } of cases) {
            const image = insetPixels();
            image.data[(9 * image.width + image.width - 1) * 4 + 3] = alpha;
            const source = insetTexture(image, true);
            const mesh = home3dPieceMesh(insetBox(inset), { kind: 'image', image: 'inset.png', region: null }, { load: () => Promise.resolve(source) }, () => true);
            await Promise.resolve();
            const material = mesh.material as THREE.MeshBasicMaterial;
            try {
                expect(mesh.visible).toBe(true);
                expect(mesh.geometry.getAttribute('uv').getY(2)).toBe(1);
                expect(mesh.geometry.getAttribute('uv').getY(3)).toBe(1);
                expect(home3dBoxPixels(source)).toEqual(image);
            } finally {
                mesh.geometry.dispose(); material.dispose(); source.dispose();
            }
        }
    });

    it('keeps missing loads and retired in-flight loads on the existing failure/disposal path', async () => {
        let fail!: (reason: Error) => void;
        const rejected = new Promise<THREE.Texture>((_, reject) => { fail = reject; });
        const missing = home3dPieceMesh(insetBox(10), { kind: 'image', image: 'missing.png', region: null }, { load: () => rejected }, () => true);
        fail(new Error('missing'));
        await Promise.resolve();
        const missingMaterial = missing.material as THREE.MeshBasicMaterial;
        expect(missing.userData['artFailed']).toBe(true);
        expect(missingMaterial.map).toBeNull();
        expect(missing.geometry.getAttribute('uv').getY(2)).toBe(1);
        missing.geometry.dispose(); missingMaterial.dispose();

        let finish!: (texture: THREE.Texture) => void;
        const pending = new Promise<THREE.Texture>(resolve => { finish = resolve; });
        const retired = home3dPieceMesh(insetBox(10), { kind: 'image', image: 'late.png', region: null }, { load: () => pending }, () => true);
        const material = retired.material as THREE.MeshBasicMaterial;
        retired.geometry.dispose(); material.dispose();
        const source = insetTexture(insetPixels(), true);
        const cachedDisposed = vi.spyOn(source, 'dispose');
        finish(source);
        await Promise.resolve();
        expect(material.map).toBeNull();
        expect(retired.visible).toBe(false);
        expect(cachedDisposed).not.toHaveBeenCalled();
        source.dispose();
    });
});
