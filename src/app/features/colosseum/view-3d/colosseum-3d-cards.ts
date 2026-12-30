import * as THREE from 'three';

import type { MirrorSource } from './colosseum-3d-mirror';

/**
 * The Colosseum 3D view's flat pieces: the pixel-art CARDS that stand in the
 * bowl (fighters, hosts, props, move VFX, the crowd) and the DECALS that lie
 * on the ground (side rings and their light, shadows, start lines, the
 * placement grid).
 *
 * A card is the shared billboard's idea (`pmd-billboard-shaders.ts`, doc 44
 * §5, D7) widened for a mirror: it draws ANY atlas frame, trimmed or not,
 * about any origin, at one screen scale for the whole arena. The anchor (the
 * point the 2D game puts the object at) is projected, the frame is laid out
 * from it in whole screen pixels per texel, and the whole card takes the
 * anchor's depth, nudged towards the camera, so it sorts as one flat card
 * and the pit wall never cuts through a leg. So a sprite keeps exactly the
 * relationship to its anchor that it has in 2D, and only the anchors move
 * through the perspective.
 *
 * Opacity below one (a faint's fade) is an ordered dither rather than a
 * blend, so the card still writes depth and needs no sorting; a VFX card
 * (`blend: true`) blends, the way the 2D particle does.
 *
 * A card is lit by the arena's own light (`card-lighting.ts`, as the camp's
 * and the room's actors are): its texels decoded to linear are its albedo,
 * times `uLight`, the Lambert light a standing card takes there, which the
 * scene works out on the CPU from the same hemisphere, sun and flames that
 * light the stone. It takes the scene's fog and ends in three's tone-mapping
 * and colour-space chunks, so the curve and the output encoding are the
 * renderer's for the stone and the cards alike. A VFX card keeps a white
 * light: it is the light.
 */

export const CARD_VERTEX = /* glsl */ `
#include <fog_pars_vertex>
uniform vec3 uAnchor;
uniform vec4 uQuad;      // left, bottom (texels from the anchor, y up), width, height (texels)
uniform float uScale;    // drawing-buffer px per texel
uniform vec2 uViewport;
uniform vec4 uUvRect;
uniform vec2 uLift;      // drawing-buffer px added to the anchor's projection
uniform float uRotation;
uniform float uDepthNudge;
varying vec2 vUv;
void main() {
    vec2 corner = vec2(position.x + 0.5, position.y);
    vUv = vec2(mix(uUvRect.x, uUvRect.z, corner.x), mix(uUvRect.y, uUvRect.w, corner.y));
    vec4 clip = projectionMatrix * viewMatrix * vec4(uAnchor, 1.0);
    vec2 px = (clip.xy / clip.w * 0.5 + 0.5) * uViewport + uLift;
    vec2 local = (uQuad.xy + corner * uQuad.zw) * uScale;
    float c = cos(uRotation);
    float s = sin(uRotation);
    local = vec2(c * local.x + s * local.y, -s * local.x + c * local.y);
    vec2 p = floor(px + 0.5) + local;
    vec3 toCam = normalize(cameraPosition - uAnchor);
    vec4 depthClip = projectionMatrix * viewMatrix * vec4(uAnchor + toCam * uDepthNudge, 1.0);
    gl_Position = vec4((p / uViewport * 2.0 - 1.0) * depthClip.w, depthClip.z, depthClip.w);
#ifdef USE_FOG
    vFogDepth = depthClip.w;
#endif
}
`;

const DITHER = /* glsl */ `
float bayer4(vec2 p) {
    vec2 q = mod(floor(p), 4.0);
    // 4x4 Bayer matrix, row-major.
    float m[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
    return (m[int(q.x + q.y * 4.0)] + 0.5) / 16.0;
}
`;

/** The end every card program shares: the renderer's curve, its output encoding, the scene's fog. */
const CARD_END = /* glsl */ `
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
`;

