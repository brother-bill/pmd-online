import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MODEL_REGISTRY } from '../../../../shared/config/model-registry';
import type { ModelManifest } from '../../../../shared/lib/graphics/model-tiers';
import { applyMaterialGrade, materialGradeFor, materialGradeOf } from '../../../../shared/lib/three/material-grade';
import type { ModelParser } from '../../../../shared/lib/three/pmd-model-library';
import { CAMP_3D } from '../../../home/config/camp-3d.config';
import { sunDirection } from '../../../home/view-3d/camp/camp-3d-look';
import { MATERIAL_AUDIT } from '../../config/material-audit.config';
import type { ModelViewerStageDeps } from './model-viewer';
import { albedoMaterialFor, ModelViewerThreeStage, measureModel } from './model-viewer-stage';

/**
 * The model viewer's stage over a headless renderer and a fake CDN, with
 * the real `PmdModelLibrary`, `ThreeStage`, `StageSetCamera` and the
 * room's fit: choosing a row asks for that one file and nothing else,
 * choosing another frees the last, and a file that is not there is
 * reported as such rather than as a blank stage.
 */

const CDN = 'https://cdn.test/';

function fakeRenderer() {
    return {
        outputColorSpace: '' as string,
        toneMapping: 0 as THREE.ToneMapping,
        toneMappingExposure: 1,
        render: vi.fn(),
        dispose: vi.fn(),
        forceContextLoss: vi.fn(),
        renderLists: { dispose: vi.fn() },
        setPixelRatio: vi.fn(),
        setSize: vi.fn(),
        getDrawingBufferSize: (target: THREE.Vector2) => target.set(640, 360),
        info: { render: { calls: 1 } },
        setRenderTarget: vi.fn(),
        /** A GL whose read-back writes each row's index (GL's bottom-up order) into red. */
        getContext: () => ({
            RGBA: 0x1908,
            UNSIGNED_BYTE: 0x1401,
            readPixels: (_x: number, _y: number, width: number, height: number, _format: number, _type: number, out: Uint8Array) => {
                for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) out[(y * width + x) * 4] = y;
            },
        }),
    };
}

type Answer = number;

/** A CDN answering each URL from a table (any other URL is a 404), recording every request. */
function cdn(answers: Record<string, Answer> = {}) {
    return vi.fn(async (url: string, init?: RequestInit) => {
        const status = answers[url] ?? 404;
        return {
            ok: status >= 200 && status < 300,
            status,
            arrayBuffer: async () => new ArrayBuffer(8),
            method: init?.method,
        } as unknown as Response;
    });
}

/** One fresh mesh per parse, so each file's geometry is its own and its disposal can be seen. */
function parser() {
    const geometries: THREE.BufferGeometry[] = [];
    const parse = vi.fn<ModelParser['parse']>(async () => {
        const geometry = new THREE.BoxGeometry(1, 1, 1);
        vi.spyOn(geometry, 'dispose');
        geometries.push(geometry);
        const material = new THREE.MeshStandardMaterial({ map: Object.assign(new THREE.Texture(), { image: { width: 512, height: 256 } }) });
        const scene = new THREE.Group();
        scene.add(new THREE.Mesh(geometry, material));
        return scene;
    });
    return { parse, geometries, dispose: vi.fn() };
}

const desktop = (id: string) => `${CDN}models/${id}.desktop.glb`;

function manifestFor(...ids: string[]): ModelManifest {
    return { models: Object.fromEntries(ids.map(id => [id, { phone: 1000, desktop: 4096, high: 9000 }])) };
}

function build(opts: { fetch?: ReturnType<typeof cdn>; manifest?: ModelManifest | null } = {}) {
    const fetch = opts.fetch ?? cdn();
    const files = parser();
    const renderer = fakeRenderer();
    const manifest = vi.fn(async () => (opts.manifest === undefined ? null : opts.manifest));
    const deps: ModelViewerStageDeps = {
        canvas: document.createElement('canvas'),
        resolveUrl: relative => CDN + relative,
        manifest,
        reducedMotion: true,
        onFrameError: vi.fn(),
        onContextLost: vi.fn(),
    };
    const stage = new ModelViewerThreeStage(deps, {
        createRenderer: () => renderer as unknown as THREE.WebGLRenderer,
        fetch: fetch as unknown as typeof globalThis.fetch,
        createParser: async () => files,
    });
    return { stage, fetch, files, renderer, manifest };
}

