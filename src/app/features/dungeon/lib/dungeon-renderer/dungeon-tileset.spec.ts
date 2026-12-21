import { describe, expect, it } from 'vitest';
import { dtefAtlasFrames, fakeTileScene } from '../../../../../testing/dungeon-tile-scene.fake';
import type { FakeTileObject } from '../../../../../testing/dungeon-tile-scene.fake';
import { DungeonTileset } from './dungeon-tileset';

/**
 * `DungeonTileset` plays a tile's atlas animation over its base image,
 * except a still secondary layer (`STILL_SECONDARY_TILESETS`): Moonlit
 * Courtyard's animated water edges carry a green bank its blue lawn does
 * not have (Discord 2026-12-12).
 */

const ATLAS = 'test-atlas';
const ANIMATED = ['0_secondary_7', '0_secondary_1', '0_floor_4', '0_wall_7'];

function tileset(mapName: string) {
    const fake = fakeTileScene(ATLAS, dtefAtlasFrames(ANIMATED));
    const ts = new DungeonTileset(fake.scene, mapName, 24, ATLAS);
    /** The fake's base image and animation sprite for one tile. */
    const draw = (section: string, index: number) => {
        const { base, animation } = ts.createTileSprite(0, 0, section, index, '0');
        return { base: base as unknown as FakeTileObject, animation: animation as unknown as FakeTileObject | undefined };
    };
    return { draw, anims: fake.anims };
}

describe('DungeonTileset animations', () => {
    it('animates every section of an ordinary tileset, its water included', () => {
        const { draw, anims } = tileset('TinyWoods');
        expect(draw('secondary', 7).animation?.playing).toBe('ts:TinyWoods:0_secondary_7');
        expect(draw('secondary', 1).animation?.playing).toBe('ts:TinyWoods:0_secondary_1');
        expect(draw('floor', 4).animation?.playing).toBe('ts:TinyWoods:0_floor_4');
        expect(anims.size).toBe(ANIMATED.length);
    });

    it("draws Moonlit Courtyard's secondary layer still, middle and edges alike, and animates the rest", () => {
        const { draw, anims } = tileset('MoonlitCourtyard');
        const middle = draw('secondary', 7);
        const edge = draw('secondary', 1);
        expect(middle.base.frame).toBe('tileset_0_secondary_7');
        expect(middle.animation).toBeUndefined();
        expect(edge.base.frame).toBe('tileset_0_secondary_1');
        expect(edge.animation).toBeUndefined();
        expect(draw('floor', 4).animation?.playing).toBe('ts:MoonlitCourtyard:0_floor_4');
        expect(draw('wall', 7).animation?.playing).toBe('ts:MoonlitCourtyard:0_wall_7');
        // No animation is registered for the still layer either.
        expect([...anims].sort()).toEqual(['ts:MoonlitCourtyard:0_floor_4', 'ts:MoonlitCourtyard:0_wall_7']);
    });
});
