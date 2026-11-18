import * as THREE from 'three';

import {
    integerTexelScale,
    pmdDirectionForView,
    pmdFrameAt,
    PMD_DIRECTIONS,
    rimBacklight,
    rimTexelStep,
    snappedFrameOrigin,
    texelToScreenPx,
    handTexel,
} from './pmd-billboard-math';
import { BILLBOARD_FRAGMENT, BILLBOARD_VERTEX } from './pmd-billboard-shaders';
import { frameRect, type PmdAnimationSheet, type PmdSpriteSheet } from './pmd-sprite-sheets';

/**
 * A PMD SpriteCollab Pokemon standing in a three.js scene (doc 44 §5) —
 * promoted from the spike by F3D-2.
 *
 * - **Pixel-snapped, integer scale (D7).** The quad is laid out in whole
 *   drawing-buffer pixels by `BILLBOARD_VERTEX`; the scale is the
 *   perspective size of one texel, rounded (`billboardTexelScale`).
 * - **Row from the camera (§5.2).** The Pokemon's world facing is seen from
 *   the camera's heading and the nearest of the eight rows is shown, with
 *   hysteresis so a parked camera never flickers.
 * - **Feet on the ground (§5.4)** from the sheet's `Shadow` frame, read at
 *   load (`PmdSpriteSheets`).
 * - **Hand for the line (§5.4)** from the sheet's `Offsets` data, projected
 *   with the same integer scale as the sprite (`handWorld`).
 * - **Night tint (§5.4):** the caller hands in the sky palette's sprite tint
 *   every frame, so the sprite darkens with the lake instead of glowing.
 * - **Rim light (§5.4, F3D-6):** and, optionally, a rim colour and the texel
 *   step towards the light, lighting the one-texel edge that faces it.
 *
 * The texture belongs to the `PmdSpriteSheets` registry that loaded it;
 * `dispose()` here frees the quad's geometry and material only.
 */

/** Depth of the whole card: its feet, nudged this far (world units) towards the camera. */
export const PMD_BILLBOARD_DEPTH_NUDGE = 0.35;

/** A billboard's rim light: its colour (already scaled; black = none) and the whole-texel step towards the light. */
export interface BillboardRim {
    readonly color: THREE.Color;
    readonly step: THREE.Vector2;
}

const rimRight = new THREE.Vector3();
const rimUp = new THREE.Vector3();
const rimBack = new THREE.Vector3();

/**
 * Point `rim` at a light as `camera` sees it this frame (§5.4): the
 * light's direction on screen snapped to a texel step (`rimTexelStep`),
 * and its colour `colour × strength × rimBacklight`, full only with the
 * light behind the sprite. `lightDir` points towards the light, unit
 * length. Returns the backlight factor, for a caller scaling a rim of its
 * own by the same light (the camp's standing cards).
 */
export function aimBillboardRim(rim: BillboardRim, lightDir: THREE.Vector3, camera: THREE.Camera, colour: THREE.Color, strength: number): number {
    camera.updateMatrixWorld();
    camera.matrixWorld.extractBasis(rimRight, rimUp, rimBack);
    const step = rimTexelStep(lightDir.dot(rimRight), lightDir.dot(rimUp));
    rim.step.set(step.x, step.y);
    // The basis' z points back at the viewer: a light behind the sprite is against it.
    const backlight = rimBacklight(-lightDir.dot(rimBack));
    rim.color.copy(colour).multiplyScalar(strength * backlight);
    return backlight;
}

export interface BillboardView {
    readonly camera: THREE.PerspectiveCamera;
    /** The drawing buffer, in device pixels. */
    readonly viewportPx: THREE.Vector2;
    /** Multiplies the sprite: the sky palette's `spriteTint`. */
    readonly tint: THREE.Color;
    /** One sprite texel in world units. */
    readonly worldPerTexel: number;
    /**
     * The rim light: its colour (already scaled; black = none) and the
     * whole-texel step towards the light (`rimTexelStep`). Absent, no rim.
     */
    readonly rim?: BillboardRim;
}

/**
 * Whole screen pixels per texel for a billboard standing at `anchor` —
 * what the shader lays the quad out with. Exported so a spec can put a real
 * camera at the doc's distances and check the answer is an integer.
 */
