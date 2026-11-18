import * as THREE from 'three';

import { CAMP_3D } from '../../config/camp-3d.config';
import type { GraphicsSettings } from '../../../../shared/lib/graphics/graphics-settings';
import { asCampTimeBlend, mixByTime, type CampTimeBlend, type CampTimeOfDay } from './camp-time-of-day';

/**
 * A campfire's fire (owner, 2026-11-04), the camp vertical slice's
 * (`docs/art/camp-3d-tripo-pilot/README.md` on the pilot branch, "Fire,
 * torches, fireflies"), every number in `CAMP_3D.fire`:
 *
 * - a warm point light, flickering as `.82 + .1 sin(13.1t) + .06 sin(27.3t)
 *   + .05 sin(5.3t)`, times the time of day's factor;
 * - flame points rising off the logs, embers that climb higher, and a few
 *   soft smoke puffs;
 * - a glow sprite over it.
 *
 * The flames are ALPHA-blended, not added (owner 2026-11-04: at Medium the
 * fire read as a white-hot blob under bloom). Forty-odd additive points
 * over one small disc summed far past 1 in every channel, and the tone
 * map and bloom turned the sum white. Blended, the overlap converges on
 * the flame's own colour, a warm yellow at the root to orange and a deep
 * red at the tips, mildly over 1 (`FLAME_GAIN`) so the bloom still
 * catches it orange. Only the tiny embers stay additive.
 *
 * All of it animates in the vertex shader off one time uniform. From
 * `fromDensity` of cover up (Medium and higher) the light and the particles
 * draw; below it (Low) only the glow does, so the weakest devices pay no
 * point light in every lit material and no extra draws but one. Reduced
 * motion (the game's own setting, which starts from the OS's) makes it a
 * static glow: the flames hold one still shape, the light holds steady, and
 * the embers and smoke, which would hang frozen in the air, are not drawn.
 * Presentation only: the fire is the camp's campfire piece's, which the 2D
 * plot makes solid.
 */

const FIRE_VERTEX = /* glsl */ `
attribute float seed;
uniform float uTime, uSize, uRise, uSpeed, uSpread, uPx;
uniform int uMode;
varying float vLife, vSeed;
void main() {
    float life = fract(uTime * uSpeed * (0.75 + 0.5 * seed) + seed * 7.13);
    vLife = life;
    vSeed = seed;
    vec3 p = position;
    float a = seed * 40.0 + uTime * (1.0 + seed);
    if (uMode == 0) p.xz *= 1.0 - life * 0.75;
    p.x += sin(a) * uSpread * life;
    p.z += cos(a * 1.3) * uSpread * life;
    p.y += life * uRise;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float size = uMode == 0 ? (1.0 - life * 0.55) : uMode == 2 ? (0.5 + life * 1.6) : 1.0;
    gl_PointSize = uSize * size * uPx / -mv.z;
}
`;

/**
 * The flame's colours, linear RGB: a warm yellow root, an orange body and
 * a deep red tip, never white. Over 1 only by `FLAME_GAIN`, so the bloom
 * (threshold `CAMP_3D.post.bloom.threshold`) picks the flame up in its own
 * hue. Exported for the spec, which holds them to a fire's hue.
 */
export const FIRE_COLOURS = {
    root: [1.0, 0.62, 0.16],
    body: [1.0, 0.36, 0.05],
    tip: [0.62, 0.1, 0.02],
    flameGain: 1.25,
    ember: [1.0, 0.45, 0.08],
    emberGain: 2.0,
} as const;

const vec = (rgb: readonly number[]) => rgb.map(v => v.toFixed(3)).join(', ');
const FLAME_ROOT = vec(FIRE_COLOURS.root);
const FLAME_BODY = vec(FIRE_COLOURS.body);
const FLAME_TIP = vec(FIRE_COLOURS.tip);
const FLAME_GAIN = FIRE_COLOURS.flameGain.toFixed(3);
const EMBER = vec(FIRE_COLOURS.ember);
const EMBER_GAIN = FIRE_COLOURS.emberGain.toFixed(3);

