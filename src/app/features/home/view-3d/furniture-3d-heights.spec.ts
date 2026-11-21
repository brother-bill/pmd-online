import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { campTestField, FLAT_YARD_ORIGIN } from '../../../../testing/camp-3d-field';
import { FURNITURE_REGISTRY, getFurnitureDef } from '../../../shared/config/furniture-registry';
import { HOME_3D } from '../../../shared/config/home-3d.config';
import { MODEL_REGISTRY, type ModelId } from '../../../shared/config/model-registry';
import { EXTERIOR_ID, type PlacedItem, type RoomLayout } from '../../../shared/lib/home-layout/placement';
import { CAMP_3D } from '../config/camp-3d.config';
import { FURNITURE_3D_HEIGHTS, furniture3dIsTable, furniture3dIsTall, furniture3dTopCells } from '../config/furniture-3d-heights.config';
import { furniture3dCoverage } from '../lib/furniture-3d-coverage';
import { camp3dStandYardModel, camp3dYardPieces } from './camp/camp-3d-props';
import { home3dModelSpots, home3dStandModel } from './home/home-3d-models';

/**
 * The owner's height rule (playtest 2026-11-20), held in BOTH 3D views: a
 * table's legs never stand taller than a Pokémon sprite (a table is about a
 * crate high); a bar may be tall, but only one tagged tall
 * (`FURNITURE_3D_HEIGHTS.tall`). One height table serves the room
 * (`home3dStandModel`) and the yard (`camp3dStandYardModel`), and each
 * shipped table-class model is stood here through its view's own code with
 * a worst-case file: one twice as tall as it is wide, at its row's scale,
 * which no file on the CDN outdoes.
 */

const LEADER = FURNITURE_3D_HEIGHTS.leaderSpriteWorld;
const rows = furniture3dCoverage();
const tableRows = rows.filter(row => furniture3dIsTable(getFurnitureDef(row.id)!));
const roomTables = tableRows.filter(row => row.room.kind === 'model');
const yardTables = tableRows.filter(row => row.yard.kind === 'model');

/** A file as the library hands one back: a box `w × h × w` in its own units, base on y = 0, at its row's scale. */
function file(w: number, h: number, scale: number): THREE.Object3D {
    const holder = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), new THREE.MeshBasicMaterial());
    mesh.position.y = h / 2;
    holder.add(mesh);
    holder.scale.setScalar(scale);
    return holder;
}

const heightOf = (object: THREE.Object3D): number => {
    object.updateMatrixWorld(true);
    return new THREE.Box3().setFromObject(object).getSize(new THREE.Vector3()).y;
};

function placed(id: string): PlacedItem {
    return { instanceId: `${id}-height`, furnitureId: id, x: 1, y: 1, rot: 0, layer: getFurnitureDef(id)!.layer };
}

/** The room's stand of a row: its spot in a room, the worst-case file fitted to it. */
function roomStand(id: string): { readonly height: number; readonly topH: number | undefined } {
    const room: RoomLayout = { id: 'main', w: 10, h: 8, placed: [{ ...placed(id), y: 3 }] };
    const spot = home3dModelSpots(room).find(each => each.modelId === id)!;
    return { height: heightOf(home3dStandModel(file(1, 2, 1), spot)), topH: spot.topH };
}

/** The yard's stand of a row: its slot on the camp, the worst-case file at its registry row's scale. */
function yardStand(id: string): { readonly height: number; readonly topH: number | undefined } {
    const yard: RoomLayout = { id: EXTERIOR_ID, w: 6, h: 6, placed: [placed(id)] };
    const slot = camp3dYardPieces(yard, FLAT_YARD_ORIGIN, campTestField())[0].model!;
    const row = MODEL_REGISTRY[slot.id as ModelId];
    return { height: heightOf(camp3dStandYardModel(file(1, 2, row.scale), slot)), topH: slot.spot?.topH };
}

