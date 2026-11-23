import * as THREE from 'three';

import { HOME_3D, type Home3dQuality } from '../../../../shared/config/home-3d.config';
import type { GraphicsSettings } from '../../../../shared/lib/graphics/graphics-settings';
import { crispDecalTexture } from '../../../../shared/lib/three/crisp-surface';
import type { Home3dFloorDecal } from './home-3d-layout';

/**
 * A floor or rug piece as a piece of its GROUND (#4720 fault 1, owner
 * 2026-11-23: "the flat rugs and other pieces didn't seem to match the
 * lighting/color of the surroundings"). `home3dPieceMesh` draws a floor
 * piece with what this file says about the ground under it, so the room,
 * the camp and the cursor's ghost cannot draw one differently:
 *
 *  - it RECEIVES the ground's shadows and never casts one (it lies on the
 *    ground; its own shadow would only fall on itself);
 *  - it follows the ground's RELIEF where the ground has one (the camp's
 *    heightfield, `Home3dDecalRelief`): laid over the ground's own grid
 *    lines, each vertex at the drawn ground's height and with its normal,
 *    so the light and the shadow map meet it at the angle they meet the
 *    ground. Flat ground (a room's floor) is the one plane it always was;
 *  - it takes the ground's OCCLUSION where the ground has one (a room's
 *    floor, `home3dFloorOcclusion`): the floor's own map, read at the
 *    piece's place on the floor (`uv1`), so a rug by the back wall is
 *    shaded as the boards beside it are;
 *  - it is SAMPLED as the room's floor is (`crispDecalSampling`, over a
 *    copy of its picture from `Home3dDecalSampling`): square texels up
 *    close, mipmapped and anisotropic at the stage camera's grazing angle,
 *    at the tier's anisotropy, where the cut-out picture used to be
 *    nearest-filtered with no mips and shimmered there.
 */

/** Where a ground bends and how it is drawn there, world units in the piece's parent's frame. */
export interface Home3dDecalRelief {
    /** The ground mesh's grid lines strictly between `lo` and `hi` along x (east), ascending. */
    linesX(lo: number, hi: number): readonly number[];
    /** …and along z (south). */
    linesZ(lo: number, hi: number): readonly number[];
    /** The drawn ground's height at (x, z): its mesh's own triangles, not a smoother field. */
    heightAt(x: number, z: number): number;
    /** The drawn ground's normal at (x, z), as its fragment shades with it (unit, y up). */
    normalAt(x: number, z: number, out: THREE.Vector3): THREE.Vector3;
}

/** The ground's occlusion map and where a point of the ground lies on it. */
export interface Home3dDecalOcclusion {
    /** The ground's own `aoMap`, read on uv channel 1 (`channel = 1`), which the ground's geometry carries too. */
    readonly map: THREE.Texture;
    /** The map's (u, v) at world (x, z). */
    uvAt(x: number, z: number): readonly [number, number];
}

/** What a floor piece lies on, when it is more than a flat plane with no shade of its own. */
export interface Home3dDecalGround {
    readonly relief?: Home3dDecalRelief | null;
    readonly occlusion?: Home3dDecalOcclusion | null;
    /** False where the ground itself takes no shadow map (the room's yard grass): the piece takes none either. Default true. */
    readonly shadowed?: boolean;
}

/**
 * The geometry of a floor piece in its mesh's frame (the mesh at the
 * piece's centre, `scale.x` -1 when it is flipped), its picture's top
 * reaching back (-z). On flat ground the one plane; over a relief a grid on
 * the ground's own lines, each vertex's height relative to the piece's
 * centre, so the centre stays at the piece's `y` (its ground plus its lift)
 * and every other point rides the ground at that same lift.
 */
export function home3dDecalGeometry(piece: Home3dFloorDecal, ground: Home3dDecalGround | null = null): THREE.BufferGeometry {
    const relief = ground?.relief ?? null;
    const geometry = relief ? drapedPlane(piece, relief) : flatPlane(piece);
    if (ground?.occlusion) occlusionUvs(geometry, piece, ground.occlusion);
    return geometry;
}

function flatPlane(piece: Home3dFloorDecal): THREE.BufferGeometry {
    const geometry = new THREE.PlaneGeometry(piece.w, piece.h);
    // Flat, the art's top reaching back (-z), as it reads from above in 2D.
    geometry.rotateX(-Math.PI / 2);
    return geometry;
}

/** The world x of a local x: a flipped piece's mesh is mirrored about its centre. */
function worldX(piece: Pick<Home3dFloorDecal, 'x' | 'flipX'>, local: number): number {
    return piece.x + (piece.flipX ? -local : local);
}