const modelRequests = (fetch: ReturnType<typeof cdn>) => fetch.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${url}`);

beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
});

afterEach(() => vi.unstubAllGlobals());

describe('ModelViewerThreeStage', () => {
    it('builds with no model request at all', () => {
        const { stage, fetch, files, manifest } = build();
        expect(fetch).toHaveBeenCalledTimes(0);
        expect(files.parse).toHaveBeenCalledTimes(0);
        // The manifest is the only thing it reads up front, and that is the dialog's own cached read.
        expect(manifest).toHaveBeenCalledTimes(1);
        stage.dispose();
    });

    it('choosing a row asks for exactly that one model', async () => {
        const fetch = cdn({ [desktop('bench')]: 200 });
        const { stage, files } = build({ fetch, manifest: manifestFor('bench', 'pot') });
        const shown = await stage.show({ id: 'bench', tier: 'desktop', placed: false });
        expect(modelRequests(fetch)).toEqual([`GET ${desktop('bench')}`]);
        expect(files.parse).toHaveBeenCalledTimes(1);
        expect(shown.kind).toBe('loaded');
        if (shown.kind !== 'loaded') return;
        expect(shown.facts.url).toBe(desktop('bench'));
        expect(shown.facts.tier).toBe('desktop');
        expect(shown.facts.bytes).toBe(4096);
        expect(shown.facts.triangles).toBe(12);
        expect(shown.facts.textures).toEqual([{ width: 512, height: 256 }]);
        // A unit cube at the row's scale.
        expect(shown.facts.size.x).toBeCloseTo(MODEL_REGISTRY.bench.scale, 3);
        expect(shown.facts.room).toBeNull();
        expect(stage.standing).toHaveLength(1);
        stage.dispose();
    });

    it('shows a model under the stage material rule, the room fit too: the file\'s metalness 0, roughness 0.9 stands matte (#4819)', async () => {
        const fetch = cdn({ [desktop('bench')]: 200 });
        const { stage, files } = build({ fetch, manifest: manifestFor('bench') });
        files.parse.mockImplementationOnce(async () => new THREE.Group().add(
            new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ metalness: 0, roughness: 0.9 })),
        ));
        const shown = await stage.show({ id: 'bench', tier: 'desktop', placed: true });
        expect(shown.kind).toBe('loaded');
        const materials: THREE.MeshStandardMaterial[] = [];
        for (const placed of stage.standing) {
            placed.traverse(child => {
                const mesh = child as THREE.Mesh;
                if (mesh.isMesh && (mesh.material as THREE.MeshStandardMaterial).isMeshStandardMaterial) materials.push(mesh.material as THREE.MeshStandardMaterial);
            });
        }
        expect(materials.length).toBeGreaterThan(0);
        for (const material of materials) expect([material.metalness, material.roughness]).toEqual([0, 1]);
        stage.dispose();
    });

    it('choosing another model frees the last one', async () => {
        const fetch = cdn({ [desktop('bench')]: 200, [desktop('pot')]: 200 });
        const { stage, files } = build({ fetch, manifest: manifestFor('bench', 'pot') });
        await stage.show({ id: 'bench', tier: 'desktop', placed: false });
        const [bench] = files.geometries;
        expect(bench.dispose).not.toHaveBeenCalled();
        await stage.show({ id: 'pot', tier: 'desktop', placed: false });
        expect(bench.dispose).toHaveBeenCalledTimes(1);
        expect(files.geometries[1].dispose).not.toHaveBeenCalled();
        expect(stage.standing).toHaveLength(1);
        expect(stage.standing[0].name).toBe('model:pot');
        stage.dispose();
        expect(files.geometries[1].dispose).toHaveBeenCalledTimes(1);
    });

    it('another tier of the same model is one more file, and the tier left behind is freed', async () => {
        const fetch = cdn({ [desktop('bench')]: 200, [`${CDN}models/bench.phone.glb`]: 200 });
        const { stage, files } = build({ fetch, manifest: manifestFor('bench') });
        await stage.show({ id: 'bench', tier: 'desktop', placed: false });
        const shown = await stage.show({ id: 'bench', tier: 'phone', placed: false });
        expect(modelRequests(fetch)).toEqual([`GET ${desktop('bench')}`, `GET ${CDN}models/bench.phone.glb`]);
        expect(files.geometries[0].dispose).toHaveBeenCalledTimes(1);
        expect(shown.kind === 'loaded' && shown.facts.bytes).toBe(1000);
        stage.dispose();
    });

    it('as placed: the room fit stands beside the yard copy, from the same one file', async () => {
        const fetch = cdn({ [desktop('bench')]: 200 });
        const { stage } = build({ fetch, manifest: manifestFor('bench') });
        const shown = await stage.show({ id: 'bench', tier: 'desktop', placed: true });
        expect(modelRequests(fetch)).toEqual([`GET ${desktop('bench')}`]);
        expect(stage.standing).toHaveLength(2);
        expect(shown.kind).toBe('loaded');
        if (shown.kind !== 'loaded') return;
        const room = shown.facts.room!;
        expect(room).not.toBeNull();
        // Fitted inside its footprint (a share of it, so neighbours never touch).
        expect(room.size.x).toBeLessThanOrEqual(room.footprint.w + 1e-6);
        expect(room.size.z).toBeLessThanOrEqual(room.footprint.d + 1e-6);
        stage.dispose();
    });

    it('a file the CDN does not have is reported missing, with its URL, and nothing stands', async () => {
        // No manifest: each tier is HEAD-checked from the one asked for down.
        const fetch = cdn();
        const { stage, files } = build({ fetch, manifest: null });
        const shown = await stage.show({ id: 'bench', tier: 'desktop', placed: false });
        expect(modelRequests(fetch)).toEqual([`HEAD ${desktop('bench')}`, `HEAD ${CDN}models/bench.phone.glb`]);
        expect(files.parse).not.toHaveBeenCalled();
        expect(shown).toEqual({ kind: 'missing', urls: [desktop('bench'), `${CDN}models/bench.phone.glb`] });
        expect(stage.standing).toHaveLength(0);
        stage.dispose();
    });

    it('a placeholder row is said to be one, and nothing is asked', async () => {
        const fetch = cdn();
        const { stage } = build({ fetch });
        expect(MODEL_REGISTRY['forest-tree'].status).toBe('placeholder');
        expect(await stage.show({ id: 'forest-tree', tier: 'desktop', placed: false })).toEqual({ kind: 'placeholder' });
        expect(fetch).not.toHaveBeenCalled();
        stage.dispose();
    });

    it('a pick overtaken by a later one is dropped, and only the later model stands', async () => {
        const fetch = cdn({ [desktop('bench')]: 200, [desktop('pot')]: 200 });
        const { stage } = build({ fetch, manifest: manifestFor('bench', 'pot') });
        const first = stage.show({ id: 'bench', tier: 'desktop', placed: false });
        const second = stage.show({ id: 'pot', tier: 'desktop', placed: false });
        expect(await first).toEqual({ kind: 'stale' });
        expect((await second).kind).toBe('loaded');
        expect(stage.standing.map(object => object.name)).toEqual(['model:pot']);
        stage.dispose();
    });

    it('turns all the way round in eighths, and reset comes back front on', async () => {
        const { stage } = build();
        for (let i = 0; i < 9; i++) stage.turn(1);
        expect(stage.turntableYaw).toBeCloseTo((9 * Math.PI) / 4, 6);
        stage.reset();
        expect(stage.turntableYaw).toBeCloseTo(Math.PI * 2, 6);
        stage.turn(-1);
        stage.turn(-1);
        expect(stage.turntableYaw).toBeCloseTo((3 * Math.PI) / 2, 6);
        stage.dispose();
    });

    it('closing frees the renderer and its context', () => {
        const { stage, renderer } = build();
        stage.dispose();
        expect(renderer.dispose).toHaveBeenCalledTimes(1);
        expect(renderer.forceContextLoss).toHaveBeenCalledTimes(1);
    });

    it('lights each time of day with the camp look\'s exposure', () => {
        const { stage, renderer } = build();
        stage.setTime('night');
        const night = renderer.toneMappingExposure;
        stage.setTime('day');
        expect(renderer.toneMappingExposure).not.toBe(night);
        stage.dispose();
    });

    it('builds its light from the shared stage rig: the same light it set by hand before (#4819)', () => {
        const { stage, renderer } = build();
        const drawn: THREE.Scene[] = [];
        renderer.render.mockImplementation((scene: THREE.Scene) => drawn.push(scene));
        for (const time of ['day', 'golden', 'night'] as const) {
            stage.setTime(time);
            vi.mocked(requestAnimationFrame).mock.calls.at(-1)![0](performance.now() + 16);
            const lights = drawn.at(-1)!.children;
            const hemi = lights.find((child): child is THREE.HemisphereLight => child instanceof THREE.HemisphereLight)!;
            const sun = lights.find((child): child is THREE.DirectionalLight => child instanceof THREE.DirectionalLight)!;
            // What `setTime` wrote before the rig: each row's hex, its sun 20 units out, ACES at its exposure.
            const row = CAMP_3D.look.times[time];
            expect(hemi.color.equals(new THREE.Color().setHex(row.hemiSky)), time).toBe(true);
            expect(hemi.groundColor.equals(new THREE.Color().setHex(row.hemiGround)), time).toBe(true);
            expect(hemi.intensity).toBe(row.hemiIntensity);
            expect(sun.color.equals(new THREE.Color().setHex(row.sun)), time).toBe(true);
            expect(sun.intensity).toBe(row.sunIntensity);
            const before = sunDirection(row.elevationDeg, row.azimuthDeg).multiplyScalar(20);
            expect(sun.position.distanceTo(before), time).toBeLessThan(1e-12);
            expect(sun.target.position.toArray()).toEqual([0, 0, 0]);
            expect(renderer.toneMapping).toBe(THREE.CustomToneMapping); // the rig's graded ACES (stage-grade.ts)
            expect(renderer.toneMappingExposure).toBe(row.exposure);
            // One fill and one key: the rig's, never a second set beside them.
            expect(lights.filter(child => child instanceof THREE.HemisphereLight || child instanceof THREE.DirectionalLight)).toHaveLength(2);
        }
        stage.dispose();
    });
});

describe('the first view holds the whole model', () => {
    /** Run one frame of the stage's loop (the stubbed requestAnimationFrame's last callback). */
    function frame(): void {
        const calls = vi.mocked(requestAnimationFrame).mock.calls;
        calls.at(-1)![0](performance.now() + 16);
    }

    /** Each corner of every standing model's box, in the lens's normalized device coordinates. */
    function corners(stage: ModelViewerThreeStage): THREE.Vector3[] {
        stage.lens.updateMatrixWorld(true);
        return stage.standing.flatMap(object => {
            object.updateMatrixWorld(true);
            const box = new THREE.Box3().setFromObject(object);
            const points: THREE.Vector3[] = [];
            for (const x of [box.min.x, box.max.x]) {
                for (const y of [box.min.y, box.max.y]) {
                    for (const z of [box.min.z, box.max.z]) points.push(new THREE.Vector3(x, y, z).project(stage.lens));
                }
            }
            return points;
        });
    }

    const inFrame = (points: THREE.Vector3[]) => points.every(p => Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 && p.z < 1);

    async function shown(id: string) {
        const fetch = cdn({ [desktop(id)]: 200 });
        const built = build({ fetch, manifest: manifestFor(id) });
        built.stage.resize(640, 360, 1);
        const result = await built.stage.show({ id, tier: 'desktop', placed: false });
        expect(result.kind).toBe('loaded');
        frame();
        return built.stage;
    }

    it('a house (the dome, three units tall) is in frame roof and all, at every turn', async () => {
        expect(MODEL_REGISTRY.house_dome.scale).toBeGreaterThan(2.5);
        const stage = await shown('house_dome');
        for (let turn = 0; turn < 8; turn++) {
            expect(inFrame(corners(stage)), `turn ${turn}`).toBe(true);
            stage.turn(1);
            frame();
        }
        stage.dispose();
    });

    it('a pickup is framed close: its box fills a fair share of the stage', async () => {
        const stage = await shown('pickup_wood');
        const points = corners(stage);
        expect(inFrame(points)).toBe(true);
        const ys = points.map(p => p.y);
        // NDC spans 2 top to bottom; a speck would be a few hundredths of it.
        expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0.4);
        stage.dispose();
    });

    it('Reset view comes back to the whole model after a zoom in', async () => {
        const stage = await shown('house_dome');
        for (let i = 0; i < 12; i++) stage.zoom(-1);
        frame();
        expect(inFrame(corners(stage))).toBe(false);
        stage.reset();
        frame();
        expect(inFrame(corners(stage))).toBe(true);
        stage.dispose();
    });

    it('a narrower stage refits, so the model stays whole', async () => {
        const stage = await shown('house_dome');
        stage.resize(200, 400, 1);
        frame();
        expect(inFrame(corners(stage))).toBe(true);
        stage.dispose();
    });
});

describe('ModelViewerThreeStage.captureNeutral', () => {
    const angles = [MATERIAL_AUDIT.angles.threeQuarter, MATERIAL_AUDIT.angles.front];

    async function standing() {
        const built = build({ fetch: cdn({ [desktop('bench')]: 200 }), manifest: manifestFor('bench') });
        await built.stage.show({ id: 'bench', tier: 'desktop', placed: false });
        const mesh = built.stage.standing[0].getObjectByProperty('isMesh', true) as THREE.Mesh;
        const passes: { background: number | null; material: THREE.Material; toneMapping: THREE.ToneMapping; camera: THREE.Vector3 }[] = [];
        built.renderer.render.mockImplementation((scene: THREE.Scene, camera: THREE.Camera) => {
            passes.push({
                background: scene.background instanceof THREE.Color ? scene.background.getHex() : null,
                material: mesh.material as THREE.Material,
                toneMapping: built.renderer.toneMapping,
                camera: camera.position.clone(),
            });
        });
        return { ...built, mesh, passes };
    }

    it('shoots each angle lit, then unlit over black and over white', async () => {
        const { stage, passes } = await standing();
        const shots = stage.captureNeutral(angles, 8);
        expect(shots).toHaveLength(2);
        expect(passes.map(pass => pass.background)).toEqual([
            MATERIAL_AUDIT.look.background, 0x000000, 0xffffff,
            MATERIAL_AUDIT.look.background, 0x000000, 0xffffff,
        ]);
        expect(passes.every(pass => pass.toneMapping === THREE.NoToneMapping)).toBe(true);
        for (const shot of shots) {
            expect([shot.width, shot.height]).toEqual([8, 8]);
            for (const frame of [shot.lit, shot.albedoOnBlack, shot.albedoOnWhite]) expect(frame).toHaveLength(8 * 8 * 4);
        }
        stage.dispose();
    });

    it('draws the albedo passes with an unlit copy of each material, the same map, and puts the original back', async () => {
        const { stage, mesh, passes } = await standing();
        const original = mesh.material as THREE.MeshStandardMaterial;
        stage.captureNeutral(angles, 8);
        expect(passes[0].material).toBe(original);
        const unlit = passes[1].material as THREE.MeshBasicMaterial;
        expect(unlit).toBeInstanceOf(THREE.MeshBasicMaterial);
        expect(unlit.map).toBe(original.map);
        expect(mesh.material).toBe(original);
        stage.dispose();
    });

    it('reads rows top down, as an image is', async () => {
        const { stage } = await standing();
        const [shot] = stage.captureNeutral(angles, 4);
        // GL's last row is the image's first.
        expect([0, 1, 2, 3].map(row => shot.lit[row * 4 * 4])).toEqual([3, 2, 1, 0]);
        stage.dispose();
    });

    it('stands the front camera on the model\'s +Z, and the 3/4 one off to its right', async () => {
        const { stage, passes } = await standing();
        stage.captureNeutral(angles, 8);
        const [threeQuarter, front] = [passes[0].camera, passes[3].camera];
        expect(front.z).toBeGreaterThan(0);
        expect(Math.abs(front.x)).toBeLessThan(1e-6);
        expect(threeQuarter.x).toBeGreaterThan(0);
        expect(threeQuarter.x).toBeCloseTo(threeQuarter.z, 5);
        expect(threeQuarter.y).toBeGreaterThan(front.y);
        stage.dispose();
    });

    it('puts the stage back as it was: its light, grid, tone mapping and buffer', async () => {
        const { stage, renderer } = await standing();
        stage.resize(640, 360, 1);
        renderer.setSize.mockClear();
        stage.captureNeutral(angles, 8);
        expect(renderer.toneMapping).toBe(THREE.CustomToneMapping);
        expect(renderer.setSize).toHaveBeenLastCalledWith(640, 360, false);
        const grid = (stage as unknown as { ground: THREE.Group }).ground;
        expect(grid.visible).toBe(true);
        stage.dispose();
    });

    it('shoots nothing when nothing stands', () => {
        const { stage } = build();
        expect(stage.captureNeutral(angles, 8)).toEqual([]);
        stage.dispose();
    });
});

describe('albedoMaterialFor', () => {
    it("carries a graded material's grade, so the audit samples what a player sees", () => {
        const grade = materialGradeFor('table')!;
        const graded = new THREE.MeshStandardMaterial({ map: new THREE.Texture() });
        applyMaterialGrade(graded, grade);
        const albedo = albedoMaterialFor(graded) as THREE.MeshBasicMaterial;
        expect(albedo).toBeInstanceOf(THREE.MeshBasicMaterial);
        expect(albedo.map).toBe(graded.map);
        expect(materialGradeOf(albedo)).toBe(grade);
        expect(materialGradeOf(albedoMaterialFor(new THREE.MeshStandardMaterial()) as THREE.Material)).toBeNull();
    });
});

describe('measureModel', () => {
    it('counts indexed and unindexed triangles and each texture once', () => {
        const texture = Object.assign(new THREE.Texture(), { image: { width: 64, height: 32 } });
        const material = new THREE.MeshStandardMaterial({ map: texture, emissiveMap: texture });
        const root = new THREE.Group();
        root.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
        root.add(new THREE.Mesh(new THREE.BoxGeometry().toNonIndexed(), material));
        expect(measureModel(root)).toEqual({ triangles: 24, meshes: 2, textures: [{ width: 64, height: 32 }] });
    });
});
