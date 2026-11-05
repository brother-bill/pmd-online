import * as THREE from 'three';

import type { CampBiomeDrop } from '../../shared/config/camp-biome.config';
import { fbm } from './camp-noise';

/**
 * The sea of cloud under a drop (the Cliff's, doc 67 §14.7): one lit plane
 * far below the lip, its tops a soft tiled fbm, so the fall reads as open
 * sky and its foot is never seen. Lambert-lit, so the time of day and the
 * fog shade it as they shade the ground; it drifts slowly, and reduced
 * motion stills it (the scene's clock is 0 then). One draw on every
 * setting, the software row included: without it the fall ends on bare
 * ground. It casts no shadow and stays out of the AO pass.
 */

/** The plane's side, world units: past the draw distance's reach either way. */
export const CLOUD_SEA_SIZE = 400;
/** How many times the cloud texture tiles across the plane. */
const TILES = 14;
/** The texture's side, px. */
const TEXTURE_PX = 128;

/** The tiled cloud texture: a seamless fbm in the shade-to-white ramp, sRGB. */
export function cloudTexture(colour: number, shade: number): THREE.DataTexture {
    const data = new Uint8Array(TEXTURE_PX * TEXTURE_PX * 4);
    const top = new THREE.Color(colour);
    const low = new THREE.Color(shade);
    const out = new THREE.Color();
    const period = 4;
    for (let j = 0; j < TEXTURE_PX; j++) {
        for (let i = 0; i < TEXTURE_PX; i++) {
            // Seamless: the noise on a torus, as four corners blended.
            const u = i / TEXTURE_PX;
            const v = j / TEXTURE_PX;
            const at = (a: number, b: number) => fbm(a * period, b * period, 4);
            const n = at(u, v) * (1 - u) * (1 - v) + at(u - 1, v) * u * (1 - v) + at(u, v - 1) * (1 - u) * v + at(u - 1, v - 1) * u * v;
            const t = THREE.MathUtils.smoothstep(n, -0.35, 0.45);
            out.copy(low).lerp(top, t);
            const k = (j * TEXTURE_PX + i) * 4;
            data[k] = Math.round(out.r * 255);
            data[k + 1] = Math.round(out.g * 255);
            data[k + 2] = Math.round(out.b * 255);
            data[k + 3] = 255;
        }
    }
    const texture = new THREE.DataTexture(data, TEXTURE_PX, TEXTURE_PX, THREE.RGBAFormat);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(TILES, TILES);
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.needsUpdate = true;
    return texture;
}

export class CampCloudSea {
    readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshLambertMaterial>;
    private readonly texture: THREE.DataTexture;

    /** `at`: the plane's centre in world units (the camp's centre, `below` under its floor). */
    constructor(private readonly config: CampBiomeDrop['clouds'], at: THREE.Vector3) {
        this.texture = cloudTexture(config.colour, config.shade);
        const geometry = new THREE.PlaneGeometry(CLOUD_SEA_SIZE, CLOUD_SEA_SIZE);
        geometry.rotateX(-Math.PI / 2);
        const material = new THREE.MeshLambertMaterial({ map: this.texture });
        this.mesh = new THREE.Mesh(geometry, material);
        this.mesh.name = 'camp-3d-cloud-sea';
        this.mesh.position.copy(at);
        this.mesh.castShadow = false;
        this.mesh.receiveShadow = false;
    }

    /** The drift, from the scene's clock in seconds (0 under reduced motion). */
    setClock(seconds: number): void {
        const shift = (seconds * this.config.drift * TILES) / CLOUD_SEA_SIZE;
        this.texture.offset.set(shift % 1, (shift * 0.37) % 1);
    }

    dispose(): void {
        this.mesh.geometry.dispose();
        this.mesh.material.dispose();
        this.texture.dispose();
    }
}
