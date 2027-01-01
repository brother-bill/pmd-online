import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import type { PlotFacts } from '../../services/camp-3d-walk.service';
import { CAMP_3D_LIGHTS } from '../../config/camp-3d-lights.config';
import { CAMP_3D } from '../../config/camp-3d.config';
import { CAMP_3D_PIECE_FLAMES, CAMP_3D_VFX, type CampPieceFlameRow } from '../../config/camp-3d-vfx.config';
import { furnitureLightFlicker } from '../../lib/furniture-light-3d';
import { FURNITURE_REGISTRY, getFurnitureDef } from '../../../../shared/config/furniture-registry';
import { graphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import { EXTERIOR_ID, type PlacedItem, type RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { campTestField, FLAT_YARD_ORIGIN } from '../../../../../testing/camp-3d-field';
import type { Home3dSheetLookup } from '../shared/home-3d-art';
import type { Home3dTextureSource } from '../shared/home-3d-piece-mesh';
import { Camp3dProps, type Camp3dModelSource } from './camp-3d-props';
import { campFlameAnchor, pieceFlameRow } from './camp-3d-piece-flames';
import { useFurnitureShapes } from '../../../../../testing/furniture-shapes';

useFurnitureShapes();

/**
 * Every placed fire burns in the 3D camp (2026-11-25), beside
 * `camp-3d-props.spec.ts` (another job holds that file): the campfire rows
 * as `CampFire`s, a small flame on every torch, lantern and candle in one
 * draw, and every flame standing on the wood or the wick that is drawn
 * (the owner's finding of 2026-11-24: the Forest's flame rose off its pit's
 * back rim, behind and beside the picture of the logs).
 */

const DAY = '2026-11-02';
let counter = 0;
function item(furnitureId: string, x: number, y: number): PlacedItem {
    return { instanceId: `${furnitureId}-${++counter}`, furnitureId, x, y, rot: 0, layer: 'object' };
}

function textures(): Home3dTextureSource {
    return {
        load: () => {
            const texture = new THREE.DataTexture(new Uint8Array(32 * 32 * 4).fill(255), 32, 32);
            texture.flipY = true;
            return Promise.resolve(texture);
        },
    };
}

const sheets: Home3dSheetLookup = () => undefined;

function facts(yard: RoomLayout, over: Partial<PlotFacts> = {}): PlotFacts {
    return {
        terrainId: 'forest',
        painting: { key: 'forest-below', image: null, w: 320, h: 320 },
        yardOrigin: FLAT_YARD_ORIGIN,
        yard,
        house: { structure: 'house', sheet: 'House_Plain', w: 96, h: 112, door: { x: 144, y: 136 } },
        sign: { x: 260, y: 150 },
        ...over,
    };
}

/** A model of one box, `w` × `h` × `d`, its base at its feet, as a fitted row's model stands. */
function boxModel(w: number, h: number, d: number): THREE.Group {
    const root = new THREE.Group();
    const geometry = new THREE.BoxGeometry(w, h, d);
    geometry.translate(0, h / 2, 0);
    root.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial()));
    return root;
}

function models(shipped: Record<string, () => THREE.Object3D>): Camp3dModelSource {
    return { load: async (id, placeholder) => shipped[id]?.() ?? placeholder };
}

const vfx = vi.fn(() => import('./camp-3d-vfx'));
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

/** Props lit at High with the effects chunk landed, stepped once. */
async function litProps(yard: RoomLayout, over: { dressing?: PlacedItem[]; models?: Camp3dModelSource } = {}): Promise<Camp3dProps> {
    const props = new Camp3dProps(facts(yard, { dressing: over.dressing }), campTestField(), textures(), {
        sheets, gardenDay: DAY, defs: getFurnitureDef, vfx, ...(over.models ? { models: over.models } : {}),
    });
    await settle();
    await props.settled();
    props.applyFireGraphics(graphicsPreset('high'));
    await props.fireVfxSettled();
    props.stepFires(12.5, false);
    return props;
}

