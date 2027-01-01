import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PlotFacts, PlotFrame, PlotGardenFrame, PlotSceneSource, PlotTap } from '../../services/camp-3d-walk.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { campBiome, WINTER_BIOME } from '../../config/camp-biome.config';
import { CAMP_3D } from '../../config/camp-3d.config';
import { campRegistry } from '../../config/season-models.config';
import { campAtmosphere } from '../../config/camp-3d-atmosphere.config';
import { CAMP_3D_VFX } from '../../config/camp-3d-vfx.config';
import { CAMP_GROUND_COVER_ROWS, groundCoverDrawBudget, type CampGroundCoverRow } from '../../config/camp-ground-cover.config';
import { campPickupsFor } from '../../../../shared/config/camp/camp-pickups.config';
import { getFurnitureDef, type FurnitureDef } from '../../../../shared/config/furniture-registry';
import { HOME_TIER_COUNT } from '../../../../shared/config/home.config';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { GRAPHICS_PRESET_ORDER, graphicsForQuality, graphicsPreset, LIVE_RENDERERS, type GraphicsSettings } from '../../../../shared/lib/graphics/graphics-settings';
import { plantedFlower } from '../../../../shared/lib/garden/garden';
import { EXTERIOR_ID, exteriorSize, type PlacedItem, type RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { PmdAssetTextures } from '../../../../shared/lib/three/pmd-asset-textures';
import { isCrispDecal } from '../../../../shared/lib/three/crisp-surface';
import { PmdBillboard, type BillboardView } from '../../../../shared/lib/three/pmd-billboard';
import { CAMP_SCENERY_KINDS, flowerModelId, MODEL_REGISTRY, sceneryModelId, type ModelRow } from '../../../../shared/config/model-registry';
import type { ModelParser } from '../../../../shared/lib/three/pmd-model-library';
import { ObjectFrameType } from '../../../../shared/types/dungeon-object-types';
import { campTestField, FLAT_VALUE, FLAT_YARD_ORIGIN } from '../../../../../testing/camp-3d-field';
import type { Home3dSheetLookup } from '../home/home-3d-art';
import type { Home3dCursorState } from '../home/home-3d-cursor';
import { home3dCursorRect, home3dPieces, type Home3dDefLookup } from '../home/home-3d-layout';
import { home3dQualityOf, home3dSurfaceAnisotropy } from '../home/home-3d-decal';
import { FULL_FOLIAGE, type FoliageDetail } from './camp-3d-foliage';
import { conifer, oak, type Palette, type TreeGeometry } from './camp-3d-foliage-geometry';
import { CampLazyLawn } from './camp-3d-grass';
import type { CampPost } from './camp-3d-post';
import * as Camp3dEditorChunk from './camp-3d-editor';
import { camp3dEditorDistance } from './camp-3d-editor';
import * as Camp3dVfxChunk from './camp-3d-vfx';
import * as Camp3dFallsChunk from './camp-3d-falls';
import * as Camp3dSnowfallChunk from './camp-3d-snowfall';
import * as Camp3dCloudsChunk from './camp-3d-clouds';
import { LAWN_GROWN, type CardRimUniforms } from './camp-3d-materials';
import { Camp3dProps } from './camp-3d-props';
import { Camp3dScene, type Camp3dSceneOptions } from './camp-3d-scene';
import { bellSwayAngle, bellSwayMs } from '../../lib/bell-sway';
import { WATERING } from '../../lib/watering';
import type { WalkEffectFrame } from '../../services/walk-frame';
import type { ParticleFlipbookSheet } from '../../../../shared/lib/three/particle-flipbook';
import { CAMP_CROWNS } from './camp-3d-crowns';
import { STAGE_GRADE, STAGE_GRADE_UNIFORM } from '../../../../shared/lib/three/stage-grade';
import { useFurnitureShapes } from '../../../../../testing/furniture-shapes';

useFurnitureShapes();

/** A post chain with no GPU: what the scene asked of it. */
function fakePost() {
    return { setSize: vi.fn(), setEffects: vi.fn(), render: vi.fn(), dispose: vi.fn() } satisfies CampPost;
}

/** A renderer with no GPU, scoped to this scene: the camp, its loop and its camera stay real. */
class HeadlessCamp3dScene extends Camp3dScene {
    /** The camp's own draws straight to the canvas (an impostor bake renders its own scene, and is not one). */
    readonly rendered = vi.fn<(scene: THREE.Scene, camera: THREE.Camera) => void>();
    /** Field initialisers run after `super()`, so the GPU fake lives on the class, for a constructor that throws. */
    static gpu = HeadlessCamp3dScene.fakeGpu();
    static post = fakePost();
    /** The GPU string the fake context tells; '' is a browser that hides it. */
    static gpuName = '';

    static fakeGpu() {
        return {
            dispose: vi.fn(),
            forceContextLoss: vi.fn(),
            setPixelRatio: vi.fn(),
            setRenderTarget: vi.fn(),
            bakes: vi.fn(),
            shadowMap: { enabled: true, type: THREE.BasicShadowMap as THREE.ShadowMapType, autoUpdate: true, needsUpdate: false },
            toneMapping: THREE.NoToneMapping as THREE.ToneMapping,
            toneMappingExposure: 1,
        };
    }

    protected override createRenderer(): THREE.WebGLRenderer {
        const gpu = HeadlessCamp3dScene.gpu;
        const own = (this as unknown as { scene: THREE.Scene });
        return {
            render: (scene: THREE.Scene, camera: THREE.Camera) => (scene === own.scene ? this.rendered(scene, camera) : gpu.bakes(scene)),
            dispose: gpu.dispose,
            forceContextLoss: gpu.forceContextLoss,
            renderLists: { dispose: () => undefined },
            setPixelRatio: gpu.setPixelRatio,
            setSize: () => undefined,
            getDrawingBufferSize: (target: THREE.Vector2) => target.set(640, 360),
            getRenderTarget: () => null,
            setRenderTarget: gpu.setRenderTarget,
            getClearColor: (target: THREE.Color) => target.set(0x000000),
            getClearAlpha: () => 1,
            setClearColor: () => undefined,
            clear: () => undefined,
            shadowMap: gpu.shadowMap,
            getContext: () => ({
                getExtension: () => (HeadlessCamp3dScene.gpuName ? { UNMASKED_RENDERER_WEBGL: 1 } : null),
                getParameter: () => HeadlessCamp3dScene.gpuName,
            }),
            get toneMapping() { return gpu.toneMapping; },
            set toneMapping(value: THREE.ToneMapping) { gpu.toneMapping = value; },
            get toneMappingExposure() { return gpu.toneMappingExposure; },
            set toneMappingExposure(value: number) { gpu.toneMappingExposure = value; },
            outputColorSpace: '',
        } as unknown as THREE.WebGLRenderer;
    }

    protected override loadPost(): Promise<CampPost | null> {
        return Promise.resolve(HeadlessCamp3dScene.post);
    }

    /** The editor's chunk, already here: the editor's specs read its layer at once. */
    protected override editorChunk: typeof Camp3dEditorChunk | null = Camp3dEditorChunk;

    /** The effects chunk, the module itself: no lazy load a spec could leave in flight. A spec awaits `vfxSettled`. */
    protected override loadVfx(): Promise<typeof Camp3dVfxChunk> {
        return Promise.resolve(Camp3dVfxChunk);
    }

    /**
     * Does the camp grow its lawn? Off for every test, and on for those whose
     * subject the blades are part of (`growLawns`): scattering them over a
     * ground read node by node was nearly half of every scene built here.
     */
    static lawn = false;

    /** The blades' chunk, or a lawn of nothing (`CampLazyLawn` with no loader, the Snow's). */
    protected override async loadBladeGrass(): ReturnType<Camp3dScene['loadBladeGrass']> {
        if (HeadlessCamp3dScene.lawn) return super.loadBladeGrass();
        return { campLawn: () => Promise.resolve(new CampLazyLawn(null)) } as unknown as Awaited<ReturnType<Camp3dScene['loadBladeGrass']>>;
    }

    /** The Spring's falls, the module itself, for the same reason. A spec awaits `fallsSettled`. */
    protected override loadFalls(): Promise<typeof Camp3dFallsChunk> {
        return Promise.resolve(Camp3dFallsChunk);
    }

    /** The Snow's snowfall, the module itself, for the same reason. A spec awaits `snowfallSettled`. */
    protected override loadSnowfall(): Promise<typeof Camp3dSnowfallChunk> {
        return Promise.resolve(Camp3dSnowfallChunk);
    }

    /** The Cliff's cloud sea, the module itself, for the same reason. A spec awaits `cloudsSettled`. */
    protected override loadClouds(): Promise<typeof Camp3dCloudsChunk> {
        return Promise.resolve(Camp3dCloudsChunk);
    }
}

/** `grow`, growing each seed and palette's tree once for the file and giving out copies, each scene's own to free. */
function grownOnce<Rest extends readonly unknown[]>(grow: (seed: number, pal: Palette, ...rest: Rest) => TreeGeometry): typeof grow {
    const grown = new Map<string, TreeGeometry>();
    return (seed, pal, ...rest) => {
        const key = JSON.stringify([seed, pal.map(colour => colour.toArray()), rest]);
        const tree = grown.get(key) ?? grow(seed, pal, ...rest);
        grown.set(key, tree);
        return { kind: tree.kind, bark: tree.bark.clone(), leaves: tree.leaves.clone() };
    };
}

const TREES = { oak: grownOnce(oak), conifer: grownOnce(conifer) } satisfies Partial<FoliageDetail>;

/** A sliver of the world, so a spec builds in milliseconds: a small ground and a twentieth of the cover. */
const SLIVER = { foliage: { cover: 0.05, reach: 24, ...TREES }, ground: { size: 48, coarseStep: 3 } } as const;

/** All of the world, its trees still grown once. */
const WHOLE = { foliage: { ...FULL_FOLIAGE, ...TREES }, ground: CAMP_3D.world } as const;

/**
 * The camp scene (ticket #3303): terrain, house, yard pieces, sign and
 * actors composed on a headless renderer, driven through its own RAF loop.
 */

const CARD: FurnitureDef = {
    id: 'fixture_card',
    name: 'Fixture card',
    label: 'Fixture card',
    nameKey: 'fixture.card',
    frameType: ObjectFrameType.Single,
    baseTexture: 'Fixture_Card.None',
    footprint: { w: 1, h: 1 },
    art: { w: 16, h: 24 },
    layer: 'object',
    rotations: 4,
    size: 'small',
    category: 'seating',
    source: 'wares',
    shopWeight: 0,
    tint: 0x8a6a3e,
    itemTexture: 'fixture',
};
const defs: Home3dDefLookup = id => (id === CARD.id ? CARD : getFurnitureDef(id));
const DAY = '2026-11-02';

let counter = 0;
function item(furnitureId: string, x: number, y: number): PlacedItem {
    return { instanceId: `${furnitureId}-${++counter}`, furnitureId, x, y, rot: 0, layer: defs(furnitureId)!.layer };
}

/** A full yard: a card on most cells of the first rows, two boxes and a bed of flowers. */
function busyYard(): RoomLayout {
    const cards = Array.from({ length: 12 }, (_, n) => item(CARD.id, n % 6, Math.floor(n / 6)));
    return {
        id: EXTERIOR_ID, w: 6, h: 6, placed: [
            ...cards,
            item('table', 0, 2), item('table', 3, 2),
            plantedFlower(item('flowers_town_1', 0, 4), DAY),
            plantedFlower(item('flowers_town_1', 2, 4), DAY),
        ],
    };
}

const sheets: Home3dSheetLookup = key => (key === 'House_Plain' ? { image: 'House_Plain.png', frame_width: 96, frame_height: 112, rows: 1 } : undefined);

function facts(yard: RoomLayout | null = busyYard()): PlotFacts {
    return {
        terrainId: 'forest',
        painting: { key: 'forest-below', image: 'feature/district/forest.png', w: 320, h: 320 },
        yardOrigin: FLAT_YARD_ORIGIN,
        yard,
        house: { structure: 'house', sheet: 'House_Plain', w: 96, h: 112, door: { x: 144, y: 136 } },
        sign: { x: 260, y: 150 },
    };
}

const body = { species: 'Pikachu', variant: { shiny: false }, dir: 'down' as const, moving: false };
/** The leader and a ghost on the ramp west of the yard, and a resident in it. */
function plotFrame(): PlotFrame {
    return {
        terrainId: 'forest',
        leader: { ...body, x: 28, y: 300, running: false, sitting: false },
        ghosts: [{ ...body, id: 'peer', x: 52, y: 300 }],
        residents: [{ ...body, id: 'resident', x: 150, y: 150 }],
        prompt: null,
        chat: [],
        pickups: [],
        stageActors: [],
        camera: { x: 0, y: 0, following: true },
    };
}

function sheet() {
    return {
        dexId: '0025', variantId: '0000', animations: new Map([['Idle', {
            name: 'Idle', texture: new THREE.Texture(), imageSize: { w: 16, h: 128 }, frameSize: { w: 16, h: 16 },
            durations: [1], feetTexels: 0,
            frames: new Map(Array.from({ length: 8 }, (_, row) => [`${row}_0`, { x: 0, y: row * 16, w: 16, h: 16 }])),
        }]]),
    };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

/** Draw calls the way WebGL submits them: one per visible mesh, one per visible material group. */
/**
 * Whether `object` is one of a grass layer's further tiles (`InstanceTiles`),
 * under the one that carries it. The budgets count a layer as one: how many
 * of its tiles a frame draws is the camera's to say, and
 * `camp-3d-blade-grass.spec.ts` bounds them.
 */
function isGrassTile(object: THREE.Object3D): boolean {
    return object.name.startsWith('camp-3d-grass:') && object.parent?.name === object.name;
}

function drawCalls(scene: THREE.Scene): number {
    let calls = 0;
    scene.traverseVisible(object => {
        if (!(object instanceof THREE.Mesh) || isGrassTile(object)) return;
        calls += Array.isArray(object.material)
            ? object.geometry.groups.filter((group: { materialIndex?: number }) => (object.material as THREE.Material[])[group.materialIndex ?? 0].visible).length
            : Number(object.material.visible);
    });
    return calls;
}

let tick: FrameRequestCallback | undefined;
let raf: ReturnType<typeof vi.spyOn>;
let cancel: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
    HeadlessCamp3dScene.gpu = HeadlessCamp3dScene.fakeGpu();
    HeadlessCamp3dScene.post = fakePost();
    HeadlessCamp3dScene.gpuName = '';
    HeadlessCamp3dScene.lawn = false;
    tick = undefined;
    raf = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(next => {
        tick = next;
        return 1;
    });
    cancel = vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => undefined);
    const texture = () => Promise.resolve(new THREE.DataTexture(new Uint8Array(32 * 32 * 4).fill(255), 32, 32));
    vi.spyOn(PmdAssetTextures.prototype, 'image').mockImplementation(texture);
    vi.spyOn(PmdAssetTextures.prototype, 'imageRegion').mockImplementation(texture);
});

afterEach(() => {
    vi.restoreAllMocks();
});

/** For a `describe` whose scenes grow their lawn (`HeadlessCamp3dScene.lawn`). */
function growLawns(): void {
    beforeEach(() => {
        HeadlessCamp3dScene.lawn = true;
    });
}

function build(over: Partial<Camp3dSceneOptions> & { yard?: RoomLayout | null; frame?: () => PlotFrame | null } = {}) {
    const { yard, frame, ...rest } = over;
    const source: PlotSceneSource = { facts: () => facts(yard === undefined ? busyYard() : yard), frame: frame ?? plotFrame };
    const options: Camp3dSceneOptions = {
        source,
        field: campTestField(),
        crowns: CAMP_CROWNS,
        resolveAssetUrl: path => path,
        sheets,
        defs,
        gardenDay: DAY,
        onContextLost: vi.fn(),
        onFrameError: vi.fn(),
        reducedMotion: true,
        ...SLIVER,
        ...rest,
    };
    const scene = new HeadlessCamp3dScene(document.createElement('canvas'), options);
    const internals = scene as unknown as { scene: THREE.Scene; sprites: { load(): Promise<unknown> } };
    vi.spyOn(internals.sprites, 'load').mockImplementation(async () => sheet());
    return { scene, options, three: internals.scene };
}

/** Start the loop and run `frames` frames, letting the sprite loads land after the first. */
async function run(scene: Camp3dScene, frames = 3): Promise<void> {
    scene.start();
    tick!(16);
    await settle();
    for (let n = 2; n <= frames; n++) tick!(16 * n);
}

describe('Camp3dScene — build and dispose', () => {
    it('builds the ground, the world, the props and the camera, tone-mapped and lit for golden hour', async () => {
        const { scene, three } = build();
        await run(scene);
        for (const name of ['camp-3d-ground', 'camp-3d-sky', 'camp-3d-pond', 'camp-3d-foliage', 'camp-3d-props']) {
            expect(three.getObjectByName(name), name).toBeDefined();
        }
        expect(scene.counts()).toMatchObject({ pieces: 16, house: true, sign: true, pickups: 0, models: 0, actors: 3, actorsShown: 3 });
        expect(scene.counts().foliage.nearTrees).toBeGreaterThan(0);
        const gpu = HeadlessCamp3dScene.gpu;
        // The rig's graded curve (`stage-grade.ts`): ACES and the time of day's grade.
        expect(gpu.toneMapping).toBe(THREE.CustomToneMapping);
        expect(scene.timeOfDay).toBe('golden');
        expect(gpu.toneMappingExposure).toBe(CAMP_3D.look.times.golden.exposure);
        expect(three.fog).toBeInstanceOf(THREE.Fog);
        // The ground is vertex coloured: no painting is fetched for it.
        expect(PmdAssetTextures.prototype.image).not.toHaveBeenCalledWith('feature/district/forest.png');
        // Every tree variant was baked into its billboard once.
        expect(gpu.bakes).toHaveBeenCalledTimes(CAMP_3D.forest.variants.oaks + CAMP_3D.forest.variants.conifers);
        scene.dispose();
    });

    it('frees every geometry, material, texture and render target on dispose, then forces the context lost', async () => {
        HeadlessCamp3dScene.lawn = true;
        const { scene, three } = build({ graphics: graphicsPreset('high') });
        await run(scene);
        const freed: ReturnType<typeof vi.spyOn>[] = [];
        three.traverse(child => {
            const mesh = child as THREE.Mesh;
            if (!mesh.isMesh) return;
            freed.push(vi.spyOn(mesh.geometry, 'dispose'));
            for (const material of [mesh.material].flat()) freed.push(vi.spyOn(material, 'dispose'));
        });
        // The pieces' art is the texture source's; the leaf cutout is the camp's own.
        const foliage = three.getObjectByName('camp-3d-foliage')!;
        const leaves = foliage.children
            .map(child => (child as THREE.Mesh).material as THREE.MeshLambertMaterial)
            .find(material => material.alphaTest === CAMP_3D.forest.alphaTest && material.map)!;
        freed.push(vi.spyOn(leaves.map!, 'dispose'));
        const targets = vi.spyOn(THREE.WebGLRenderTarget.prototype, 'dispose');
        const textures = vi.spyOn(PmdAssetTextures.prototype, 'dispose');
        const billboards = vi.spyOn(PmdBillboard.prototype, 'dispose');
        expect(freed.length).toBeGreaterThan(2 * (1 + 1 + 1 + 16 + 1 + 3));
        scene.dispose();
        for (const spy of freed) expect(spy).toHaveBeenCalled();
        expect(targets.mock.calls.length).toBeGreaterThanOrEqual(CAMP_3D.forest.variants.oaks + CAMP_3D.forest.variants.conifers);
        expect(textures).toHaveBeenCalledTimes(1);
        expect(billboards).toHaveBeenCalledTimes(3);
        expect(HeadlessCamp3dScene.post.dispose).toHaveBeenCalledTimes(1);
        expect(HeadlessCamp3dScene.gpu.dispose).toHaveBeenCalledTimes(1);
        expect(HeadlessCamp3dScene.gpu.forceContextLoss).toHaveBeenCalledTimes(1);
        expect(cancel).toHaveBeenCalled();
        expect(three.children).toHaveLength(0);
        // Twice is once.
        scene.dispose();
        expect(HeadlessCamp3dScene.gpu.forceContextLoss).toHaveBeenCalledTimes(1);
    });

    it('draws nothing while the player is indoors, frees its pictures and the shadow map, and draws again after', async () => {
        const { scene } = build();
        scene.resize(640, 360, 1);
        scene.start();
        tick!(16);
        const three = (scene as unknown as { scene: THREE.Scene }).scene;
        const picture = new THREE.Texture();
        const freed = vi.fn();
        picture.addEventListener('dispose', freed);
        three.add(new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ map: picture })));
        const drawn = scene.frameCount();
        scene.rest(true);
        tick!(500);
        expect(scene.frameCount()).toBe(drawn);
        await vi.waitFor(() => expect(freed).toHaveBeenCalledOnce());
        const asked = raf.mock.calls.length;
        // Neither a start nor a new size wakes it.
        scene.start();
        scene.resize(800, 600, 1);
        expect(raf.mock.calls.length).toBe(asked);
        scene.rest(false);
        expect(raf.mock.calls.length).toBe(asked + 1);
        tick!(1000);
        expect(scene.frameCount()).toBeGreaterThan(drawn);
        scene.dispose();
    });

    it('is one of the live renderers the performance overlay reads while it is up, and none once a build has thrown', () => {
        const before = LIVE_RENDERERS.size;
        const { scene } = build();
        expect(LIVE_RENDERERS.size).toBe(before + 1);
        scene.dispose();
        expect(LIVE_RENDERERS.size).toBe(before);
        const broken: Home3dSheetLookup = () => { throw new Error('manifest'); };
        expect(() => build({ sheets: broken })).toThrow('manifest');
        expect(LIVE_RENDERERS.size).toBe(before);
    });

    it('frees the context when the camp throws while it is built, and rethrows', () => {
        const broken: Home3dSheetLookup = () => { throw new Error('manifest'); };
        expect(() => build({ sheets: broken })).toThrow('manifest');
        expect(HeadlessCamp3dScene.gpu.dispose).toHaveBeenCalledTimes(1);
        expect(HeadlessCamp3dScene.gpu.forceContextLoss).toHaveBeenCalledTimes(1);
    });

    it('hands a throwing frame to onFrameError once and asks for no further frame', async () => {
        // The constructor reads one frame for the camera's first pivot; every draw after throws.
        let calls = 0;
        const { scene, options } = build({
            frame: () => {
                if (++calls > 1) throw new Error('frame');
                return plotFrame();
            },
        });
        scene.start();
        const asked = raf.mock.calls.length;
        tick!(16);
        expect(options.onFrameError).toHaveBeenCalledTimes(1);
        expect(options.onFrameError).toHaveBeenCalledWith(new Error('frame'));
        expect(raf.mock.calls.length).toBe(asked);
        scene.dispose();
    });

    it('reports a lost context to its owner and keeps the browser from restoring it', () => {
        const canvas = document.createElement('canvas');
        const onContextLost = vi.fn();
        const scene = new HeadlessCamp3dScene(canvas, {
            source: { facts: () => facts(), frame: plotFrame }, field: campTestField(), crowns: CAMP_CROWNS, resolveAssetUrl: path => path,
            sheets, defs, onContextLost, onFrameError: vi.fn(), ...SLIVER,
        });
        const event = new Event('webglcontextlost', { cancelable: true });
        canvas.dispatchEvent(event);
        expect(onContextLost).toHaveBeenCalledTimes(1);
        expect(event.defaultPrevented).toBe(true);
        scene.dispose();
        canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
        expect(onContextLost).toHaveBeenCalledTimes(1);
    });
});

