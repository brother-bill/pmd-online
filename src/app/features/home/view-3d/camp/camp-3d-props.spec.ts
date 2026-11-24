import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import type { PlotFacts } from '../../services/camp-3d-walk.service';
import { CAMP_3D } from '../../config/camp-3d.config';
import { CAMP_3D_VFX } from '../../config/camp-3d-vfx.config';
import { graphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import { PLOT_SIGN_ART } from '../../config/friend-plots';
import { FURNITURE_REGISTRY, getFurnitureDef, type FurnitureDef } from '../../../../shared/config/furniture-registry';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { flowerLook, plantedFlower, type FlowerState } from '../../../../shared/lib/garden/garden';
import { EXTERIOR_ID, type PlacedItem, type RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { ObjectFrameType } from '../../../../shared/types/dungeon-object-types';
import { campTestField, FLAT_VALUE, FLAT_YARD_ORIGIN } from '../../../../../testing/camp-3d-field';
import type { Home3dArt, Home3dSheetLookup } from '../home/home-3d-art';
import { home3dPieces, HOME_3D_WORLD_PER_PX, type Home3dDefLookup } from '../home/home-3d-layout';
import type { Home3dTextureSource } from '../home/home-3d-room';
import { getItemDef } from '../../../../shared/config/item-registry';
import { asCrop, initialFlowerState } from '../../../../shared/lib/garden/garden';
import {
    Camp3dProps,
    camp3dHouseUpright,
    camp3dLotSignId,
    camp3dSignCard,
    camp3dStandLotSignModel,
    camp3dYardPieces,
    type Camp3dModelSource,
} from './camp-3d-props';
import { CAMP_3D_LOT_SIGN_MODEL, WARES_STALL_MODEL, camp3dPieceModelId } from '../../lib/camp-model-ids';
import { FURNITURE_3D_FIT } from '../../lib/furniture-3d-fit';
import { MODEL_REGISTRY } from '../../../../shared/config/model-registry';
import { PmdModelLibrary, type ModelParser } from '../../../../shared/lib/three/pmd-model-library';
import { PMD_BILLBOARD_DEPTH_NUDGE, PmdBillboard } from '../../../../shared/lib/three/pmd-billboard';

/**
 * What stands on the camp (ticket #3303): the yard's pieces moved from the
 * yard grid onto the camp's flat square, the house on its door, the sign as
 * a card, and every contact shadow as one instanced draw.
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
const wallDef = Object.values(FURNITURE_REGISTRY).find(def => def.layer === 'wall' && !def.placeholder)!;
const defs: Home3dDefLookup = id => (id === CARD.id ? CARD : getFurnitureDef(id));

const DAY = '2026-11-02';
let counter = 0;
function item(furnitureId: string, x: number, y: number): PlacedItem {
    return { instanceId: `${furnitureId}-${++counter}`, furnitureId, x, y, rot: 0, layer: defs(furnitureId)!.layer };
}

const card = item(CARD.id, 1, 1);
const table = item('table', 3, 1);
// A bought bed is planted in bloom; this one is a sprout, so its look shrinks it.
const planted = plantedFlower(item('flowers_town_1', 1, 3), DAY);
const flower: PlacedItem = { ...planted, state: { ...(planted.state as FlowerState), stage: 'sprout' } };
const YARD: RoomLayout = { id: EXTERIOR_ID, w: 6, h: 6, placed: [card, table, flower] };

const flatHeight = (FLAT_VALUE * CAMP_3D.heightWorld) / 255;

function textures(failing: (art: Home3dArt) => boolean = () => false): Home3dTextureSource & { loads: Home3dArt[] } {
    const loads: Home3dArt[] = [];
    return {
        loads,
        load: art => {
            loads.push(art);
            const texture = new THREE.DataTexture(new Uint8Array(32 * 32 * 4).fill(255), 32, 32);
            texture.flipY = true;
            return failing(art) ? Promise.reject(new Error('404')) : Promise.resolve(texture);
        },
    };
}

const sheets: Home3dSheetLookup = key => (key === 'House_Plain' ? { image: 'House_Plain.png', frame_width: 96, frame_height: 112, rows: 1 } : undefined);

function facts(over: Partial<PlotFacts> = {}): PlotFacts {
    return {
        terrainId: 'forest',
        painting: { key: 'forest-below', image: null, w: 320, h: 320 },
        yardOrigin: FLAT_YARD_ORIGIN,
        yard: YARD,
        house: { structure: 'house', sheet: 'House_Plain', w: 96, h: 112, door: { x: 144, y: 136 } },
        // On the ramp, east of the flat square.
        sign: { x: 260, y: 150 },
        ...over,
    };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

describe('camp3dYardPieces', () => {
    it('lays every piece on the flat yard square, moved from the yard grid by the yard\'s origin', () => {
        const field = campTestField();
        const pieces = camp3dYardPieces(YARD, FLAT_YARD_ORIGIN, field, { gardenDay: DAY, defs });
        const local = home3dPieces(YARD, defs);
        expect(pieces.map(entry => entry.piece.instanceId)).toEqual(local.map(piece => piece.instanceId));
        const dx = (FLAT_YARD_ORIGIN.x + (YARD.w * CELL_PX) / 2) * field.worldPerPx;
        const dz = (FLAT_YARD_ORIGIN.y + (YARD.h * CELL_PX) / 2) * field.worldPerPx;
        for (const [index, { piece, ground }] of pieces.entries()) {
            // The ground under every piece is the flat square's, wherever it stands.
            expect(ground).toBeCloseTo(flatHeight, 12);
            expect(piece.x).toBeCloseTo(local[index].x + dx, 12);
            if (piece.kind !== 'floor') {
                expect(piece.z).toBeCloseTo(local[index].z + dz, 12);
                expect(piece.y).toBeCloseTo(ground + local[index].y, 12);
            }
        }
        // The card's feet: its cell's centre column, on the camp painting's px.
        const cardPiece = pieces.find(entry => entry.piece.instanceId === card.instanceId)!.piece;
        expect(cardPiece.x).toBeCloseTo((FLAT_YARD_ORIGIN.x + (card.x + 0.5) * CELL_PX) * field.worldPerPx, 12);
        // The box stands on the ground itself.
        const box = pieces.find(entry => entry.piece.instanceId === table.instanceId)!.piece;
        expect(box.kind).toBe('box');
        expect(box.y).toBeCloseTo(flatHeight, 12);
    });

    it('moves the contact shadows with their pieces', () => {
        const field = campTestField();
        const local = home3dPieces(YARD, defs).find(piece => piece.instanceId === card.instanceId)!;
        const moved = camp3dYardPieces(YARD, FLAT_YARD_ORIGIN, field, { defs }).find(entry => entry.piece.instanceId === card.instanceId)!.piece;
        if (local.kind !== 'card' || moved.kind !== 'card') throw new Error('the fixture card draws as a card');
        expect(local.shadow).not.toBeNull();
        expect(moved.shadow!.x - local.shadow!.x).toBeCloseTo(moved.x - local.x, 12);
        expect(moved.shadow!.z - local.shadow!.z).toBeCloseTo(moved.z - local.z, 12);
        expect([moved.shadow!.w, moved.shadow!.d]).toEqual([local.shadow!.w, local.shadow!.d]);
    });

    it('sizes a flower bed by flowerLook, holding its front edge where the bed is planted', () => {
        const field = campTestField();
        const look = flowerLook(flower, DAY)!;
        expect(look.scale).toBeLessThan(1);
        const local = home3dPieces(YARD, defs).find(piece => piece.instanceId === flower.instanceId)!;
        const entry = camp3dYardPieces(YARD, FLAT_YARD_ORIGIN, field, { gardenDay: DAY, defs }).find(each => each.piece.instanceId === flower.instanceId)!;
        expect(local.kind).toBe('floor');
        expect(entry.flower).toEqual(look);
        expect(entry.piece.w).toBeCloseTo(local.w * look.scale, 12);
        expect(entry.piece.h).toBeCloseTo(local.h * look.scale, 12);
        const dz = (FLAT_YARD_ORIGIN.y + (YARD.h * CELL_PX) / 2) * field.worldPerPx;
        // Front edge (centre + half depth) unmoved; the lift over the ground unscaled.
        expect(entry.piece.z + entry.piece.h / 2).toBeCloseTo(local.z + dz + local.h / 2, 12);
        expect(entry.piece.y).toBeCloseTo(flatHeight + local.y, 12);
    });

    it('drops wall decals: a yard has no wall', () => {
        const wall = item(wallDef.id, 2, 0);
        const yard = { ...YARD, placed: [...YARD.placed, wall] };
        expect(home3dPieces(yard, defs).some(piece => piece.instanceId === wall.instanceId)).toBe(true);
        const ids = camp3dYardPieces(yard, FLAT_YARD_ORIGIN, campTestField(), { defs }).map(entry => entry.piece.instanceId);
        expect(ids).not.toContain(wall.instanceId);
    });
});

describe('the house and the sign on the camp', () => {
    it('stands the house on its door at the ground\'s height there', () => {
        const field = campTestField();
        const at = camp3dHouseUpright({ w: 96, h: 112, door: { x: 250, y: 150 } }, field);
        expect(at.y).toBeCloseTo(field.heightAt(250, 150), 12);
        expect(at.y).toBeGreaterThan(flatHeight);
        expect([at.x, at.z]).toEqual([250 * field.worldPerPx, 150 * field.worldPerPx]);
        expect([at.w, at.h]).toEqual([96 * HOME_3D_WORLD_PER_PX, 112 * HOME_3D_WORLD_PER_PX]);
    });

    it('moves the facade so a doorway drawn right of the middle stands on the door', () => {
        const field = campTestField();
        const at = camp3dHouseUpright({ w: 112, h: 112, door: { x: 250, y: 150 }, doorX: 67 }, field);
        // Its middle 11px left of the door; its height still the door's.
        expect(at.x).toBeCloseTo((250 - 11) * field.worldPerPx, 12);
        expect(at.z).toBe(150 * field.worldPerPx);
        expect(at.y).toBeCloseTo(field.heightAt(250, 150), 12);
    });

    it('makes the sign a card cut at the art\'s feet row, its bottom edge on the ground', () => {
        const field = campTestField();
        const sign = camp3dSignCard({ x: 260, y: 150 }, field);
        expect(sign.kind).toBe('card');
        expect(sign.y).toBeCloseTo(field.heightAt(260, 150), 12);
        expect(sign.h).toBeCloseTo(PLOT_SIGN_ART.feetRow * HOME_3D_WORLD_PER_PX, 12);
        expect(sign.w).toBeCloseTo(PLOT_SIGN_ART.w * HOME_3D_WORLD_PER_PX, 12);
    });
});

describe('Camp3dProps', () => {
    it('lights the road sign and the pickup cards by the scene (owner 2026-11-05: the sign glowed at night)', async () => {
        const props = new Camp3dProps(facts(), campTestField(), textures(), { sheets, gardenDay: DAY, defs });
        props.syncPickups(PICKUPS);
        await settle();
        const sign = props.group.getObjectByName('camp-3d-sign') as THREE.Mesh;
        expect(sign.material).toBeInstanceOf(THREE.MeshLambertMaterial);
        expect((sign.material as THREE.MeshLambertMaterial).toneMapped).toBe(true);
        expect((sign.material as THREE.MeshLambertMaterial).emissive.getHex()).toBe(0x000000);
        // Its normals lean up (lit by the sky as the ground is), still on its facing side.
        const normal = new THREE.Vector3().fromBufferAttribute(sign.geometry.getAttribute('normal') as THREE.BufferAttribute, 0);
        expect(normal.length()).toBeCloseTo(1, 6);
        expect(normal.y).toBeGreaterThan(0.5);
        expect(normal.z).toBeGreaterThan(0);
        const pickups = props.cardMeshes().filter(mesh => mesh.userData['pickup']);
        expect(pickups).toHaveLength(2);
        for (const pickup of pickups) expect(pickup.material).toBeInstanceOf(THREE.MeshLambertMaterial);
        props.dispose();
    });

    it('lights every yard piece by the scene, as the sign and the models are (owner 2026-11-10: the wood stack stayed lit all night)', async () => {
        const logs = item('logs_stacked', 4, 3);
        const props = new Camp3dProps(facts({ yard: { ...YARD, placed: [...YARD.placed, logs] } }), campTestField(), textures(), { sheets, gardenDay: DAY, defs });
        await settle();
        const pieces = props.pieceMeshes();
        expect(pieces.map(mesh => mesh.userData['instanceId'])).toContain(logs.instanceId);
        for (const mesh of pieces) {
            const material = mesh.material as THREE.MeshLambertMaterial;
            expect(material, String(mesh.userData['instanceId'])).toBeInstanceOf(THREE.MeshLambertMaterial);
            expect(material.toneMapped).toBe(true);
            expect(material.emissive.getHex()).toBe(0x000000);
        }
        expect(props.counts().unlitPieces).toBe(0);
        const normalOf = (mesh: THREE.Mesh) => new THREE.Vector3().fromBufferAttribute(mesh.geometry.getAttribute('normal') as THREE.BufferAttribute, 0);
        // A standing card leans its normal up as the sign does; the box, its picture in, faces every normal up as the ground does.
        const cardMesh = pieces.find(mesh => mesh.userData['instanceId'] === card.instanceId)!;
        expect(normalOf(cardMesh).y).toBeGreaterThan(0.5);
        expect(normalOf(cardMesh).z).toBeGreaterThan(0);
        const box = pieces.find(mesh => mesh.userData['instanceId'] === table.instanceId)!;
        const boxNormals = box.geometry.getAttribute('normal');
        expect(boxNormals.count).toBe(box.geometry.getAttribute('position').count);
        for (let i = 0; i < boxNormals.count; i++) expect([boxNormals.getX(i), boxNormals.getY(i), boxNormals.getZ(i)]).toEqual([0, 1, 0]);
        props.dispose();
    });

    it('draws one mesh a piece, the house, the sign, and every contact shadow as ONE instanced mesh', async () => {
        const props = new Camp3dProps(facts(), campTestField(), textures(), { sheets, gardenDay: DAY, defs });
        await settle();
        const counts = props.counts();
        expect(counts.pieces).toBe(3);
        expect(counts.house).toBe(true);
        expect(counts.sign).toBe(true);
        const shadows = props.group.getObjectByName('camp-3d-shadows') as THREE.InstancedMesh;
        expect(shadows).toBeInstanceOf(THREE.InstancedMesh);
        // The card and the box cast one, and the sign stands on one; the flower bed does not.
        expect(counts.shadows).toBe(3);
        expect(shadows.count).toBe(3);
        // The yard's two just over the flat square (an instance matrix is Float32).
        const blobs = props.blobs();
        for (const blob of blobs.slice(0, 2)) expect(blob.y).toBeCloseTo(flatHeight + CAMP_3D.view.shadowLift, 6);
        // Soft: an alpha map's falloff, never a hard disc, and never casting or hiding the ground beside it.
        const material = shadows.material as THREE.MeshBasicMaterial;
        expect(material.alphaMap).toBeInstanceOf(THREE.DataTexture);
        expect([material.transparent, material.depthWrite, shadows.castShadow]).toEqual([true, false, false]);
        props.dispose();
    });

    it("says what a walk's click hits first (owner 2026-11-21): the house as its door, the sign as its foot, a yard piece by id, else nothing", async () => {
        const props = new Camp3dProps(facts(), campTestField(), textures(), { sheets, gardenDay: DAY, defs });
        await settle();
        props.group.updateMatrixWorld(true);
        const ray = new THREE.Raycaster();
        const centre = (object: THREE.Object3D) => new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3());
        /** A ray from `lens` world units off `target`, aimed at it. */
        const aim = (target: THREE.Vector3, lens: THREE.Vector3Like) => {
            ray.set(target.clone().add(lens), new THREE.Vector3().copy(lens).negate().normalize());
            return props.walkHit(ray);
        };
        const fromFront = { x: 0, y: 0, z: 6 };
        const fromAbove = { x: 0, y: 6, z: 0.01 };

        // The house, wherever on its face: the walk goes to its door, the plot's own anchor.
        const house = centre(props.group.getObjectByName('camp-3d-house')!);
        expect(aim(house, fromFront)).toEqual({ point: { x: 144, y: 136 }, piece: null });
        expect(aim(house.clone().add(new THREE.Vector3(0.6, 0.8, 0)), fromFront)).toEqual({ point: { x: 144, y: 136 }, piece: null });
        // The sign: its foot.
        expect(aim(centre(props.group.getObjectByName('camp-3d-sign')!), fromFront)).toEqual({ point: { x: 260, y: 150 }, piece: null });
        // A yard piece: its id, and the point hit, in plot px.
        const tableMesh = props.pieceMeshes().find(mesh => mesh.userData['instanceId'] === table.instanceId)!;
        const top = centre(tableMesh);
        const hit = aim(top, fromAbove)!;
        expect(hit.piece).toBe(table.instanceId);
        expect(hit.point.x).toBeCloseTo(top.x / CAMP_3D.worldPerPx, 0);
        expect(hit.point.y).toBeCloseTo(top.z / CAMP_3D.worldPerPx, 0);
        // Bare ground (the far corner of the camp) is not the props': the scene puts it on the ground.
        expect(aim(new THREE.Vector3(10 * CAMP_3D.worldPerPx, flatHeight, 10 * CAMP_3D.worldPerPx), fromAbove)).toBeNull();
        props.dispose();
        expect(props.walkHit(ray)).toBeNull();
    });

    it('tints a flower by its look, and stands the house where its door is', async () => {
        const field = campTestField();
        const props = new Camp3dProps(facts(), field, textures(), { sheets, gardenDay: DAY, defs });
        await settle();
        const bed = props.pieceMeshes().find(mesh => mesh.userData['instanceId'] === flower.instanceId)!;
        expect((bed.material as THREE.MeshLambertMaterial).color.getHex()).toBe(new THREE.Color(flowerLook(flower, DAY)!.tint).getHex());
        expect(bed.userData['flower']).toBe(flowerLook(flower, DAY)!.stage);
        const house = props.group.getObjectByName('camp-3d-house') as THREE.Mesh;
        expect(house.visible).toBe(true);
        expect(house.position.y).toBeCloseTo(field.heightAt(144, 136), 12);
        props.dispose();
    });

    it('keeps the contact shadows at every tier: fainter under the sun\'s shadow map, whole without one', () => {
        const props = new Camp3dProps(facts(), campTestField(), textures(), { sheets, defs });
        const shadows = props.group.getObjectByName('camp-3d-shadows') as THREE.InstancedMesh;
        const opacity = () => (shadows.material as THREE.MeshBasicMaterial).opacity;
        props.setShadowMapped(true);
        expect(shadows.visible).toBe(true);
        expect(opacity()).toBeCloseTo(HOME_3D.shadowAlpha * HOME_3D.contactShadow.underShadowMap, 12);
        props.setShadowMapped(false);
        expect(shadows.visible).toBe(true);
        expect(opacity()).toBeCloseTo(HOME_3D.shadowAlpha, 12);
        props.dispose();
    });

    it('turns the card pieces and the sign to the view plane, never the box or the house', () => {
        const props = new Camp3dProps(facts(), campTestField(), textures(), { sheets, defs });
        props.faceView(0.4);
        const sign = props.group.getObjectByName('camp-3d-sign')!;
        const cardMesh = props.pieceMeshes().find(mesh => mesh.userData['instanceId'] === card.instanceId)!;
        const box = props.pieceMeshes().find(mesh => mesh.userData['instanceId'] === table.instanceId)!;
        expect(sign.rotation.y).toBe(0.4);
        expect(cardMesh.rotation.y).toBe(0.4);
        expect(box.rotation.y).toBe(0);
        expect(props.group.getObjectByName('camp-3d-house')!.rotation.y).toBe(0);
        props.dispose();
    });

    it('draws no house without art, no sign without a point, and no shadows without a yard', () => {
        const props = new Camp3dProps(facts({ yard: null, sign: null, house: { structure: 'house', sheet: 'Missing', w: 96, h: 112, door: { x: 144, y: 136 } } }),
            campTestField(), textures(), { sheets, defs });
        expect(props.counts()).toEqual({ pieces: 0, shadows: 0, house: false, sign: false, signLit: false, lotSigns: 0, unlitPieces: 0, houseHeld: false, pickups: 0, models: 0, modelMeshes: 0, fires: 0 });
        props.dispose();
    });

    describe('the friend-plot slot signs (doc 76 P4)', () => {
        const LOT_SIGNS = [
            { slot: 0, x: 60, y: 200, label: 'For sale: plot 1' },
            { slot: 1, x: 100, y: 200, label: null },
            { slot: 2, x: 140, y: 200, label: 'Team Ember' },
        ];
        const lotSign = (props: Camp3dProps, slot: number) => props.group.getObjectByName(camp3dLotSignId(slot)) as THREE.Mesh | undefined;

        it('stands each slot the 2D road stood as the road sign\'s card, lit, on its point, with a blob', async () => {
            const field = campTestField();
            const props = new Camp3dProps(facts({ lotSigns: LOT_SIGNS }), field, textures(), { sheets, gardenDay: DAY, defs });
            await settle();
            // Slot 1 is placed but not standing yet.
            expect(props.standingLotSigns()).toEqual([0, 2]);
            expect(lotSign(props, 1)).toBeUndefined();
            expect(props.counts()).toMatchObject({ sign: true, lotSigns: 2, shadows: 5 });
            const mesh = lotSign(props, 2)!;
            const card = camp3dSignCard(LOT_SIGNS[2], field, camp3dLotSignId(2));
            expect([mesh.position.x, mesh.position.y, mesh.position.z]).toEqual([card.x, card.y, card.z]);
            expect(card.h).toBeCloseTo(PLOT_SIGN_ART.feetRow * HOME_3D_WORLD_PER_PX, 12);
            // The road sign's look: lit by the scene, its normals leaning up.
            const material = mesh.material as THREE.MeshLambertMaterial;
            expect(material).toBeInstanceOf(THREE.MeshLambertMaterial);
            expect(material.emissive.getHex()).toBe(0x000000);
            const normal = new THREE.Vector3().fromBufferAttribute(mesh.geometry.getAttribute('normal') as THREE.BufferAttribute, 0);
            expect(normal.y).toBeGreaterThan(0.5);
            // A blob on its feet, as the road sign stands on one.
            expect(props.blobs().some(blob => Math.abs(blob.x - card.x) < 1e-6 && Math.abs(blob.z - card.z) < 1e-6)).toBe(true);
            // Turned to the view with the other cards.
            props.faceView(0.7);
            expect(mesh.rotation.y).toBe(0.7);
            props.dispose();
        });

        it('stands a slot the road stood later and takes down one it stopped showing, its blob with it', async () => {
            const props = new Camp3dProps(facts({ lotSigns: LOT_SIGNS }), campTestField(), textures(), { sheets, gardenDay: DAY, defs });
            await settle();
            props.syncLotSigns([0, 1, 2]);
            expect(props.standingLotSigns()).toEqual([0, 1, 2]);
            expect(props.counts().shadows).toBe(6);
            props.syncLotSigns([1]);
            expect(props.standingLotSigns()).toEqual([1]);
            expect(lotSign(props, 0)).toBeUndefined();
            expect(props.counts().shadows).toBe(4);
            // A slot the facts never placed has no card to stand.
            props.syncLotSigns([1, 7]);
            expect(props.standingLotSigns()).toEqual([1]);
            props.dispose();
        });

        it('frees a slot sign taken down as well as one standing', async () => {
            const props = new Camp3dProps(facts({ lotSigns: LOT_SIGNS }), campTestField(), textures(), { sheets, gardenDay: DAY, defs });
            await settle();
            const down = lotSign(props, 0)!;
            const up = lotSign(props, 2)!;
            props.syncLotSigns([2]);
            const freed = [down, up].map(mesh => vi.spyOn(mesh.geometry, 'dispose'));
            props.dispose();
            for (const spy of freed) expect(spy).toHaveBeenCalledOnce();
            // Disposed props stand nothing more.
            props.syncLotSigns([0, 2]);
            expect(isUnder(down, props.group)).toBe(false);
        });

        it('stands none without slots in the facts', () => {
            const props = new Camp3dProps(facts(), campTestField(), textures(), { sheets, defs });
            props.syncLotSigns([0, 1, 2]);
            expect(props.counts().lotSigns).toBe(0);
            props.dispose();
        });

        describe('as the crossroads sign model', () => {
            // The slots alone: the road sign stands as the same model, and has its own spec below.
            /** Every slot sign's model standing under the props' group, by slot. */
            const signModels = (props: Camp3dProps) => new Map(props.modelObjects()
                .filter(model => model.userData['model'] === CAMP_3D_LOT_SIGN_MODEL && isUnder(model, props.group))
                .map(model => [model.userData['lotSign'] as number, model]));

            it('is a shipped slot in the model registry', () => {
                expect(MODEL_REGISTRY[CAMP_3D_LOT_SIGN_MODEL]?.status).toBe('shipped');
            });

            it('stands each slot as the model, feet on the sign\'s point, as tall as the card, and draws no card', async () => {
                const field = campTestField();
                const models = modelSource({ [CAMP_3D_LOT_SIGN_MODEL]: () => fakeModel(2) });
                const props = new Camp3dProps(facts({ lotSigns: LOT_SIGNS, sign: null }), field, textures(), { sheets, gardenDay: DAY, defs, models });
                await props.settled();
                expect(models.asked.filter(id => id === CAMP_3D_LOT_SIGN_MODEL)).toHaveLength(3);
                // No card for any slot, standing or not: the model took its place.
                for (const slot of [0, 1, 2]) expect(lotSign(props, slot)).toBeUndefined();
                expect(props.standingLotSigns()).toEqual([0, 2]);
                const standing = signModels(props);
                expect([...standing.keys()].sort()).toEqual([0, 2]);
                for (const [slot, model] of standing) {
                    const card = camp3dSignCard(LOT_SIGNS[slot], field, camp3dLotSignId(slot));
                    const box = new THREE.Box3().setFromObject(model);
                    expect(box.max.y - box.min.y).toBeCloseTo(card.h, 9);
                    expect(box.min.y).toBeCloseTo(card.y, 9);
                    const center = box.getCenter(new THREE.Vector3());
                    expect(center.x).toBeCloseTo(card.x, 9);
                    expect(center.z).toBeCloseTo(card.z, 9);
                    model.traverse(child => {
                        if ((child as THREE.Mesh).isMesh) expect([child.castShadow, child.receiveShadow]).toEqual([true, true]);
                    });
                    // Its contact shadow stays on its feet.
                    expect(props.blobs().some(blob => Math.abs(blob.x - card.x) < 1e-6 && Math.abs(blob.z - card.z) < 1e-6)).toBe(true);
                }
                // The two standing models are drawn; the third waits on its post.
                expect(props.counts()).toMatchObject({ lotSigns: 2, models: 2, modelMeshes: 4, shadows: 4 });
                // A model faces the camp's front and never turns to the view as a card does.
                const turned = standing.get(0)!.rotation.y;
                props.faceView(0.7);
                expect(standing.get(0)!.rotation.y).toBe(turned);
                props.dispose();
            });

            it('loads one file for every slot through the model library, each sign a clone of it', async () => {
                const fetch = vi.fn(async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(8) }) as Response);
                const geometry = new THREE.BoxGeometry(0.4, 1, 0.2);
                const material = new THREE.MeshStandardMaterial();
                const parser: ModelParser = {
                    parse: vi.fn(async () => {
                        const scene = new THREE.Group();
                        scene.add(new THREE.Mesh(geometry, material));
                        return scene;
                    }),
                    dispose: vi.fn(),
                };
                const library = new PmdModelLibrary({
                    resolveUrl: relative => `https://cdn.test/${relative}`,
                    fetch: fetch as unknown as typeof globalThis.fetch,
                    createParser: async () => parser,
                    misses: new Set(),
                    tier: graphicsPreset('medium').modelTier,
                });
                // Nothing else on the camp asks for a model.
                const signsOnly = facts({ lotSigns: LOT_SIGNS, yard: null, house: null, sign: null });
                const props = new Camp3dProps(signsOnly, campTestField(), textures(), { sheets, gardenDay: DAY, defs, models: library });
                await props.settled();
                expect(parser.parse).toHaveBeenCalledOnce();
                const gets = fetch.mock.calls.filter(call => (call as unknown as [string, RequestInit])[1]?.method !== 'HEAD');
                expect(gets).toHaveLength(1);
                expect((gets[0] as unknown as [string])[0]).toContain(`models/${CAMP_3D_LOT_SIGN_MODEL}`);
                props.syncLotSigns([0, 1, 2]);
                const standing = signModels(props);
                expect(standing.size).toBe(3);
                for (const model of standing.values()) {
                    let shared = false;
                    model.traverse(child => {
                        if ((child as THREE.Mesh).isMesh) shared = (child as THREE.Mesh).geometry === geometry;
                    });
                    expect(shared).toBe(true);
                }
                props.dispose();
                library.dispose();
            });

            it('holds the card out while the model is asked for, and stands it on a miss', async () => {
                let answer!: (model: THREE.Object3D | null) => void;
                const asked = new Promise<THREE.Object3D | null>(resolve => { answer = resolve; });
                const models: Camp3dModelSource = { load: async (_id, placeholder) => (await asked) ?? placeholder };
                const props = new Camp3dProps(facts({ lotSigns: LOT_SIGNS, sign: null }), campTestField(), textures(), { sheets, gardenDay: DAY, defs, models });
                await settle();
                expect(lotSign(props, 0)).toBeUndefined();
                expect(props.standingLotSigns()).toEqual([0, 2]);
                answer(null);
                await props.settled();
                expect(lotSign(props, 0)!.parent!.parent).toBe(props.group);
                expect(lotSign(props, 2)).toBeDefined();
                expect(props.modelObjects()).toEqual([]);
                // The card is the sign then, standing and going as the road says.
                props.syncLotSigns([1]);
                expect(lotSign(props, 0)).toBeUndefined();
                expect(lotSign(props, 1)).toBeDefined();
                props.dispose();
            });

            it('stands the card when the download fails', async () => {
                const models: Camp3dModelSource = { load: () => Promise.reject(new Error('503')) };
                const props = new Camp3dProps(facts({ lotSigns: LOT_SIGNS, sign: null }), campTestField(), textures(), { sheets, gardenDay: DAY, defs, models });
                await props.settled();
                expect(props.standingLotSigns()).toEqual([0, 2]);
                expect(lotSign(props, 0)).toBeDefined();
                expect(lotSign(props, 2)).toBeDefined();
                expect(props.counts().models).toBe(0);
                props.dispose();
            });

            it('takes a sold slot\'s model down with its blob, and stands it again when the road shows it', async () => {
                const models = modelSource({ [CAMP_3D_LOT_SIGN_MODEL]: () => fakeModel(1) });
                const props = new Camp3dProps(facts({ lotSigns: LOT_SIGNS, sign: null }), campTestField(), textures(), { sheets, gardenDay: DAY, defs, models });
                await props.settled();
                const sold = signModels(props).get(0)!;
                props.syncLotSigns([2]);
                expect(props.standingLotSigns()).toEqual([2]);
                expect(isUnder(sold, props.group)).toBe(false);
                expect([...signModels(props).keys()]).toEqual([2]);
                expect(props.counts()).toMatchObject({ lotSigns: 1, models: 1, shadows: 3 });
                // Back on the road: the same model, never its card.
                props.syncLotSigns([0, 2]);
                expect(signModels(props).get(0)).toBe(sold);
                expect(lotSign(props, 0)).toBeUndefined();
                props.dispose();
            });

            it('swaps each sign for its new tier on a reload, on its own post', async () => {
                const models = modelSource({ [CAMP_3D_LOT_SIGN_MODEL]: () => fakeModel(1) });
                const props = new Camp3dProps(facts({ lotSigns: LOT_SIGNS, sign: null }), campTestField(), textures(), { sheets, gardenDay: DAY, defs, models });
                await props.settled();
                const before = signModels(props).get(2)!;
                const post = before.parent;
                await props.reloadModels();
                const after = signModels(props).get(2)!;
                expect(after).not.toBe(before);
                expect(after.parent).toBe(post);
                expect(before.parent).toBeNull();
                // The one that was down is reloaded too, and still down.
                expect(props.standingLotSigns()).toEqual([0, 2]);
                expect(props.counts().models).toBe(2);
                props.dispose();
            });

            it('takes every sign model out on dispose, standing or down, and leaves its geometry to the library', async () => {
                const models = modelSource({ [CAMP_3D_LOT_SIGN_MODEL]: () => fakeModel(1) });
                const props = new Camp3dProps(facts({ lotSigns: LOT_SIGNS, sign: null }), campTestField(), textures(), { sheets, gardenDay: DAY, defs, models });
                await props.settled();
                expect(models.made).toHaveLength(3);
                const spies = models.made.flatMap(model => {
                    const out: ReturnType<typeof vi.spyOn>[] = [];
                    model.traverse(child => {
                        if ((child as THREE.Mesh).isMesh) out.push(vi.spyOn((child as THREE.Mesh).geometry, 'dispose'));
                    });
                    return out;
                });
                props.dispose();
                for (const model of models.made) expect(model.parent).toBeNull();
                for (const spy of spies) expect(spy).not.toHaveBeenCalled();
            });
        });
    });

    /**
     * The road sign (operator screenshots 2026-11-19: it stood as the last
     * flat signpost, between the plot 2 and plot 1 signs, after #1562 stood
     * every slot's as the model): the crossroads model too, by the slot
     * signs' rule, its card the placeholder.
     */
    describe('the road sign, as the crossroads sign model', () => {
        const roadSignModel = (props: Camp3dProps) => props.modelObjects()
            .find(model => model.userData['model'] === CAMP_3D_LOT_SIGN_MODEL && model.userData['lotSign'] === undefined);

        it('stands as the model, feet on its point, as tall as its card, and draws no card', async () => {
            const field = campTestField();
            const models = modelSource({ [CAMP_3D_LOT_SIGN_MODEL]: () => fakeModel(2) });
            const props = new Camp3dProps(facts({ yard: null, house: null }), field, textures(), { sheets, gardenDay: DAY, defs, models });
            await props.settled();
            expect(models.asked).toEqual([CAMP_3D_LOT_SIGN_MODEL]);
            expect(props.group.getObjectByName('camp-3d-sign')).toBeUndefined();
            expect(props.cardMeshes()).toEqual([]);
            const model = roadSignModel(props)!;
            expect(model.parent).toBe(props.group);
            const card = camp3dSignCard(facts().sign!, field);
            const box = new THREE.Box3().setFromObject(model);
            expect(box.max.y - box.min.y).toBeCloseTo(card.h, 9);
            expect(box.min.y).toBeCloseTo(card.y, 9);
            const center = box.getCenter(new THREE.Vector3());
            expect(center.x).toBeCloseTo(card.x, 9);
            expect(center.z).toBeCloseTo(card.z, 9);
            // Its blob stays on its feet, and it never turns to the view as the card did.
            expect(props.blobs().some(blob => Math.abs(blob.x - card.x) < 1e-6 && Math.abs(blob.z - card.z) < 1e-6)).toBe(true);
            const turned = model.rotation.y;
            props.faceView(0.7);
            expect(model.rotation.y).toBe(turned);
            expect(props.counts()).toMatchObject({ sign: true, signLit: true, models: 1, modelMeshes: 2, shadows: 1 });
            props.dispose();
        });

        it('is the same model as the slot signs beside it: every signpost on the camp is one', async () => {
            const models = modelSource({ [CAMP_3D_LOT_SIGN_MODEL]: () => fakeModel(1) });
            const lotSigns = [{ slot: 0, x: 60, y: 200, label: 'For sale: plot 1' }, { slot: 1, x: 100, y: 200, label: 'For sale: plot 2' }];
            const props = new Camp3dProps(facts({ yard: null, house: null, lotSigns }), campTestField(), textures(), { sheets, gardenDay: DAY, defs, models });
            await props.settled();
            const signs = props.modelObjects().filter(model => model.userData['model'] === CAMP_3D_LOT_SIGN_MODEL);
            expect(signs).toHaveLength(3);
            // No flat signpost is left on the camp.
            expect(props.cardMeshes()).toEqual([]);
            props.dispose();
        });

        it('holds the card out while the model is asked for, and stands it on a miss or a failed download', async () => {
            let answer!: (model: THREE.Object3D | null) => void;
            const asked = new Promise<THREE.Object3D | null>(resolve => { answer = resolve; });
            const slow: Camp3dModelSource = { load: async (_id, placeholder) => (await asked) ?? placeholder };
            const props = new Camp3dProps(facts({ yard: null, house: null }), campTestField(), textures(), { sheets, gardenDay: DAY, defs, models: slow });
            await settle();
            expect(props.group.getObjectByName('camp-3d-sign')).toBeUndefined();
            answer(null);
            await props.settled();
            expect(props.group.getObjectByName('camp-3d-sign')!.parent).toBe(props.group);
            expect(props.modelObjects()).toEqual([]);
            props.dispose();

            const failing: Camp3dModelSource = { load: () => Promise.reject(new Error('503')) };
            const failed = new Camp3dProps(facts({ yard: null, house: null }), campTestField(), textures(), { sheets, gardenDay: DAY, defs, models: failing });
            await failed.settled();
            expect(failed.group.getObjectByName('camp-3d-sign')!.parent).toBe(failed.group);
            expect(failed.counts()).toMatchObject({ sign: true, models: 0 });
            failed.dispose();
        });

        it('swaps for its new tier on a reload', async () => {
            const models = modelSource({ [CAMP_3D_LOT_SIGN_MODEL]: () => fakeModel(1) });
            const props = new Camp3dProps(facts({ yard: null, house: null }), campTestField(), textures(), { sheets, gardenDay: DAY, defs, models });
            await props.settled();
            const before = roadSignModel(props)!;
            await props.reloadModels();
            const after = roadSignModel(props)!;
            expect(after).not.toBe(before);
            expect(after.parent).toBe(props.group);
            expect(before.parent).toBeNull();
            props.dispose();
        });
    });

    it('frees every geometry and material it made, and leaves the shared textures be', async () => {
        const source = textures();
        const props = new Camp3dProps(facts(), campTestField(), source, { sheets, gardenDay: DAY, defs });
        await settle();
        const freed: ReturnType<typeof vi.spyOn>[] = [];
        props.group.traverse(child => {
            const mesh = child as THREE.Mesh;
            if (!mesh.isMesh) return;
            freed.push(vi.spyOn(mesh.geometry, 'dispose'));
            for (const material of [mesh.material].flat()) freed.push(vi.spyOn(material, 'dispose'));
        });
        const scene = new THREE.Scene();
        scene.add(props.group);
        expect(freed.length).toBeGreaterThanOrEqual(2 * 6);
        props.dispose();
        for (const spy of freed) expect(spy).toHaveBeenCalled();
        expect(props.group.parent).toBeNull();
        // A load landing after disposal touches nothing.
        props.dispose();
    });
});