/** The yard piece's picture standing in `props` (its card, pivoted on its feet). */
function picture(props: Camp3dProps, furnitureId: string): THREE.Mesh {
    let found: THREE.Mesh | null = null;
    props.group.traverse(object => {
        if (object instanceof THREE.Mesh && object.userData['furnitureId'] === furnitureId) found = object;
    });
    if (!found) throw new Error(`no picture for ${furnitureId}`);
    return found;
}

const flameNear = (props: Camp3dProps) =>
    (props.group.getObjectByName('camp-3d-fire-flames') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>).material.uniforms['uNear'].value as number;

const EMPTY: RoomLayout = { id: EXTERIOR_ID, w: 6, h: 6, placed: [] };
const dressing: PlacedItem = { instanceId: 'dressing:campfire', furnitureId: 'campfire', x: 4, y: 4, rot: 0, layer: 'object' };

describe('a fire\'s flame stands on the wood that is drawn (owner finding 2026-11-24)', () => {
    it('on the picture, at its pivot (where no camera turn moves it) a share up it, and in front of it', async () => {
        const props = await litProps(EMPTY, { dressing: [dressing] });
        const card = picture(props, 'campfire');
        const [at] = props.firePositions();
        const row = pieceFlameRow('campfire')!;
        const h = (card.geometry as THREE.PlaneGeometry).parameters.height;
        // The card turns about its feet: the flame's base is on that axis, the logs' height up it.
        expect(at.x).toBeCloseTo(card.position.x, 6);
        expect(at.z).toBeCloseTo(card.position.z, 6);
        expect(at.y).toBeCloseTo(card.position.y + row.picture * h, 6);
        expect(flameNear(props)).toBe(CAMP_3D_PIECE_FLAMES.pictureNear);
        // The bug: the slot's middle, half a cell BEHIND the card's front line, on the ground.
        const slot = campTestField().toWorld(FLAT_YARD_ORIGIN.x + (dressing.x + 0.5) * CELL_PX, FLAT_YARD_ORIGIN.y + (dressing.y + 0.5) * CELL_PX);
        expect(card.position.z - slot.z).toBeGreaterThan(0.1);
        // Turning the camera turns the card about the same axis and leaves the flame on it.
        for (const yaw of [-Math.PI / 4, 0, Math.PI / 4]) {
            props.faceView(yaw);
            props.stepFires(13, false);
            expect(props.firePositions()[0].toArray()).toEqual(at.toArray());
        }
        props.dispose();
    });

    it('projects onto the drawn logs from every camera stop, where the old anchor drifted off them', async () => {
        const props = await litProps(EMPTY, { dressing: [dressing] });
        const card = picture(props, 'campfire');
        const h = (card.geometry as THREE.PlaneGeometry).parameters.height;
        const logs = new THREE.Vector3();
        const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 100);
        const slot = campTestField().toWorld(FLAT_YARD_ORIGIN.x + (dressing.x + 0.5) * CELL_PX, FLAT_YARD_ORIGIN.y + (dressing.y + 0.5) * CELL_PX);
        const old = new THREE.Vector3(slot.x, slot.y + CAMP_3D_VFX.fire.baseLift, slot.z);
        let oldDrift = 0;
        for (const yaw of [-Math.PI / 4, -Math.PI / 8, 0, Math.PI / 8, Math.PI / 4]) {
            props.faceView(yaw);
            props.stepFires(14, false);
            // The camp's pitched orbit about the fire, at that azimuth.
            const pivot = card.position;
            camera.position.set(pivot.x + Math.sin(yaw) * 6, pivot.y + 5, pivot.z + Math.cos(yaw) * 6);
            camera.lookAt(pivot);
            camera.updateMatrixWorld();
            card.updateMatrixWorld();
            // The middle of the drawn wood: the card's own point, its share up the picture.
            logs.set(0, CAMP_3D_PIECE_FLAMES.rows.campfire.picture * h, 0).applyMatrix4(card.matrixWorld).project(camera);
            const flame = props.firePositions()[0].project(camera);
            expect(Math.hypot(flame.x - logs.x, flame.y - logs.y), `yaw ${yaw}`).toBeLessThan(1e-6);
            const before = old.clone().project(camera);
            oldDrift = Math.max(oldDrift, Math.hypot(before.x - logs.x, before.y - logs.y));
        }
        // The anchor this replaced stood off the logs: at this distance a campfire's middle tongue is about
        // 0.06 clip units across from its axis to its edge, and the old base stood over half of that aside.
        expect(oldDrift).toBeGreaterThan(0.03);
        props.dispose();
    });

    it('on a model, its middle at the row\'s lift of its height, with no nudge to the lens for a campfire row', async () => {
        const props = await litProps(EMPTY, { dressing: [dressing], models: models({ campfire: () => boxModel(0.8, 0.3, 0.8) }) });
        const model = props.group.getObjectByName('camp-3d-model:campfire')!;
        const box = new THREE.Box3().setFromObject(model);
        const row = pieceFlameRow('campfire')!;
        const [at] = props.firePositions();
        const centre = box.getCenter(new THREE.Vector3());
        expect(at.x).toBeCloseTo(centre.x + row.at[0] * (box.max.x - box.min.x), 6);
        expect(at.z).toBeCloseTo(centre.z + row.at[1] * (box.max.z - box.min.z), 6);
        expect(at.y).toBeCloseTo(box.min.y + row.lift * (box.max.y - box.min.y), 6);
        expect(flameNear(props)).toBe(0);
        props.dispose();
    });

    it('anchors a small flame by the same rule (`campFlameAnchor`)', () => {
        const row = pieceFlameRow('lantern_stone')!;
        const mesh = new THREE.Object3D();
        mesh.position.set(1, 2, 3);
        const out = new THREE.Vector3();
        expect(campFlameAnchor(row, { id: 'a', entry: { piece: { furnitureId: 'lantern_stone', w: 0.5, h: 0.6 } }, mesh, model: null, fire: null }, out)).toBe(row.near);
        expect(out.toArray()).toEqual([1, 2 + row.picture * 0.6, 3]);
        const parent = new THREE.Group();
        const model = boxModel(0.4, 1, 0.4);
        model.position.set(5, 0, 7);
        parent.add(model);
        // A lantern's model is solid: its flame stands on the front face and takes its row's nudge to the lens there too.
        expect(campFlameAnchor(row, { id: 'a', entry: { piece: { furnitureId: 'lantern_stone', w: 0.5, h: 0.6 } }, mesh, model, fire: null }, out)).toBe(row.near);
        expect(out.x).toBeCloseTo(5 + row.at[0] * 0.4, 6);
        expect(out.y).toBeCloseTo(row.lift, 6);
        expect(out.z).toBeCloseTo(7 + row.at[1] * 0.4, 6);
    });

    it('moves a flame drawn off the picture\'s middle along the card, however the card is turned', () => {
        const row = pieceFlameRow('festival_lantern_stand')!;
        expect(row.pictureAt).toBeLessThan(0);
        const mesh = new THREE.Object3D();
        mesh.position.set(1, 2, 3);
        const out = new THREE.Vector3();
        const stand = { id: 'a', entry: { piece: { furnitureId: 'festival_lantern_stand', w: 0.5, h: 0.8 } }, mesh, model: null, fire: null };
        campFlameAnchor(row, stand, out);
        expect(out.x).toBeCloseTo(1 + row.pictureAt! * 0.5, 6);
        expect(out.y).toBeCloseTo(2 + row.picture * 0.8, 6);
        expect(out.z).toBeCloseTo(3, 6);
        // Turned to a camera stop, the card's +x turns with it, and the flame keeps its share of the width off the pivot.
        mesh.rotation.y = 0.4;
        mesh.updateMatrix();
        campFlameAnchor(row, stand, out);
        expect(out.x).toBeCloseTo(1 + row.pictureAt! * 0.5 * Math.cos(0.4), 6);
        expect(out.z).toBeCloseTo(3 - row.pictureAt! * 0.5 * Math.sin(0.4), 6);
        expect(Math.hypot(out.x - 1, out.z - 3)).toBeCloseTo(Math.abs(row.pictureAt!) * 0.5, 6);
    });
});