function drapedPlane(piece: Home3dFloorDecal, relief: Home3dDecalRelief): THREE.BufferGeometry {
    const halfW = piece.w / 2;
    const halfH = piece.h / 2;
    // The lines in world x, taken back to local (a flipped piece runs them the other way).
    const worldLo = Math.min(worldX(piece, -halfW), worldX(piece, halfW));
    const worldHi = Math.max(worldX(piece, -halfW), worldX(piece, halfW));
    const xs = [-halfW, ...relief.linesX(worldLo, worldHi).map(x => (piece.flipX ? piece.x - x : x - piece.x)).sort((a, b) => a - b), halfW];
    const zs = [-halfH, ...relief.linesZ(piece.z - halfH, piece.z + halfH).map(z => z - piece.z), halfH];
    const cols = xs.length;
    const rows = zs.length;
    const base = relief.heightAt(piece.x, piece.z);
    const positions = new Float32Array(cols * rows * 3);
    const normals = new Float32Array(cols * rows * 3);
    const uvs = new Float32Array(cols * rows * 2);
    const normal = new THREE.Vector3();
    for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
            const k = j * cols + i;
            const x = worldX(piece, xs[i]);
            const z = piece.z + zs[j];
            positions[k * 3] = xs[i];
            positions[k * 3 + 1] = relief.heightAt(x, z) - base;
            positions[k * 3 + 2] = zs[j];
            relief.normalAt(x, z, normal);
            // The mesh's mirror (scale.x -1) mirrors its normals back to the ground's.
            normals[k * 3] = piece.flipX ? -normal.x : normal.x;
            normals[k * 3 + 1] = normal.y;
            normals[k * 3 + 2] = normal.z;
            // As PlaneGeometry lays them: u across from the left, v = 1 at the back.
            uvs[k * 2] = (xs[i] + halfW) / piece.w;
            uvs[k * 2 + 1] = (halfH - zs[j]) / piece.h;
        }
    }
    // Each cell split as the ground's (`buildCampGround`): a → b → a+1, b → b+1 → a+1, b the row south.
    const index: number[] = [];
    for (let j = 0; j < rows - 1; j++) {
        for (let i = 0; i < cols - 1; i++) {
            const a = j * cols + i;
            const b = a + cols;
            index.push(a, b, a + 1, b, b + 1, a + 1);
        }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geometry.setIndex(index);
    return geometry;
}

/** Each vertex's place on the ground's occlusion map, as `uv1`. */
function occlusionUvs(geometry: THREE.BufferGeometry, piece: Home3dFloorDecal, occlusion: Home3dDecalOcclusion): void {
    const position = geometry.getAttribute('position');
    const uv1 = new Float32Array(position.count * 2);
    for (let k = 0; k < position.count; k++) {
        const [u, v] = occlusion.uvAt(worldX(piece, position.getX(k)), piece.z + position.getZ(k));
        uv1[k * 2] = u;
        uv1[k * 2 + 1] = v;
    }
    geometry.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2));
}

/** A view's 3D tier from its settings: the phone model tier draws `light`. */
export function home3dQualityOf(settings: Pick<GraphicsSettings, 'modelTier'>): Home3dQuality {
    return settings.modelTier === 'phone' ? 'light' : 'full';
}

/** The anisotropy a ground's surfaces are sampled with at a tier, under the GPU's cap (`HOME_3D.surfaces.anisotropy`). */
export function home3dSurfaceAnisotropy(quality: Home3dQuality, gpuMax: number): number {
    return Math.max(1, Math.min(Number.isFinite(gpuMax) ? gpuMax : 1, HOME_3D.surfaces.anisotropy[quality]));
}

/**
 * The floor pieces' sampled copies of their pictures, at one anisotropy
 * (the ground's tier's). Each copy shares its source with the registry's
 * picture and is the piece's own to free (`release`). A view holds one and
 * moves it with its tier; a piece built without one (the cursor's ghost)
 * gets its own at anisotropy 1.
 */
export class Home3dDecalSampling {
    private readonly live = new Set<THREE.Texture>();
    private level = 1;

    get anisotropy(): number {
        return this.level;
    }

    /** How many copies are live: for a spec. */
    get size(): number {
        return this.live.size;
    }

    /** A copy of `picture`, filtered as the ground's surfaces are (`crispDecalTexture`). */
    copy(picture: THREE.Texture): THREE.Texture {
        const texture = crispDecalTexture(picture.clone(), this.level);
        this.live.add(texture);
        return texture;
    }

    release(texture: THREE.Texture): void {
        if (!this.live.delete(texture)) return;
        texture.dispose();
    }

    /** Every live copy at the new anisotropy; true if it changed. */
    setAnisotropy(anisotropy: number): boolean {
        const next = Math.max(1, Math.floor(Number.isFinite(anisotropy) ? anisotropy : 1));
        if (next === this.level) return false;
        this.level = next;
        for (const texture of this.live) crispDecalTexture(texture, next);
        return true;
    }

    dispose(): void {
        for (const texture of this.live) texture.dispose();
        this.live.clear();
    }
}