describe('Camp3dScene — on the heightfield', () => {
    it('stands every actor\'s feet at the heightfield\'s height, uphill higher on the slope', async () => {
        // The scene hands every billboard one scratch vector, so read it as it is set.
        const last = new Map<PmdBillboard, number>();
        const setAnchor = PmdBillboard.prototype.setAnchor;
        vi.spyOn(PmdBillboard.prototype, 'setAnchor').mockImplementation(function (this: PmdBillboard, point: THREE.Vector3) {
            last.set(this, point.y);
            setAnchor.call(this, point);
        });
        const { scene, options } = build();
        await run(scene);
        const field = options.field;
        const ys = [...last.values()].sort((a, b) => a - b);
        const expected = [field.heightAt(28, 300), field.heightAt(52, 300), field.heightAt(150, 150)].sort((a, b) => a - b);
        expect(ys).toHaveLength(3);
        ys.forEach((y, index) => expect(y).toBeCloseTo(expected[index], 6));
        // The two on the ramp stand at different heights.
        expect(field.heightAt(52, 300)).toBeGreaterThan(field.heightAt(28, 300));
        scene.dispose();
    });

    it('lays the yard pieces on the flat square and the house on its door', async () => {
        const { scene, options, three } = build();
        await run(scene);
        const flat = (FLAT_VALUE * CAMP_3D.heightWorld) / 255;
        const props = three.getObjectByName('camp-3d-props')!;
        const boxes = props.children.filter(child => child.name.startsWith('home-3d-box:'));
        expect(boxes).toHaveLength(2);
        for (const box of boxes) expect(box.position.y).toBeCloseTo(flat, 9);
        const house = three.getObjectByName('camp-3d-house')!;
        expect(house.position.y).toBeCloseTo(options.field.heightAt(144, 136), 9);
        scene.dispose();
    });

    it('outlines the walk-up prompt\'s target (the house, a yard piece) as drawn, only while the prompt\'s chip shows', async () => {
        const stool = item(CARD.id, 4, 4);
        const yard: RoomLayout = { id: EXTERIOR_ID, w: 6, h: 6, placed: [stool] };
        let prompt: PlotFrame['prompt'] = { text: '[E] Door', x: 144, y: 136, lift: 0.25, target: { kind: 'house' } };
        let following = true;
        const { scene, three } = build({ yard, frame: () => ({ ...plotFrame(), prompt, camera: { x: 0, y: 0, following } }) });
        await run(scene, 2);
        const house = three.getObjectByName('camp-3d-house')!;
        expect(scene.outlined().objects).toEqual([house]);
        expect(scene.outlined().meshes.length).toBeGreaterThan(0);
        expect(three.getObjectByName('camp-3d-house')).toBe(house);
        // Turned round behind it, the house is see-through: a ring would fill it.
        const seeThrough = vi.spyOn(Camp3dProps.prototype, 'houseSeeThrough', 'get').mockReturnValue(true);
        tick!(72);
        expect(scene.outlined().meshes).toEqual([]);
        seeThrough.mockRestore();
        // The yard's stool, walked up to: its own card, nothing of it changed.
        const card = three.getObjectByName(`home-3d-card:${stool.instanceId}`) as THREE.Mesh;
        const material = card.material;
        prompt = { text: '[E] Sit', x: 0, y: 0, lift: 0.25, target: { kind: 'piece', instanceId: stool.instanceId } };
        tick!(80);
        expect(scene.outlined().objects).toEqual([card]);
        expect(scene.outlined().meshes[0].parent).toBe(card);
        expect(card.material).toBe(material);
        // A story holding the camera hides the chip, and the outline with it.
        following = false;
        tick!(96);
        expect(scene.outlined().meshes).toEqual([]);
        following = true;
        prompt = null;
        tick!(112);
        expect(scene.outlined().meshes).toEqual([]);
        scene.dispose();
    });

    it('orbits a pivot at the ground\'s height under the leader', async () => {
        const { scene, options } = build();
        await run(scene, 3);
        const field = options.field;
        const pivotY = field.heightAt(28, 300) + CAMP_3D.view.pivotRise;
        const feet = field.toWorld(28, 300);
        const { pitch, startDistance } = CAMP_3D.camera;
        const lens = scene.cameraState();
        // On the start stop's ray out of that pivot; the arm may be shortened
        // to keep the lens out of the bank's trees (clearArm), never lengthened.
        const up = (lens.y - pivotY) / Math.cos(pitch);
        expect(lens.x).toBeCloseTo(feet.x, 6);
        expect((lens.z - feet.z) / Math.sin(pitch)).toBeCloseTo(up, 6);
        expect(up).toBeGreaterThanOrEqual(CAMP_3D.cameraClear.arm.minLength - 1e-6);
        expect(up).toBeLessThanOrEqual(startDistance + 1e-6);
        scene.dispose();
    });
});

/**
 * The first frame's camera (owner 2026-11-30: "the camera doesn't zoom in on
 * the pokemon until they start moving, it centered on the middle of the
 * room"). With motion on, so nothing is snapped by reduced motion: the
 * first drawn frame is framed on the leader at the follow's distance, and
 * the first step moves nothing.
 */
describe('Camp3dScene — the first frame is framed on the leader', () => {
    /** The pose and pivot the last draw used: the scene's camera, read back through its stage camera. */
    function drawn(scene: Camp3dScene) {
        const camera = scene.stageCamera;
        return { pivot: { ...camera.pivot }, dist: camera.step(0, null).dist, az: camera.azimuth };
    }

    it('on the first drawn frame: the pivot on the leader\'s feet, at the start distance, at the start stop', async () => {
        // The fixture's house stands far from the leader, out of the start framing: this used to open wide on both.
        const { scene, options } = build({ reducedMotion: false });
        await run(scene, 1);
        const feet = options.field.toWorld(28, 300);
        const first = drawn(scene);
        expect(first.pivot.x).toBeCloseTo(feet.x, 9);
        expect(first.pivot.z).toBeCloseTo(feet.z, 9);
        expect(first.dist).toBe(CAMP_3D.camera.startDistance);
        expect(first.az).toBe(CAMP_3D.camera.startAzimuth);
        scene.dispose();
    });

    it('takes the first step without a jump: a step inside the dead zone moves neither the pivot nor the distance', async () => {
        let x = 26;
        const { scene } = build({ reducedMotion: false, frame: () => ({ ...plotFrame(), leader: { ...plotFrame().leader, x } }) });
        await run(scene, 2);
        const before = drawn(scene);
        x = 28;
        tick!(16 * 3);
        tick!(16 * 4);
        const after = drawn(scene);
        expect(after.pivot).toEqual(before.pivot);
        expect(after.dist).toBe(before.dist);
        scene.dispose();
    });

    it('a leader that arrives after the first frame (a reload, a second player\'s join) is cut to, not eased to', async () => {
        let frame: PlotFrame | null = null;
        const { scene, options } = build({ reducedMotion: false, frame: () => frame });
        await run(scene, 2);
        frame = { ...plotFrame(), leader: { ...plotFrame().leader, x: 200, y: 280 } };
        tick!(16 * 3);
        const feet = options.field.toWorld(200, 280);
        const first = drawn(scene);
        expect(first.pivot.x).toBeCloseTo(feet.x, 9);
        expect(first.pivot.z).toBeCloseTo(feet.z, 9);
        expect(first.dist).toBe(CAMP_3D.camera.startDistance);
        scene.dispose();
    });

    it('a resumed framing (Decorate\'s return) keeps its heading and distance; the cut moves only the pivot', async () => {
        const { scene, options } = build({ reducedMotion: false });
        scene.stageCamera.setReducedMotion(true);
        scene.stageCamera.turn(1);
        scene.stageCamera.zoomTo(11);
        scene.stageCamera.setReducedMotion(false);
        await run(scene, 1);
        const feet = options.field.toWorld(28, 300);
        const first = drawn(scene);
        expect(first.pivot.x).toBeCloseTo(feet.x, 9);
        expect(first.dist).toBe(11);
        expect(first.az).toBe(CAMP_3D.camera.free.step);
        scene.dispose();
    });
});

/**
 * The staged reveal (owner 2026-11-30, `CAMP_REVEAL`): the first frame waits
 * for what the player stands on, walks into and is lit by, and the set
 * dressing streams in after it.
 */
/** Has the scene asked for the deferred half (its staging gate open)? */
function revealed(scene: Camp3dScene): boolean {
    return (scene as unknown as { staging: { isOpen: boolean } }).staging.isOpen;
}

describe('Camp3dScene — the staged reveal', () => {
    growLawns();

    /**
     * A fake GPU's compile: each `compile` call records the objects it walked
     * and asks for their materials' programs, which link at once or once the
     * spec releases them; `parallel` is whether the context has
     * KHR_parallel_shader_compile.
     */
    function compiles(scene: Camp3dScene, { held = false, parallel = true } = {}) {
        const calls: { objects: THREE.Object3D[]; target: THREE.WebGLRenderTarget | null; release: () => void }[] = [];
        const renderer = (scene as unknown as { renderer: THREE.WebGLRenderer }).renderer;
        // The bound target, as a real renderer keeps it: what a program is compiled for.
        let bound: THREE.WebGLRenderTarget | null = null;
        renderer.getRenderTarget = () => bound;
        renderer.setRenderTarget = target => { bound = target as THREE.WebGLRenderTarget | null; };
        const programs = new Map<THREE.Material, { ready: boolean }>();
        const compile = vi.fn((root: THREE.Object3D) => {
            const objects: THREE.Object3D[] = [];
            const state = { ready: !held };
            root.traverse(object => {
                objects.push(object);
                const material = (object as THREE.Mesh).material;
                for (const m of Array.isArray(material) ? material : material ? [material] : []) if (!programs.has(m)) programs.set(m, state);
            });
            calls.push({ objects, target: bound, release: () => { state.ready = true; } });
            return new Set<THREE.Material>([...programs.keys()].filter(m => programs.get(m) === state));
        });
        renderer.compile = compile as unknown as THREE.WebGLRenderer['compile'];
        (renderer as unknown as { properties: unknown }).properties = {
            get: (material: THREE.Material) => {
                const program = programs.get(material);
                return { currentProgram: program ? { isReady: () => program.ready } : undefined };
            },
        };
        (renderer as unknown as { extensions: unknown }).extensions = { has: (name: string) => parallel && name === 'KHR_parallel_shader_compile' };
        const compiled = (object: THREE.Object3D) => calls.some(call => call.objects.includes(object));
        return { calls, compile, compiled, bound: () => bound };
    }

    /** The host says the reveal is on screen; then the drawn frames and the time the deferred half waits for. */
    function openDeferred(scene: Camp3dScene): void {
        scene.revealShown();
        const from = (scene as unknown as { lastMs: number }).lastMs;
        const { afterFrames, afterMs } = CAMP_3D.reveal;
        for (let n = 1; n <= afterFrames; n++) tick!(from + n * (afterMs / afterFrames + 1));
    }

    /** `run` for a staged scene: started, settled, then `frames` drawn frames. */
    async function runStaged(scene: Camp3dScene, frames: number): Promise<void> {
        scene.start();
        await settle();
        await settle();
        for (let n = 1; n <= frames; n++) {
            tick!(16 * n);
            await settle();
        }
    }

    /** The scene's lens as a frustum, at its pose now or `dist` back along it. */
    function lensFrustum(scene: Camp3dScene, dist?: number): THREE.Frustum {
        const camera = (scene as unknown as { camera: THREE.PerspectiveCamera }).camera.clone();
        if (dist !== undefined) {
            const pivot = (scene as unknown as { pivot: THREE.Vector3 }).pivot;
            camera.position.sub(pivot).setLength(dist).add(pivot);
        }
        camera.updateMatrixWorld();
        camera.updateProjectionMatrix();
        return new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    }

    /** A small marker mesh, its own material, at a world point. */
    function marker(at: THREE.Vector3): THREE.Mesh {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), new THREE.MeshBasicMaterial());
        mesh.position.copy(at);
        mesh.updateMatrixWorld();
        return mesh;
    }

    it('on a context without parallel compile, compiles nothing ahead and starts its loop at once', async () => {
        const { scene } = build({ staged: true, graphics: graphicsForQuality('full'), reducedMotion: false });
        const gpu = compiles(scene, { parallel: false });
        scene.start();
        expect(raf).toHaveBeenCalledOnce();
        await runStaged(scene, 2);
        await scene.revealReady(60_000);
        openDeferred(scene);
        // The lawn stands at a drawn frame of its own (one arrival a frame, staged), with no compile ahead.
        let frame = 2000;
        await vi.waitFor(async () => {
            tick!(frame += 16);
            await settle();
            expect(scene.counts().grass).toBeGreaterThan(0);
        });
        // The lawn stood without a compile ahead; nothing else was asked for either.
        expect(scene.counts().grass).toBeGreaterThan(0);
        expect(gpu.compile).not.toHaveBeenCalled();
        scene.dispose();
    });

    it('with parallel compile, starts its loop at once too, and the reveal waits for what the next frame draws, and only that', async () => {
        const { scene, three } = build({ staged: true });
        // Far behind the leader's lens: drawn, but not by the frame the reveal shows.
        const behind = marker(new THREE.Vector3(0, 0, 400));
        three.add(behind);
        const gpu = compiles(scene);
        scene.start();
        // Nothing ahead of the first frame: wherever a link is on the main thread, a draw would wait on it anyway.
        expect(raf).toHaveBeenCalledOnce();
        expect(gpu.calls).toHaveLength(0);
        let ready = false;
        const reveal = scene.revealReady(60_000).then(() => { ready = true; });
        let n = 1;
        await vi.waitFor(async () => {
            tick!(16 * n++);
            await settle();
            expect(ready).toBe(true);
        });
        await reveal;
        // The reveal's last ask is the frame to come: inside its lens, or never culled, and never what is behind it.
        const asked = gpu.calls.at(-1)!.objects;
        expect(asked.length).toBeGreaterThan(0);
        expect(asked).not.toContain(behind);
        const frustum = lensFrustum(scene);
        for (const object of asked) expect(!object.frustumCulled || frustum.intersectsObject(object), object.name).toBe(true);
        // The lens stood on the leader for it.
        const feet = build().options.field.toWorld(28, 300);
        expect(scene.stageCamera.pivot.x).toBeCloseTo(feet.x, 9);
        scene.dispose();
    });

    it('compiles a program as it will be drawn: into a buffer under the post chain, to the canvas on Low', async () => {
        for (const [quality, throughPost] of [['full', true], ['light', false]] as const) {
            const { scene } = build({ staged: true, graphics: graphicsForQuality(quality) });
            const gpu = compiles(scene);
            await runStaged(scene, 1);
            const reveal = scene.revealReady(60_000);
            for (let n = 2; n < 8; n++) {
                tick!(16 * n);
                await settle();
            }
            await reveal;
            expect(gpu.calls.at(-1)!.target !== null, quality).toBe(throughPost);
            // …and the canvas is bound again after.
            expect(gpu.bound(), quality).toBeNull();
            scene.dispose();
        }
    });

    it('the required set: the house, the yard and the leader\'s sprite, then the next frame\'s programs; not the lawn, the flowers or the landscaping', async () => {
        const held: (() => void)[] = [];
        const landSheet = () => held.splice(0).forEach(land => land());
        const { scene, three } = build({ staged: true, graphics: graphicsForQuality('full'), reducedMotion: false });
        const behind = marker(new THREE.Vector3(0, 0, 400));
        three.add(behind);
        const sprites = (scene as unknown as { sprites: { load(): Promise<unknown> } }).sprites;
        vi.spyOn(sprites, 'load').mockImplementation(() => new Promise(resolve => held.push(() => resolve(sheet()))));
        const gpu = compiles(scene);
        let ready = false;
        void scene.revealReady(60_000).then(() => { ready = true; });
        await runStaged(scene, 1);
        await scene.propsSettled();
        await scene.houseSettled();
        for (let n = 2; n < 6; n++) {
            tick!(16 * n);
            await settle();
        }
        // The house and the yard are in; the leader's sprite is not, so neither is the reveal.
        expect(ready).toBe(false);
        landSheet();
        let n = 6;
        await vi.waitFor(async () => {
            tick!(16 * n++);
            await settle();
            expect(ready).toBe(true);
        });
        // Asked for before it counted as ready (the frame to come), and not past the lens.
        expect(gpu.calls.length).toBeGreaterThanOrEqual(1);
        expect(gpu.compiled(behind)).toBe(false);
        // Nothing deferred has been built yet: no blades, no flowers.
        expect(revealed(scene)).toBe(false);
        expect(scene.counts().grass).toBe(0);
        expect(scene.counts().wildFlowers).toBe(0);
        scene.dispose();
    });

    it('after the reveal: the lawn compiled before it stands, and the rest of what is drawn one program a drawn frame', async () => {
        const { scene, three } = build({ staged: true, graphics: graphicsForQuality('full'), reducedMotion: false });
        const behind = Array.from({ length: 3 }, (_, i) => marker(new THREE.Vector3(i, 0, 400)));
        three.add(...behind);
        const gpu = compiles(scene);
        await runStaged(scene, 2);
        await scene.revealReady(60_000);
        // Ready is not on screen: nothing opens until the host says the reveal is up.
        for (let n = 0; n < CAMP_3D.reveal.afterFrames + 2; n++) tick!(16 * (3 + n));
        expect(revealed(scene)).toBe(false);
        scene.revealShown();
        const from = 16 * (4 + CAMP_3D.reveal.afterFrames);
        // Enough frames but not the curtain's fade, then the fade too.
        for (let n = 1; n <= CAMP_3D.reveal.afterFrames; n++) tick!(from + n);
        expect(revealed(scene)).toBe(false);
        tick!(from + CAMP_3D.reveal.afterMs + 1);
        expect(revealed(scene)).toBe(true);
        await scene.grassSettled();
        const lawn = three.getObjectByName('camp-3d-grass')!;
        // The lawn's own group, walked whole (its draws are hidden until they show), before it stood.
        expect(gpu.calls.some(call => call.objects[0]?.name === 'camp-3d-grass' && call.objects[0] !== lawn)).toBe(true);
        expect(scene.counts().grass).toBeGreaterThan(0);
        let frame = 40;
        for (let k = 0; k < 400 && !behind.every(gpu.compiled); k++) {
            const before = gpu.calls.length;
            tick!(16 * frame++);
            await settle();
            const asked = gpu.calls.slice(before).filter(call => call.objects.length === 1);
            expect(asked.length).toBeLessThanOrEqual(1);
        }
        expect(behind.every(gpu.compiled)).toBe(true);
        scene.dispose();
    });

    it('a zoom out asks, on every context, for what its goal will draw before the ease brings it in', async () => {
        const { scene, three } = build({ staged: true, graphics: graphicsForQuality('light'), reducedMotion: false });
        const gpu = compiles(scene, { parallel: false });
        await runStaged(scene, 3);
        // A point just past the frame's right edge now, inside it from the far clamp.
        const near = lensFrustum(scene);
        const far = lensFrustum(scene, CAMP_3D.camera.maxDistance);
        const pivot = (scene as unknown as { pivot: THREE.Vector3 }).pivot.clone();
        let at: THREE.Vector3 | null = null;
        for (let dx = 0.5; dx < 30 && !at; dx += 0.25) {
            const p = pivot.clone().add(new THREE.Vector3(dx, 0, 0));
            if (!near.containsPoint(p) && far.containsPoint(p)) at = p;
        }
        expect(at).not.toBeNull();
        const edge = marker(at!);
        three.add(edge);
        tick!(16 * 4);
        expect(gpu.compiled(edge)).toBe(false);
        scene.stageCamera.zoom(CAMP_3D.camera.maxDistance);
        tick!(16 * 5);
        // Queued at the zoom's first frame (in the fake nothing drawn has a program, so the whole goal is queued), one a frame.
        const queued = (scene as unknown as { compiles: { pending: readonly THREE.Object3D[] } }).compiles.pending;
        expect(queued).toContain(edge);
        const turn = queued.indexOf(edge);
        for (let n = 0; n <= turn; n++) tick!(16 * (6 + n));
        expect(gpu.compiled(edge)).toBe(true);
        scene.dispose();
    });

    it('grows the lawn in from the leader outwards, nearer first, and whole once the ring has passed', async () => {
        const { scene } = build({ staged: true, graphics: graphicsForQuality('full'), reducedMotion: false });
        compiles(scene);
        await runStaged(scene, 2);
        await scene.revealReady(60_000);
        openDeferred(scene);
        await scene.grassSettled();
        const grow = (scene as unknown as { uniforms: { uGrow: { value: THREE.Vector4 } } }).uniforms.uGrow.value;
        const pivot = scene.stageCamera.pivot;
        expect([grow.x, grow.y, grow.z, grow.w]).toEqual([pivot.x, pivot.z, 0, CAMP_3D.reveal.growBand]);
        const radii: number[] = [];
        for (let ms = 1000; ms <= 1000 + CAMP_3D.reveal.growMs; ms += 150) {
            tick!(ms);
            radii.push(grow.z);
        }
        expect(radii.slice(0, -1).every((r, i) => i === 0 || r > radii[i - 1])).toBe(true);
        tick!(2000 + CAMP_3D.reveal.growMs);
        expect(grow.z).toBe(LAWN_GROWN);
        scene.dispose();
    });

    it('under reduced motion the lawn stands whole the moment it lands, with no grow', async () => {
        const { scene } = build({ staged: true, graphics: graphicsForQuality('full'), reducedMotion: true });
        compiles(scene);
        await runStaged(scene, 2);
        await scene.revealReady(60_000);
        openDeferred(scene);
        await scene.grassSettled();
        const grow = (scene as unknown as { uniforms: { uGrow: { value: THREE.Vector4 } } }).uniforms.uGrow.value;
        expect(grow.z).toBe(LAWN_GROWN);
        scene.dispose();
    });

    it('asks for no landscaping model before the reveal, and each one after it', async () => {
        const { fetch, createParser } = shippedModels(1);
        const sceneryKinds = CAMP_SCENERY_KINDS.forest.map(kind => sceneryModelId(kind));
        const { scene } = build({
            staged: true, graphics: graphicsForQuality('full'),
            models: { registry: registryWith(...sceneryKinds), fetch: fetch as unknown as typeof globalThis.fetch, createParser, misses: new Set() },
        });
        compiles(scene);
        await runStaged(scene, 2);
        await scene.revealReady(60_000);
        await settle();
        expect(scene.counts().scenery.models).toBe(0);
        expect(fetch).not.toHaveBeenCalled();
        openDeferred(scene);
        await vi.waitFor(() => expect(scene.counts().scenery.models).toBeGreaterThan(0));
        scene.dispose();
    });

    it('asked to stage where the settings draw no lawn (Low, the software row), arrives unstaged, as it always has', async () => {
        const { scene } = build({ staged: true, graphics: graphicsForQuality('light') });
        // Nothing to defer, so nothing waits on the reveal: the deferred half is open from the start.
        expect(revealed(scene)).toBe(true);
        // …and landed models are not spread over frames: one asked for now stands at once.
        const compiles = (scene as unknown as { compiles: { arrive(o: THREE.Object3D): Promise<void> } }).compiles;
        await expect(compiles.arrive(new THREE.Mesh())).resolves.toBeUndefined();
        const { scene: full } = build({ staged: true, graphics: graphicsForQuality('full') });
        expect(revealed(full)).toBe(false);
        scene.dispose();
        full.dispose();
    });

    it('unstaged (a spec\'s, the default), nothing waits', async () => {
        const { scene } = build({ graphics: graphicsForQuality('full') });
        expect(revealed(scene)).toBe(true);
        await scene.grassSettled();
        expect(scene.counts().grass).toBeGreaterThan(0);
        scene.dispose();
    });
});