export const CARD_FRAGMENT = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform sampler2D uMap;
uniform vec3 uTint;
uniform vec3 uLight;
uniform float uOpacity;
uniform float uBlend;
varying vec2 vUv;
${DITHER}
void main() {
    vec4 c = texture2D(uMap, vUv);
    float a = 1.0;
    if (uBlend > 0.5) {
        a = c.a * uOpacity;
        if (a < 0.02) discard;
    } else {
        if (c.a < 0.5) discard;
        if (uOpacity < 0.999 && uOpacity <= bayer4(gl_FragCoord.xy)) discard;
    }
    gl_FragColor = vec4(sRGBTransferEOTF(vec4(c.rgb * uTint, 1.0)).rgb * uLight, a);
${CARD_END}
}
`;

/** One frame of an atlas, as the card draws it. */
export interface CardFrame {
    readonly texture: THREE.Texture;
    /** The source image's size, px. */
    readonly imageW: number;
    readonly imageH: number;
    /** The cut rect in the image. */
    readonly cutX: number;
    readonly cutY: number;
    readonly cutW: number;
    readonly cutH: number;
    /** Where the cut sits inside the untrimmed frame (Phaser's `frame.x/y`). */
    readonly trimX: number;
    readonly trimY: number;
}

/** Where a card stands and how it is drawn this frame. */
export interface CardPose {
    readonly anchor: THREE.Vector3;
    readonly frame: CardFrame;
    /** The origin inside the UNTRIMMED frame, texels from its top-left (Phaser's `displayOrigin`). */
    readonly originX: number;
    readonly originY: number;
    readonly scaleX: number;
    readonly scaleY: number;
    readonly flipX: boolean;
    readonly flipY?: boolean;
    readonly rotation?: number;
    readonly tint: number;
    readonly opacity: number;
    /** Screen px (CSS px times the pixel ratio is the caller's job: drawing-buffer px) added to the anchor, y up. */
    readonly liftX?: number;
    readonly liftY?: number;
}

export interface CardView {
    readonly viewportPx: THREE.Vector2;
    /** Drawing-buffer px per texel. */
    readonly scale: number;
}

const QUAD = (() => {
    const geometry = new THREE.PlaneGeometry(1, 1);
    geometry.translate(0, 0.5, 0);
    return geometry;
})();

export class SpriteCard {
    readonly mesh: THREE.Mesh;
    private readonly uniforms: {
        uMap: THREE.IUniform<THREE.Texture | null>;
        uAnchor: THREE.IUniform<THREE.Vector3>;
        uQuad: THREE.IUniform<THREE.Vector4>;
        uScale: THREE.IUniform<number>;
        uViewport: THREE.IUniform<THREE.Vector2>;
        uUvRect: THREE.IUniform<THREE.Vector4>;
        uLift: THREE.IUniform<THREE.Vector2>;
        uRotation: THREE.IUniform<number>;
        uDepthNudge: THREE.IUniform<number>;
        uTint: THREE.IUniform<THREE.Color>;
        uLight: THREE.IUniform<THREE.Color>;
        uOpacity: THREE.IUniform<number>;
        uBlend: THREE.IUniform<number>;
    };
    /** Last frame seen, to catch a card that was not posed this frame. */
    stamp = 0;

    constructor(opts: { blend?: boolean; depthNudge?: number; renderOrder?: number } = {}) {
        const blend = opts.blend === true;
        this.uniforms = {
            uMap: { value: null },
            uAnchor: { value: new THREE.Vector3() },
            uQuad: { value: new THREE.Vector4() },
            uScale: { value: 1 },
            uViewport: { value: new THREE.Vector2(1, 1) },
            uUvRect: { value: new THREE.Vector4(0, 0, 1, 1) },
            uLift: { value: new THREE.Vector2() },
            uRotation: { value: 0 },
            uDepthNudge: { value: opts.depthNudge ?? 0.35 },
            uTint: { value: new THREE.Color(1, 1, 1) },
            uLight: { value: new THREE.Color(1, 1, 1) },
            uOpacity: { value: 1 },
            uBlend: { value: blend ? 1 : 0 },
        };
        const material = new THREE.ShaderMaterial({
            uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...this.uniforms },
            vertexShader: CARD_VERTEX,
            fragmentShader: CARD_FRAGMENT,
            transparent: blend,
            depthWrite: !blend,
            fog: true,
        });
        this.mesh = new THREE.Mesh(QUAD, material);
        // The vertex shader places the quad; the geometry's bounds mean nothing.
        this.mesh.frustumCulled = false;
        this.mesh.renderOrder = opts.renderOrder ?? 0;
    }

    /** Where it stands this frame (the last pose's anchor). */
    get anchor(): THREE.Vector3 {
        return this.uniforms.uAnchor.value;
    }

    /** The light it stands in (`cardLight`'s multiplier on a linear albedo); a VFX card keeps white. */
    get light(): THREE.Color {
        return this.uniforms.uLight.value;
    }

    pose(p: CardPose, view: CardView): void {
        const f = p.frame;
        const u = this.uniforms;
        u.uMap.value = f.texture;
        u.uAnchor.value.copy(p.anchor);
        // The cut's box about the origin, texels, y up: left, bottom, w, h.
        const left = f.trimX - p.originX;
        const top = f.trimY - p.originY;
        const sx = p.scaleX;
        const sy = p.scaleY;
        u.uQuad.value.set(left * sx, -(top + f.cutH) * sy, f.cutW * sx, f.cutH * sy);
        if (p.flipX) u.uQuad.value.x = -(left + f.cutW) * sx;
        if (p.flipY) u.uQuad.value.y = top * sy;
        // three uploads with flipY, so image row 0 is v = 1.
        let u0 = f.cutX / f.imageW;
        let u1 = (f.cutX + f.cutW) / f.imageW;
        let v0 = 1 - (f.cutY + f.cutH) / f.imageH;
        let v1 = 1 - f.cutY / f.imageH;
        if (p.flipX) [u0, u1] = [u1, u0];
        if (p.flipY) [v0, v1] = [v1, v0];
        u.uUvRect.value.set(u0, v0, u1, v1);
        u.uScale.value = view.scale;
        u.uViewport.value.copy(view.viewportPx);
        u.uLift.value.set(p.liftX ?? 0, p.liftY ?? 0);
        u.uRotation.value = p.rotation ?? 0;
        u.uTint.value.setHex(p.tint, THREE.NoColorSpace);
        u.uOpacity.value = p.opacity;
        this.mesh.visible = p.opacity > 0.01;
    }

    dispose(): void {
        this.mesh.removeFromParent();
        (this.mesh.material as THREE.Material).dispose();
    }
}

/**
 * Textures made from images the 2D game already decoded (its atlases, its
 * text canvases), one per image, for as long as some card shows it. The
 * view owns one; `prune` frees what no card has drawn for a while.
 */
export class MirrorTextures {
    private readonly byImage = new Map<object, { texture: THREE.Texture; used: number; version: number; source: MirrorSource }>();

    get(source: MirrorSource, now: number, version = 0): THREE.Texture {
        const image = source.image as TexImageSource & object;
        let hit = this.byImage.get(image);
        if (!hit) {
            const texture = new THREE.Texture(image as THREE.Texture['image']);
            texture.magFilter = THREE.NearestFilter;
            texture.minFilter = THREE.NearestFilter;
            texture.generateMipmaps = false;
            texture.colorSpace = THREE.NoColorSpace;
            texture.needsUpdate = true;
            hit = { texture, used: now, version, source };
            this.byImage.set(image, hit);
        } else if (hit.version !== version) {
            hit.version = version;
            hit.texture.needsUpdate = true;
        }
        hit.used = now;
        hit.source = source;
        return hit.texture;
    }

    /**
     * Free the textures unused since `before`, and those of a sheet Phaser
     * has let go (a destroyed `TextureSource` has no image): this map would
     * keep its decoded pixels too.
     */
    prune(before: number): void {
        for (const [image, hit] of this.byImage) {
            if (hit.used >= before && hit.source.image === image) continue;
            hit.texture.dispose();
            this.byImage.delete(image);
        }
    }

    get size(): number {
        return this.byImage.size;
    }

    dispose(): void {
        for (const hit of this.byImage.values()) hit.texture.dispose();
        this.byImage.clear();
    }
}

// ─── Instanced cards: the crowd ───────────────────────────────────────────

/**
 * The 3D stands move as the 2D ones do (`colosseum-crowd-plan.ts`): each
 * body its own bob (an eased sine) or hop (a parabola) from its seeded
 * period, height and phase, a few playing their Idle loop, and a cheer that
 * ripples out from the action, two parabolic hops a body. All of it is
 * worked out here per vertex from per-body attributes and a cheer per stand
 * (`uWave`), so a frame costs four uniforms whatever the head count. Lifts
 * are rounded to whole drawing-buffer px, which at the 3D view's scale is a
 * fraction of a texel: smooth at 60 fps, still crisp.
 *
 * The crowd is lit as a card is (`uLight`, the sky and the sun's share apart
 * in `uSunLight`), each body by how much of the sun reaches its seat
 * (`aSun`, worked out once from the bowl's own heights, so a body in the
 * shade of the tier behind it is shaded as that tier's seat is).
 */
const CROWD_VERTEX = /* glsl */ `
#include <fog_pars_vertex>
attribute vec3 aAnchor;
attribute vec4 aQuad;
attribute vec4 aUv;
attribute float aShade;
attribute vec4 aMotion;  // height (texels), period (s), phase (0..1), 1 = hop (parabola), 0 = bob (sine)
attribute vec3 aCheer;   // cheer height scale, lag (s), hop (s)
attribute vec3 aAnim;    // frames, frame time (s), u step a frame
attribute float aStand;
attribute float aSun;
uniform float uScale;
uniform vec2 uViewport;
uniform float uTime;
uniform float uMotion;   // 0 under reduced motion
uniform vec4 uWave[4];   // per stand: start (s, uTime's clock; < -1e5 none), origin x (world px; < 0 none), base height (texels), unused
uniform vec4 uOrder;     // whole-bowl cheer start per stand (s)
uniform float uRipple;   // s per world px
uniform float uMinHop;
uniform float uTile;
varying vec2 vUv;
varying float vShade;
varying float vSun;
float standPick(vec4 v) {
    return aStand < 0.5 ? v.x : aStand < 1.5 ? v.y : aStand < 2.5 ? v.z : v.w;
}
void main() {
    vec2 corner = vec2(position.x + 0.5, position.y);
    float frame = aAnim.x > 1.5 ? mod(floor(uMotion * (uTime / aAnim.y + aMotion.z * aAnim.x)), aAnim.x) : 0.0;
    vUv = vec2(mix(aUv.x, aUv.z, corner.x) + frame * aAnim.z, mix(aUv.y, aUv.w, corner.y));
    vShade = aShade;
    vSun = aSun;
    vec4 clip = projectionMatrix * viewMatrix * vec4(aAnchor, 1.0);
    vec2 px = (clip.xy / clip.w * 0.5 + 0.5) * uViewport;
    vec4 wave = aStand < 0.5 ? uWave[0] : aStand < 1.5 ? uWave[1] : aStand < 2.5 ? uWave[2] : uWave[3];
    float lift = 0.0;
    float t = -1.0;
    if (wave.x > -1e5) {
        float delay = (wave.y < 0.0 ? standPick(uOrder) : abs(aAnchor.x * uTile - wave.y) * uRipple) + aCheer.y;
        t = uTime - wave.x - delay;
    }
    if (t >= 0.0 && t < aCheer.z * 2.0) {
        float u = fract(t / aCheer.z);
        lift = max(uMinHop, aCheer.x * wave.z) * 4.0 * u * (1.0 - u);
    } else {
        float u = fract(uTime / aMotion.y + aMotion.z);
        float shape = aMotion.w > 0.5 ? 4.0 * u * (1.0 - u) : 0.5 - 0.5 * cos(6.2831853 * u);
        lift = aMotion.x * shape;
    }
    lift *= uMotion;
    vec2 p = floor(px + 0.5) + vec2(0.0, floor(lift * uScale + 0.5)) + (aQuad.xy + corner * aQuad.zw) * uScale;
    vec3 toCam = normalize(cameraPosition - aAnchor);
    vec4 depthClip = projectionMatrix * viewMatrix * vec4(aAnchor + toCam * 0.3, 1.0);
    gl_Position = vec4((p / uViewport * 2.0 - 1.0) * depthClip.w, depthClip.z, depthClip.w);
#ifdef USE_FOG
    vFogDepth = depthClip.w;
#endif
}
`;

const CROWD_FRAGMENT = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform sampler2D uMap;
uniform vec3 uTint;
uniform vec3 uLight;
uniform vec3 uSunLight;
varying vec2 vUv;
varying float vShade;
varying float vSun;
void main() {
    vec4 c = texture2D(uMap, vUv);
    if (c.a < 0.5) discard;
    gl_FragColor = vec4(sRGBTransferEOTF(vec4(c.rgb * uTint * vShade, 1.0)).rgb * (uLight + uSunLight * vSun), 1.0);
${CARD_END}
}
`;

