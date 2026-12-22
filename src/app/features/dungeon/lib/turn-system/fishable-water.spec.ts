import { describe, expect, it } from 'vitest';
import { DmaType } from '../dungeon-renderer/dungeon-tile-selector';
import { waterBeside } from './fishable-water';

/** Where a line can be cast from (doc 27 §2.3). */
describe('waterBeside: water to fish in beside a tile', () => {
    const AT = { x: 3, y: 4 };

    /** Floor everywhere but the listed secondary tiles. */
    const floorWith = (...secondary: readonly (readonly [number, number])[]) => (x: number, y: number) =>
        secondary.some(([sx, sy]) => sx === x && sy === y) ? DmaType.SECONDARY : DmaType.FLOOR;

    it.each([
        ['up', 3, 3],
        ['right', 4, 4],
        ['down', 3, 5],
        ['left', 2, 4],
    ] as const)('counts water %s of it', (_side, x, y) => {
        expect(waterBeside(floorWith([x, y]), AT, 'water')).toBe(true);
    });

    it('does not count the four diagonals', () => {
        expect(waterBeside(floorWith([2, 3], [4, 3], [2, 5], [4, 5]), AT, 'water')).toBe(false);
    });

    it('does not count the tile stood on', () => {
        expect(waterBeside(floorWith([3, 4]), AT, 'water')).toBe(false);
    });

    it('does not count water two tiles away', () => {
        expect(waterBeside(floorWith([3, 2], [5, 4]), AT, 'water')).toBe(false);
    });

    it.each(['lava', 'chasm'] as const)('finds none on a %s floor', kind => {
        expect(waterBeside(floorWith([3, 3], [4, 4], [3, 5], [2, 4]), AT, kind)).toBe(false);
    });

    it('finds none beside plain floor, walls or the edge of the map', () => {
        expect(waterBeside(() => DmaType.FLOOR, AT, 'water')).toBe(false);
        expect(waterBeside(() => DmaType.WALL, AT, 'water')).toBe(false);
        expect(waterBeside(() => undefined, { x: 0, y: 0 }, 'water')).toBe(false);
    });
});
