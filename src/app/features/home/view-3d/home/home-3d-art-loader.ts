import type * as THREE from 'three';

import type { PmdAssetTextures } from '../../../../shared/lib/three/pmd-asset-textures';
import type { Home3dArt } from './home-3d-art';
import { home3dWeave } from './home-3d-surface-weave';

/*
 * The room's loader for `Home3dArt`, apart from `home-3d-art.ts` so only the
 * room's scene carries the weave (#4727): the camp imports that file for
 * its pictures, never weaves a face, and its chunk is held to 175 KB.
 */

/** The `PmdAssetTextures` calls a 3D view's pictures go through. */
export type Home3dArtTextures = Pick<PmdAssetTextures, 'atlasFrame' | 'atlasFrameNames' | 'atlasTiles' | 'image' | 'imageRegion'>;

/**
 * Load any `Home3dArt` through a view's texture registry: the room's one
 * way in. A weave reads the atlas's frame names, weaves the
 * face (`home3dWeave`) and draws its tiles as one picture; it fails when
 * the atlas has no solid middle in the section.
 */
export async function loadHome3dArt(textures: Home3dArtTextures, art: Home3dArt): Promise<THREE.Texture> {
    if (art.kind === 'atlas') return textures.atlasFrame(art.base, art.frame);
    if (art.kind === 'weave') {
        const weave = home3dWeave(await textures.atlasFrameNames(art.base), {
            section: art.section,
            variant: art.variant,
            face: art.face,
            cols: art.cols,
            rows: art.rows,
            salt: art.base,
        });
        if (!weave) throw new Error(`atlas ${art.base} has no ${art.section} middle to weave`);
        return textures.atlasTiles(art.base, weave);
    }
    return art.region ? textures.imageRegion(art.image, art.region) : textures.image(art.image);
}
