import * as THREE from 'three';

import {
    integerTexelScale,
    pmdDirectionForView,
    pmdFrameAt,
    pmdFrameOnce,
    PMD_DIRECTIONS,
    rimBacklight,
    rimTexelStep,
    snappedFrameOrigin,
    texelToScreenPx,
    handTexel,
} from './pmd-billboard-math';
import { stickyTexelScale, TexelScaleEase, texelScreenPx, type ActorScaleEaseConfig } from './pmd-actor-scale';
import { HOME_3D } from '../../config/home-3d.config';
import { actorLight } from './pmd-actor-light';
import { stageGradeUniforms } from './stage-grade';
import { BILLBOARD_FRAGMENT, BILLBOARD_VERTEX } from './pmd-billboard-shaders';
import { cardLight, cardLightOf, cardNormal } from './card-lighting';
import { frameRect, type PmdAnimationSheet, type PmdSpriteSheet } from './pmd-sprite-sheets';

/**
 * A PMD SpriteCollab Pokemon standing in a three.js scene (doc 44 §5) —
 * promoted from the spike by F3D-2.
 *
 * - **Pixel-snapped, integer scale (D7).** The quad is laid out in whole
 *   drawing-buffer pixels by `BILLBOARD_VERTEX`; the scale is the
 *   perspective size of one texel, rounded (`billboardTexelScale`). A stage
 *   set sizes it by its view's steady distance instead of the sprite's own
 *   (`BillboardView.scaleDistance`, `pmd-actor-scale.ts`), so a walker's
 *   size holds while it walks. When the whole scale does change (a zoom),
 *   the drawn size eases from the old one to the new one
 *   (`BillboardView.scaleEase`, `TexelScaleEase`) and rests on the new one
 *   exactly, pixel-exact again.
 * - **Row from the camera (§5.2).** The Pokemon's world facing is seen from
 *   the camera's heading and the nearest of the eight rows is shown, with
 *   hysteresis so a parked camera never flickers.
 * - **Feet on the ground (§5.4)** from the sheet's `Shadow` frame, read at
 *   load (`PmdSpriteSheets`).
 * - **Hand for the line (§5.4)** from the sheet's `Offsets` data, projected
 *   with the same integer scale as the sprite (`handWorld`).
 * - **Night tint (§5.4):** the caller hands in the sky palette's sprite tint
 *   every frame, so the sprite darkens with the lake instead of glowing.
 *   The camp and the room hand in white: their time of day is in the tone
 *   curve (`stage-grade.ts`), which the sprite takes as every surface does.
 * - **Rim light (§5.4, F3D-6):** and, optionally, a rim colour and the texel
 *   step towards the light, lighting the one-texel edge that faces it.
 * - **Lit like a card (opt-in, `BillboardView.lights`):** a view that hands
 *   in its lights (the camp, the home) has the sprite lit as a standing
 *   card at the same leaned normal is (`card-lighting.ts`), worked out on
 *   the CPU once a draw, the sun's share shaded by its shadow map where the
 *   renderer has one, and tone-mapped and encoded by the renderer's own
 *   chunks: a Pokémon beside a model reads as standing in the same light.
 *   The light on it is held by a soft shoulder (`pmd-actor-light.ts`,
 *   `HOME_3D.actorLight`), so its authored colors never blow out or bloom.
 *   Without lights (the lake) it is drawn at its own colours times `tint`.
 *
 * The texture belongs to the `PmdSpriteSheets` registry that loaded it;
 * `dispose()` here frees the quad's geometry and material only.
 */

/** Depth of the whole card: its feet, nudged this far (world units) towards the camera. */
export const PMD_BILLBOARD_DEPTH_NUDGE = 0.35;

/** How far (world units, along the view) a card cleared of a box (`clearDepthOf`) stands in front of the box's nearest point. */
export const PMD_BILLBOARD_CLEAR_MARGIN = 0.02;

/** The most of its distance to the camera a card is ever nudged: it never reaches the near plane. */
const MAX_NUDGE_SHARE = 0.5;

const clearForward = new THREE.Vector3();
const clearToCamera = new THREE.Vector3();
const clearCorner = new THREE.Vector3();

/**
 * The depth nudge (`uDepthNudge`, world units along the feet-to-camera ray)
 * that sorts a billboard standing at `anchor` in front of every point of
 * `box`, by `margin` along the camera's view: never less than `floor`, and
 * never more than half the way to the camera. The billboard's depth is ONE
 * depth for the whole card (`BILLBOARD_VERTEX`), and depth order is order
 * along the view, so beating the box's nearest corner beats all of it
 * (a seat's card, box or model: the sitter is drawn over its own seat).
 */
