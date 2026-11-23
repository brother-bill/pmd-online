import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import * as THREE from 'three';

import { HOME_3D } from '../../../../shared/config/home-3d.config';
import type { Home3dShell } from './home-3d-layout';

/**
 * A room's floor and walls with depth, from the style's own pictures and no
 * new art (`HOME_3D.surfaces`): one occlusion map per surface, made here at
 * runtime and handed to the surface's Lambert material as its `aoMap`.
 *
 *  - SOFT CORNER OCCLUSION where the floor meets a wall, on both sides of
 *    the corner: the floor darkens towards the back and left walls (and a
 *    little towards the low side wall and the front lip), each wall face
 *    towards the floor, under the beam and into the inside corner. Where two
 *    walls meet, the two shades multiply, so the corner is the darkest.
 *    It replaces the painted black strips the diorama used to lay over the
 *    floor (one transparent draw gone), and like any `aoMap` it takes down
 *    only the indirect light: the window's shaft, the key and a lamp still
 *    fall on the corner as on the rest of the floor.
 *  - A SOFT LIGHT across the floor: its indirect light is taken down by up
 *    to `light.variation`, a field that rises and falls over
 *    `light.periodCells` cells from a fixed stream (`home3dFloorLight`). It
 *    used to be one share a cell, stepping on the cell grid, and with the
 *    floor woven from varied tiles (#4727) that step was the one grid left
 *    on it: the field now crosses cell edges and never steps.
 *
 * Pure but for the texture: a map is a size and its bytes, so a spec reads
 * the shade at a point without a renderer.
 */
export interface Home3dOcclusionMap {
    readonly width: number;
    readonly height: number;
    /** One byte a texel, row 0 at the surface's v = 0; 255 is no occlusion. */
    readonly data: Uint8Array;
}

/** Which wall face: the back (its face +z) or the left (its face +x). */
export type Home3dWallFace = 'back' | 'left';

/** One wall's (or edge's) shade at `distance` from it: 1 clear, down to `1 - strength` at the corner. */
export function home3dCornerShade(distance: number, edge: { readonly reach: number; readonly strength: number }): number {
    const { falloff } = HOME_3D.surfaces.occlusion;
    if (!(edge.reach > 0)) return 1;
    const t = Math.max(0, distance) / edge.reach;
    if (t >= 1) return 1;
    return 1 - edge.strength * Math.pow(1 - t, falloff);
}

/** A floor's light at a point, `x` across from its left edge and `y` from its back, both in cells. */
export type Home3dFloorLight = (x: number, y: number) => number;

const smoothstep = (t: number): number => t * t * (3 - 2 * t);

/**
 * The floor's soft light: a share in `[1 - light.variation, 1]` at any
 * point, smooth value noise over a lattice `light.periodCells` cells apart,
 * its values from a stream seeded by `light.seed` alone (never the gameplay
 * stream), so a room's floor looks the same on every visit and on every
 * device. The period is not a whole number of cells, so the lattice never
 * lines up with the editor's grid, and the light is continuous everywhere:
 * nothing steps at a cell's edge.
 */
export function home3dFloorLight(cells: { readonly w: number; readonly h: number }): Home3dFloorLight {
    const { variation, periodCells, seed } = HOME_3D.surfaces.light;
    const nx = Math.max(1, Math.ceil(Math.max(0, cells.w) / periodCells)) + 1;
    const ny = Math.max(1, Math.ceil(Math.max(0, cells.h) / periodCells)) + 1;
    const next = mulberry32(hashString(seed));
    const lattice = new Float32Array(nx * ny);
    for (let i = 0; i < lattice.length; i++) lattice[i] = next();
    return (x, y) => {
        const gx = Math.min(nx - 1, Math.max(0, x / periodCells));
        const gy = Math.min(ny - 1, Math.max(0, y / periodCells));
        const i = Math.min(nx - 2, Math.floor(gx));
        const j = Math.min(ny - 2, Math.floor(gy));
        const tx = smoothstep(gx - i);
        const ty = smoothstep(gy - j);
        const top = lattice[j * nx + i] + (lattice[j * nx + i + 1] - lattice[j * nx + i]) * tx;
        const bottom = lattice[(j + 1) * nx + i] + (lattice[(j + 1) * nx + i + 1] - lattice[(j + 1) * nx + i]) * tx;
        return 1 - variation * (top + (bottom - top) * ty);
    };
}