describe('a lantern\'s flame stands on the front of its solid model (the lantern rows by eye, 2026-11-25)', () => {
    it('stands every lantern row on its front face, and the candle on its open wick', () => {
        for (const [id, row] of Object.entries(CAMP_3D_PIECE_FLAMES.rows) as [string, CampPieceFlameRow][]) {
            if (row.kind !== 'lantern') continue;
            if (id === 'candle') expect(row.at[1], id).toBe(0);
            else expect(row.at[1], id).toBeGreaterThanOrEqual(0.3);
            expect(row.at[1], id).toBeLessThanOrEqual(0.5);
        }
    });
});

describe('a small flame on a picture stands only as near the lens as it needs (the fire follow-up, 2026-11-25)', () => {
    it('gives every lantern and the candle its own flame height, under the campfire\'s, and enough to clear the card at the camera\'s pitch', () => {
        // The flame card leans back by the camera's elevation: its tip stands height x sin(elevation) behind its base.
        const elevation = Math.PI / 2 - CAMP_3D.camera.pitch;
        for (const [id, row] of Object.entries(CAMP_3D_PIECE_FLAMES.rows) as [string, CampPieceFlameRow][]) {
            if (row.kind !== 'lantern') continue;
            expect(row.near, id).toBe(row.size);
            expect(row.near!, id).toBeLessThan(CAMP_3D_PIECE_FLAMES.pictureNear);
            expect(row.near!, id).toBeGreaterThan(row.size * Math.sin(elevation));
        }
    });
});