describe("Camp3dScene — a story's cast (B3D-12)", () => {
    it('draws the stage actors on the ground beside everybody else, hides one faded out, and strikes them with the set', async () => {
        const cast = (id: string, x: number, alpha: number) => ({ ...body, id, x, y: 300, alpha });
        let stageActors = [cast('1', 40, 1), cast('2', 64, 0)];
        const { scene, three } = build({ frame: () => ({ ...plotFrame(), stageActors }) });
        await run(scene);
        expect(scene.counts()).toMatchObject({ actors: 5, actorsShown: 5 });
        const drawn = () => {
            let shown = 0;
            three.traverseVisible(object => {
                if (object instanceof THREE.Mesh && object.material instanceof THREE.ShaderMaterial && 'uAnchor' in object.material.uniforms) shown++;
            });
            return shown;
        };
        // Loaded, but the faded-out one is not drawn.
        expect(drawn()).toBe(4);
        stageActors = [cast('1', 40, 1), cast('2', 64, 0.5)];
        tick!(16 * 10);
        expect(drawn()).toBe(5);
        // The story ends: its cast goes, everybody else stays.
        stageActors = [];
        tick!(16 * 11);
        expect(scene.counts()).toMatchObject({ actors: 3, actorsShown: 3 });
        expect(drawn()).toBe(3);
        scene.dispose();
    });
});

describe('Camp3dScene — draw-call budget and quality', () => {
    growLawns();

    it('keeps the budget: terrain 1 + house ≤ houseCalls + one a yard piece + one an actor + sceneryCalls + worldCalls', async () => {
        const { scene, three } = build();
        await run(scene);
        const pieces = scene.counts().pieces;
        const actors = scene.counts().actorsShown;
        expect([pieces, actors]).toEqual([16, 3]);
        const budget = 1 + CAMP_3D.houseCalls + pieces + actors + CAMP_3D.sceneryCalls + CAMP_3D.worldCalls;
        for (const preset of GRAPHICS_PRESET_ORDER) {
            scene.setGraphics(graphicsPreset(preset));
            const calls = drawCalls(three);
            expect(calls, preset).toBeGreaterThanOrEqual(1 + pieces + actors);
            expect(calls, preset).toBeLessThanOrEqual(budget);
        }
        scene.dispose();
    });

    it('keeps the shadow-casting count off the budget: thirty-six shadowed pieces still cost one shadow draw', async () => {
        const many: RoomLayout = {
            id: EXTERIOR_ID, w: 6, h: 6,
            placed: Array.from({ length: 36 }, (_, n) => item(CARD.id, n % 6, Math.floor(n / 6))),
        };
        const { scene, three } = build({ yard: many, graphics: graphicsPreset('low') });
        await run(scene);
        // Thirty-six pieces, the house and the road sign (#4819).
        expect(scene.counts().shadows).toBe(38);
        expect(three.getObjectByName('camp-3d-shadows')!.visible).toBe(true);
        expect(drawCalls(three)).toBeLessThanOrEqual(1 + CAMP_3D.houseCalls + 36 + 3 + CAMP_3D.sceneryCalls + CAMP_3D.worldCalls);
        scene.dispose();
    });

    it('opens at High: pixel ratio 2, the sun\'s 2048 shadow map the contact blobs fainter under it; Low: 1.5, no shadow map, the blobs whole', async () => {
        const { scene, three } = build();
        await run(scene, 1);
        const shadows = three.getObjectByName('camp-3d-shadows')!;
        const sun = three.children.find((child): child is THREE.DirectionalLight => child instanceof THREE.DirectionalLight)!;
        const gpu = HeadlessCamp3dScene.gpu;
        scene.resize(1920, 1080, 3);
        expect(scene.currentGraphics).toEqual(graphicsPreset('high'));
        expect(gpu.setPixelRatio).toHaveBeenLastCalledWith(2);
        expect(gpu.shadowMap.enabled).toBe(true);
        expect(gpu.shadowMap.type).toBe(THREE.PCFShadowMap);
        expect(sun.castShadow).toBe(true);
        expect(sun.shadow.mapSize.x).toBe(2048);
        expect(sun.shadow.intensity).toBe(CAMP_3D.look.shadow.intensity);
        const opacity = () => ((shadows as THREE.InstancedMesh).material as THREE.MeshBasicMaterial).opacity;
        // Every tier stands its pieces on their blobs; under a shadow map they are fainter.
        expect(shadows.visible).toBe(true);
        expect(opacity()).toBeCloseTo(HOME_3D.shadowAlpha * HOME_3D.contactShadow.underShadowMap, 12);

        scene.setGraphics(graphicsPreset('low'));
        expect(scene.currentGraphics).toEqual(graphicsPreset('low'));
        expect(gpu.setPixelRatio).toHaveBeenLastCalledWith(1.5);
        expect(gpu.shadowMap.enabled).toBe(false);
        expect(sun.castShadow).toBe(false);
        expect(shadows.visible).toBe(true);
        expect(opacity()).toBeCloseTo(HOME_3D.shadowAlpha, 12);

        scene.setGraphics(graphicsPreset('high'));
        expect(gpu.setPixelRatio).toHaveBeenLastCalledWith(2);
        expect(gpu.shadowMap.enabled).toBe(true);
        expect(shadows.visible).toBe(true);
        expect(opacity()).toBeCloseTo(HOME_3D.shadowAlpha * HOME_3D.contactShadow.underShadowMap, 12);
        scene.dispose();
    });

    it('starts at Low without a shadow map when told to', () => {
        const { scene, three } = build({ graphics: graphicsPreset('low') });
        scene.resize(800, 600, 2);
        expect(HeadlessCamp3dScene.gpu.setPixelRatio).toHaveBeenLastCalledWith(1.5);
        expect(three.getObjectByName('camp-3d-shadows')!.visible).toBe(true);
        expect(HeadlessCamp3dScene.gpu.shadowMap.enabled).toBe(false);
        scene.dispose();
    });
});

describe('Camp3dScene — the bench\'s memory (doc 58 §1.7)', () => {
    it('reports the highest JS heap read at any frame of the window, where the browser tells', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        let heap = 40e6;
        Object.defineProperty(performance, 'memory', { configurable: true, get: () => ({ usedJSHeapSize: heap }) });
        try {
            const { scene } = build();
            (scene as unknown as { renderer: { info: unknown } }).renderer.info = { render: { calls: 1 }, memory: { textures: 3, geometries: 4 } };
            scene.start();
            const bench = scene.bench(200);
            for (const [n, used] of [[1, 41e6], [2, 57e6], [3, 44e6]] as const) {
                heap = used;
                tick!(16 * n);
            }
            await vi.advanceTimersByTimeAsync(200);
            await expect(bench).resolves.toMatchObject({ frames: 3, peakHeapBytes: 57e6, textures: 3 });
            scene.dispose();
        } finally {
            delete (performance as { memory?: unknown }).memory;
            vi.useRealTimers();
        }
    });
});

/** The largest tier's yard holding its slot cap: cards, two tables and two flower beds. */
function fullestYard(): RoomLayout {
    const tier = HOME_TIER_COUNT - 1;
    const cap = BALANCE.homeExteriorSlotsByTier[tier];
    const cards = Array.from({ length: cap - 4 }, (_, n) => item(CARD.id, n, 0));
    return {
        id: EXTERIOR_ID, ...exteriorSize(tier), placed: [
            ...cards,
            item('table', 0, 2), item('table', 3, 2),
            plantedFlower(item('flowers_town_1', 0, 4), DAY),
            plantedFlower(item('flowers_town_1', 2, 4), DAY),
        ],
    };
}

/** A full party, the largest tier's residents and the Forest's ground pickups. */
function fullestFrame(): PlotFrame {
    const tier = HOME_TIER_COUNT - 1;
    return {
        ...plotFrame(),
        ghosts: Array.from({ length: BALANCE.partyMaxPlayers - 1 }, (_, n) => ({ ...body, id: `peer-${n}`, x: 40 + n * 12, y: 300 })),
        residents: Array.from({ length: BALANCE.homeResidentsByTier[tier] }, (_, n) => ({ ...body, id: `resident-${n}`, x: 110 + n * 10, y: 230 })),
        pickups: campPickupsFor('forest').map(({ id, itemId, x, y }) => ({ id, itemId, x, y })),
    };
}

/**
 * Draws per frame, by pass: the scene's own (`drawCalls`), the sun's shadow
 * map (every visible caster) and GTAO's normal pass (every visible mesh it
 * is not kept from), each only while its setting is on.
 */
function passes(three: THREE.Scene, hiddenFromAo: readonly THREE.Object3D[], settings: GraphicsSettings) {
    let shadow = 0;
    let ao = 0;
    three.traverseVisible(object => {
        if (!(object instanceof THREE.Mesh) || isGrassTile(object)) return;
        if (settings.shadowMapSize > 0 && object.castShadow) shadow++;
        if (settings.ambientOcclusion && !hiddenFromAo.includes(object)) ao++;
    });
    return { main: drawCalls(three), shadow, ao };
}

describe('Camp3dScene — phone tiers (#3303 step 7)', () => {
    growLawns();

    it('keeps the measured budget at Full and Light: the whole world, a full largest-tier yard, a full party', async () => {
        const fullest = fullestYard();
        expect([fullest.w, fullest.h, fullest.placed.length]).toEqual([13, 13, 12]);
        const { scene, three } = build({ yard: fullest, frame: fullestFrame, ...WHOLE });
        await run(scene);
        // Every slot's answer in: a placeholder waits out of the scene until then.
        await scene.propsSettled();
        // …and the Forest's blades and its ground cover, their own chunks.
        await scene.grassSettled();
        const counts = scene.counts();
        expect([counts.pieces, counts.pickups, counts.actorsShown, counts.models]).toEqual([12, 3, 16, 0]);
        // Every standing thing's contact shadow is ONE instanced draw (#4819): 15 blobs, the yard's
        // ten standing pieces (its two flower beds lie on the ground), the house, the road sign and
        // the three pickups.
        const blobDraws = three.getObjectsByProperty('name', 'camp-3d-shadows');
        expect(blobDraws).toHaveLength(1);
        expect(blobDraws[0]).toBeInstanceOf(THREE.InstancedMesh);
        expect(counts.shadows).toBe((blobDraws[0] as THREE.InstancedMesh).count);
        expect(counts.shadows).toBe(15);
        expect(fullest.placed.filter(piece => piece.layer === 'object')).toHaveLength(10);
        const hidden = (scene as unknown as { hiddenFromAo(): THREE.Object3D[] }).hiddenFromAo();
        for (const quality of ['full', 'light'] as const) {
            scene.setGraphics(graphicsForQuality(quality));
            // The Forest grows the ground cover (`CAMP_GROUND_COVER_ROWS`): its own budget on top.
            const budget = CAMP_3D.drawBudget[quality];
            const cover = groundCoverDrawBudget[quality];
            expect(passes(three, hidden, graphicsForQuality(quality)), quality).toEqual({
                main: budget.main + cover.main, shadow: budget.shadow + cover.shadow, ao: budget.ao + cover.ao,
            });
        }
        scene.dispose();
    });

    it('keeps the scenery to one draw a kind: every Forest piece shipped adds one call a kind, not one a piece', async () => {
        const { fetch, createParser } = shippedModels(1);
        const sceneryKinds = CAMP_SCENERY_KINDS.forest.map(kind => sceneryModelId(kind));
        const fullest = fullestYard();
        const { scene, three } = build({
            yard: fullest, frame: fullestFrame, ...WHOLE,
            models: { registry: registryWith(...sceneryKinds), fetch: fetch as unknown as typeof globalThis.fetch, createParser, misses: new Set() },
        });
        await run(scene);
        await scene.propsSettled();
        await scene.grassSettled();
        const hidden = (scene as unknown as { hiddenFromAo(): THREE.Object3D[] }).hiddenFromAo();
        const shown = { full: 30, light: 22 };
        for (const quality of ['full', 'light'] as const) {
            scene.setGraphics(graphicsForQuality(quality));
            await vi.waitFor(() => expect(scene.counts().scenery).toEqual({ placed: 30, shown: shown[quality], models: 30, kinds: 15 }));
            const budget = CAMP_3D.drawBudget[quality];
            const scenery = CAMP_3D.sceneryDrawBudget[quality];
            const cover = groundCoverDrawBudget[quality];
            expect(passes(three, hidden, graphicsForQuality(quality)), quality).toEqual({
                main: budget.main + scenery.main + cover.main, shadow: budget.shadow + scenery.shadow + cover.shadow, ao: budget.ao + scenery.ao + cover.ao,
            });
        }
        // One call a kind, never one a piece.
        expect(CAMP_3D.sceneryDrawBudget.full.main).toBe(CAMP_SCENERY_KINDS.forest.length);
        scene.dispose();
    });

    it('keeps the wild flowers to one draw a material a kind once their models stand, none at Light', async () => {
        const wild = campBiome('forest').cover.wildFlowers!;
        const kinds = [...wild.meadow, ...wild.water].map(kind => flowerModelId(kind.species, 'bloom') as keyof typeof MODEL_REGISTRY);
        const fetch = vi.fn(async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(8) }) as Response);
        const createParser = vi.fn(async () => ({ parse: vi.fn(async () => flowerTree()), dispose: vi.fn() }));
        const { scene, three } = build({
            yard: fullestYard(), frame: fullestFrame, ...WHOLE,
            models: { registry: registryWith(...kinds), fetch: fetch as unknown as typeof globalThis.fetch, createParser, misses: new Set() },
        });
        await run(scene);
        await scene.wildFlowersSettled();
        const group = three.getObjectByName('camp-3d-wild-flowers')!;
        const hidden = (scene as unknown as { hiddenFromAo(): THREE.Object3D[] }).hiddenFromAo();
        for (const quality of ['full', 'light'] as const) {
            scene.setGraphics(graphicsForQuality(quality));
            expect(passes(group as THREE.Scene, hidden, graphicsForQuality(quality)), quality).toEqual(CAMP_3D.wildFlowerDrawBudget[quality]);
        }
        scene.setGraphics(graphicsForQuality('full'));
        expect(scene.counts().wildFlowers).toBeGreaterThan(0);
        // Every model at its phone tier, whatever the preset's (High's is desktop).
        const urls = (fetch.mock.calls as unknown as [string][]).map(([url]) => url).filter(url => url.includes('_bloom'));
        // (The yard's two daisy beds ask for theirs at the preset's own tier: High's is desktop.)
        const wildUrls = urls.filter(url => !url.includes('flower_daisy_bloom.desktop'));
        expect(wildUrls.length).toBeGreaterThan(0);
        for (const url of wildUrls) expect(url).toMatch(/\.phone\.glb$/);
        expect(CAMP_3D.wildFlowerDrawBudget.full.main).toBe(2 * kinds.length);
        scene.dispose();
    });

    it('asks for no wild flower chunk, so no model, while a setting shows none; the first that does asks once', async () => {
        const load = vi.spyOn(Camp3dScene.prototype as unknown as { loadWildFlowers(): Promise<unknown> }, 'loadWildFlowers');
        const { scene } = build({ graphics: graphicsForQuality('light') });
        await run(scene, 1);
        await scene.wildFlowersSettled();
        expect(load).not.toHaveBeenCalled();
        expect(scene.counts().wildFlowers).toBe(0);
        scene.setGraphics(graphicsPreset('medium'));
        scene.setGraphics(graphicsPreset('high'));
        await scene.wildFlowersSettled();
        expect(load).toHaveBeenCalledTimes(1);
        scene.dispose();
    });

    it('keeps a fire\'s effects to their own budget on top once their chunk lands: three draws at Full (flame, embers, smoke), none at Light', async () => {
        const yard: RoomLayout = { id: EXTERIOR_ID, w: 6, h: 6, placed: [item('explorer_campfire_set', 2, 3)] };
        // Motion on: reduced motion shows the flames alone (`camp-3d-vfx.spec.ts`).
        const { scene, three } = build({ yard, graphics: graphicsForQuality('full'), reducedMotion: false });
        await run(scene);
        await scene.vfxSettled();
        expect(scene.counts().fires).toBe(1);
        const hidden = (scene as unknown as { hiddenFromAo(): THREE.Object3D[] }).hiddenFromAo();
        for (const quality of ['full', 'light'] as const) {
            const settings = graphicsForQuality(quality);
            scene.setGraphics(settings);
            const fire = { main: 0, shadow: 0, ao: 0 };
            three.getObjectByName('camp-3d-fire')!.traverseVisible(object => {
                // Every draw under the fire but its glow (a sprite, the camp chunk's): the flame's mesh and the points.
                if (!(object instanceof THREE.Points || object instanceof THREE.Mesh)) return;
                fire.main++;
                if (settings.shadowMapSize > 0 && object.castShadow) fire.shadow++;
                if (settings.ambientOcclusion && !hidden.includes(object)) fire.ao++;
            });
            expect(fire, quality).toEqual(CAMP_3D_VFX.drawBudget[quality]);
        }
        scene.dispose();
    });

    it('keeps the chimney\'s smoke to its own budget on top once the chunk lands: one draw at Full on a house with a flue, none at Light', async () => {
        const { fetch, createParser } = shippedModels(1);
        const yard: RoomLayout = { id: EXTERIOR_ID, w: 6, h: 6, placed: [] };
        const farm = { structure: 'house' as const, packModel: 'house_farm_1', sheet: 'House_Plain', w: 96, h: 112, door: { x: 144, y: 136 } };
        const { scene, three } = build({
            source: { facts: () => ({ ...facts(yard), house: farm }), frame: plotFrame },
            graphics: graphicsForQuality('full'),
            reducedMotion: false,
            models: { registry: { ...registryWith(), house_farm_1: campRegistry()['house_farm_1'] }, fetch: fetch as unknown as typeof globalThis.fetch, createParser, misses: new Set() },
        });
        await run(scene);
        await scene.propsSettled();
        await scene.vfxSettled();
        tick!(16 * 4);
        const hidden = (scene as unknown as { hiddenFromAo(): THREE.Object3D[] }).hiddenFromAo();
        for (const quality of ['full', 'light'] as const) {
            const settings = graphicsForQuality(quality);
            scene.setGraphics(settings);
            tick!(16 * 5);
            const chimney = { main: 0, shadow: 0, ao: 0 };
            three.getObjectByName('camp-3d-chimney-smoke')!.traverseVisible(object => {
                if (!(object instanceof THREE.Mesh)) return;
                chimney.main++;
                if (settings.shadowMapSize > 0 && object.castShadow) chimney.shadow++;
                if (settings.ambientOcclusion && !hidden.includes(object)) chimney.ao++;
            });
            expect(chimney, quality).toEqual(CAMP_3D_VFX.drawBudget.chimney[quality]);
        }
        scene.dispose();
    });

    it('asks for no effects chunk on Low or the software row; the first setting that lights the fire asks once', async () => {
        const load = vi.spyOn(HeadlessCamp3dScene.prototype as unknown as { loadVfx(): Promise<unknown> }, 'loadVfx');
        const yard: RoomLayout = { id: EXTERIOR_ID, w: 6, h: 6, placed: [item('explorer_campfire_set', 2, 3)] };
        const { scene, three } = build({ yard, graphics: graphicsPreset('low') });
        await run(scene, 1);
        scene.setGraphics(graphicsPreset('software'));
        await scene.vfxSettled();
        expect(load).not.toHaveBeenCalled();
        expect(three.getObjectByName('camp-3d-fire-flames')).toBeUndefined();
        scene.setGraphics(graphicsPreset('medium'));
        scene.setGraphics(graphicsPreset('high'));
        await scene.vfxSettled();
        expect(load).toHaveBeenCalledTimes(1);
        expect(three.getObjectByName('camp-3d-fire-flames')).toBeDefined();
        scene.dispose();
    });

    it('stands a fire\'s light and glow at once, and its particles join it when the chunk lands without recompiling a lit program', async () => {
        let land: (chunk: typeof Camp3dVfxChunk) => void = () => undefined;
        vi.spyOn(HeadlessCamp3dScene.prototype as unknown as { loadVfx(): Promise<unknown> }, 'loadVfx')
            .mockImplementation(() => new Promise(resolve => { land = resolve; }));
        const yard: RoomLayout = { id: EXTERIOR_ID, w: 6, h: 6, placed: [item('explorer_campfire_set', 2, 3)] };
        const { scene, three } = build({ yard, graphics: graphicsPreset('high') });
        await run(scene, 2);
        const fire = three.getObjectByName('camp-3d-fire')!;
        expect(fire.children.some(child => child instanceof THREE.PointLight && child.visible)).toBe(true);
        expect(fire.getObjectByName('camp-3d-fire-glow')).toBeDefined();
        expect(fire.getObjectByName('camp-3d-fire-flames')).toBeUndefined();
        const lights = pointLightCount(three);
        const ground = three.getObjectByName('camp-3d-ground') as THREE.Mesh;
        const version = (ground.material as THREE.Material).version;
        land(Camp3dVfxChunk);
        await scene.vfxSettled();
        tick!(64);
        expect(fire.getObjectByName('camp-3d-fire-flames')!.visible).toBe(true);
        // No light came with the chunk, so no lit program was built again.
        expect(pointLightCount(three)).toEqual(lights);
        expect((ground.material as THREE.Material).version).toBe(version);
        scene.dispose();
    });

    it('draws the grass on Full only: its share at High, none at Low, back at Full', async () => {
        const { scene, three } = build({ graphics: graphicsForQuality('light') });
        await run(scene, 1);
        await scene.grassSettled();
        expect([scene.counts().grass, three.getObjectByName('camp-3d-grass')!.children]).toEqual([0, []]);
        scene.setGraphics(graphicsForQuality('full'));
        await scene.grassSettled();
        // The Forest's lawn is single blades (owner 2026-11-23): the blades and their short under-layer, where its tufts were one draw a variant.
        const grass = three.getObjectByName('camp-3d-grass')!.children as THREE.Mesh[];
        // …and beside them the Forest's ground cover (`CampCoveredLawn`), its own two draws.
        expect(grass.map(mesh => mesh.name)).toEqual(['camp-3d-grass:blades', 'camp-3d-grass:under', 'camp-3d-ground-cover:low', 'camp-3d-ground-cover:tall']);
        expect(scene.counts().grass).toBeGreaterThan(0);
        expect(grass.every(mesh => mesh.visible)).toBe(true);
        // Casting nothing into the shadow map, and kept from the AO pass.
        const hidden = (scene as unknown as { hiddenFromAo(): THREE.Object3D[] }).hiddenFromAo();
        for (const mesh of grass) {
            expect(mesh.castShadow).toBe(false);
            expect(hidden).toContain(mesh);
        }
        scene.setGraphics(graphicsForQuality('light'));
        expect([scene.counts().grass, grass.some(mesh => mesh.visible)]).toEqual([0, false]);
        scene.dispose();
    });

    it('draws the setting it was last given once the blades\' chunk lands, and nothing before', async () => {
        const { scene, three } = build({ graphics: graphicsForQuality('full') });
        // Built, not yet landed: the lawn's group stands, empty.
        expect(three.getObjectByName('camp-3d-grass')!.children).toEqual([]);
        expect(scene.counts().grass).toBe(0);
        scene.setGraphics(graphicsPreset('ultra'));
        await scene.grassSettled();
        const ultra = scene.counts().grass;
        expect(ultra).toBeGreaterThan(0);
        scene.setGraphics(graphicsPreset('medium'));
        // Each layer floors its own share.
        expect(Math.floor(ultra * graphicsPreset('medium').foliageDensity) - scene.counts().grass).toBeGreaterThanOrEqual(0);
        expect(Math.floor(ultra * graphicsPreset('medium').foliageDensity) - scene.counts().grass).toBeLessThan(2);
        scene.dispose();
    });

    it('frees a lawn whose chunk lands after the scene is gone', async () => {
        const { scene, three } = build();
        scene.dispose();
        await scene.grassSettled();
        expect(three.getObjectByName('camp-3d-grass')).toBeUndefined();
    });

    it('never asks for the blades\' chunk at Low or on the software row', async () => {
        const load = vi.spyOn(Camp3dScene.prototype as unknown as { loadBladeGrass(): Promise<unknown> }, 'loadBladeGrass');
        const { scene } = build({ graphics: graphicsForQuality('light') });
        await run(scene, 1);
        scene.setGraphics(graphicsPreset('software'));
        await scene.grassSettled();
        expect(load).not.toHaveBeenCalled();
        expect(scene.counts().grass).toBe(0);
        scene.setGraphics(graphicsPreset('medium'));
        await scene.grassSettled();
        expect(load).toHaveBeenCalledTimes(1);
        expect(scene.counts().grass).toBeGreaterThan(0);
        scene.dispose();
        load.mockRestore();
    });

    it('grows the Forest\'s ground cover beside the lawn on Full only: two draws, casting nothing, kept from AO, counted apart', async () => {
        const { scene, three } = build({ graphics: graphicsForQuality('light') });
        await run(scene, 1);
        await scene.grassSettled();
        // No lawn, no cover: nothing asked for, nothing counted.
        expect(scene.counts().groundCover).toBeUndefined();
        scene.setGraphics(graphicsForQuality('full'));
        await scene.grassSettled();
        const lawn = three.getObjectByName('camp-3d-grass')!.children as THREE.Mesh[];
        const cover = lawn.filter(mesh => mesh.name.startsWith('camp-3d-ground-cover:'));
        expect(cover.map(mesh => mesh.name)).toEqual(['camp-3d-ground-cover:low', 'camp-3d-ground-cover:tall']);
        expect(cover.every(mesh => mesh.visible)).toBe(true);
        const counts = scene.counts();
        expect(counts.groundCover).toBeGreaterThan(0);
        // The lawn's count is the blades' alone: each cover draw's plants are its own.
        const blades = lawn.filter(mesh => mesh.name.startsWith('camp-3d-grass:'));
        const drawn = (meshes: THREE.Mesh[]) => meshes.flatMap(mesh => [mesh, ...mesh.children as THREE.Mesh[]]).reduce((sum, mesh) => sum + (mesh.visible ? (mesh.geometry as THREE.InstancedBufferGeometry).instanceCount : 0), 0);
        expect([counts.grass, counts.groundCover]).toEqual([drawn(blades), drawn(cover)]);
        const hidden = (scene as unknown as { hiddenFromAo(): THREE.Object3D[] }).hiddenFromAo();
        for (const mesh of cover) {
            expect(mesh.castShadow).toBe(false);
            expect(hidden).toContain(mesh);
        }
        scene.setGraphics(graphicsForQuality('light'));
        expect([scene.counts().groundCover, cover.some(mesh => mesh.visible)]).toEqual([0, false]);
        scene.dispose();
    });

    it('grows no ground cover on a camp whose row is off: the bare lawn, nothing counted', async () => {
        // Every camp with a lawn grows it now, so the Forest's row is turned off for this case.
        const rows = CAMP_GROUND_COVER_ROWS as Record<string, CampGroundCoverRow>;
        const forest = rows['forest'];
        rows['forest'] = { on: false };
        try {
            const { scene, three } = build({
                graphics: graphicsForQuality('full'),
            });
            await run(scene, 1);
            await scene.grassSettled();
            expect((three.getObjectByName('camp-3d-grass')!.children as THREE.Mesh[]).map(mesh => mesh.name)).toEqual(['camp-3d-grass:blades', 'camp-3d-grass:under']);
            expect(scene.counts().grass).toBeGreaterThan(0);
            expect(scene.counts().groundCover).toBeUndefined();
            scene.dispose();
        } finally {
            rows['forest'] = forest;
        }
    });

    it('holds the sun\'s shadow map while nothing that casts moves, and draws it again when the setting brings it back', async () => {
        const { scene, three } = build({ graphics: graphicsForQuality('full') });
        await run(scene);
        await scene.propsSettled();
        await scene.grassSettled();
        const { shadowMap } = HeadlessCamp3dScene.gpu;
        expect(shadowMap.autoUpdate).toBe(false);
        let at = 10_000;
        /** Whether a frame asked for a new map; the draw spends the flag, as three's does. */
        const frame = () => {
            shadowMap.needsUpdate = false;
            tick!(at += 16);
            three.updateMatrixWorld();
            return shadowMap.needsUpdate;
        };
        for (let i = 0; i < 60; i++) frame();
        expect([frame(), frame(), frame()]).toEqual([false, false, false]);
        scene.setGraphics(graphicsForQuality('light'));
        frame();
        shadowMap.needsUpdate = false;
        scene.setGraphics(graphicsForQuality('full'));
        // Asked for by the setting's own redraw, or by the next frame.
        expect(shadowMap.needsUpdate || frame()).toBe(true);
        scene.dispose();
    });

    it('never turns the shadow map on at Light, and Light never loads the post chain', async () => {
        const { scene } = build({ graphics: graphicsForQuality('light') });
        await run(scene, 2);
        expect(HeadlessCamp3dScene.gpu.shadowMap.enabled).toBe(false);
        expect(scene.currentGraphics.shadowMapSize).toBe(0);
        expect(HeadlessCamp3dScene.post.render).not.toHaveBeenCalled();
        scene.dispose();
    });
});