export interface CrowdBody {
    readonly anchor: THREE.Vector3;
    /** Texels: left, bottom from the feet (y up), width, height (already shrunk for its tier). */
    readonly quad: readonly [number, number, number, number];
    /** UV rect of its first frame: u0, v0, u1, v1. */
    readonly uv: readonly [number, number, number, number];
    readonly shade: number;
    /** Its resting motion: height (texels), period (s), phase (0..1), whether it hops (else bobs). */
    readonly motion: readonly [number, number, number, boolean];
    /** Its part in a cheer: height scale, lag (s), one hop (s). */
    readonly cheer: readonly [number, number, number];
    /** Its Idle loop: frames (1: it holds one), frame time (s), u step a frame. */
    readonly anim: readonly [number, number, number];
    /** 0 north, 1 south, 2 west, 3 east. */
    readonly stand: number;
    /** How much of the sun reaches its seat, 0..1 (`sunVisibility`); 1 where the view casts no shadow. */
    readonly sun?: number;
}

/** A stand's cheer for the shader: start (s), origin x (world px, < 0 none), base height (texels). */
export interface CrowdWave {
    start: number;
    originX: number;
    height: number;
}

/** The constants the shader's cheer reads (the plan's own numbers). */
export interface CrowdCheerRules {
    /** Whole-bowl cheer start per stand (s), north, south, west, east. */
    order: readonly [number, number, number, number];
    /** s per world px of the ripple. */
    ripple: number;
    minHop: number;
}

