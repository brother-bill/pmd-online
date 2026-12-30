import Phaser from 'phaser';
import { DISTRICT_DEPTHS, DISTRICT_LIGHTING_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';
import { BALANCE } from '../../../../shared/config/balance.config';
import { LampLightLayer } from '../../../../shared/lib/lighting/lamp-light-layer';
import { lightMapAmbient, nightGlowPresence, presentLights, type LightSource, type Rgb } from '../../../../shared/lib/lighting/light-map';
import { LightMapLayer } from '../../../../shared/lib/lighting/light-map-layer';
import type { LightingFrame } from '../../../../shared/lib/lighting/lighting.types';
import type { LanternFlame } from '../../../story/scenes/story-lanterns';
import { LANDING_ART } from './landing-art';
import { LANTERN_WALL_POOL_LIGHT } from './landing-lantern-wall';
import { LANDING_LAMPS, LANDING_SPRING_LIGHT, LANDING_STREAK_LAMPS, type LandingLamp } from './landing-lights';
import { SEA_RECT } from './landing-water';

export interface LandingNightOptions {
    /** The map's own size, world px. */
    readonly width: number;
    readonly height: number;
    /** The town's light now: the hour the square is lit by too. */
    frame(): LightingFrame;
    reducedMotion(): boolean;
}

/** What gives light, read each frame at its own level; the evening lets it in. */
export type LandingLightFeed = () => readonly LightSource[];

/** How far past the map the night reaches: a tall phone shows the painting's mirrored margin (`district-letterbox.ts`). */
const MARGIN_REACH = 4096;

/** The lamps as lights in the map at their schedule's level and reach: a wide pool on the ground and a small head round the flame. */
export function landingLampLights(lamps: readonly LandingLamp[], levels: readonly number[], reaches: readonly number[]): LightSource[] {
    const tuning = BALANCE.landingNight;
    const lay = (part: 'pool' | 'head', lamp: LandingLamp, index: number): LightSource => {
        const { colour, dy, radius, strength } = (lamp.kind === 'stone' ? tuning.lantern : tuning.lamp)[part];
        return {
            id: `${lamp.light.id}:${part}`,
            x: lamp.light.light.x,
            y: lamp.light.light.y + dy,
            radius: radius * (reaches[index] ?? 1),
            baseRadius: radius,
            colour,
            level: levels[index] ?? 0,
            strength,
            soft: true,
        };
    };
    return (['pool', 'head'] as const).flatMap(part => lamps.map((lamp, index) => lay(part, lamp, index)));
}

/** The festival's lanterns as lights in the map: each where it floats, as strong as its flame. The one light that lies on the sea itself. */
export function floatingLanternLights(flames: readonly LanternFlame[]): LightSource[] {
    const { brightRadius, colour, paper, radius, strength } = BALANCE.landingNight.floating;
    return flames.flatMap(({ x, y, level, bright }, index): LightSource[] => [
        { id: `floating:${index}`, x, y, radius: bright ? brightRadius : radius, colour, level, strength, overWater: true },
        { id: `floating:${index}:paper`, x, y, radius: paper.radius, colour: paper.colour, level, strength: paper.strength, overWater: true },
    ]);
}

/**
 * The Landing's night: the square's own (`SquareV5Night`), on this map.
 *
 * One light map lies over everything the map draws. Its dark is the hour's
 * (`lightMapAmbient`), so the Landing and the square look alike at the same
 * minute, and dusk and dawn pass over both the same way. Into it go the
 * lamps (`LANDING_LAMPS`, on the square's `LampLightLayer`), the spring, and
 * whatever else gives light while it is there (`feed`: the lantern wall, the
 * festival's lanterns). So the walkers, the palms, the flowers and the boards
 * are lit by what is near them, and nothing is darkened twice: the map's
 * lighting profile leaves the night to this.
 *
 * The sea is not lit by a lamp the way sand is: it only mirrors it. So the
 * open water keeps the hour's dark, and what shines on it is `LandingWater`'s,
 * from the levels `onWater` hands it.
 *
 * On a tall phone the painting ends before the screen does, and its mirrored
 * margin takes the same dark.
 */
export class LandingNight {
    private readonly lightMap: LightMapLayer;
    private readonly lampLayer: LampLightLayer;
    private readonly margins: Phaser.GameObjects.Rectangle[];
    private readonly feeds = new Set<LandingLightFeed>();
    private wallLevel = 0;
    private dead = false;
    private readonly tick = (time: number): void => this.update(time);

    constructor(private readonly scene: Phaser.Scene, private readonly opts: LandingNightOptions) {
        const { width, height } = opts;
        this.lampLayer = new LampLightLayer(scene, {
            lamps: LANDING_LAMPS.map(lamp => lamp.light),
            depths: { pool: DISTRICT_LIGHTING_DEPTHS.groundLight, head: DISTRICT_DEPTHS.above - 0.25 },
            duskMix: () => opts.frame().duskMix,
            reducedMotion: () => opts.reducedMotion(),
            presence: () => nightGlowPresence(opts.frame().duskMix),
            // The light map lights the ground, and whoever stands on it.
            pool: false,
            smooth: true,
        });
        this.lightMap = new LightMapLayer(scene, {
            width, height, depth: DISTRICT_LIGHTING_DEPTHS.lightMap,
            shade: { texture: LANDING_ART.seaMask.key, x: SEA_RECT.x, y: SEA_RECT.y },
        });
        const reach = MARGIN_REACH;
        this.margins = [
            [-reach, -reach, width + reach * 2, reach],
            [-reach, height, width + reach * 2, reach],
            [-reach, 0, reach, height],
            [width, 0, reach, height],
        ].map(([x, y, w, h]) => scene.add.rectangle(x, y, w, h, 0xffffff, 1)
            .setOrigin(0, 0).setDepth(DISTRICT_LIGHTING_DEPTHS.lightMap).setName('light-map:margin')
            .setBlendMode(Phaser.BlendModes.MULTIPLY).setVisible(false));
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
        const levels = this.lampLayer.levels();
        const ambient = lightMapAmbient(frame);
        const fed = [...this.feeds].flatMap(source => source());
        this.wallLevel = fed.find(light => light.id === LANTERN_WALL_POOL_LIGHT)?.level ?? 0;
        const { colour, dy, radius, strength } = BALANCE.landingNight.spring;
        this.lightMap.update(ambient, presentLights([
            { id: 'landing-spring', x: LANDING_SPRING_LIGHT.x, y: LANDING_SPRING_LIGHT.y + dy, radius, colour, strength, level: 1, soft: true },
            ...landingLampLights(LANDING_LAMPS, levels, this.lampLayer.reaches()),
            ...fed,
        ], frame.duskMix), time);
        for (const margin of this.margins) margin.setVisible(ambient !== 0xffffff).setFillStyle(ambient, 1);
    }

    /** What shines on the sea now: each street lamp's light and then the lantern wall's, the moon's, how dark it is, and the hour's ambient. */
    onWater(): { lamps: readonly number[]; moon: number; dark: number; ambient: number } {
        const frame = this.opts.frame();
        const { duskMix, nightStrength } = frame;
        const shown = nightGlowPresence(duskMix);
        const levels = this.lampLayer.levels();
        return {
            lamps: [...LANDING_STREAK_LAMPS.map(lamp => (levels[LANDING_LAMPS.indexOf(lamp)] ?? 0) * shown), this.wallLevel * shown],
            moon: nightStrength,
            dark: nightStrength,
            ambient: lightMapAmbient(frame),
        };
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
        for (const margin of this.margins) margin.destroy();
    };
}