describe('furniture heights in 3D: the room and the yard read one table (owner playtest 2026-11-20)', () => {
    it('measures against the leader\'s sprite as both views stand it', () => {
        expect(LEADER).toBe(HOME_3D.chatHeadWorld);
        expect(LEADER).toBe(CAMP_3D.chatHeadWorld);
        // A crate-high table top is well under it.
        expect(FURNITURE_3D_HEIGHTS.tableTopCells * HOME_3D.cellWorld).toBeLessThan(LEADER);
    });

    it('finds the table-class pieces the rule is about, in both views', () => {
        expect(roomTables.map(row => row.id)).toEqual(expect.arrayContaining(['table', 'driftwood_table', 'dining_table', 'kitchen_counter', 'chess_table', 'pool_table']));
        expect(yardTables.map(row => row.id)).toEqual(expect.arrayContaining(['driftwood_table', 'stump_table', 'plank_table']));
        // A lamp on a side table is a lamp; a shelf and a dresser are not tables.
        for (const id of ['extra_side_table_lamp', 'trophy_shelf', 'dresser', 'lamp']) expect(furniture3dIsTable(FURNITURE_REGISTRY[id]), id).toBe(false);
    });

    it('tags only real tables tall, each in the registry', () => {
        for (const id of FURNITURE_3D_HEIGHTS.tall) {
            const def = FURNITURE_REGISTRY[id];
            expect(def, id).toBeDefined();
            expect(furniture3dIsTable(def), id).toBe(true);
            expect(furniture3dTopCells(def), id).toBeNull();
        }
        for (const id of [...FURNITURE_3D_HEIGHTS.notTables, ...Object.keys(FURNITURE_3D_HEIGHTS.topCells)]) expect(FURNITURE_REGISTRY[id], id).toBeDefined();
    });

    it.each(roomTables.map(row => row.id))('room: %s stands no taller than the leader\'s sprite unless tagged tall', id => {
        const def = getFurnitureDef(id)!;
        const { height, topH } = roomStand(id);
        if (furniture3dIsTall(def)) return;
        expect(topH).toBeDefined();
        expect(height).toBeLessThanOrEqual(topH! + 1e-9);
        expect(height).toBeLessThanOrEqual(LEADER);
    });

    it.each(yardTables.map(row => row.id))('yard: %s stands no taller than the leader\'s sprite unless tagged tall', id => {
        const def = getFurnitureDef(id)!;
        const { height, topH } = yardStand(id);
        if (furniture3dIsTall(def)) return;
        expect(topH).toBeDefined();
        expect(height).toBeLessThanOrEqual(topH! + 1e-9);
        expect(height).toBeLessThanOrEqual(LEADER);
    });

    it('holds a table to the same top in either view', () => {
        const both = roomTables.filter(row => yardTables.includes(row));
        expect(both.map(row => row.id)).toContain('driftwood_table');
        for (const row of both) expect(yardStand(row.id).topH, row.id).toBe(roomStand(row.id).topH);
    });

    it('lets a tall-tagged bar stand over the leader: the tag is what lets it, nothing else', () => {
        const bar = yardTables.find(row => furniture3dIsTall(getFurnitureDef(row.id)!));
        expect(bar?.id).toBe('spinda_juice_bar');
        expect(yardStand(bar!.id).topH).toBeUndefined();
        expect(yardStand(bar!.id).height).toBeGreaterThan(LEADER);
    });

    it('stands every yard piece with a shipped model of its own as that model, never its flat picture', () => {
        const flat = rows.filter(row => {
            const own = MODEL_REGISTRY[row.id as ModelId];
            return row.yard.kind !== 'not-placed' && own?.status === 'shipped' && row.yard.kind !== 'model';
        });
        expect(flat.map(row => `${row.id}: ${row.yard.kind}`)).toEqual([]);
        expect(rows.find(row => row.id === 'candle')?.yard).toMatchObject({ kind: 'model', modelId: 'candle' });
    });
});