/** One sheet's bodies in the stands, one draw. */
export class CrowdBatch {
    readonly mesh: THREE.Mesh;
    private readonly uniforms: {
        uMap: THREE.IUniform<THREE.Texture>;
        uScale: THREE.IUniform<number>;
        uViewport: THREE.IUniform<THREE.Vector2>;
        uTime: THREE.IUniform<number>;
        uMotion: THREE.IUniform<number>;
        uWave: THREE.IUniform<THREE.Vector4[]>;
        uOrder: THREE.IUniform<THREE.Vector4>;
        uRipple: THREE.IUniform<number>;
        uMinHop: THREE.IUniform<number>;
        uTile: THREE.IUniform<number>;
        uTint: THREE.IUniform<THREE.Color>;
        uLight: THREE.IUniform<THREE.Color>;
        uSunLight: THREE.IUniform<THREE.Color>;
    };

    constructor(texture: THREE.Texture, bodies: readonly CrowdBody[], rules: CrowdCheerRules, tilePx: number) {
        const geometry = new THREE.InstancedBufferGeometry();
        geometry.index = QUAD.index;
        geometry.setAttribute('position', QUAD.getAttribute('position'));
        const anchor = new Float32Array(bodies.length * 3);
        const quad = new Float32Array(bodies.length * 4);
        const uv = new Float32Array(bodies.length * 4);
        const shade = new Float32Array(bodies.length);
        const motion = new Float32Array(bodies.length * 4);
        const cheer = new Float32Array(bodies.length * 3);
        const anim = new Float32Array(bodies.length * 3);
        const stand = new Float32Array(bodies.length);
        const sun = new Float32Array(bodies.length);
        bodies.forEach((b, i) => {
            anchor.set([b.anchor.x, b.anchor.y, b.anchor.z], i * 3);
            quad.set(b.quad, i * 4);
            uv.set(b.uv, i * 4);
            shade[i] = b.shade;
            motion.set([b.motion[0], Math.max(0.05, b.motion[1]), b.motion[2], b.motion[3] ? 1 : 0], i * 4);
            cheer.set([b.cheer[0], b.cheer[1], Math.max(0.05, b.cheer[2])], i * 3);
            anim.set([b.anim[0], Math.max(0.02, b.anim[1]), b.anim[2]], i * 3);
            stand[i] = b.stand;
            sun[i] = b.sun ?? 1;
        });
        geometry.setAttribute('aAnchor', new THREE.InstancedBufferAttribute(anchor, 3));
        geometry.setAttribute('aQuad', new THREE.InstancedBufferAttribute(quad, 4));
        geometry.setAttribute('aUv', new THREE.InstancedBufferAttribute(uv, 4));
        geometry.setAttribute('aShade', new THREE.InstancedBufferAttribute(shade, 1));
        geometry.setAttribute('aMotion', new THREE.InstancedBufferAttribute(motion, 4));
        geometry.setAttribute('aCheer', new THREE.InstancedBufferAttribute(cheer, 3));
        geometry.setAttribute('aAnim', new THREE.InstancedBufferAttribute(anim, 3));
        geometry.setAttribute('aStand', new THREE.InstancedBufferAttribute(stand, 1));
        geometry.setAttribute('aSun', new THREE.InstancedBufferAttribute(sun, 1));
        geometry.instanceCount = bodies.length;
        this.uniforms = {
            uMap: { value: texture },
            uScale: { value: 1 },
            uViewport: { value: new THREE.Vector2(1, 1) },
            uTime: { value: 0 },
            uMotion: { value: 1 },
            uWave: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(-1e6, -1, 0, 0)) },
            uOrder: { value: new THREE.Vector4(...rules.order) },
            uRipple: { value: rules.ripple },
            uMinHop: { value: rules.minHop },
            uTile: { value: tilePx },
            uTint: { value: new THREE.Color(1, 1, 1) },
            uLight: { value: new THREE.Color(1, 1, 1) },
            uSunLight: { value: new THREE.Color(0, 0, 0) },
        };
        this.mesh = new THREE.Mesh(
            geometry,
            new THREE.ShaderMaterial({
                uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...this.uniforms },
                vertexShader: CROWD_VERTEX,
                fragmentShader: CROWD_FRAGMENT,
                fog: true,
            }),
        );
        this.mesh.frustumCulled = false;
    }

    /** The light the stands take: what reaches every seat, and the sun's share, which each body takes by its `sun`. */
    light(unshadowed: THREE.Color, sun: THREE.Color): void {
        this.uniforms.uLight.value.copy(unshadowed);
        this.uniforms.uSunLight.value.copy(sun);
    }

    /** `waves` per stand (north, south, west, east), null at rest; `motion` 0 holds every body still. */
    update(view: CardView, timeSec: number, motion: number, waves: readonly (CrowdWave | null)[]): void {
        this.uniforms.uScale.value = view.scale;
        this.uniforms.uViewport.value.copy(view.viewportPx);
        this.uniforms.uTime.value = timeSec;
        this.uniforms.uMotion.value = motion;
        this.uniforms.uWave.value.forEach((v, i) => {
            const w = waves[i];
            if (w) v.set(w.start, w.originX, w.height, 0);
            else v.set(-1e6, -1, 0, 0);
        });
    }

    dispose(): void {
        this.mesh.removeFromParent();
        // The index and position are the shared quad's; only ours go.
        const geometry = this.mesh.geometry;
        for (const name of ['aAnchor', 'aQuad', 'aUv', 'aShade', 'aMotion', 'aCheer', 'aAnim', 'aStand', 'aSun']) geometry.deleteAttribute(name);
        geometry.dispose();
        (this.mesh.material as THREE.Material).dispose();
    }
}

