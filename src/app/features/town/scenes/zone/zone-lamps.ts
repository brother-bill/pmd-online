import type Phaser from 'phaser';
import { BALANCE } from '../../../../shared/config/balance.config';
import { districtPropDepth } from '../../../../core/scenes/district-kit/district-plumbing';
import { registerDistrictArt } from '../../../../core/scenes/district-kit/district-lighting';
import type { ColliderSpec, MapPoint, MapRect } from '../../../../core/scenes/district-kit/district-map';
import type { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';
import { stillFrameName } from '../../../dungeon/lib/sheets/animated-prop';
import { LampSchedule } from '../../../../shared/lib/lighting/lamp-lights';
import type { LampLightState } from '../../../../shared/lib/lighting/lamp-lights';
import type { LightSource } from '../../../../shared/lib/lighting/light-map';
import type { LightingRegistration } from '../../../../shared/lib/lighting/lighting.types';
import type { ZoneAmbienceLamp } from '../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { objectSheetFor } from '../district/district-props';

/**
 * A Friend Area's placed lamps (parent #4613, item 2: "placed
 * lamps/lanterns/campfires where an area has none"): each sidecar `lamps`
 * row stood up on the painting as a prop, lit at dusk, and handed to the
 * zone's night as two lights in its map.
 *
 * - **The prop** is real `objects/` art, never a placeholder: the row's
 *   `sheet` resolved through the objects manifest (`objectSheetFor`, so
 *   `Campfire` finds `Campfire.Flip`), drawn with its bottom edge on the
 *   row's foot and y-sorted by that foot like every other prop
 *   (`districtPropDepth`). Every lamp art the manifest carries is one frame;
 *   the flicker is in the light.
 * - **A sheet the manifest does not have mounts nothing**: no sprite, no
 *   collider, no light (a glow on bare grass is a bug), and one issue in
 *   `issues()`, which the scene's ambience diagnostics carry. A sheet the
 *   manifest has but whose atlas will not load is the same, once the load
 *   gives up: its collider comes down with it.
 * - **The collider**: a foot on walkable ground (inside none of the map's
 *   colliders) gets a footprint round it (`BALANCE.zoneNight.lamps.footprint`),
 *   stood up BEFORE the art loads, as a point of interest's is, so the
 *   walker can never stand where the post then lands. A foot already on an
 *   obstacle (a lamp on a wall, a campfire on a rock shelf) adds nothing:
 *   the map already stops the walker there. Decided here rather than in
 *   the sidecar: the sidecar is authored outside this repo, and a lamp an
 *   author put on open grass must still be solid.
 * - **The light**: one `LampSchedule` on `BALANCE.lampLights`, the square's
 *   own (each lamp comes on at its seeded moment of the evening, one soft
 *   rise, a slow flame drift, out by day, steady under reduced motion).
 *   `lights()` answers each mounted lamp's head (at the flame) and pool (on
 *   the ground round its foot) at the schedule's level and reach, which the
 *   night lets in by the evening (`presentLights`).
 *
 * Phaser-free at run time (types only), so a spec drives it on a fake scene.
 */

/** What the lamps need from the scene. */
export interface ZoneLampsHost {
    readonly loader: Pick<SheetLoaderService, 'exists' | 'get' | 'ensureLoaded' | 'textureKey'>;
    /** The map's effective colliders: a foot inside one is not on walkable ground. */
    colliders(): readonly ColliderSpec[];
    /** Make `rect` solid on the obstacle group; returns its collider to take down, or undefined with none. */
    addSolid(rect: MapRect): { destroy(): void } | undefined;
    /** False once the visit these lamps belong to has ended. */
    alive(): boolean;
}

/** What a probe reads back, one row a lamp. */
export interface ZoneLampReport {
    readonly id: string;
    readonly sheet: string;
    /** `loading` until its art is drawn, `missing` when it never will be. */
    readonly state: 'loading' | 'mounted' | 'missing';
    /** Whether it stood a footprint (the foot was on walkable ground). */
    readonly solid: boolean;
    readonly lit: boolean;
    readonly level: number;
    readonly reach: number;
    readonly depth?: number;
}

interface MountedLamp {
    readonly def: ZoneAmbienceLamp;
    /** The manifest key, or null when the manifest has none. */
    readonly sheet: string | null;
    state: 'loading' | 'mounted' | 'missing';
    collider?: { destroy(): void };
    sprite?: Phaser.GameObjects.Sprite;
    lighting?: LightingRegistration;
}

const hexColour = (colour: string): number => Number.parseInt(colour.slice(1), 16) & 0xffffff;

/** Whether `point` is inside any of `colliders` (edges included). */
export function colliderCovers(point: MapPoint, colliders: readonly ColliderSpec[]): boolean {
    return colliders.some(c => c.kind === 'rect'
        ? point.x >= c.x && point.x <= c.x + c.w && point.y >= c.y && point.y <= c.y + c.h
        : Math.hypot(point.x - c.cx, point.y - c.cy) <= c.r);
}

/** A lamp's footprint: centred on its foot, its width a share of the art's (`frameWidth`), clamped. */
export function zoneLampFootprint(lamp: Pick<ZoneAmbienceLamp, 'x' | 'y'>, frameWidth: number): MapRect {
    const { widthShare, minWidth, maxWidth, height } = BALANCE.zoneNight.lamps.footprint;
    const w = Math.min(maxWidth, Math.max(minWidth, Math.round(frameWidth * widthShare)));
    return { x: lamp.x - w / 2, y: lamp.y - height / 2, w, h: height };
}

/** A lamp's two lights in the map at a level and a reach: its head at the flame, its pool round its foot. */
export function zoneLampLights(lamp: ZoneAmbienceLamp, level: number, reach = 1): LightSource[] {
    const tuning = BALANCE.zoneNight.lamps;
    const colour = hexColour(lamp.color);
    const poolRadius = lamp.radius * tuning.pool.radiusScale;
    return [
        {
            id: `lamp:${lamp.id}`, x: lamp.x + lamp.lightOffset.x, y: lamp.y + lamp.lightOffset.y,
            radius: lamp.radius * reach, baseRadius: lamp.radius, colour, level, strength: tuning.headStrength,
        },
        {
            id: `lamp:${lamp.id}:pool`, x: lamp.x, y: lamp.y,
            radius: poolRadius * reach, baseRadius: poolRadius, colour, level, strength: tuning.pool.strength,
        },
    ];
}

export class ZoneLamps {
    private readonly lamps: MountedLamp[];
    private readonly schedule: LampSchedule;
    private readonly issueList: string[] = [];
    private states: readonly LampLightState[] = [];
    private dead = false;
    /** Settles once every lamp's art is drawn or given up on. */
    readonly ready: Promise<void>;

    constructor(private readonly scene: Phaser.Scene, defs: readonly ZoneAmbienceLamp[], private readonly host: ZoneLampsHost) {
        const colliders = host.colliders();
        this.lamps = defs.map(def => {
            const sheet = objectSheetFor(host.loader, def.sheet);
            const entry = sheet ? host.loader.get('objects', sheet) : undefined;
            if (!sheet || !entry) {
                this.issueList.push(`Lamp sheet missing from the objects manifest: ${def.sheet} (${def.id})`);
                return { def, sheet: null, state: 'missing' as const };
            }
            const walkable = !colliderCovers(def, colliders);
            const collider = walkable ? host.addSolid(zoneLampFootprint(def, entry.frame_width)) : undefined;
            return { def, sheet, state: 'loading' as const, ...(collider ? { collider } : {}) };
        });
        // Every row has a schedule row, mounted or not, so a lamp's moment of
        // the evening is its id's alone and not its neighbors' fate.
        this.schedule = new LampSchedule(defs);
        // Its owner (the zone's night) lets it go first; this is the floor
        // under that, as `LampLightLayer`'s is.
        scene.events.once('shutdown', this.destroy);
        scene.events.once('destroy', this.destroy);
        this.ready = this.mountArt();
    }

    /** One load per sheet, then each lamp drawn on its foot. */
    private async mountArt(): Promise<void> {
        const bySheet = new Map<string, MountedLamp[]>();
        for (const lamp of this.lamps) {
            if (!lamp.sheet) continue;
            const bucket = bySheet.get(lamp.sheet);
            if (bucket) bucket.push(lamp);
            else bySheet.set(lamp.sheet, [lamp]);
        }
        for (const [sheet, lamps] of bySheet) {
            let loaded = false;
            try { loaded = await this.host.loader.ensureLoaded(this.scene, 'objects', sheet, 1, 0); }
            catch { loaded = false; }
            if (this.dead) return;
            if (!this.host.alive()) { this.destroy(); return; }
            const texture = this.host.loader.textureKey('objects', sheet);
            if (!loaded || !this.scene.textures.exists(texture)) {
                this.issueList.push(`Lamp sheet unavailable: ${sheet}`);
                for (const lamp of lamps) {
                    lamp.state = 'missing';
                    lamp.collider?.destroy();
                    lamp.collider = undefined;
                }
                continue;
            }
            for (const lamp of lamps) {
                const sprite = this.scene.add.sprite(Math.round(lamp.def.x), Math.round(lamp.def.y), texture, stillFrameName(sheet))
                    .setOrigin(0.5, 1)
                    .setDepth(districtPropDepth(lamp.def.y))
                    .setName(`zone-lamp:${lamp.def.id}`);
                lamp.sprite = sprite;
                lamp.lighting = registerDistrictArt(this.scene, { sprite, kind: 'actor' });
                lamp.state = 'mounted';
            }
        }
    }

    /** Step the schedule: the town's dusk now (0 under "Always daytime"), scene time, reduced motion. */
    update(duskMix: number, timeMs: number, reducedMotion: boolean): void {
        if (this.dead) return;
        this.states = this.schedule.update(duskMix, timeMs, reducedMotion);
    }

    /** Each drawn lamp's head and pool, at this frame's level and reach (before the evening's presence). */
    lights(): LightSource[] {
        if (this.dead) return [];
        return this.lamps.flatMap((lamp, index) => lamp.state === 'mounted'
            ? zoneLampLights(lamp.def, this.states[index]?.level ?? 0, this.states[index]?.reach ?? 1)
            : []);
    }

    /** What went wrong mounting them, copied: a missing sheet, an atlas that would not load. */
    issues(): string[] {
        return [...this.issueList];
    }

    report(): ZoneLampReport[] {
        return this.lamps.map((lamp, index) => ({
            id: lamp.def.id,
            sheet: lamp.sheet ?? lamp.def.sheet,
            state: lamp.state,
            solid: lamp.collider !== undefined,
            lit: this.states[index]?.lit ?? false,
            level: this.states[index]?.level ?? 0,
            reach: this.states[index]?.reach ?? 1,
            ...(lamp.sprite ? { depth: lamp.sprite.depth } : {}),
        }));
    }

    /** Idempotent: every sprite, lighting registration and collider these lamps stood up. */
    readonly destroy = (): void => {
        if (this.dead) return;
        this.dead = true;
        this.scene.events.off('shutdown', this.destroy);
        this.scene.events.off('destroy', this.destroy);
        for (const lamp of this.lamps) {
            lamp.lighting?.destroy();
            lamp.sprite?.destroy();
            lamp.collider?.destroy();
            lamp.lighting = undefined;
            lamp.sprite = undefined;
            lamp.collider = undefined;
        }
    };
}