describe('Camp3dScene — winter\'s snowfall, its own chunk', () => {
    const snow = {
        season: { biome: { ...campBiome('forest'), snowfall: WINTER_BIOME.snowfall }, registry: MODEL_REGISTRY, dress: async () => undefined },
    };
    const loadSnowfall = () => vi.spyOn(HeadlessCamp3dScene.prototype as unknown as { loadSnowfall(): Promise<unknown> }, 'loadSnowfall');

    it('asks for the snowfall once in winter, and it falls under the light, setting and viewport standing when it lands', async () => {
        const load = loadSnowfall();
        const { scene, three } = build({ ...snow, graphics: graphicsPreset('high') });
        await scene.snowfallSettled();
        expect(load).toHaveBeenCalledTimes(1);
        const points = three.getObjectByName('camp-3d-snowfall') as THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
        expect(points).toBeDefined();
        await run(scene, 1);
        expect(scene.counts().snowflakes).toBeGreaterThan(0);
        scene.setTimeOfDay('night');
        scene.setGraphics(graphicsPreset('low'));
        expect(scene.counts().snowflakes).toBeGreaterThan(0);
        scene.dispose();
    });

    it('asks for none in a season without snow', async () => {
        const load = loadSnowfall();
        const { scene, three } = build();
        await scene.snowfallSettled();
        expect(load).not.toHaveBeenCalled();
        expect(three.getObjectByName('camp-3d-snowfall')).toBeUndefined();
        expect(scene.counts().snowflakes).toBe(0);
        scene.dispose();
    });

    it('leaves the camp without snow, and standing, when the chunk fails', async () => {
        loadSnowfall().mockRejectedValueOnce(new Error('offline'));
        const { scene, three } = build(snow);
        await scene.snowfallSettled();
        await run(scene, 1);
        expect(three.getObjectByName('camp-3d-snowfall')).toBeUndefined();
        expect(scene.counts().snowflakes).toBe(0);
        scene.dispose();
    });
});

describe('Camp3dScene — the Cliff\'s cloud sea, its own chunk', () => {
    const cliff = {
        source: { facts: () => ({ ...facts(null), terrainId: 'cliff' as const }), frame: () => ({ ...plotFrame(), terrainId: 'cliff' as const }) },
    };
    const loadClouds = () => vi.spyOn(HeadlessCamp3dScene.prototype as unknown as { loadClouds(): Promise<unknown> }, 'loadClouds');

    it('asks for the clouds once under the Cliff\'s drop, and the first frame worth showing waits for them', async () => {
        const load = loadClouds();
        const { scene, three } = build(cliff);
        await scene.propsSettled();
        expect(load).toHaveBeenCalledTimes(1);
        expect(three.getObjectByName('camp-3d-cloud-sea')).toBeDefined();
        await run(scene, 1);
        scene.dispose();
    });

    it('asks for none on a camp without a drop', async () => {
        const load = loadClouds();
        const { scene, three } = build();
        await scene.cloudsSettled();
        expect(load).not.toHaveBeenCalled();
        expect(three.getObjectByName('camp-3d-cloud-sea')).toBeUndefined();
        scene.dispose();
    });

    it('leaves the drop without clouds, and the camp standing, when the chunk fails', async () => {
        loadClouds().mockRejectedValueOnce(new Error('offline'));
        const { scene, three } = build(cliff);
        await scene.propsSettled();
        await run(scene, 1);
        expect(three.getObjectByName('camp-3d-cloud-sea')).toBeUndefined();
        scene.dispose();
    });
});

describe('Camp3dScene — the Spring\'s falls', () => {
    const spring = {
        source: { facts: () => ({ ...facts(null), terrainId: 'spring' as const }), frame: () => ({ ...plotFrame(), terrainId: 'spring' as const }) },
    };
    const loadFalls = () => vi.spyOn(HeadlessCamp3dScene.prototype as unknown as { loadFalls(): Promise<unknown> }, 'loadFalls');

    it('asks for no falls chunk on Low or the software row; the first setting that draws them asks once', async () => {
        const load = loadFalls();
        const { scene, three } = build({ ...spring, graphics: graphicsPreset('low') });
        await run(scene, 1);
        scene.setGraphics(graphicsPreset('software'));
        await scene.fallsSettled();
        expect(load).not.toHaveBeenCalled();
        expect(three.getObjectByName('camp-3d-falls')).toBeUndefined();
        scene.setGraphics(graphicsPreset('medium'));
        scene.setGraphics(graphicsPreset('high'));
        await scene.fallsSettled();
        expect(load).toHaveBeenCalledTimes(1);
        expect(three.getObjectByName('camp-3d-falls')).toBeDefined();
        scene.dispose();
    });

    it('asks for none on a camp with no ledge, at any setting', async () => {
        const load = loadFalls();
        const { scene } = build({ graphics: graphicsPreset('ultra') });
        await run(scene, 1);
        await scene.fallsSettled();
        expect(load).not.toHaveBeenCalled();
        scene.dispose();
    });

    it('draws them only while the ledge model stands and the setting allows: two draws, no shadow, none seen by GTAO', async () => {
        const { fetch, createParser } = shippedModels(1);
        const { scene, three } = build({
            ...spring,
            graphics: graphicsPreset('high'),
            models: { registry: registryWith('scenery_spring_ledge'), fetch: fetch as unknown as typeof globalThis.fetch, createParser, misses: new Set() },
        });
        await run(scene, 1);
        await scene.fallsSettled();
        const group = three.getObjectByName('camp-3d-falls')!;
        await vi.waitFor(() => expect(scene.counts().scenery.models).toBeGreaterThan(0));
        expect(group.visible).toBe(true);
        const hidden = (scene as unknown as { hiddenFromAo(): THREE.Object3D[] }).hiddenFromAo();
        const settings = graphicsPreset('high');
        expect(passes(group as THREE.Scene, hidden, settings)).toEqual({ main: 2, shadow: 0, ao: 0 });
        // The scene's clock: still under reduced motion (the spec's default).
        tick!(5000);
        for (const mesh of group.children as THREE.Mesh[]) expect((mesh.material as THREE.ShaderMaterial).uniforms['uTime'].value).toBe(0);
        scene.setReducedMotion(false);
        tick!(6000);
        for (const mesh of group.children as THREE.Mesh[]) expect((mesh.material as THREE.ShaderMaterial).uniforms['uTime'].value).toBe(6);
        scene.setGraphics(graphicsPreset('low'));
        expect(group.visible).toBe(false);
        scene.dispose();
        expect(group.parent).toBeNull();
    });

    it('hides them while the ledge has no model: never a fall over bare ground', async () => {
        const { scene, three } = build({ ...spring, graphics: graphicsPreset('high'), models: { registry: registryWith(), misses: new Set() } });
        await run(scene, 1);
        await scene.fallsSettled();
        expect(three.getObjectByName('camp-3d-falls')!.visible).toBe(false);
        scene.dispose();
    });
});

