import * as THREE from 'three';

import { CAMP_3D } from '../../config/camp-3d.config';
import { CAMP_3D_VFX } from '../../config/camp-3d-vfx.config';
import type { GraphicsSettings } from '../../../../shared/lib/graphics/graphics-settings';
import { asCampTimeBlend, mixByTime, type CampTimeBlend, type CampTimeOfDay } from './camp-time-of-day';

/**
 * A campfire's fire as the camp chunk holds it (owner, 2026-11-04), the
 * camp vertical slice's (`docs/art/camp-3d-tripo-pilot/README.md` on the
 * pilot branch, "Fire, torches, fireflies"), every number in
 * `CAMP_3D_VFX.fire`:
 *
 * - a warm point light, flickering as `.82 + .1 sin(13.1t) + .06 sin(27.3t)
 *   + .05 sin(5.3t)`, times the time of day's factor, held down where
 *   fires crowd together (`campFireCrowd`, `CAMP_3D_VFX.fire.crowd`);
 * - a glow sprite over it;
 * - the flame licking up off the logs (`CampFlame`), embers that climb
 *   higher and a thin smoke column (`CampSmokeColumn`), which are the
 *   effects chunk's (`camp-3d-vfx.ts`, `CampFireParticles`) and join the
 *   fire when that chunk lands. The fire hands them its time of day and
 *   its step's seconds: the smoke takes the light and the wind from them.
 *
 * The light is here, not in the chunk, on purpose: the scene's light count
 * decides which lit programs compile (`Camp3dScene.relightPrograms`), so a
 * light arriving late would recompile every lit material in the camp. It
 * stands from the fire's first frame; only unlit particles arrive late.
 *
 * From `fromDensity` of cover up (Medium and higher) the light and the
 * particles draw; below it (Low) only the glow does, so the weakest devices
 * pay no point light in every lit material, no extra draws but one, and no
 * chunk. Reduced motion (the game's own setting, which starts from the
 * OS's) makes it a static glow: the light holds steady, and the particles
 * show as the chunk rules (`CampFireParticles.show`). Presentation only:
 * the fire is the camp's campfire piece's, which the 2D plot makes solid.
 */

/** Is the fire's light and its particles on for this setting? Medium and up; never Low. */
export function campFireAlive(settings: Pick<GraphicsSettings, 'foliageDensity'>): boolean {
    return settings.foliageDensity >= CAMP_3D_VFX.fire.fromDensity;
}

/** The clock and point scale a fire hands its particles: one uniform each, shared, stepped by the fire. */
export interface CampFireClock {
    readonly time: { value: number };
    readonly px: { value: number };
}

/** A fire's flame and particles, the effects chunk's (`campFireParticles`): the fire adds their layers to its group. */
export interface CampFireParticles {
    /** One draw each: the flame (`CampFlame`), the embers and the smoke. */
    readonly layers: readonly THREE.Object3D[];
    /** Show them for the fire's state: lit (`alive`) or not, and motion held (`still`) or not. */
    show(alive: boolean, still: boolean): void;
    /** The light by time of day (the smoke's color, opacity and fire-lit foot). */
    setTimeOfDay(blend: CampTimeBlend): void;
    /** This draw's seconds, the clock's own (0 while motion is held): the smoke's wind. */
    step(seconds: number): void;
    dispose(): void;
}

/** What a placed piece's flame reads off its stand (the props' own): its row, its picture, the model standing for it, its fire. */
export interface CampPieceFlameStand {
    readonly id: string;
    readonly entry: { readonly piece: { readonly furnitureId: string; readonly w: number; readonly h: number } };
    /** Its upright picture, pivoted on its feet. */
    readonly mesh: THREE.Object3D;
    readonly model: THREE.Object3D | null;
    readonly fire: { readonly group: THREE.Object3D } | null;
}

/**
 * The yard's small flames, the effects chunk's (`camp-3d-piece-flames.ts`):
 * one draw for every torch, lantern and candle, and every placed fire moved
 * onto the wood that stands for it, each draw.
 */
export interface CampPieceFlamesLayer {
    readonly mesh: THREE.Object3D;
    readonly drawCalls: number;
    applyGraphics(settings: Pick<GraphicsSettings, 'foliageDensity'>): void;
    step(stands: Iterable<CampPieceFlameStand>, seconds: number, reducedMotion: boolean): void;
    dispose(): void;
}

