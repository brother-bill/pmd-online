import * as THREE from 'three';

import { stageGradeUniforms } from './stage-grade';

/**
 * A 2D particle sheet played in a three.js view: every spot of one sheet a
 * camera-facing quad of ONE mesh, so a room's five ambience emitters, or a
 * camp's splashes, are one draw however many play. The home room's
 * ambience (`Home3dScene`) plays it now; the camp's watering splash is the
 * next to.
 *
 * The sheet is the 2D game's own (`particle/manifest.json`, the CDN's
 * `particle/` folder): a grid of `rows` × `frames_per_row` frames, each
 * `frame_width` × `frame_height` px, untrimmed, row 0 at the top (every one
 * of the manifest's 665 sheets is cut that way; its atlas JSON names the same
 * rectangles). It plays at the 2D loader's 30 fps (`ParticleLoaderService`),
 * one row: the `down` row the 2D loader falls back to, else the first.
 *
 * A spot is a point in the mesh's space (the quad's centre) and the time it
 * started. A looping sheet plays for as long as its spot is listed; a
 * one-shot plays its row once from `startedMs` and is gone after its last
 * frame. Frames are worked out on the CPU each `step` and handed to the GPU
 * as one small per-instance attribute: the clock never reaches a float
 * uniform, so a page left open for a day plays the same frames as a fresh one.
 *
 * Unlit and see-through: the sheet's own colours times `tint`, alpha-blended
 * and never writing depth (a speck of snow never hides the floor behind it),
 * through three's tone-mapping and colour-space chunks like every other
 * material. With no spot playing, the mesh is hidden: no draw at rest.
 *
 * Three.js only, no Angular and no Phaser: the view hands it the manifest
 * row and the loaded texture, and keeps both its own to fetch and free.
 */

/** The manifest's row for one sheet: only what a flipbook reads (a `ParticleSheet` is one). */
export interface ParticleFlipbookSheet {
    readonly key: string;
    /** The sheet's file in the CDN's `particle/` folder (`particleSheetPath`). */
    readonly image: string;
    readonly rows: number;
    readonly frames_per_row: number;
    readonly frame_width: number;
    readonly frame_height: number;
    readonly row_directions?: readonly string[];
}

export interface ParticleFlipbookOptions {
    /** The mesh's name, for a probe. */
    readonly name: string;
    /** World units per sheet px: one frame is `frame_width × worldPerPx` across. */
    readonly worldPerPx: number;
    /** Loop each spot until it is taken off (ambience), or play it once (a splash). */
    readonly loop: boolean;
    /** The whole layer's opacity, 0 to 1. Default 1. */
    readonly opacity?: number;
    /** Frames a second. Default the 2D loader's 30. */
    readonly fps?: number;
    /** The row to play, by direction. Default `down`, else row 0. */
    readonly direction?: string;
    /**
     * Multiplies the sheet's colors, under the tint. Default 1. A sheet is
     * display art: its whites are 1.0, and through a post chain a full 1.0
     * clears the bloom threshold and blooms as a lamp does. A view that
     * wants its sheet to stay a drawing holds it under the threshold here
     * (the camp's watering splash, `CAMP_3D.effects.waterBrightness`).
     */
    readonly brightness?: number;
    /**
     * A spot's own look in place of the plain frame clock: which frame it
     * shows `elapsedMs` after it started, and how much of the layer's
     * opacity it takes (a watered bed's twinkle, `wateredSparkleAt`). An
     * alpha of 0 draws nothing, and the spot still counts as playing.
     * `fps` and `loop` are not read with it.
     */
    readonly envelope?: (elapsedMs: number, frames: number) => ParticleFlipbookLook;
}

/** One spot's look at one moment (`ParticleFlipbookOptions.envelope`). */
export interface ParticleFlipbookLook {
    readonly frame: number;
    /** 0 to 1 of the layer's opacity. */
    readonly alpha: number;
}

/** One spot: where the quad's centre is, in the mesh's space, and when it started (the view's frame clock, ms). */
export interface ParticleFlipbookSpot {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly startedMs: number;
}

/** Where a sheet's picture is, relative to the CDN's root: what a view's texture loader is handed. */
export function particleSheetPath(sheet: Pick<ParticleFlipbookSheet, 'image'>): string {
    return `particle/${sheet.image}`;
}