describe('Camp3dScene — video settings (#3531)', () => {
    it('applies a preset: render scale, fog at the draw distance, the cover\'s share and the trees\' split', async () => {
        HeadlessCamp3dScene.lawn = true;
        const { scene, three } = build({ graphics: graphicsPreset('ultra') });
        await run(scene, 1);
        await scene.grassSettled();
        scene.resize(1920, 1080, 3);
        expect(HeadlessCamp3dScene.gpu.setPixelRatio).toHaveBeenLastCalledWith(3);
        expect(HeadlessCamp3dScene.gpu.shadowMap.enabled).toBe(true);
        const fog = three.fog as THREE.Fog;
        // The biome's fog at the draw distance, drawn in to golden hour's haze (the camp's default time).
        const { near, far } = campAtmosphere('forest').golden;
        expect([fog.near, fog.far]).toEqual([Math.min(26, 130 * 0.42) * near, 130 * 1.1 * far]);
        const ultra = scene.counts();
        expect(ultra.grass).toBeGreaterThan(0);

        scene.setGraphics(graphicsPreset('high'));
        // Each of the lawn's two layers (the blades, the under-layer) floors its own share.
        expect(Math.floor(ultra.grass * 0.85) - scene.counts().grass).toBeGreaterThanOrEqual(0);
        expect(Math.floor(ultra.grass * 0.85) - scene.counts().grass).toBeLessThan(2);
        expect(scene.counts().foliage.ferns).toBe(Math.floor(ultra.foliage.ferns * 0.85));

        scene.setGraphics(graphicsPreset('low'));
        expect([fog.near, fog.far]).toEqual([45 * 0.42 * near, 45 * 1.1 * far]);
        const low = scene.counts();
        expect(low.foliage.ferns).toBe(Math.floor(ultra.foliage.ferns * 0.35));
        expect(low.foliage.nearTrees + low.foliage.farTrees).toBeLessThanOrEqual(ultra.foliage.nearTrees + ultra.foliage.farTrees);
        scene.dispose();
    });

    it('draws the ground\'s grain flat on the phone model tier and bumped on the desktop ones, live, rebuilt or not', async () => {
        const { scene, three } = build({ graphics: graphicsPreset('low') });
        await run(scene, 1);
        const detail = () => {
            const ground = three.getObjectByName('camp-3d-ground') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>;
            return ground.material.defines!['CAMP_GROUND_DETAIL'];
        };
        expect(detail()).toBe(1);
        scene.setGraphics(graphicsPreset('high'));
        expect(detail()).toBe(2);
        // The software row rebuilds the ground; the new one comes up at its own tier's level.
        scene.setGraphics(graphicsPreset('software'));
        expect(detail()).toBe(1);
        scene.dispose();
    });

    it('draws the water\'s camp-scale detail from Medium up, live, and keeps Low and the software row at today\'s cost', async () => {
        const { scene, three } = build({ graphics: graphicsPreset('low') });
        await run(scene, 1);
        const detailed = () => {
            const pond = three.getObjectByName('camp-3d-pond') as THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
            return 'CAMP_WATER_DETAIL' in pond.material.defines;
        };
        expect(detailed()).toBe(false);
        for (const preset of ['medium', 'high', 'ultra'] as const) {
            scene.setGraphics(graphicsPreset(preset));
            expect(detailed(), preset).toBe(true);
        }
        scene.setGraphics(graphicsPreset('software'));
        expect(detailed()).toBe(false);
        scene.dispose();
    });

    it('the software row coarsens the ground outside the camp, live, and leaves the camp\'s own grid and every draw as Low has them', async () => {
        HeadlessCamp3dScene.lawn = true;
        const { scene, three } = build({ graphics: graphicsPreset('low') });
        await run(scene, 1);
        const camp = (scene as unknown as { world: { camp: { x0: number; x1: number; z0: number; z1: number } } }).world.camp;
        const ground = () => {
            const meshes = three.children.filter((child): child is THREE.Mesh => child.name === 'camp-3d-ground');
            expect(meshes).toHaveLength(1);
            return meshes[0];
        };
        /** Every vertex, and the ones on the camp itself, as text. */
        const grid = (mesh: THREE.Mesh) => {
            const position = mesh.geometry.getAttribute('position');
            const inside: string[] = [];
            for (let i = 0; i < position.count; i++) {
                const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
                if (x >= camp.x0 && x <= camp.x1 && z >= camp.z0 && z <= camp.z1) inside.push(`${x},${y},${z}`);
            }
            return { count: position.count, inside };
        };
        const low = ground();
        const atLow = grid(low);
        const freed = vi.spyOn(low.geometry, 'dispose');
        const callsAtLow = drawCalls(three);

        scene.setGraphics(graphicsPreset('software'));
        const software = ground();
        expect(software).not.toBe(low);
        expect(freed).toHaveBeenCalled();
        const atSoftware = grid(software);
        expect(atSoftware.count).toBeLessThan(atLow.count);
        expect(atSoftware.inside).toEqual(atLow.inside);
        expect(software.receiveShadow).toBe(true);
        // No draw is added; the levers only thin what Low draws.
        expect(drawCalls(three)).toBeLessThanOrEqual(callsAtLow);

        // Another row with the same spacing keeps the ground; Low's own builds it back.
        scene.setGraphics({ ...graphicsPreset('software'), bloom: false });
        expect(ground()).toBe(software);
        scene.setGraphics(graphicsPreset('low'));
        expect(grid(ground()).count).toBe(atLow.count);
        scene.dispose();
    });

    it('draws through the post chain while AO or bloom is on, and straight to the canvas when both are off', async () => {
        const { scene } = build({ graphics: graphicsPreset('high') });
        await run(scene, 2);
        const post = HeadlessCamp3dScene.post;
        expect(post.setEffects).toHaveBeenLastCalledWith(expect.objectContaining({ ambientOcclusion: true, bloom: true }));
        expect(post.render).toHaveBeenCalled();

        const internal = scene as unknown as { rendered: ReturnType<typeof vi.fn> };
        const straight = internal.rendered.mock.calls.length;
        scene.setGraphics({ ...graphicsPreset('high'), ambientOcclusion: false, bloom: false });
        tick!(1000);
        expect(internal.rendered.mock.calls.length).toBe(straight + 1);
        scene.dispose();
    });

    it('draws every actor as big as the ground under it says: the nearer, the bigger (owner 2026-12-21)', async () => {
        const { scene } = build({ graphics: graphicsPreset('high'), yard: fullestYard(), frame: fullestFrame });
        scene.resize(1280, 720, 1);
        await run(scene, 3);
        const internal = scene as unknown as {
            actors: { billboards(): { actor: { anchor: { x: number; z: number }; feetY: number }; billboard: PmdBillboard }[] };
            camera: THREE.PerspectiveCamera;
        };
        const billboards = internal.actors.billboards();
        expect(billboards.length).toBeGreaterThan(1);
        const forward = internal.camera.getWorldDirection(new THREE.Vector3());
        const sized = billboards.map(({ actor, billboard }) =>
            billboard.pxPerTexel * new THREE.Vector3(actor.anchor.x, actor.feetY, actor.anchor.z).sub(internal.camera.position).dot(forward));
        for (const size of sized) expect(size / sized[0]).toBeCloseTo(1, 2);
        scene.dispose();
    });

    it('hands the sprites to three\'s own tone mapping and output encoding, so no flag follows the post chain', async () => {
        const { scene, three } = build({ graphics: graphicsPreset('high') });
        await run(scene, 2);
        const billboards = (scene as unknown as { actors: { billboards(): { billboard: PmdBillboard }[] } }).actors.billboards();
        expect(billboards.length).toBeGreaterThan(0);
        for (const { billboard } of billboards) {
            const material = billboard.mesh.material as THREE.ShaderMaterial;
            expect(material.fragmentShader).toContain('#include <tonemapping_fragment>');
            expect(material.fragmentShader).toContain('#include <colorspace_fragment>');
            expect(material.toneMapped).toBe(true);
            // Lit by the scene's own lights, with three's light uniforms for the sun's shadow map.
            expect(billboard.isLit).toBe(true);
            expect(material.lights).toBe(true);
            expect(billboard.mesh.receiveShadow).toBe(true);
        }
        expect(three.children).toContain(billboards[0].billboard.mesh);
        scene.dispose();
    });

    it('grades every program it draws by the time of day: each ShaderMaterial includes the tone curve and reads the one grade', async () => {
        HeadlessCamp3dScene.lawn = true;
        const { scene, three } = build({ graphics: graphicsPreset('high'), yard: fullestYard(), frame: fullestFrame });
        await run(scene, 3);
        const programs: string[] = [];
        three.traverse(node => {
            const materials = ([] as THREE.Material[]).concat((node as THREE.Mesh).material ?? []);
            for (const material of materials) {
                const shader = material as THREE.ShaderMaterial;
                if (!shader.isShaderMaterial) continue;
                // The hover outline is a UI mark, kept out of the picture's light and its grade (doc 79 §7).
                if (node.name.startsWith('object-outline')) continue;
                programs.push(node.name);
                expect(shader.fragmentShader, node.name).toContain('#include <tonemapping_fragment>');
                expect(shader.uniforms[STAGE_GRADE_UNIFORM]?.value, node.name).toBe(STAGE_GRADE);
                expect(shader.toneMapped, node.name).toBe(true);
            }
        });
        // The sky, the pond, the billboards and the fire at the least.
        expect(programs).toEqual(expect.arrayContaining(['camp-3d-sky', 'camp-3d-pond']));
        expect(programs.length).toBeGreaterThan(3);
        scene.dispose();
    });

    it('draws straight at High and Ultra, asking once, on a GPU without half-float targets (iOS audit A4)', async () => {
        // The chain's answer there (`createStagePost`, `halfFloatColorBuffers`): no chain.
        const load = vi.spyOn(HeadlessCamp3dScene.prototype as unknown as { loadPost(): Promise<CampPost | null> }, 'loadPost').mockResolvedValue(null);
        const { scene } = build({ graphics: graphicsPreset('high') });
        await run(scene, 2);
        expect(load).toHaveBeenCalledOnce();
        const internal = scene as unknown as { rendered: ReturnType<typeof vi.fn> };
        const drawn = internal.rendered.mock.calls.length;
        expect(drawn).toBeGreaterThan(0);
        scene.setGraphics(graphicsPreset('ultra'));
        tick!(1000);
        expect(internal.rendered.mock.calls.length).toBe(drawn + 1);
        expect(load).toHaveBeenCalledOnce();
        expect(HeadlessCamp3dScene.post.render).not.toHaveBeenCalled();
        scene.dispose();
    });

    it('never loads the post chain at Low', async () => {
        const { scene } = build({ graphics: graphicsPreset('low') });
        const load = vi.spyOn(scene as unknown as { loadPost(): Promise<CampPost> }, 'loadPost');
        await run(scene, 2);
        expect(load).not.toHaveBeenCalled();
        expect(HeadlessCamp3dScene.post.render).not.toHaveBeenCalled();
        scene.dispose();
    });

    it('caps the device pixel ratio at the player\'s cap, live, under the render scale', () => {
        const { scene } = build({ graphics: graphicsPreset('high'), limits: { devicePixelRatioCap: 1, fpsCap: 0 } });
        scene.resize(1920, 1080, 3);
        expect(HeadlessCamp3dScene.gpu.setPixelRatio).toHaveBeenLastCalledWith(1);
        scene.setLimits({ devicePixelRatioCap: 1.5, fpsCap: 0 });
        expect(HeadlessCamp3dScene.gpu.setPixelRatio).toHaveBeenLastCalledWith(1.5);
        scene.setGraphics(graphicsPreset('ultra'));
        expect(HeadlessCamp3dScene.gpu.setPixelRatio).toHaveBeenLastCalledWith(2.25);
        expect(scene.currentLimits).toEqual({ devicePixelRatioCap: 1.5, fpsCap: 0 });
        scene.dispose();
    });

    it('draws every other tick of a 60 Hz display under a 30 fps cap, and every tick with no cap', async () => {
        const { scene } = build({ limits: { devicePixelRatioCap: 2, fpsCap: 30 } });
        scene.start();
        const at = (n: number) => (1000 / 60) * n;
        for (let n = 1; n <= 12; n++) tick!(at(n));
        expect(scene.frameCount()).toBe(6);
        scene.setLimits({ devicePixelRatioCap: 2, fpsCap: 0 });
        for (let n = 13; n <= 24; n++) tick!(at(n));
        expect(scene.frameCount()).toBe(18);
        scene.dispose();
    });

    it('holds the draw rate to a probe\'s pace under the player\'s cap, through a new cap, and lifts it', () => {
        const { scene } = build({ limits: { devicePixelRatioCap: 2, fpsCap: 30 } });
        scene.start();
        const at = (n: number) => (1000 / 60) * n;
        let n = 0;
        /** The frames drawn over the next second of a 60 Hz display's ticks. */
        const second = () => {
            const before = scene.frameCount();
            for (const end = n + 60; n < end;) tick!(at(++n));
            return scene.frameCount() - before;
        };
        scene.pace(10);
        expect(scene.paced).toBe(true);
        // The first tick draws, then one each 100 ms: 11 in the first second, 10 a second after.
        expect(second()).toBe(11);
        expect(second()).toBe(10);
        // A pace above the player's cap draws at the cap.
        scene.pace(60);
        expect(second()).toBe(30);
        // A new cap keeps the pace.
        scene.pace(10);
        scene.setLimits({ devicePixelRatioCap: 2, fpsCap: 0 });
        second();
        expect(second()).toBe(10);
        // Lifted, with no cap: every tick.
        scene.pace(0);
        expect(scene.paced).toBe(false);
        expect(second()).toBe(60);
        scene.dispose();
    });

    it('reads the GPU string off its own context, and nothing where the context hides it', () => {
        const { scene } = build();
        const renderer = (scene as unknown as { renderer: { getContext?: () => unknown } }).renderer;
        expect(scene.gpuRenderer()).toBe('');
        renderer.getContext = () => ({ getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 1 }), getParameter: () => 'Mali-G78' });
        expect(scene.gpuRenderer()).toBe('Mali-G78');
        scene.dispose();
    });
});

describe('Camp3dScene — the look', () => {
    it('changes the light, the exposure, the grade and the baked billboards with the time of day', async () => {
        const { scene, three } = build();
        await run(scene, 1);
        const gpu = HeadlessCamp3dScene.gpu;
        const bakes = gpu.bakes.mock.calls.length;
        scene.setTimeOfDay('night');
        expect(scene.timeOfDay).toBe('night');
        expect(gpu.toneMappingExposure).toBe(CAMP_3D.look.times.night.exposure);
        const hemi = three.children.find((child): child is THREE.HemisphereLight => child instanceof THREE.HemisphereLight)!;
        expect(hemi.intensity).toBe(CAMP_3D.look.times.night.hemiIntensity);
        // The fog is the night's haze, not its horizon.
        expect((three.fog as THREE.Fog).color.getHex()).toBe(new THREE.Color(campAtmosphere('forest').night.haze).getHex());
        expect(gpu.bakes.mock.calls.length).toBe(bakes + CAMP_3D.forest.variants.oaks + CAMP_3D.forest.variants.conifers);
        // The night's grade, in the uniform every program reads: the sprites, the snow and the particles take it there.
        expect(STAGE_GRADE.lift.getHex()).toBe(CAMP_3D.look.times.night.grade.lift);
        expect(STAGE_GRADE.saturationOffset).toBeCloseTo(CAMP_3D.look.times.night.grade.saturation - 1, 12);
        // The same time again is nothing to do.
        scene.setTimeOfDay('night');
        expect(gpu.bakes.mock.calls.length).toBe(bakes + 8);
        scene.dispose();
    });

    it('blends on uniforms alone, and bakes the billboards again only when the nearest row changes', async () => {
        const { scene, three } = build();
        await run(scene, 1);
        const gpu = HeadlessCamp3dScene.gpu;
        const variants = CAMP_3D.forest.variants.oaks + CAMP_3D.forest.variants.conifers;
        const bakes = gpu.bakes.mock.calls.length;
        const far = three.getObjectByName('camp-3d-tree-far:0') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
        expect(far.material.color.getHex()).toBe(0xffffff);
        // Golden hour easing toward the night, golden still the nearest: no bake.
        scene.setTimeOfDay({ day: 0, golden: 0.7, night: 0.3 });
        expect(scene.timeOfDay).toBe('golden');
        expect(scene.timeBlend).toEqual({ day: 0, golden: 0.7, night: 0.3 });
        expect(gpu.bakes.mock.calls.length).toBe(bakes);
        const { golden, night } = CAMP_3D.look.times;
        expect(gpu.toneMappingExposure).toBeCloseTo(golden.exposure * 0.7 + night.exposure * 0.3, 9);
        // The billboards baked under golden hour, dimmed by the light now over the light then.
        const shade = far.material.color;
        expect(shade.r).toBeLessThan(1);
        expect(shade.r).toBeGreaterThan(0.2);
        // A blend within 1e-4 of the one drawn is nothing to do.
        scene.setTimeOfDay({ day: 0, golden: 0.70005, night: 0.29995 });
        expect(scene.timeBlend.golden).toBe(0.7);
        // Over the line into the night: one bake of every variant, the shade back to white.
        scene.setTimeOfDay({ day: 0, golden: 0.4, night: 0.6 });
        expect(scene.timeOfDay).toBe('night');
        expect(gpu.bakes.mock.calls.length).toBe(bakes + variants);
        expect(far.material.color.getHex()).toBe(0xffffff);
        scene.setTimeOfDay('night');
        expect(gpu.bakes.mock.calls.length).toBe(bakes + variants);
        expect(far.material.color.r).toBeLessThan(1);
        scene.dispose();
    });

    it('puts the moon\'s rim on the actors and the standing cards, aimed at it every draw', async () => {
        const updates: BillboardView[] = [];
        const update = PmdBillboard.prototype.update;
        vi.spyOn(PmdBillboard.prototype, 'update').mockImplementation(function (this: PmdBillboard, nowMs: number, view: BillboardView) {
            updates.push(view);
            update.call(this, nowMs, view);
        });
        const { scene } = build({ timeOfDay: 'night' });
        await run(scene, 3);
        const rim = updates.at(-1)!.rim!;
        // The moon's colour, cool: blue over red, never black.
        expect(rim.color.b).toBeGreaterThan(rim.color.r);
        expect(rim.color.b).toBeGreaterThan(0.05);
        expect(Math.abs(rim.step.x) + Math.abs(rim.step.y)).toBeGreaterThan(0);
        const cards = (scene as unknown as { props: { cardMeshes(): readonly THREE.Mesh[] }; cardRim: CardRimUniforms });
        const material = cards.props.cardMeshes()[0].material as THREE.MeshLambertMaterial;
        // The rim's program, with the card's round light and crisp sampler after it.
        expect(material.customProgramCacheKey()).toBe('camp-card-rim|pmd-round-card|pmd-crisp-card');
        // The cards' rim is the same light at the cards' scale, stepped the same way.
        const { actorRim, cardRim } = CAMP_3D.look;
        expect(cards.cardRim.uCardRim.value.b).toBeCloseTo(rim.color.b * cardRim / actorRim, 6);
        expect(cards.cardRim.uCardRimStep.value.toArray()).toEqual(rim.step.toArray());
        scene.dispose();
    });

    it('keeps the water in step with the blend: its colours half way to the night\'s', async () => {
        const { scene } = build();
        await run(scene, 1);
        const internal = scene as unknown as { waters: { uniforms: Record<string, THREE.IUniform<THREE.Color>> }[] };
        scene.setTimeOfDay({ day: 0, golden: 0.5, night: 0.5 });
        const deep = internal.waters[0].uniforms['uDeep'].value;
        const { water } = CAMP_3D;
        expect(deep.b).toBeLessThan(new THREE.Color(water.deep).b);
        expect(deep.b).toBeGreaterThan(new THREE.Color(water.nightDeep).b);
        scene.dispose();
    });

    it('draws every plant opaque: cut-out leaves, never a transparent sort', async () => {
        HeadlessCamp3dScene.lawn = true;
        const { scene, three } = build();
        await scene.grassSettled();
        expect(three.getObjectByName('camp-3d-grass')!.children.length).toBeGreaterThan(0);
        for (const child of [...three.getObjectByName('camp-3d-foliage')!.children, ...three.getObjectByName('camp-3d-grass')!.children]) {
            expect(child).toBeInstanceOf(THREE.Mesh);
            for (const material of [(child as THREE.Mesh).material].flat()) {
                expect(material.transparent, child.name).toBe(false);
                expect(material.depthWrite).toBe(true);
            }
        }
        scene.dispose();
    });

    it('stills the wind and the water under reduced motion, and lets them move without it', async () => {
        const { scene } = build({ reducedMotion: false });
        await run(scene, 2);
        const internal = scene as unknown as { uniforms: { uTime: { value: number }; uWind: { value: number } } };
        expect(internal.uniforms.uWind.value).toBe(1);
        expect(internal.uniforms.uTime.value).toBeCloseTo(0.032, 6);
        scene.setReducedMotion(true);
        tick!(5000);
        expect(internal.uniforms.uWind.value).toBe(0);
        expect(internal.uniforms.uTime.value).toBe(0);
        scene.dispose();
    });
});

describe('Camp3dScene — what the view reads (B3D-10)', () => {
    it('calls `framed` after every drawn frame, with the camera where it drew', async () => {
        const order: string[] = [];
        const { scene } = build({ framed: () => order.push(`framed:${scene.frameCount()}`) });
        await run(scene, 3);
        expect(order).toEqual(['framed:1', 'framed:2', 'framed:3']);
        scene.dispose();
    });

    it('projects a plot px to the canvas through the drawn camera: the leader near the middle, a point behind the lens nowhere', async () => {
        const { scene } = build();
        await run(scene);
        scene.resize(640, 360, 1);
        tick!(16 * 4);
        const leader = plotFrame().leader;
        const at = scene.plotToCanvas(leader.x, leader.y, 0, 640, 360)!;
        // The camera follows the leader: its feet are on screen, and the
        // point over its head stands higher on the canvas than its feet.
        expect(at.x).toBeGreaterThan(0);
        expect(at.x).toBeLessThan(640);
        expect(at.y).toBeGreaterThan(0);
        expect(at.y).toBeLessThan(360);
        expect(scene.plotToCanvas(leader.x, leader.y, 1, 640, 360)!.y).toBeLessThan(at.y);
        // Far behind the camera (it looks from +z): not on the canvas.
        expect(scene.plotToCanvas(leader.x, leader.y + 100_000, 0, 640, 360)).toBeNull();
        scene.dispose();
    });

    it('benches the frames drawn in a window, and a disposed scene resolves its benches to null', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try {
            const { scene } = build();
            const internals = scene as unknown as { renderer: { info: unknown } };
            internals.renderer.info = { render: { calls: 38 }, memory: { textures: 12, geometries: 61 } };
            scene.start();
            const bench = scene.bench(500);
            for (let n = 1; n <= 5; n++) tick!(16 * n);
            await vi.advanceTimersByTimeAsync(500);
            // jsdom's performance tells no heap: the bench says so rather than guessing.
            await expect(bench).resolves.toEqual({
                frames: 5, fps: expect.any(Number), drawCalls: 38, bufferPx: { width: 640, height: 360 },
                textures: 12, geometries: 61, peakHeapBytes: null,
            });
            const pending = scene.bench(500);
            scene.dispose();
            await expect(pending).resolves.toBeNull();
            await expect(scene.bench(10)).resolves.toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });
});

/** The plot's frame with two ground pickups lying. */
function pickupFrame(): PlotFrame {
    return {
        ...plotFrame(),
        pickups: [{ id: 'fallen-branch', itemId: 'wood', x: 260, y: 220 }, { id: 'twig-pile', itemId: 'twigs', x: 100, y: 230 }],
    };
}

/** A yard of every slot family: standing outdoor rows, a flower bed and a crop bed. */
function slotYard(): RoomLayout {
    return {
        id: EXTERIOR_ID, w: 6, h: 6, placed: [
            item('bench', 0, 0), item('campfire', 3, 0),
            plantedFlower(item('flowers_town_1', 0, 2), DAY),
            plantedFlower(item('crop_bed_reviver', 4, 4), DAY),
        ],
    };
}

/** A parser whose model is `meshes` boxes, and the fetch a shipped row's HEAD and GET answer. */
function shippedModels(meshes: number) {
    const geometry = new THREE.BoxGeometry();
    const parser = {
        parse: vi.fn<ModelParser['parse']>(async () => {
            const root = new THREE.Group();
            for (let n = 0; n < meshes; n++) root.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial()));
            return root;
        }),
        dispose: vi.fn<ModelParser['dispose']>(),
    };
    const fetch = vi.fn(async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(8) }) as Response);
    const createParser = vi.fn(async () => parser);
    return { parser, fetch, createParser, geometry };
}

/**
 * A flower file's shape (`camp-3d-flower.ts`): a stem, and a head at its
 * pivot holding white petals and a centre that wears the stem's material.
 */
function flowerTree(): THREE.Group {
    const stemMaterial = new THREE.MeshStandardMaterial({ name: 'stem' });
    const petalsMaterial = new THREE.MeshStandardMaterial({ name: 'petals' });
    const root = new THREE.Group();
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.6), stemMaterial);
    stem.position.y = 0.3;
    const head = new THREE.Group();
    head.name = 'head';
    head.position.y = 0.6;
    head.add(new THREE.Mesh(new THREE.CircleGeometry(0.2, 8), petalsMaterial), new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 4), stemMaterial));
    root.add(stem, head);
    return root;
}

/** The real registry's rows with exactly these shipped, and every other a placeholder. */
function registryWith(...shipped: (keyof typeof MODEL_REGISTRY)[]): Record<string, ModelRow> {
    const registry: Record<string, ModelRow> = {};
    for (const [id, row] of Object.entries(MODEL_REGISTRY)) {
        registry[id] = { ...row, status: (shipped as string[]).includes(id) ? 'shipped' : 'placeholder' };
    }
    return registry;
}

/**
 * What a surface with this world normal shows per unit of its own colour
 * under the scene's light, as the GPU's diffuse term sums it: the
 * hemisphere's sky-to-ground mix by the normal, the sun by its angle, both
 * at their colour's mean, times the tone mapper's exposure. An unlit
 * material takes none of that, only the exposure. The fires' point lights
 * are left out: their reach is local, and the house and the piece compared
 * stand away from them alike.
 */
function shownUnder(three: THREE.Scene, exposure: number, material: THREE.Material, normal: THREE.Vector3): number {
    if ((material as THREE.Material & { isMeshBasicMaterial?: boolean }).isMeshBasicMaterial) return exposure;
    const mean = (colour: THREE.Color) => (colour.r + colour.g + colour.b) / 3;
    let light = 0;
    three.updateMatrixWorld(true);
    three.traverse(object => {
        if (!object.visible) return;
        if (object instanceof THREE.HemisphereLight) {
            const sky = 0.5 * normal.y + 0.5;
            light += object.intensity * mean(object.groundColor.clone().lerp(object.color, sky));
        } else if (object instanceof THREE.DirectionalLight) {
            const toward = object.getWorldPosition(new THREE.Vector3()).sub(object.target.getWorldPosition(new THREE.Vector3())).normalize();
            light += object.intensity * mean(object.color) * Math.max(0, normal.dot(toward));
        } else if (object instanceof THREE.AmbientLight) {
            light += object.intensity * mean(object.color);
        }
    });
    return light * exposure;
}

/** A mesh's first vertex normal, in the world; straight up for a geometry with none (an unlit box never reads it). */
function worldNormal(mesh: THREE.Mesh): THREE.Vector3 {
    const normals = mesh.geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
    if (!normals) return new THREE.Vector3(0, 1, 0);
    const local = new THREE.Vector3().fromBufferAttribute(normals, 0);
    return local.applyMatrix3(new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld)).normalize();
}

