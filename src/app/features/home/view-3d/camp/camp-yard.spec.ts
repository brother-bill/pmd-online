import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { CRAFTING_TABLE_PIECE } from '../../../../shared/config/crafting-table-piece';
import type { DecorPiece } from '../rooms/pack-room-decor';
import { NATURE_FILE } from '../rooms/pack-yard';
import type { CampStage } from '../rooms/yard-camp-stage';
import type { PlotTap } from '../../services/plot-scene-source';
import { BED_IDS } from './camp-3d-garden';
import { CampYard, campAround } from './camp-yard';

/** A box a meter wide, `height` high and half a meter deep, as a file with one mesh. */
function model(height: number, material = 'wood'): string {
    const box = new THREE.BoxGeometry(1, height, 0.5).translate(0, height / 2, 0);
    const position = box.getAttribute('position').array as Float32Array;
    const normal = box.getAttribute('normal').array as Float32Array;
    const uv = box.getAttribute('uv').array as Float32Array;
    const index = Uint16Array.from(box.getIndex()!.array);
    const parts = [position, normal, uv, index].map(each => Buffer.from(each.buffer, each.byteOffset, each.byteLength));
    let at = 0;
    const bufferViews = parts.map(({ byteLength }) => ({ buffer: 0, byteLength, byteOffset: (at += byteLength) - byteLength }));
    return JSON.stringify({
        asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
        meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
        materials: [{ name: material, pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1] } }],
        accessors: [
            { bufferView: 0, componentType: 5126, count: 24, type: 'VEC3', min: [-0.5, 0, -0.25], max: [0.5, height, 0.25] },
            { bufferView: 1, componentType: 5126, count: 24, type: 'VEC3' },
            { bufferView: 2, componentType: 5126, count: 24, type: 'VEC2' },
            { bufferView: 3, componentType: 5123, count: 36, type: 'SCALAR' },
        ],
        bufferViews, buffers: [{ byteLength: at, uri: `data:application/octet-stream;base64,${Buffer.concat(parts).toString('base64')}` }],
    });
}

const piece = (name: string, x: number, z: number): DecorPiece => ({ id: name, file: NATURE_FILE, name, x, y: 0, z, turn: 0, on: null });

function camp() {
    const scene = new THREE.Scene();
    const stage = {
        scene,
        // 32 pixels a unit, the yard's ground a little up.
        field: { worldPerPx: 1 / 32, heightAt: () => 0.25 },
        lamps: { yard: [], handOut: vi.fn() },
        props: { walkHit: vi.fn(() => null), editorYard: () => ({ layout: { w: 7, h: 7, placed: [] }, origin: { x: 100, y: 60 } }) },
    } as unknown as CampStage;
    const request = vi.fn(async (url: string) => (url.includes('missing') ? new Response('', { status: 404 }) : new Response(model(url.includes('mat') ? 0.05 : url.includes('Stool') ? 0.45 : 1, url.includes('lantern') ? 'Emission' : 'wood'))));
    return { scene, stage, request: request as unknown as typeof fetch };
}

