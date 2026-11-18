import { describe, expect, it } from 'vitest';
import DOORWAYS from '../../../../testing/fixtures/house-doorways.json';
import OBJECTS from '../../../../testing/fixtures/objects-manifest.json';
import { CELL_PX } from '../../lib/home-draw/furniture-draw';
import { HOUSES, getHouse, houseDoorX } from './house-registry';
import type { HouseDef } from './house-registry';

/**
 * The door cell is under the drawn doorway (2026-11-18, the dome and the
 * tree hut). A structure is drawn feet-anchored on the camp's door point,
 * the cell the player walks in from, with its `houseDoorX` column over it.
 * The dome and the hut draw their doorways right of the middle, so a wrong
 * anchor stands the door cell under a wall and the player walks in through
 * it.
 *
 * The doorway is FOUND in the pixels, not restated: a flood fill from a point
 * inside it, over the doorway's own kind of pixel. That is the dark of an
 * open doorway, or for a shut door the opaque, non-outline wood its outline
 * encloses. `house-doorways.json` is each sheet's frame as served, so a
 * redrawn sheet is a refreshed fixture and this spec re-reads the doorway.
 */

type Mask = readonly string[];
const MASKS = DOORWAYS as unknown as Record<string, Mask>;

/** A point inside each sheet's doorway, read off the PNG, and what fills it. */
const DOORWAY_SEEDS: Readonly<Record<string, { x: number; y: number; kind: 'open' | 'shut' }>> = {
    'House_Normal.None': { x: 56, y: 94, kind: 'open' },
    'House_Dome.None': { x: 67, y: 90, kind: 'open' },
    'House_Tree.None': { x: 69, y: 90, kind: 'shut' },
};

interface Region {
    readonly pixels: number;
    readonly left: number;
    readonly right: number;
    readonly top: number;
    readonly bottom: number;
}

/** The 4-connected region of `kind` pixels around the seed, and its bounds (inclusive). */
function doorway(mask: Mask, seed: { x: number; y: number; kind: 'open' | 'shut' }): Region {
    const fills = seed.kind === 'open' ? (c: string) => c === '#' : (c: string) => c !== '#' && c !== '.';
    expect(fills(mask[seed.y][seed.x]), 'the seed is inside its doorway').toBe(true);
    const seen = new Set([`${seed.x},${seed.y}`]);
    const queue = [[seed.x, seed.y]];
    let left = seed.x, right = seed.x, top = seed.y, bottom = seed.y;
    while (queue.length) {
        const [x, y] = queue.pop()!;
        left = Math.min(left, x); right = Math.max(right, x);
        top = Math.min(top, y); bottom = Math.max(bottom, y);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = x + dx, ny = y + dy;
            if (ny < 0 || ny >= mask.length || nx < 0 || nx >= mask[ny].length) continue;
            const key = `${nx},${ny}`;
            if (!seen.has(key) && fills(mask[ny][nx])) { seen.add(key); queue.push([nx, ny]); }
        }
    }
    return { pixels: seen.size, left, right, top, bottom };
}

function frameOf(sheet: string): { w: number; h: number } {
    const entry = OBJECTS.sheets.find(row => row.key === sheet);
    expect(entry, `${sheet} is in the frozen objects manifest`).toBeDefined();
    return { w: entry!.frame_width, h: entry!.frame_height };
}

/** The door cell's columns and top, in the sheet's own px (feet at the frame's bottom). */
function doorCell(house: HouseDef, anchor = houseDoorX(house)): { left: number; right: number; top: number } {
    const frame = frameOf(house.sheet);
    const sx = frame.w / house.art.w, sy = frame.h / house.art.h;
    return {
        left: (anchor - CELL_PX / 2) * sx,
        right: (anchor + CELL_PX / 2) * sx,
        // The door point is the cell's centre and the art's feet.
        top: frame.h - (CELL_PX / 2) * sy,
    };
}

const CHECKED = HOUSES.filter(house => house.sheet in DOORWAY_SEEDS);

describe('the door cell under the drawn doorway', () => {
    it('reads the dome, the hut and the plain painting off their PNGs', () => {
        expect(CHECKED.map(house => house.id).sort()).toEqual(['dome', 'hut']);
        // The legacy painting is the plain house's `visual.legacy`, not a row of
        // its own: the control, whose doorway is the middle.
        const legacy = getHouse('house')!.visual!.legacy;
        expect(legacy.sheet).toBe('House_Normal.None');
        for (const sheet of Object.keys(DOORWAY_SEEDS)) {
            const frame = frameOf(sheet);
            expect(MASKS[sheet], sheet).toHaveLength(frame.h);
            for (const row of MASKS[sheet]) expect(row).toHaveLength(frame.w);
        }
    });

    for (const house of [...CHECKED, getHouse('house')!.visual!.legacy]) {
        it(`${house.id} (${house.sheet}) stands its doorway on the door point`, () => {
            const found = doorway(MASKS[house.sheet], DOORWAY_SEEDS[house.sheet]);
            const cell = doorCell(house);
            // A doorway, not a speck and not the whole wall.
            expect(found.pixels).toBeGreaterThan(150);
            expect(found.pixels).toBeLessThan(1200);
            expect(found.right - found.left + 1).toBeGreaterThanOrEqual(CELL_PX);
            // Every column of the door cell is a column of the doorway…
            expect(cell.left).toBeGreaterThanOrEqual(found.left);
            expect(cell.right).toBeLessThanOrEqual(found.right + 1);
            // …centred on it to a pixel or two…
            expect(Math.abs((found.left + found.right + 1) / 2 - (cell.left + cell.right) / 2)).toBeLessThanOrEqual(2);
            // …and the doorway comes down to the cell: it ends at most half a
            // cell above the cell's top, inside the art.
            expect(found.bottom).toBeGreaterThanOrEqual(cell.top - CELL_PX / 2);
            expect(found.bottom).toBeLessThan(MASKS[house.sheet].length);
        });
    }

    it('would stand the dome and the hut under a wall with the middle as the anchor', () => {
        for (const id of ['dome', 'hut'] as const) {
            const house = getHouse(id)!;
            const found = doorway(MASKS[house.sheet], DOORWAY_SEEDS[house.sheet]);
            const middle = doorCell(house, house.art.w / 2);
            expect(middle.left < found.left || middle.right > found.right + 1, id).toBe(true);
        }
    });

    it('gives the dome and the hut the plain house’s box and ground, from tier 2 and 3, with no promise left', () => {
        const plain = getHouse('house')!;
        for (const id of ['dome', 'hut'] as const) {
            const house = getHouse(id)!;
            expect(house.art, id).toEqual(plain.art);
            expect(frameOf(house.sheet), id).toEqual(plain.art);
            expect(house.footprint, id).toEqual(plain.footprint);
            // One held frame and no night twin, as the legacy painting.
            expect(house.visual, id).toBeUndefined();
            expect(house.awaitingArt, id).toBeUndefined();
        }
        expect(getHouse('dome')!.minTier).toBe(2);
        expect(getHouse('hut')!.minTier).toBe(3);
        expect(HOUSES.filter(house => house.awaitingArt)).toEqual([]);
    });
});