describe('Camp3dScene — model slots (#3303, steps 5 and 6)', () => {
    it('darkens a placed piece with the night as the shipped house_house darkens (owner 2026-11-10: the wood stack stayed lit)', async () => {
        const { fetch, createParser } = shippedModels(1);
        const yard: RoomLayout = {
            id: EXTERIOR_ID, w: 6, h: 6, placed: [item('logs_stacked', 0, 0), item(CARD.id, 2, 0), item('table', 3, 2)],
        };
        const { scene, three } = build({
            yard,
            models: { registry: registryWith('house_house'), fetch: fetch as unknown as typeof globalThis.fetch, createParser, misses: new Set() },
        });
        await run(scene);
        await vi.waitFor(() => expect(scene.counts().models).toBe(1));
        await settle();
        const model = three.getObjectByName('camp-3d-house')!;
        expect(model.userData['model']).toBe('house_house');
        let house: THREE.Mesh | undefined;
        model.traverse(child => {
            if (!house && child instanceof THREE.Mesh) house = child;
        });
        expect(house!.material).toBeInstanceOf(THREE.MeshStandardMaterial);
        const pieces = (scene as unknown as { props: { pieceMeshes(): readonly THREE.Mesh[] } }).props.pieceMeshes();
        expect(pieces.map(mesh => mesh.userData['furnitureId'])).toEqual(['logs_stacked', CARD.id, 'table']);
        const gpu = HeadlessCamp3dScene.gpu;
        const up = new THREE.Vector3(0, 1, 0);
        const shown = (time: 'day' | 'night') => {
            scene.setTimeOfDay(time);
            tick!(1000);
            return {
                // The house's roof, and each piece as it stands (a card's normal leans to the camera's side).
                house: shownUnder(three, gpu.toneMappingExposure, house!.material as THREE.Material, up),
                pieces: pieces.map(mesh => shownUnder(three, gpu.toneMappingExposure, mesh.material as THREE.Material, worldNormal(mesh))),
                // The house's material turned as each piece stands: the moon (azimuth 150°) and the
                // sun (200°) light a face by its own turn, so a piece is held to the house at its normal.
                houseAt: pieces.map(mesh => shownUnder(three, gpu.toneMappingExposure, house!.material as THREE.Material, worldNormal(mesh))),
            };
        };
        const day = shown('day');
        const night = shown('night');
        const houseGrade = night.house / day.house;
        // The night is a real dimming for the house, through the exposure the tone mapper adds back.
        // Under 0.8 of the day's light, not 0.6, since the night's floor (2026-11-20) made the moonlit
        // house read near the 2D night's; ACES's toe makes that a deeper fall on screen.
        expect(houseGrade).toBeLessThan(0.8);
        for (const [index, mesh] of pieces.entries()) {
            const grade = night.pieces[index] / day.pieces[index];
            const name = String(mesh.userData['furnitureId']);
            expect(grade, name).toBeLessThan(0.8);
            const houseThere = night.houseAt[index] / day.houseAt[index];
            expect(Math.abs(grade - houseThere), `${name} at night ${grade.toFixed(3)} of its day, the house turned so ${houseThere.toFixed(3)}`).toBeLessThan(0.1);
        }
        expect(scene.counts()).toMatchObject({ unlitPieces: 0 });
        scene.dispose();
    });

    it('makes no request at all, and never loads the model loader, while every slot is a placeholder', async () => {
        const { fetch, createParser } = shippedModels(1);
        const { scene, three } = build({
            yard: slotYard(),
            frame: pickupFrame,
            models: { registry: registryWith(), fetch: fetch as unknown as typeof globalThis.fetch, createParser, misses: new Set() },
        });
        await run(scene);
        await settle();
        expect(fetch).not.toHaveBeenCalled();
        expect(createParser).not.toHaveBeenCalled();
        expect(scene.counts()).toMatchObject({ pieces: 4, pickups: 2, models: 0 });
        expect(three.getObjectByName('camp-3d-pickup:fallen-branch')).toBeDefined();
        scene.dispose();
    });

    it('loads the model loader only for a shipped slot, swaps its model in, and frees it with the scene', async () => {
        const { fetch, createParser, parser, geometry } = shippedModels(2);
        const { scene, three } = build({
            yard: slotYard(),
            frame: pickupFrame,
            models: {
                registry: registryWith('bench'), fetch: fetch as unknown as typeof globalThis.fetch, createParser, misses: new Set(),
            },
        });
        await run(scene);
        await vi.waitFor(() => expect(scene.counts().models).toBe(1));
        expect(createParser).toHaveBeenCalledTimes(1);
        // HEAD then GET for the one shipped row, and nothing for the rest.
        expect(fetch).toHaveBeenCalledTimes(2);
        expect(fetch.mock.calls.every(call => String((call as unknown[])[0]).startsWith('models/bench.'))).toBe(true);
        const model = three.getObjectByName('camp-3d-model:bench')!;
        expect(model).toBeDefined();
        const freed = vi.spyOn(geometry, 'dispose');
        scene.dispose();
        expect(freed).toHaveBeenCalled();
        await settle();
        expect(parser.dispose).toHaveBeenCalledTimes(1);
    });

    it('fetches a tiered model at the tier of the preset the view opened on', async () => {
        const { fetch, createParser } = shippedModels(1);
        const registry = registryWith('bench');
        registry['bench'] = { ...registry['bench'], tiered: true };
        const { scene } = build({
            yard: slotYard(),
            graphics: graphicsPreset('low'),
            models: { registry, fetch: fetch as unknown as typeof globalThis.fetch, createParser, misses: new Set() },
        });
        await run(scene);
        await vi.waitFor(() => expect(scene.counts().models).toBe(1));
        expect(graphicsPreset('low').modelTier).toBe('phone');
        expect(fetch.mock.calls.map(call => (call as unknown[])[0])).toEqual(['models/bench.phone.glb', 'models/bench.phone.glb']);
        scene.dispose();
    });

    it('asks a settings function once, with its own context\'s GPU, before it builds: models, shadows and post are that row\'s', async () => {
        HeadlessCamp3dScene.gpuName = 'Google SwiftShader';
        const { fetch, createParser } = shippedModels(1);
        const registry = registryWith('bench');
        registry['bench'] = { ...registry['bench'], tiered: true };
        const resolve = vi.fn((gpu: string) => graphicsPreset(gpu.includes('SwiftShader') ? 'low' : 'high'));
        const load = vi.spyOn(HeadlessCamp3dScene.prototype as unknown as { loadPost(): Promise<CampPost> }, 'loadPost');
        const { scene } = build({
            yard: slotYard(),
            graphics: resolve,
            models: { registry, fetch: fetch as unknown as typeof globalThis.fetch, createParser, misses: new Set() },
        });
        expect(resolve).toHaveBeenCalledExactlyOnceWith('Google SwiftShader');
        expect(scene.currentGraphics).toEqual(graphicsPreset('low'));
        await run(scene);
        await vi.waitFor(() => expect(scene.counts().models).toBe(1));
        // Only the phone file is ever asked for, and High's shadow map and post chain never start.
        expect(fetch.mock.calls.map(call => (call as unknown[])[0])).toEqual(['models/bench.phone.glb', 'models/bench.phone.glb']);
        expect(HeadlessCamp3dScene.gpu.shadowMap.enabled).toBe(false);
        expect(load).not.toHaveBeenCalled();
        expect(HeadlessCamp3dScene.post.setEffects).not.toHaveBeenCalled();
        scene.dispose();
    });

    it('swaps a tiered model to the new preset\'s tier live: the new file in, the old one freed', async () => {
        const geometries: THREE.BufferGeometry[] = [];
        const parser = {
            parse: vi.fn<ModelParser['parse']>(async () => {
                const geometry = new THREE.BoxGeometry();
                geometries.push(geometry);
                const root = new THREE.Group();
                root.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial()));
                return root;
            }),
            dispose: vi.fn<ModelParser['dispose']>(),
        };
        const fetch = vi.fn(async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(8) }) as Response);
        const registry = registryWith('bench');
        registry['bench'] = { ...registry['bench'], tiered: true };
        const { scene, three } = build({
            yard: slotYard(),
            graphics: graphicsPreset('high'),
            models: {
                registry, fetch: fetch as unknown as typeof globalThis.fetch, createParser: async () => parser, misses: new Set(),
                // The manifest lists both tiers, so neither is HEAD-checked.
                manifest: async () => ({ models: { bench: { phone: 100, desktop: 400 } } }),
            },
        });
        await run(scene);
        await vi.waitFor(() => expect(scene.modelStats().files).toHaveLength(1));
        expect(scene.modelStats()).toMatchObject({ tier: 'desktop', files: [{ id: 'bench', tier: 'desktop', bytes: 400 }] });
        const desktop = three.getObjectByName('camp-3d-model:bench')!;
        const placed = desktop.position.clone();
        const freed = vi.spyOn(geometries[0], 'dispose');

        scene.setGraphics(graphicsPreset('low'));
        await vi.waitFor(() => expect(freed).toHaveBeenCalled());
        expect(fetch.mock.calls.map(call => (call as unknown[])[0])).toEqual(['models/bench.desktop.glb', 'models/bench.phone.glb']);
        expect(scene.modelStats().tier).toBe('phone');
        const phone = three.getObjectByName('camp-3d-model:bench')!;
        expect(phone).not.toBe(desktop);
        expect(desktop.parent).toBeNull();
        expect(phone.position.toArray()).toEqual(placed.toArray());
        expect(scene.counts()).toMatchObject({ models: 1, pieces: 4 });
        scene.dispose();
    });

    it('keeps the budget counting one call per model mesh, in place of the placeholder\'s one', async () => {
        HeadlessCamp3dScene.lawn = true;
        const { fetch, createParser } = shippedModels(3);
        const { scene, three } = build({
            frame: pickupFrame,
            models: {
                registry: registryWith('house_house', 'pickup_wood'),
                fetch: fetch as unknown as typeof globalThis.fetch,
                createParser,
                misses: new Set(),
            },
        });
        await run(scene);
        await vi.waitFor(() => expect(scene.counts().models).toBe(2));
        const { pieces, pickups, actorsShown, models, modelMeshes } = scene.counts();
        expect([pieces, pickups, actorsShown, models, modelMeshes]).toEqual([16, 2, 3, 2, 6]);
        const budget = 1 + CAMP_3D.houseCalls + pieces + pickups + actorsShown + CAMP_3D.sceneryCalls + CAMP_3D.worldCalls + modelMeshes - models;
        for (const preset of GRAPHICS_PRESET_ORDER) {
            scene.setGraphics(graphicsPreset(preset));
            const calls = drawCalls(three);
            expect(calls, preset).toBeGreaterThanOrEqual(pieces + actorsShown + modelMeshes);
            expect(calls, preset).toBeLessThanOrEqual(budget);
        }
        scene.dispose();
    });
});

describe('Camp3dScene — the garden, live (F3 Garden panel, 2026-11-04)', () => {
    /** Every object the props tag with a flower stage (`dressFlower`, a flower's model). */
    function stagedObjects(three: THREE.Scene): THREE.Object3D[] {
        const out: THREE.Object3D[] = [];
        three.getObjectByName('camp-3d-props')?.traverse(object => {
            if (typeof object.userData['flower'] === 'string') out.push(object);
        });
        return out;
    }

    /** The flower stages the props stand now, by the mesh tag `dressFlower` writes. */
    function stages(three: THREE.Scene): string[] {
        const out: string[] = [];
        three.getObjectByName('camp-3d-props')?.traverse(object => {
            const stage = object.userData['flower'];
            if (typeof stage === 'string') out.push(stage);
        });
        return out.sort();
    }

    /** The beds wearing the wet soil colour (owner #4607): the soil IS the watered mark now. */
    function wetBeds(three: THREE.Object3D): number {
        const soil = three.getObjectByName('camp-3d-soil') as THREE.InstancedMesh | undefined;
        if (!soil) return 0;
        const wet = new THREE.Color(CAMP_3D.bedSoil.wetFlower).getHex();
        const colour = new THREE.Color();
        let count = 0;
        for (let index = 0; index < soil.count; index++) {
            soil.getColorAt(index, colour);
            if (colour.getHex() === wet) count++;
        }
        return count;
    }

    it('restages the props when the frame reports a new yard or day, without reopening', async () => {
        const seedling: PlacedItem = { ...item('flowers_town_1', 0, 0), state: { genes: '111', stage: 'seed', birthDay: DAY } };
        const stool = item(CARD.id, 4, 4);
        const start: RoomLayout = { id: EXTERIOR_ID, w: 6, h: 6, placed: [seedling, stool] };
        let garden = { yard: start, day: DAY };
        const { scene, three } = build({ yard: start, frame: () => ({ ...plotFrame(), garden }) });
        await run(scene, 2);
        const props = three.getObjectByName('camp-3d-props');
        const house = three.getObjectByName('camp-3d-house');
        const card = props?.getObjectByName(`home-3d-card:${stool.instanceId}`);
        expect(house).toBeDefined();
        expect(card).toBeDefined();
        expect(stages(three)).toEqual(['seed']);
        expect(wetBeds(three)).toBe(0);
        // The probe's count (`camp3d.state().counts.damp`) says what is drawn.
        expect(scene.counts().damp).toBe(0);

        // Watered and grown (a new room object, as the editor store writes it), and a second bed planted.
        const grown: RoomLayout = {
            ...start,
            placed: [
                { ...seedling, state: { genes: '111', stage: 'sprout', wateredDay: DAY, birthDay: DAY } },
                stool,
                plantedFlower(item('flowers_town_1', 2, 0), DAY),
            ],
        };
        garden = { yard: grown, day: DAY };
        tick!(64);
        await scene.propsSettled();
        // Restaged per piece (doc 77 §2.2, A3): the same props, the house
        // and the untouched card still the very objects they were.
        expect(three.getObjectByName('camp-3d-props')).toBe(props);
        expect(three.getObjectByName('camp-3d-house')).toBe(house);
        expect(props?.getObjectByName(`home-3d-card:${stool.instanceId}`)).toBe(card);
        expect(stages(three)).toEqual(['bloom', 'sprout']);
        expect(scene.counts().pieces).toBe(3);
        expect(wetBeds(three)).toBe(2);
        expect(scene.counts().damp).toBe(2);

        // The same yard again asks for nothing; the next day dries the beds.
        const sprout = [...stagedObjects(three)].find(object => object.userData['flower'] === 'sprout');
        tick!(80);
        expect([...stagedObjects(three)].find(object => object.userData['flower'] === 'sprout')).toBe(sprout);
        garden = { yard: grown, day: '2026-11-03' };
        tick!(96);
        await scene.propsSettled();
        expect(wetBeds(three)).toBe(0);
        expect(scene.counts().damp).toBe(0);
        // The watered sprout is drawn again (its look turned with the day); the card never was.
        expect(props?.getObjectByName(`home-3d-card:${stool.instanceId}`)).toBe(card);
        expect(three.getObjectByName('camp-3d-house')).toBe(house);
        scene.dispose();
    });

    it('takes a removed piece down at once, and keeps the editor\'s highlight on a piece rebuilt under the same id', async () => {
        const stool = item(CARD.id, 1, 1);
        const other = item(CARD.id, 3, 3);
        const start: RoomLayout = { id: EXTERIOR_ID, w: 6, h: 6, placed: [stool, other] };
        let garden = { yard: start, day: DAY };
        const { scene, three } = build({ yard: start, frame: () => ({ ...plotFrame(), garden }) });
        await run(scene, 2);
        const props = three.getObjectByName('camp-3d-props')!;
        const before = props.getObjectByName(`home-3d-card:${stool.instanceId}`) as THREE.Mesh;
        const walk = (before.material as THREE.MeshLambertMaterial).color.clone();
        scene.setHighlight(stool.instanceId);
        // The stool moved a cell, and the other card lifted.
        garden = { yard: { ...start, placed: [{ ...stool, x: 2 }] }, day: DAY };
        tick!(64);
        expect(props.getObjectByName(`home-3d-card:${other.instanceId}`)).toBeUndefined();
        await scene.propsSettled();
        const after = props.getObjectByName(`home-3d-card:${stool.instanceId}`) as THREE.Mesh;
        expect(after).not.toBe(before);
        expect(before.parent).toBeNull();
        expect(after.position.x).toBeGreaterThan(before.position.x);
        expect(scene.editorDrawn()!.highlighted).toBe(stool.instanceId);
        // The highlight is an outline, never a change to the piece's own look.
        expect((after.material as THREE.MeshLambertMaterial).color.equals(walk)).toBe(true);
        expect(scene.counts().pieces).toBe(1);
        scene.dispose();
    });
});

/** A yard lit at night: lanterns, a lantern post, a campfire and an explorer campfire set (both burn, since 2026-11-25 the campfire too). */
function litYard(): RoomLayout {
    return {
        id: EXTERIOR_ID, w: 6, h: 6, placed: [
            item('lantern_stone', 0, 0), item('lantern_stone', 5, 0), item('garden_lantern_post', 0, 5),
            item('garden_lantern_post', 5, 5), item('lantern_paper', 2, 0), item('campfire', 3, 5),
            item('explorer_campfire_set', 2, 3), item(CARD.id, 4, 2),
        ],
    };
}

/** Every point light in the scene, and the ones in its light count (visible, as three counts them). */
function pointLightCount(three: THREE.Scene): { all: number; counted: number } {
    let all = 0;
    let counted = 0;
    three.traverse(object => {
        if (object instanceof THREE.PointLight) all++;
    });
    three.traverseVisible(object => {
        if (object instanceof THREE.PointLight) counted++;
    });
    return { all, counted };
}

describe('Camp3dScene — furniture lights (the camp 3D furniture lights ticket)', () => {
    it('burns a placed explorer campfire set as the dressing\'s campfire burns, and gives its light once', async () => {
        const yard: RoomLayout = { id: EXTERIOR_ID, w: 6, h: 6, placed: [item('explorer_campfire_set', 2, 3)] };
        const { scene, three } = build({ yard, timeOfDay: 'night', graphics: graphicsPreset('high') });
        await run(scene, 2);
        expect(scene.counts().fires).toBe(1);
        await scene.vfxSettled();
        const fire = three.getObjectByName('camp-3d-fire')!;
        expect(fire.getObjectByName('camp-3d-fire-flames')).toBeDefined();
        // The fire's own light, and no pool light as well.
        expect(scene.counts().lamps).toMatchObject({ mode: 'lights', lights: [], glows: 0 });
        // Low: no fire light, so its ground glow stands in for it.
        scene.setGraphics(graphicsPreset('low'));
        tick!(64);
        expect(scene.counts().lamps).toMatchObject({ mode: 'glow', glows: 1, lights: [] });
        scene.dispose();
    });

    it('holds the scene\'s light count through the hours and a restaged yard; only a setting moves it', async () => {
        let garden = { yard: litYard(), day: DAY };
        const { scene, three } = build({ yard: litYard(), timeOfDay: 'day', graphics: graphicsPreset('high'), frame: () => ({ ...plotFrame(), garden }) });
        await run(scene, 2);
        const fires = scene.counts().fires;
        // The placed campfire and the explorer set: every campfire row burns (2026-11-25).
        expect(fires).toBe(2);
        const atHigh = pointLightCount(three);
        // The sun is directional; the pool's six and each fire's one are every point light.
        expect(atHigh.all).toBe(6 + fires);
        expect(atHigh.counted).toBe(4 + fires);
        for (const time of ['golden', 'night', 'day'] as const) {
            scene.setTimeOfDay(time);
            tick!(80);
            expect(pointLightCount(three), time).toEqual(atHigh);
        }
        // Lanterns taken away, a new yard staged: the pool is the scene's, not the yard's.
        garden = { yard: { ...litYard(), placed: litYard().placed.slice(0, 1) }, day: DAY };
        tick!(96);
        await scene.propsSettled();
        tick!(112);
        // The new yard has no fire; the pool's four stay in the count.
        const left = scene.counts().fires;
        expect(left).toBe(0);
        expect(pointLightCount(three)).toEqual({ all: 6, counted: 4 });
        scene.setGraphics(graphicsPreset('ultra'));
        expect(pointLightCount(three).counted).toBe(6);
        scene.setGraphics(graphicsPreset('medium'));
        expect(pointLightCount(three).counted).toBe(0);
        scene.setGraphics(graphicsPreset('low'));
        expect(pointLightCount(three).counted).toBe(0);
        scene.dispose();
    });

    it('lights the pieces as the night comes: none by day, the nearest four at night on High', async () => {
        const { scene } = build({ yard: litYard(), timeOfDay: 'day', graphics: graphicsPreset('high') });
        await run(scene, 2);
        expect(scene.counts().lamps).toMatchObject({ strength: 0, lights: [] });
        scene.setTimeOfDay('night');
        tick!(80);
        const lamps = scene.counts().lamps;
        expect(lamps.strength).toBe(1);
        expect(lamps.lights).toHaveLength(4);
        // The explorer set burns: its light is its fire's, never the pool's.
        expect(lamps.lights.every(light => !light.id.startsWith('explorer_campfire_set'))).toBe(true);
        scene.dispose();
    });

    it('lights the lamps among the packs\' pieces with its own, and keeps them when the yard is staged again', async () => {
        const lantern = { id: 'pack-lantern', x: 0, y: 1, z: 0, ground: 0, fire: false, light: { color: 0xffc083, intensity: 0.9, distance: 2, decay: 1, lift: 0, flicker: false } };
        let garden = { yard: { ...litYard(), placed: [] as RoomLayout['placed'] }, day: DAY };
        const { scene } = build({ yard: garden.yard, timeOfDay: 'night', graphics: graphicsPreset('high'), frame: () => ({ ...plotFrame(), garden }) });
        await run(scene, 2);
        const lit = () => scene.counts().lamps.lights.map(({ id }) => id);
        expect(lit()).toEqual([]);
        scene.lamps.yard = [lantern];
        scene.lamps.handOut();
        tick!(80);
        expect(lit()).toEqual(['pack-lantern']);
        garden = { yard: { ...litYard(), placed: [item('lantern_stone', 2, 2)] }, day: DAY };
        tick!(96);
        await scene.propsSettled();
        tick!(112);
        expect(lit()).toHaveLength(2);
        expect(lit()).toContain('pack-lantern');
        scene.dispose();
    });

    it('tints an actor beside a glowing piece on Low, and lights it through the pool on High', async () => {
        // The leader standing on the yard's lantern.
        const yard: RoomLayout = { id: EXTERIOR_ID, w: 6, h: 6, placed: [item('lantern_stone', 2, 2)] };
        const facing = () => {
            const frame = plotFrame();
            const at = { x: FLAT_YARD_ORIGIN.x + 2.5 * 16, y: FLAT_YARD_ORIGIN.y + 2.9 * 16 };
            return { ...frame, leader: { ...frame.leader, ...at }, ghosts: [], residents: [] };
        };
        const { scene } = build({ yard, frame: facing, timeOfDay: 'night', graphics: graphicsPreset('low') });
        await run(scene, 3);
        const update = vi.spyOn(PmdBillboard.prototype, 'update');
        tick!(80);
        const view = update.mock.calls.at(-1)![1] as BillboardView;
        expect(view.tint.r).toBeGreaterThan(1);
        expect(view.tint.r).toBeGreaterThan(view.tint.b);
        scene.setGraphics(graphicsPreset('high'));
        tick!(96);
        const lit = update.mock.calls.at(-1)![1] as BillboardView;
        expect(lit.tint.getHex()).toBe(0xffffff);
        expect(lit.lights?.some(light => light instanceof THREE.PointLight && light.intensity > 0)).toBe(true);
        scene.dispose();
    });

    it('keeps the glow out of GTAO\'s normal pass and casting nothing', async () => {
        const { scene, three } = build({ yard: litYard(), timeOfDay: 'night', graphics: graphicsPreset('low') });
        await run(scene, 2);
        const glow = three.getObjectByName('home-3d-lamp-glow') as THREE.InstancedMesh;
        expect(glow.visible).toBe(true);
        expect(glow.castShadow).toBe(false);
        expect((scene as unknown as { hiddenFromAo(): THREE.Object3D[] }).hiddenFromAo()).toContain(glow);
        scene.dispose();
    });

    /**
     * The cost per tier, the handoff's table: the point lights in every lit
     * program's count, the furniture lights' own draws, and the CPU ms a
     * frame of the camp's own loop takes on this headless renderer (no GPU:
     * the scene's step, the pool's pick and flicker, every actor's light),
     * with the yard's eight pieces at night, beside the same yard by day.
     * The ms are printed, never asserted (a busy box is not a regression).
     */
    it('costs per tier: phone tiers no point light and one glow draw; High four lights, Ultra six, no draw', async () => {
        const { scene, three } = build({ yard: litYard(), frame: fullestFrame, timeOfDay: 'night', reducedMotion: false });
        await run(scene, 3);
        const fires = scene.counts().fires;
        const glow = three.getObjectByName('home-3d-lamp-glow') as THREE.InstancedMesh;
        const rows: Record<string, { lights: number; draws: number; glows: number; msNight: number; msDay: number }> = {};
        let now = 100;
        const frameMs = (frames: number) => {
            const from = performance.now();
            for (let n = 0; n < frames; n++) tick!((now += 16));
            return (performance.now() - from) / frames;
        };
        for (const preset of ['software', 'low', 'medium', 'high', 'ultra'] as const) {
            scene.setGraphics(graphicsPreset(preset));
            scene.setTimeOfDay('day');
            frameMs(10);
            const msDay = frameMs(120);
            scene.setTimeOfDay('night');
            frameMs(10);
            const msNight = frameMs(120);
            const lamps = scene.counts().lamps;
            rows[preset] = {
                lights: lamps.pool, draws: Number(glow.visible), glows: lamps.glows,
                msNight: Math.round(msNight * 100) / 100, msDay: Math.round(msDay * 100) / 100,
            };
            // The fire's own light is the campfire's, counted apart.
            expect(pointLightCount(three).counted, preset).toBe(lamps.pool + (preset === 'software' || preset === 'low' ? 0 : fires));
        }
        console.info('[camp-3d furniture lights] per tier, 8 lit pieces, 16 actors:', JSON.stringify(rows));
        expect(Object.fromEntries(Object.entries(rows).map(([preset, row]) => [preset, [row.lights, row.draws]]))).toEqual({
            software: [0, 1], low: [0, 1], medium: [0, 1], high: [4, 0], ultra: [6, 0],
        });
        scene.dispose();
    });
});

