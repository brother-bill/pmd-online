import * as THREE from 'three';
import { BALANCE } from '../../shared/config/balance.config';
import { disposeObject } from '../../shared/lib/three/dispose-object';
import type { PmdAssetTextures } from '../../shared/lib/three/pmd-asset-textures';
import type { CampHeightfield } from './camp-heightfield';

/**
 * The camp's ground as one mesh (ticket #3303, step 3): a plane with one
 * segment per heightmap texel, each vertex lifted to the heightfield's
 * answer at its painting px, with the camp's WHOLE painting draped over it.
 *
 * This is `yard-ground.ts`'s idea — the yard pane draws the part of the
 * camp painting under the yard — applied to the whole camp: UV is painting
 * px over painting size, nearest-filtered so the pixel art stays pixel art,
 * and the painting's own trees, path and river land where the 2D plot has
 * them. One geometry, one Lambert material, one draw call.
 *
 * The texture is borrowed from `PmdAssetTextures`, which owns its lifetime;
 * `dispose` frees the geometry and the material only.
 */

export interface CampTerrain {
    readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshLambertMaterial>;
    /** Takes the mesh out of its scene and frees its geometry and material. */
    dispose(): void;
}

export interface CampTerrainOptions {
    /** The camp painting; without one the ground is the generic grass colour. */
    readonly texture?: THREE.Texture | null;
    /**
     * The painting's size in px, for the UVs. Defaults to the field's own
     * extent, which is the painting's when its sides are multiples of a
     * texel (the forest's 504×552 is); a painting that is not gets its true
     * size here so the last partial texel does not stretch the picture.
     */
    readonly painting?: { readonly w: number; readonly h: number };
}

/** The number of vertices `buildCampTerrain` gives a field: one per texel corner. */
export function campTerrainVertexCount(field: Pick<CampHeightfield, 'cols' | 'rows'>): number {
    return (field.cols + 1) * (field.rows + 1);
}

export function buildCampTerrain(field: CampHeightfield, options: CampTerrainOptions = {}): CampTerrain {
    const { cols, rows, texelPx, worldPerPx, widthPx, heightPx } = field;
    const painting = options.painting ?? { w: widthPx, h: heightPx };
    const width = widthPx * worldPerPx;
    const depth = heightPx * worldPerPx;

    // Laid flat (plane +y → world -z, so the painting's top row is north,
    // away from the camera) and moved so painting px (0, 0) is world (0, 0):
    // every vertex then IS `field.toWorld` of its px, which the spec checks.
    const geometry = new THREE.PlaneGeometry(width, depth, cols, rows);
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(width / 2, 0, depth / 2);

    const position = geometry.getAttribute('position') as THREE.BufferAttribute;
    const uv = geometry.getAttribute('uv') as THREE.BufferAttribute;
    for (let index = 0; index < position.count; index++) {
        // Vertex (i, j) of the grid, from the plane's own order (rows top
        // down, columns left to right), rather than from float positions.
        const i = index % (cols + 1);
        const j = (index - i) / (cols + 1);
        const px = i * texelPx;
        const py = j * texelPx;
        const point = field.toWorld(px, py);
        position.setXYZ(index, point.x, point.y, point.z);
        uv.setXY(index, px / painting.w, 1 - py / painting.h);
    }
    position.needsUpdate = true;
    uv.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();

    const material = options.texture
        ? new THREE.MeshLambertMaterial({ map: options.texture, color: 0xffffff })
        : new THREE.MeshLambertMaterial({ color: BALANCE.homeYard.grass });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'camp-3d-terrain';

    return {
        mesh,
        dispose: () => disposeObject(mesh),
    };
}

/**
 * The terrain with the camp's painting on it: `image` is the map's own
 * `Below Player` image layer (`feature/district/forest.png`), loaded through
 * the view's texture registry, which already nearest-filters it.
 */
export async function loadCampTerrain(
    field: CampHeightfield,
    textures: Pick<PmdAssetTextures, 'image'>,
    image: string,
    painting?: CampTerrainOptions['painting'],
): Promise<CampTerrain> {
    const texture = await textures.image(image);
    return buildCampTerrain(field, { texture, painting });
}
