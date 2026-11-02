import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import type { PlotFacts } from '../../core/services/home/camp-3d-walk.service';
import { CAMP_3D } from '../../shared/config/camp-3d.config';
import { PLOT_SIGN_ART } from '../../shared/config/friend-plots';
import { FURNITURE_REGISTRY, getFurnitureDef, type FurnitureDef } from '../../shared/config/furniture-registry';
import { CELL_PX } from '../../shared/lib/home/furniture-draw';
import { flowerLook, plantedFlower, type FlowerState } from '../../shared/lib/home/garden';
import { EXTERIOR_ID, type PlacedItem, type RoomLayout } from '../../shared/lib/home/placement';
import { ObjectFrameType } from '../../shared/types/dungeon-object-types';
import { campTestField, FLAT_VALUE, FLAT_YARD_ORIGIN } from '../../../testing/camp-3d-field';
import type { Home3dArt, Home3dSheetLookup } from '../home-3d/home-3d-art';
import { home3dPieces, HOME_3D_WORLD_PER_PX, type Home3dDefLookup } from '../home-3d/home-3d-layout';
import type { Home3dTextureSource } from '../home-3d/home-3d-room';
import { Camp3dProps, camp3dHouseUpright, camp3dSignCard, camp3dYardPieces } from './camp-3d-props';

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
        house: { sheet: 'House_Plain', w: 96, h: 112, door: { x: 144, y: 136 } },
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
    it('draws one mesh a piece, the house, the sign, and every contact shadow as ONE instanced mesh', async () => {
        const props = new Camp3dProps(facts(), campTestField(), textures(), { sheets, gardenDay: DAY, defs });
        await settle();
        const counts = props.counts();
        expect(counts.pieces).toBe(3);
        expect(counts.house).toBe(true);
        expect(counts.sign).toBe(true);
        const shadows = props.group.getObjectByName('camp-3d-shadows') as THREE.InstancedMesh;
        expect(shadows).toBeInstanceOf(THREE.InstancedMesh);
        // The card and the box cast one; the flower bed does not.
        expect(counts.shadows).toBe(2);
        // Each blob just over the flat square.
        const matrix = new THREE.Matrix4();
        const at = new THREE.Vector3();
        for (let index = 0; index < shadows.count; index++) {
            shadows.getMatrixAt(index, matrix);
            at.setFromMatrixPosition(matrix);
            // An instance matrix is Float32.
            expect(at.y).toBeCloseTo(flatHeight + CAMP_3D.view.shadowLift, 6);
        }
        props.dispose();
    });

    it('tints a flower by its look, and stands the house where its door is', async () => {
        const field = campTestField();
        const props = new Camp3dProps(facts(), field, textures(), { sheets, gardenDay: DAY, defs });
        await settle();
        const bed = props.pieceMeshes().find(mesh => mesh.userData['instanceId'] === flower.instanceId)!;
        expect((bed.material as THREE.MeshBasicMaterial).color.getHex()).toBe(new THREE.Color(flowerLook(flower, DAY)!.tint).getHex());
        expect(bed.userData['flower']).toBe(flowerLook(flower, DAY)!.stage);
        const house = props.group.getObjectByName('camp-3d-house') as THREE.Mesh;
        expect(house.visible).toBe(true);
        expect(house.position.y).toBeCloseTo(field.heightAt(144, 136), 12);
        props.dispose();
    });

    it('hides the contact shadows on Light and shows them again on Full', () => {
        const props = new Camp3dProps(facts(), campTestField(), textures(), { sheets, defs });
        const shadows = props.group.getObjectByName('camp-3d-shadows')!;
        props.setShadowsVisible(false);
        expect(shadows.visible).toBe(false);
        props.setShadowsVisible(true);
        expect(shadows.visible).toBe(true);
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
        const props = new Camp3dProps(facts({ yard: null, sign: null, house: { sheet: 'Missing', w: 96, h: 112, door: { x: 144, y: 136 } } }),
            campTestField(), textures(), { sheets, defs });
        expect(props.counts()).toEqual({ pieces: 0, shadows: 0, house: false, sign: false });
        props.dispose();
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