/**
 * The camp house's chimney smoke, the effects chunk's
 * (`camp-3d-chimney-smoke.ts`): one column on the flue of the house the
 * props stand, read each draw, while its model has one
 * (`CAMP_HOUSE_CHIMNEYS`).
 */
export interface CampChimneySmokeLayer {
    readonly mesh: THREE.Object3D;
    /** The column's mesh while one is built: not a surface, so GTAO's normal pass must not see it. */
    readonly meshes: readonly THREE.Object3D[];
    readonly drawCalls: number;
    applyGraphics(settings: Pick<GraphicsSettings, 'foliageDensity'>): void;
    setTimeOfDay(blend: CampTimeBlend): void;
    /** `house`: the props' house as it stands now (a model's root, `userData.model` its id), or null. */
    step(house: THREE.Object3D | null, seconds: number, reducedMotion: boolean): void;
    dispose(): void;
}

/** What the camp asks of the effects chunk (`camp-3d-vfx.ts`). */
export interface CampFireVfxChunk {
    campFireParticles(seed: number, clock: CampFireClock): CampFireParticles;
    campPieceFlames(): CampPieceFlamesLayer;
    campChimneySmoke(): CampChimneySmokeLayer;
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

/**
 * Each fire's crowd this draw (`CAMP_3D_VFX.fire.crowd`): itself, and every
 * other fire within the radius, weighted from 1 at its spot down to 0 at the
 * radius. Read by `CampFire.step`, which holds a crowded fire's light.
 */
export function campFireCrowd(fires: readonly CampFire[]): void {
    const radius = CAMP_3D_VFX.fire.crowd.radius;
    for (const fire of fires) {
        let crowd = 0;
        for (const other of fires) crowd += Math.max(0, 1 - fire.group.position.distanceTo(other.group.position) / radius);
        fire.crowd = crowd;
    }
}

export class CampFire {
    readonly group = new THREE.Group();
    readonly light: THREE.PointLight;
    /** The seed its particles are scattered from: the same fire every visit. */
    readonly seed: number;
    /** How many fires share its light's ground, itself included (`campFireCrowd`): 1 alone. */
    crowd = 1;
    private readonly glow: THREE.Sprite;
    private readonly clock: CampFireClock = { time: { value: 0 }, px: { value: 600 } };
    private particles: CampFireParticles | null = null;
    private factor: number = CAMP_3D_VFX.fire.timeFactor[CAMP_3D.look.defaultTime];
    private blend: CampTimeBlend = asCampTimeBlend(CAMP_3D.look.defaultTime);
    private alive = true;
    private still = false;
    private disposed = false;