describe('every placed fire burns (2026-11-25)', () => {
    it('names a flame for every flickering outdoor row with a wick, a torch head or a fire bed, and none for the spooky ones', () => {
        const flickering = Object.values(FURNITURE_REGISTRY).filter(def => def.emissive?.flicker === true).map(def => def.id);
        for (const id of Object.keys(CAMP_3D_PIECE_FLAMES.rows)) expect(flickering, id).toContain(id);
        expect(Object.keys(CAMP_3D_PIECE_FLAMES.rows).sort()).toEqual([
            'beach_tiki_torch', 'campfire', 'campfire_set', 'candle', 'explorer_campfire_set', 'festival_lantern_stand',
            'guild_lantern', 'iron_lantern', 'lantern_paper', 'lantern_stone',
        ]);
        for (const id of ['spooky_cauldron', 'spooky_ghost_lamp', 'fireplace']) expect(pieceFlameRow(id), id).toBeNull();
        // The campfire kind is exactly what burns as a `CampFire` (its own light, the pool's skipped).
        const campfires = Object.entries(CAMP_3D_PIECE_FLAMES.rows).filter(([, row]) => row.kind === 'campfire').map(([id]) => id);
        expect([...CAMP_3D_LIGHTS.campFirePieces].sort()).toEqual(campfires.sort());
        expect(pieceFlameRow('toString')).toBeNull();
    });

    it('burns a placed campfire and a stone campfire as campfires, each with its own light and flame', async () => {
        const yard: RoomLayout = { ...EMPTY, placed: [item('campfire', 0, 0), item('campfire_set', 3, 0)] };
        const props = await litProps(yard);
        expect(props.counts().fires).toBe(2);
        // Two fires, three draws each (flame, embers, smoke) and a glow; no small flame.
        expect(props.fireDrawCalls()).toBe(2 * (1 + CAMP_3D_VFX.drawBudget.full.main));
        expect(props.group.getObjectByName('camp-3d-piece-flames')!.visible).toBe(false);
        // No pool light for either: the fire's own light is theirs.
        expect(props.lampSources().every(source => source.fire)).toBe(true);
        props.dispose();
    });

    it('stands a small flame on each torch, lantern and candle in ONE draw, none on a spooky lamp, and asks for the chunk with no fire standing', async () => {
        vfx.mockClear();
        const yard: RoomLayout = {
            ...EMPTY,
            placed: [item('beach_tiki_torch', 0, 0), item('lantern_stone', 2, 0), item('iron_lantern', 4, 0), item('spooky_ghost_lamp', 0, 3)],
        };
        const props = await litProps(yard);
        expect(vfx).toHaveBeenCalledTimes(1);
        expect(props.counts().fires).toBe(0);
        const flames = props.group.getObjectByName('camp-3d-piece-flames') as THREE.Mesh<THREE.InstancedBufferGeometry>;
        expect(flames.visible).toBe(true);
        expect(flames.geometry.instanceCount).toBe(3);
        expect(props.fireDrawCalls()).toBe(CAMP_3D_VFX.drawBudget.pieceFlames.full.main);
        expect(flames.castShadow).toBe(false);
        expect(props.fireMeshes()).toContain(flames);
        // Low and the software row: none (their glow stands in).
        props.applyFireGraphics(graphicsPreset('low'));
        expect(flames.visible).toBe(false);
        expect(props.fireDrawCalls()).toBe(CAMP_3D_VFX.drawBudget.pieceFlames.light.main);
        props.applyFireGraphics(graphicsPreset('software'));
        expect(flames.visible).toBe(false);
        props.dispose();
    });

    it('breathes each small flame in step with its lamp\'s pool light, and holds it still under reduced motion', async () => {
        const lantern = item('lantern_stone', 2, 2);
        const props = await litProps({ ...EMPTY, placed: [lantern] });
        const flames = props.group.getObjectByName('camp-3d-piece-flames') as THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
        const level = () => flames.geometry.getAttribute('iLevel').getX(0);
        const light = props.lampSources()[0].light;
        for (const seconds of [3.2, 7.77, 41.05]) {
            props.stepFires(seconds, false);
            // The pool light's own flicker, on the same seed and clock (`Camp3dLights.step`'s nowMs).
            expect(level()).toBeCloseTo(furnitureLightFlicker(light, lantern.instanceId, seconds * 1000, false), 6);
            expect(flames.material.uniforms['uTime'].value).toBe(seconds);
        }
        props.stepFires(0, true);
        expect(level()).toBe(1);
        expect(flames.material.uniforms['uTime'].value).toBe(0);
        props.dispose();
    });

    it('follows the yard: a lantern placed and taken away adds and drops its flame', async () => {
        const props = await litProps(EMPTY);
        const lantern = item('lantern_paper', 1, 1);
        await props.restage(facts({ ...EMPTY, placed: [lantern] }), DAY);
        await props.fireVfxSettled();
        props.stepFires(1, false);
        const flames = props.group.getObjectByName('camp-3d-piece-flames') as THREE.Mesh<THREE.InstancedBufferGeometry>;
        expect(flames.geometry.instanceCount).toBe(1);
        await props.restage(facts(EMPTY), DAY);
        props.stepFires(2, false);
        expect(flames.geometry.instanceCount).toBe(0);
        expect(flames.visible).toBe(false);
        props.dispose();
    });
});

