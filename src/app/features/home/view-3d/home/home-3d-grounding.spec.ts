import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { furnitureFitAudit } from '../../../../../testing/furniture-3d-fit-audit';
import { FURNITURE_REGISTRY, getFurnitureDef, type FurnitureDef } from '../../../../shared/config/furniture-registry';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { MODEL_REGISTRY } from '../../../../shared/config/model-registry';
import { castsShadow } from '../../../../shared/lib/home-draw/furniture-draw';
import { footprintSize, surfaceSlotsOf, type PlacedItem, type RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { FURNITURE_MODEL_BOUNDS } from '../../config/furniture-model-bounds.generated';
import { home3dModelSpots } from './home-3d-models';
import { home3dPieces, home3dShell } from './home-3d-layout';
import { Home3dRoom, type Home3dModelSource } from './home-3d-room';
import { useFurnitureShapes } from '../../../../../testing/furniture-shapes';

useFurnitureShapes();

/**
 * Every furniture model stands ON what is under it (owner 2026-11-23, on
 * the title film's room: "some plants / pot floats in the air it seems"):
 * each object row's model with its lowest point on the floor, each surface
 * row's on the top of the model it stands on, and the soft contact shadow
 * of a piece a model stands for under the middle of that model's base.
 *
 * The cause was the shadow: a model stood on the floor, but the blob under
 * it was still its 2D picture's, laid on the picture's contact line at the
 * FRONT of its footprint, while the model stands on the footprint's middle
 * or set back against the wall. A potted plant two cells deep (`plant_tall`)
 * stood a whole cell behind its shadow, and every pot against the back wall
 * a little behind its own.
 *
 * Every row is stood through the room itself (`Home3dRoom.syncModels`, its
 * stand, its seat and its blobs) from a file the size of its measured box
 * (`FURNITURE_MODEL_BOUNDS`), off its pivot where the file is, so a pivot,
 * a base offset (`ModelRow.yOffset`) or a fit that lifts a model shows here.
 */

/** Within this of its support, world units (a cell is `HOME_3D.cellWorld`): a thousandth of a cell. */
const TOLERANCE = HOME_3D.cellWorld / 1000;

/** A file as the library hands one back: one box the size of the measured one, where the file has it (its pivot at the origin). */
function measuredFile(modelId: string): THREE.Object3D {
    const bounds = FURNITURE_MODEL_BOUNDS[modelId];
    const size = [0, 1, 2].map(i => bounds.max[i] - bounds.min[i]);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), new THREE.MeshBasicMaterial());
    mesh.position.set(...([0, 1, 2].map(i => (bounds.max[i] + bounds.min[i]) / 2) as [number, number, number]));
    const root = new THREE.Group();
    root.add(mesh);
    // As the library hands a shipped row's file back: at its registry scale and lifted by its base.
    const row = MODEL_REGISTRY[modelId as keyof typeof MODEL_REGISTRY];
    mesh.scale.setScalar(row.scale);
    mesh.position.multiplyScalar(row.scale);
    mesh.position.y += row.yOffset;
    return root;
}

const files: Home3dModelSource = { load: id => Promise.resolve(measuredFile(id)) };
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

/** The room every row stands in: the tier-2 house's main room. */
const SIZE = { w: 12, h: 8 } as const;

async function stand(placed: readonly PlacedItem[], source: Home3dModelSource = files): Promise<Home3dRoom> {
    const layout: RoomLayout = { id: 'main', ...SIZE, placed: [...placed] };
    const room = new Home3dRoom(home3dShell(layout), home3dPieces(layout), {
        floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0, furniture: () => null,
    }, { load: () => Promise.reject(new Error('no art in this spec')) });
    room.syncModels(home3dModelSpots(layout), source);
    await settle();
    await settle();
    return room;
}

function place(def: FurnitureDef, at: Partial<PlacedItem> & { x: number; y: number }): PlacedItem {
    return { instanceId: `${def.id}@${at.x},${at.y}`, furnitureId: def.id, rot: 0, layer: def.layer, ...at };
}