export function billboardNudgeToClear(
    camera: THREE.Camera,
    anchor: THREE.Vector3,
    box: THREE.Box3,
    margin = PMD_BILLBOARD_CLEAR_MARGIN,
    floor = PMD_BILLBOARD_DEPTH_NUDGE,
): number {
    if (box.isEmpty()) return floor;
    camera.updateMatrixWorld();
    const forward = camera.getWorldDirection(clearForward);
    const eye = camera.position;
    let nearest = Infinity;
    for (let i = 0; i < 8; i++) {
        clearCorner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z);
        nearest = Math.min(nearest, clearCorner.sub(eye).dot(forward));
    }
    const distance = eye.distanceTo(anchor);
    if (distance === 0) return floor;
    const anchorDepth = clearCorner.copy(anchor).sub(eye).dot(forward);
    // A step `n` towards the camera brings the feet `n * cos` nearer along the view.
    const cos = clearToCamera.copy(eye).sub(anchor).divideScalar(distance).dot(forward) * -1;
    if (cos <= 0) return floor;
    const needed = (anchorDepth - nearest + margin) / cos;
    return Math.min(Math.max(floor, needed), distance * MAX_NUDGE_SHARE);
}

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
    /**
     * The scene's lights this draw (`collectLights`): the sprite is lit by
     * them as a standing card is (`cardLight`). Absent, it is unlit.
     */
    readonly lights?: readonly THREE.Light[];
    /**
     * Upright depth (`BILLBOARD_VERTEX`'s `uUpright`): the card sorts as an
     * upright plane through its nudged feet facing this way (world, unit,
     * level; the set's front, +Z), never farther than the flat card, so a
     * wall behind the feet never cuts its head off. Absent, the flat card.
     */
    readonly upright?: THREE.Vector3;
    /**
     * The distance the sprite is SIZED by, world units, in place of its own
     * distance to the camera: a stage set's steady size
     * (`ActorSteadyScale.distanceFor`), so walking nearer or farther never
     * changes the whole scale. Where it stands, its depth and its feet are
     * still its own. Absent (the lake): its own distance, rounded plainly.
     */
    readonly scaleDistance?: number;
    /** How far past a rounding boundary the size must go before this sprite's whole scale changes (`stickyTexelScale`). Absent, 0: plain rounding. */
    readonly scaleHysteresisPx?: number;
    /**
     * The largest whole scale this sprite may be drawn at this draw (the
     * walled room's cap on a body wider than its floor, `home3dUpdateWithin`).
     * Absent, no cap. Never below 1.
     */
    readonly maxPxPerTexel?: number;
    /**
     * How a change of whole scale eases in (`HOME_3D.actorScaleEase`): the
     * drawn size moves to the new whole scale over `settleMs` and rests on it
     * exactly. The clock is `update`'s `nowMs`. Absent (reduced motion, a
     * spec), it snaps in one frame.
     */
    readonly scaleEase?: ActorScaleEaseConfig;
}

/** The set's front, which a stage set's camera always looks from (+Z, doc 73): the room's and the camp's upright depth. */
export const PMD_BILLBOARD_SET_FRONT: Readonly<THREE.Vector3> = new THREE.Vector3(0, 0, 1);

