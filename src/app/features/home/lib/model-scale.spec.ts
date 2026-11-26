import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { campTestField, FLAT_YARD_ORIGIN } from '../../../../testing/camp-3d-field';
import { furnitureFitAudit, furnitureFitPlacement, furnitureFitRoom } from '../../../../testing/furniture-3d-fit-audit';
import { modelScaleAudit, modelScaleReviewSection, renderModelScaleReview } from '../../../../testing/model-scale-audit';
import POSE_BODIES from '../../../../testing/fixtures/sprite-pose-bodies.json';
import type { SpritePoseBodies } from '../../../../testing/sprite-pose-bodies';
import { FURNITURE_REGISTRY, getFurnitureDef } from '../../../shared/config/furniture-registry';
import { HOME_3D } from '../../../shared/config/home-3d.config';
import { hasYardModel, MODEL_REGISTRY, type ModelRow } from '../../../shared/config/model-registry';
import { EXTERIOR_ID, type RoomLayout } from '../../../shared/lib/home-layout/placement';
import { CAMP_MODEL_BOUNDS, CAMP_MODEL_BOUNDS_MEASURED } from '../config/camp-model-bounds.generated';
import { CAMP_SCENERY } from '../config/camp-scenery.config';
import { FURNITURE_MODEL_BOUNDS, FURNITURE_MODEL_BOUNDS_MEASURED } from '../config/furniture-model-bounds.generated';
import { FURNITURE_3D_HEIGHTS } from '../config/furniture-3d-heights.config';
import {
    LEADER_WORLD,
    MODEL_SCALE,
    MODEL_SCALE_CLASSES,
    MODEL_SCALE_EXCEPTIONS,
    SCENERY_RUNS,
    TALL_POKEMON_WORLD,
    WORLD_PER_METER,
} from '../config/model-scale.config';
import { camp3dStandYardModel, camp3dYardPieces } from '../view-3d/camp/camp-3d-props';
import { sceneryPanels } from '../view-3d/camp/camp-3d-scenery';
import { home3dModelSpot, home3dStandModel } from '../view-3d/home/home-3d-models';

/**
 * The scale standard (part of #4859; owner 2026-11-24: "some fences are
 * hugely tall compared to the pokemon sprites, we need to make sure the size
 * of all of our 3d objects are relative to each other and scaled
 * correctly/realistically"). The standard is
 * `docs/design/80-3d-scale-standard.md`, its numbers `model-scale.config.ts`,
 * the audit `src/testing/model-scale-audit.ts`. A new model that stands out
 * of its class's band fails here until its data brings it in or it carries
 * an exception that says what would.
 */

const audit = modelScaleAudit();
const rows = audit.rows;

describe('the scale standard: one ruler, the leader as both views draw it', () => {
    const bodies = POSE_BODIES as SpritePoseBodies;

    it('is Pikachu\'s drawn height, ears to feet, off the frozen sprite bodies', () => {
        const pikachu = bodies.sprites['0025'].idleDown;
        expect(MODEL_SCALE.leaderTexels).toBe(pikachu.up + pikachu.down);
        expect(LEADER_WORLD).toBeCloseTo(MODEL_SCALE.leaderTexels * HOME_3D.worldPerTexel, 12);
        expect(WORLD_PER_METER).toBeCloseTo(LEADER_WORLD / MODEL_SCALE.leaderMeters, 12);
    });

    it('stands the tall Pokémon beside it at its own drawn height', () => {
        const tall = bodies.sprites[MODEL_SCALE.tall.dex].idleDown;
        expect(MODEL_SCALE.tall.texels).toBe(tall.up + tall.down);
        expect(TALL_POKEMON_WORLD).toBeGreaterThan(LEADER_WORLD);
        // A door clears it: the structure class's floor is over its head.
        expect(MODEL_SCALE_CLASSES.structure.min * LEADER_WORLD).toBeGreaterThan(TALL_POKEMON_WORLD);
    });

    it('restates the fit audit\'s furniture bands in leader heights, so the two tables cannot drift apart', () => {
        const top = FURNITURE_3D_HEIGHTS.tableTopCells * HOME_3D.cellWorld;
        const inL = (tops: number): number => (tops * top) / LEADER_WORLD;
        const { bands } = FURNITURE_3D_HEIGHTS;
        for (const [cls, band] of [['stool', bands.stool], ['seat', bands.seat], ['surface', bands.surface], ['piece', bands.piece]] as const) {
            expect(MODEL_SCALE_CLASSES[cls].min, cls).toBeCloseTo(inL(band.min), 3);
            expect(MODEL_SCALE_CLASSES[cls].max, cls).toBeCloseTo(inL(band.max), 3);
        }
        expect(MODEL_SCALE_CLASSES.table.min).toBeCloseTo(inL(bands.top.min), 3);
        expect(MODEL_SCALE_CLASSES.table.max).toBeCloseTo(inL(1), 3);
        expect(MODEL_SCALE_CLASSES.counter.max).toBeCloseTo(HOME_3D.cellWorld / LEADER_WORLD, 3);
    });

    it('gives every class a target inside its own band', () => {
        for (const [cls, row] of Object.entries(MODEL_SCALE_CLASSES)) {
            expect(row.min, cls).toBeLessThanOrEqual(row.target);
            expect(row.target, cls).toBeLessThanOrEqual(row.max);
        }
    });
});