/** Is `object` somewhere under `root`? */
function isUnder(object: THREE.Object3D, root: THREE.Object3D): boolean {
    for (let parent = object.parent; parent; parent = parent.parent) if (parent === root) return true;
    return false;
}

describe('camp3dStandLotSignModel', () => {
    it('scales a model whole to the height asked, its lowest point on the feet and its middle over them', () => {
        const root = new THREE.Group();
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.2, 0.3));
        mesh.position.set(0.2, 0.6, -0.1);
        root.add(mesh);
        camp3dStandLotSignModel(root, { x: 3, y: 1.5, z: 7 }, 0.875);
        const box = new THREE.Box3().setFromObject(root);
        expect(box.max.y - box.min.y).toBeCloseTo(0.875, 12);
        expect(box.min.y).toBeCloseTo(1.5, 12);
        const center = box.getCenter(new THREE.Vector3());
        expect([center.x, center.z].map(n => Math.round(n * 1e9) / 1e9)).toEqual([3, 7]);
        // Whole: across and deep by the same factor.
        expect(box.max.x - box.min.x).toBeCloseTo(1.75 * (0.875 / 1.2), 6);
        // Standing it again from where it stands lands it on the same spot.
        camp3dStandLotSignModel(root, { x: 3, y: 1.5, z: 7 }, 0.875);
        expect(new THREE.Box3().setFromObject(root).equals(box)).toBe(true);
    });

    it('stands a model with no extent on the feet as it came', () => {
        const empty = new THREE.Group();
        camp3dStandLotSignModel(empty, { x: 1, y: 2, z: 3 }, 0.875);
        expect(empty.position.toArray()).toEqual([1, 2, 3]);
        expect(empty.scale.toArray()).toEqual([1, 1, 1]);
    });
});

