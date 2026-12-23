import { describe, expect, it } from 'vitest';
import {
    GATE_THUMB,
    composeGateThumb,
    gateThumbPath,
    gateThumbSource,
    gateThumbTilesets,
    gateThumbWanted,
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
    it('shows the picture on an uncleared place, the boss on a cleared one, then region, then glyph', () => {
        const uncleared = { ...BASE, cleared: false };
        expect(gateThumbSource({ ...uncleared, thumbReady: true })).toEqual({ kind: 'thumb', path: gateThumbPath('TinyWoods') });
        // Cleared keeps its boss's portrait, picture or no picture (owner, 2026-12-22).
        expect(gateThumbSource({ ...BASE, thumbReady: true })).toEqual({ kind: 'boss', species: 'Pikachu' });
        // Not loaded yet, or not on the CDN: the region's icon.
        expect(gateThumbSource(uncleared)).toEqual({ kind: 'region', regionId: 'the-hometown-wilds' });
        expect(gateThumbSource({ ...uncleared, regionId: null })).toEqual({ kind: 'glyph', glyph: '?' });
        // A cleared place with no boss portrait does not turn into a picture.
        expect(gateThumbSource({ ...BASE, thumbReady: true, bossMissing: true }).kind).toBe('region');
        // A shut door shows no art of the place.
        expect(gateThumbSource({ ...uncleared, thumbReady: true, unlocked: false }).kind).toBe('region');
        expect(gateThumbPath('MtBlaze')).toBe('feature/gate/thumb/MtBlaze.png');
    });

    it('wants a file only for an open, uncleared place', () => {
        const open = { tileset: 'TinyWoods', cleared: false, unlocked: true };
        expect(gateThumbWanted(open)).toBe('feature/gate/thumb/TinyWoods.png');
        expect(gateThumbWanted({ ...open, cleared: true })).toBeNull();
        expect(gateThumbWanted({ ...open, unlocked: false })).toBeNull();
        expect(gateThumbWanted({ ...open, tileset: null })).toBeNull();
    });

    it('skips a wall variant of one flat color for one with rock drawn on it', () => {
        // Atlas 72 x 24: a flat red wall, a wall with a dark speck, a green floor.
        const width = 72;
        const data = new Uint8Array(width * 24 * 4);
        for (let i = 0; i < width * 24; i++) {
            const x = i % width;
            data.set(x < 24 ? [200, 0, 0, 255] : x < 48 ? [0, 0, 200, 255] : [0, 200, 0, 255], i * 4);
        }
        data.set([9, 9, 9, 255], (3 * width + 24 + 3) * 4);
        const flat = { x: 0, y: 0, w: 24, h: 24 };
        const rock = { x: 24, y: 0, w: 24, h: 24 };
        const floor = { x: 48, y: 0, w: 24, h: 24 };
        const wallOf = (frames: ThumbAtlasFrames) => [...composeGateThumb({ width, height: 24, data }, frames).data.slice(0, 4)];
        expect(wallOf({ tileset_0_wall_7: flat, tileset_1_wall_7: rock, tileset_0_floor_7: floor })).toEqual([0, 0, 200, 255]);
        // Variant 0 stays when it has rock of its own, and when nothing else does.
        expect(wallOf({ tileset_0_wall_7: rock, tileset_1_wall_7: flat, tileset_0_floor_7: floor })).toEqual([0, 0, 200, 255]);
        expect(wallOf({ tileset_0_wall_7: flat, tileset_0_floor_7: floor })).toEqual([200, 0, 0, 255]);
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
