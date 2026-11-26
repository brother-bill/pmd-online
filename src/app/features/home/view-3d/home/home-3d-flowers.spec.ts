import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { CAMP_3D } from '../../config/camp-3d.config';
import { HOME_3D_STAGE } from '../../config/home-3d-stage.config';
import { camp3dPieceModelId } from '../../lib/camp-model-ids';
import { roomFrame } from '../../scenes/room-frame';
import { flowerPoseFor } from '../../config/flower-pose.config';
import { flatModelAsk } from '../../../../shared/config/flat-furniture-3d.config';
import { flowerSpeciesOf } from '../../../../shared/config/flower-genetics';
import { FURNITURE_REGISTRY, getFurnitureDef } from '../../../../shared/config/furniture-registry';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { flowerModelId, roomModelId } from '../../../../shared/config/model-registry';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import { flowerLook, type FlowerState } from '../../../../shared/lib/garden/garden';
import { EXTERIOR_ID, footprintSize, type PlacedItem, type RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { gridToWorld } from '../../../../shared/lib/three/grid-world';
import { FLOWER_PLANT_CELL } from '../camp/camp-3d-flower';
import { home3dModelKey, home3dModelSpots } from './home-3d-models';
import { HOME_3D_WORLD_PER_PX, home3dPieces, home3dShell, homeGrid } from './home-3d-layout';
import { Home3dRoom, home3dGardenGround, type Home3dModelSource, type Home3dTextureSource } from './home-3d-room';
import { Home3dScene } from './home-3d-scene';

/**
 * A flower bed in the home's 3D room, the docked editor's yard box and a
 * slot's view (the 2D/3D parity audit's gap 2, 2026-11-18): it stands as its
 * stage's model, tinted and posed as the camp's, one plant a cell, with the
 * camp's soil (wet where it drank) and radiant ring on the floor under it, on the
 * garden's day the room scene draws its 2D beds on.
 */

const DAY = '2026-11-18';
/** A bed row of the registry over more than one cell, so it stands more than one plant. */
const BED = Object.values(FURNITURE_REGISTRY).find(def => flowerSpeciesOf(def.id) && def.footprint.w * def.footprint.h > 1)!;
const BED_ID = BED.id;
const SPECIES = flowerSpeciesOf(BED_ID)!;

const watered = (stage: FlowerState['stage']): FlowerState => ({ genes: '111', stage, wateredDay: DAY, birthDay: DAY });
const dry = (stage: FlowerState['stage']): FlowerState => ({ genes: '111', stage, wateredDay: '2026-11-17', birthDay: DAY });
const radiant = (stage: FlowerState['stage']): FlowerState => ({ ...dry(stage), genes: '222+' });

function bed(id: string, x: number, y: number, state: FlowerState): PlacedItem {
    return { instanceId: id, furnitureId: BED_ID, x, y, rot: 0, layer: 'floor', state };
}

function room(...placed: PlacedItem[]): RoomLayout {
    return { id: 'main', w: 8, h: 6, placed };
}

function yard(...placed: PlacedItem[]): RoomLayout {
    return { id: EXTERIOR_ID, w: 8, h: 8, placed };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

/** A texture for every picture, so a bed's floor decal has art and wears its tint. */
const textures: Home3dTextureSource = {
    load: () => Promise.resolve(new THREE.DataTexture(new Uint8Array(4).fill(255), 1, 1)),
};

function build(layout: RoomLayout): Home3dRoom {
    return new Home3dRoom(home3dShell(layout), home3dPieces(layout), {
        floor: { art: null, repeatY: 1 },
        wall: { art: null, repeatY: 1 },
        trim: 0,
        furniture: piece => (piece.sheet ? { kind: 'image', image: `objects/${piece.sheet}.png`, region: null } : null),
        yard: null,
    }, textures);
}

/**
 * A flower file as the art order's §3 shapes it, at the registry's scale
 * (the library sets it on the root): a stem and one head holding `petals`.
 */
function flowerFile(): THREE.Object3D {
    const root = new THREE.Group();
    root.name = 'flower_fixture';
    root.scale.setScalar(0.5);
    root.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.8, 0.1), new THREE.MeshStandardMaterial({ name: 'stem' })));
    const head = new THREE.Object3D();
    head.name = 'head';
    head.position.y = 0.8;
    head.add(new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.2, 0.4), new THREE.MeshStandardMaterial({ name: 'petals', color: 0xffffff })));
    root.add(head);
    return root;
}