/** A model of `meshes` boxes, as the library hands one back: a root over the file's scene. */
function fakeModel(meshes: number): THREE.Group {
    const root = new THREE.Group();
    const scene = new THREE.Group();
    for (let n = 0; n < meshes; n++) scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
    root.add(scene);
    return root;
}

/** A model source that has a model for the ids in `shipped` and the placeholder for every other. */
function modelSource(shipped: Record<string, () => THREE.Object3D> = {}): Camp3dModelSource & { asked: string[]; made: THREE.Object3D[] } {
    const asked: string[] = [];
    const made: THREE.Object3D[] = [];
    return {
        asked,
        made,
        load: async (id, placeholder) => {
            asked.push(id);
            const make = shipped[id];
            if (!make) return placeholder;
            const model = make();
            made.push(model);
            return model;
        },
    };
}

/** An outdoor row that stands as a model, turned a quarter, and a crop bed. */
const bench: PlacedItem = { ...item('bench', 3, 4), rot: 1 };
const crop = plantedFlower(item('crop_bed_reviver', 5, 5), DAY);
const MODEL_YARD: RoomLayout = { ...YARD, placed: [...YARD.placed, bench, crop] };

const PICKUPS = [
    { id: 'fallen-branch', itemId: 'wood', x: 260, y: 220 },
    { id: 'twig-pile', itemId: 'twigs', x: 100, y: 230 },
];

