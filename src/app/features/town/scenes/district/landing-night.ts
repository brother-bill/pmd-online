import Phaser from 'phaser';
import type { MapRect } from '../../../../core/scenes/district-kit/district-map';
import { DISTRICT_DEPTHS, DISTRICT_LIGHTING_DEPTHS, districtPropDepth } from '../../../../core/scenes/district-kit/district-plumbing';
import { BALANCE } from '../../../../shared/config/balance.config';
import { LampLightLayer } from '../../../../shared/lib/lighting/lamp-light-layer';
import { lightMapAmbient, nightGlowPresence, presentLights, type LightSource, type Rgb } from '../../../../shared/lib/lighting/light-map';
import { LightMapLayer } from '../../../../shared/lib/lighting/light-map-layer';
import type { LightingFrame } from '../../../../shared/lib/lighting/lighting.types';
import { BLEND_ADD, type LanternFlame } from '../../../story/scenes/story-lanterns';
import { lanternGlowTexture } from '../../../story/scenes/story-lantern-art';
import { LANDING_LAMP_LAYOUTS, LANDING_LIGHTS, LANDING_SHINE_DEPTH, landingLampSolids, type LandingLampLayout, type LandingMoonlight } from './landing-lights';

export interface LandingNightOptions {
    /** The map's own size, world px. */
    readonly width: number;
    readonly height: number;
    /** The town's light now: the hour the square is lit by too. */
    frame(): LightingFrame;
    reducedMotion(): boolean;
    addSolid(rect: MapRect): unknown;
}

/** What gives light, read each frame at its own level; the evening lets it in. */
export type LandingLightFeed = () => readonly LightSource[];

/** How far past the map the night reaches: a tall phone shows the painting's mirrored margin (`district-letterbox.ts`). */
const MARGIN_REACH = 4096;

interface Shine {
    /** Its lamp's place in the lamp layer. */
    readonly lamp: number;
    readonly image: Phaser.GameObjects.Image;
}

/** The lamps as lights in the map, a wide pool and a small head each, at their schedule's level and reach. */
export function landingLampLights(lamps: readonly LandingLampLayout[], levels: readonly number[], reaches: readonly number[]): LightSource[] {
    const { lamp: tuning } = BALANCE.landingNight;
    return (['pool', 'head'] as const).flatMap(part => {
        const { colour, dy, radius, strength } = tuning[part];
        return lamps.map(({ spot, light }, index) => ({
            id: `${spot.id}:${part}`,
            x: light.light.x,
            y: light.light.y + dy,
            radius: radius * (reaches[index] ?? 1),
            baseRadius: radius,
            colour,
            level: levels[index] ?? 0,
            strength,
        }));
    });
}

/**
 * The moon on the sea. It rises with the night itself (`nightStrength`: none
 * at dusk), and each pool swells and sinks slowly on a beat of its own, as
 * the waves pass through it; held still under reduced motion.
 */
export function landingMoonLights(pools: readonly LandingMoonlight[], nightStrength: number, timeMs: number, still: boolean): LightSource[] {
    const { colour, strength, swell, swellMs } = BALANCE.landingNight.moonlight;
    return pools.map(({ id, x, y, radius, share }, index) => ({
        id, x, y, radius, colour,
        level: nightStrength * (still ? 1 : 1 - swell / 2 + (swell / 2) * Math.sin((timeMs / swellMs + index * 0.31) * Math.PI * 2)),
        strength: strength * share,
    }));
}

/** The festival's lanterns as lights in the map: each where it floats, as strong as its flame. */
export function floatingLanternLights(flames: readonly LanternFlame[]): LightSource[] {
    const { brightRadius, colour, radius, strength } = BALANCE.landingNight.floating;
    return flames.map(({ x, y, level, bright }, index) => ({
        id: `floating:${index}`, x, y, radius: bright ? brightRadius : radius, colour, level, strength,
    }));
}

/**
 * The Landing's night: the square's own (`SquareV5Night`), on this map.
 *
 * One light map lies over everything the map draws. Its dark is the hour's
 * (`lightMapAmbient`), so the Landing and the square look alike at the same
 * minute, and dusk and dawn pass over both the same way. Into it go the
 * lamps (`LANDING_LIGHTS`, on the square's `LampLightLayer`), the moon on the
 * sea, and whatever else gives light while it is there (`feed`: the lantern
 * wall, the festival's lanterns). So the walkers, the palms, the flowers, the
 * boards and the water are lit by what is near them, and nothing is
 * darkened twice: the map's lighting profile leaves the night to this.
 *
 * On a tall phone the painting ends before the screen does, and its mirrored
 * margin takes the same dark. The table keeps every light off the map's
 * edge, so there is no seam.
 */
export class LandingNight {
    private readonly lightMap: LightMapLayer;
    private readonly lampLayer: LampLightLayer;
    private readonly lamps: readonly LandingLampLayout[];
    private readonly drawn: Phaser.GameObjects.Image[] = [];
    private readonly shines: Shine[] = [];
    private readonly margins: Phaser.GameObjects.Rectangle[];
    private readonly feeds = new Set<LandingLightFeed>();
    private dead = false;
    private readonly tick = (time: number): void => this.update(time);