/** The 2D loader's rate (`ParticleLoaderService.createAnimations`). */
export const PARTICLE_FLIPBOOK_FPS = 30;

/** How long one row of a sheet plays, ms, at `fps` (the 2D loader's 30 unless told): a one-shot's life, a loop's period. */
export function particleFlipbookMs(sheet: Pick<ParticleFlipbookSheet, 'frames_per_row'>, fps = PARTICLE_FLIPBOOK_FPS): number {
    return (Math.max(1, Math.floor(sheet.frames_per_row)) * 1000) / fps;
}

/** Which frame of a row of `frames` a spot shows `elapsedMs` in; -1 before it starts, and after a one-shot's last frame. */
export function particleFlipbookFrame(elapsedMs: number, frames: number, loop: boolean, fps = PARTICLE_FLIPBOOK_FPS): number {
    if (!(elapsedMs >= 0) || !(frames >= 1)) return -1;
    const frame = Math.floor((elapsedMs * fps) / 1000);
    if (loop) return frame % frames;
    return frame < frames ? frame : -1;
}

/** The row a sheet plays for `direction`: its row by that name, else row 0. */
export function particleFlipbookRow(sheet: ParticleFlipbookSheet, direction = 'down'): number {
    const at = sheet.row_directions?.indexOf(direction) ?? -1;
    return at >= 0 && at < sheet.rows ? at : 0;
}