describe('the packs’ pieces in the camp', () => {
    it('stand in the yard at the size of its cells, and are solid unless they lie flat', async () => {
        const { scene, stage, request } = camp();
        const yard = new CampYard(stage, request);
        const walls = await yard.show([piece('crate', 2, -1), piece('mat', -2, 0), piece('missing', 0, 0)]);
        expect(walls).toHaveLength(1);
        expect(walls![0].minX).toBeCloseTo(1.5);
        expect(walls![0].maxX).toBeCloseTo(2.5);
        expect(walls![0].minZ).toBeCloseTo(-1.25);
        const box = new THREE.Box3().setFromObject(scene, true);
        // The yard's middle is at (100 + 56, 60 + 56) of the camp's pixels.
        expect(box.min.x).toBeCloseTo((156 - 2.5 * 16) / 32);
        expect(box.max.x).toBeCloseTo((156 + 2.5 * 16) / 32);
        expect(box.min.y).toBeCloseTo(0.25);
        expect(box.max.y).toBeCloseTo(0.75);
        yard.dispose();
        expect(scene.children).toEqual([]);
    });

    it('say where to sit on a seat, and that the rest is none', async () => {
        const { stage, request } = camp();
        const yard = new CampYard(stage, request);
        const [crate, stool] = (await yard.show([piece('crate', 2, -1), piece('Stool_1', 0, 2)]))!;
        expect(crate.seat).toBeUndefined();
        const seat = stool.seat!({ x: 0, z: 5 })!;
        // On its top, inside its edges, on the side it was come from; it has no back to look away from.
        expect(seat.x).toBeCloseTo(0, 1);
        expect(seat.z).toBeGreaterThan(1.9);
        expect(seat.z).toBeLessThan(2.25);
        expect(seat).toMatchObject({ faceX: 0, faceZ: 0 });
        // Half a unit of the camp is a meter.
        expect(seat.lift).toBeGreaterThan(0.2);
        expect(seat.lift).toBeLessThan(0.26);
    });

    it('say which is a Crafting Table, and that a click is on it only with none of them before it', async () => {
        const bench = CRAFTING_TABLE_PIECE.name;
        const { stage, request } = camp();
        const yard = new CampYard(stage, request);
        const [crate, table] = (await yard.show([piece('crate', 0, 2), piece(bench, 0, -1)]))!;
        expect(crate.table).toBeUndefined();
        expect(table).toMatchObject({ table: bench, minZ: expect.closeTo(-1.25), maxZ: expect.closeTo(-0.75) });
        // The yard's middle, and half a unit of the camp to a meter.
        const at = (x: number, y: number, z: number) => new THREE.Vector3(156 / 32 + x / 2, 0.25 + y / 2, 116 / 32 + z / 2);
        const walkHit = vi.mocked(stage.props.walkHit);
        const pick = (ray: THREE.Raycaster) => (stage.yardPick ?? stage.props).walkHit(ray);
        const look = (from: THREE.Vector3, to: THREE.Vector3) => pick(new THREE.Raycaster(from, to.clone().sub(from).normalize()));
        // In the camp's own pixels, 16 to a cell.
        expect(look(at(0, 5, -1), at(0, 0, -1))).toEqual({ point: { x: expect.closeTo(156), y: expect.closeTo(100) }, piece: null, table: bench });
        // The camp is asked for what stands nearer than that, and that is what was meant.
        const ray = new THREE.Raycaster(at(0, 5, -1), new THREE.Vector3(0, -1, 0));
        const sign: PlotTap = { point: { x: 1, y: 2 }, piece: null };
        walkHit.mockImplementation(asked => (asked.far < 2.01 ? sign : null));
        expect(pick(ray)).toBe(sign);
        walkHit.mockReturnValue(null);
        expect(ray.far).toBe(Number.POSITIVE_INFINITY);
        expect(look(at(0, 0.5, 6), at(0, 0.5, -1))).toBeNull();
        expect(look(at(3, 5, -1), at(3, 0, -1))).toBeNull();
        await yard.show([piece('crate', 0, 2)]);
        expect(look(at(0, 5, -1), at(0, 0, -1))).toBeNull();
        await yard.show([piece(bench, 0, 0)]);
        expect(look(at(0, 5, 0), at(0, 0, 0))).toMatchObject({ table: bench });
        yard.dispose();
        expect(look(at(0, 5, 0), at(0, 0, 0))).toBeNull();
    });

    it('hand their lamps to the camp, one a piece, and take them back', async () => {
        const { stage, request } = camp();
        const yard = new CampYard(stage, request);
        await yard.show([piece('crate', 2, -1), piece('lantern', 0, 0)]);
        const [lamp, ...others] = stage.lamps.yard;
        expect(others).toEqual([]);
        // In the middle of the lantern, half a meter over the yard's ground.
        expect(stage.lamps.handOut).toHaveBeenCalled();
        expect(lamp).toMatchObject({ id: 'lantern', x: expect.closeTo(156 / 32), y: expect.closeTo(0.5), z: expect.closeTo(116 / 32), ground: 0.25 });
        expect(lamp.light.distance).toBeGreaterThan(1);
        expect(lamp.light.flicker).toBe(false);
        yard.dispose();
        expect(stage.lamps.yard).toEqual([]);
    });

    it('show only what was asked for last, and nothing when all was put away', async () => {
        const { scene, stage, request } = camp();
        const yard = new CampYard(stage, request);
        const [first, second] = await Promise.all([yard.show([piece('crate', 0, 0)]), yard.show([piece('crate', 3, 3)])]);
        expect(first).toBeNull();
        expect(second).toHaveLength(1);
        expect(await yard.show([])).toEqual([]);
        expect(new THREE.Box3().setFromObject(scene, true).isEmpty()).toBe(true);
    });
});