// ─── Ground decals ─────────────────────────────────────────────────────────

const DECAL_VERTEX = /* glsl */ `
attribute vec4 aPlace;   // centre x, z, width, depth (world)
attribute vec4 aColor;
attribute float aLift;
varying vec2 vUv;
varying vec4 vColor;
void main() {
    vUv = vec2(position.x + 0.5, position.y);
    vColor = aColor;
    vec3 world = vec3(aPlace.x + position.x * aPlace.z, aLift, aPlace.y + (0.5 - position.y) * aPlace.w);
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const DECAL_FRAGMENT = /* glsl */ `
uniform sampler2D uMap;
varying vec2 vUv;
varying vec4 vColor;
void main() {
    vec4 c = texture2D(uMap, vUv) * vColor;
    if (c.a < 0.01) discard;
    gl_FragColor = c;
}
`;

/** Flat quads on the ground, one texture and one blend each, up to `capacity` of them, one draw. */
export class DecalBatch {
    readonly mesh: THREE.Mesh;
    private readonly place: THREE.InstancedBufferAttribute;
    private readonly color: THREE.InstancedBufferAttribute;
    private readonly lift: THREE.InstancedBufferAttribute;
    private readonly geometry: THREE.InstancedBufferGeometry;
    private n = 0;

    constructor(texture: THREE.Texture, capacity: number, opts: { additive?: boolean; renderOrder?: number } = {}) {
        this.geometry = new THREE.InstancedBufferGeometry();
        this.geometry.index = QUAD.index;
        this.geometry.setAttribute('position', QUAD.getAttribute('position'));
        this.place = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
        this.color = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
        this.lift = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
        for (const a of [this.place, this.color, this.lift]) a.setUsage(THREE.DynamicDrawUsage);
        this.geometry.setAttribute('aPlace', this.place);
        this.geometry.setAttribute('aColor', this.color);
        this.geometry.setAttribute('aLift', this.lift);
        this.geometry.instanceCount = 0;
        this.mesh = new THREE.Mesh(
            this.geometry,
            new THREE.ShaderMaterial({
                uniforms: { uMap: { value: texture } },
                vertexShader: DECAL_VERTEX,
                fragmentShader: DECAL_FRAGMENT,
                transparent: true,
                depthWrite: false,
                blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
                polygonOffset: true,
                polygonOffsetFactor: -2,
                polygonOffsetUnits: -2,
            }),
        );
        this.mesh.frustumCulled = false;
        this.mesh.renderOrder = opts.renderOrder ?? 1;
    }

    get capacity(): number {
        return this.place.count;
    }

    begin(): void {
        this.n = 0;
    }

    /** One decal: centre (x, z), size (w, d), colour 0xRRGGBB and alpha, at height `y`. */
    add(x: number, z: number, w: number, d: number, rgb: number, alpha: number, y = 0.02): void {
        if (this.n >= this.place.count) return;
        const i = this.n++;
        this.place.setXYZW(i, x, z, w, d);
        this.color.setXYZW(i, ((rgb >> 16) & 255) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255, alpha);
        this.lift.setX(i, y);
    }

    end(): void {
        this.geometry.instanceCount = this.n;
        this.place.needsUpdate = true;
        this.color.needsUpdate = true;
        this.lift.needsUpdate = true;
    }

    dispose(): void {
        this.mesh.removeFromParent();
        for (const name of ['aPlace', 'aColor', 'aLift']) this.geometry.deleteAttribute(name);
        this.geometry.dispose();
        (this.mesh.material as THREE.Material).dispose();
    }
}

/** A canvas texture drawn once (rings, glows, shadows). */
export function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void, nearest = false): THREE.Texture {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (ctx) draw(ctx);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.NoColorSpace;
    if (nearest) {
        texture.magFilter = THREE.NearestFilter;
        texture.minFilter = THREE.NearestFilter;
        texture.generateMipmaps = false;
    }
    return texture;
}