/** Hands out a fresh flower file per ask, remembering which ids were asked for. */
function flowerSource(): Home3dModelSource & { asked: string[] } {
    const asked: string[] = [];
    return { asked, load: id => { asked.push(id); return Promise.resolve(flowerFile()); } };
}

describe('home3dModelSpots — flower beds', () => {
    it("stands a bed as its stage's model, the camp's slot, on the middle of its footprint", () => {
        const layout = room(bed('seed', 1, 1, dry('seed')), bed('bloom', 4, 2, dry('bloom')));
        const spots = home3dModelSpots(layout, getFurnitureDef, DAY);
        expect(spots.map(spot => spot.modelId)).toEqual([flowerModelId(SPECIES, 'seed'), flowerModelId(SPECIES, 'bloom')]);
        for (const [spot, item] of spots.map((spot, i) => [spot, layout.placed[i]] as const)) {
            expect(spot.modelId).toBe(camp3dPieceModelId(item, flowerLook(item, DAY), getFurnitureDef));
            const footprint = footprintSize(getFurnitureDef(BED_ID)!, item);
            const centre = gridToWorld(homeGrid(layout), item.x + footprint.w / 2, item.y + footprint.h / 2);
            expect(spot.x).toBeCloseTo(centre.x);
            expect(spot.z).toBeCloseTo(centre.z);
            expect(spot.flower?.species).toBe(SPECIES);
            expect(spot.flower?.cells).toEqual(getFurnitureDef(BED_ID)!.footprint);
        }
    });

    it('wears the look of the day it is given, and a new stage or color is a new placement', () => {
        const before = home3dModelSpots(room(bed('f', 1, 1, dry('bud'))), getFurnitureDef, DAY)[0];
        const bloomed = home3dModelSpots(room(bed('f', 1, 1, dry('bloom'))), getFurnitureDef, DAY)[0];
        const wilted = home3dModelSpots(room(bed('f', 1, 1, dry('wilted'))), getFurnitureDef, DAY)[0];
        // Bud, bloom and wilt are the one bloom file, posed: still three placements.
        expect(new Set([before.modelId, bloomed.modelId, wilted.modelId]).size).toBe(1);
        expect(new Set([before, bloomed, wilted].map(home3dModelKey)).size).toBe(3);
        // The water does not change the model, only the floor's mark.
        const damp = home3dModelSpots(room(bed('f', 1, 1, watered('bloom'))), getFurnitureDef, DAY)[0];
        expect(home3dModelKey(damp)).toBe(home3dModelKey(bloomed));
    });

    it('leaves every truly flat floor and rug piece without a model', () => {
        const flat = Object.values(FURNITURE_REGISTRY).find(def =>
            (def.layer === 'floor' || def.layer === 'rug') && !flowerSpeciesOf(def.id) && roomModelId(def.id) === null && flatModelAsk(def) === null);
        expect(flat).toBeDefined();
        const layout = room({ instanceId: 'rug', furnitureId: flat!.id, x: 1, y: 1, rot: 0, layer: flat!.layer });
        expect(home3dModelSpots(layout, getFurnitureDef, DAY)).toEqual([]);
    });
});

