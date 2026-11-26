import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { campTestField, FLAT_YARD_ORIGIN } from '../../../../testing/camp-3d-field';
import {
    FURNITURE_3D_FIT_AUDIT,
    furnitureFitAudit,
    furnitureFitBounds,
    furnitureFitPlacement,
    furnitureFitReviewSection,
    furnitureFitRoom,
    renderFurnitureFitReview,
    type FurnitureFitAuditRow,
} from '../../../../testing/furniture-3d-fit-audit';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { HOME_3D } from '../../../shared/config/home-3d.config';
import { MODEL_REGISTRY, type ModelRow } from '../../../shared/config/model-registry';
import { EXTERIOR_ID, type RoomLayout } from '../../../shared/lib/home-layout/placement';
import { FURNITURE_MODEL_BOUNDS_MEASURED } from '../config/furniture-model-bounds.generated';
import { FURNITURE_3D_FIT_ROWS, furniture3dFitRow } from '../config/furniture-3d-fit.config';
import { FURNITURE_3D_HEIGHTS, furniture3dHeightBand } from '../config/furniture-3d-heights.config';
import { camp3dStandYardModel, camp3dYardPieces } from '../view-3d/camp/camp-3d-props';
import { home3dHangModel, home3dModelSpot, home3dStandModel } from '../view-3d/home/home-3d-models';

/**
 * The fit audit of every furniture model (part of #4859; owner 2026-11-24
 * named the campfire off its pivot, the stool, the chair, the table and the
 * lamp oversized, the quilt bed and the kotatsu tiny, and the fridge
 * oversized). Each furniture row with a shipped model, at rot 0, from its
 * measured box (`FURNITURE_MODEL_BOUNDS`) through the one fit rule: its
 * footprint's fill per axis and its height in its band
 * (`FURNITURE_3D_HEIGHTS.bands`), or an `exception` on its fit row.
 * `docs/implementation/3d-look/furniture-fit.md` is the table, written by
 * `pnpm run audit:furniture-fit -- --write`.
 */

const audit = furnitureFitAudit();
const rows = audit.rows;
const byId = (id: string): FurnitureFitAuditRow => {
    const row = rows.find(each => each.furnitureId === id);
    if (!row) throw new Error(`no audit row for ${id}`);
    return row;
};
const TOP = FURNITURE_3D_HEIGHTS.tableTopCells * HOME_3D.cellWorld;
const LEADER = FURNITURE_3D_HEIGHTS.leaderSpriteWorld;

/** A file as the library hands one back: one box the size of the measured one, where the file has it (its pivot at the origin). */
function measuredFile(modelId: string): THREE.Object3D {
    const bounds = furnitureFitBounds(modelId)!;
    const size = [0, 1, 2].map(i => bounds.max[i] - bounds.min[i]);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), new THREE.MeshBasicMaterial());
    mesh.position.set(...([0, 1, 2].map(i => (bounds.max[i] + bounds.min[i]) / 2) as [number, number, number]));
    const holder = new THREE.Group();
    holder.add(mesh);
    // At its row's size, as the library stands a file (a fitted row's is 1; the own-size fence's is not).
    const row = (MODEL_REGISTRY as Readonly<Record<string, ModelRow>>)[modelId];
    holder.scale.setScalar(row.scale);
    holder.position.y += row.yOffset;
    return holder;
}

function worldBox(object: THREE.Object3D): THREE.Box3 {
    object.updateMatrixWorld(true);
    return new THREE.Box3().setFromObject(object);
}

describe('the furniture fit audit: what it covers', () => {
    it('stands every furniture row with a shipped model from a measured box, the weeds\' landscape clump from the camp\'s table', () => {
        expect(rows.length).toBeGreaterThan(200);
        expect(audit.unmeasured).toEqual([]);
        expect(byId('weeds').modelId).toBe('scenery_grass_clump');
    });

    it('takes the owner\'s named pieces into it', () => {
        for (const id of ['campfire', 'rustic_stool', 'chair_wood', 'table', 'lamp', 'patchwork_quilt_bed', 'kotatsu', 'kitchen_fridge']) expect(byId(id).modelId).toBe(id);
    });
});

