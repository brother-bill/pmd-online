import { describe, expect, it } from 'vitest';
import { FURNITURE_REGISTRY } from '../../config/furniture-registry';
import type { FurnitureLayer } from '../../config/furniture-registry';
import OBJECTS_MANIFEST from '../../../../testing/fixtures/objects-manifest.json';
import { artSize, feetOffset } from '../home-draw/furniture-draw';
import { furniture3dKind, turnaroundFrame } from './furniture-3d-kind';
import { turnClockwise } from './facing';
import type { Furniture3dRow } from './furniture-3d-kind';
import { useFurnitureShapes } from '../../../../testing/furniture-shapes';

useFurnitureShapes();

/**
 * The 3D kind of a furniture row (design doc 58 §2.4, ticket H58-F1a).
 *
 * The fields land before any row sets them, so today every `object` row is
 * still a card and the 3D view draws exactly what it drew yesterday. What
 * this holds is the ORDER of the rules, and that a row which names a kind
 * also carries the art that kind is cut from.
 */

const TURNAROUND = { sheet: 'Driftwood_Table.Turnaround', art: { w: 32, h: 32 }, frames: ['S', 'W', 'N', 'E'] } as const;

function row(layer: FurnitureLayer, extra: Partial<Furniture3dRow> = {}): Furniture3dRow {
    return { layer, ...extra };
}

describe('furniture3dKind (doc 58 §2.4)', () => {
    it('1. lets the layer decide decals and surface cards, whatever else the row says', () => {
        const everything = { view3d: 'box', boxTop: 8, turnaround: TURNAROUND } as const;
        expect(furniture3dKind(row('floor', everything))).toBe('floor-decal');
        expect(furniture3dKind(row('rug', everything))).toBe('floor-decal');
        expect(furniture3dKind(row('wall', everything))).toBe('wall-decal');
        expect(furniture3dKind(row('surface', everything))).toBe('card');
    });

    it('2. lets `view3d` win over both art fields', () => {
        const both = { boxTop: 8, turnaround: TURNAROUND };
        expect(furniture3dKind(row('object', { ...both, view3d: 'card' }))).toBe('card');
        expect(furniture3dKind(row('object', { ...both, view3d: 'box' }))).toBe('box');
        expect(furniture3dKind(row('object', { ...both, view3d: 'turnaround' }))).toBe('turnaround');
    });

    it('3. makes a turnaround of a row with a turnaround sheet, ahead of its box cut', () => {
        expect(furniture3dKind(row('object', { turnaround: TURNAROUND }))).toBe('turnaround');
        expect(furniture3dKind(row('object', { turnaround: TURNAROUND, boxTop: 8 }))).toBe('turnaround');
    });

    it('4. makes a box of a row with a `boxTop`', () => {
        expect(furniture3dKind(row('object', { boxTop: 8 }))).toBe('box');
        expect(furniture3dKind(row('object', { boxTop: 0.5 }))).toBe('box');
    });

    it('5. leaves everything else a card', () => {
        expect(furniture3dKind(row('object'))).toBe('card');
    });
});