describe('the camp\'s model slots (#3303, steps 5 and 6)', () => {
    it('names a slot per placement: the flower at its look\'s stage, the crop at its rung, a standing row its own, a flat row\'s model, a decal none', () => {
        const look = flowerLook(flower, DAY)!;
        expect(camp3dPieceModelId(flower, look, defs)).toBe('flower_sprout');
        expect(asCrop(crop)!.state.stage).toBe(initialFlowerState('crop_bed_reviver', DAY)!.stage);
        expect(camp3dPieceModelId(crop, null, defs)).toBe('crop_reviver_seed');
        expect(camp3dPieceModelId(bench, null, defs)).toBe('bench');
        // A floor or rug row with something standing in its art: the slot that stands for it (#4720).
        expect(camp3dPieceModelId(item('flowerbed', 0, 0), null, defs)).toBe('flowerbed');
        expect(camp3dPieceModelId(item('weeds', 0, 0), null, defs)).toBe('scenery_grass_clump');
        // A truly flat one: none.
        expect(camp3dPieceModelId(item('tile_wonder', 0, 0), null, defs)).toBeNull();
        // An indoor row in the yard (a fixture) stands as its card only.
        expect(camp3dPieceModelId(card, null, defs)).toBeNull();
    });

    it('stands a slot on the middle of its turned footprint, on the ground there', () => {
        const field = campTestField();
        const entry = camp3dYardPieces(MODEL_YARD, FLAT_YARD_ORIGIN, field, { defs }).find(each => each.piece.instanceId === bench.instanceId)!;
        // A 2×1 bench turned a quarter covers 1×2 cells.
        expect(entry.model).toEqual({
            id: 'bench',
            x: (FLAT_YARD_ORIGIN.x + (bench.x + 0.5) * CELL_PX) * field.worldPerPx,
            y: flatHeight,
            z: (FLAT_YARD_ORIGIN.y + (bench.y + 1) * CELL_PX) * field.worldPerPx,
            rot: 1,
            heading: 90,
            cells: { w: 1, h: 2 },
            // Fitted to that footprint as the room fits it (owner 2026-11-24: one fit rule, room and yard).
            spot: expect.objectContaining({ modelId: 'bench', w: HOME_3D.cellWorld, d: 2 * HOME_3D.cellWorld, heading: 90 }),
            fitted: true,
        });
    });

    it('stands a slot off the grid on the middle of its turned box, and turns its model by the heading (doc 73 H3)', async () => {
        const field = campTestField();
        // 30° turns the 2×1 bench's box out to 2.25 × 1.875 tiles (`footprintSize`), so its middle is (4.625, 5.1875).
        const free: PlacedItem = { ...item('bench', 3.5, 4.25), instanceId: 'bench-free', rot: 0, heading: 30 };
        const yard: RoomLayout = { ...YARD, placed: [...YARD.placed, free] };
        const entry = camp3dYardPieces(yard, FLAT_YARD_ORIGIN, field, { defs }).find(each => each.piece.instanceId === free.instanceId)!;
        expect(entry.model).toEqual({
            id: 'bench',
            x: (FLAT_YARD_ORIGIN.x + 4.625 * CELL_PX) * field.worldPerPx,
            y: flatHeight,
            z: (FLAT_YARD_ORIGIN.y + 5.1875 * CELL_PX) * field.worldPerPx,
            rot: 0,
            heading: 30,
            cells: { w: 2, h: 1 },
            spot: expect.objectContaining({ modelId: 'bench', heading: 30 }),
            fitted: true,
        });
        const props = new Camp3dProps(facts({ yard }), field, textures(), { sheets, gardenDay: DAY, defs, models: modelSource({ bench: () => fakeModel(3) }) });
        await settle();
        const model = props.modelObjects().find(object => object.userData['instanceId'] === free.instanceId)!;
        // A fitted model turns inside its holder, as the room's does (`home3dStandModel`).
        expect(model.children[0].rotation.y).toBeCloseTo(-Math.PI / 6, 12);
        props.dispose();
    });

    it('asks for every slot and keeps today\'s drawing while each is a placeholder', async () => {
        const models = modelSource();
        const props = new Camp3dProps(facts({ yard: MODEL_YARD }), campTestField(), textures(), { sheets, gardenDay: DAY, defs, models });
        props.syncPickups(PICKUPS);
        await settle();
        expect([...models.asked].sort()).toEqual([
            'bench', 'crop_reviver_seed', 'flower_sprout', 'house_house', 'pickup_twigs', 'pickup_wood', CAMP_3D_LOT_SIGN_MODEL,
        ]);
        expect(props.counts()).toMatchObject({ pieces: 5, house: true, pickups: 2, models: 0, modelMeshes: 0 });
        expect(props.modelObjects()).toEqual([]);
        props.dispose();
    });

    it('swaps a shipped slot\'s model in on the placeholder\'s feet, turned by the placement, and frees the placeholder', async () => {
        const field = campTestField();
        const models = modelSource({ bench: () => fakeModel(3), flower_sprout: () => fakeModel(1) });
        const props = new Camp3dProps(facts({ yard: MODEL_YARD }), field, textures(), { sheets, gardenDay: DAY, defs, models });
        const placeholder = props.pieceMeshes().find(mesh => mesh.userData['instanceId'] === bench.instanceId)!;
        const freed = [vi.spyOn(placeholder.geometry, 'dispose'), vi.spyOn(placeholder.material as THREE.Material, 'dispose')];
        await settle();
        const model = props.modelObjects().find(object => object.userData['model'] === 'bench')!;
        expect(model.parent).toBe(props.group);
        expect(model.name).toBe('camp-3d-model:bench');
        expect(model.userData['instanceId']).toBe(bench.instanceId);
        expect(model.position.x).toBeCloseTo((FLAT_YARD_ORIGIN.x + (bench.x + 0.5) * CELL_PX) * field.worldPerPx, 12);
        expect(model.position.y).toBeCloseTo(flatHeight, 12);
        expect(model.children[0].rotation.y).toBeCloseTo(-Math.PI / 2, 12);
        // A flower's model carries the stage it was asked for.
        expect(props.modelObjects().find(object => object.userData['model'] === 'flower_sprout')!.userData['flower']).toBe('sprout');
        // The model is the piece from now on: no look ever brings the picture
        // back (owner 2026-11-20), so it is freed and off every list.
        expect(placeholder.parent).toBeNull();
        for (const spy of freed) expect(spy).toHaveBeenCalled();
        expect(props.pieceMeshes()).not.toContain(placeholder);
        expect(props.cardMeshes()).not.toContain(placeholder);
        model.traverse(child => {
            if ((child as THREE.Mesh).isMesh) expect([child.castShadow, child.receiveShadow]).toEqual([true, true]);
        });
        // Still five pieces, two of them models: the bench's three meshes,
        // and the 2×2 flower bed's one plant on each of its four cells.
        expect(props.counts()).toMatchObject({ pieces: 5, models: 2, modelMeshes: 7 });
        props.dispose();
    });

    it('sways a flower model on the scene\'s wind, each plant out of step, and holds it still with no wind', async () => {
        const models = modelSource({ flower_sprout: () => fakeModel(1) });
        const props = new Camp3dProps(facts({ yard: MODEL_YARD }), campTestField(), textures(), { sheets, gardenDay: DAY, defs, models });
        await settle();
        // The sprout has no head: each of the bed's four plants leans whole, sheared about its feet.
        expect(props.swayingFlowerNodes()).toBe(4);
        const meshes: THREE.Mesh[] = [];
        props.modelObjects()[0].traverse(child => {
            if ((child as THREE.Mesh).isMesh) meshes.push(child as THREE.Mesh);
        });
        // x' = x + k·y: the shear term is the matrix's (row 0, column 1), elements[4].
        const shears = () => meshes.map(mesh => mesh.matrix.elements[4]);
        props.stepFlowers(1.3, 1);
        expect(shears().every(k => k !== 0)).toBe(true);
        expect(new Set(shears()).size).toBe(4);
        props.stepFlowers(1.3, 0);
        expect(shears()).toEqual([0, 0, 0, 0]);
        props.dispose();
        expect(props.swayingFlowerNodes()).toBe(0);
    });

    it('takes a model out on dispose but leaves its geometry and materials to the library', async () => {
        const models = modelSource({ bench: () => fakeModel(2) });
        const props = new Camp3dProps(facts({ yard: MODEL_YARD }), campTestField(), textures(), { sheets, gardenDay: DAY, defs, models });
        await settle();
        const model = models.made[0];
        const spies: ReturnType<typeof vi.spyOn>[] = [];
        model.traverse(child => {
            const mesh = child as THREE.Mesh;
            if (mesh.isMesh) spies.push(vi.spyOn(mesh.geometry, 'dispose'), vi.spyOn(mesh.material as THREE.Material, 'dispose'));
        });
        props.dispose();
        // Out of the props: a fitted model goes with the holder it stood in.
        let root: THREE.Object3D = model;
        while (root.parent) root = root.parent;
        expect(root).not.toBe(props.group);
        for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    });

    it('a model that lands after dispose is never added', async () => {
        let release!: (model: THREE.Object3D) => void;
        const models: Camp3dModelSource = {
            load: (id, placeholder) => (id === 'house_house' ? new Promise(resolve => (release = resolve)) : Promise.resolve(placeholder)),
        };
        const props = new Camp3dProps(facts(), campTestField(), textures(), { sheets, defs, models });
        props.dispose();
        const late = fakeModel(1);
        release(late);
        await settle();
        expect(late.parent).toBeNull();
    });

    it('stands the house\'s model on its door, facing +Z, in the facade\'s place', async () => {
        const field = campTestField();
        const models = modelSource({ house_house: () => fakeModel(2) });
        const props = new Camp3dProps(facts(), field, textures(), { sheets, defs, models });
        await settle();
        const house = props.group.getObjectByName('camp-3d-house')!;
        expect(house).toBe(models.made[0]);
        expect([house.position.x, house.position.y, house.position.z]).toEqual(Object.values(field.toWorld(144, 136)));
        expect(house.rotation.y).toBe(0);
        expect(props.counts()).toMatchObject({ house: true, models: 1, modelMeshes: 2 });
        props.dispose();
    });

    it('stands the house\'s model with its front on the door line, at the size the camp fits it (owner 2026-11-21)', async () => {
        const field = campTestField();
        const models = modelSource({ house_house: () => fakeModel(2) });
        const base = facts().house!;
        const props = new Camp3dProps(facts({ house: { ...base, modelScale: 0.8, modelSetbacks: { house_house: 1.461 } } }), field, textures(), { sheets, defs, models });
        await settle();
        const house = props.group.getObjectByName('camp-3d-house')!;
        const door = field.toWorld(144, 136);
        expect(house.position.x).toBe(door.x);
        expect(house.position.z).toBeCloseTo(door.z - 1.461 * 0.8, 9);
        expect(house.scale.toArray()).toEqual([0.8, 0.8, 0.8]);
        props.dispose();
    });

    it('holds the house\'s 2D-art facade out of the scene while its model is asked for, and never shows it when the model comes', async () => {
        let release!: (model: THREE.Object3D) => void;
        const models: Camp3dModelSource = {
            load: (id, placeholder) => (id === 'house_house' ? new Promise(resolve => (release = resolve)) : Promise.resolve(placeholder)),
        };
        const props = new Camp3dProps(facts(), campTestField(), textures(), { sheets, defs, models });
        const settled = vi.fn();
        void props.settled().then(settled);
        await settle();
        // The facade exists (its picture loads), but nothing of the house is in the group.
        expect(props.group.getObjectByName('camp-3d-house')).toBeUndefined();
        expect(props.houseHeld()).toBe(true);
        expect(settled).not.toHaveBeenCalled();
        const model = fakeModel(2);
        release(model);
        await settle();
        expect(props.group.getObjectByName('camp-3d-house')).toBe(model);
        expect(props.houseHeld()).toBe(false);
        expect(settled).toHaveBeenCalledOnce();
        props.dispose();
    });

    it('stands the placeholder after all when no model comes: a row not shipped, or a failed file', async () => {
        const failing: Camp3dModelSource = {
            load: (id, placeholder) => (id === 'house_house' ? Promise.reject(new Error('404')) : Promise.resolve(placeholder)),
        };
        for (const models of [modelSource(), failing]) {
            const props = new Camp3dProps(facts({ yard: MODEL_YARD }), campTestField(), textures(), { sheets, gardenDay: DAY, defs, models });
            await props.settled();
            const house = props.group.getObjectByName('camp-3d-house') as THREE.Mesh;
            expect(house.parent).toBe(props.group);
            expect(props.houseHeld()).toBe(false);
            expect(props.pieceMeshes().every(mesh => mesh.parent === props.group)).toBe(true);
            props.dispose();
        }
    });

    it('frees a placeholder still held out of the group when the props go', async () => {
        const models: Camp3dModelSource = { load: () => new Promise(() => undefined) };
        const props = new Camp3dProps(facts({ yard: MODEL_YARD }), campTestField(), textures(), { sheets, gardenDay: DAY, defs, models });
        const placeholder = props.pieceMeshes().find(mesh => mesh.userData['instanceId'] === bench.instanceId)!;
        const freed = vi.spyOn(placeholder.geometry, 'dispose');
        await settle();
        expect(placeholder.parent).toBeNull();
        props.dispose();
        expect(freed).toHaveBeenCalled();
        await props.settled();
    });

    it('a yard piece\'s placeholder is never in the group while its model loads', async () => {
        let release!: (model: THREE.Object3D) => void;
        const models: Camp3dModelSource = {
            load: (id, placeholder) => (id === 'bench' ? new Promise(resolve => (release = resolve)) : Promise.resolve(placeholder)),
        };
        const props = new Camp3dProps(facts({ yard: MODEL_YARD }), campTestField(), textures(), { sheets, gardenDay: DAY, defs, models });
        const placeholder = props.pieceMeshes().find(mesh => mesh.userData['instanceId'] === bench.instanceId)!;
        await settle();
        expect(placeholder.parent).toBeNull();
        release(fakeModel(1));
        await props.settled();
        expect(placeholder.parent).toBeNull();
        expect(props.modelObjects().map(object => object.userData['model'])).toEqual(['bench']);
        props.dispose();
    });

    it('stands a structure\'s model even when it has no picture to stand in for it', async () => {
        const models = modelSource({ house_dome: () => fakeModel(1) });
        const house = { structure: 'dome' as const, sheet: 'Missing', w: 112, h: 112, door: { x: 144, y: 136 } };
        const props = new Camp3dProps(facts({ house }), campTestField(), textures(), { sheets, defs, models });
        expect(props.counts().house).toBe(false);
        await settle();
        expect(props.counts().house).toBe(true);
        expect(props.group.getObjectByName('camp-3d-house')).toBe(models.made[0]);
        props.dispose();
    });
});