function worldBox(room: Home3dRoom, instanceId: string): THREE.Box3 {
    const holder = room.group.getObjectByName(`home-3d-model:${instanceId}`);
    if (!holder) throw new Error(`no model stands for ${instanceId}`);
    holder.updateMatrixWorld(true);
    return new THREE.Box3().setFromObject(holder, true);
}

/**
 * Each row parses its model's file up to four times, and the largest files (winter_present, bath_toilet) take 5 to
 * 8 s of that on a busy CI runner (2026-11-28: both timed out at the 5 s default while every other row took under
 * 1.4 s). The rows are slow, not stuck, so they get the time the chunk specs get.
 */
const MODEL_ROW_TIMEOUT_MS = 60_000;

const audit = furnitureFitAudit().rows;
const objects = audit.filter(row => row.layer === 'object').map(row => getFurnitureDef(row.furnitureId)!);
const surfaces = audit.filter(row => row.layer === 'surface').map(row => getFurnitureDef(row.furnitureId)!);
const hosts = objects.filter(def => surfaceSlotsOf(def) > 0);

/** Where an object row is stood: away from every wall, in the back-left corner, a quarter-turn, and on a free heading. */
function objectPlacements(def: FurnitureDef): { readonly name: string; readonly item: PlacedItem }[] {
    const out = [
        { name: 'in the middle', item: place(def, { x: 4, y: 3 }) },
        { name: 'in the back-left corner', item: place(def, { x: 0, y: 1 }) },
    ];
    if (def.rotations > 1) out.push({ name: 'a quarter-turn', item: place(def, { x: 4, y: 3, rot: 1 }) });
    out.push({ name: 'on a free heading', item: place(def, { x: 4, y: 3, heading: 30 }) });
    // A footprint that does not fit the room on a turn is not a placement anyone makes.
    return out.filter(({ item }) => {
        const size = footprintSize(def, item);
        return item.x + size.w <= SIZE.w && item.y + size.h <= SIZE.h;
    });
}

describe('every furniture model stands on what is under it: what it covers', () => {
    it('stands every object and surface row with a shipped model', () => {
        const shipped = Object.values(FURNITURE_REGISTRY).filter(def =>
            (def.layer === 'object' || def.layer === 'surface')
            && MODEL_REGISTRY[def.id as keyof typeof MODEL_REGISTRY]?.status === 'shipped'
            && FURNITURE_MODEL_BOUNDS[def.id] !== undefined);
        expect(new Set([...objects, ...surfaces].map(def => def.id))).toEqual(new Set(shipped.map(def => def.id)));
        expect(objects.length).toBeGreaterThan(40);
        expect(surfaces.length).toBeGreaterThanOrEqual(3);
        expect(hosts.length).toBeGreaterThanOrEqual(5);
    });

    it('takes the title film\'s plants and pots into it', () => {
        for (const id of ['flowerpot_pink', 'flowerpot_white', 'plant_tall', 'cottage_fern', 'extra_succulent']) expect(objects.map(def => def.id)).toContain(id);
    });
});

describe('every furniture model stands on what is under it: object rows on the floor', () => {
    it.each(objects.map(def => [def.id, def] as const))('%s: its lowest point on the floor, its shadow under its base', async (_id, def) => {
        for (const { name, item } of objectPlacements(def)) {
            const room = await stand([item]);
            const [support] = room.modelSupports();
            expect(support, `${def.id} ${name}: no model stood`).toBeDefined();
            expect(Math.abs(support.base - support.support), `${def.id} ${name}: ${support.base} over the floor`).toBeLessThanOrEqual(TOLERANCE);
            if (castsShadow(def)) {
                const box = worldBox(room, item.instanceId);
                const middle = box.getCenter(new THREE.Vector3());
                const [blob] = room.shadowBlobs();
                expect(room.shadowBlobs(), `${def.id} ${name}`).toHaveLength(1);
                expect(Math.abs(blob.x - middle.x), `${def.id} ${name}: its shadow off its base across`).toBeLessThanOrEqual(TOLERANCE);
                expect(Math.abs(blob.z - middle.z), `${def.id} ${name}: its shadow off its base in depth`).toBeLessThanOrEqual(TOLERANCE);
                // Over the model's visible base, reaching past it so its foot line is in the blob's dark (#4819;
                // a free heading's blob is turned, its box is not).
                if (item.heading === undefined) {
                    const { reach } = HOME_3D.contactShadow.footprint;
                    expect(blob.w, `${def.id} ${name}`).toBeCloseTo((box.max.x - box.min.x) * reach, 3);
                    expect(blob.d, `${def.id} ${name}`).toBeCloseTo((box.max.z - box.min.z) * reach, 3);
                }
                expect(blob.y, `${def.id} ${name}: its shadow on the floor`).toBeCloseTo(HOME_3D.floorLift.shadow, 6);
            }
            room.dispose();
        }
    }, MODEL_ROW_TIMEOUT_MS);
});

