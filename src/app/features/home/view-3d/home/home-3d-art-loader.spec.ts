import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { loadHome3dArt, type Home3dArtTextures } from './home-3d-art-loader';
import { home3dWeave } from './home-3d-surface-weave';

/** `loadHome3dArt` (#4727): each kind of `Home3dArt` to its `PmdAssetTextures` call, a weave through `home3dWeave`. */

const BASE = 'tilesets/TinyWoods/dungeon-atlas';
const FRAMES = ['tileset_0_floor_7', 'tileset_1_floor_7', 'tileset_0_wall_7', 'tileset_0_wall_13', 'tileset_0_wall_1'];

function registry(frames: readonly string[] = FRAMES): Home3dArtTextures & { [K in keyof Home3dArtTextures]: ReturnType<typeof vi.fn> } {
    const texture = () => Promise.resolve(new THREE.Texture());
    return {
        atlasFrame: vi.fn(texture),
        atlasFrameNames: vi.fn(() => Promise.resolve(frames)),
        atlasTiles: vi.fn(texture),
        image: vi.fn(texture),
        imageRegion: vi.fn(texture),
    };
}

describe('loadHome3dArt', () => {
    it('weaves a face from the atlas\'s own frame names and draws it as one grid', async () => {
        const textures = registry();
        await loadHome3dArt(textures, { kind: 'weave', base: BASE, section: 'wall', variant: '0', face: 'back', cols: 6, rows: 2 });
        expect(textures.atlasFrameNames).toHaveBeenCalledWith(BASE);
        const expected = home3dWeave(FRAMES, { section: 'wall', variant: '0', face: 'back', cols: 6, rows: 2, salt: BASE });
        expect(textures.atlasTiles).toHaveBeenCalledWith(BASE, expected);
        expect(textures.atlasFrame).not.toHaveBeenCalled();
    });

    it('rejects a weave the atlas has no solid middle for, so the room draws its one-tile fallback', async () => {
        const textures = registry(['tileset_0_wall_13']);
        await expect(loadHome3dArt(textures, { kind: 'weave', base: BASE, section: 'wall', variant: '0', face: 'left', cols: 4, rows: 2 })).rejects.toThrow(/no wall middle/);
        expect(textures.atlasTiles).not.toHaveBeenCalled();
    });

    it('loads an atlas frame, a whole image and an image region as before', async () => {
        const textures = registry();
        await loadHome3dArt(textures, { kind: 'atlas', base: BASE, frame: 'tileset_0_floor_7' });
        await loadHome3dArt(textures, { kind: 'image', image: 'objects/Chair.png', region: null });
        await loadHome3dArt(textures, { kind: 'image', image: 'objects/Strip.png', region: { x: 0, y: 0, w: 24, h: 24 } });
        expect(textures.atlasFrame).toHaveBeenCalledWith(BASE, 'tileset_0_floor_7');
        expect(textures.image).toHaveBeenCalledWith('objects/Chair.png');
        expect(textures.imageRegion).toHaveBeenCalledWith('objects/Strip.png', { x: 0, y: 0, w: 24, h: 24 });
        expect(textures.atlasFrameNames).not.toHaveBeenCalled();
    });
});