describe('the furniture fit audit: thresholds', () => {
    it.each(rows.map(row => [row.furnitureId, row] as const))('%s fills its footprint and stands in its band, or carries an exception', (_id, row) => {
        if (row.exception !== undefined) return;
        expect(row.misses, `${row.furnitureId}: fill ${row.fill.long.toFixed(3)} / ${row.fill.short.toFixed(3)}, ${row.tops.toFixed(2)} tops in ${row.band.band}`).toEqual([]);
    });

    it('keeps no stale exception: each one excuses a miss of some row it stands', () => {
        const stale = Object.entries(FURNITURE_3D_FIT_ROWS)
            .filter(([, row]) => row?.exception !== undefined)
            .map(([id]) => id)
            .filter(id => !rows.some(row => row.modelId === id && row.misses.length > 0));
        expect(stale).toEqual([]);
    });

    it('gives every exception a reason in words, and keys every fit row to a measured model', () => {
        for (const [id, row] of Object.entries(FURNITURE_3D_FIT_ROWS)) {
            expect(furnitureFitBounds(id), id).toBeDefined();
            if (row?.exception !== undefined) expect(row.exception.length, id).toBeGreaterThan(40);
        }
    });

    it('holds the thresholds the brief set', () => {
        expect(FURNITURE_3D_FIT_AUDIT).toEqual({ minLongFill: 0.9, minShortFill: 0.6 });
    });
});

describe('the furniture fit audit: the height bands', () => {
    const band = (id: string) => furniture3dHeightBand(getFurnitureDef(id)!);

    it('bands a stool under its table, a seat over it, an ornament no taller than its table, and the rest to a fifth over a Pokémon', () => {
        expect(band('rustic_stool')).toMatchObject({ band: 'stool', max: TOP });
        expect(band('chair_wood')).toMatchObject({ band: 'seat', max: 1.5 * TOP });
        expect(band('vase')).toMatchObject({ band: 'surface', max: TOP });
        expect(band('kitchen_fridge')).toMatchObject({ band: 'piece', max: 2.5 * TOP });
        expect(2.5 * TOP).toBeLessThan(1.25 * LEADER);
        expect(2.5 * TOP).toBeGreaterThan(LEADER);
    });

    it('holds a table to its own top, and leaves a bar, a flat row\'s model and a big piece to their pictures', () => {
        expect(band('table')).toMatchObject({ band: 'top', max: TOP });
        expect(band('kitchen_counter')).toMatchObject({ band: 'top', max: FURNITURE_3D_HEIGHTS.topCells['kitchen_counter']! * HOME_3D.cellWorld });
        expect(band('stump_table')).toMatchObject({ band: 'top', max: TOP });
        expect(band('spinda_juice_bar').band).toBe('picture');
        expect(band('picnic_blanket').band).toBe('picture');
        expect(band('tent_mudkip').band).toBe('picture');
        expect(band('bed').band).toBe('picture');
    });
});