describe('a cluster of placed fires stays warm at night (the fire follow-up, 2026-11-25)', () => {
    /** Each burning fire's point light, in the yard's order. */
    const fireLights = (props: Camp3dProps) => {
        const lights: THREE.PointLight[] = [];
        props.group.traverse(object => {
            if (object instanceof THREE.PointLight && object.parent?.name === 'camp-3d-fire') lights.push(object);
        });
        return lights;
    };
    const night = CAMP_3D_VFX.fire.light.intensity * CAMP_3D_VFX.fire.timeFactor.night * 0.9;

    it('holds four campfires packed by the leader to the cap, and leaves two far apart as they were', async () => {
        const packed: RoomLayout = { ...EMPTY, placed: [item('campfire', 0, 0), item('campfire', 1, 0), item('campfire', 0, 1), item('campfire', 1, 1)] };
        const apart: RoomLayout = { ...EMPTY, placed: [item('campfire', 0, 0), item('campfire', 5, 5)] };
        for (const [yard, crowded] of [[packed, true], [apart, false]] as const) {
            const props = await litProps(yard);
            props.setFireTime('night');
            // Reduced motion: the flicker held at 0.9, so the light is the factor alone.
            props.stepFires(20, true);
            const lights = fireLights(props);
            expect(lights).toHaveLength(yard.placed.length);
            for (const light of lights) {
                if (crowded) expect(light.intensity).toBeLessThan(night * 0.75);
                else expect(light.intensity).toBeCloseTo(night, 9);
            }
            // By day the packed four burn as they did.
            props.setFireTime('day');
            props.stepFires(21, true);
            for (const light of fireLights(props)) expect(light.intensity).toBeCloseTo(CAMP_3D_VFX.fire.light.intensity * CAMP_3D_VFX.fire.timeFactor.day * 0.9, 9);
            props.dispose();
        }
    });
});