describe('the scale audit: what it covers', () => {
    it('measures every shipped camp and room model (`measure:furniture-models`, `measure:camp-models`)', () => {
        expect(audit.unmeasured).toEqual([]);
        const registry = MODEL_REGISTRY as Readonly<Record<string, ModelRow>>;
        for (const id of Object.keys(CAMP_MODEL_BOUNDS)) expect(registry[id]?.status, id).toBe('shipped');
        for (const id of Object.keys(CAMP_MODEL_BOUNDS)) expect(FURNITURE_MODEL_BOUNDS[id], `${id} is in both tables`).toBeUndefined();
    });

    it('has a row for every furniture model, every authored landscape piece, every structure, the signpost, the stall, the pickups and the garden', () => {
        expect(rows.filter(row => row.family === 'furniture').length).toBe(furnitureFitAudit().rows.length);
        const pieces = Object.values(CAMP_SCENERY).reduce((n, list) => n + (list?.length ?? 0), 0);
        expect(rows.filter(row => row.family === 'scenery').length).toBe(pieces);
        for (const family of ['structure', 'sign', 'stall', 'pickup', 'garden'] as const) expect(rows.some(row => row.family === family), family).toBe(true);
        expect(new Set(rows.map(row => row.key)).size).toBe(rows.length);
    });
});

describe('every model stands inside its class\'s band', () => {
    it.each(rows.map(row => [row.key, row] as const))('%s', (key, row) => {
        const inL = (world: number): string => (world / LEADER_WORLD).toFixed(2);
        if (row.exception) {
            // An exception is for a row still out: one that has come in must lose it.
            expect(row.misses, `${key} carries an exception but stands inside its band (${inL(row.band.min)}–${inL(row.band.max)} L)`).not.toEqual([]);
            return;
        }
        expect(
            row.misses,
            `${key} (${row.cls}) stands ${inL(row.drawn.h)} L, outside ${inL(row.band.min)}–${inL(row.band.max)} L: bring it in by data, or give it a MODEL_SCALE_EXCEPTIONS row that says what would`,
        ).toEqual([]);
    });

    it('names no exception that is not a row', () => {
        const keys = new Set(rows.map(row => row.key));
        for (const key of Object.keys(MODEL_SCALE_EXCEPTIONS)) expect(keys.has(key), key).toBe(true);
    });
});

