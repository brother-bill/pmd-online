import { describe, expect, it } from 'vitest';

import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { parseTilesetFrame } from './home-3d-surface-frames';
import { home3dWeave, home3dWeaveRows, type Home3dWeave, type Home3dWeaveRequest } from './home-3d-surface-weave';

/** The 3D room's woven faces (#4727, T2): which atlas frame each tile is. */

/** An atlas's frame names: `variants` of each of the indices, in both sections, plus noise a weave must skip. */
function atlas(variants: Partial<Record<string, readonly string[]>>): string[] {
    const names: string[] = ['tileset_0_secondary_7', 'tileset_0_frame0_0.9_wall_7', 'not_a_tile'];
    for (const [key, list] of Object.entries(variants)) {
        for (const variant of list ?? []) names.push(`tileset_${variant}_${key}`);
    }
    // Corners and other indices the weave never draws.
    names.push('tileset_0_wall_0', 'tileset_0_floor_0', 'tileset_1_floor_3');
    return names;
}

const THREE_EACH = atlas({
    wall_7: ['0', '1', '2'],
    wall_13: ['0', '1', '2'],
    wall_1: ['0', '1', '2'],
    floor_7: ['0', '1', '2'],
});

const FLOOR: Home3dWeaveRequest = { section: 'floor', variant: '0', face: 'floor', cols: 12, rows: 8, salt: 'tilesets/TinyWoods/dungeon-atlas' };
const BACK: Home3dWeaveRequest = { section: 'wall', variant: '0', face: 'back', cols: 12, rows: 2, salt: 'tilesets/TinyWoods/dungeon-atlas' };

function at(weave: Home3dWeave, col: number, row: number): string {
    return weave.tiles[row * weave.cols + col];
}

/** Every pair of tiles side by side or one above the other. */
function neighbors(weave: Home3dWeave): [string, string][] {
    const out: [string, string][] = [];
    for (let row = 0; row < weave.rows; row++) {
        for (let col = 0; col < weave.cols; col++) {
            if (col + 1 < weave.cols) out.push([at(weave, col, row), at(weave, col + 1, row)]);
            if (row + 1 < weave.rows) out.push([at(weave, col, row), at(weave, col, row + 1)]);
        }
    }
    return out;
}

const indexOf = (name: string) => parseTilesetFrame(name)!;