describe('the camp\'s ground pickups (#3303, step 6)', () => {
    it('stands each pickup as its material\'s item card at its own size, feet on the node, turned with the cards', async () => {
        const field = campTestField();
        const source = textures();
        const props = new Camp3dProps(facts(), field, source, { sheets, defs });
        props.syncPickups(PICKUPS);
        await settle();
        const branch = props.group.getObjectByName('camp-3d-pickup:fallen-branch') as THREE.Mesh;
        expect(branch.visible).toBe(true);
        expect([branch.position.x, branch.position.y, branch.position.z]).toEqual(Object.values(field.toWorld(260, 220)));
        expect(source.loads).toContainEqual({ kind: 'image', image: `item/${getItemDef('wood')!.texture}.png`, region: null });
        // The fixture texture is 32 px square.
        expect(branch.scale.x).toBeCloseTo(32 * HOME_3D_WORLD_PER_PX, 12);
        expect(props.cardMeshes()).toContain(branch);
        props.faceView(0.7);
        expect(branch.rotation.y).toBe(0.7);
        expect(props.counts().pickups).toBe(2);
        props.dispose();
    });

    it('a pickup whose picture never comes is the 2D stand-in\'s brown dot', async () => {
        const props = new Camp3dProps(facts(), campTestField(), textures(art => art.kind === 'image' && art.image.startsWith('item/')), { sheets, defs });
        props.syncPickups([{ id: 'odd', itemId: 'no_such_item', x: 100, y: 230 }, PICKUPS[0]]);
        await settle();
        for (const name of ['camp-3d-pickup:odd', 'camp-3d-pickup:fallen-branch']) {
            const mesh = props.group.getObjectByName(name) as THREE.Mesh;
            expect(mesh.visible, name).toBe(true);
            expect((mesh.material as THREE.MeshBasicMaterial).color.getHex(), name).toBe(CAMP_3D.view.pickupStandIn.colour);
            expect(mesh.scale.x).toBeCloseTo(CAMP_3D.view.pickupStandIn.px * HOME_3D_WORLD_PER_PX, 12);
        }
        props.dispose();
    });

    it('takes a pickup down when the plot stops drawing it, freeing its card, and stands it again when it is back', async () => {
        const props = new Camp3dProps(facts(), campTestField(), textures(), { sheets, defs });
        props.syncPickups(PICKUPS);
        const twigs = props.group.getObjectByName('camp-3d-pickup:twig-pile') as THREE.Mesh;
        const freed = vi.spyOn(twigs.geometry, 'dispose');
        props.syncPickups(PICKUPS);
        expect(props.counts().pickups).toBe(2);
        props.syncPickups([PICKUPS[0]]);
        expect(twigs.parent).toBeNull();
        expect(freed).toHaveBeenCalled();
        expect(props.cardMeshes()).not.toContain(twigs);
        props.syncPickups(PICKUPS);
        expect(props.group.getObjectByName('camp-3d-pickup:twig-pile')).not.toBe(twigs);
        expect(props.counts().pickups).toBe(2);
        props.dispose();
    });

    it('swaps a pickup\'s model in on its feet, takes the model down when it is taken, and never adds one that lands too late', async () => {
        const field = campTestField();
        const models = modelSource({ pickup_wood: () => fakeModel(1), pickup_twigs: () => fakeModel(1) });
        const props = new Camp3dProps(facts(), field, textures(), { sheets, defs, models });
        props.syncPickups(PICKUPS);
        // The twigs are taken before their model lands.
        props.syncPickups([PICKUPS[0]]);
        await settle();
        expect(models.made).toHaveLength(2);
        const [wood, twigs] = models.made;
        expect(wood.parent).toBe(props.group);
        expect([wood.position.x, wood.position.y, wood.position.z]).toEqual(Object.values(field.toWorld(260, 220)));
        expect(props.group.getObjectByName('camp-3d-pickup:fallen-branch')).toBeUndefined();
        expect(twigs.parent).toBeNull();
        expect(props.counts()).toMatchObject({ pickups: 1, models: 1 });
        props.syncPickups([]);
        expect(wood.parent).toBeNull();
        expect(props.counts()).toMatchObject({ pickups: 0, models: 0 });
        props.dispose();
    });
});

describe('the camp\'s campfire in 3D (owner 2026-11-04)', () => {
    // What the plot kept solid (`PlotFacts.dressing`): the 3D view stands exactly that, no more.
    const fire: PlacedItem = { instanceId: 'dressing:campfire', furnitureId: 'campfire', x: 4, y: 4, rot: 0, layer: 'object' };

    it('stands the dressing the plot made solid as a yard piece on the campfire slot, with a fire on it', async () => {
        const models = modelSource();
        const props = new Camp3dProps(facts({ dressing: [fire] }), campTestField(), textures(), { sheets, gardenDay: DAY, defs, models });
        await settle();
        expect(props.counts().pieces).toBe(YARD.placed.length + 1);
        expect(props.counts().fires).toBe(1);
        expect(models.asked).toContain('campfire');
        // On the footprint's middle, just over the ground.
        const [at] = props.firePositions();
        const centre = campTestField().toWorld(FLAT_YARD_ORIGIN.x + (fire.x + 0.5) * CELL_PX, FLAT_YARD_ORIGIN.y + (fire.y + 0.5) * CELL_PX);
        expect(at.x).toBeCloseTo(centre.x, 6);
        expect(at.z).toBeCloseTo(centre.z, 6);
        expect(at.y).toBeCloseTo(centre.y + CAMP_3D_VFX.fire.baseLift, 6);
        props.dispose();
    });

    it('draws no campfire the plot dropped: no dressing, no piece and no fire', async () => {
        const props = new Camp3dProps(facts(), campTestField(), textures(), { sheets, gardenDay: DAY, defs });
        await settle();
        expect(props.counts().pieces).toBe(YARD.placed.length);
        expect(props.counts().fires).toBe(0);
        props.dispose();
    });

    it('lights the fire from Medium up and shows the glow alone on Low', async () => {
        const vfx = vi.fn(() => import('./camp-3d-vfx'));
        const props = new Camp3dProps(facts({ dressing: [fire] }), campTestField(), textures(), { sheets, gardenDay: DAY, defs, vfx });
        const light = () => props.group.getObjectByName('camp-3d-fire')!.children.find(child => child instanceof THREE.PointLight)!;
        expect(props.applyFireGraphics(graphicsPreset('low'))).toBe(true);
        await props.fireVfxSettled();
        // Low asks for no effects chunk.
        expect(vfx).not.toHaveBeenCalled();
        expect(light().visible).toBe(false);
        expect(props.fireDrawCalls()).toBe(1);
        expect(props.applyFireGraphics(graphicsPreset('medium'))).toBe(true);
        expect(light().visible).toBe(true);
        // The light at once; the flames, embers and smoke when their chunk lands.
        expect(props.fireDrawCalls()).toBe(1);
        await props.fireVfxSettled();
        expect(vfx).toHaveBeenCalledTimes(1);
        expect(props.fireDrawCalls()).toBe(4);
        expect(props.applyFireGraphics(graphicsPreset('ultra'))).toBe(false);
        props.dispose();
    });

    it('asks for no effects chunk where no fire stands, and dresses a fire a restage builds after it landed at once', async () => {
        const vfx = vi.fn(() => import('./camp-3d-vfx'));
        const props = new Camp3dProps(facts(), campTestField(), textures(), { sheets, gardenDay: DAY, defs, vfx });
        props.applyFireGraphics(graphicsPreset('high'));
        await props.fireVfxSettled();
        expect(vfx).not.toHaveBeenCalled();
        // A campfire placed: the chunk asked for then, and the fire dressed when it lands.
        const lit: RoomLayout = { ...YARD, placed: [...YARD.placed, item('explorer_campfire_set', 4, 4)] };
        await props.restage(facts({ yard: lit }), DAY);
        await props.fireVfxSettled();
        expect(vfx).toHaveBeenCalledTimes(1);
        expect(props.fireDrawCalls()).toBe(4);
        // Taken away and placed again: the chunk is here, so the new fire burns whole at once.
        await props.restage(facts(), DAY);
        await props.restage(facts({ yard: lit }), DAY);
        expect(props.fireDrawCalls()).toBe(4);
        expect(vfx).toHaveBeenCalledTimes(1);
        props.dispose();
    });
});

/**
 * A themed owner's house (#2474, owner 2026-11-10: the 3D camp stands it as
 * a model, not its sheet on a plane). Mudkip's line is `h1s10`, its slot
 * `house_h1s10`; the order the slots are asked in is `camp3dHouseModelIds`'s spec.
 */
