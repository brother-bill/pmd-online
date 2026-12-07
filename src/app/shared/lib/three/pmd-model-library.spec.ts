import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { BALANCE } from '../../config/balance.config';
import { FURNITURE_MATERIAL_GRADES, type FurnitureMaterialGrade } from '../../config/furniture-material-grades.config';
import type { ModelRow } from '../../config/model-registry';
import { MATERIAL_GRADE_KEY, materialGradeOf } from './material-grade';
import { createGltfParser, matteModel, MODEL_FILE, type ModelParser, PmdModelLibrary, smoothModel } from './pmd-model-library';
import { STAGE_MODEL_MATERIAL } from './stage-look';

const CDN = 'https://cdn.test/';
const REGISTRY: Record<string, ModelRow> = {
    tree: { path: 'models/tree.glb', scale: 2, yOffset: 0.25, status: 'shipped' },
    rock: { path: 'models/rock.glb', scale: 1, yOffset: 0, status: 'shipped' },
    stump: { path: 'models/stump.glb', scale: 1, yOffset: 0, status: 'placeholder' },
    shed: { path: 'models/shed.glb', scale: 3, yOffset: 0, status: 'shipped', frontYaw: -Math.PI / 2 },
};

type FetchArgs = [url: string, init: RequestInit];

function answer(status: number): Response {
    return { ok: status >= 200 && status < 300, status, arrayBuffer: async () => new ArrayBuffer(8) } as Response;
}

/** A fetch that answers each URL from a table; a missing entry never answers until aborted. */
function cdn(statuses: Record<string, number>) {
    return vi.fn((url: string, init: RequestInit) => {
        const status = statuses[url];
        if (status !== undefined) return Promise.resolve(answer(status));
        return new Promise<Response>((_, reject) => {
            init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        });
    });
}

/** A parser whose model is one mesh with a textured material. */
function fakeParser() {
    const texture = new THREE.Texture();
    const geometry = new THREE.BoxGeometry();
    const material = new THREE.MeshStandardMaterial({ map: texture });
    const parser: { parse: Mock<ModelParser['parse']>; dispose: Mock<ModelParser['dispose']> } = {
        parse: vi.fn<ModelParser['parse']>(async () => {
            const scene = new THREE.Group();
            scene.add(new THREE.Mesh(geometry, material));
            return scene;
        }),
        dispose: vi.fn<ModelParser['dispose']>(),
    };
    return { parser, texture, geometry, material };
}

function library(fetch: ReturnType<typeof cdn>, extra: Partial<ConstructorParameters<typeof PmdModelLibrary>[0]> = {}) {
    const { parser, texture, geometry, material } = fakeParser();
    const createParser = vi.fn(async () => parser);
    const onTimeout = vi.fn();
    const misses = new Set<string>();
    const lib = new PmdModelLibrary({
        resolveUrl: relative => CDN + relative,
        registry: REGISTRY,
        fetch: fetch as unknown as typeof globalThis.fetch,
        createParser,
        onTimeout,
        misses,
        ...extra,
    });
    return { lib, parser, createParser, onTimeout, misses, texture, geometry, material };
}

