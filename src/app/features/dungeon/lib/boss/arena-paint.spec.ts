import { describe, expect, it } from 'vitest';
import type Phaser from 'phaser';
import { TestEventEmitter } from '../../../../../testing/phaser.mock';
import { TEAM_CIRCLE } from '../../../../shared/config/entity-shadow.config';
import { INVERTED_ARENAS, type ArenaTone } from '../../config/inverted-arena.config';
import { FLOOR_ART, canvasTextures, roomTiles } from './arena-canvas.fixture';
import { ARENA_FLOOR_TEXTURE, floorRect, paintArena, paintProp, tonePixels } from './arena-paint';

const ROW = INVERTED_ARENAS['world-abyss'];

function toned(color: readonly number[], tone: ArenaTone): number[] {
    const data = new Uint8ClampedArray([...color, 128]);
    tonePixels(data, tone);
    expect(data[3], 'alpha is kept').toBe(128);
    return [...data.subarray(0, 3)];
}

/** WCAG contrast of two colors. */
function contrast(a: readonly number[], b: readonly number[]): number {
    const light = (color: readonly number[]) => {
        const [r, g, bl] = color.map(v => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    };
    const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}

function scene(opts: Parameters<typeof canvasTextures>[0] = {}) {
    const canvas = canvasTextures(opts);
    const images: { key: string; emit(event: string): void }[] = [];
    const subject = {
        textures: canvas.textures,
        add: {
            image: (_x: number, _y: number, key: string) => {
                const image = Object.assign(new TestEventEmitter(), { key, setOrigin: () => image });
                images.push(image);
                return image;
            },
        },
    } as unknown as Phaser.Scene;
    return { ...canvas, scene: subject, images };
}

describe('tonePixels', () => {
    it('scales, offsets and tints, and a negative scale inverts', () => {
        expect(toned([10, 20, 30], { scale: 1, offset: 0, saturation: 1, rgb: [1, 1, 1] })).toEqual([10, 20, 30]);
        expect(toned([10, 20, 30], { scale: -1, offset: 1, saturation: 1, rgb: [1, 1, 1] })).toEqual([245, 235, 225]);
        const gray = toned([200, 100, 50], { scale: 1, offset: 0, saturation: 0, rgb: [1, 1, 1] });
        expect(new Set(gray).size).toBe(1);
        expect(toned([100, 100, 100], { scale: 1, offset: 0, saturation: 1, rgb: [1, 0.5, 2] })).toEqual([100, 50, 200]);
    });

    it('leaves the World Abyss floor a color the team\'s yellow circle and a foe\'s black shadow both stand out on', () => {
        const floor = toned(FLOOR_ART.color, ROW.floor);
        const yellow = [TEAM_CIRCLE.outer >> 16, (TEAM_CIRCLE.outer >> 8) & 255, TEAM_CIRCLE.outer & 255];
        expect(contrast(floor, yellow)).toBeGreaterThan(4);
        expect(contrast(floor, [0, 0, 0])).toBeGreaterThan(2.5);
    });
});

describe('paintArena', () => {
    it('paints the floor and the walls each in their tone, with a line just outside the floor, and lays it on the tiles', () => {
        const h = scene();
        const tiles = roomTiles();
        expect(floorRect(tiles.drawnCells())).toEqual({ left: 2, top: 2, right: 4, bottom: 3 });
        const picture = paintArena(h.scene, tiles, ROW);
        expect(tiles.laid).toEqual([picture]);
        const canvas = h.made.get(ARENA_FLOOR_TEXTURE)!;
        expect(canvas).toMatchObject({ width: 7 * 24, height: 6 * 24, refreshed: 1 });
        const at = (x: number, y: number) => [...canvas.pixels.subarray((y * canvas.width + x) * 4, (y * canvas.width + x) * 4 + 3)];
        expect(at(60, 60)).toEqual(toned(FLOOR_ART.color, ROW.floor));
        expect(at(5, 5)).toEqual(toned([200, 100, 50], ROW.wall));
        const edge = [0xf4, 0xe9, 0xb0];
        for (const [x, y] of [[47, 60], [46, 60], [120, 60], [121, 60], [60, 47], [60, 96], [46, 46], [121, 97]]) {
            expect(at(x, y), `${x},${y}`).toEqual(edge);
        }
        expect(at(48, 48)).not.toEqual(edge);
        expect(at(45, 60)).not.toEqual(edge);
    });

    it('takes its texture with the picture', () => {
        const h = scene();
        paintArena(h.scene, roomTiles(), ROW);
        h.images[0].emit('destroy');
        expect(h.made.has(ARENA_FLOOR_TEXTURE)).toBe(false);
    });

    it.each([
        ['no canvas textures', { canvas: false }],
        ['art that cannot be read back', { readable: false }],
    ])('lays nothing with %s', (_name, opts) => {
        const h = scene(opts);
        const tiles = roomTiles();
        expect(paintArena(h.scene, tiles, ROW)).toBeNull();
        expect(tiles.laid).toEqual([]);
        expect(h.made.size).toBe(0);
    });

    it('lays nothing over a floor with no open tile', () => {
        const h = scene();
        expect(paintArena(h.scene, { drawnCells: () => [], layOver: () => undefined }, ROW)).toBeNull();
    });
});

describe('paintProp', () => {
    it('paints one toned copy a texture, and uses it again', () => {
        const h = scene();
        const key = paintProp(h.scene, 'door', ROW.hanging);
        expect(key).not.toBe('door');
        expect([...h.made.get(key)!.pixels.subarray(0, 3)]).toEqual(toned([100, 100, 100], ROW.hanging));
        expect(paintProp(h.scene, 'door', ROW.hanging)).toBe(key);
        expect(h.made.size).toBe(1);
    });

    it.each([{ canvas: false }, { readable: false }])('falls back to the art itself (%o)', opts => {
        const h = scene(opts);
        expect(paintProp(h.scene, 'door', ROW.hanging)).toBe('door');
        expect(h.made.size).toBe(0);
    });
});