describe('a themed owner\'s house in the 3D camp', () => {
    const HERO_DAY = 'House_Hero_Mudkip_V1.None';
    const HERO_NIGHT = 'House_Hero_Mudkip_V1.Night';
    const heroSheets: Home3dSheetLookup = key => (key === HERO_DAY || key === HERO_NIGHT
        ? { image: `${key}.png`, frame_width: 112, frame_height: 112, rows: 3, frames_per_row: 4 }
        : sheets(key));
    /** The hero house drawn: its sheets are on the CDN. */
    const drawn = {
        structure: 'h1s10' as const, sheet: HERO_DAY, w: 112, h: 112, door: { x: 144, y: 136 },
        visual: { day: HERO_DAY, night: HERO_NIGHT, doorRows: ['closed', 'ajar', 'open'] as const, flickerColumns: 4, frame: { w: 112, h: 112 } },
    };
    /** The hero house wanted, the plain house drawn: its sheets are not up yet. */
    const standIn = { structure: 'house' as const, intended: 'h1s10' as const, sheet: 'House_Plain', w: 96, h: 112, door: { x: 144, y: 136 } };

    // The house alone (no road sign, which asks for its own model): the house's chain is the subject.
    it('stands house_h1sNN once it ships, the facade never seen meanwhile, and the night sheet gone with it', async () => {
        let release!: (model: THREE.Object3D) => void;
        const asked: string[] = [];
        const models: Camp3dModelSource = {
            load: (id, placeholder) => {
                asked.push(id);
                return id === 'house_h1s10' ? new Promise(resolve => (release = resolve)) : Promise.resolve(placeholder);
            },
        };
        const props = new Camp3dProps(facts({ yard: null, sign: null, house: drawn }), campTestField(), textures(), { sheets: heroSheets, defs, models });
        await settle();
        // The authored facade (day and night sheets) is built, and held out of the scene.
        expect(props.houseLook()).not.toBeNull();
        expect(props.group.getObjectByName('camp-3d-house')).toBeUndefined();
        expect(props.houseHeld()).toBe(true);
        const model = fakeModel(3);
        release(model);
        await props.settled();
        expect(props.group.getObjectByName('camp-3d-house')).toBe(model);
        expect(model.userData['model']).toBe('house_h1s10');
        // The model is lit by the scene: no facade, so no night sheet, steps nothing.
        expect(props.houseLook()).toBeNull();
        props.stepHouse(1000, false);
        expect(props.counts()).toMatchObject({ house: true, houseHeld: false, models: 1, modelMeshes: 3 });
        expect(asked).toEqual(['house_h1s10']);
        props.dispose();
    });

    it('a placeholder row stands the hero sheet on its plane, as before the slot had a model', async () => {
        const models = modelSource();
        const props = new Camp3dProps(facts({ yard: null, sign: null, house: drawn }), campTestField(), textures(), { sheets: heroSheets, defs, models });
        await props.settled();
        expect(models.asked).toEqual(['house_h1s10']);
        const house = props.group.getObjectByName('camp-3d-house')!;
        expect(house.parent).toBe(props.group);
        expect(props.houseLook()).not.toBeNull();
        expect(props.counts()).toMatchObject({ house: true, houseHeld: false, models: 0 });
        props.dispose();
    });

    it('with the hero sheets not up, asks the hero model first and the plain house\'s after it', async () => {
        const plainOnly = modelSource({ house_house: () => fakeModel(2) });
        const plain = new Camp3dProps(facts({ yard: null, sign: null, house: standIn }), campTestField(), textures(), { sheets, defs, models: plainOnly });
        await plain.settled();
        expect(plainOnly.asked).toEqual(['house_h1s10', 'house_house']);
        expect(plain.group.getObjectByName('camp-3d-house')).toBe(plainOnly.made[0]);
        expect(plainOnly.made[0].userData['model']).toBe('house_house');
        plain.dispose();

        const both = modelSource({ house_h1s10: () => fakeModel(1), house_house: () => fakeModel(2) });
        const hero = new Camp3dProps(facts({ yard: null, sign: null, house: standIn }), campTestField(), textures(), { sheets, defs, models: both });
        await hero.settled();
        expect(both.asked).toEqual(['house_h1s10']);
        expect(hero.group.getObjectByName('camp-3d-house')!.userData['model']).toBe('house_h1s10');
        hero.dispose();
    });

    it('a failed hero file is a miss: the next slot is asked, and the plane stands when every slot misses', async () => {
        const failingHero = (fallback: (() => THREE.Object3D) | null): Camp3dModelSource & { asked: string[] } => {
            const asked: string[] = [];
            return {
                asked,
                load: async (id, placeholder) => {
                    asked.push(id);
                    if (id === 'house_h1s10') throw new Error('404');
                    if (id === 'house_house' && fallback) return fallback();
                    if (id === 'house_house') throw new Error('timeout');
                    return placeholder;
                },
            };
        };
        const plainModel = fakeModel(2);
        const first = failingHero(() => plainModel);
        const props = new Camp3dProps(facts({ yard: null, sign: null, house: standIn }), campTestField(), textures(), { sheets, defs, models: first });
        await props.settled();
        expect(first.asked).toEqual(['house_h1s10', 'house_house']);
        expect(props.group.getObjectByName('camp-3d-house')).toBe(plainModel);
        props.dispose();

        const none = failingHero(null);
        const bare = new Camp3dProps(facts({ yard: null, sign: null, house: standIn }), campTestField(), textures(), { sheets, defs, models: none });
        await bare.settled();
        const house = bare.group.getObjectByName('camp-3d-house') as THREE.Mesh;
        expect(house.parent).toBe(bare.group);
        expect(bare.modelObjects()).toEqual([]);
        expect(bare.houseHeld()).toBe(false);
        bare.dispose();
    });

    it('a reload asks the same chain again and swaps the hero model for its new tier', async () => {
        const models = modelSource({ house_h1s10: () => fakeModel(1) });
        const props = new Camp3dProps(facts({ yard: null, sign: null, house: standIn }), campTestField(), textures(), { sheets, defs, models });
        await props.settled();
        const before = props.group.getObjectByName('camp-3d-house')!;
        await props.reloadModels();
        const after = props.group.getObjectByName('camp-3d-house')!;
        expect(after).toBe(models.made[1]);
        expect(after).not.toBe(before);
        expect(before.parent).toBeNull();
        expect(models.asked).toEqual(['house_h1s10', 'house_h1s10']);
        props.dispose();
    });
});

describe('the seat under a sitter (doc 77 §6)', () => {
    /** A one-frame Idle sheet: enough of a billboard to place and depth-sort. */
    function idleSheet() {
        return {
            dexId: '0025', variantId: '0000', animations: new Map([['Idle', {
                name: 'Idle', texture: new THREE.Texture(), imageSize: { w: 16, h: 128 }, frameSize: { w: 16, h: 16 },
                durations: [1], feetTexels: 0,
                frames: new Map(Array.from({ length: 8 }, (_, row) => [`${row}_0`, { x: 0, y: row * 16, w: 16, h: 16 }])),
            }]]),
        };
    }

    // The bench turned a quarter covers (3, 4) and (3, 5); a sitter lands on the front cell (`seatCell`).
    const sitter = { x: FLAT_YARD_ORIGIN.x + 3.5 * CELL_PX, y: FLAT_YARD_ORIGIN.y + 5.5 * CELL_PX };

    it('reads the bench\'s model as drawn, and nothing off a seat', async () => {
        const props = new Camp3dProps(facts({ yard: MODEL_YARD }), campTestField(), textures(), { sheets, gardenDay: DAY, defs, models: modelSource({ bench: () => fakeModel(3) }) });
        try {
            await settle();
            const model = props.modelObjects().find(object => object.userData['instanceId'] === bench.instanceId)!;
            const box = new THREE.Box3();
            expect(props.seatBounds(sitter, box)).toBe(true);
            expect(box.equals(new THREE.Box3().setFromObject(model))).toBe(true);
            // The table's cell is no seat; nor is open ground.
            expect(props.seatBounds({ x: FLAT_YARD_ORIGIN.x + 3.5 * CELL_PX, y: FLAT_YARD_ORIGIN.y + 1.5 * CELL_PX }, box)).toBe(false);
            expect(box.isEmpty()).toBe(true);
            expect(props.seatBounds({ x: FLAT_YARD_ORIGIN.x + 0.5 * CELL_PX, y: FLAT_YARD_ORIGIN.y + 5.5 * CELL_PX }, box)).toBe(false);
        } finally {
            props.dispose();
        }
    });

    it('draws a seated leader over every vertex of the bench model it sits on', async () => {
        const field = campTestField();
        // A model taller than the bench's cell, so its top reaches past a card's usual nudge.
        const tall = () => {
            const root = new THREE.Group();
            root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 4, 1), new THREE.MeshStandardMaterial()));
            return root;
        };
        const props = new Camp3dProps(facts({ yard: MODEL_YARD }), field, textures(), { sheets, gardenDay: DAY, defs, models: modelSource({ bench: tall }) });
        try {
            await settle();
            const model = props.modelObjects().find(object => object.userData['instanceId'] === bench.instanceId)!;
            const feet = field.toWorld(sitter.x, sitter.y);
            const anchor = new THREE.Vector3(feet.x, feet.y, feet.z);
            for (const az of [-0.4, 0, 0.4]) {
                const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 200);
                camera.position.set(anchor.x + 6 * Math.sin(0.9) * Math.sin(az), anchor.y + 6 * Math.cos(0.9), anchor.z + 6 * Math.sin(0.9) * Math.cos(az));
                camera.lookAt(anchor);
                camera.updateMatrixWorld();
                props.faceView(az);
                const box = new THREE.Box3();
                expect(props.seatBounds(sitter, box)).toBe(true);
                const billboard = new PmdBillboard(idleSheet(), { facing: { x: 0, z: 1 } });
                billboard.setAnchor(anchor);
                billboard.clearDepthOf(box, camera);
                const depth = (p: THREE.Vector3) => -p.clone().applyMatrix4(camera.matrixWorldInverse).z;
                const card = depth(anchor.clone().addScaledVector(camera.position.clone().sub(anchor).normalize(), billboard.depthNudge));
                let nearest = Infinity;
                model.updateWorldMatrix(true, true);
                model.traverse(child => {
                    const mesh = child as THREE.Mesh;
                    if (!mesh.isMesh) return;
                    const position = mesh.geometry.getAttribute('position');
                    for (let i = 0; i < position.count; i++) nearest = Math.min(nearest, depth(new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld)));
                });
                expect(card, `az=${az}`).toBeLessThan(nearest);
                // Without the clearance the usual nudge would not have been enough for this model.
                expect(billboard.depthNudge).toBeGreaterThan(PMD_BILLBOARD_DEPTH_NUDGE);
                billboard.dispose();
            }
        } finally {
            props.dispose();
        }
    });
});