export function billboardTexelScale(
    camera: THREE.PerspectiveCamera,
    anchor: THREE.Vector3,
    viewportHeightPx: number,
    worldPerTexel: number,
): number {
    return integerTexelScale(
        worldPerTexel,
        camera.position.distanceTo(anchor),
        THREE.MathUtils.degToRad(camera.fov),
        viewportHeightPx,
    );
}

export class PmdBillboard {
    readonly mesh: THREE.Mesh;
    /** World XZ direction the Pokemon faces. */
    facing: { x: number; z: number };
    private readonly uniforms: {
        uMap: THREE.IUniform<THREE.Texture>;
        uAnchor: THREE.IUniform<THREE.Vector3>;
        uFrameTexels: THREE.IUniform<THREE.Vector2>;
        uFeetTexels: THREE.IUniform<number>;
        uPxPerTexel: THREE.IUniform<number>;
        uViewport: THREE.IUniform<THREE.Vector2>;
        uUvRect: THREE.IUniform<THREE.Vector4>;
        uDepthNudge: THREE.IUniform<number>;
        uTint: THREE.IUniform<THREE.Color>;
        uRim: THREE.IUniform<THREE.Color>;
        uRimStep: THREE.IUniform<THREE.Vector2>;
        uTexelUv: THREE.IUniform<THREE.Vector2>;
    };
    private anim: PmdAnimationSheet;
    private animStartMs = 0;
    private row = PMD_DIRECTIONS.indexOf('up');
    private frame = 0;
    private readonly camForward = new THREE.Vector3();
    private readonly scratch = new THREE.Vector3();
    private disposed = false;

    constructor(
        private readonly sheet: PmdSpriteSheet,
        opts: { facing: { x: number; z: number }; animation?: string },
    ) {
        this.facing = opts.facing;
        const first = sheet.animations.get(opts.animation ?? 'Idle') ?? sheet.animations.values().next().value;
        if (!first) throw new Error(`PmdBillboard: sheet ${sheet.dexId} has no animations`);
        this.anim = first;
        this.uniforms = {
            uMap: { value: first.texture },
            uAnchor: { value: new THREE.Vector3() },
            uFrameTexels: { value: new THREE.Vector2(first.frameSize.w, first.frameSize.h) },
            uFeetTexels: { value: first.feetTexels },
            uPxPerTexel: { value: 1 },
            uViewport: { value: new THREE.Vector2(1, 1) },
            uUvRect: { value: new THREE.Vector4(0, 0, 1, 1) },
            uDepthNudge: { value: PMD_BILLBOARD_DEPTH_NUDGE },
            uTint: { value: new THREE.Color(1, 1, 1) },
            uRim: { value: new THREE.Color(0, 0, 0) },
            uRimStep: { value: new THREE.Vector2(0, 1) },
            uTexelUv: { value: new THREE.Vector2(1 / first.imageSize.w, 1 / first.imageSize.h) },
        };
        const geometry = new THREE.PlaneGeometry(1, 1);
        geometry.translate(0, 0.5, 0); // corners: x in [-0.5, 0.5], y in [0, 1]
        this.mesh = new THREE.Mesh(
            geometry,
            new THREE.ShaderMaterial({
                uniforms: this.uniforms,
                vertexShader: BILLBOARD_VERTEX,
                fragmentShader: BILLBOARD_FRAGMENT,
            }),
        );
        // The vertex shader places the quad itself; the geometry's bounds
        // say nothing about where it ends up.
        this.mesh.frustumCulled = false;
    }

    /**
     * Write linear colour instead of the sprite's display values: for a
     * scene drawn through a post chain whose `OutputPass` encodes sRGB (the
     * camp at Medium and up), which would otherwise encode them twice.
     * Off by default; the colours reach the screen the same either way.
     */
    setLinearOutput(on: boolean): void {
        const material = this.mesh.material as THREE.ShaderMaterial;
        if (('PMD_LINEAR_OUTPUT' in material.defines) === on) return;
        if (on) material.defines['PMD_LINEAR_OUTPUT'] = '';
        else delete material.defines['PMD_LINEAR_OUTPUT'];
        material.needsUpdate = true;
    }