describe('fences first: no fence over a small Pokémon\'s shoulder', () => {
    const fence = MODEL_SCALE_CLASSES.fence;

    it('stands every fence and low wall in the fence band, in every view', () => {
        const fences = rows.filter(row => row.cls === 'fence');
        expect(fences.map(row => row.key)).toEqual(expect.arrayContaining(['fence', 'hedge', 'scenery:cliff/fence-lip-east']));
        for (const row of fences) {
            expect(row.drawn.h / LEADER_WORLD, row.key).toBeGreaterThanOrEqual(fence.min);
            expect(row.drawn.h / LEADER_WORLD, row.key).toBeLessThanOrEqual(fence.max);
        }
    });

    it('lays a long rail fence as more panels at the fence\'s height, never a taller fence (the Cliff\'s stood 1.8 L at its longest)', () => {
        const run = SCENERY_RUNS.rail_fence!;
        const row = MODEL_REGISTRY.scenery_rail_fence;
        for (const piece of (CAMP_SCENERY.cliff ?? []).filter(each => each.kind === 'rail_fence')) {
            const panels = sceneryPanels(piece);
            for (const panel of panels) {
                expect(2 * row.yOffset * panel.scale, panel.id).toBeCloseTo(run.heightL * LEADER_WORLD, 9);
                expect(panel.axes!.y).toBe(panel.scale);
            }
            // The run keeps the piece's authored length: the panels' x scales add up to its own.
            expect(panels.reduce((sum, panel) => sum + panel.axes!.x, 0), piece.id).toBeCloseTo(piece.scale ?? 1, 9);
            // Whole panels, none pulled more than a half off its own proportions.
            for (const panel of panels) expect(Math.abs(panel.axes!.x / panel.scale - 1), panel.id).toBeLessThanOrEqual(0.5);
        }
    });
});

describe('the same piece is the same size in the room and the yard', () => {
    /** A file as the library hands one back: one box the size of the measured one, at its row's size. */
    function measuredFile(modelId: string): THREE.Object3D {
        const bounds = FURNITURE_MODEL_BOUNDS[modelId];
        const size = [0, 1, 2].map(i => bounds.max[i] - bounds.min[i]);
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), new THREE.MeshBasicMaterial());
        mesh.position.set(...([0, 1, 2].map(i => (bounds.max[i] + bounds.min[i]) / 2) as [number, number, number]));
        const holder = new THREE.Group();
        holder.add(mesh);
        const row = (MODEL_REGISTRY as Readonly<Record<string, ModelRow>>)[modelId];
        holder.scale.setScalar(row.scale);
        holder.position.y += row.yOffset;
        return holder;
    }
    const sizeOf = (object: THREE.Object3D): THREE.Vector3 => {
        object.updateMatrixWorld(true);
        return new THREE.Box3().setFromObject(object).getSize(new THREE.Vector3());
    };
    const both = Object.values(FURNITURE_REGISTRY).filter(def =>
        hasYardModel(def) && !def.yardOnly && rows.some(row => row.key === def.id && row.views.includes('room') && row.views.includes('yard')));

    it('covers the outdoor pieces a room may hold too, the fence among them', () => {
        expect(both.length).toBeGreaterThan(40);
        expect(both.map(def => def.id)).toContain('fence');
    });

    it.each(both.map(def => [def.id] as const))('%s', id => {
        const def = getFurnitureDef(id)!;
        const spot = home3dModelSpot(furnitureFitRoom(def), furnitureFitPlacement(def))!;
        const room = sizeOf(home3dStandModel(measuredFile(spot.modelId), spot));
        const yard: RoomLayout = { id: EXTERIOR_ID, w: 14, h: 12, placed: [{ ...furnitureFitPlacement(def), x: 3, y: 3 }] };
        const slot = camp3dYardPieces(yard, FLAT_YARD_ORIGIN, campTestField())[0].model!;
        expect(slot.id).toBe(spot.modelId);
        const outdoors = sizeOf(camp3dStandYardModel(measuredFile(slot.id), slot));
        expect(outdoors.x, `${id} across`).toBeCloseTo(room.x, 6);
        expect(outdoors.y, `${id} high`).toBeCloseTo(room.y, 6);
        expect(outdoors.z, `${id} deep`).toBeCloseTo(room.z, 6);
    });
});

describe('docs/implementation/3d-look/model-scale.md', () => {
    // Specs are bundled for the browser but execute in Node, so reach process via globalThis.
    const root = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
    const doc = readFileSync(join(root, 'docs/implementation/3d-look/model-scale.md'), 'utf8');

    it('carries the audit as it stands (`pnpm run audit:model-scale -- --write` after a class, a fit row, a piece or a box changes)', () => {
        expect(modelScaleReviewSection(doc)).toBe(renderModelScaleReview(audit, { furniture: FURNITURE_MODEL_BOUNDS_MEASURED, camp: CAMP_MODEL_BOUNDS_MEASURED }));
    });
});