describe('Camp3dProps — the yard editor\'s looks (doc 77 §2.2, A2)', () => {
    const lambert = (mesh: THREE.Mesh) => mesh.material as THREE.MeshLambertMaterial;
    const pictureOf = (props: Camp3dProps, id: string) => props.pieceMeshes().find(mesh => mesh.userData['instanceId'] === id)!;

    it('lists the owner\'s standing pieces by instance id: a picture, or the model standing for it; never a decal or the dressing', async () => {
        const models = modelSource({ bench: () => fakeModel(2) });
        const dressing = [{ ...item('table', 0, 5), instanceId: 'camp-table' }];
        const props = new Camp3dProps(facts({ yard: MODEL_YARD, dressing }), campTestField(), textures(), { sheets, gardenDay: DAY, defs, models });
        await settle();
        const standing = props.editorStanding();
        expect([...standing.keys()].sort()).toEqual([bench.instanceId, card.instanceId, table.instanceId].sort());
        expect(standing.get(bench.instanceId)!.userData['model']).toBe('bench');
        expect(standing.get(card.instanceId)).toBe(pictureOf(props, card.instanceId));
        expect(props.editorYard()).toEqual({ layout: MODEL_YARD, origin: FLAT_YARD_ORIGIN });
        props.dispose();
    });

    it('leaves the lit piece exactly as drawn and fades the see-through one, cut scaled to match, giving the walk\'s look back exactly', async () => {
        const props = new Camp3dProps(facts(), campTestField(), textures(), { sheets, gardenDay: DAY, defs });
        await settle();
        const lit = lambert(pictureOf(props, card.instanceId));
        const faded = lambert(pictureOf(props, table.instanceId));
        const walk = (m: THREE.MeshLambertMaterial) => ({ color: m.color.getHex(), opacity: m.opacity, alphaTest: m.alphaTest, transparent: m.transparent, depthWrite: m.depthWrite });
        const before = [walk(lit), walk(faded)];
        props.setPieceLooks(card.instanceId, new Set([table.instanceId]));
        // The highlight is the scene's outline (`pieceObjects`), never a change to the piece.
        expect(walk(lit)).toEqual(before[0]);
        expect(props.pieceObjects(card.instanceId)).toEqual([pictureOf(props, card.instanceId)]);
        expect(faded.opacity).toBeCloseTo(HOME_3D.seeThrough.opacity, 6);
        expect(faded.alphaTest).toBeCloseTo(before[1].alphaTest * HOME_3D.seeThrough.opacity, 6);
        expect([faded.transparent, faded.depthWrite]).toEqual([true, false]);
        expect(props.pieceLooks()).toEqual({ lit: card.instanceId, faded: [table.instanceId] });
        props.setPieceLooks(null, new Set());
        expect([walk(lit), walk(faded)]).toEqual(before);
        props.dispose();
    });

    it('keeps a modelled piece its model while it is lit or faded: the same meshes, no picture, no second ask (owner 2026-11-20)', async () => {
        const models = modelSource({ bench: () => fakeModel(1) });
        const props = new Camp3dProps(facts({ yard: MODEL_YARD }), campTestField(), textures(), { sheets, gardenDay: DAY, defs, models });
        await settle();
        const model = props.modelObjects().find(object => object.userData['model'] === 'bench')!;
        let mesh!: THREE.Mesh;
        model.traverse(child => { if (!mesh && (child as THREE.Mesh).isMesh) mesh = child as THREE.Mesh; });
        const { geometry } = mesh;
        const shared = mesh.material as THREE.MeshStandardMaterial;
        const asked = models.asked.length;
        const counts = props.counts();
        // Its picture went when the model came: nothing is kept to swap back in.
        expect(props.pieceMeshes().filter(each => each.userData['instanceId'] === bench.instanceId)).toEqual([]);
        props.setPieceLooks(bench.instanceId, new Set());
        expect(props.pieceObjects(bench.instanceId)).toEqual([model]);
        expect([model.visible, model.parent, mesh.geometry, mesh.material]).toEqual([true, props.group, geometry, shared]);
        props.setPieceLooks(null, new Set([bench.instanceId]));
        // Faded in place, in its own copy of the library's material.
        const copy = mesh.material as THREE.MeshStandardMaterial;
        expect(copy).not.toBe(shared);
        expect(copy.opacity).toBeCloseTo(HOME_3D.seeThrough.opacity, 6);
        expect([copy.transparent, copy.depthWrite, shared.opacity, shared.transparent]).toEqual([true, false, 1, false]);
        expect([model.visible, mesh.geometry, props.pieceObjects(bench.instanceId)]).toEqual([true, geometry, [model]]);
        props.setPieceLooks(null, new Set());
        expect([copy.opacity, copy.transparent, copy.depthWrite]).toEqual([1, false, true]);
        expect(models.asked.length).toBe(asked);
        expect(props.pieceMeshes().filter(each => each.userData['instanceId'] === bench.instanceId)).toEqual([]);
        // The walk counts what it counted before the editor looked.
        expect(props.counts()).toEqual(counts);
        props.dispose();
    });

    it('fades the house by its sight lines in its own copies of a model\'s materials, and frees the copies with it', async () => {
        const house = fakeModel(1);
        const shared = (house.children[0].children[0] as THREE.Mesh).material as THREE.Material;
        const models = modelSource({ house_house: () => house });
        const props = new Camp3dProps(facts(), campTestField(), textures(), { sheets, gardenDay: DAY, defs, models });
        await settle();
        props.setHouseSeeThrough(() => true);
        expect(props.houseSeeThrough).toBe(true);
        const own = (house.children[0].children[0] as THREE.Mesh).material as THREE.Material;
        expect(own).not.toBe(shared);
        expect([own.opacity, own.transparent, own.depthWrite]).toEqual([HOME_3D.seeThrough.opacity, true, false]);
        expect(shared.opacity).toBe(1);
        props.setHouseSeeThrough(() => false);
        expect(props.houseSeeThrough).toBe(false);
        expect([own.opacity, own.transparent, own.depthWrite]).toEqual([1, false, true]);
        const freed = vi.spyOn(own, 'dispose');
        props.dispose();
        expect(freed).toHaveBeenCalled();
    });

    it('never fades a house that is not drawn', () => {
        const props = new Camp3dProps(facts(), campTestField(), textures(), { sheets, gardenDay: DAY, defs });
        // The plain house waits for its picture, hidden.
        const hides = vi.fn(() => true);
        props.setHouseSeeThrough(hides);
        expect(props.houseSeeThrough).toBe(false);
        props.dispose();
    });
});

describe('Camp3dProps — a restage per piece (doc 77 §2.2, A3)', () => {
    /** A model source whose answers wait until the spec gives them: `answer(id)` hands out the next model for `id` (or the placeholder). */
    function heldSource(shipped: Record<string, () => THREE.Object3D> = {}) {
        const waiting: { id: string; placeholder: THREE.Object3D; resolve: (model: THREE.Object3D) => void }[] = [];
        const source: Camp3dModelSource = {
            load: (id, placeholder) => new Promise(resolve => waiting.push({ id, placeholder, resolve })),
        };
        const answer = async (id?: string) => {
            for (let n = waiting.length - 1; n >= 0; n--) {
                const ask = waiting[n];
                if (id !== undefined && ask.id !== id) continue;
                waiting.splice(n, 1);
                const make = shipped[ask.id];
                ask.resolve(make ? make() : ask.placeholder);
            }
            await settle();
        };
        return { source, waiting, answer };
    }

    const benchAt = (props: Camp3dProps) => props.modelObjects().find(object => object.userData['model'] === 'bench');

    it('keeps the house, the sign and every unchanged piece, and asks only for what moved', async () => {
        const models = modelSource({ bench: () => fakeModel(2), house_house: () => fakeModel(1) });
        const props = new Camp3dProps(facts({ yard: MODEL_YARD }), campTestField(), textures(), { sheets, gardenDay: DAY, defs, models });
        await settle();
        const house = props.modelObjects().find(object => object.userData['model'] === 'house_house')!;
        const bench0 = benchAt(props)!;
        const cardMesh = props.pieceMeshes().find(mesh => mesh.userData['instanceId'] === card.instanceId)!;
        const sign = props.group.getObjectByName('camp-3d-sign');
        const asked = models.asked.length;
        // The card moved a cell; the rest is the same yard in a new object, as the editor store writes it.
        const moved: RoomLayout = { ...MODEL_YARD, placed: MODEL_YARD.placed.map(each => (each === card ? { ...card, x: 2 } : each)) };
        await props.restage(facts({ yard: moved }), DAY);
        expect(models.asked.slice(asked)).toEqual([]);
        expect(benchAt(props)).toBe(bench0);
        expect(props.modelObjects()).toContain(house);
        expect(props.group.getObjectByName('camp-3d-sign')).toBe(sign);
        const cardNow = props.pieceMeshes().find(mesh => mesh.userData['instanceId'] === card.instanceId)!;
        expect(cardNow).not.toBe(cardMesh);
        expect(cardMesh.parent).toBeNull();
        expect(cardNow.position.x).toBeGreaterThan(cardMesh.position.x);
        expect(props.counts()).toMatchObject({ pieces: 5, models: 2, house: true, sign: true });
        // The same yard again builds nothing; a turned bench asks again for its slot alone.
        await props.restage(facts({ yard: { ...moved } }), DAY);
        expect(props.pieceMeshes().find(mesh => mesh.userData['instanceId'] === card.instanceId)).toBe(cardNow);
        const turned: RoomLayout = { ...moved, placed: moved.placed.map(each => (each === bench ? { ...bench, rot: 2 as const } : each)) };
        await props.restage(facts({ yard: turned }), DAY);
        expect(models.asked.slice(asked)).toEqual(['bench']);
        expect(benchAt(props)).not.toBe(bench0);
        expect(bench0.parent).toBeNull();
        expect(benchAt(props)!.children[0].rotation.y).toBeCloseTo(-Math.PI, 12);
        expect(props.editorYard().layout).toBe(turned);
        props.dispose();
    });

    it('keeps a moved piece\'s model up until its replacement has answered, and never shows the new one\'s picture meanwhile', async () => {
        const { source, answer } = heldSource({ bench: () => fakeModel(2) });
        const props = new Camp3dProps(facts({ yard: MODEL_YARD }), campTestField(), textures(), { sheets, gardenDay: DAY, defs, models: source });
        await answer();
        const old = benchAt(props)!;
        const counts = props.counts();
        const blobs = props.blobs();
        const moved: RoomLayout = { ...MODEL_YARD, placed: MODEL_YARD.placed.map(each => (each === bench ? { ...bench, x: 1 } : each)) };
        let settled = false;
        void props.restage(facts({ yard: moved }), DAY).then(() => { settled = true; });
        await settle();
        // Asked, not answered: the old model stands, the new placeholder is out of the group.
        expect(settled).toBe(false);
        expect(old.parent).toBe(props.group);
        const fresh = props.pieceMeshes().filter(mesh => mesh.userData['instanceId'] === bench.instanceId);
        expect(fresh).toHaveLength(1);
        expect(fresh[0].parent).toBeNull();
        expect(props.editorStanding().get(bench.instanceId)).toBe(old);
        expect(props.counts()).toEqual(counts);
        expect(props.blobs()).toEqual(blobs);
        await answer('bench');
        expect(settled).toBe(true);
        const now = benchAt(props)!;
        expect(now).not.toBe(old);
        expect(old.parent).toBeNull();
        expect(now.parent).toBe(props.group);
        expect(now.position.x).toBeLessThan(old.position.x);
        expect(props.modelObjects().filter(object => object.userData['instanceId'] === bench.instanceId)).toEqual([now]);
        expect(props.counts()).toEqual(counts);
        expect(props.blobs()).not.toEqual(blobs);
        props.dispose();
    });

    it('takes a removed piece down at once, with its blob, fire and lamp, and tells the scene', async () => {
        const restood = vi.fn();
        const lit: RoomLayout = { ...YARD, placed: [...YARD.placed, item('lantern_stone', 0, 0), item('explorer_campfire_set', 4, 4)] };
        const props = new Camp3dProps(facts({ yard: lit }), campTestField(), textures(), { sheets, gardenDay: DAY, defs, restood });
        await settle();
        expect(props.counts().fires).toBe(1);
        const lamps = props.lampSources().length;
        expect(lamps).toBeGreaterThan(1);
        const blobs = props.blobs().length;
        const fire = props.group.getObjectByName('camp-3d-fire')!;
        await props.restage(facts({ yard: { ...lit, placed: lit.placed.slice(0, -1) } }), DAY);
        expect(props.counts().fires).toBe(0);
        expect(fire.parent).toBeNull();
        expect(props.lampSources().length).toBe(lamps - 1);
        expect(props.blobs().length).toBe(blobs - 1);
        expect(restood).toHaveBeenLastCalledWith({ fires: true });
        // A campfire placed again burns again, at the scene's hour and preset.
        props.applyFireGraphics(graphicsPreset('low'));
        await props.restage(facts({ yard: lit }), DAY);
        expect(props.counts().fires).toBe(1);
        const light = props.group.getObjectByName('camp-3d-fire')!.children.find(child => child instanceof THREE.PointLight)!;
        expect(light.visible).toBe(false);
        expect(restood).toHaveBeenLastCalledWith({ fires: true });
        props.dispose();
    });

    it('drops a rebuild a newer restage overtakes, and one the yard went back on, without ever standing it', async () => {
        const { source, waiting, answer } = heldSource({ bench: () => fakeModel(1) });
        const props = new Camp3dProps(facts({ yard: MODEL_YARD }), campTestField(), textures(), { sheets, gardenDay: DAY, defs, models: source });
        await answer();
        const old = benchAt(props)!;
        const at = (x: number): RoomLayout => ({ ...MODEL_YARD, placed: MODEL_YARD.placed.map(each => (each === bench ? { ...bench, x } : each)) });
        void props.restage(facts({ yard: at(1) }), DAY);
        const first = props.pieceMeshes().find(mesh => mesh.userData['instanceId'] === bench.instanceId)!;
        const freed = vi.spyOn(first.geometry, 'dispose');
        void props.restage(facts({ yard: at(0) }), DAY);
        expect(freed).toHaveBeenCalled();
        expect(waiting).toHaveLength(2);
        // Back where it stood: the waiting rebuild goes, the model never moved.
        const done = props.restage(facts({ yard: MODEL_YARD }), DAY);
        await answer('bench');
        await done;
        expect(benchAt(props)).toBe(old);
        expect(props.modelObjects().filter(object => object.userData['instanceId'] === bench.instanceId)).toEqual([old]);
        expect(props.pieceMeshes().filter(mesh => mesh.userData['instanceId'] === bench.instanceId)).toEqual([]);
        props.dispose();
    });

    it('draws a rebuilt piece in the editor\'s looks under the same id: lit as its model, a faded neighbour faded', async () => {
        const models = modelSource({ bench: () => fakeModel(1) });
        const props = new Camp3dProps(facts({ yard: MODEL_YARD }), campTestField(), textures(), { sheets, gardenDay: DAY, defs, models });
        await settle();
        props.setPieceLooks(bench.instanceId, new Set([card.instanceId]));
        const moved: RoomLayout = {
            ...MODEL_YARD,
            placed: MODEL_YARD.placed.map(each => (each === bench ? { ...bench, x: 1 } : each === card ? { ...card, x: 2 } : each)),
        };
        await props.restage(facts({ yard: moved }), DAY);
        const model = benchAt(props)!;
        expect(model.visible).toBe(true);
        expect(props.pieceObjects(bench.instanceId)).toEqual([model]);
        const cardMesh = props.pieceMeshes().find(mesh => mesh.userData['instanceId'] === card.instanceId)!;
        expect((cardMesh.material as THREE.Material).opacity).toBeCloseTo(HOME_3D.seeThrough.opacity, 6);
        expect(props.pieceLooks()).toEqual({ lit: bench.instanceId, faded: [card.instanceId] });
        props.setPieceLooks(null, new Set());
        expect(model.visible).toBe(true);
        expect((cardMesh.material as THREE.Material).opacity).toBe(1);
        props.dispose();
    });

    it('frees a rebuild still waiting on its model, and its fire, when the props go', async () => {
        const { source, answer } = heldSource();
        const props = new Camp3dProps(facts(), campTestField(), textures(), { sheets, gardenDay: DAY, defs, models: source });
        await answer();
        void props.restage(facts({ yard: { ...YARD, placed: [...YARD.placed, item('explorer_campfire_set', 4, 4)] } }), DAY);
        const waiting = props.pieceMeshes().at(-1)!;
        expect(waiting.parent).toBeNull();
        const freed = vi.spyOn(waiting.geometry, 'dispose');
        props.dispose();
        expect(freed).toHaveBeenCalled();
        await answer();
        expect(props.counts().fires).toBe(0);
    });
});