/** Light at a billboard: its middle, this share of its frame's height over the feet. */
const LIGHT_AT_HEIGHT = 0.5;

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
        uLight: THREE.IUniform<THREE.Color>;
        uSunLight: THREE.IUniform<THREE.Color>;
        uCardNormal: THREE.IUniform<THREE.Vector3>;
        uUpright: THREE.IUniform<THREE.Vector4>;
        uLightCap: THREE.IUniform<THREE.Vector2>;
    };
    private anim: PmdAnimationSheet;
    /** The ROLE playing (`Throw`, even while the sheet's `Attack` stands in for it): what a view compares a frame's ask with. */
    private playingRole: string;
    /** Played once and held on its last frame (`play`'s `once`), as 2D plays a one-shot. */
    private once = false;
    /** Roles loaded after the sheet (`adopt`): a mood's Sleep, an emote's Dance. */
    private readonly adopted = new Map<string, PmdAnimationSheet>();
    private animStartMs = 0;
    /** How fast the animation plays (`setSpeed`): 1 is the sheet's own durations. */
    private speed = 1;
    private row = PMD_DIRECTIONS.indexOf('up');
    private frame = 0;
    private readonly camForward = new THREE.Vector3();
    private readonly scratch = new THREE.Vector3();
    private readonly toCamera = new THREE.Vector3();
    private readonly light = cardLightOf();
    private lit = false;
    /**
     * The drawn scale (`uPxPerTexel`), eased onto this draw's whole scale,
     * cap included; `uncapped` is the history `stickyTexelScale` holds (0
     * before the first `update`).
     */
    private readonly drawn = new TexelScaleEase();
    private uncapped = 0;
    private disposed = false;

    constructor(
        private readonly sheet: PmdSpriteSheet,
        opts: { facing: { x: number; z: number }; animation?: string },
    ) {
        this.facing = opts.facing;
        const asked = opts.animation ?? 'Idle';
        const named = sheet.animations.get(asked);
        const first = named ?? sheet.animations.values().next().value;
        if (!first) throw new Error(`PmdBillboard: sheet ${sheet.dexId} has no animations`);
        this.anim = first;
        this.playingRole = named ? asked : [...sheet.animations.keys()][0];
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
            uLight: { value: new THREE.Color(1, 1, 1) },
            uSunLight: { value: new THREE.Color(0, 0, 0) },
            uCardNormal: { value: new THREE.Vector3(0, 1, 0) },
            uUpright: { value: new THREE.Vector4(0, 0, 1, 0) },
            // The shoulder on a lit sprite's light (`pmd-actor-light.ts`): the one config the room and the camp share.
            uLightCap: { value: new THREE.Vector2(HOME_3D.actorLight.knee, HOME_3D.actorLight.cap) },
        };
        const geometry = new THREE.PlaneGeometry(1, 1);
        geometry.translate(0, 0.5, 0); // corners: x in [-0.5, 0.5], y in [0, 1]
        this.mesh = new THREE.Mesh(
            geometry,
            new THREE.ShaderMaterial({
                // three's light uniforms beside the sprite's own, so the
                // renderer hands the sun's shadow map to a lit billboard.
                // And the stage's time-of-day grade, which its tone mapping chunk applies (`stage-grade.ts`).
                uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), ...this.uniforms, ...stageGradeUniforms() },
                lights: true,
                vertexShader: BILLBOARD_VERTEX,
                fragmentShader: BILLBOARD_FRAGMENT,
            }),
        );
        // It casts nothing (the contact shadow under it stands in) and takes the sun's map where there is one.
        this.mesh.castShadow = false;
        this.mesh.receiveShadow = true;
        // The vertex shader places the quad itself; the geometry's bounds
        // say nothing about where it ends up.
        this.mesh.frustumCulled = false;
    }

    /** Is the sprite lit by its view's lights (`BillboardView.lights`)? */
    get isLit(): boolean {
        return this.lit;
    }

    /** The Lambert light on it this draw (`cardLight`): what reaches no shadow map, and the sun's share. */
    get lightNow(): { readonly unshadowed: THREE.Color; readonly shadowed: THREE.Color } {
        return { unshadowed: this.uniforms.uLight.value, shadowed: this.uniforms.uSunLight.value };
    }

    /**
     * The light the sprite's texels are multiplied by this draw, as the
     * shader works it out (`pmdActorLight`): `lightNow`'s sum with the sun's
     * share at `sunShade` (1 in the open, 0 in its shadow), through the
     * sprite's soft shoulder (`HOME_3D.actorLight`). For a spec and a probe.
     */
    shownLight(sunShade = 1, out = new THREE.Color()): THREE.Color {
        const { uLight, uSunLight, uLightCap } = this.uniforms;
        out.copy(uSunLight.value).multiplyScalar(sunShade).add(uLight.value);
        return actorLight(out, { knee: uLightCap.value.x, cap: uLightCap.value.y }, out);
    }

    /**
     * How wide the species' shadow is drawn, world units: its `Shadow`
     * frame's texels (or `fallbackShare` of the frame's width without one)
     * at the size the sprite is drawn now, one texel `pxPerTexel` screen
     * pixels at the feet's depth. Valid after `update` for the same frame.
     */
    shadowWidth(camera: THREE.PerspectiveCamera, fallbackShare: number): number {
        const texels = this.anim.shadowTexels ?? this.anim.frameSize.w * fallbackShare;
        return texels * this.uniforms.uPxPerTexel.value * this.worldPerPx(camera);
    }

    /**
     * How far the drawn body reaches left and right of the feet, world units
     * along the camera's right: the playing animation's widest opaque texels
     * (`opaqueHalfTexels`; half its frame without them) at the size the
     * sprite is drawn now. Valid after `update` for the same frame.
     */
    drawnHalfWidths(camera: THREE.PerspectiveCamera): { readonly left: number; readonly right: number } {
        const texels = this.halfWidthTexels;
        const perTexel = this.uniforms.uPxPerTexel.value * this.worldPerPx(camera);
        return { left: texels.left * perTexel, right: texels.right * perTexel };
    }

    /**
     * For a probe (owner 2026-11-21): the drawn body's reach either side
     * (`drawnHalfWidths`), the z its depth stands on (the feet nudged
     * `depthNudge` towards the camera; with upright depth no part of the card
     * sorts behind the upright plane there) and whether it sorts upright.
     */
    reach(camera: THREE.PerspectiveCamera): { readonly left: number; readonly right: number; readonly depthZ: number; readonly upright: boolean } {
        const anchor = this.uniforms.uAnchor.value;
        const toCamera = this.scratch.copy(camera.position).sub(anchor);
        const length = toCamera.length() || 1;
        return {
            ...this.drawnHalfWidths(camera),
            depthZ: anchor.z + (toCamera.z * this.uniforms.uDepthNudge.value) / length,
            upright: this.uniforms.uUpright.value.w > 0,
        };
    }

    /** How far the playing animation's body reaches either side of the feet, texels (`opaqueHalfTexels`; half its frame without them). */
    get halfWidthTexels(): { readonly left: number; readonly right: number } {
        const half = this.anim.frameSize.w / 2;
        return this.anim.opaqueHalfTexels ?? { left: half, right: half };
    }

    /** One screen pixel at the feet's depth, world units. */
    private worldPerPx(camera: THREE.PerspectiveCamera): number {
        const distance = camera.position.distanceTo(this.uniforms.uAnchor.value);
        return (2 * distance * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / Math.max(1, this.uniforms.uViewport.value.y);
    }

    /** The row the camera sees right now, by PMD name. */
    get directionName(): string {
        return PMD_DIRECTIONS[this.row];
    }

    /** The frame of the playing animation shown since the last `update`. */
    get frameIndex(): number {
        return this.frame;
    }

    /**
     * The scale drawn now (screen pixels per texel): a whole number at rest,
     * between two while a change eases in (`BillboardView.scaleEase`).
     */
    get pxPerTexel(): number {
        return this.uniforms.uPxPerTexel.value;
    }

    /** The manifest animation playing (`Attack` for a `Throw` role without one). */
    get animationName(): string {
        return this.anim.name;
    }

    /** The role playing now, as it was asked for (`play`): `Throw` while the sheet's `Attack` stands in. */
    get role(): string {
        return this.playingRole;
    }

    /** How fast the animation plays: 1 is the sheet's own durations (`setSpeed`). */
    get playbackSpeed(): number {
        return this.speed;
    }

    /**
     * Play at `speed` times the sheet's durations from `nowMs` on (the
     * clock `update` is given), as 2D's walker plays Walk faster while it
     * runs (`BALANCE.walkerRunLegsTimeScale`): the frame showing at `nowMs`
     * carries on, only the rate after it changes. Kept across `play`. A
     * speed that is not a positive number is 1.
     */
    setSpeed(speed: number, nowMs: number): void {
        const next = Number.isFinite(speed) && speed > 0 ? speed : 1;
        if (next === this.speed) return;
        this.animStartMs = nowMs - this.animationMs(nowMs) / next;
        this.speed = next;
    }

    /** How far into the playing animation `nowMs` is, on the animation's own clock (scaled by `playbackSpeed`). */
    animationMs(nowMs: number): number {
        return (nowMs - this.animStartMs) * this.speed;
    }

    /** The depth nudge this card draws with (`clearDepthOf`), world units towards the camera. */
    get depthNudge(): number {
        return this.uniforms.uDepthNudge.value;
    }

    /**
     * Draw in front of every point of `box` (a seat the Pokémon sits on),
     * or, with null, at the usual nudge (`PMD_BILLBOARD_DEPTH_NUDGE`).
     * Call after `setAnchor` and with this draw's camera placed: the nudge
     * is worked out for where both are now (`billboardNudgeToClear`).
     */
    clearDepthOf(box: THREE.Box3 | null, camera: THREE.Camera): void {
        this.uniforms.uDepthNudge.value = box ? billboardNudgeToClear(camera, this.uniforms.uAnchor.value, box) : PMD_BILLBOARD_DEPTH_NUDGE;
    }

    /** Can this billboard play `role` now: in its sheet, or adopted since? */
    hasRole(role: string): boolean {
        return this.sheet.animations.has(role) || this.adopted.has(role);
    }

    /**
     * Take one more role, loaded after the sheet (a separate one-role load of
     * the same species and coat, `PmdActorBillboards.ensureRole`), so a body
     * can show what its 2D twin shows beyond the set it was mounted with.
     * The texture stays its registry's, as the sheet's do.
     */
    adopt(role: string, anim: PmdAnimationSheet): void {
        if (!this.disposed && !this.sheet.animations.has(role)) this.adopted.set(role, anim);
    }

    /** Where the feet stand, world space. */
    setAnchor(p: THREE.Vector3): void {
        this.uniforms.uAnchor.value.copy(p);
    }

    /**
     * Play a ROLE from the sheet (`Idle`, `Throw`, …), or one adopted
     * since, from `startMs` on the same clock `update` is given: looping,
     * or with `once` played through and held on its last frame, as 2D
     * holds a one-shot. A role the billboard cannot play keeps the current
     * animation: a sprite never goes blank.
     */
    play(role: string, startMs: number, opts: { readonly once?: boolean } = {}): boolean {
        const next = this.sheet.animations.get(role) ?? this.adopted.get(role);
        if (!next) return false;
        this.anim = next;
        this.playingRole = role;
        this.once = opts.once ?? false;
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
        const elapsed = this.animationMs(nowMs);
        this.frame = this.once ? pmdFrameOnce(this.anim.durations, elapsed) : pmdFrameAt(this.anim.durations, elapsed);
        const rect = frameRect(this.anim, this.row, this.frame);
        if (rect) {
            const { w, h } = this.anim.imageSize;
            // three uploads with flipY, so image row 0 is v = 1.
            this.uniforms.uUvRect.value.set(rect.x / w, 1 - (rect.y + rect.h) / h, (rect.x + rect.w) / w, 1 - rect.y / h);
        }
        // The whole scale (sticky over its own history), then the cap, then the ease onto the screen.
        const sizedBy = view.scaleDistance ?? cam.position.distanceTo(this.uniforms.uAnchor.value);
        const raw = texelScreenPx(view.worldPerTexel, sizedBy, THREE.MathUtils.degToRad(cam.fov), view.viewportPx.y);
        this.uncapped = stickyTexelScale(raw, this.uncapped, view.scaleHysteresisPx ?? 0);
        const whole = Math.max(1, Math.min(this.uncapped, Math.floor(view.maxPxPerTexel ?? Infinity)));
        this.uniforms.uPxPerTexel.value = this.drawn.step(whole, nowMs, view.scaleEase);
        this.uniforms.uViewport.value.copy(view.viewportPx);
        if (view.upright) this.uniforms.uUpright.value.set(view.upright.x, view.upright.y, view.upright.z, 1);
        else this.uniforms.uUpright.value.w = 0;
        this.uniforms.uTint.value.copy(view.tint);
        if (view.rim) {
            this.uniforms.uRim.value.copy(view.rim.color);
            this.uniforms.uRimStep.value.copy(view.rim.step);
        } else {
            this.uniforms.uRim.value.setRGB(0, 0, 0);
        }
        this.setLit(view.lights !== undefined);
        if (view.lights) {
            const normal = cardNormal(cam, this.uniforms.uCardNormal.value);
            const at = this.scratch.copy(this.uniforms.uAnchor.value);
            // A capped body is drawn smaller, and its middle with it.
            at.y += this.anim.frameSize.h * LIGHT_AT_HEIGHT * view.worldPerTexel * (whole / this.uncapped);
            const toCamera = this.toCamera.copy(cam.position).sub(at).normalize();
            cardLight(view.lights, at, normal, toCamera, this.light);
            this.uniforms.uLight.value.copy(this.light.unshadowed);
            this.uniforms.uSunLight.value.copy(this.light.shadowed);
        } else {
            this.uniforms.uLight.value.setRGB(1, 1, 1);
            this.uniforms.uSunLight.value.setRGB(0, 0, 0);
        }
    }

    /** Lit or not is a program of its own (`PMD_LIT`): changed only when it changes. */
    private setLit(on: boolean): void {
        if (this.lit === on) return;
        this.lit = on;
        const material = this.mesh.material as THREE.ShaderMaterial;
        if (on) material.defines['PMD_LIT'] = '';
        else delete material.defines['PMD_LIT'];
        material.needsUpdate = true;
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
        this.adopted.clear();
        this.mesh.removeFromParent();
        this.mesh.geometry.dispose();
        (this.mesh.material as THREE.Material).dispose();
    }
}