describe('Camp3dScene — the bell\'s rock, the watering and the dig target, frame by frame (the camp parity ticket)', () => {
    /** One card piece, rung, in the middle of the flat yard; the watering pours on the cell beside it. */
    const bell: PlacedItem = { instanceId: 'bell', furnitureId: CARD.id, x: 2, y: 2, rot: 0, layer: 'object' };
    const YARD: RoomLayout = { id: EXTERIOR_ID, w: 6, h: 6, placed: [bell] };
    /** Two sheets shaped as `particle/manifest.json` lists them: 12 frames each, 400 ms at 30 fps. */
    const DROP: ParticleFlipbookSheet = { key: 'Water_Spout_Drop.None', image: 'Water_Spout_Drop.None.png', rows: 1, frames_per_row: 12, frame_width: 16, frame_height: 24 };
    const SPLASH: ParticleFlipbookSheet = { key: 'Water_Spout_Splash.None', image: 'Water_Spout_Splash.None.png', rows: 1, frames_per_row: 12, frame_width: 32, frame_height: 16 };
    const particleSheet = (key: string) => (key === WATERING.dropParticle ? DROP : key === WATERING.splashParticle ? SPLASH : null);
    const ring = (id: number, startedMs: number): WalkEffectFrame => ({ id, kind: 'ring', instanceId: 'bell', x: 0, y: 0, startedMs });
    const water = (id: number, startedMs: number): WalkEffectFrame => ({ id, kind: 'water', instanceId: 'bed', x: FLAT_YARD_ORIGIN.x + 56, y: FLAT_YARD_ORIGIN.y + 40, startedMs });

    /** The draws the effects add: each visible effect mesh is one (none carries material groups). */
    function effectDraws(three: THREE.Scene): number {
        let calls = 0;
        three.traverseVisible(object => {
            if (object instanceof THREE.Mesh && /^camp-3d-(dig-target|water-)/.test(object.name)) calls++;
        });
        return calls;
    }

    async function open(extra: () => Partial<PlotFrame>, over: Partial<Camp3dSceneOptions> = {}) {
        const { scene, three } = build({
            yard: YARD, frame: () => ({ ...plotFrame(), ...extra() }), reducedMotion: false, particleSheet, ...over,
        });
        await scene.propsSettled();
        await run(scene);
        return { scene, three };
    }

    it('adds no draw at rest on the phone tier\'s presets: no ring, no dig target, no watering', async () => {
        for (const preset of ['software', 'low', 'medium'] as const) {
            const { scene, three } = await open(() => ({}), { graphics: graphicsPreset(preset) });
            expect(effectDraws(three), preset).toBe(0);
            expect(scene.effects()).toEqual({ rocking: [], dig: false, water: { drops: 0, splashes: 0 }, emotes: 0 });
            // Nothing is fetched for a watering that never came.
            expect(PmdAssetTextures.prototype.image).not.toHaveBeenCalledWith('particle/Water_Spout_Drop.None.png');
            scene.dispose();
        }
    });

    it('rocks the rung piece about its feet from the frame\'s ring, restarts it on a second, and adds no draw', async () => {
        let effects: WalkEffectFrame[] = [];
        const { scene, three } = await open(() => ({ effects }));
        const card = three.getObjectByName(`home-3d-card:${bell.instanceId}`) as THREE.Mesh;
        const before = drawCalls(three);
        effects = [ring(1, 1000)];
        tick!(1200);
        expect(card.rotation.z).toBeCloseTo(-THREE.MathUtils.degToRad(bellSwayAngle(200)), 9);
        expect(card.rotation.z).not.toBe(0);
        expect(scene.effects().rocking).toEqual(['bell']);
        expect(drawCalls(three)).toBe(before);
        // A second ring replaces the first in the frame (`WalkEffectLog.endOn`): the rock starts again.
        effects = [ring(2, 1300)];
        tick!(1350);
        expect(card.rotation.z).toBeCloseTo(-THREE.MathUtils.degToRad(bellSwayAngle(50)), 9);
        // The ring over (the frame lists it for `bellSwayMs()`): back at rest.
        effects = [];
        tick!(1300 + bellSwayMs() + 16);
        expect(card.rotation.z).toBe(0);
        expect(scene.effects().rocking).toEqual([]);
        scene.dispose();
    });

    it('keeps the bell still under Reduce Motion', async () => {
        const { scene, three } = await open(() => ({ effects: [ring(1, 0)] }), { reducedMotion: true });
        tick!(200);
        expect((three.getObjectByName(`home-3d-card:${bell.instanceId}`) as THREE.Mesh).rotation.z).toBe(0);
        expect(scene.effects().rocking).toEqual([]);
        scene.dispose();
    });

    it('lays the dig target on the ground as one draw while the frame carries it, at every phone preset', async () => {
        for (const preset of ['software', 'low', 'medium'] as const) {
            let dig: PlotFrame['dig'] = { x: FLAT_YARD_ORIGIN.x + 16, y: FLAT_YARD_ORIGIN.y + 32, w: 16, h: 16 };
            const { scene, three } = await open(() => (dig ? { dig } : {}), { graphics: graphicsPreset(preset) });
            const outline = three.getObjectByName('camp-3d-dig-target') as THREE.Mesh;
            expect(effectDraws(three), preset).toBe(1);
            expect(scene.effects().dig).toBe(true);
            // On the ground, under the actors: no shadow cast, and it never writes depth.
            expect(outline.castShadow).toBe(false);
            const positions = outline.geometry.getAttribute('position');
            const ground = (FLAT_VALUE * CAMP_3D.heightWorld) / 255;
            for (let i = 0; i < positions.count; i++) expect(positions.getY(i)).toBeCloseTo(ground + CAMP_3D.effects.digLift, 6);
            dig = undefined;
            tick!(1000);
            expect(effectDraws(three), preset).toBe(0);
            scene.dispose();
        }
    });

    it('pours the 2D drops and splash at the bed: one draw a sheet while it plays, none after, at every phone preset', async () => {
        const rows: Record<string, number[]> = {};
        for (const preset of ['software', 'low', 'medium'] as const) {
            let effects: WalkEffectFrame[] = [];
            const { scene, three } = await open(() => ({ effects }), { graphics: graphicsPreset(preset) });
            const rest = drawCalls(three);
            effects = [water(7, 1000)];
            tick!(1000);
            await settle();
            expect(PmdAssetTextures.prototype.image).toHaveBeenCalledWith('particle/Water_Spout_Drop.None.png');
            expect(PmdAssetTextures.prototype.image).toHaveBeenCalledWith('particle/Water_Spout_Splash.None.png');
            const added: number[] = [];
            for (const at of [1010, 1300, 1450, 1700, 1800]) {
                // The frame lists the watering for its 650 ms span, and no longer.
                if (at - 1000 >= 650) effects = [];
                tick!(at);
                added.push(drawCalls(three) - rest);
            }
            rows[preset] = added;
            expect(scene.effects().water).toEqual({ drops: 0, splashes: 0 });
            expect(effectDraws(three)).toBe(0);
            scene.dispose();
        }
        // Drops only, then drops and the splash, then the splash playing out, then nothing.
        expect(rows).toEqual({ software: [1, 1, 2, 1, 0], low: [1, 1, 2, 1, 0], medium: [1, 1, 2, 1, 0] });
    });

    it('plays the watering under Reduce Motion, as 2D does, and nothing when the manifest has no sheet', async () => {
        const reduced = await open(() => ({ effects: [water(3, 1000)] }), { reducedMotion: true });
        tick!(1000);
        await settle();
        tick!(1050);
        expect(reduced.scene.effects().water.drops).toBe(1);
        reduced.scene.dispose();

        const missing = await open(() => ({ effects: [water(4, 1000)] }), { particleSheet: () => null });
        tick!(1000);
        await settle();
        tick!(1450);
        expect(effectDraws(missing.three)).toBe(0);
        missing.scene.dispose();
    });
});

/**
 * Nothing with straight edges lies over the camp's ground outside the
 * editor (operator screenshots 2026-11-19: a gold square over the Forest
 * yard at noon, and at 01:30 a white band and a yellow square, the
 * campfire's and two lanterns' glow pools drawn as full quads on the
 * software preset). Every ground overlay the scene draws, in every preset,
 * by night and by day: a see-through flat quad (or an instance of one)
 * wider than one yard cell must fade to clear at its edge in the channel
 * three reads (an `alphaMap`'s green, a `map`'s alpha). A shader draws its
 * own falloff (the water, a light shaft) and is not a quad of this kind.
 */
describe('Camp3dScene — no straight-edged quad on the ground outside the editor', () => {
    growLawns();

    const CELL = 16;
    const lit = (furnitureId: string, x: number, y: number) => item(furnitureId, x, y);
    /** The operator's yard: the campfire before the house and two lanterns beside it. */
    const litYard = (): RoomLayout => ({
        id: EXTERIOR_ID, w: 6, h: 6,
        placed: [lit('campfire', 2, 3), lit('garden_lantern_post', 0, 3), lit('guild_lantern', 4, 3)],
    });

    /** A hard edge is 255 there; a soft falloff ends within a few levels of clear. */
    const CLEAR = 16;
    /** Whether a texture is (all but) clear on every edge texel in the channel three reads from it. */
    function fadesAtEdge(texture: THREE.Texture | null, channel: 1 | 3): boolean {
        const image = texture?.image as { data?: ArrayLike<number>; width?: number; height?: number } | undefined;
        if (!image?.data || !image.width || !image.height) return false;
        const { data, width, height } = image as { data: ArrayLike<number>; width: number; height: number };
        for (let i = 0; i < Math.max(width, height); i++) {
            for (const [x, y] of [[Math.min(i, width - 1), 0], [Math.min(i, width - 1), height - 1], [0, Math.min(i, height - 1)], [width - 1, Math.min(i, height - 1)]]) {
                if (data[(y * width + x) * 4 + channel] > CLEAR) return false;
            }
        }
        return true;
    }

    /** Each see-through flat quad drawn, as its footprint in painting px and whether its picture fades. */
    function groundQuads(three: THREE.Scene, perPx: number) {
        const out: { name: string; w: number; d: number; fades: boolean }[] = [];
        three.updateMatrixWorld(true);
        three.traverseVisible(object => {
            const mesh = object as THREE.Mesh;
            if (!mesh.isMesh || mesh.geometry.getAttribute('position')?.count !== 4) return;
            const material = [mesh.material].flat()[0] as THREE.MeshBasicMaterial;
            if (material instanceof THREE.ShaderMaterial) return;
            if (!material.transparent && material.blending === THREE.NormalBlending) return;
            const fades = fadesAtEdge(material.alphaMap, 1) || fadesAtEdge(material.map, 3);
            const instanced = (mesh as THREE.InstancedMesh).isInstancedMesh ? (mesh as THREE.InstancedMesh) : null;
            const count = instanced ? instanced.count : 1;
            const position = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
            for (let i = 0; i < count; i++) {
                const world = mesh.matrixWorld.clone();
                if (instanced) {
                    const local = new THREE.Matrix4();
                    instanced.getMatrixAt(i, local);
                    world.multiply(local);
                }
                const box = new THREE.Box3();
                for (let v = 0; v < 4; v++) box.expandByPoint(new THREE.Vector3().fromBufferAttribute(position, v).applyMatrix4(world));
                const size = box.getSize(new THREE.Vector3());
                // Flat on the ground: far wider than it is tall.
                if (size.y > 0.05 * Math.max(size.x, size.z)) continue;
                out.push({ name: mesh.name, w: size.x / perPx, d: size.z / perPx, fades });
            }
        });
        return out;
    }

    for (const preset of ['software', ...GRAPHICS_PRESET_ORDER] as const) {
        for (const time of ['night', 'day'] as const) {
            it(`${preset}, ${time}: every overlay wider than a cell fades at its edge`, async () => {
                const yard = litYard();
                const field = campTestField();
                const source: PlotSceneSource = {
                    facts: () => ({
                        ...facts(yard),
                        exits: [{ dir: 'right', trigger: { x: 300, y: 200, w: 8, h: 16 }, path: { x: 260, y: 200, w: 40, h: 16 } }],
                    }),
                    frame: plotFrame,
                };
                const scene = new HeadlessCamp3dScene(document.createElement('canvas'), {
                    source, field, crowns: CAMP_CROWNS, resolveAssetUrl: path => path, sheets, defs, gardenDay: DAY,
                    onContextLost: vi.fn(), onFrameError: vi.fn(), reducedMotion: true, ...SLIVER,
                    graphics: graphicsPreset(preset), timeOfDay: time,
                });
                const internals = scene as unknown as { scene: THREE.Scene; sprites: { load(): Promise<unknown> } };
                vi.spyOn(internals.sprites, 'load').mockImplementation(async () => sheet());
                await run(scene, 4);
                const quads = groundQuads(internals.scene, field.worldPerPx);
                // The software night is the operator's: its three glow pools are there to be checked.
                if (preset === 'software' && time === 'night') expect(quads.filter(quad => quad.name === 'home-3d-lamp-glow')).toHaveLength(3);
                const straight = quads.filter(quad => Math.max(quad.w, quad.d) > CELL && !quad.fades);
                expect(straight).toEqual([]);
                scene.dispose();
            });
        }
    }

    it("a click on the road home's gold shaft or its trail past the trigger is the exit, on the road patch (owner report 2026-12-06)", async () => {
        const exit = { dir: 'right' as const, trigger: { x: 300, y: 200, w: 8, h: 16 }, path: { x: 260, y: 200, w: 40, h: 16 } };
        const field = campTestField();
        const source: PlotSceneSource = { facts: () => ({ ...facts(litYard()), exits: [exit] }), frame: plotFrame };
        const canvas = document.createElement('canvas');
        const rect = { left: 0, top: 0, width: 800, height: 600 };
        canvas.getBoundingClientRect = () => ({ ...rect, x: 0, y: 0, right: rect.width, bottom: rect.height, toJSON: () => rect });
        const inPath = (at: { x: number; y: number }) =>
            at.x >= exit.path.x && at.x <= exit.path.x + exit.path.w && at.y >= exit.path.y && at.y <= exit.path.y + exit.path.h;
        // The plot's answer for the hand, as `campWalkPointsAt` gives it for the road: a tap on its patch.
        const pointsAt = vi.fn((at: PlotTap | null) => !!at && inPath(at.point));
        const scene = new HeadlessCamp3dScene(canvas, {
            source, field, crowns: CAMP_CROWNS, resolveAssetUrl: path => path, sheets, defs, gardenDay: DAY,
            onContextLost: vi.fn(), onFrameError: vi.fn(), reducedMotion: true, pointsAt, ...SLIVER,
        });
        const internals = scene as unknown as { camera: THREE.PerspectiveCamera; world: { walkHeightAt(x: number, z: number): number }; sprites: { load(): Promise<unknown> }; editorChunk: unknown };
        vi.spyOn(internals.sprites, 'load').mockImplementation(async () => sheet());
        await run(scene, 3);
        // The click's picks ride the editor's chunk, asked for on the first drawn frame.
        await vi.waitFor(() => expect(internals.editorChunk).not.toBeNull());
        /** A plot point `lift` world units over the walked ground, as the camera drew it, in client px. */
        const onCanvas = (x: number, y: number, lift: number) => {
            const wx = x * field.worldPerPx;
            const wz = y * field.worldPerPx;
            internals.camera.updateMatrixWorld();
            const ndc = new THREE.Vector3(wx, internals.world.walkHeightAt(wx, wz) + lift, wz).project(internals.camera);
            return { x: ((ndc.x + 1) / 2) * rect.width, y: ((1 - ndc.y) / 2) * rect.height };
        };
        // The shaft, two thirds of the way up, and the trail running on 16 px past the trigger into the bank:
        // neither is in the 2D click's trigger-and-patch.
        for (const [x, y, lift] of [[304, 208, CAMP_3D.exit.beacon.height * 0.66], [320, 208, 0]] as const) {
            const client = onCanvas(x, y, lift);
            const tap = scene.walkPick(rect, client.x, client.y);
            expect(tap, `${x}, ${y} + ${lift}`).not.toBeNull();
            expect(inPath(tap!.point), JSON.stringify(tap)).toBe(true);
            expect(tap!.piece).toBeNull();
        }
        // The ground well off the road is still the ground.
        const away = onCanvas(200, 140, 0);
        const ground = scene.walkPick(rect, away.x, away.y);
        expect(ground && inPath(ground.point)).toBe(false);
        // A table of the packs before that ground is what was clicked; without one it is what it was.
        const table: PlotTap = { point: { x: 1, y: 2 }, piece: null, table: 'table' };
        scene.yardPick = { walkHit: () => table };
        expect(scene.walkPick(rect, away.x, away.y)).toBe(table);
        scene.yardPick = undefined;
        expect(scene.walkPick(rect, away.x, away.y)).toEqual(ground);
        // The pointing hand: over the shaft on the next drawn frame, and off it over the ground.
        const hover = (at: { x: number; y: number }) => {
            const event = new MouseEvent('pointermove', { clientX: at.x, clientY: at.y });
            Object.defineProperty(event, 'pointerType', { value: 'mouse' });
            canvas.dispatchEvent(event);
            tick!(1000);
        };
        hover(onCanvas(304, 208, CAMP_3D.exit.beacon.height * 0.66));
        expect(canvas.style.cursor).toBe('pointer');
        hover(away);
        expect(canvas.style.cursor).toBe('');
        scene.dispose();
    });
});

/**
 * The canvases the yard editor frames on (#4606), as the docked editor lays
 * them out (`home-3d-overlay.component.ts`): beside the palette, whose inset
 * is `(min(560, 3 · room) + 32) / 3` of the room's px, on a desktop and a
 * phone on its side (wider than 600 px), and under it, with no inset, on a
 * phone held upright: the palette is the bottom sheet there, half the
 * screen (owner 2026-11-30), so a 390x844 phone's room keeps 844 less the
 * surface's ~58 px bar less 422, about 364 px.
 */
const EDITOR_FRAMES = [
    { name: 'desktop 1920×1000 beside the palette', w: 1920, h: 1000, inset: 592 / 1920, whole: true },
    { name: 'phone on its side 844×350 beside the palette', w: 844, h: 350, inset: (592 * 1.3) / (3 * 844), whole: true },
    { name: 'phone upright 390×364 over the bottom sheet', w: 390, h: 364, inset: 0, whole: false },
] as const;

/** Yards the editor frames: the two the ticket names, the two past 15×15 (#6142), and the rest of the yard plots and a starter's. */
const EDITOR_YARDS = [
    { w: 13, h: 9 }, { w: 15, h: 15 }, { w: 17, h: 17 }, { w: 19, h: 19 }, { w: 13, h: 13 }, { w: 9, h: 9 }, { w: 5, h: 5 },
] as const;