describe('Camp3dProps — the room\'s heights and seats in the yard (owner playtest 2026-11-20)', () => {
    /** A file as the library hands one back: a box `w × h × w` in its own units, base on y = 0, at its row's scale. */
    function file(w: number, h: number, scale = 1): THREE.Object3D {
        const holder = new THREE.Group();
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), new THREE.MeshBasicMaterial());
        mesh.position.y = h / 2;
        holder.add(mesh);
        holder.scale.setScalar(scale);
        return holder;
    }
    const at = (props: Camp3dProps, id: string) => props.modelObjects().find(object => object.userData['instanceId'] === id)!;
    const topOf = (object: THREE.Object3D) => new THREE.Box3().setFromObject(object).max.y;

    const drift: PlacedItem = { instanceId: 'drift-yard', furnitureId: 'driftwood_table', x: 1, y: 1, rot: 0, layer: 'object' };
    const candle: PlacedItem = { instanceId: 'candle-yard', furnitureId: 'candle', x: 2, y: 2, rot: 0, layer: 'surface' };
    const stump: PlacedItem = { instanceId: 'stump-yard', furnitureId: 'stump_table', x: 4, y: 1, rot: 0, layer: 'object' };
    const TABLE_YARD: RoomLayout = { id: EXTERIOR_ID, w: 8, h: 6, placed: [drift, candle, stump] };

    it('names a slot for the candle on a yard table, and fits the driftwood table as the room does', () => {
        expect(camp3dPieceModelId(candle, null)).toBe('candle');
        const pieces = camp3dYardPieces(TABLE_YARD, FLAT_YARD_ORIGIN, campTestField());
        const table = pieces.find(entry => entry.piece.instanceId === drift.instanceId)!.model!;
        expect(table.fitted).toBe(true);
        expect(table.spot?.topH).toBeCloseTo(0.85 * HOME_3D.cellWorld);
        const seat = pieces.find(entry => entry.piece.instanceId === candle.instanceId)!.model!;
        expect(seat.spot?.on).toBe(drift.instanceId);
        // A yard row sized by its registry row is fitted all the same (owner 2026-11-24), its top held.
        const own = pieces.find(entry => entry.piece.instanceId === stump.instanceId)!.model!;
        expect(own.fitted).toBe(true);
        expect(own.spot?.topH).toBeCloseTo(0.85 * HOME_3D.cellWorld);
    });

    it('stands every table a crate high and the candle on the driftwood table\'s real top, as models, never cards', async () => {
        const models = modelSource({
            // A low table, so its top is not the height a candle stands at with no table under it.
            driftwood_table: () => file(1, 0.3),
            candle: () => file(0.3, 0.5),
            // The stump table at its row's own size (1.5 units): far taller than a Pokémon until it is held.
            stump_table: () => file(1, 1, MODEL_REGISTRY.stump_table.scale),
        });
        const props = new Camp3dProps(facts({ yard: TABLE_YARD }), campTestField(), textures(), { sheets, gardenDay: DAY, models });
        await props.settled();
        await settle();
        const ids = [drift.instanceId, candle.instanceId, stump.instanceId];
        expect(props.pieceMeshes().filter(mesh => ids.includes(mesh.userData['instanceId'] as string) && mesh.parent)).toEqual([]);
        const table = at(props, drift.instanceId);
        const top = topOf(table);
        // Fitted to its 2×2 footprint as the room fits it: 0.99 of a unit across, so 0.297 high.
        expect(top).toBeCloseTo(flatHeight + 0.3 * FURNITURE_3D_FIT.footprintFill, 6);
        expect(topOf(at(props, stump.instanceId))).toBeCloseTo(flatHeight + 0.85 * HOME_3D.cellWorld, 6);
        // The candle's feet on that top, over the table's own box.
        const lit = at(props, candle.instanceId);
        const box = new THREE.Box3().setFromObject(table);
        expect(new THREE.Box3().setFromObject(lit).min.y).toBeCloseTo(top, 6);
        expect(lit.position.x).toBeGreaterThanOrEqual(box.min.x);
        expect(lit.position.x).toBeLessThanOrEqual(box.max.x);
        expect(lit.position.z).toBeGreaterThanOrEqual(box.min.z);
        expect(lit.position.z).toBeLessThanOrEqual(box.max.z);
        props.dispose();
    });

    it('holds a long-legged driftwood table to a crate\'s height, and the candle on it', async () => {
        const models = modelSource({ driftwood_table: () => file(1, 1), candle: () => file(0.3, 0.5) });
        const props = new Camp3dProps(facts({ yard: TABLE_YARD }), campTestField(), textures(), { sheets, gardenDay: DAY, models });
        await props.settled();
        await settle();
        const top = topOf(at(props, drift.instanceId));
        expect(top).toBeCloseTo(flatHeight + 0.85 * HOME_3D.cellWorld, 6);
        expect(new THREE.Box3().setFromObject(at(props, candle.instanceId)).min.y).toBeCloseTo(top, 6);
        props.dispose();
    });

    it('stands the candle table high over the ground while its table has no model', async () => {
        const models = modelSource({ candle: () => file(0.3, 0.5) });
        const props = new Camp3dProps(facts({ yard: TABLE_YARD }), campTestField(), textures(), { sheets, gardenDay: DAY, models });
        await props.settled();
        expect(at(props, candle.instanceId).position.y).toBeCloseTo(flatHeight + 0.85 * HOME_3D.cellWorld, 6);
        props.dispose();
    });
});

describe("Sudowoodo's stand (owner playtest 2026-11-21)", () => {
    /** The stand's point (`waresStandPoint`): in front of where Sudowoodo stands. */
    const WARES = { x: 220, y: 241 };

    it("stands the operator's model on its point, its front to the camp's open front, never turning", async () => {
        const field = campTestField();
        const models = modelSource({ [WARES_STALL_MODEL]: () => fakeModel(1) });
        const props = new Camp3dProps(facts({ yard: null, house: null, sign: null, wares: WARES }), field, textures(), { sheets, gardenDay: DAY, defs, models });
        // Not one of the asks the first frame waits on (`settled`): it comes when it comes.
        await props.settled();
        await settle();
        expect(models.asked).toEqual([WARES_STALL_MODEL]);
        const stand = props.wares!;
        expect(stand.parent).toBe(props.group);
        expect(stand.userData['model']).toBe(WARES_STALL_MODEL);
        const feet = field.toWorld(WARES.x, WARES.y);
        expect(stand.position.toArray()).toEqual([feet.x, feet.y, feet.z]);
        expect(stand.rotation.y).toBe(0);
        // It casts the sun's shadow as every model does.
        let casts = false;
        stand.traverse(child => { casts ||= (child as THREE.Mesh).isMesh === true && child.castShadow; });
        expect(casts).toBe(true);
        // It never turns to the view as a card does.
        props.faceView(0.7);
        expect(stand.rotation.y).toBe(0);
        expect(props.counts()).toMatchObject({ models: 1 });
        props.dispose();
    });

    it('draws nothing in its place while the model is missing: no box, no card', async () => {
        const models = modelSource();
        const props = new Camp3dProps(facts({ yard: null, house: null, sign: null, wares: WARES }), campTestField(), textures(), { sheets, gardenDay: DAY, defs, models });
        // Not one of the asks the first frame waits on (`settled`): it comes when it comes.
        await props.settled();
        await settle();
        expect(models.asked).toEqual([WARES_STALL_MODEL]);
        expect(props.wares).toBeNull();
        expect(props.cardMeshes()).toEqual([]);
        expect(props.counts()).toMatchObject({ models: 0, pieces: 0 });
        props.dispose();
    });

    it('asks for no stand on a camp with no stall (a visit, a lot view)', async () => {
        const models = modelSource({ [WARES_STALL_MODEL]: () => fakeModel(1) });
        const props = new Camp3dProps(facts({ yard: null, house: null, sign: null }), campTestField(), textures(), { sheets, gardenDay: DAY, defs, models });
        // Not one of the asks the first frame waits on (`settled`): it comes when it comes.
        await props.settled();
        await settle();
        expect(models.asked).toEqual([]);
        expect(props.wares).toBeNull();
        props.dispose();
    });

    it('a click on the stand is the point it hit, beside the walk-up the plot then walks to', async () => {
        const models = modelSource({ [WARES_STALL_MODEL]: () => fakeModel(1) });
        const props = new Camp3dProps(facts({ yard: null, house: null, sign: null, wares: WARES }), campTestField(), textures(), { sheets, gardenDay: DAY, defs, models });
        // Not one of the asks the first frame waits on (`settled`): it comes when it comes.
        await props.settled();
        await settle();
        props.group.updateMatrixWorld(true);
        const centre = new THREE.Box3().setFromObject(props.wares!).getCenter(new THREE.Vector3());
        const ray = new THREE.Raycaster(centre.clone().add(new THREE.Vector3(0, 0, 6)), new THREE.Vector3(0, 0, -1));
        const hit = props.walkHit(ray)!;
        expect(hit.piece).toBeNull();
        // Within one walk-up radius of the stand: the plot's `clickTargetAt` names the Wares there.
        expect(Math.hypot(hit.point.x - WARES.x, hit.point.y - WARES.y)).toBeLessThan(56);
        props.dispose();
    });
});

describe('Camp3dProps — a yard grown round its pieces (#4606)', () => {
    it('stands the grown yard, and every piece on the spot it stood on', async () => {
        const well = item('well', 0, 5);
        const pot = item('pot', 5, 5);
        const small: RoomLayout = { id: EXTERIOR_ID, w: 7, h: 7, placed: [well, pot] };
        // The same yard bought up to 9×9: a cell more round every side, so
        // every piece is a cell right and down on a grid whose top-left moved
        // a cell up and left (`growHomeRooms`).
        const grown: RoomLayout = { id: EXTERIOR_ID, w: 9, h: 9, placed: small.placed.map(each => ({ ...each, x: each.x + 1, y: each.y + 1 })) };
        const grownOrigin = { x: FLAT_YARD_ORIGIN.x - CELL_PX, y: FLAT_YARD_ORIGIN.y - CELL_PX };
        // The grown yard is the one the props stand, the dressing left out.
        const dressing = [{ ...item('table', 0, 0), instanceId: 'camp-table' }];
        const props = new Camp3dProps(facts({ yard: grown, yardOrigin: grownOrigin, dressing }), campTestField(), textures(), { sheets, gardenDay: DAY, defs });
        await settle();
        expect(props.editorYard()).toEqual({ layout: grown, origin: grownOrigin });
        props.dispose();
        // The spot each piece stands on, world units: the same on both yards.
        const field = campTestField();
        const spots = (yard: RoomLayout, origin: { readonly x: number; readonly y: number }) =>
            camp3dYardPieces(yard, origin, field, { gardenDay: DAY, defs }).map(entry => [entry.piece.instanceId, entry.piece.x, entry.piece.z] as const);
        const was = spots(small, FLAT_YARD_ORIGIN);
        const now = spots(grown, grownOrigin);
        expect(now.map(([id]) => id)).toEqual(was.map(([id]) => id));
        expect(was.map(([id]) => id)).toEqual([well.instanceId, pot.instanceId]);
        for (const [index, [, x, z]] of now.entries()) {
            expect(x).toBeCloseTo(was[index][1], 9);
            expect(z).toBeCloseTo(was[index][2], 9);
        }
        // A spot is the piece's own: the two stand apart.
        expect(was[1][1] - was[0][1]).toBeGreaterThan(0);
    });
});

describe('Camp3dProps: a yard model\'s contact shadow (owner 2026-11-23: "some plants / pot floats in the air it seems")', () => {
    it('lays a fitted model\'s blob under the middle of its base, not on its picture\'s contact line in front of it', async () => {
        const tall = item('plant_tall', 2, 1);
        const yard: RoomLayout = { id: EXTERIOR_ID, w: 6, h: 6, placed: [tall] };
        const models: Camp3dModelSource = {
            load: () => Promise.resolve(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial())),
        };
        const field = campTestField();
        const props = new Camp3dProps(facts({ yard, house: null, sign: null }), field, textures(), { sheets, gardenDay: DAY, defs, models });
        await settle();
        await props.settled();
        const model = props.group.getObjectByName('camp-3d-model:plant_tall')!;
        expect(model).toBeDefined();
        const middle = new THREE.Box3().setFromObject(model).getCenter(new THREE.Vector3());
        const picture = camp3dYardPieces(yard, FLAT_YARD_ORIGIN, field)[0].piece;
        const blobs = props.blobs();
        expect(blobs).toHaveLength(1);
        expect(blobs[0].x).toBeCloseTo(middle.x, 6);
        expect(blobs[0].z).toBeCloseTo(middle.z, 6);
        // The picture's blob is at the front of its two-cell footprint: most of a cell off the model.
        expect(picture.kind === 'card' && Math.abs(picture.shadow!.z - middle.z)).toBeGreaterThan(0.6 * HOME_3D.cellWorld);
        props.dispose();
    });
});