describe('every furniture model stands on what is under it: surface rows on every host', () => {
    it.each(surfaces.map(def => [def.id, def] as const))('%s: its lowest point on its host\'s top, over the host, on every host', async (_id, def) => {
        for (const hostDef of hosts) {
            const host = place(hostDef, { x: 4, y: 3 });
            const size = footprintSize(hostDef, host);
            // The host's first cell and its last: an outer cell is pulled in over the model's top.
            for (const cell of [{ x: 4, y: 3 }, { x: 4 + size.w - 1, y: 3 + size.h - 1 }]) {
                const item = place(def, cell);
                const room = await stand([host, item]);
                const supports = room.modelSupports();
                const on = supports.find(each => each.instanceId === item.instanceId);
                expect(on?.host, `${def.id} on ${hostDef.id}`).toBe(host.instanceId);
                expect(Math.abs(on!.base - on!.support), `${def.id} on ${hostDef.id} at ${cell.x},${cell.y}: ${on!.base} against a top at ${on!.support}`).toBeLessThanOrEqual(TOLERANCE);
                const top = worldBox(room, host.instanceId);
                const middle = worldBox(room, item.instanceId).getCenter(new THREE.Vector3());
                expect(middle.x, `${def.id} on ${hostDef.id}`).toBeGreaterThanOrEqual(top.min.x - TOLERANCE);
                expect(middle.x, `${def.id} on ${hostDef.id}`).toBeLessThanOrEqual(top.max.x + TOLERANCE);
                expect(middle.z, `${def.id} on ${hostDef.id}`).toBeGreaterThanOrEqual(top.min.z - TOLERANCE);
                expect(middle.z, `${def.id} on ${hostDef.id}`).toBeLessThanOrEqual(top.max.z + TOLERANCE);
                // Its shadow on the host's top, under its base (#4819), beside the host's own on the floor.
                const blobs = room.shadowBlobs();
                expect(blobs, `${def.id} on ${hostDef.id}`).toHaveLength(2);
                const own = blobs.find(blob => Math.abs(blob.y - on!.support - HOME_3D.floorLift.shadow) <= TOLERANCE);
                expect(own, `${def.id} on ${hostDef.id}: no shadow on the top at ${on!.support}`).toBeDefined();
                expect(Math.abs(own!.x - middle.x), `${def.id} on ${hostDef.id}`).toBeLessThanOrEqual(TOLERANCE);
                expect(Math.abs(own!.z - middle.z), `${def.id} on ${hostDef.id}`).toBeLessThanOrEqual(TOLERANCE);
                room.dispose();
            }
        }
    }, MODEL_ROW_TIMEOUT_MS);
});