describe('the furniture fit audit is the views\' own stand', () => {
    it.each(rows.filter(row => row.layer !== 'surface').map(row => [row.furnitureId, row] as const))('room: %s stands the size the audit says, centered on its footprint', (id, row) => {
        const def = getFurnitureDef(id)!;
        const spot = home3dModelSpot(furnitureFitRoom(def), furnitureFitPlacement(def));
        expect(spot?.modelId).toBe(row.modelId);
        const wall = spot!.wall;
        const box = worldBox(wall ? home3dHangModel(measuredFile(row.modelId), spot!, wall) : home3dStandModel(measuredFile(row.modelId), spot!));
        const size = box.getSize(new THREE.Vector3());
        const centre = box.getCenter(new THREE.Vector3());
        expect(size.x).toBeCloseTo(row.stood.w, 6);
        expect(size.z).toBeCloseTo(row.stood.d, 6);
        expect(size.y).toBeCloseTo(row.stood.h, 6);
        expect(centre.x).toBeCloseTo(spot!.x, 6);
        if (wall) {
            // A wall row's model hangs: its back flat on the face, centered up the picture's height.
            expect(box.min.z).toBeCloseTo(spot!.z, 6);
            expect(centre.y).toBeCloseTo(wall.y + spot!.maxH / 2, 6);
            return;
        }
        // Whatever the file's pivot, its box stands on the footprint's middle and on the floor.
        expect(centre.z).toBeCloseTo(spot!.z, 6);
        expect(box.min.y).toBeCloseTo(0, 6);
    });

    it('centers the campfire on its cell in the yard, as in the room (the owner\'s "off its pivot")', () => {
        expect(byId('campfire').pivot).toEqual({ x: 0, y: 0, z: 0 });
        const def = getFurnitureDef('campfire')!;
        const yard: RoomLayout = { id: EXTERIOR_ID, w: 6, h: 6, placed: [{ ...furnitureFitPlacement(def), x: 1, y: 1 }] };
        const slot = camp3dYardPieces(yard, FLAT_YARD_ORIGIN, campTestField())[0].model!;
        expect(slot.fitted).toBe(true);
        // Stood off its pivot on purpose: the fit centers the box, not the file's origin.
        const file = measuredFile('campfire');
        file.children[0].position.x += 0.3;
        const box = worldBox(camp3dStandYardModel(file, slot));
        const centre = box.getCenter(new THREE.Vector3());
        expect(centre.x).toBeCloseTo(slot.spot!.x, 6);
        expect(centre.z).toBeCloseTo(slot.spot!.z, 6);
        expect(box.getSize(new THREE.Vector3()).x).toBeCloseTo(byId('campfire').stood.w, 6);
    });

    it('centers the one file off its pivot, the crates, as it centers the rest', () => {
        const crates = byId('extra_crates');
        expect(Math.abs(crates.pivot.x)).toBeGreaterThan(0.03);
        expect(crates.misses).toEqual([]);
    });
});

describe('the furniture fit audit: the owner\'s named pieces, fixed by data', () => {
    it('holds the stool under the table it is pulled up to', () => {
        const stool = byId('rustic_stool');
        expect(furniture3dFitRow('rustic_stool').heightCells).toBe(FURNITURE_3D_HEIGHTS.tableTopCells);
        expect(stool.stood.h).toBeCloseTo(TOP, 9);
        expect(stool.misses).toEqual([]);
    });

    it('stands the chair, the lamp, the table and the fridge smaller than their cells, at their own proportions', () => {
        for (const id of ['chair_wood', 'lamp', 'table', 'kitchen_fridge']) {
            const row = byId(id);
            expect(row.fit.stretchX, id).toBe(1);
            expect(row.fit.stretchZ, id).toBe(1);
            expect(row.fill.long, id).toBeLessThan(0.85);
            expect(row.misses, id).toEqual(['long-fill']);
        }
        // A chair and a lamp at a Pokémon's shoulder; the table under its own top; the fridge no taller than the leader.
        expect(byId('chair_wood').toLeader).toBeLessThan(0.65);
        expect(byId('lamp').toLeader).toBeLessThan(0.65);
        expect(byId('table').stood.h).toBeLessThan(TOP);
        expect(byId('kitchen_fridge').stood.h).toBeCloseTo(LEADER, 9);
    });

    it('fills the kotatsu\'s and the quilt bed\'s width: neither was pressed by a top or held by its picture, only by its depth', () => {
        for (const id of ['kotatsu', 'patchwork_quilt_bed']) {
            const row = byId(id);
            expect(row.held.picture, id).toBe(1);
            expect(row.fit.press, id).toBe(1);
            expect(row.held.tableShrink, id).toBe(1);
            expect(row.fill.long, id).toBeGreaterThanOrEqual(0.95);
            expect(row.misses, id).toEqual([]);
        }
    });
});

describe('docs/implementation/3d-look/furniture-fit.md', () => {
    // Specs are bundled for the browser but execute in Node, so reach process via globalThis.
    const root = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
    const doc = readFileSync(join(root, 'docs/implementation/3d-look/furniture-fit.md'), 'utf8');

    it('carries the audit as it stands (`pnpm run audit:furniture-fit -- --write` after a fit row, band or box changes)', () => {
        expect(furnitureFitReviewSection(doc)).toBe(renderFurnitureFitReview(audit, FURNITURE_MODEL_BOUNDS_MEASURED));
    });

    it('reads only shipped models', () => {
        for (const row of rows) expect(MODEL_REGISTRY[row.modelId as keyof typeof MODEL_REGISTRY]?.status, row.modelId).toBe('shipped');
    });
});