    /** `at`: the fire's base on the ring's logs, world units. */
    constructor(at: THREE.Vector3, seed = 1) {
        const config = CAMP_3D_VFX.fire;
        const k = config.scale;
        this.seed = seed;
        this.group.name = 'camp-3d-fire';
        this.group.position.copy(at);
        this.light = new THREE.PointLight(config.light.colour, config.light.intensity, config.light.distance * k, config.light.decay);
        this.light.position.set(0, config.light.lift * k, 0);
        this.group.add(this.light);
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

    /** Are its particles here (the effects chunk landed and dressed it)? */
    get hasParticles(): boolean {
        return this.particles !== null;
    }

    /** Dress it with the effects chunk's particles, once: they take the fire's state at once. */
    addParticles(chunk: CampFireVfxChunk): void {
        if (this.particles || this.disposed) return;
        const particles = chunk.campFireParticles(this.seed, this.clock);
        this.particles = particles;
        for (const layer of particles.layers) this.group.add(layer);
        particles.setTimeOfDay(this.blend);
        particles.step(this.clock.time.value);
        particles.show(this.alive, this.still);
    }

    /** Everything GTAO's normal pass must not see: the flame's cards, the points and the sprite are not surfaces. */
    get hiddenFromAo(): readonly THREE.Object3D[] {
        return [...(this.particles?.layers ?? []), this.glow];
    }

    /** The draws the fire costs now: the glow, plus each layer it shows (the flame, the embers, the smoke). */
    get drawCalls(): number {
        return 1 + (this.particles?.layers.filter(layer => layer.visible).length ?? 0);
    }

    /** Medium and up: the light and the particles; Low: the glow alone. Returns whether the light count changed. */
    applyGraphics(settings: Pick<GraphicsSettings, 'foliageDensity'>): boolean {
        const alive = campFireAlive(settings);
        const changed = alive !== this.alive;
        this.alive = alive;
        this.light.visible = alive;
        this.particles?.show(this.alive, this.still);
        return changed;
    }

    /** The light, the glow and the smoke by time of day, mixed by the blend. */
    setTimeOfDay(time: CampTimeOfDay | CampTimeBlend): void {
        this.blend = asCampTimeBlend(time);
        this.factor = mixByTime(CAMP_3D_VFX.fire.timeFactor, this.blend);
        this.glow.material.opacity = CAMP_3D_VFX.fire.glow.opacity * Math.min(1, this.factor);
        this.particles?.setTimeOfDay(this.blend);
    }

    /** The point size's scale: the drawing buffer's height over the lens's half-angle, as the slice sizes its points. */
    setViewport(heightPx: number, fovDeg: number): void {
        this.clock.px.value = heightPx / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg / 2)));
    }

    /** One draw: the flicker and the flame's and particles' clock (the smoke's wind too), the rAF seconds and nothing else. Reduced motion holds both. */
    step(seconds: number, reducedMotion: boolean): void {
        if (reducedMotion !== this.still) {
            this.still = reducedMotion;
            this.particles?.show(this.alive, this.still);
        }
        const t = reducedMotion ? 0 : seconds;
        this.clock.time.value = t;
        this.particles?.step(t);
        const fire = CAMP_3D_VFX.fire;
        const flicker = reducedMotion ? 0.9 : 0.82 + 0.1 * Math.sin(13.1 * t) + 0.06 * Math.sin(27.3 * t) + 0.05 * Math.sin(5.3 * t);
        // A crowded fire gives no more than its share of `crowd.cap` night fires.
        const held = Math.min(this.factor, (fire.crowd.cap * fire.timeFactor.night) / this.crowd);
        this.light.intensity = fire.light.intensity * held * flicker;
        this.glow.scale.setScalar(fire.glow.scale * fire.scale * (0.94 + 0.06 * flicker));
    }

    dispose(): void {
        this.disposed = true;
        this.particles?.dispose();
        this.particles = null;
        this.glow.material.map?.dispose();
        this.glow.material.dispose();
        this.light.dispose();
        this.group.removeFromParent();
    }
}

/**
 * The effects chunk for a camp's fires: nothing asked for until a setting
 * lights a fire that stands (`want`), then the chunk once, handed to
 * `landed` to dress every fire standing then; a fire built later is dressed
 * at once from `chunk`. A chunk that fails to arrive is asked for again by
 * the next `want`. With no loader (a spec's props) the fires burn without
 * particles.
 */
export class CampLazyFireVfx {
    private landedChunk: CampFireVfxChunk | null = null;
    private loading: Promise<void> | null = null;
    private disposed = false;

    constructor(
        private readonly load: (() => Promise<CampFireVfxChunk>) | null,
        private readonly landed: (chunk: CampFireVfxChunk) => void,
    ) {}

    /** The chunk once it has landed; null before (or with none asked for). */
    get chunk(): CampFireVfxChunk | null {
        return this.landedChunk;
    }

    /** Settles once the chunk has landed (and dressed the fires) or failed; at once while none was asked for. */
    get ready(): Promise<void> {
        return this.loading ?? Promise.resolve();
    }

    /** A fire stands under `settings`: ask for the chunk if they light it and it is not here or on its way. */
    want(settings: Pick<GraphicsSettings, 'foliageDensity'>): void {
        if (this.landedChunk || this.loading || this.disposed || !this.load || !campFireAlive(settings)) return;
        this.loading = this.load().then(
            chunk => {
                if (this.disposed) return;
                this.landedChunk = chunk;
                this.landed(chunk);
            },
            // No chunk, no particles: the next setting that lights a fire asks again.
            () => {
                this.loading = null;
            },
        );
    }

    dispose(): void {
        this.disposed = true;
    }
}