describe('the contact shadow under a model', () => {
    const tall = getFurnitureDef('plant_tall')!;

    it('lies under the title film\'s tall plant, not a cell in front of it where its picture stands (owner 2026-11-23)', async () => {
        const item = place(tall, { x: 3, y: 1 });
        const room = await stand([item]);
        const picture = home3dPieces({ id: 'main', ...SIZE, placed: [item] })[0];
        const box = worldBox(room, item.instanceId);
        const [blob] = room.shadowBlobs();
        // The picture's footprint reaches back from its contact line, the front of its two cells.
        expect(picture.kind === 'card' && picture.shadow!.d).toBeCloseTo(2 * HOME_3D.cellWorld, 6);
        expect(blob.z).toBeCloseTo(box.getCenter(new THREE.Vector3()).z, 6);
        // Over the model's visible base, reaching past it (#4819), so the model never hides it.
        const { reach } = HOME_3D.contactShadow.footprint;
        expect(blob.w).toBeCloseTo((box.max.x - box.min.x) * reach, 6);
        expect(blob.d).toBeCloseTo((box.max.z - box.min.z) * reach, 6);
        expect(blob.y).toBeCloseTo(HOME_3D.floorLift.shadow, 6);
        room.dispose();
    });

    it('is the picture\'s again while no model stands for the piece (a miss)', async () => {
        const item = place(tall, { x: 3, y: 1 });
        const room = await stand([item], { load: () => Promise.reject(new Error('404')) });
        const picture = home3dPieces({ id: 'main', ...SIZE, placed: [item] })[0];
        expect(room.modelled()).toEqual([]);
        const [blob] = room.shadowBlobs();
        expect(picture.kind === 'card' && [blob.x, blob.z]).toEqual(picture.kind === 'card' && [picture.shadow!.x, picture.shadow!.z]);
        room.dispose();
    });

    it('goes with the model when the piece moves, and comes back to the picture when the model is taken down', async () => {
        const item = place(tall, { x: 3, y: 1 });
        const layout: RoomLayout = { id: 'main', ...SIZE, placed: [item] };
        const room = await stand([item]);
        const moved: RoomLayout = { ...layout, placed: [{ ...item, x: 6, y: 3 }] };
        room.sync(home3dPieces(moved));
        room.syncModels(home3dModelSpots(moved), files);
        await settle();
        const box = worldBox(room, item.instanceId);
        expect(room.shadowBlobs()[0].x).toBeCloseTo(box.getCenter(new THREE.Vector3()).x, 6);
        expect(room.shadowBlobs()[0].z).toBeCloseTo(box.getCenter(new THREE.Vector3()).z, 6);
        room.syncModels([], files);
        const picture = home3dPieces(moved)[0];
        expect(picture.kind === 'card' && room.shadowBlobs()[0].z).toBeCloseTo(picture.kind === 'card' ? picture.shadow!.z : NaN, 6);
        room.dispose();
    });
});

/**
 * A picture lying on a top (a `liesFlat` surface row, doc 30 A6's diaries):
 * flat on the host model's top, all of it over that top (operator,
 * 2026-12-21: drawn as a standing card, the book floated above and behind
 * the table's back-left corner). Measured on the drawn mesh, so the seat is
 * what is checked, not the layout's first guess from the host's picture.
 */