    /** The row the camera sees right now, by PMD name. */
    get directionName(): string {
        return PMD_DIRECTIONS[this.row];
    }

    /** Current integer scale (screen pixels per texel). */
    get pxPerTexel(): number {
        return this.uniforms.uPxPerTexel.value;
    }

    /** The manifest animation playing (`Attack` for a `Throw` role without one). */
    get animationName(): string {
        return this.anim.name;
    }

    /** Where the feet stand, world space. */
    setAnchor(p: THREE.Vector3): void {
        this.uniforms.uAnchor.value.copy(p);
    }

    /**
     * Play a ROLE from the sheet (`Idle`, `Throw`, …), looping from
     * `startMs` on the same clock `update` is given. A role the sheet did
     * not load keeps the current animation: a sprite never goes blank.
     */
    play(role: string, startMs: number): boolean {
        const next = this.sheet.animations.get(role);
        if (!next) return false;
        this.anim = next;
        this.animStartMs = startMs;
        this.uniforms.uMap.value = next.texture;
        this.uniforms.uFrameTexels.value.set(next.frameSize.w, next.frameSize.h);
        this.uniforms.uFeetTexels.value = next.feetTexels;
        this.uniforms.uTexelUv.value.set(1 / next.imageSize.w, 1 / next.imageSize.h);
        return true;
    }

    /** Pick the row for the camera, the frame for the clock, and the scale. */
    update(nowMs: number, view: BillboardView): void {
        const cam = view.camera;
        cam.getWorldDirection(this.camForward);
        this.row = pmdDirectionForView(this.facing, { x: this.camForward.x, z: this.camForward.z }, this.row);
        this.frame = pmdFrameAt(this.anim.durations, nowMs - this.animStartMs);
        const rect = frameRect(this.anim, this.row, this.frame);
        if (rect) {
            const { w, h } = this.anim.imageSize;
            // three uploads with flipY, so image row 0 is v = 1.
            this.uniforms.uUvRect.value.set(rect.x / w, 1 - (rect.y + rect.h) / h, (rect.x + rect.w) / w, 1 - rect.y / h);
        }
        this.uniforms.uPxPerTexel.value = billboardTexelScale(
            cam,
            this.uniforms.uAnchor.value,
            view.viewportPx.y,
            view.worldPerTexel,
        );
        this.uniforms.uViewport.value.copy(view.viewportPx);
        this.uniforms.uTint.value.copy(view.tint);
        if (view.rim) {
            this.uniforms.uRim.value.copy(view.rim.color);
            this.uniforms.uRimStep.value.copy(view.rim.step);
        } else {
            this.uniforms.uRim.value.setRGB(0, 0, 0);
        }
    }

    /**
     * The hand, world space, for the fishing line to start from (doc 44
     * §5.4) — or null when this frame marks no hand. Placed the way the
     * shader places the sprite (`snappedFrameOrigin`), then unprojected at
     * the feet's depth, so the line meets the paw on the same pixel grid.
     * Valid after `update` for the same frame.
     */
    handWorld(camera: THREE.PerspectiveCamera, out: THREE.Vector3): THREE.Vector3 | null {
        const texel = handTexel(this.anim.offsets, this.row, this.frame);
        if (!texel) return null;
        camera.updateMatrixWorld();
        const viewport = this.uniforms.uViewport.value;
        const scale = this.uniforms.uPxPerTexel.value;
        const ndc = this.scratch.copy(this.uniforms.uAnchor.value).project(camera);
        const anchorPx = { x: (ndc.x * 0.5 + 0.5) * viewport.x, y: (ndc.y * 0.5 + 0.5) * viewport.y };
        const origin = snappedFrameOrigin(anchorPx, this.anim.frameSize, this.anim.feetTexels, scale);
        const hand = texelToScreenPx(origin, texel, this.anim.frameSize.h, scale);
        return out.set((hand.x / viewport.x) * 2 - 1, (hand.y / viewport.y) * 2 - 1, ndc.z).unproject(camera);
    }

    /** Frees the quad; the texture is the sheet registry's. Idempotent. */
    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.mesh.removeFromParent();
        this.mesh.geometry.dispose();
        (this.mesh.material as THREE.Material).dispose();
    }
}
