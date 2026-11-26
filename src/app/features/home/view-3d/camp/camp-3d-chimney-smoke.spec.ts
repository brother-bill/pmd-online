import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import type { PlotFacts } from '../../services/camp-3d-walk.service';
import type { Home3dYardHouse } from '../../services/home-3d-overlay.service';
import { CAMP_3D_VFX } from '../../config/camp-3d-vfx.config';
import { CAMP_HOUSE_CHIMNEYS } from '../../config/camp-house-chimneys.config';
import { getFurnitureDef } from '../../../../shared/config/furniture-registry';
import { MODEL_REGISTRY } from '../../../../shared/config/model-registry';
import { graphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import { MODEL_FILE } from '../../../../shared/lib/three/pmd-model-library';
import { EXTERIOR_ID, type PlacedItem, type RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { campTestField, FLAT_YARD_ORIGIN } from '../../../../../testing/camp-3d-field';
import type { Home3dSheetLookup } from '../home/home-3d-art';
import type { Home3dTextureSource } from '../home/home-3d-room';
import { Camp3dProps, type Camp3dModelSource } from './camp-3d-props';
import { CampChimneySmoke } from './camp-3d-chimney-smoke';
import { CampSmokeColumn } from './camp-3d-smoke';

/**
 * The camp house's chimney smokes (the chimney smoke ticket, 2026-11-25):
 * one smoke column of the `chimney` kind on the flue `CAMP_HOUSE_CHIMNEYS`
 * names for the model the house stands as, following that model wherever
 * and however big it stands, all day and night, and none under reduced
 * motion, on Low or on the software row.
 */

const DAY = '2026-11-02';
const PHANPY = 'house_tent_phanpy';
const TOP = CAMP_HOUSE_CHIMNEYS[PHANPY].top;

function textures(): Home3dTextureSource {
    return {
        load: () => Promise.resolve(new THREE.DataTexture(new Uint8Array(4 * 4 * 4).fill(255), 4, 4)),
    };
}

const sheets: Home3dSheetLookup = () => undefined;
const EMPTY: RoomLayout = { id: EXTERIOR_ID, w: 6, h: 6, placed: [] };
const PHANPY_TENT: Home3dYardHouse = { structure: 'tent', intended: 'tent_phanpy', sheet: 'Tent.Flip', w: 80, h: 80, door: { x: 144, y: 136 } };
const PLAIN_HOUSE: Home3dYardHouse = { structure: 'house', sheet: 'House_Plain', w: 96, h: 112, door: { x: 144, y: 136 } };

function facts(house: Home3dYardHouse, yard: RoomLayout = EMPTY): PlotFacts {
    return {
        terrainId: 'spring',
        painting: { key: 'spring-below', image: null, w: 320, h: 320 },
        yardOrigin: FLAT_YARD_ORIGIN,
        yard,
        house,
        sign: { x: 260, y: 150 },
    };
}

/**
 * A house model as the library hands one back: a root holding the file's
 * scene, the row's scale, base and turn on that scene (`PmdModelLibrary`).
 * `lift` stands in for another tier's file (each tier its own scene node).
 */
function libraryModel(id: string, file: string, lift = 0): THREE.Group {
    const row = MODEL_REGISTRY[id as keyof typeof MODEL_REGISTRY];
    const scene = new THREE.Group();
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
    scene.scale.setScalar(row.scale);
    scene.position.y = row.yOffset + lift;
    scene.rotation.y = row.frontYaw ?? 0;
    const root = new THREE.Group();
    root.userData[MODEL_FILE] = file;
    root.add(scene);
    return root;
}

/** Where the flue's top stands for a house model standing in `props`: its scene node's own point. */
function flueOf(house: THREE.Object3D): THREE.Vector3 {
    const node = house.children[0];
    node.updateWorldMatrix(true, false);
    return node.localToWorld(new THREE.Vector3(...TOP));
}

const column = (props: Camp3dProps) =>
    props.group.getObjectByName('camp-3d-chimney-smoke-column') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | undefined;

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

async function litProps(house: Home3dYardHouse, models: Camp3dModelSource, vfx = vi.fn(() => import('./camp-3d-vfx')), over: { modelScale?: number } = {}): Promise<Camp3dProps> {
    const props = new Camp3dProps(facts({ ...house, ...over }), campTestField(), textures(), { sheets, gardenDay: DAY, defs: getFurnitureDef, vfx, models });
    await settle();
    await props.settled();
    props.applyFireGraphics(graphicsPreset('high'));
    await props.fireVfxSettled();
    props.stepFires(5, false);
    return props;
}

function phanpyModels(file = 'house_tent_phanpy.desktop.glb', lift = 0): Camp3dModelSource {
    return { load: async (id, placeholder) => (id === PHANPY ? libraryModel(PHANPY, file, lift) : placeholder) };
}

describe('the camp house\'s chimney smokes (the chimney smoke ticket)', () => {
    it('stands one chimney column on the flue\'s top of the model the house stands as, and asks for the effects chunk with no fire', async () => {
        const vfx = vi.fn(() => import('./camp-3d-vfx'));
        const props = await litProps(PHANPY_TENT, phanpyModels(), vfx);
        expect(vfx).toHaveBeenCalledTimes(1);
        const house = props.houseObject()!;
        expect(house.userData['model']).toBe(PHANPY);
        const smoke = column(props)!;
        expect(smoke.visible).toBe(true);
        expect(smoke.name).toBe('camp-3d-chimney-smoke-column');
        const at = smoke.getWorldPosition(new THREE.Vector3());
        const flue = flueOf(house);
        for (const axis of ['x', 'y', 'z'] as const) expect(at[axis], axis).toBeCloseTo(flue[axis], 6);
        // Up on the tent's crown: the row's base and its scale put the rim about 1.9 units over the ground.
        expect(at.y - house.position.y).toBeCloseTo(MODEL_REGISTRY[PHANPY].yOffset + TOP[1] * MODEL_REGISTRY[PHANPY].scale, 6);
        // The chimney's kind and height, one draw, out of GTAO and the sun's shadow.
        expect(smoke.material.uniforms['uHeight'].value).toBeCloseTo(CAMP_3D_VFX.chimney.smoke.height, 9);
        expect(smoke.material.uniforms['uTop'].value).toBe(CAMP_3D_VFX.smoke.kinds.chimney.top);
        expect(props.fireDrawCalls()).toBe(CAMP_3D_VFX.drawBudget.chimney.full.main);
        expect(props.fireMeshes()).toContain(smoke);
        expect(smoke.castShadow).toBe(false);
        expect(smoke.userData['castsNoShadow']).toBe(true);
        props.dispose();
        expect(column(props)).toBeUndefined();
    });

    it('stands none on a house whose model has no chimney, and asks for no chunk for it', async () => {
        const vfx = vi.fn(() => import('./camp-3d-vfx'));
        const models: Camp3dModelSource = { load: async (id, placeholder) => (id === 'house_house' ? libraryModel('house_house', 'house_house.desktop.glb') : placeholder) };
        const props = await litProps(PLAIN_HOUSE, models, vfx);
        expect(props.houseObject()!.userData['model']).toBe('house_house');
        expect(vfx).not.toHaveBeenCalled();
        expect(column(props)).toBeUndefined();
        expect(props.fireDrawCalls()).toBe(0);
        props.dispose();
    });

    it('stands none while the house is not its model (no model came: the tent\'s stand-in picture)', async () => {
        const props = await litProps(PHANPY_TENT, { load: async (_id, placeholder) => placeholder });
        expect(props.houseObject()?.userData['model']).toBeUndefined();
        expect(column(props)?.visible ?? false).toBe(false);
        expect(props.fireDrawCalls()).toBe(0);
        props.dispose();
    });

    it('smokes all day and night, lit by the hour as the chimney kind is', async () => {
        const props = await litProps(PHANPY_TENT, phanpyModels());
        const reference = new CampSmokeColumn({ kind: 'chimney', height: CAMP_3D_VFX.chimney.smoke.height, seed: 1, time: { value: 0 } });
        for (const time of ['day', 'golden', 'night'] as const) {
            props.setFireTime(time);
            props.stepFires(9, false);
            reference.setTimeOfDay(time);
            const smoke = column(props)!;
            expect(smoke.visible, time).toBe(true);
            const color = smoke.material.uniforms['uColor'].value as THREE.Color;
            expect(color.toArray(), time).toEqual((reference.mesh.material.uniforms['uColor'].value as THREE.Color).toArray());
            expect(smoke.material.uniforms['uAlpha'].value, time).toBe(reference.mesh.material.uniforms['uAlpha'].value);
        }
        reference.dispose();
        props.dispose();
    });

    it('draws none under reduced motion, on Low or on the software row, and comes back with motion on at High', async () => {
        const props = await litProps(PHANPY_TENT, phanpyModels());
        props.stepFires(0, true);
        expect(column(props)!.visible).toBe(false);
        expect(props.fireDrawCalls()).toBe(0);
        props.stepFires(6, false);
        expect(column(props)!.visible).toBe(true);
        for (const preset of ['low', 'software'] as const) {
            props.applyFireGraphics(graphicsPreset(preset));
            props.stepFires(7, false);
            expect(column(props)!.visible, preset).toBe(false);
            expect(props.fireDrawCalls(), preset).toBe(CAMP_3D_VFX.drawBudget.chimney.light.main);
        }
        props.applyFireGraphics(graphicsPreset('high'));
        props.stepFires(8, false);
        expect(column(props)!.visible).toBe(true);
        props.dispose();
    });

    it('stands at the house\'s fit on a tight camp: the flue where the shrunk model has it, the column shrunk with it', async () => {
        const props = await litProps(PHANPY_TENT, phanpyModels(), undefined, { modelScale: 0.8 });
        const house = props.houseObject()!;
        expect(house.scale.x).toBeCloseTo(0.8, 9);
        const smoke = column(props)!;
        const at = smoke.getWorldPosition(new THREE.Vector3());
        expect(at.distanceTo(flueOf(house))).toBeLessThan(1e-6);
        expect(smoke.material.uniforms['uHeight'].value).toBeCloseTo(CAMP_3D_VFX.chimney.smoke.height * 0.8, 9);
        props.dispose();
    });

    it('follows a video tier change: the model swapped for another tier\'s file carries the smoke to its own flue', async () => {
        let lift = 0;
        let tier = 'desktop';
        const models: Camp3dModelSource = { load: async (id, placeholder) => (id === PHANPY ? libraryModel(PHANPY, `${PHANPY}.${tier}.glb`, lift) : placeholder) };
        const props = await litProps(PHANPY_TENT, models);
        const before = column(props)!.getWorldPosition(new THREE.Vector3());
        lift = 0.05;
        tier = 'phone';
        await props.reloadModels();
        props.stepFires(10, false);
        const house = props.houseObject()!;
        expect(house.userData[MODEL_FILE]).toBe(`${PHANPY}.phone.glb`);
        const after = column(props)!.getWorldPosition(new THREE.Vector3());
        expect(after.y - before.y).toBeCloseTo(0.05, 6);
        expect(after.distanceTo(flueOf(house))).toBeLessThan(1e-6);
        props.dispose();
    });

    it('stays on the house through a restage of the yard', async () => {
        const props = await litProps(PHANPY_TENT, phanpyModels());
        const lantern: PlacedItem = { instanceId: 'lantern-1', furnitureId: 'lantern_paper', x: 1, y: 1, rot: 0, layer: 'object' };
        await props.restage(facts(PHANPY_TENT, { ...EMPTY, placed: [lantern] }), DAY);
        props.stepFires(11, false);
        const smoke = column(props)!;
        expect(smoke.visible).toBe(true);
        expect(smoke.getWorldPosition(new THREE.Vector3()).distanceTo(flueOf(props.houseObject()!))).toBeLessThan(1e-6);
        props.dispose();
    });
});

describe('CampChimneySmoke', () => {
    it('builds one column per house model and height, and frees the old one when either changes', () => {
        const layer = new CampChimneySmoke();
        const parent = new THREE.Group().add(layer.mesh);
        const house = libraryModel(PHANPY, 'a');
        house.userData['model'] = PHANPY;
        parent.add(house);
        layer.step(house, 1, false);
        const first = layer.meshes[0] as THREE.Mesh;
        layer.step(house, 2, false);
        expect(layer.meshes[0]).toBe(first);
        house.scale.setScalar(0.9);
        layer.step(house, 3, false);
        expect(layer.meshes[0]).not.toBe(first);
        expect(first.parent).toBeNull();
        expect(layer.mesh.children).toHaveLength(1);
        expect(layer.drawCalls).toBe(1);
        layer.step(null, 4, false);
        expect(layer.drawCalls).toBe(0);
        layer.dispose();
        expect(layer.meshes).toEqual([]);
        expect(layer.mesh.parent).toBeNull();
    });
});