describe('the registry, by 3D kind (doc 58 §2.4)', () => {
    const all = Object.values(FURNITURE_REGISTRY);
    const TODAY: Record<FurnitureLayer, string> = {
        floor: 'floor-decal',
        rug: 'floor-decal',
        wall: 'wall-decal',
        surface: 'card',
        object: 'card',
    };

    it('draws a row that names no 3D art exactly as the 3D view does today', () => {
        for (const def of all) {
            if (def.view3d || def.boxTop !== undefined || def.turnaround || def.liesFlat) continue;
            expect(furniture3dKind(def), def.id).toBe(TODAY[def.layer]);
        }
    });

    it('lays a surface row that lies on its host\'s top flat, a floor decal (the diaries, doc 30 A6), and only a surface row', () => {
        const flat = all.filter(def => def.liesFlat);
        expect(flat.map(def => def.id).sort()).toEqual(['diary_green', 'diary_purple']);
        for (const def of flat) {
            expect(def.layer, def.id).toBe('surface');
            expect(furniture3dKind(def), def.id).toBe('floor-decal');
        }
        expect(furniture3dKind({ layer: 'surface', liesFlat: true })).toBe('floor-decal');
        expect(furniture3dKind({ layer: 'surface' })).toBe('card');
    });

    it('gives the 3D fields only to an object row: a decal or a surface item ignores them', () => {
        for (const def of all) {
            if (def.layer === 'object') continue;
            expect({ view3d: def.view3d, boxTop: def.boxTop, turnaround: def.turnaround }, def.id).toEqual({
                view3d: undefined,
                boxTop: undefined,
                turnaround: undefined,
            });
        }
    });

    it("refuses `view3d: 'box'` without a `boxTop` and `'turnaround'` without a `turnaround`", () => {
        for (const def of all) {
            if (def.view3d === 'box') expect(def.boxTop, `${def.id}: a box needs its boxTop`).toBeDefined();
            if (def.view3d === 'turnaround') {
                expect(def.turnaround, `${def.id}: a turnaround needs its sheet`).toBeDefined();
            }
        }
    });

    it('cuts a box top in half px steps, inside the standing picture', () => {
        for (const def of all) {
            if (def.boxTop === undefined) continue;
            expect(def.boxTop, def.id).toBeGreaterThan(0);
            expect(Number.isInteger(def.boxTop * 2), def.id).toBe(true);
            // The front face is what is left below the top, down to the feet.
            expect(def.boxTop, `${def.id}: no front face left`).toBeLessThan(artSize(def, 0).h - feetOffset(def, 0));
        }
    });

    it.each([
        ['chair_soft', 4, 56],
        ['chair_wood', 4, 56],
        ['extra_armchair_leather', 4, 56],
        ['toys_rocking_horse', 4, 56],
        ['hammock', 2, 68],
        ['spinning_wheel', 4, 56],
        ['potters_wheel', 4, 56],
        ['anvil', 2, 56],
        ['loom', 4, 68],
        ['sewing_machine', 4, 56],
        ['bath_toilet', 4, 56],
    ] as const)('resolves batch-2 %s to its published cardinal strip', (id, frames, canvas) => {
        const def = FURNITURE_REGISTRY[id];
        expect(furniture3dKind(def)).toBe('turnaround');
        expect(def.view3d).toBeUndefined();
        expect(def.rotations).toBe(4);
        expect(def.turnaround?.sheet).toBe(`Turn${frames}_${id}_oct8`);
        expect(OBJECTS_MANIFEST.sheets.find(sheet => sheet.key === def.turnaround?.sheet)).toMatchObject({
            frames_per_row: frames, rows: 1, frame_width: canvas, frame_height: canvas,
            width: frames * canvas, height: canvas,
        });
        // One declared way a frame, and the frame each rotation draws faces where the model does.
        expect(def.turnaround?.frames).toHaveLength(frames);
        for (const rot of [0, 1, 2, 3] as const) {
            const view = turnaroundFrame(def.turnaround!.frames, rot, def.facing);
            const want = turnClockwise(def.facing ?? 'S', rot);
            if (!view.flipX) expect(def.turnaround!.frames[view.frame], `${id} rot ${rot}`).toBe(want);
        }
    });

    it('turns a piece only with a sheet the CDN lists, drawn at a real size', () => {
        const keys = new Set(OBJECTS_MANIFEST.sheets.map(sheet => sheet.key));
        for (const def of all) {
            const turnaround = def.turnaround;
            if (!turnaround) continue;
            expect(keys.has(turnaround.sheet), `${def.id} → ${turnaround.sheet}`).toBe(true);
            expect(turnaround.art.w, def.id).toBeGreaterThan(0);
            expect(turnaround.art.h, def.id).toBeGreaterThan(0);
            if (turnaround.feet !== undefined) {
                expect(turnaround.feet, def.id).toBeGreaterThan(0);
                expect(Number.isInteger(turnaround.feet * 2), def.id).toBe(true);
            }
        }
    });
});

describe('turnaround cardinal frames (doc 58 §2.5, facing audit 2026-11-29)', () => {
    const rotations = [0, 1, 2, 3] as const;
    it.each([
        [['S', null, 'W', null, 'N', null, 'E', null], 'S', [0, 2, 4, 6], [false, false, false, false]],
        [['S', 'W', 'N', 'E'], 'S', [0, 1, 2, 3], [false, false, false, false]],
        [['S', 'E', 'N', 'W'], 'S', [0, 3, 2, 1], [false, false, false, false]],
        [['W', 'N', 'E', 'S'], 'S', [3, 0, 1, 2], [false, false, false, false]],
        [['S', 'E', 'N', 'W'], 'W', [3, 2, 1, 0], [false, false, false, false]],
        [['S', 'W'], 'S', [0, 1, 0, 1], [false, false, true, true]],
    ] as const)('draws from %j, rot-0 way %s, the frame facing where the model faces', (frames, facing, indices, flips) => {
        expect(rotations.map(rot => {
            const { frame, flipX } = turnaroundFrame(frames, rot, facing);
            return { frame, flipX };
        })).toEqual(indices.map((frame, i) => ({ frame, flipX: flips[i] })));
    });
    it('says what a stand-in shows: a mirrored side view is that side, the front standing in for the back is the front', () => {
        expect(turnaroundFrame(['S', 'W'], 3)).toEqual({ frame: 1, flipX: true, shows: 'E' });
        expect(turnaroundFrame(['S', 'W'], 2)).toEqual({ frame: 0, flipX: true, shows: 'S' });
    });
    it('refuses a strip that is not a supported turnaround', () => {
        expect(() => turnaroundFrame(['S', 'W', 'N'], 0)).toThrow('Unsupported turnaround strip');
    });
    it('refuses a strip with no view for a wanted way and no stand-in for it', () => {
        expect(() => turnaroundFrame(['W', 'E'], 0)).toThrow('no view for S');
    });
    it('makes the Driftwood pilot a turnaround while preserving the local box comparison', () => {
        const def = FURNITURE_REGISTRY['driftwood_table'];
        expect(furniture3dKind(def)).toBe('turnaround');
        expect(furniture3dKind({ ...def, view3d: 'box' })).toBe('box');
    });
});

describe('top source metadata does not select a representation', () => {
    it('cannot turn an ordinary card into a box or override layer/turnaround precedence', () => {
        const card = { layer: 'object' as const, boxTopSourceInset: 10 };
        expect(furniture3dKind(card)).toBe('card');
        expect(furniture3dKind({ ...card, boxTop: 8 })).toBe('box');
        expect(furniture3dKind({ ...card, boxTop: 8, turnaround: TURNAROUND })).toBe('turnaround');
        expect(furniture3dKind({ ...card, layer: 'surface' })).toBe('card');
        expect(furniture3dKind({ ...card, layer: 'floor' })).toBe('floor-decal');
    });
});