describe('camp3dEditorDistance — the yard editor\'s framing (#4606)', () => {
    /** The yard's four ground corners as the scene's camera draws them on a `frame` canvas, CSS px, at `dist` and one stop. */
    function cornersOnCanvas(yard: { w: number; h: number }, frame: (typeof EDITOR_FRAMES)[number], dist: number, az: number) {
        const camera = new THREE.PerspectiveCamera(CAMP_3D.view.cameraFovDeg, frame.w / frame.h, CAMP_3D.view.cameraNear, CAMP_3D.view.cameraFar);
        // The scene's projection: the lens shifted left by half the dock's inset (`Camp3dScene.project`).
        if (frame.inset > 0) camera.setViewOffset(frame.w, frame.h, (frame.w * frame.inset) / 2, 0, frame.w, frame.h);
        camera.updateProjectionMatrix();
        const pivot = new THREE.Vector3(0, CAMP_3D.view.pivotRise, 0);
        const sp = Math.sin(CAMP_3D.camera.pitch);
        camera.position.set(dist * sp * Math.sin(az), pivot.y + dist * Math.cos(CAMP_3D.camera.pitch), dist * sp * Math.cos(az));
        camera.lookAt(pivot);
        camera.updateMatrixWorld();
        const hx = (yard.w * HOME_3D.cellWorld) / 2;
        const hz = (yard.h * HOME_3D.cellWorld) / 2;
        return [[-hx, -hz], [hx, -hz], [-hx, hz], [hx, hz]].map(([x, z]) => {
            const at = new THREE.Vector3(x, 0, z).project(camera);
            return { x: ((at.x + 1) / 2) * frame.w, y: ((1 - at.y) / 2) * frame.h, z: at.z };
        });
    }

    /** The camera turns all the way round: a heading every 5 degrees. */
    const HEADINGS = Array.from({ length: 72 }, (_, i) => (i * Math.PI) / 36);

    /** Does every corner stand inside the area the palette leaves, `margin` of its half-size clear, at every heading? */
    function holds(yard: { w: number; h: number }, frame: (typeof EDITOR_FRAMES)[number], dist: number, margin: number, width: boolean): boolean {
        const framedW = frame.w * (1 - frame.inset);
        const padX = (framedW / 2) * margin;
        const padY = (frame.h / 2) * margin;
        return HEADINGS.every(az => cornersOnCanvas(yard, frame, dist, az).every(at =>
            at.z > -1 && at.z < 1 && at.y >= padY - 1e-6 && at.y <= frame.h - padY + 1e-6
            && (!width || (at.x >= padX - 1e-6 && at.x <= framedW - padX + 1e-6))));
    }

    for (const frame of EDITOR_FRAMES) {
        for (const yard of EDITOR_YARDS) {
            it(`${frame.name}: holds the ${yard.w}×${yard.h} yard whichever way it is turned`, () => {
                const aspect = (frame.w / frame.h) * (1 - frame.inset);
                const dist = camp3dEditorDistance(yard, aspect);
                const { minDistance, maxDistance } = CAMP_3D.editor;
                expect(dist).toBeGreaterThanOrEqual(minDistance);
                expect(dist).toBeLessThanOrEqual(maxDistance);
                // Past the walk's own zoom, inside the camera's ceiling for a fit, which is never under the walk's.
                expect(maxDistance).toBeLessThanOrEqual(CAMP_3D.camera.fitMaxDistance);
                expect(CAMP_3D.camera.fitMaxDistance).toBeGreaterThanOrEqual(CAMP_3D.camera.maxDistance);
                // Its depth always fits; its width wherever the frame is wide enough.
                expect(holds(yard, frame, dist, HOME_3D.frameMargin * 0.999, false)).toBe(true);
                const whole = holds(yard, frame, dist, HOME_3D.frameMargin * 0.999, true);
                if (frame.whole) expect(whole).toBe(true);
                // The nearest that does: a step closer crops it, unless the floor holds it already.
                if (whole && dist > minDistance) expect(holds(yard, frame, dist * 0.97, HOME_3D.frameMargin, true)).toBe(false);
                if (!whole) expect(dist).toBe(maxDistance);
            });
        }
    }

    it('frames the 15×15 yard at about 14.7 and the 19×19 at about 18.4 on a desktop beside the palette, and a starter\'s at the floor', () => {
        const desktop = EDITOR_FRAMES[0];
        expect(camp3dEditorDistance({ w: 15, h: 15 }, (desktop.w / desktop.h) * (1 - desktop.inset))).toBeCloseTo(14.7, 1);
        expect(camp3dEditorDistance({ w: 19, h: 19 }, (desktop.w / desktop.h) * (1 - desktop.inset))).toBeCloseTo(18.4, 1);
        expect(camp3dEditorDistance({ w: 5, h: 5 }, desktop.w / desktop.h)).toBe(CAMP_3D.editor.minDistance);
    });
});

describe('Camp3dScene — the yard editor\'s layer (doc 77 §2.2 and §2.5, A2)', () => {
    const RECT = { left: 0, top: 0, width: 1280, height: 720 } as const;
    const flatHeight = (FLAT_VALUE * CAMP_3D.heightWorld) / 255;
    /** The yard grid's centre on the camp: the 6×6 yard at `FLAT_YARD_ORIGIN`, 16 px a cell. */
    const offset = { x: (FLAT_YARD_ORIGIN.x + 48) * CAMP_3D.worldPerPx, z: (FLAT_YARD_ORIGIN.y + 48) * CAMP_3D.worldPerPx };

    /** The editor's cursor on one cell with empty hands, as `Home3dViewComponent` hands it. */
    function cursorAt(yard: RoomLayout, x: number, y: number): Home3dCursorState {
        return { rect: home3dCursorRect(yard, { x, y }, 1, 1), valid: true, ghost: null, cells: { x, y, w: 1, h: 1 } };
    }

    /** A camp with the editor's yard, sized and drawn, its pictures in. */
    async function editing(yard = busyYard()) {
        const built = build({ yard });
        built.scene.resize(RECT.width, RECT.height, 1);
        await run(built.scene, 2);
        await settle();
        return { ...built, yard };
    }

    const idAt = (yard: RoomLayout, x: number, y: number) => yard.placed.find(each => each.x === x && each.y === y)!.instanceId;

    it('fits the 19×19, the 15×15 and the 13×9 yard in what the palette leaves, and again on a new frame (#4606, #6142)', async () => {
        for (const size of [{ w: 19, h: 19 }, { w: 15, h: 15 }, { w: 13, h: 9 }]) {
            const yard: RoomLayout = { id: EXTERIOR_ID, ...size, placed: [] };
            const { scene } = await editing(yard);
            const [desktop, phone] = EDITOR_FRAMES;
            scene.resize(desktop.w, desktop.h, 1);
            scene.setFrameInset(desktop.inset);
            scene.setCursor(cursorAt(yard, 2, 2));
            const fit = (frame: (typeof EDITOR_FRAMES)[number]) => camp3dEditorDistance(size, (frame.w / frame.h) * (1 - frame.inset));
            expect(scene.stageCamera.goal.dist, `${size.w}×${size.h}`).toBeCloseTo(fit(desktop), 9);
            // The phone on its side: a new canvas and a new dock fit it again.
            scene.resize(phone.w, phone.h, 1);
            scene.setFrameInset(phone.inset);
            expect(scene.stageCamera.goal.dist, `${size.w}×${size.h} phone`).toBeCloseTo(fit(phone), 9);
            // Closing the editor hands the walk's own distance back.
            scene.setCursor(null);
            expect(scene.stageCamera.goal.dist).toBe(CAMP_3D.camera.startDistance);
            scene.dispose();
        }
    });

    it("loads its chunk after the walk's first paint, and applies a cursor and highlight asked for before it landed", async () => {
        const yard = busyYard();
        const { scene } = build({ yard });
        let land!: (chunk: typeof Camp3dEditorChunk) => void;
        const internals = scene as unknown as { editorChunk: typeof Camp3dEditorChunk | null; loadEditor(): Promise<typeof Camp3dEditorChunk> };
        internals.editorChunk = null;
        const load = vi.spyOn(internals, 'loadEditor').mockImplementation(() => new Promise(resolve => (land = resolve)));
        scene.resize(RECT.width, RECT.height, 1);
        // Nothing is fetched for the walk before its first frame is drawn.
        expect(load).not.toHaveBeenCalled();
        await run(scene, 2);
        expect(load).toHaveBeenCalledTimes(1);
        // Asked for meanwhile: nothing drawn, no pick, and no second fetch.
        const crate = idAt(yard, 0, 0);
        scene.setCursor(cursorAt(yard, 4, 5));
        scene.setHighlight(crate);
        expect(scene.editorDrawn()).toBeNull();
        expect(scene.pick(RECT, 640, 360)).toBeNull();
        expect(scene.cellToClient(RECT, { x: 4, y: 5 })).toBeNull();
        expect(scene.stageCamera.goal.dist).toBe(CAMP_3D.camera.startDistance);
        expect(load).toHaveBeenCalledTimes(1);
        land(Camp3dEditorChunk);
        await settle();
        expect(scene.editorDrawn()).toMatchObject({ cursor: true, highlighted: crate });
        expect(scene.stageCamera.goal.dist).toBeCloseTo(camp3dEditorDistance(yard, RECT.width / RECT.height), 9);
        expect(scene.cellToClient(RECT, { x: 4, y: 5 })).not.toBeNull();
        scene.dispose();
    });

    it('drops what was asked of a chunk that lands after the camp is gone, and tries again after a failed one', async () => {
        const yard = busyYard();
        const { scene } = build({ yard });
        const internals = scene as unknown as { editorChunk: typeof Camp3dEditorChunk | null; loadEditor(): Promise<typeof Camp3dEditorChunk> };
        internals.editorChunk = null;
        const load = vi.spyOn(internals, 'loadEditor').mockRejectedValueOnce(new Error('offline'));
        scene.setCursor(cursorAt(yard, 1, 1));
        await settle();
        expect(load).toHaveBeenCalledTimes(1);
        expect(scene.editorDrawn()).toBeNull();
        let land!: (chunk: typeof Camp3dEditorChunk) => void;
        load.mockImplementation(() => new Promise(resolve => (land = resolve)));
        scene.setCursor(cursorAt(yard, 2, 1));
        expect(load).toHaveBeenCalledTimes(2);
        scene.dispose();
        land(Camp3dEditorChunk);
        await settle();
        expect(scene.editorDrawn()).toBeNull();
        expect((scene as unknown as { editor: unknown }).editor).toBeNull();
    });

    it('has no layer for the walk: no cursor, no view offset, nothing looked at, whatever a cleared call says', async () => {
        const { scene, three } = build();
        scene.resize(RECT.width, RECT.height, 1);
        scene.setCursor(null);
        scene.setHighlight(null);
        scene.setFrameInset(0);
        await run(scene);
        expect(scene.editorDrawn()).toBeNull();
        expect(three.getObjectByName('home-3d-cursor')).toBeUndefined();
        const camera = (scene as unknown as { camera: THREE.PerspectiveCamera }).camera;
        expect(camera.view?.enabled ?? false).toBe(false);
        expect(scene.stageCamera.goal.dist).toBe(CAMP_3D.camera.startDistance);
        scene.dispose();
    });

    it('stands the room\'s cursor at the yard\'s offset on the flat square, follows it at the editor\'s distance, and hands the walk back', async () => {
        const { scene, three, yard } = await editing();
        scene.stageCamera.zoomTo(10);
        scene.setCursor(cursorAt(yard, 4, 5));
        // The 6×6 yard is a starter's size: the editor's floor holds it.
        expect(scene.stageCamera.goal.dist).toBeCloseTo(camp3dEditorDistance(yard, RECT.width / RECT.height), 9);
        expect(scene.stageCamera.goal.dist).toBe(CAMP_3D.editor.minDistance);
        tick!(200);
        tick!(216);
        const cursor = three.getObjectByName('home-3d-cursor')!;
        expect(cursor.visible).toBe(true);
        expect(cursor.position.x).toBeCloseTo(offset.x, 9);
        expect(cursor.position.y).toBeCloseTo(flatHeight, 6);
        expect(cursor.position.z).toBeCloseTo(offset.z, 9);
        // The cursor's centre, not the leader on the ramp, is what the camera follows (reduced motion: at once, to the dead zone's edge).
        const rect = cursorAt(yard, 4, 5).rect;
        const centre = { x: offset.x + (rect.u0 + rect.u1) / 2, z: offset.z + (rect.v0 + rect.v1) / 2 };
        const { pivot } = scene.stageCamera;
        expect(Math.hypot(pivot.x - centre.x, pivot.z - centre.z)).toBeLessThanOrEqual(CAMP_3D.camera.followDeadZone + 1e-9);
        expect(scene.editorDrawn()).toMatchObject({ cursor: true, cursorCrossed: false, ghost: false });

        scene.setCursor(null);
        expect(scene.stageCamera.goal.dist).toBe(10);
        tick!(232);
        expect(cursor.visible).toBe(false);
        expect(scene.editorDrawn()).toMatchObject({ cursor: false, seeThrough: [], houseSeeThrough: false });
        scene.dispose();
        expect(cursor.parent).toBeNull();
    });

    it("holds the camera for a pointer's cursor, so the cell under a still pointer stays the cell the ghost shows", async () => {
        // home-3d.spec.ts's yard click (2026-11-21): the cursor on (1, 4),
        // the pointer moved over (3, 4), and the hover's preview there. A
        // yard cell is half a world unit and the follow's dead zone is too,
        // so a camera that followed panned the yard under the still pointer,
        // and the click a frame later landed right of the ghost.
        const { scene, yard } = await editing();
        scene.setCursor(cursorAt(yard, 1, 4));
        tick!(200);
        tick!(216);
        const point = scene.cellToClient(RECT, { x: 3, y: 4 })!;
        expect(scene.pick(RECT, point.x, point.y)).toEqual({ x: 3, y: 4 });

        scene.setCursor(cursorAt(yard, 3, 4), true);
        tick!(232);
        tick!(248);
        expect(scene.pick(RECT, point.x, point.y), 'held').toEqual({ x: 3, y: 4 });

        // What it was: the follow takes the camera right under the pointer,
        // and the cell there is no longer the one the ghost stands on.
        scene.setCursor(cursorAt(yard, 3, 4), false);
        tick!(264);
        tick!(280);
        expect(scene.pick(RECT, point.x, point.y)!.x, 'followed').toBeGreaterThan(3);
        scene.dispose();
    });

    it('picks the yard cell a client point is over and projects a cell back to it, with and without the dock inset', async () => {
        const { scene, yard } = await editing();
        scene.setCursor(cursorAt(yard, 2, 3));
        tick!(200);
        const cells = [{ x: 1, y: 4 }, { x: 4, y: 5 }, { x: 2, y: 3 }, { x: 5, y: 0 }];
        for (const cell of cells) {
            const at = scene.cellToClient(RECT, cell)!;
            expect(scene.pick(RECT, at.x, at.y), `${cell.x},${cell.y}`).toEqual(cell);
        }
        const before = scene.cellToClient(RECT, { x: 2, y: 3 })!;
        scene.setFrameInset(0.4);
        const camera = (scene as unknown as { camera: THREE.PerspectiveCamera }).camera;
        expect(camera.view).toMatchObject({ enabled: true, offsetX: (RECT.width * 0.4) / 2, fullWidth: RECT.width });
        const after = scene.cellToClient(RECT, { x: 2, y: 3 })!;
        // The lens's centre moved right, so the yard is drawn left of where it was.
        expect(after.x).toBeLessThan(before.x - 100);
        for (const cell of cells) {
            const at = scene.cellToClient(RECT, cell)!;
            expect(scene.pick(RECT, at.x, at.y), `${cell.x},${cell.y} inset`).toEqual(cell);
        }
        // Free placement aims half a tile up and left of the point, as the room does.
        const free = scene.pickFree(RECT, after.x, after.y)!;
        expect(free.x).toBeCloseTo(2, 1);
        expect(free.y).toBeCloseTo(3, 1);
        scene.dispose();
    });

    it('picks a standing piece where its picture is drawn, and the ground where none stands', async () => {
        const { scene, yard } = await editing();
        scene.setCursor(cursorAt(yard, 5, 3));
        tick!(200);
        const id = idAt(yard, 5, 1);
        const piece = home3dPieces(yard, defs).find(each => each.instanceId === id)!;
        const mid = scene.yardToCanvas({ x: piece.x, y: piece.y + piece.h / 2, z: piece.z }, RECT.width, RECT.height)!;
        expect(scene.pickPiece(RECT, mid.x, mid.y)).toEqual({ cell: { x: 5, y: 1 }, instanceId: id });
        const ground = scene.cellToClient(RECT, { x: 5, y: 5 })!;
        expect(scene.pickPiece(RECT, ground.x, ground.y)).toEqual({ cell: { x: 5, y: 5 }, instanceId: null });
        scene.dispose();
    });

    it('fades what stands between the lens and the cursor, the house by its sight lines too, never the cursor\'s own subject', async () => {
        const { scene, yard } = await editing();
        // Behind the front row's card and the house: both fade, the card on the cursor's cell does not.
        scene.setCursor(cursorAt(yard, 5, 0));
        tick!(200);
        const drawn = scene.editorDrawn()!;
        expect(drawn.seeThrough).toContain(idAt(yard, 5, 1));
        expect(drawn.seeThrough).not.toContain(idAt(yard, 5, 0));
        expect(drawn.houseSeeThrough).toBe(true);
        // The front row: nothing stands before it.
        scene.setCursor(cursorAt(yard, 5, 5));
        tick!(216);
        expect(scene.editorDrawn()).toMatchObject({ seeThrough: [], houseSeeThrough: false });
        // And no cursor: every piece and the house as the walk draws them.
        scene.setCursor(cursorAt(yard, 5, 0));
        tick!(232);
        expect(scene.editorDrawn()!.seeThrough.length).toBeGreaterThan(0);
        scene.setCursor(null);
        expect(scene.editorDrawn()).toMatchObject({ seeThrough: [], houseSeeThrough: false });
        scene.dispose();
    });

    it('outlines the highlighted piece while the cursor is up, its own look untouched, and takes the ring off after', async () => {
        const { scene, three, yard } = await editing();
        const id = idAt(yard, 2, 1);
        const mesh = three.getObjectByName('camp-3d-props')!.getObjectByName(`home-3d-card:${id}`) as THREE.Mesh;
        const material = mesh.material as THREE.MeshLambertMaterial;
        const walk = material.color.clone();
        scene.setCursor(cursorAt(yard, 2, 1));
        scene.setHighlight(id);
        tick!(200);
        expect(scene.editorDrawn()!.highlighted).toBe(id);
        const { objects, meshes } = scene.outlined();
        expect(objects).toEqual([mesh]);
        expect(meshes).toHaveLength(1);
        expect(meshes[0].parent).toBe(mesh);
        // Its own mesh, geometry and material, as the walk drew them.
        expect([mesh.material, material.color.equals(walk), mesh.visible]).toEqual([material, true, true]);
        scene.setHighlight(null);
        tick!(216);
        expect(scene.outlined().meshes).toEqual([]);
        expect(meshes[0].parent).toBeNull();
        expect(scene.editorDrawn()!.highlighted).toBeNull();
        // The cursor down: no outline even for a highlight left behind.
        scene.setHighlight(id);
        scene.setCursor(null);
        tick!(232);
        expect(scene.outlined().meshes).toEqual([]);
        scene.dispose();
    });

    it('restages the yard from the source\'s garden when the frame is null (the docked editor\'s source has no walker)', async () => {
        const start: RoomLayout = { id: EXTERIOR_ID, w: 6, h: 6, placed: [item(CARD.id, 1, 1)] };
        const { scene, options } = build({ yard: start, frame: () => null });
        let garden: PlotGardenFrame = { yard: start, day: DAY };
        (options.source as { garden?: () => PlotGardenFrame | null }).garden = () => garden;
        await run(scene, 2);
        expect(scene.counts().pieces).toBe(1);
        garden = { yard: { ...start, placed: [...start.placed, item(CARD.id, 3, 3)] }, day: DAY };
        tick!(64);
        await scene.propsSettled();
        expect(scene.counts().pieces).toBe(2);
        scene.dispose();
    });
});

describe('Camp3dScene — floor pieces at every preset (#4720 fault 1)', () => {
    it('takes the shadow map exactly when the ground does, casts none, and keeps the ground\'s light model; only the sampling follows the tier', async () => {
        const { scene, three } = build();
        // A GPU that allows 16: the tier's anisotropy, not the cap, is what the rugs get.
        (scene as unknown as { renderer: { capabilities: { getMaxAnisotropy(): number } } }).renderer.capabilities = { getMaxAnisotropy: () => 16 };
        await run(scene);
        await scene.propsSettled();
        const props = (scene as unknown as { props: { pieceMeshes(): readonly THREE.Mesh[]; decalSamplingState(): { anisotropy: number; pictures: number } } }).props;
        const ground = three.getObjectByName('camp-3d-ground') as THREE.Mesh;
        const floors = props.pieceMeshes().filter(mesh => mesh.userData['pieceKind'] === 'floor');
        const standing = props.pieceMeshes().filter(mesh => mesh.userData['pieceKind'] !== 'floor');
        // The busy yard's two flower beds.
        expect(floors).toHaveLength(2);
        for (const preset of [...GRAPHICS_PRESET_ORDER, 'software'] as const) {
            const settings = graphicsPreset(preset);
            scene.setGraphics(settings);
            const gpu = HeadlessCamp3dScene.gpu;
            expect(gpu.shadowMap.enabled, preset).toBe(settings.shadowMapSize > 0);
            for (const mesh of floors) {
                expect(mesh.receiveShadow, preset).toBe(ground.receiveShadow);
                expect(mesh.castShadow, preset).toBe(false);
                expect(mesh.material, preset).toBeInstanceOf((ground.material as THREE.Material).constructor);
                expect(isCrispDecal(mesh.material as THREE.Material), preset).toBe(true);
            }
            // Standing pieces still cast, as before.
            for (const mesh of standing) expect(mesh.castShadow, preset).toBe(true);
            // (The harness's pictures never arrive, so the beds wear their tint: the rule is what is held here.)
            expect(props.decalSamplingState().anisotropy, preset).toBe(home3dSurfaceAnisotropy(home3dQualityOf(settings), 16));
            expect(props.decalSamplingState().anisotropy, preset).toBe(HOME_3D.surfaces.anisotropy[home3dQualityOf(settings)]);
        }
        scene.dispose();
    });
});