    constructor(private readonly scene: Phaser.Scene, private readonly opts: LandingNightOptions) {
        const { width, height } = opts;
        // A post whose sheet failed is left out with its light and its foot.
        this.lamps = LANDING_LAMP_LAYOUTS.filter(lamp => scene.textures.exists(lamp.sheet.key));
        for (const lamp of this.lamps) {
            this.drawn.push(scene.add.image(lamp.image.x, lamp.image.y, lamp.sheet.key)
                .setOrigin(0, 0).setDepth(districtPropDepth(lamp.spot.y)).setName(`lamp:${lamp.spot.id}`));
        }
        for (const rect of landingLampSolids(this.lamps)) opts.addSolid(rect);
        this.lampLayer = new LampLightLayer(scene, {
            lamps: this.lamps.map(lamp => lamp.light),
            depths: { pool: DISTRICT_LIGHTING_DEPTHS.groundLight, head: DISTRICT_DEPTHS.above - 0.25 },
            duskMix: () => opts.frame().duskMix,
            reducedMotion: () => opts.reducedMotion(),
            presence: () => nightGlowPresence(opts.frame().duskMix),
            // The light map lights the ground, and whoever stands on it.
            pool: false,
            smooth: true,
        });
        this.lightMap = new LightMapLayer(scene, { width, height, depth: DISTRICT_LIGHTING_DEPTHS.lightMap });
        const reach = MARGIN_REACH;
        this.margins = [
            [-reach, -reach, width + reach * 2, reach],
            [-reach, height, width + reach * 2, reach],
            [-reach, 0, reach, height],
            [width, 0, reach, height],
        ].map(([x, y, w, h]) => scene.add.rectangle(x, y, w, h, 0xffffff, 1)
            .setOrigin(0, 0).setDepth(DISTRICT_LIGHTING_DEPTHS.lightMap).setName('light-map:margin')
            .setBlendMode(Phaser.BlendModes.MULTIPLY).setVisible(false));
        const glow = lanternGlowTexture(scene);
        const { shine } = BALANCE.landingNight;
        this.lamps.forEach((lamp, index) => {
            if (!glow || lamp.spot.shineY === undefined) return;
            const image = scene.add.image(lamp.light.light.x, lamp.spot.shineY + shine.height / 2, glow)
                .setDisplaySize(shine.width, shine.height).setTint(shine.colour).setBlendMode(BLEND_ADD).setDepth(LANDING_SHINE_DEPTH).setAlpha(0);
            this.drawn.push(image);
            this.shines.push({ lamp: index, image });
        });
        scene.events.on(Phaser.Scenes.Events.UPDATE, this.tick);
        scene.events.once(Phaser.Scenes.Events.SHUTDOWN, this.destroy);
        scene.events.once(Phaser.Scenes.Events.DESTROY, this.destroy);
        this.update(scene.time?.now ?? 0);
    }

    /** Lay these lights in the map too, until the answer is called. */
    feed(source: LandingLightFeed): () => void {
        this.feeds.add(source);
        return () => void this.feeds.delete(source);
    }

    private update(time: number): void {
        if (this.dead) return;
        const frame = this.opts.frame();
        const still = this.opts.reducedMotion();
        const levels = this.lampLayer.levels();
        const ambient = lightMapAmbient(frame);
        this.lightMap.update(ambient, [
            // Under the lamps: warm light over the moon's, never the other way round.
            ...landingMoonLights(LANDING_LIGHTS.moonlight, frame.nightStrength, time, still),
            ...presentLights([
                ...landingLampLights(this.lamps, levels, this.lampLayer.reaches()),
                ...[...this.feeds].flatMap(source => source()),
            ], frame.duskMix),
        ], time);
        for (const margin of this.margins) margin.setVisible(ambient !== 0xffffff).setFillStyle(ambient, 1);
        const { alpha, ripple, rippleMs } = BALANCE.landingNight.shine;
        const shown = nightGlowPresence(frame.duskMix);
        for (const { lamp, image } of this.shines) {
            const wave = still ? 1 : 1 + ripple * Math.sin((time / rippleMs + lamp * 0.37) * Math.PI * 2);
            image.setAlpha(Math.min(1, (levels[lamp] ?? 0) * shown * alpha * wave));
        }
    }

    /** What the light map holds at world `x, y` now. */
    sample(x: number, y: number): Rgb {
        return this.lightMap.sample(x, y);
    }

    readonly destroy = (): void => {
        if (this.dead) return;
        this.dead = true;
        this.scene.events.off(Phaser.Scenes.Events.UPDATE, this.tick);
        this.scene.events.off(Phaser.Scenes.Events.SHUTDOWN, this.destroy);
        this.scene.events.off(Phaser.Scenes.Events.DESTROY, this.destroy);
        this.feeds.clear();
        this.lampLayer.destroy();
        this.lightMap.destroy();
        for (const object of [...this.drawn, ...this.margins]) object.destroy();
    };
}