describe('home3dWeave — a 3D room face woven from its atlas', () => {
    it('weaves a floor from the solid middle alone, in all its variants, the swatch\'s own the commonest', () => {
        const weave = home3dWeave(THREE_EACH, FLOOR)!;
        expect(weave.cols).toBe(12);
        expect(weave.rows).toBe(8);
        expect(weave.tiles).toHaveLength(96);
        for (const tile of weave.tiles) expect(indexOf(tile)).toMatchObject({ kind: 'base', section: 'floor', index: 7 });
        const counts = new Map<string, number>();
        for (const tile of weave.tiles) counts.set(tile, (counts.get(tile) ?? 0) + 1);
        expect([...counts.keys()].sort()).toEqual(['tileset_0_floor_7', 'tileset_1_floor_7', 'tileset_2_floor_7']);
        const ground = counts.get('tileset_0_floor_7')!;
        expect(ground).toBeGreaterThan(counts.get('tileset_1_floor_7')!);
        expect(ground).toBeGreaterThan(counts.get('tileset_2_floor_7')!);
        // Roughly the ground share: never all ground, never mostly accents.
        expect(ground / 96).toBeGreaterThan(HOME_3D.surfaces.weave.groundShare - 0.2);
        expect(ground / 96).toBeLessThan(HOME_3D.surfaces.weave.groundShare + 0.2);
    });

    it('never stands an accent beside a copy of itself, across or up and down', () => {
        for (const salt of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) {
            for (const request of [{ ...FLOOR, salt }, { ...BACK, salt }, { ...FLOOR, salt, cols: 20, rows: 14 }]) {
                const weave = home3dWeave(THREE_EACH, request)!;
                const ground = weave.tiles.find(tile => indexOf(tile).variant === '0');
                for (const [a, b] of neighbors(weave)) {
                    if (a === b) expect(indexOf(a).variant).toBe('0');
                }
                expect(ground).toBeDefined();
            }
        }
        // One accent alone is never checkered: it is spaced among the ground.
        const two = atlas({ floor_7: ['0', '1'] });
        const weave = home3dWeave(two, FLOOR)!;
        for (const [a, b] of neighbors(weave)) expect(a === 'tileset_1_floor_7' && b === a).toBe(false);
        expect(weave.tiles.filter(tile => tile === 'tileset_1_floor_7').length).toBeGreaterThan(0);
        expect(weave.tiles.filter(tile => tile === 'tileset_1_floor_7').length).toBeLessThan(48);
    });

    it('lets the ground stand beside itself, so a tileset with one accent is never checkered (owner, 2026-11-24)', () => {
        const two = atlas({ floor_7: ['0', '1'] });
        const weave = home3dWeave(two, FLOOR)!;
        const pairs = neighbors(weave);
        const groundPairs = pairs.filter(([a, b]) => a === b && a === 'tileset_0_floor_7').length;
        // The rule as shipped: plain tiles flow into each other...
        expect(groundPairs).toBeGreaterThan(pairs.length / 3);
        // ...and the weave is not the checkerboard the literal "never beside an identical copy" would force.
        const checker = weave.tiles.every((tile, i) => (tile === 'tileset_1_floor_7') === ((i % weave.cols) + Math.floor(i / weave.cols)) % 2 > 0);
        const inverse = weave.tiles.every((tile, i) => (tile === 'tileset_0_floor_7') === ((i % weave.cols) + Math.floor(i / weave.cols)) % 2 > 0);
        expect(checker || inverse).toBe(false);
    });

    it('lays a wall face\'s south-open edge along the floor, its north-open edge under the beam, the middle between', () => {
        expect(home3dWeaveRows('back', 2)).toEqual(['openNorth', 'openSouth']);
        expect(home3dWeaveRows('left', 4)).toEqual(['openNorth', 'solidMiddle', 'solidMiddle', 'openSouth']);
        expect(home3dWeaveRows('back', 1)).toEqual(['openSouth']);
        expect(home3dWeaveRows('floor', 3)).toEqual(['solidMiddle', 'solidMiddle', 'solidMiddle']);

        const weave = home3dWeave(THREE_EACH, { ...BACK, rows: 4 })!;
        const rowIndices = (row: number) => new Set(weave.tiles.slice(row * 12, row * 12 + 12).map(tile => indexOf(tile).index));
        expect(rowIndices(0)).toEqual(new Set([1]));
        expect(rowIndices(1)).toEqual(new Set([7]));
        expect(rowIndices(2)).toEqual(new Set([7]));
        expect(rowIndices(3)).toEqual(new Set([13]));
        for (const tile of weave.tiles) expect(indexOf(tile).section).toBe('wall');
    });

    it('fills an edge row with the middle where the tileset has no such edge', () => {
        const noNorth = atlas({ wall_7: ['0', '1'], wall_13: ['0'] });
        const weave = home3dWeave(noNorth, BACK)!;
        expect(new Set(weave.tiles.slice(0, 12).map(tile => indexOf(tile).index))).toEqual(new Set([7]));
        expect(new Set(weave.tiles.slice(12).map(tile => indexOf(tile).index))).toEqual(new Set([13]));
        // One variant of the edge: no alternative, so every tile of that row is it.
        expect(new Set(weave.tiles.slice(12))).toEqual(new Set(['tileset_0_wall_13']));
    });

    it('grounds on the swatch\'s own variant, or the first the atlas has', () => {
        const weave = home3dWeave(THREE_EACH, { ...FLOOR, variant: '2' })!;
        const counts = (variant: string) => weave.tiles.filter(tile => indexOf(tile).variant === variant).length;
        expect(counts('2')).toBeGreaterThan(counts('0'));
        expect(counts('2')).toBeGreaterThan(counts('1'));
        const missing = home3dWeave(atlas({ floor_7: ['1', '3'] }), { ...FLOOR, variant: '0' })!;
        const ones = missing.tiles.filter(tile => tile === 'tileset_1_floor_7').length;
        expect(ones).toBeGreaterThan(missing.tiles.length / 2);
    });

    it('is the same on every call, and differs by face and by atlas', () => {
        expect(home3dWeave(THREE_EACH, FLOOR)).toEqual(home3dWeave(THREE_EACH, FLOOR));
        expect(home3dWeave([...THREE_EACH].reverse(), FLOOR)).toEqual(home3dWeave(THREE_EACH, FLOOR));
        const back = home3dWeave(THREE_EACH, BACK)!;
        const left = home3dWeave(THREE_EACH, { ...BACK, face: 'left' })!;
        expect(left.tiles).not.toEqual(back.tiles);
        const other = home3dWeave(THREE_EACH, { ...FLOOR, salt: 'tilesets/MtBlaze/dungeon-atlas' })!;
        expect(other.tiles).not.toEqual(home3dWeave(THREE_EACH, FLOOR)!.tiles);
    });

    it('gives nothing to weave without a solid middle, or for an empty face', () => {
        expect(home3dWeave(atlas({ wall_13: ['0'], wall_1: ['0'] }), BACK)).toBeNull();
        expect(home3dWeave(THREE_EACH, { ...FLOOR, cols: 0 })).toBeNull();
        expect(home3dWeave(THREE_EACH, { ...FLOOR, rows: 0 })).toBeNull();
        // Animation frames are never drawn still: only base tiles.
        expect(home3dWeave(['tileset_0_frame0_0.9_floor_7'], FLOOR)).toBeNull();
    });
});
