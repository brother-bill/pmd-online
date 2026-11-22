import Phaser from 'phaser';
import { DISTRICT_LIGHTING_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';
import { nightLightPresence, presentLights } from '../../../../shared/lib/lighting/light-map';
import type { LightMapRegion, LightSource, Rgb } from '../../../../shared/lib/lighting/light-map';
import { LightMapLayer } from '../../../../shared/lib/lighting/light-map-layer';
import type { LightMapReport } from '../../../../shared/lib/lighting/light-map-layer';
import type { LightingFrame } from '../../../../shared/lib/lighting/lighting.types';
import type { ZoneLampReport, ZoneLamps } from './zone-lamps';
import type { ZoneAmbienceLamp, ZoneAmbienceSpec, ZoneMood, ZonePaintingDimensions } from '../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { zoneLavaLights, zoneLavaRegions, zoneLightLevel, zoneSidecarLights, type ZoneNightLight } from './zone-night-lights';

export { zoneLavaLights, zoneLavaRegions, zoneLightLevel, zoneSidecarLights, type ZoneNightLight } from './zone-night-lights';

/** What a probe reads back (`ZoneScene.nightReport`, `__pmdTestApi`). */
export interface ZoneNightReport {
    readonly mood: ZoneMood;
    /** The map's ambient now, 0xrrggbb: the mood's grade for the hour. */
    readonly ambient: number;
    /** How much of each light the hour lets into the map (`nightLightPresence`). */
    readonly presence: number;
    /** Every light, at the level the map lays it this frame (presence included). */
    readonly lights: readonly { readonly id: string; readonly source: 'light' | 'lava'; readonly level: number }[];
    /** The lava regions held full-bright, by id. */
    readonly lava: readonly string[];
    /** The sidecar's placed lamps (`ZoneLamps`), at their schedule's level; empty before the sidecar or with none. */
    readonly lamps: readonly ZoneLampReport[];
    readonly lightMap: LightMapReport;
}

export interface ZoneNightOptions {
    /** The painting's size: the map covers it, and only it. */
    readonly painting: ZonePaintingDimensions;
    /**
     * The sidecar as parsed this visit (`DistrictAmbience.spec`), or null
     * until it is. Read each frame until it is not: the night stands at once
     * with the mood's ambient, and its lights and lava join when the sidecar
     * arrives.
     */
    spec(): ZoneAmbienceSpec | null;
    /** The zone's mood now (`zoneMoodFor` over the row and the sidecar). */
    mood(): ZoneMood;
    /** The zone's light now (`ZoneScene.outdoorLightingFrame`): the mood's ambient as its tint, the town's dusk. */
    frame(): LightingFrame;
    /** The player's "Always daytime": the day ambient and no lights. */
    alwaysDaytime(): boolean;
    /** Reduced motion: every light steady. */
    reducedMotion(): boolean;
    /**
     * Stand the sidecar's `lamps` up (`ZoneLamps`: the props, their
     * colliders, their schedule), once, when the sidecar arrives with any.
     * The night owns what this returns: it steps it, lays its lights in the
     * map and destroys it with itself. Absent: the lamps are not drawn.
     */
    mountLamps?(lamps: readonly ZoneAmbienceLamp[]): ZoneLamps;
}

/**
 * A Friend Area's night (parent #4613): the square v5 model
 * (`square-v5-night.ts`) on a zone's painting.
 *
 * One `LightMapLayer` the size of the painting at
 * `DISTRICT_LIGHTING_DEPTHS.lightMap`, MULTIPLY over everything the world
 * draws. Its ambient is the area's mood grade for the hour (the frame's
 * tint, `zoneMoodAmbientAt`), so the night reads as night: a dark, hued
 * ambient, not the darkened, faded copy of the painting the town tint gave
 * it. Its lights are the sidecar's `lights` and one glow per `lava` region,
 * let in by the evening (`presentLights`), and each placed lamp's head and
 * pool (`ZoneLamps`, at its `LampSchedule` level). The lava outlines themselves are
 * held full-bright, so lava keeps its own colour at night.
 *
 * Known and accepted: the map is drawn over the actors too, so a walker
 * standing in front of lava is held full-bright with it rather than
 * silhouetted against it. The map has no depth per pixel to tell the two
 * apart; the glow around the lava lights them anyway.
 */
export class ZoneNight {
    private lightMap: LightMapLayer;
    private lights: readonly ZoneNightLight[] = [];
    private lava: readonly string[] = [];
    private lamps?: ZoneLamps;
    private present: readonly LightSource[] = [];
    private ambient = 0xffffff;
    private presence = 0;
    private specRead = false;
    private dead = false;
    private readonly tick = (time: number): void => this.update(time);

    constructor(private readonly scene: Phaser.Scene, private readonly opts: ZoneNightOptions) {
        this.lightMap = this.buildMap([]);
        scene.events.on(Phaser.Scenes.Events.UPDATE, this.tick);
        scene.events.once(Phaser.Scenes.Events.SHUTDOWN, this.destroy);
        scene.events.once(Phaser.Scenes.Events.DESTROY, this.destroy);
        this.update(scene.time?.now ?? 0);
    }

    private buildMap(fullBright: readonly LightMapRegion[]): LightMapLayer {
        return new LightMapLayer(this.scene, {
            width: this.opts.painting.width,
            height: this.opts.painting.height,
            depth: DISTRICT_LIGHTING_DEPTHS.lightMap,
            fullBright,
        });
    }

    /** The sidecar arrived: its lights, and the map again with its lava cut in. */
    private readSpec(): void {
        if (this.specRead) return;
        const spec = this.opts.spec();
        if (!spec) return;
        this.specRead = true;
        const lava = spec.lava ?? [];
        this.lights = [...zoneSidecarLights(spec.lights ?? []), ...zoneLavaLights(lava)];
        this.lava = lava.map(region => region.id);
        if (spec.lamps?.length && this.opts.mountLamps) this.lamps = this.opts.mountLamps(spec.lamps);
        if (lava.length > 0) {
            this.lightMap.destroy();
            this.lightMap = this.buildMap(zoneLavaRegions(lava));
        }
    }

    private update(time: number): void {
        if (this.dead) return;
        this.readSpec();
        const frame = this.opts.frame();
        const day = this.opts.alwaysDaytime();
        const reduced = this.opts.reducedMotion();
        this.ambient = day ? 0xffffff : frame.tint & 0xffffff;
        this.presence = day ? 0 : nightLightPresence(frame.duskMix);
        // The lamps keep their schedule under "Always daytime" too: out, as by day.
        this.lamps?.update(day ? 0 : frame.duskMix, time, reduced);
        // The sidecar's lights first (the report reads them by index), then each lamp's head and pool.
        this.present = day ? [] : presentLights([
            ...this.lights.map(light => ({
                id: light.id, x: light.x, y: light.y, radius: light.radius, colour: light.colour,
                strength: light.strength, level: zoneLightLevel(light, time, reduced),
            })),
            ...(this.lamps?.lights() ?? []),
        ], frame.duskMix);
        this.lightMap.update(this.ambient, this.present, time);
    }

    /** What the light map holds at painting `x, y` now. */
    sample(x: number, y: number): Rgb {
        return this.lightMap.sample(x, y);
    }

    /** What went wrong standing the lamps up (a sheet the manifest lacks, an atlas that would not load). */
    lampIssues(): string[] {
        return this.lamps?.issues() ?? [];
    }

    report(): ZoneNightReport {
        return {
            mood: this.opts.mood(),
            ambient: this.ambient,
            presence: this.presence,
            lights: this.lights.map((light, index) => ({
                id: light.id, source: light.source, level: this.present[index]?.level ?? 0,
            })),
            lava: [...this.lava],
            lamps: this.lamps?.report() ?? [],
            lightMap: this.lightMap.report(),
        };
    }

    readonly destroy = (): void => {
        if (this.dead) return;
        this.dead = true;
        this.scene.events.off(Phaser.Scenes.Events.UPDATE, this.tick);
        this.scene.events.off(Phaser.Scenes.Events.SHUTDOWN, this.destroy);
        this.scene.events.off(Phaser.Scenes.Events.DESTROY, this.destroy);
        this.lamps?.destroy();
        this.lamps = undefined;
        this.lightMap.destroy();
    };
}