describe('Home3dRoom — a flower bed in the room', () => {
    it("stands one plant a cell at the registry's scale, the petals tinted on the room's own copy, and hides the picture", async () => {
        const layout = room(bed('f', 2, 2, dry('bloom')));
        const view = build(layout);
        const source = flowerSource();
        view.syncModels(home3dModelSpots(layout, getFurnitureDef, DAY), source);
        await settle();
        expect(view.modelled()).toEqual(['f']);
        const holder = view.group.getObjectByName('home-3d-model:f')!;
        const plants: THREE.Object3D[] = [];
        holder.traverse(node => { if (node.userData[FLOWER_PLANT_CELL] !== undefined) plants.push(node); });
        // A 2x2 bed is four plants, never one plant stretched over the footprint.
        const { w, h } = getFurnitureDef(BED_ID)!.footprint;
        expect(plants).toHaveLength(w * h);
        const root = holder.getObjectByName('flower_fixture')!;
        expect(root.scale.x).toBeCloseTo(0.5);
        // A room cell is a camp cell, so the camp's per-cell spacing carries over.
        expect(HOME_3D.cellWorld).toBeCloseTo(CAMP_3D.worldPerPx * CELL_PX);

        const tint = flowerLook(layout.placed[0], DAY)!.tint;
        const petals: THREE.MeshStandardMaterial[] = [];
        holder.traverse(node => {
            const material = (node as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
            if (material?.name === 'petals') petals.push(material);
        });
        expect(petals).toHaveLength(w * h);
        // One shared tinted copy for the whole bed.
        expect(new Set(petals).size).toBe(1);
        expect(petals[0].color.getHex()).toBe(new THREE.Color(0xffffff).multiply(new THREE.Color(tint)).getHex());

        const picture = view.group.getObjectByName('home-3d-floor:f') as THREE.Mesh;
        expect((picture.material as THREE.Material).visible).toBe(false);
        const dispose = vi.spyOn(petals[0], 'dispose');
        view.dispose();
        expect(dispose).toHaveBeenCalled();
    });

    it("tips a wilted bed's heads by the species' pose and shrinks a bud's", async () => {
        const layout = room(bed('wilt', 1, 1, dry('wilted')), bed('bud', 4, 1, dry('bud')));
        const view = build(layout);
        view.syncModels(home3dModelSpots(layout, getFurnitureDef, DAY), flowerSource());
        await settle();
        const pose = flowerPoseFor(SPECIES);
        const head = (id: string) => view.group.getObjectByName(`home-3d-model:${id}`)!.getObjectByName('head')!;
        expect(head('wilt').rotation.x).toBeCloseTo(THREE.MathUtils.degToRad(pose.wiltDegrees));
        expect(head('bud').scale.x).toBeCloseTo(pose.budScale);
        view.dispose();
    });

    it('has a multi-cell bed to stand', () => {
        expect(BED).toBeDefined();
        expect(BED.layer).toBe('floor');
    });

    it('stands the beds in the yard box too, and only the beds', async () => {
        const standing = Object.values(FURNITURE_REGISTRY).find(def => def.layer === 'object' && roomModelId(def.id) !== null)!;
        const layout = yard(bed('f', 1, 1, dry('bloom')), { instanceId: 'piece', furnitureId: standing.id, x: 5, y: 5, rot: 0, layer: 'object' });
        const view = build(layout);
        const source = flowerSource();
        view.syncModels(home3dModelSpots(layout, getFurnitureDef, DAY), source);
        await settle();
        expect(view.modelled()).toEqual(['f']);
        expect(source.asked).toEqual([flowerModelId(SPECIES, 'bloom')]);
        view.dispose();
    });

    it("lays the camp's soil (wet where it drank) and radiant ring on the floor, on the garden's day", () => {
        const layout = room(bed('wet', 0, 1, watered('bloom')), bed('dry', 3, 1, dry('sprout')), bed('gold', 6, 1, radiant('bloom')));
        const view = build(layout);
        view.syncGarden(layout, DAY);
        expect(view.gardenMarks()).toEqual({ soil: 3, damp: 1, radiant: 1 });
        const soil = view.group.getObjectByName('camp-3d-soil') as THREE.InstancedMesh;
        const colour = new THREE.Color();
        soil.getColorAt(0, colour);
        expect(colour.getHex()).toBe(new THREE.Color(CAMP_3D.bedSoil.wetFlower).getHex());
        const at = new THREE.Matrix4();
        soil.getMatrixAt(0, at);
        const position = new THREE.Vector3().setFromMatrixPosition(at);
        const footprint = footprintSize(BED, layout.placed[0]);
        const ground = home3dGardenGround(layout).toWorld((0 + footprint.w / 2) * CELL_PX, (1 + footprint.h / 2) * CELL_PX);
        expect(position.x).toBeCloseTo(ground.x);
        expect(position.z).toBeCloseTo(ground.z);
        // Over the floor.
        expect(position.y).toBeGreaterThan(0);

        // No day: nothing drank today, but a bed is still a bed and radiant is in the genes.
        view.syncGarden(layout, undefined);
        expect(view.gardenMarks()).toEqual({ soil: 3, damp: 0, radiant: 1 });
        view.dispose();
    });

    it("puts a yard pixel where the room's own pieces stand", () => {
        const layout = room();
        const ground = home3dGardenGround(layout);
        expect(ground.worldPerPx).toBe(HOME_3D_WORLD_PER_PX);
        const centre = gridToWorld(homeGrid(layout), 2.5, 3.5);
        expect(ground.toWorld(2.5 * CELL_PX, 3.5 * CELL_PX)).toEqual({ x: centre.x, y: 0, z: centre.z });
    });

    it("tints the bed's picture with its petals while no model stands", async () => {
        const layout = room(bed('f', 1, 1, dry('bloom')));
        const view = build(layout);
        await settle();
        view.syncGarden(layout, DAY);
        const picture = view.group.getObjectByName('home-3d-floor:f') as THREE.Mesh;
        expect((picture.material as THREE.MeshLambertMaterial).color.getHex()).toBe(flowerLook(layout.placed[0], DAY)!.tint);
        view.dispose();
    });
});

/** Scope the GPU fake to this scene, as `home-3d-scene.spec.ts` does. */
class HeadlessHome3dScene extends Home3dScene {
    protected override createRenderer(): THREE.WebGLRenderer {
        return {
            render: () => undefined,
            dispose: () => undefined,
            forceContextLoss: () => undefined,
            renderLists: { dispose: () => undefined },
            setPixelRatio: () => undefined,
            setSize: () => undefined,
            getDrawingBufferSize: (target: THREE.Vector2) => target.set(640, 360),
            info: { render: { calls: 1 } },
        } as unknown as THREE.WebGLRenderer;
    }
}

describe('Home3dScene — the garden day', () => {
    it("draws on the facts' day, then follows the day each frame carries", () => {
        let callback: FrameRequestCallback | undefined;
        const raf = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(next => {
            callback = next;
            return 1;
        });
        const cancel = vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => undefined);
        const layout = room(bed('wet', 1, 1, watered('bloom')));
        let day: string | undefined;
        const frame = () => roomFrame({
            plotKey: 'owner', selfId: 'me', roomKey: 'main',
            leader: { species: 'Pikachu', variant: { shiny: false }, x: 80, y: 120, dir: 'down', moving: false, running: false, sitting: false },
            peers: [], residents: [], prompt: null,
            ...(day ? { gardenDay: day } : {}),
        });
        const scene = new HeadlessHome3dScene(document.createElement('canvas'), layout, {
            camera: { step: () => ({ az: 0, polar: HOME_3D_STAGE.pitch, dist: HOME_3D_STAGE.startDistance }) },
            frame,
            resolveAssetUrl: path => path,
            onContextLost: vi.fn(),
            onFrameError: vi.fn(),
            art: { floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0, furniture: () => null },
            gardenDay: DAY,
        });
        const marks = () => (scene as unknown as { room: Home3dRoom }).room.gardenMarks();
        try {
            expect(marks().damp).toBe(1);
            scene.start();
            // A frame before the first roll: no day, so nothing drank today.
            callback!(16);
            expect(marks().damp).toBe(0);
            day = DAY;
            callback!(32);
            expect(marks().damp).toBe(1);
            // The day rolled over: yesterday's water dries off at once.
            day = '2026-11-19';
            callback!(48);
            expect(marks()).toEqual({ soil: 1, damp: 0, radiant: 0 });
        } finally {
            scene.dispose();
            raf.mockRestore();
            cancel.mockRestore();
        }
    });
});
