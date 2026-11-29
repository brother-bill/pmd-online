import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import OBJECTS_MANIFEST from '../../../../testing/fixtures/objects-manifest.json';
import { furnitureFitPlacement, furnitureFitRoom } from '../../../../testing/furniture-3d-fit-audit';
import { FURNITURE_REGISTRY, getFurnitureDef, type FurnitureDef } from '../../../shared/config/furniture-registry';
import { turnaroundStripFrames, turnedFrame } from '../../../shared/lib/home-draw/furniture-draw';
import { COMPASS_CLOCKWISE, mirrorCompass, turnClockwise, type Compass } from '../../../shared/lib/home-layout/facing';
import type { PlacedItem } from '../../../shared/lib/home-layout/placement';
import { FURNITURE_3D_FIT_ROWS } from '../config/furniture-3d-fit.config';
import { FURNITURE_MODEL_FRONT_IDS, FURNITURE_MODEL_FRONTS } from '../config/furniture-model-fronts.config';
import { home3dPiece } from '../view-3d/home/home-3d-layout';
import { home3dModelSpot, home3dStandModel } from '../view-3d/home/home-3d-models';
import {
    furnitureFacingAudit,
    furnitureFacingRow,
    hasShippedModel,
    modelFacing,
    pictureFacing,
    renderFurnitureFacingTable,
    shippedModelSlot,
    yawQuarters,
} from './furniture-facing';

/**
 * The furniture facing audit (owner playtest 2026-11-29, live build
 * 2026.11.29+1c3040c: "the rocking horse is facing right in 3D, but facing
 * up in 2D"). Every furniture row with a shipped model faces the same way in
 * the 2D room and the 3D view at each of its rotations, wherever its 2D art
 * has a view that way. The data that decides it, all read by eye once:
 *
 *  - `FURNITURE_MODEL_FRONTS`: the way each model FILE's front points;
 *  - `FURNITURE_3D_FIT_ROWS[id].yaw`: the turn that brings it to the picture;
 *  - `FurnitureDef.facing`: the way the rot-0 picture faces, when side-on;
 *  - `FurnitureDef.turnaround.frames`: the way each strip frame faces.
 *
 * `pnpm run audit:furniture-facing` prints the table these hold.
 */

const ALL = Object.values(FURNITURE_REGISTRY);
const AUDIT = furnitureFacingAudit();
const ROTS = [0, 1, 2, 3] as const;

/** The way a world direction on the plan points: +Z toward the camera is S, +X is E. */
function compassOf(x: number, z: number): Compass {
    if (Math.abs(x) > Math.abs(z)) return x > 0 ? 'E' : 'W';
    return z > 0 ? 'S' : 'N';
}

const UNIT: Record<Compass, { x: number; z: number }> = { S: { x: 0, z: 1 }, N: { x: 0, z: -1 }, E: { x: 1, z: 0 }, W: { x: -1, z: 0 } };

/**
 * A stand-in model file whose front points `front`: a cube with a small
 * nose on that side, which the real stand (`home3dStandModel`) turns and
 * scales as it would the file.
 */
function nosedModel(front: Compass): { model: THREE.Group; nose: THREE.Object3D } {
    const model = new THREE.Group();
    model.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)));
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1));
    nose.position.set(UNIT[front].x * 0.5, 0.5, UNIT[front].z * 0.5);
    model.add(nose);
    return { model, nose };
}

describe('every furniture model has a recorded front', () => {
    it('records a front for each row that stands as a shipped model', () => {
        const missing = ALL.filter(def => hasShippedModel(def) && FURNITURE_MODEL_FRONTS[def.id] === undefined).map(def => def.id);
        expect(missing, 'read the model top down beside its 2D picture and add it to FURNITURE_MODEL_FRONTS').toEqual([]);
        expect(AUDIT.filter(row => row.front === null)).toEqual([]);
    });

    it('fails a row with a model and no front: the audit reports it as none', () => {
        const unrecorded = { ...getFurnitureDef('toys_rocking_horse')!, id: 'not_recorded_yet' } as FurnitureDef;
        const row = furnitureFacingRow(unrecorded);
        expect(row.front).toBeNull();
        expect(renderFurnitureFacingTable([row])).toContain('| not_recorded_yet | none |');
    });

    it('records each front once, and only for a row that has a model', () => {
        const seen = new Set<string>();
        const repeats = FURNITURE_MODEL_FRONT_IDS.filter(id => seen.has(id) || !seen.add(id));
        expect(repeats).toEqual([]);
        const stale = FURNITURE_MODEL_FRONT_IDS.filter(id => {
            const def = getFurnitureDef(id);
            return !def || !hasShippedModel(def);
        });
        expect(stale, 'a front for a row with no shipped model').toEqual([]);
    });

    it('turns every model by whole quarter-turns', () => {
        for (const [id, row] of Object.entries(FURNITURE_3D_FIT_ROWS)) {
            if (row?.yaw === undefined) continue;
            expect(Number.isNaN(yawQuarters(row.yaw)), `${id}: yaw ${row.yaw}`).toBe(false);
        }
    });

    it('reads no rotated texture it cannot place (`rotatedTexture` declares no way)', () => {
        expect(AUDIT.map(row => getFurnitureDef(row.furnitureId)!).filter(def => def.rotatedTexture).map(def => def.id)).toEqual([]);
    });
});

