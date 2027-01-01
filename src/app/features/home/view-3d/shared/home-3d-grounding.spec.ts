import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { furnitureFitAudit } from '../../../../../testing/furniture-3d-fit-audit';
import { FURNITURE_REGISTRY, getFurnitureDef, type FurnitureDef } from '../../../../shared/config/furniture-registry';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { MODEL_REGISTRY } from '../../../../shared/config/model-registry';
import { castsShadow } from '../../../../shared/lib/home-draw/furniture-draw';
import { footprintSize, surfaceSlotsOf, type PlacedItem, type RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { FURNITURE_MODEL_BOUNDS } from '../../config/furniture-model-bounds.generated';
import { contactBlobOver } from '../../../../shared/lib/three/contact-shadows';
import { home3dModelBlob, home3dModelSpots, home3dSeat, home3dStandModel } from './home-3d-models';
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
 * Every row is stood by the rules every view stands it by
 * (`home3dStandModel`, `home3dSeat`, `home3dModelBlob`) from a file the size of its measured box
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

/** The room every row stands in: the tier-2 house's main room. */
const SIZE = { w: 12, h: 8 } as const;

/** Each placed piece's model as it stands, by instance id, and what it stands on: its host, or the floor. */
function stand(placed: readonly PlacedItem[]): Map<string, { readonly holder: THREE.Object3D; readonly host: string | null }> {
    const layout: RoomLayout = { id: 'main', ...SIZE, placed: [...placed] };
    const stood = new Map<string, { readonly holder: THREE.Object3D; readonly host: string | null }>();
    const spots = home3dModelSpots(layout);
    for (const spot of spots) stood.set(spot.instanceId, { holder: home3dStandModel(measuredFile(spot.modelId), spot), host: spot.on ?? null });
    for (const spot of spots) {
        if (spot.on === undefined) continue;
        const seat = home3dSeat(spot, stood.get(spot.on)?.holder ?? null);
        stood.get(spot.instanceId)!.holder.position.set(seat.x, seat.y, seat.z);
    }
    return stood;
}

function place(def: FurnitureDef, at: Partial<PlacedItem> & { x: number; y: number }): PlacedItem {
    return { instanceId: `${def.id}@${at.x},${at.y}`, furnitureId: def.id, rot: 0, layer: def.layer, ...at };
}

function worldBox(holder: THREE.Object3D): THREE.Box3 {
    holder.updateMatrixWorld(true);
    return new THREE.Box3().setFromObject(holder, true);
}

/** Its contact shadow as a view lays it, before the lift. */
function blobUnder(holder: THREE.Object3D): ReturnType<typeof contactBlobOver> {
    return contactBlobOver(home3dModelBlob(holder)!);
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
    it.each(objects.map(def => [def.id, def] as const))('%s: its lowest point on the floor, its shadow under its base', (_id, def) => {
        for (const { name, item } of objectPlacements(def)) {
            const holder = stand([item]).get(item.instanceId)?.holder;
            expect(holder, `${def.id} ${name}: no model stood`).toBeDefined();
            const box = worldBox(holder!);
            expect(Math.abs(box.min.y), `${def.id} ${name}: ${box.min.y} over the floor`).toBeLessThanOrEqual(TOLERANCE);
            if (!castsShadow(def)) continue;
            const middle = box.getCenter(new THREE.Vector3());
            const blob = blobUnder(holder!);
            expect(Math.abs(blob.x - middle.x), `${def.id} ${name}: its shadow off its base across`).toBeLessThanOrEqual(TOLERANCE);
            expect(Math.abs(blob.z - middle.z), `${def.id} ${name}: its shadow off its base in depth`).toBeLessThanOrEqual(TOLERANCE);
            // Over the model's visible base, reaching past it so its foot line is in the blob's dark (#4819;
            // a free heading's blob is turned, its box is not).
            if (item.heading === undefined) {
                const { reach } = HOME_3D.contactShadow.footprint;
                expect(blob.w, `${def.id} ${name}`).toBeCloseTo((box.max.x - box.min.x) * reach, 3);
                expect(blob.d, `${def.id} ${name}`).toBeCloseTo((box.max.z - box.min.z) * reach, 3);
            }
            expect(blob.y, `${def.id} ${name}: its shadow on the floor`).toBeCloseTo(0, 6);
        }
    }, MODEL_ROW_TIMEOUT_MS);
});

describe('every furniture model stands on what is under it: surface rows on every host', () => {
    it.each(surfaces.map(def => [def.id, def] as const))('%s: its lowest point on its host\'s top, over the host, on every host', (_id, def) => {
        for (const hostDef of hosts) {
            const host = place(hostDef, { x: 4, y: 3 });
            const size = footprintSize(hostDef, host);
            // The host's first cell and its last: an outer cell is pulled in over the model's top.
            for (const cell of [{ x: 4, y: 3 }, { x: 4 + size.w - 1, y: 3 + size.h - 1 }]) {
                const item = place(def, cell);
                const stood = stand([host, item]);
                const on = stood.get(item.instanceId)!;
                expect(on.host, `${def.id} on ${hostDef.id}`).toBe(host.instanceId);
                const top = worldBox(stood.get(host.instanceId)!.holder);
                const box = worldBox(on.holder);
                expect(Math.abs(box.min.y - top.max.y), `${def.id} on ${hostDef.id} at ${cell.x},${cell.y}: ${box.min.y} against a top at ${top.max.y}`).toBeLessThanOrEqual(TOLERANCE);
                const middle = box.getCenter(new THREE.Vector3());
                expect(middle.x, `${def.id} on ${hostDef.id}`).toBeGreaterThanOrEqual(top.min.x - TOLERANCE);
                expect(middle.x, `${def.id} on ${hostDef.id}`).toBeLessThanOrEqual(top.max.x + TOLERANCE);
                expect(middle.z, `${def.id} on ${hostDef.id}`).toBeGreaterThanOrEqual(top.min.z - TOLERANCE);
                expect(middle.z, `${def.id} on ${hostDef.id}`).toBeLessThanOrEqual(top.max.z + TOLERANCE);
                // Its shadow on the host's top, under its base (#4819).
                const own = blobUnder(on.holder);
                expect(Math.abs(own.y - top.max.y), `${def.id} on ${hostDef.id}`).toBeLessThanOrEqual(TOLERANCE);
                expect(Math.abs(own.x - middle.x), `${def.id} on ${hostDef.id}`).toBeLessThanOrEqual(TOLERANCE);
                expect(Math.abs(own.z - middle.z), `${def.id} on ${hostDef.id}`).toBeLessThanOrEqual(TOLERANCE);
            }
        }
    }, MODEL_ROW_TIMEOUT_MS);
});