const FIRE_FRAGMENT = /* glsl */ `
uniform int uMode;
uniform float uTime, uGain;
varying float vLife, vSeed;
void main() {
    float d = length(gl_PointCoord - 0.5);
    float soft = smoothstep(0.5, 0.0, d);
    vec3 c;
    float a;
    if (uMode == 0) {
        vec3 root = vec3(${FLAME_ROOT});
        vec3 body = vec3(${FLAME_BODY});
        vec3 tip = vec3(${FLAME_TIP});
        c = mix(mix(root, body, smoothstep(0.0, 0.35, vLife)), tip, smoothstep(0.35, 0.9, vLife)) * ${FLAME_GAIN};
        a = smoothstep(0.5, 0.15, d) * (1.0 - vLife) * 0.85;
    } else if (uMode == 1) {
        c = vec3(${EMBER}) * ${EMBER_GAIN};
        a = smoothstep(0.5, 0.1, d) * (1.0 - vLife) * step(0.15, fract(vSeed * 13.0 + uTime * 3.0));
    } else {
        c = vec3(0.66, 0.66, 0.7);
        a = soft * 0.1 * smoothstep(0.0, 0.15, vLife) * (1.0 - vLife);
    }
    gl_FragColor = vec4(c * uGain, a);
}
`;

type FireMode = 0 | 1 | 2;

/** A seeded spread of points on a disc: the same fire every visit, never the gameplay RNG. */
function discPoints(count: number, radius: number, seed: number): THREE.BufferGeometry {
    let state = seed >>> 0;
    const next = (): number => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
        const angle = next() * Math.PI * 2;
        const r = Math.sqrt(next()) * radius;
        positions.set([Math.cos(angle) * r, 0, Math.sin(angle) * r], i * 3);
        seeds[i] = next();
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('seed', new THREE.BufferAttribute(seeds, 1));
    return geometry;
}

/** The glow sprite's picture: a warm radial falloff, drawn once. */
function glowTexture(): THREE.Texture {
    const size = 64;
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const r = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2);
            const a = Math.max(0, 1 - r) ** 2;
            data.set([255, Math.round(150 + 60 * (1 - r)), Math.round(70 * (1 - r)), Math.round(a * 255)], (y * size + x) * 4);
        }
    }
    const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    return texture;
}

/** Is the fire's light and its particles on for this setting? Medium and up; never Low. */
export function campFireAlive(settings: Pick<GraphicsSettings, 'foliageDensity'>): boolean {
    return settings.foliageDensity >= CAMP_3D.fire.fromDensity;
}

export class CampFire {
    readonly group = new THREE.Group();
    readonly light: THREE.PointLight;
    private readonly points: THREE.Points[] = [];
    private readonly glow: THREE.Sprite;
    private readonly time = { value: 0 };
    private readonly px = { value: 600 };
    private factor: number = CAMP_3D.fire.timeFactor[CAMP_3D.look.defaultTime];
    private alive = true;
    private still = false;

    /** `at`: the fire's base on the ring's logs, world units. */
    constructor(at: THREE.Vector3, seed = 1) {
        const config = CAMP_3D.fire;
        const k = config.scale;
        this.group.name = 'camp-3d-fire';
        this.group.position.copy(at);
        this.light = new THREE.PointLight(config.light.colour, config.light.intensity, config.light.distance * k, config.light.decay);
        this.light.position.set(0, config.light.lift * k, 0);
        this.group.add(this.light);
        const { flames, embers, smoke } = config;
        this.addPoints(0, discPoints(flames.count, flames.radius * k, seed), flames.size * k, flames.rise * k, flames.speed, flames.spread * k, THREE.NormalBlending, 0);
        this.addPoints(1, discPoints(embers.count, embers.radius * k, seed + 1), embers.size * k, embers.rise * k, embers.speed, embers.spread * k, THREE.AdditiveBlending, 0);
        this.addPoints(2, discPoints(smoke.count, smoke.radius * k, seed + 2), smoke.size * k, smoke.rise * k, smoke.speed, smoke.spread * k, THREE.NormalBlending, smoke.lift * k);
        this.glow = new THREE.Sprite(new THREE.SpriteMaterial({
            map: glowTexture(),
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            transparent: true,
            opacity: config.glow.opacity,
        }));
        this.glow.name = 'camp-3d-fire-glow';
        this.glow.position.set(0, config.glow.lift * k, 0);
        this.glow.scale.setScalar(config.glow.scale * k);
        this.glow.renderOrder = 6;
        this.group.add(this.glow);
        this.setTimeOfDay(CAMP_3D.look.defaultTime);
    }