describe('2D and 3D face the same way at every rotation', () => {
    it('has no mismatch anywhere', () => {
        const mismatched = AUDIT.flatMap(row => row.checks.filter(check => check.verdict === 'mismatch').map(check => `${row.furnitureId} rot ${check.rot}: 2D ${check.drawn}, 3D ${check.model}`));
        expect(mismatched).toEqual([]);
    });

    it('draws a stand-in only from a two-view strip, of a piece alike side to side', () => {
        const standIns = AUDIT.filter(row => row.checks.some(check => check.verdict === 'stand-in')).map(row => row.furnitureId);
        expect(standIns).toEqual(['hammock', 'kotatsu', 'anvil']);
        for (const id of standIns) expect(getFurnitureDef(id)!.turnaround!.frames, id).toHaveLength(2);
    });

    it.each([
        // The owner's report: head left at rot 0, then away, right and toward the camera, in both views.
        ['toys_rocking_horse', ['W', 'N', 'E', 'S']],
        ['chair_wood', ['S', 'W', 'N', 'E']],
        ['patchwork_quilt_bed', ['S', 'W', 'N', 'E']],
        ['table', ['S', 'W', 'N', 'E']],
    ] as const)('%s faces %j at rot 0–3 in both views', (id, ways) => {
        const row = AUDIT.find(r => r.furnitureId === id)!;
        expect(row.checks.map(check => check.drawn)).toEqual(ways);
        expect(row.checks.map(check => check.model)).toEqual(ways);
    });

    it('turns a model the way the room stands it: its file front, its yaw, then its heading', () => {
        let checked = 0;
        for (const row of AUDIT) {
            const def = getFurnitureDef(row.furnitureId)!;
            const front = row.front;
            if (front === null || front === 'any' || def.layer === 'wall') continue;
            for (const rot of ROTS.slice(0, def.rotations)) {
                const item: PlacedItem = { ...furnitureFitPlacement(def), rot };
                const spot = home3dModelSpot(furnitureFitRoom(def), item);
                expect(spot?.modelId, def.id).toBe(shippedModelSlot(def));
                const { model, nose } = nosedModel(front);
                const holder = home3dStandModel(model, spot!);
                holder.updateMatrixWorld(true);
                const centre = new THREE.Box3().setFromObject(holder).getCenter(new THREE.Vector3());
                const at = nose.getWorldPosition(new THREE.Vector3()).sub(centre);
                expect(compassOf(at.x, at.z), `${def.id} rot ${rot}`).toBe(modelFacing(front, FURNITURE_3D_FIT_ROWS[spot!.modelId]?.yaw ?? 0, rot));
                checked++;
            }
        }
        expect(checked).toBeGreaterThan(300);
    });

    it('draws in 2D the strip frame the audit reads, and the 3D card the same one', () => {
        for (const row of AUDIT) {
            const def = getFurnitureDef(row.furnitureId)!;
            if (!def.turnaround || turnaroundStripFrames(def.turnaround.sheet) === null) continue;
            for (const rot of ROTS.slice(1, def.rotations)) {
                const turned = turnedFrame(def, rot)!;
                const declared = def.turnaround.frames[turned.frame]!;
                const { drawn } = pictureFacing(def, rot);
                expect(turned.flipX ? (declared === 'N' || declared === 'S' ? declared : mirrorCompass(declared)) : declared, `${def.id} rot ${rot}`).toBe(drawn);
                const item: PlacedItem = { ...furnitureFitPlacement(def), rot };
                const piece = home3dPiece(furnitureFitRoom(def), item);
                if (piece?.kind === 'turnaround') expect({ frame: piece.frame, flipX: piece.flipX }, def.id).toEqual(turned);
            }
        }
    });

    it('turns S to W with a yaw of -π/2, and each rotation a quarter clockwise', () => {
        expect(modelFacing('S', -Math.PI / 2, 0)).toBe('W');
        expect(modelFacing('E', -Math.PI / 2, 0)).toBe('S');
        expect(ROTS.map(rot => modelFacing('S', 0, rot))).toEqual(['S', 'W', 'N', 'E']);
        expect(modelFacing('any', 1, 3)).toBe('any');
    });
});

describe('turnaround strips declare the way of every frame', () => {
    const sheets = new Map(OBJECTS_MANIFEST.sheets.map(sheet => [sheet.key, sheet]));

    it('declares one way a frame, as many as the strip has', () => {
        for (const def of ALL) {
            if (!def.turnaround) continue;
            const count = turnaroundStripFrames(def.turnaround.sheet);
            if (count === null) continue;
            expect(def.turnaround.frames, def.id).toHaveLength(count);
            const sheet = sheets.get(def.turnaround.sheet);
            if (sheet) expect(sheet.frames_per_row, def.id).toBe(count);
            const ways = def.turnaround.frames.filter((way): way is Compass => way !== null);
            expect(new Set(ways).size, `${def.id}: a way declared twice`).toBe(ways.length);
            expect(ways.length, def.id).toBe(Math.min(count, 4));
        }
    });

    it('declares the four ways of a four-frame strip as a quarter-turn sequence', () => {
        for (const def of ALL) {
            const frames = def.turnaround?.frames;
            if (frames?.length !== 4) continue;
            const step = COMPASS_CLOCKWISE.indexOf(frames[1]!) - COMPASS_CLOCKWISE.indexOf(frames[0]!);
            for (let i = 1; i < 4; i++) expect(frames[i], def.id).toBe(turnClockwise(frames[0]!, ((step + 4) % 4) * i));
        }
    });
});