describe('the camp round the yard while it is furnished', () => {
    it('is copies at the packs’ size that leave the camp as it was when they are freed', () => {
        const { scene, stage } = camp();
        const props = new THREE.Group();
        props.name = 'camp-3d-props';
        const material = new THREE.MeshStandardMaterial();
        const patch = (): void => undefined;
        material.onBeforeCompile = patch;
        const house = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
        house.position.set(156 / 32, 0.75, 116 / 32);
        const hidden = house.clone();
        hidden.visible = false;
        props.add(house, hidden);
        const sky = new THREE.Mesh(new THREE.SphereGeometry(9), new THREE.MeshBasicMaterial());
        sky.name = 'camp-3d-sky';
        scene.add(props, sky);
        const freed = vi.fn();
        house.geometry.addEventListener('dispose', freed);
        material.addEventListener('dispose', freed);

        const around = campAround(stage)!;
        around.group.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(around.group, true);
        // A unit of the camp is two of its cells: two meters, over the yard's middle.
        expect(box.getSize(new THREE.Vector3()).toArray()).toEqual([2, 2, 2].map(each => expect.closeTo(each)));
        expect(box.min.x).toBeCloseTo(-1);
        expect(box.min.y).toBeCloseTo(0);
        expect(around.far).toHaveLength(1);
        expect(((around.far[0] as THREE.Mesh).material as THREE.Material).onBeforeCompile).toBe(patch);
        around.dispose();
        expect(freed).not.toHaveBeenCalled();
        expect(scene.children).toEqual([props, sky]);
    });

    it('has the house and the shop in groups of their own, so that they can be moved', () => {
        const { scene, stage } = camp();
        const props = new THREE.Group();
        props.name = 'camp-3d-props';
        const part = (name: string): THREE.Group => {
            const model = new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
            model.name = name;
            return model;
        };
        props.add(part('camp-3d-house'), part('camp-3d-wares'), part('camp-3d-sign'));
        scene.add(props);
        const { group, movable, dispose } = campAround(stage)!;
        expect([movable!.house, movable!.shop].map(each => each.children.length)).toEqual([1, 1]);
        expect(group.children).toHaveLength(3);
        dispose();
    });

    it('has each garden bed in a group of its own, its share of the soil with it, and copies them again when one was turned', async () => {
        const { scene, stage } = camp();
        const placed = [{ instanceId: 'rose', furnitureId: 'flowers_rose_1', x: 1, y: 1, rot: 0, layer: 'floor' }, { instanceId: 'tulip', furnitureId: 'flowers_town_3', x: 4, y: 1, rot: 0, layer: 'floor' }];
        const showYard = vi.fn(async () => undefined);
        Object.assign(stage, { showYard, props: { editorYard: () => ({ layout: { w: 7, h: 7, placed }, origin: { x: 100, y: 60 } }) } });
        const props = new THREE.Group();
        props.name = 'camp-3d-props';
        const soil = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial(), 2);
        soil.userData[BED_IDS] = ['rose', 'tulip'];
        soil.setMatrixAt(1, new THREE.Matrix4().makeTranslation(3, 0, 0));
        props.add(soil);
        scene.add(props);
        const { group, beds, dispose } = campAround(stage)!;
        group.updateMatrixWorld(true);
        const parts = beds!.parts();
        expect([...parts.keys()].sort()).toEqual(['rose', 'tulip']);
        const middle = (id: string): number => new THREE.Box3().setFromObject(parts.get(id)!, true).getCenter(new THREE.Vector3()).x;
        // A unit of the camp is two meters.
        expect(middle('tulip') - middle('rose')).toBeCloseTo(6);
        const yard = { id: 'yard', w: 7, h: 7, placed: [] };
        const before = parts.get('rose');
        expect(await beds!.redraw(yard)).toBe(true);
        expect(showYard).toHaveBeenCalledWith(yard);
        expect(beds!.parts().get('rose')).not.toBe(before);
        dispose();
        expect(await beds!.redraw(yard)).toBe(false);
    });
});