describe('a picture lying on a top (the diary)', () => {
    const diaries = Object.values(FURNITURE_REGISTRY).filter(def => def.liesFlat);

    it('takes in both diaries, and they are the only rows that lie flat', () => {
        expect(diaries.map(def => def.id).sort()).toEqual(['diary_green', 'diary_purple']);
        for (const def of diaries) expect(def.layer, def.id).toBe('surface');
    });

    function drawn(room: Home3dRoom, instanceId: string): THREE.Box3 {
        const mesh = room.group.getObjectByName(`home-3d-floor:${instanceId}`);
        if (!mesh) throw new Error(`no lying picture drawn for ${instanceId}`);
        mesh.updateMatrixWorld(true);
        return new THREE.Box3().setFromObject(mesh, true);
    }

    it('lies flat on the tier-1 table\'s top at its back-left cell, where the operator saw it float (table and diary at 2,2)', async () => {
        const table = place(getFurnitureDef('table')!, { x: 2, y: 2 });
        const diary = { ...place(getFurnitureDef('diary_green')!, { x: 2, y: 2 }), layer: 'surface' as const };
        const room = await stand([table, diary]);
        const top = worldBox(room, table.instanceId);
        const book = drawn(room, diary.instanceId);
        // Flat: no height of its own, just over the top.
        expect(book.max.y - book.min.y).toBeLessThanOrEqual(TOLERANCE);
        expect(book.min.y - top.max.y).toBeGreaterThan(0);
        expect(book.min.y - top.max.y).toBeCloseTo(HOME_3D.floorLift.rug, 6);
        // All of it over the table's top, on the back-left of it.
        expect(book.min.x).toBeGreaterThanOrEqual(top.min.x - TOLERANCE);
        expect(book.max.x).toBeLessThanOrEqual(top.max.x + TOLERANCE);
        expect(book.min.z).toBeGreaterThanOrEqual(top.min.z - TOLERANCE);
        expect(book.max.z).toBeLessThanOrEqual(top.max.z + TOLERANCE);
        const middle = top.getCenter(new THREE.Vector3());
        expect(book.getCenter(new THREE.Vector3()).x).toBeLessThan(middle.x);
        expect(book.getCenter(new THREE.Vector3()).z).toBeLessThan(middle.z);
        room.dispose();
    });

    it('lies on the same top a modeled surface piece beside it stands on (a candle on that table): the shared seat was right, the diary was not', async () => {
        const table = place(getFurnitureDef('table')!, { x: 2, y: 2 });
        const diary = { ...place(getFurnitureDef('diary_purple')!, { x: 2, y: 2 }), layer: 'surface' as const };
        const candle = { ...place(getFurnitureDef('candle')!, { x: 3, y: 2 }), layer: 'surface' as const };
        const room = await stand([table, diary, candle]);
        const top = worldBox(room, table.instanceId).max.y;
        const lit = room.modelSupports().find(each => each.instanceId === candle.instanceId);
        expect(lit?.host).toBe(table.instanceId);
        expect(Math.abs(lit!.base - top)).toBeLessThanOrEqual(TOLERANCE);
        expect(drawn(room, diary.instanceId).min.y - top).toBeCloseTo(HOME_3D.floorLift.rug, 6);
        // Side by side on the top, the diary on the left: neither drawn into the other's cell.
        expect(drawn(room, diary.instanceId).max.x).toBeLessThanOrEqual(worldBox(room, candle.instanceId).getCenter(new THREE.Vector3()).x);
        room.dispose();
    });

    it.each(diaries.map(def => [def.id, def] as const))('%s: on every host\'s top, first cell and last, and on its picture\'s top with no model', async (_id, def) => {
        for (const hostDef of hosts) {
            const host = place(hostDef, { x: 4, y: 3 });
            const size = footprintSize(hostDef, host);
            for (const cell of [{ x: 4, y: 3 }, { x: 4 + size.w - 1, y: 3 + size.h - 1 }]) {
                const item = { ...place(def, cell), layer: 'surface' as const };
                const room = await stand([host, item]);
                const top = worldBox(room, host.instanceId);
                const book = drawn(room, item.instanceId);
                const where = `${def.id} on ${hostDef.id} at ${cell.x},${cell.y}`;
                expect(book.min.y - top.max.y, where).toBeCloseTo(HOME_3D.floorLift.rug, 6);
                // A top narrower than the picture centers it; any other keeps all of it on the top.
                const center = book.getCenter(new THREE.Vector3());
                if (top.max.x - top.min.x >= book.max.x - book.min.x) {
                    expect(book.min.x, where).toBeGreaterThanOrEqual(top.min.x - TOLERANCE);
                    expect(book.max.x, where).toBeLessThanOrEqual(top.max.x + TOLERANCE);
                } else expect(center.x, where).toBeCloseTo((top.min.x + top.max.x) / 2, 6);
                if (top.max.z - top.min.z >= book.max.z - book.min.z) {
                    expect(book.min.z, where).toBeGreaterThanOrEqual(top.min.z - TOLERANCE);
                    expect(book.max.z, where).toBeLessThanOrEqual(top.max.z + TOLERANCE);
                } else expect(center.z, where).toBeCloseTo((top.min.z + top.max.z) / 2, 6);
                // The model taken down: back on the layout's place, the host's picture's top.
                room.syncModels([], files);
                const picture = home3dPieces({ id: 'main', ...SIZE, placed: [host, item] })[1];
                const back = drawn(room, item.instanceId);
                expect(picture.kind, where).toBe('floor');
                expect(back.min.y, where).toBeCloseTo(picture.kind === 'floor' ? picture.y : NaN, 6);
                room.dispose();
            }
        }
    }, MODEL_ROW_TIMEOUT_MS);
});