    /** Everything GTAO's normal pass must not see: points and the sprite are not surfaces. */
    get hiddenFromAo(): readonly THREE.Object3D[] {
        return [...this.points, this.glow];
    }

    /** The draws the fire costs now: the glow, plus each particle set it shows. */
    get drawCalls(): number {
        return 1 + this.points.filter(points => points.visible).length;
    }

    /** Medium and up: the light and the particles; Low: the glow alone. Returns whether the light count changed. */
    applyGraphics(settings: Pick<GraphicsSettings, 'foliageDensity'>): boolean {
        const alive = campFireAlive(settings);
        const changed = alive !== this.alive;
        this.alive = alive;
        this.light.visible = alive;
        this.showPoints();
        return changed;
    }

    /** The light and the glow by time of day, mixed by the blend. */
    setTimeOfDay(time: CampTimeOfDay | CampTimeBlend): void {
        this.factor = mixByTime(CAMP_3D.fire.timeFactor, asCampTimeBlend(time));
        this.glow.material.opacity = CAMP_3D.fire.glow.opacity * Math.min(1, this.factor);
    }

    /** The point size's scale: the drawing buffer's height over the lens's half-angle, as the slice sizes its points. */
    setViewport(heightPx: number, fovDeg: number): void {
        this.px.value = heightPx / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg / 2)));
    }

    /** One draw: the flicker and the particles' clock. Reduced motion holds both, and shows no embers or smoke. */
    step(seconds: number, reducedMotion: boolean): void {
        if (reducedMotion !== this.still) {
            this.still = reducedMotion;
            this.showPoints();
        }
        const t = reducedMotion ? 0 : seconds;
        this.time.value = t;
        const flicker = reducedMotion ? 0.9 : 0.82 + 0.1 * Math.sin(13.1 * t) + 0.06 * Math.sin(27.3 * t) + 0.05 * Math.sin(5.3 * t);
        this.light.intensity = CAMP_3D.fire.light.intensity * this.factor * flicker;
        this.glow.scale.setScalar(CAMP_3D.fire.glow.scale * CAMP_3D.fire.scale * (0.94 + 0.06 * flicker));
    }

    /** The flames while lit; the embers and smoke too, unless motion is reduced. */
    private showPoints(): void {
        this.points.forEach((points, mode) => {
            points.visible = this.alive && (mode === 0 || !this.still);
        });
    }

    dispose(): void {
        for (const points of this.points) {
            points.geometry.dispose();
            (points.material as THREE.Material).dispose();
        }
        this.glow.material.map?.dispose();
        this.glow.material.dispose();
        this.light.dispose();
        this.group.removeFromParent();
    }

    private addPoints(
        mode: FireMode, geometry: THREE.BufferGeometry, size: number, rise: number, speed: number, spread: number,
        blending: THREE.Blending, lift: number,
    ): void {
        const material = new THREE.ShaderMaterial({
            uniforms: {
                uTime: this.time,
                uSize: { value: size },
                uRise: { value: rise },
                uSpeed: { value: speed },
                uSpread: { value: spread },
                uPx: this.px,
                uMode: { value: mode },
                uGain: { value: 1 },
            },
            vertexShader: FIRE_VERTEX,
            fragmentShader: FIRE_FRAGMENT,
            transparent: true,
            depthWrite: false,
            blending,
        });
        const points = new THREE.Points(geometry, material);
        points.name = `camp-3d-fire-${['flames', 'embers', 'smoke'][mode]}`;
        points.position.y = lift;
        points.frustumCulled = false;
        points.renderOrder = 5;
        this.points.push(points);
        this.group.add(points);
    }
}
