import { describe, expect, it } from 'vitest';
import {
    GATE_THUMB,
    composeGateThumb,
    gateThumbPath,
    gateThumbSource,
    gateThumbTilesets,
    thumbFrameFor,
    type ThumbAtlasFrames,
} from './gate-thumb';

/** Dungeon thumbnails (doc 69 §4 [L], ticket G7): the fallback chain and the offline cut. */

const BASE = {
    tileset: 'TinyWoods',
    bossSpecies: 'Pikachu',
    cleared: true,
    unlocked: true,
    regionId: 'the-hometown-wilds',
    glyph: '?',
};

describe('gate thumbnails (G7)', () => {
    it('falls back thumb, then boss once cleared, then region, then glyph', () => {
        expect(gateThumbSource({ ...BASE, published: true })).toEqual({ kind: 'thumb', path: gateThumbPath('TinyWoods') });
        expect(gateThumbSource({ ...BASE, published: true, thumbFailed: true })).toEqual({ kind: 'boss', species: 'Pikachu' });
        expect(gateThumbSource({ ...BASE, published: false, cleared: false })).toEqual({
            kind: 'region',
            regionId: 'the-hometown-wilds',
        });
        expect(gateThumbSource({ ...BASE, published: false, bossMissing: true, regionId: null })).toEqual({
            kind: 'glyph',
            glyph: '?',
        });
        // A shut door shows no art of the place, published or not.
        expect(gateThumbSource({ ...BASE, published: true, unlocked: false }).kind).toBe('region');
        expect(gateThumbPath('MtBlaze')).toBe('feature/gate/thumb/MtBlaze.png');
    });

    it('picks each section tile, secondary falling back to floor', () => {
        const frames: ThumbAtlasFrames = {
            tileset_a_wall_7: { x: 0, y: 0, w: 24, h: 24 },
            tileset_a_floor_7: { x: 24, y: 0, w: 24, h: 24 },
            tileset_a_floor_1: { x: 48, y: 0, w: 24, h: 24 },
        };
        expect(thumbFrameFor(frames, 'wall')).toEqual(frames['tileset_a_wall_7']);
        expect(thumbFrameFor(frames, 'secondary')).toEqual(frames['tileset_a_floor_7']);
        expect(gateThumbTilesets([{ tileset: 'A' }, { tileset: 'B' }, { tileset: 'A' }])).toEqual(['A', 'B']);
    });

    it('takes the solid middle (index 7), never the top-left corner at index 0', () => {
        // #4727 T1's survey: `_0` carries the rim along its top and left.
        const frames: ThumbAtlasFrames = {
            tileset_0_wall_0: { x: 0, y: 0, w: 24, h: 24 },
            tileset_0_wall_7: { x: 24, y: 0, w: 24, h: 24 },
            tileset_1_wall_7: { x: 48, y: 0, w: 24, h: 24 },
            tileset_0_floor_0: { x: 72, y: 0, w: 24, h: 24 },
        };
        expect(thumbFrameFor(frames, 'wall')).toEqual(frames['tileset_0_wall_7']);
        // A section with only the corner has no tile to cut.
        expect(thumbFrameFor(frames, 'floor')).toBeNull();
        expect(thumbFrameFor(frames, 'secondary')).toBeNull();
    });

    it('cuts an opaque 128 x 96 room: wall on top, floor below; no wall tile throws', () => {
        // Atlas 48 x 24: a red wall tile, then a green floor tile.
        const width = 48;
        const data = new Uint8Array(width * 24 * 4);
        for (let y = 0; y < 24; y++) {
            for (let x = 0; x < width; x++) {
                const i = (y * width + x) * 4;
                data.set(x < 24 ? [200, 0, 0, 255] : [0, 200, 0, 255], i);
            }
        }
        const frames: ThumbAtlasFrames = {
            tileset_a_wall_7: { x: 0, y: 0, w: 24, h: 24 },
            tileset_a_floor_7: { x: 24, y: 0, w: 24, h: 24 },
        };
        const out = composeGateThumb({ width, height: 24, data }, frames);
        expect([out.width, out.height]).toEqual([GATE_THUMB.w, GATE_THUMB.h]);
        const px = (x: number, y: number) => [...out.data.slice((y * out.width + x) * 4, (y * out.width + x) * 4 + 4)];
        expect(px(5, 5)).toEqual([200, 0, 0, 255]);
        expect(px(5, 90)).toEqual([0, 200, 0, 255]);
        expect(() => composeGateThumb({ width, height: 24, data }, { tileset_a_floor_7: frames['tileset_a_floor_7'] })).toThrow();
    });
});