function toByte(value: number): number {
    return Math.round(255 * Math.min(1, Math.max(0, value)));
}

/**
 * The floor's map: `texelsPerCell` to a cell, row 0 at the FRONT (the floor
 * plane's v = 0, as it lies rotated with its top reaching back). Each texel
 * is the floor's soft light there times the shade of every edge it meets.
 */
export function home3dFloorOcclusion(shell: Home3dShell): Home3dOcclusionMap {
    const { texelsPerCell: per, standing, lowWall } = HOME_3D.surfaces.occlusion;
    const { floor, wallZ } = shell;
    const width = Math.max(1, floor.cells.w * per);
    const height = Math.max(1, floor.cells.h * per);
    const left = floor.x - floor.w / 2;
    const front = floor.z + floor.d / 2;
    const light = home3dFloorLight(floor.cells);
    const data = new Uint8Array(width * height);
    for (let j = 0; j < height; j++) {
        const z = front - ((j + 0.5) / height) * floor.d;
        // In cells, counted from the back as the cells are.
        const fromBack = (height - j - 0.5) / per;
        for (let i = 0; i < width; i++) {
            const x = left + ((i + 0.5) / width) * floor.w;
            const shade = home3dCornerShade(z - wallZ, standing)
                * home3dCornerShade(x - left, standing)
                * home3dCornerShade(left + floor.w - x, lowWall)
                * home3dCornerShade(front - z, lowWall);
            data[j * width + i] = toByte(shade * light((i + 0.5) / per, fromBack));
        }
    }
    return { width, height, data };
}

/**
 * A standing wall face's map, row 0 at the FLOOR (v = 0 on a box face):
 * shaded up from the floor, down from the beam, and out from the inside
 * corner the two standing walls make. The back face runs left to right;
 * the left face front to back (u = 0 at the front, as BoxGeometry's +x face
 * lies), over its whole depth, the stretch inside the back wall included.
 */
export function home3dWallOcclusion(shell: Home3dShell, face: Home3dWallFace): Home3dOcclusionMap {
    const { texelsPerCell: per, floor: fromFloor, beam, corner } = HOME_3D.surfaces.occlusion;
    const { floor, wallZ, faceHeight } = shell;
    const cell = HOME_3D.cellWorld;
    const length = face === 'back' ? floor.w : floor.d + HOME_3D.wallThickness;
    const width = Math.max(1, Math.ceil((length / cell) * per));
    const height = Math.max(1, Math.ceil((faceHeight / cell) * per));
    const front = floor.z + floor.d / 2;
    const data = new Uint8Array(width * height);
    for (let j = 0; j < height; j++) {
        const y = ((j + 0.5) / height) * faceHeight;
        const vertical = home3dCornerShade(y, fromFloor) * home3dCornerShade(faceHeight - y, beam);
        for (let i = 0; i < width; i++) {
            const along = ((i + 0.5) / width) * length;
            const fromCorner = face === 'back' ? along : front - along - wallZ;
            data[j * width + i] = toByte(vertical * home3dCornerShade(fromCorner, corner));
        }
    }
    return { width, height, data };
}

/** A map as a texture: one red byte a texel, smooth, mipmapped. Its owner disposes it. */
export function home3dOcclusionTexture(map: Home3dOcclusionMap): THREE.DataTexture {
    const texture = new THREE.DataTexture(map.data, map.width, map.height, THREE.RedFormat, THREE.UnsignedByteType);
    texture.name = 'home-3d-occlusion';
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.unpackAlignment = 1;
    texture.needsUpdate = true;
    return texture;
}

/** The share of the shade a map holds at (u, v), nearest texel: for a spec and the probe. */
export function home3dOcclusionAt(map: Home3dOcclusionMap, u: number, v: number): number {
    const i = Math.min(map.width - 1, Math.max(0, Math.floor(u * map.width)));
    const j = Math.min(map.height - 1, Math.max(0, Math.floor(v * map.height)));
    return map.data[j * map.width + i] / 255;
}