describe('PmdModelLibrary', () => {
    it('never makes a request for a placeholder row, or an id it does not know', async () => {
        const fetch = cdn({});
        const { lib, createParser } = library(fetch);
        const placeholder = new THREE.Object3D();
        expect(await lib.load('stump', placeholder)).toBe(placeholder);
        expect(await lib.load('no-such-model', placeholder)).toBe(placeholder);
        expect(fetch).not.toHaveBeenCalled();
        expect(createParser).not.toHaveBeenCalled();
    });

    it('a HEAD miss is the placeholder, remembered for the session', async () => {
        const fetch = cdn({ [`${CDN}models/tree.glb`]: 404 });
        const { lib, misses, createParser } = library(fetch);
        const placeholder = new THREE.Object3D();
        expect(await lib.load('tree', placeholder)).toBe(placeholder);
        expect(await lib.load('tree', placeholder)).toBe(placeholder);
        expect(fetch).toHaveBeenCalledTimes(1);
        expect((fetch.mock.calls[0] as FetchArgs)[1].method).toBe('HEAD');
        expect(createParser).not.toHaveBeenCalled();

        // A second view in the same session asks nothing either.
        const again = library(fetch, { misses });
        expect(await again.lib.load('tree', placeholder)).toBe(placeholder);
        expect(fetch).toHaveBeenCalledTimes(1);
    });

    describe('a request that fails on the way (Discord pass 2026-12-06: chairs that stayed pictures until a reload)', () => {
        beforeEach(() => vi.useFakeTimers());
        afterEach(() => vi.useRealTimers());

        const waited = BALANCE.modelRetryDelaysMs.reduce((sum, ms) => sum + ms, 0);

        it('is asked again after each retry delay, and a retry that is answered stands the model', async () => {
            const url = `${CDN}models/rock.glb`;
            let failures = 2;
            const fetch = vi.fn((_: string, init: RequestInit) => {
                if (init.method === 'GET' && failures-- > 0) return Promise.reject(new TypeError('Failed to fetch'));
                return Promise.resolve(answer(200));
            });
            const { lib, misses } = library(fetch as unknown as ReturnType<typeof cdn>);
            const placeholder = new THREE.Object3D();
            const loading = lib.load('rock', placeholder);
            await vi.advanceTimersByTimeAsync(waited);
            const model = await loading;
            expect(model).not.toBe(placeholder);
            expect(model.userData[MODEL_FILE]).toBe(url);
            expect(fetch.mock.calls.filter(([, init]) => (init as RequestInit).method === 'GET')).toHaveLength(3);
            expect(misses.size).toBe(0);
        });

        it('still failing after its retries, it is the placeholder for now, never remembered, and the next ask tries again', async () => {
            const url = `${CDN}models/rock.glb`;
            let down = true;
            const fetch = vi.fn(() => (down ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve(answer(200))));
            const { lib, misses, onTimeout } = library(fetch as unknown as ReturnType<typeof cdn>);
            const placeholder = new THREE.Object3D();
            const first = lib.load('rock', placeholder);
            await vi.advanceTimersByTimeAsync(waited);
            expect(await first).toBe(placeholder);
            // The HEAD, then each of its retries.
            expect(fetch).toHaveBeenCalledTimes(BALANCE.modelRetryDelaysMs.length + 1);
            expect(misses.has(url)).toBe(false);
            expect(onTimeout).not.toHaveBeenCalled();

            // The link is back: the same view's next ask loads it.
            down = false;
            const second = await lib.load('rock', placeholder);
            expect(second).not.toBe(placeholder);
            expect(second.userData[MODEL_FILE]).toBe(url);
            // …and so does a second view of the same session.
            const again = library(fetch as unknown as ReturnType<typeof cdn>, { misses });
            expect(await again.lib.load('rock', placeholder)).not.toBe(placeholder);
        });

        it.each([500, 503, 408, 429])('a %i is the server failing this time: retried, never remembered', async status => {
            const url = `${CDN}models/rock.glb`;
            const fetch = cdn({ [url]: status });
            const { lib, misses } = library(fetch);
            const placeholder = new THREE.Object3D();
            const loading = lib.load('rock', placeholder);
            await vi.advanceTimersByTimeAsync(waited);
            expect(await loading).toBe(placeholder);
            expect(fetch).toHaveBeenCalledTimes(BALANCE.modelRetryDelaysMs.length + 1);
            expect(misses.has(url)).toBe(false);
        });

        it('a 404 is an answer: not retried, and remembered', async () => {
            const url = `${CDN}models/rock.glb`;
            const fetch = cdn({ [url]: 404 });
            const { lib, misses } = library(fetch);
            expect(await lib.load('rock', new THREE.Object3D())).toBeInstanceOf(THREE.Object3D);
            expect(fetch).toHaveBeenCalledTimes(1);
            expect(misses.has(url)).toBe(true);
        });

        it('a view put away while it waits to ask again asks no more', async () => {
            const fetch = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')));
            const { lib } = library(fetch as unknown as ReturnType<typeof cdn>);
            const placeholder = new THREE.Object3D();
            const loading = lib.load('rock', placeholder);
            await vi.advanceTimersByTimeAsync(0);
            expect(fetch).toHaveBeenCalledTimes(1);
            lib.dispose();
            await vi.advanceTimersByTimeAsync(waited);
            expect(await loading).toBe(placeholder);
            expect(fetch).toHaveBeenCalledTimes(1);
        });
    });

    it('a loader chunk that did not arrive is asked for again by the next model', async () => {
        const fetch = cdn({ [`${CDN}models/rock.glb`]: 200 });
        const { lib, createParser, parser, misses } = library(fetch);
        createParser.mockRejectedValueOnce(new Error('chunk failed'));
        const placeholder = new THREE.Object3D();
        expect(await lib.load('rock', placeholder)).toBe(placeholder);
        expect(misses.size).toBe(0);
        expect(await lib.load('rock', placeholder)).not.toBe(placeholder);
        expect(createParser).toHaveBeenCalledTimes(2);
        expect(parser.parse).toHaveBeenCalledTimes(1);
    });

    it('a model the parser cannot read is a miss', async () => {
        const fetch = cdn({ [`${CDN}models/rock.glb`]: 200 });
        const { lib, parser, misses } = library(fetch);
        parser.parse.mockRejectedValueOnce(new Error('not a glb'));
        const placeholder = new THREE.Object3D();
        expect(await lib.load('rock', placeholder)).toBe(placeholder);
        expect(misses.has(`${CDN}models/rock.glb`)).toBe(true);
    });

    describe('timeouts', () => {
        beforeEach(() => vi.useFakeTimers());
        afterEach(() => vi.useRealTimers());

        it('a HEAD past its bound is reported through onTimeout, never as a miss', async () => {
            const fetch = cdn({});
            const { lib, onTimeout, misses } = library(fetch);
            const placeholder = new THREE.Object3D();
            const loading = lib.load('tree', placeholder);
            await vi.advanceTimersByTimeAsync(BALANCE.modelHeadTimeoutMs);
            expect(await loading).toBe(placeholder);
            expect(onTimeout).toHaveBeenCalledTimes(1);
            expect(onTimeout.mock.calls[0][0]).toBe(`${CDN}models/tree.glb`);
            expect(onTimeout.mock.calls[0][1]).toBeGreaterThanOrEqual(BALANCE.modelHeadTimeoutMs);
            expect(misses.size).toBe(0);
        });

        it('so does a download past its own bound', async () => {
            const url = `${CDN}models/tree.glb`;
            const fetch = vi.fn((_: string, init: RequestInit) =>
                init.method === 'HEAD'
                    ? Promise.resolve(answer(200))
                    : new Promise<Response>((_, reject) =>
                          init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))),
                      ),
            );
            const { lib, onTimeout, misses, createParser } = library(fetch as unknown as ReturnType<typeof cdn>);
            const placeholder = new THREE.Object3D();
            const loading = lib.load('tree', placeholder);
            await vi.advanceTimersByTimeAsync(BALANCE.modelFileTimeoutMs);
            expect(await loading).toBe(placeholder);
            expect(onTimeout).toHaveBeenCalledWith(url, expect.any(Number));
            expect(misses.size).toBe(0);
            expect(createParser).not.toHaveBeenCalled();
        });
    });

    it('a hit is HEAD then GET, parsed once; each placement is a clone sharing geometry and materials', async () => {
        const fetch = cdn({ [`${CDN}models/tree.glb`]: 200 });
        const { lib, parser, geometry, material } = library(fetch);
        const placeholder = new THREE.Object3D();
        const [a, b] = await Promise.all([lib.load('tree', placeholder), lib.load('tree', placeholder)]);
        expect(fetch.mock.calls.map(call => (call as FetchArgs)[1].method)).toEqual(['HEAD', 'GET']);
        expect(parser.parse).toHaveBeenCalledTimes(1);
        expect(parser.parse.mock.calls[0][1]).toBe(`${CDN}models/`);
        expect(a).not.toBe(placeholder);
        expect(a).not.toBe(b);
        const meshes = [a, b].map(root => {
            let found: THREE.Mesh | undefined;
            root.traverse(child => (found ??= (child as THREE.Mesh).isMesh ? (child as THREE.Mesh) : undefined));
            return found!;
        });
        expect(meshes[0]).not.toBe(meshes[1]);
        for (const mesh of meshes) {
            expect(mesh.geometry).toBe(geometry);
            expect(mesh.material).toBe(material);
        }
        // The row's scale and lift sit inside the root, so a placement can move the root freely.
        expect(a.children[0].scale.x).toBe(2);
        expect(a.children[0].position.y).toBe(0.25);
        a.position.set(5, 0, 5);
        expect(b.position.x).toBe(0);
    });

    it('turns a file exported facing away from +Z by its row\'s frontYaw, inside the root (owner 2026-11-24)', async () => {
        const fetch = cdn({ [`${CDN}models/shed.glb`]: 200, [`${CDN}models/tree.glb`]: 200 });
        const { lib } = library(fetch);
        const shed = await lib.load('shed', new THREE.Object3D());
        const tree = await lib.load('tree', new THREE.Object3D());
        expect(shed.children[0].rotation.y).toBeCloseTo(-Math.PI / 2);
        expect(tree.children[0].rotation.y).toBe(0);
        // A caller's own heading on the root composes with the turn, never replaces it.
        expect(shed.rotation.y).toBe(0);
        shed.rotation.y = Math.PI / 2;
        shed.updateMatrixWorld(true);
        const front = new THREE.Vector3(1, 0, 0).applyMatrix4(shed.children[0].matrixWorld).sub(new THREE.Vector3().setFromMatrixPosition(shed.children[0].matrixWorld));
        // The file's +X (its door) went to +Z under the row's turn, then the caller's quarter turn took +Z to +X.
        expect(front.x).toBeCloseTo(3);
        expect(front.z).toBeCloseTo(0);
    });

    it('renders every model smooth: linear, mipmapped textures and normal shading, whatever the file said (owner, 2026-11-02)', async () => {
        const fetch = cdn({ [`${CDN}models/tree.glb`]: 200 });
        const { lib, texture, material } = library(fetch);
        texture.magFilter = THREE.NearestFilter;
        texture.minFilter = THREE.NearestFilter;
        texture.generateMipmaps = false;
        material.flatShading = true;
        await lib.load('tree', new THREE.Object3D());
        expect(texture.magFilter).toBe(THREE.LinearFilter);
        expect(texture.minFilter).toBe(THREE.LinearMipmapLinearFilter);
        expect(texture.generateMipmaps).toBe(true);
        expect(material.flatShading).toBe(false);
    });

    describe('the stage material rule (#4819, doc 79 §8)', () => {
        it("holds every model to the stage's numbers as its file loads: the audit's metalness 0, roughness 0.9 comes out matte", async () => {
            expect(STAGE_MODEL_MATERIAL).toEqual({ maxMetalness: 0, minRoughness: 1 });
            const fetch = cdn({ [`${CDN}models/tree.glb`]: 200 });
            const { lib, material, texture } = library(fetch);
            material.metalness = 0;
            material.roughness = 0.9;
            const placed = await lib.load('tree', new THREE.Object3D());
            expect((placed.children[0].children[0] as THREE.Mesh).material).toBe(material);
            expect(material.metalness).toBe(0);
            expect(material.roughness).toBe(1);
            // The color map is the file's, smooth as ever.
            expect(material.map).toBe(texture);
            expect(texture.magFilter).toBe(THREE.LinearFilter);
        });

        it('leaves a metal row as authored', async () => {
            const fetch = cdn({ [`${CDN}models/tree.glb`]: 200 });
            const { lib, material } = library(fetch, { registry: { ...REGISTRY, tree: { ...REGISTRY['tree'], metal: true } } });
            material.metalness = 1;
            material.roughness = 0.3;
            await lib.load('tree', new THREE.Object3D());
            expect(material.metalness).toBe(1);
            expect(material.roughness).toBe(0.3);
        });

        it("drops sudowoodo_stand's packed metal-rough map and frees it, and keeps its normal map", () => {
            const packed = new THREE.Texture();
            const normal = new THREE.Texture();
            const map = new THREE.Texture();
            const freed = vi.fn();
            packed.addEventListener('dispose', freed);
            const material = new THREE.MeshStandardMaterial({ map, normalMap: normal, metalnessMap: packed, roughnessMap: packed, metalness: 1, roughness: 1 });
            const version = material.version;
            const root = new THREE.Group();
            root.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
            matteModel(root);
            expect([material.metalness, material.roughness]).toEqual([0, 1]);
            expect(material.metalnessMap).toBeNull();
            expect(material.roughnessMap).toBeNull();
            expect(material.normalMap).toBe(normal);
            expect(material.map).toBe(map);
            expect(material.version).toBeGreaterThan(version);
            expect(freed).toHaveBeenCalledTimes(1);
        });

        it('keeps a dropped map another material of the file still holds, and leaves non-PBR materials alone', () => {
            const packed = new THREE.Texture();
            const freed = vi.fn();
            packed.addEventListener('dispose', freed);
            const lambert = new THREE.MeshLambertMaterial({ map: packed });
            const root = new THREE.Group();
            root.add(new THREE.Mesh(new THREE.BoxGeometry(), [new THREE.MeshStandardMaterial({ roughnessMap: packed, roughness: 0.5 }), lambert]));
            matteModel(root);
            expect(freed).not.toHaveBeenCalled();
            expect(lambert.map).toBe(packed);
        });

        it('clamps to any rule it is given: a metalness cap keeps its map, a floor of 0 keeps the roughness map', () => {
            const metal = new THREE.Texture();
            const rough = new THREE.Texture();
            const material = new THREE.MeshStandardMaterial({ metalnessMap: metal, roughnessMap: rough, metalness: 0.8, roughness: 0.2 });
            const root = new THREE.Mesh(new THREE.BoxGeometry(), material);
            matteModel(root, { maxMetalness: 0.5, minRoughness: 0 });
            expect([material.metalness, material.roughness]).toEqual([0.5, 0.2]);
            expect(material.metalnessMap).toBe(metal);
            expect(material.roughnessMap).toBe(rough);
        });
    });

    describe('color grades (#4820 part 2)', () => {
        const TREE_GRADE: FurnitureMaterialGrade = {
            remaps: [{ source: { hex: '#b1460f', share: 1 }, shades: [], toleranceDeltaE: 24, target: 'orchardOak' }],
            keep: [],
        };

        it("grades a row's materials as its file loads, and every placement shares the graded material", async () => {
            const fetch = cdn({ [`${CDN}models/tree.glb`]: 200, [`${CDN}models/rock.glb`]: 200 });
            const { lib, material, texture } = library(fetch, { grades: { tree: TREE_GRADE } });
            texture.magFilter = THREE.NearestFilter;
            const placed = await lib.load('tree', new THREE.Object3D());
            const mesh = placed.children[0].children[0] as THREE.Mesh;
            expect(mesh.material).toBe(material);
            expect(materialGradeOf(material)?.remaps).toHaveLength(1);
            expect(material.customProgramCacheKey()).toContain(MATERIAL_GRADE_KEY);
            // Still smooth.
            expect(texture.magFilter).toBe(THREE.LinearFilter);
        });

        it('leaves a row with no grade untouched (the lake, the scenery, every keep row)', async () => {
            const fetch = cdn({ [`${CDN}models/rock.glb`]: 200 });
            const { lib, material } = library(fetch, { grades: { tree: TREE_GRADE } });
            await lib.load('rock', new THREE.Object3D());
            expect(materialGradeOf(material)).toBeNull();
            expect(material.onBeforeCompile).toBe(THREE.Material.prototype.onBeforeCompile);
        });

        it('grades nothing given no table (the audit before capture)', async () => {
            const fetch = cdn({ [`${CDN}models/tree.glb`]: 200 });
            const { lib, material } = library(fetch, { grades: {} });
            await lib.load('tree', new THREE.Object3D());
            expect(materialGradeOf(material)).toBeNull();
        });

        it('reads the shipped table by default', async () => {
            const id = Object.keys(FURNITURE_MATERIAL_GRADES)[0];
            const fetch = cdn({ [`${CDN}models/${id}.glb`]: 200 });
            const { lib, material } = library(fetch, {
                registry: { [id]: { path: `models/${id}.glb`, scale: 1, yOffset: 0, status: 'shipped' } },
            });
            await lib.load(id, new THREE.Object3D());
            expect(materialGradeOf(material)).not.toBeNull();
        });
    });

    it('smoothModel reaches every material of a multi-material mesh, and every texture slot', () => {
        const maps = [new THREE.Texture(), new THREE.Texture(), new THREE.Texture()];
        for (const map of maps) map.magFilter = THREE.NearestFilter;
        const root = new THREE.Group();
        root.add(new THREE.Mesh(new THREE.BoxGeometry(), [
            new THREE.MeshStandardMaterial({ map: maps[0], normalMap: maps[1] }),
            new THREE.MeshLambertMaterial({ map: maps[2], flatShading: true }),
        ]));
        smoothModel(root);
        expect(maps.map(map => map.magFilter)).toEqual([THREE.LinearFilter, THREE.LinearFilter, THREE.LinearFilter]);
        const lambert = ((root.children[0] as THREE.Mesh).material as THREE.Material[])[1] as THREE.MeshLambertMaterial;
        expect(lambert.flatShading).toBe(false);
    });

    it('fetches a tiered row as its tier\'s file, and an untiered one as its own, whatever the tier', async () => {
        const registry: Record<string, ModelRow> = { ...REGISTRY, tree: { ...REGISTRY['tree'], tiered: true } };
        const fetch = cdn({ [`${CDN}models/tree.phone.glb`]: 200, [`${CDN}models/rock.glb`]: 200 });
        const { lib } = library(fetch, { registry, tier: 'phone' });
        const placeholder = new THREE.Object3D();
        expect(await lib.load('tree', placeholder)).not.toBe(placeholder);
        expect(await lib.load('rock', placeholder)).not.toBe(placeholder);
        expect(fetch.mock.calls.map(call => (call as FetchArgs)[0])).toEqual([
            `${CDN}models/tree.phone.glb`, `${CDN}models/tree.phone.glb`, `${CDN}models/rock.glb`, `${CDN}models/rock.glb`,
        ]);
    });

    describe('tiers (#3531)', () => {
        const TIERED: Record<string, ModelRow> = { ...REGISTRY, tree: { ...REGISTRY['tree'], tiered: true } };
        const urls = (fetch: ReturnType<typeof cdn>) => fetch.mock.calls.map(call => `${(call as FetchArgs)[1].method} ${(call as FetchArgs)[0]}`);

        it('downloads a file the manifest lists with no HEAD, and says which tier and size it got', async () => {
            const fetch = cdn({ [`${CDN}models/tree.desktop.glb`]: 200, [`${CDN}models/tree.phone.glb`]: 200 });
            const manifest = vi.fn(async () => ({ models: { tree: { phone: 100, desktop: 400 } } }));
            const { lib } = library(fetch, { registry: TIERED, tier: 'desktop', manifest });
            expect(await lib.load('tree', new THREE.Object3D())).not.toBeUndefined();
            expect(urls(fetch)).toEqual([`GET ${CDN}models/tree.desktop.glb`]);
            expect(lib.stats()).toEqual({ tier: 'desktop', files: [{ id: 'tree', tier: 'desktop', url: `${CDN}models/tree.desktop.glb`, bytes: 400 }] });
            // The manifest is read once per library, whatever asks next.
            lib.setTier('phone');
            await lib.load('tree', new THREE.Object3D());
            expect(manifest).toHaveBeenCalledTimes(1);
        });

        it('falls back a tier when the higher one is missing from the manifest, or from the CDN', async () => {
            const listed = cdn({ [`${CDN}models/tree.phone.glb`]: 200 });
            const a = library(listed, { registry: TIERED, tier: 'high', manifest: async () => ({ models: { tree: { phone: 100 } } }) });
            expect(await a.lib.load('tree', new THREE.Object3D())).not.toBeUndefined();
            expect(urls(listed)).toEqual([`GET ${CDN}models/tree.phone.glb`]);
            expect(a.lib.stats().files[0].tier).toBe('phone');

            // No manifest: HEAD each tier from the one asked for, down.
            const probing = cdn({ [`${CDN}models/tree.high.glb`]: 404, [`${CDN}models/tree.desktop.glb`]: 200 });
            const b = library(probing, { registry: TIERED, tier: 'high' });
            const placeholder = new THREE.Object3D();
            expect(await b.lib.load('tree', placeholder)).not.toBe(placeholder);
            expect(urls(probing)).toEqual([
                `HEAD ${CDN}models/tree.high.glb`, `HEAD ${CDN}models/tree.desktop.glb`, `GET ${CDN}models/tree.desktop.glb`,
            ]);
            expect(b.misses.has(`${CDN}models/tree.high.glb`)).toBe(true);

            // A listed file the CDN does not have after all is a miss, and the next tier is tried.
            const stale = cdn({ [`${CDN}models/tree.desktop.glb`]: 404, [`${CDN}models/tree.phone.glb`]: 200 });
            const c = library(stale, { registry: TIERED, tier: 'desktop', manifest: async () => ({ models: { tree: { phone: 1, desktop: 4 } } }) });
            expect(await c.lib.load('tree', placeholder)).not.toBe(placeholder);
            expect(urls(stale)).toEqual([`GET ${CDN}models/tree.desktop.glb`, `GET ${CDN}models/tree.phone.glb`]);
        });

        it('stays the placeholder when no tier at or below the one asked for exists', async () => {
            const fetch = cdn({});
            const { lib, createParser } = library(fetch, { registry: TIERED, tier: 'phone', manifest: async () => ({ models: { tree: { high: 900 } } }) });
            const placeholder = new THREE.Object3D();
            expect(await lib.load('tree', placeholder)).toBe(placeholder);
            expect(fetch).not.toHaveBeenCalled();
            expect(createParser).not.toHaveBeenCalled();
        });

        it('a manifest that fails to arrive is no manifest', async () => {
            const fetch = cdn({ [`${CDN}models/tree.phone.glb`]: 200 });
            const { lib } = library(fetch, { registry: TIERED, tier: 'phone', manifest: () => Promise.reject(new Error('offline')) });
            expect(await lib.load('tree', new THREE.Object3D())).not.toBeUndefined();
            expect(urls(fetch)).toEqual([`HEAD ${CDN}models/tree.phone.glb`, `GET ${CDN}models/tree.phone.glb`]);
        });

        it('takes a prefetched file instead of downloading it', async () => {
            const fetch = cdn({});
            const take = vi.fn((url: string) => (url === `${CDN}models/tree.phone.glb` ? Promise.resolve(new ArrayBuffer(8)) : null));
            const { lib, parser } = library(fetch, {
                registry: TIERED, tier: 'phone', manifest: async () => ({ models: { tree: { phone: 8 } } }), prefetched: { take },
            });
            const placeholder = new THREE.Object3D();
            expect(await lib.load('tree', placeholder)).not.toBe(placeholder);
            expect(fetch).not.toHaveBeenCalled();
            expect(parser.parse).toHaveBeenCalledTimes(1);
        });

        it('loads at the tier a caller names for one load, leaving the library\'s own tier as it was', async () => {
            const fetch = cdn({ [`${CDN}models/tree.phone.glb`]: 200, [`${CDN}models/tree.high.glb`]: 200 });
            const { lib } = library(fetch, { registry: TIERED, tier: 'high', manifest: async () => ({ models: { tree: { phone: 1, high: 9 } } }) });
            const phone = await lib.load('tree', new THREE.Object3D(), 'phone');
            expect(phone.userData[MODEL_FILE]).toBe(`${CDN}models/tree.phone.glb`);
            expect(lib.currentTier).toBe('high');
            const high = await lib.load('tree', new THREE.Object3D());
            expect(high.userData[MODEL_FILE]).toBe(`${CDN}models/tree.high.glb`);
            // Each tier's file is fetched once, and a second phone load shares it.
            await lib.load('tree', new THREE.Object3D(), 'phone');
            expect(urls(fetch)).toEqual([`GET ${CDN}models/tree.phone.glb`, `GET ${CDN}models/tree.high.glb`]);
        });

        it('setTier moves later loads; releaseUnused frees the files nothing stands as', async () => {
            const fetch = cdn({ [`${CDN}models/tree.desktop.glb`]: 200, [`${CDN}models/tree.phone.glb`]: 200 });
            const { lib, parser } = library(fetch, { registry: TIERED, tier: 'desktop', manifest: async () => ({ models: { tree: { phone: 1, desktop: 4 } } }) });
            const geometries: THREE.BufferGeometry[] = [];
            parser.parse.mockImplementation(async () => {
                const geometry = new THREE.BoxGeometry();
                geometries.push(geometry);
                const scene = new THREE.Group();
                scene.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial()));
                return scene;
            });
            const desktop = await lib.load('tree', new THREE.Object3D());
            expect(desktop.userData[MODEL_FILE]).toBe(`${CDN}models/tree.desktop.glb`);
            lib.setTier('phone');
            expect(lib.currentTier).toBe('phone');
            const phone = await lib.load('tree', new THREE.Object3D());
            expect(phone.userData[MODEL_FILE]).toBe(`${CDN}models/tree.phone.glb`);
            const freed = geometries.map(geometry => vi.spyOn(geometry, 'dispose'));
            lib.releaseUnused([phone]);
            expect(freed[0]).toHaveBeenCalledTimes(1);
            expect(freed[1]).not.toHaveBeenCalled();
            // The kept file is not fetched again; dispose frees it once.
            await lib.load('tree', new THREE.Object3D());
            expect(urls(fetch)).toEqual([`GET ${CDN}models/tree.desktop.glb`, `GET ${CDN}models/tree.phone.glb`]);
            lib.dispose();
            expect(freed[1]).toHaveBeenCalledTimes(1);
            expect(freed[0]).toHaveBeenCalledTimes(1);
        });
    });

    it('dispose frees every geometry, material and texture, and the parser, once', async () => {
        const fetch = cdn({ [`${CDN}models/tree.glb`]: 200 });
        const { lib, parser, geometry, material, texture } = library(fetch);
        const spies = [vi.spyOn(geometry, 'dispose'), vi.spyOn(material, 'dispose'), vi.spyOn(texture, 'dispose')];
        await lib.load('tree', new THREE.Object3D());
        await lib.load('tree', new THREE.Object3D());
        lib.dispose();
        lib.dispose();
        await Promise.resolve();
        for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
        expect(parser.dispose).toHaveBeenCalledTimes(1);

        const placeholder = new THREE.Object3D();
        expect(await lib.load('tree', placeholder)).toBe(placeholder);
        expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('a model that lands after dispose is freed, and the placeholder returned', async () => {
        const fetch = cdn({ [`${CDN}models/tree.glb`]: 200 });
        const { lib, parser, geometry } = library(fetch);
        const freed = vi.spyOn(geometry, 'dispose');
        let release!: () => void;
        const gate = new Promise<void>(resolve => (release = resolve));
        const parse = parser.parse.getMockImplementation()!;
        parser.parse.mockImplementationOnce(async (data, resourcePath) => {
            await gate;
            return parse(data, resourcePath);
        });
        const placeholder = new THREE.Object3D();
        const loading = lib.load('tree', placeholder);
        await vi.waitFor(() => expect(parser.parse).toHaveBeenCalled());
        lib.dispose();
        release();
        expect(await loading).toBe(placeholder);
        expect(freed).toHaveBeenCalledTimes(1);
    });
});

describe('createGltfParser', () => {
    it('loads GLTFLoader with a Draco decoder and reads a glTF scene', async () => {
        const parser = await createGltfParser('/draco/');
        const gltf = JSON.stringify({
            asset: { version: '2.0' },
            scene: 0,
            scenes: [{ nodes: [0] }],
            nodes: [{ name: 'stand-in' }],
        });
        // Copied into this realm's ArrayBuffer: jsdom's TextEncoder hands back
        // Node's, which GLTFLoader's instanceof check does not recognise.
        const bytes = new TextEncoder().encode(gltf);
        const data = new ArrayBuffer(bytes.length);
        new Uint8Array(data).set(bytes);
        const scene = await parser.parse(data, '');
        expect(scene.getObjectByName('stand-in')).toBeDefined();
        parser.dispose();
    });
});