// (GLSL notes, kept out of the shipped string:)
// The quad's corner (position.xy in [-0.5, 0.5]) laid out in VIEW space
// round its projected centre: it faces the lens from any angle.
// Row 0 is the sheet's top; a texture's v runs up from its bottom.
const VERTEX = /* glsl */ `
attribute vec3 aCentre;
attribute float aFrame;
attribute float aAlpha;
uniform vec2 uSize;
uniform vec2 uGrid;
uniform float uRow;
varying vec2 vUv;
varying float vAlpha;
void main() {
    vAlpha = aAlpha;
    vec4 view = modelViewMatrix * vec4(aCentre, 1.0);
    view.xy += position.xy * uSize;
    gl_Position = projectionMatrix * view;
    vec2 cell = vec2(aFrame, uGrid.y - 1.0 - uRow);
    vUv = (cell + uv) / uGrid;
}
`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uTint;
uniform float uOpacity;
uniform float uBrightness;
varying vec2 vUv;
varying float vAlpha;
void main() {
    vec4 c = texture2D(uMap, vUv);
    float a = c.a * uOpacity * vAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(c.rgb * uTint * uBrightness, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
`;

export class ParticleFlipbook {
    readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
    private readonly geometry = new THREE.InstancedBufferGeometry();
    private readonly material: THREE.ShaderMaterial;
    private readonly frames: number;
    private readonly fps: number;
    private spots: readonly ParticleFlipbookSpot[] = [];
    private centres: THREE.InstancedBufferAttribute;
    private frameOf: THREE.InstancedBufferAttribute;
    private alphaOf: THREE.InstancedBufferAttribute;
    private disposed = false;

    constructor(
        readonly sheet: ParticleFlipbookSheet,
        texture: THREE.Texture,
        private readonly options: ParticleFlipbookOptions,
    ) {
        this.frames = Math.max(1, Math.floor(sheet.frames_per_row));
        this.fps = options.fps ?? PARTICLE_FLIPBOOK_FPS;
        const quad = new THREE.PlaneGeometry(1, 1);
        this.geometry.index = quad.index;
        this.geometry.setAttribute('position', quad.getAttribute('position'));
        this.geometry.setAttribute('uv', quad.getAttribute('uv'));
        this.centres = this.instanceAttribute(1, 3);
        this.frameOf = this.instanceAttribute(1, 1);
        this.alphaOf = this.instanceAttribute(1, 1);
        this.geometry.setAttribute('aCentre', this.centres);
        this.geometry.setAttribute('aFrame', this.frameOf);
        this.geometry.setAttribute('aAlpha', this.alphaOf);
        this.geometry.instanceCount = 0;
        this.material = new THREE.ShaderMaterial({
            uniforms: {
                uMap: { value: texture },
                uSize: { value: new THREE.Vector2(sheet.frame_width * options.worldPerPx, sheet.frame_height * options.worldPerPx) },
                uGrid: { value: new THREE.Vector2(this.frames, Math.max(1, Math.floor(sheet.rows))) },
                uRow: { value: particleFlipbookRow(sheet, options.direction) },
                uTint: { value: new THREE.Color(0xffffff) },
                uOpacity: { value: options.opacity ?? 1 },
                uBrightness: { value: options.brightness ?? 1 },
                // The stage's time-of-day grade, which its tone mapping chunk applies (`stage-grade.ts`).
                ...stageGradeUniforms(),
            },
            vertexShader: VERTEX,
            fragmentShader: FRAGMENT,
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
        });
        this.mesh = new THREE.Mesh(this.geometry, this.material);
        this.mesh.name = options.name;
        // The vertex shader places every quad; the unit quad's bounds say nothing of where.
        this.mesh.frustumCulled = false;
        this.mesh.visible = false;
    }

    /** How many spots drew on the last `step`: the instance count of its one draw. */
    get playing(): number {
        return this.geometry.instanceCount;
    }

    /** The tint over the sheet's colours (the room's light on it, say). */
    setTint(colour: THREE.ColorRepresentation): void {
        (this.material.uniforms['uTint']!.value as THREE.Color).set(colour);
    }

    /** Play exactly these spots from the next `step`. A spot's frame is read from its own `startedMs`. */
    setSpots(spots: readonly ParticleFlipbookSpot[]): void {
        this.spots = spots;
        if (spots.length > this.centres.count) {
            this.centres = this.instanceAttribute(spots.length, 3);
            this.frameOf = this.instanceAttribute(spots.length, 1);
            this.alphaOf = this.instanceAttribute(spots.length, 1);
            this.geometry.setAttribute('aCentre', this.centres);
            this.geometry.setAttribute('aFrame', this.frameOf);
            this.geometry.setAttribute('aAlpha', this.alphaOf);
        }
    }

    /**
     * Lay this draw's frames at `nowMs`: each spot still playing, packed to
     * the front of the instance list. True while any spot draws; with none
     * the mesh is hidden.
     */
    step(nowMs: number): boolean {
        if (this.disposed) return false;
        let count = 0;
        const { envelope } = this.options;
        for (const spot of this.spots) {
            const elapsedMs = nowMs - spot.startedMs;
            let frame: number;
            let alpha = 1;
            if (envelope) {
                if (!(elapsedMs >= 0)) continue;
                const look = envelope(elapsedMs, this.frames);
                frame = Math.min(this.frames - 1, Math.max(0, Math.floor(look.frame)));
                alpha = Math.min(1, Math.max(0, look.alpha));
            } else {
                frame = particleFlipbookFrame(elapsedMs, this.frames, this.options.loop, this.fps);
                if (frame < 0) continue;
            }
            this.centres.setXYZ(count, spot.x, spot.y, spot.z);
            this.frameOf.setX(count, frame);
            this.alphaOf.setX(count, alpha);
            count++;
        }
        if (count > 0) {
            this.centres.needsUpdate = true;
            this.frameOf.needsUpdate = true;
            this.alphaOf.needsUpdate = true;
        }
        this.geometry.instanceCount = count;
        this.mesh.visible = count > 0;
        return count > 0;
    }

    /** The frame each drawn spot shows, in draw order: for a spec and the probe. */
    drawnFrames(): number[] {
        return Array.from({ length: this.geometry.instanceCount }, (_, i) => this.frameOf.getX(i));
    }

    /** The share of the layer's opacity each drawn spot takes, in draw order (1 without an envelope): for a spec and the probe. */
    drawnAlphas(): number[] {
        return Array.from({ length: this.geometry.instanceCount }, (_, i) => this.alphaOf.getX(i));
    }

    /** Frees the geometry and the material; the texture is its loader's. */
    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.mesh.removeFromParent();
        this.geometry.dispose();
        this.material.dispose();
        this.spots = [];
    }

    private instanceAttribute(count: number, size: number): THREE.InstancedBufferAttribute {
        const attribute = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, count) * size), size);
        attribute.setUsage(THREE.DynamicDrawUsage);
        return attribute;
    }
}
