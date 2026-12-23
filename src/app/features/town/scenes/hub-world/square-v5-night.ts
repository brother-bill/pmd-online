import Phaser from 'phaser';
import { BALANCE } from '../../../../shared/config/balance.config';
import { SceneLoadCancelled, SceneLoadVisit } from '../../../../core/scenes/base/scene-load-visit';
import { LampSchedule } from '../../../../shared/lib/lighting/lamp-lights';
import { lightMapAmbient, nightGlowPresence, nightLightPresence, presentLights } from '../../../../shared/lib/lighting/light-map';
import type { LightSource, Rgb } from '../../../../shared/lib/lighting/light-map';
import type { SheetSource } from '../../lib/ambient/plant-sway-layer';
import { LightMapLayer } from '../../../../shared/lib/lighting/light-map-layer';
import type { LightMapReport } from '../../../../shared/lib/lighting/light-map-layer';
import type { LightingFrame } from '../../../../shared/lib/lighting/lighting.types';
import type { SquareV5Contract, SquareV5Window } from './square-v5-contract';
import { SQUARE_V5_LIGHT_MAP_DEPTH, v5LampLights, v5WindowDepth, v5WindowLights, v5WindowOwner } from './square-v5-layout';
import { v5GuildGlowLight, v5LampRadius, v5LanternLights, v5SpillLights } from './square-v5-station-lights';
import type { SquareV5GuildGlow, SquareV5Lantern, SquareV5Spill } from './square-v5-station-lights';

export interface SquareV5NightOptions {
    readonly contract: SquareV5Contract;
    url(path: string): string;
    /** A sheet already loaded (the square's atlas), or null to load it on its own from `url`. */
    source?(sheet: string): SheetSource | null;
    readonly keyPrefix: string;
    /** The objects' sheet sizes, to find the building a window is cut from. */
    readonly objectSizes: ReadonlyMap<string, { width: number; height: number }>;
    /**
     * The lamps' levels this frame (`LampLightLayer.levels`): the contract's
     * lamps in contract order, then `lanterns` in theirs.
     */
    lampLevels(): readonly number[];
    /** The lamps' reach this frame (`LampLightLayer.reaches`), in `lampLevels`' order: their pools breathe with them. */
    lampReaches?(): readonly number[];
    /** The station lanterns hung this visit (`v5Lanterns`), scheduled after the contract's lamps. */
    readonly lanterns?: readonly SquareV5Lantern[];
    /** Their spills (`v5Spills`). */
    readonly spills?: readonly SquareV5Spill[];
    /** Ampharos's tail now (`SquareGuildLight.light`), or null while nobody carries it. */
    guildGlow?(): SquareV5GuildGlow | null;
    /** Lights the scene stands up itself (the lantern wall's), at their level now. */
    sceneLights?(): readonly LightSource[];
    /** The town's light now (`outdoorLightingFrame`): its dusk and its tint. */
    frame(): LightingFrame;
    reducedMotion(): boolean;
    current(): boolean;
}

/** What a probe reads back (`__pmdTestApi.squareV5`). */
export interface SquareV5NightReport {
    readonly lightMap: LightMapReport;
    readonly windows: readonly { id: string; building: string; lit: boolean; level: number; alpha: number; depth: number }[];
    readonly lamps: readonly { id: string; level: number; reach: number }[];
    /** The station lanterns (`square-v5-station-lights.ts`), at their schedule's level. */
    readonly lanterns: readonly { id: string; station: string; level: number }[];
    /** How much of each light the hour lets into the map (`nightLightPresence`). */
    readonly presence: number;
    /** Whether Ampharos's tail is in the map this frame. */
    readonly guildGlow: boolean;
}

interface MountedWindow {
    readonly def: SquareV5Window;
    /** Its row in the contract (and the schedule). */
    readonly index: number;
    readonly sprite: Phaser.GameObjects.Image;
    level: number;
    lit: boolean;
}

const windowKey = (prefix: string, def: SquareV5Window) => `${prefix}:window:${def.id}`;

/**
 * v5's night: the lit windows and the light map, one update a frame.
 *
 * The windows are the shipped square's lit openings, kept (`SQUARE_LIGHTING`'s
 * window seeds glow on 5327.png from the town's emission at dusk), now cut by
 * the art itself: each a sprite of its glowing pane on its building's depth,
 * switched on by its own seeded threshold on the evening (`LampSchedule` on
 * `BALANCE.windowLights`: a staggered row of houses coming on, no sputter, a
 * faint breath at most, none under reduced motion). Each window is also a
 * light in the map, so the street in front of a lit house is lit.
 *
 * The light map (`LightMapLayer`) is the night itself: the hour's tint as the
 * ambient, the lamps and windows added in at their levels.
 */
export class SquareV5Night {
    private readonly windows: MountedWindow[] = [];
    private readonly schedule: LampSchedule;
    private readonly lightMap: LightMapLayer;
    private lampLevels: readonly number[] = [];
    private lampReaches: readonly number[] = [];
    /** The contract with `SQUARE_V5_LAMP_REACH` applied: the lamps as the map lights them. */
    private readonly lampContract: SquareV5Contract;
    private presence = 0;
    private guildLit = false;
    private dead = false;
    private readonly tick = (time: number): void => this.update(time);

    static async mount(scene: Phaser.Scene, opts: SquareV5NightOptions): Promise<SquareV5Night | null> {
        const visit = new SceneLoadVisit(scene);
        try {
            for (const def of opts.contract.windows) {
                if (opts.source?.(def.sheet)) continue;
                const key = windowKey(opts.keyPrefix, def);
                if (!scene.textures.exists(key)) scene.load.image(key, opts.url(def.sheet));
            }
            if (scene.load.list.size > 0) await visit.start();
        } catch (error) {
            if (error instanceof SceneLoadCancelled) return null;
            throw error;
        } finally {
            visit.close();
        }
        if (!opts.current()) return null;
        return new SquareV5Night(scene, opts);
    }

    private constructor(private readonly scene: Phaser.Scene, private readonly opts: SquareV5NightOptions) {
        const { contract } = opts;
        this.lampContract = { ...contract, lamps: contract.lamps.map(lamp => ({ ...lamp, radius: v5LampRadius(lamp) })) };
        for (const [index, def] of contract.windows.entries()) {
            const own = windowKey(opts.keyPrefix, def);
            const from = opts.source?.(def.sheet) ?? (scene.textures.exists(own) ? { key: own } : null);
            if (!from) continue;
            const owner = v5WindowOwner(def, contract.objects, opts.objectSizes);
            const sprite = scene.add
                .image(Math.round(def.x), Math.round(def.y), from.key, from.frame)
                .setOrigin(0, 0)
                .setDepth(v5WindowDepth(def, owner))
                .setName(`window:${def.id}`)
                .setAlpha(0)
                .setVisible(false);
            this.windows.push({ def, index, sprite, level: 0, lit: false });
        }
        // Every window has a schedule row, mounted or not: a pane that did
        // not load still lights its street.
        this.schedule = new LampSchedule(contract.windows, () => BALANCE.windowLights);
        this.lightMap = new LightMapLayer(scene, {
            width: contract.size.width,
            height: contract.size.height,
            depth: SQUARE_V5_LIGHT_MAP_DEPTH,
        });
        scene.events.on(Phaser.Scenes.Events.UPDATE, this.tick);
        scene.events.once(Phaser.Scenes.Events.SHUTDOWN, this.destroy);
        scene.events.once(Phaser.Scenes.Events.DESTROY, this.destroy);
        this.update(scene.time?.now ?? 0);
    }

    private update(time: number): void {
        if (this.dead) return;
        const frame = this.opts.frame();
        const states = this.schedule.update(frame.duskMix, time, this.opts.reducedMotion());
        const levels = states.map(state => state.level);
        // A lit pane shows at least `glowFloor` of itself in any twilight and
        // all of it by night; its pool in the map waits for the dark.
        const glow = nightGlowPresence(frame.duskMix);
        for (const mounted of this.windows) {
            const level = levels[mounted.index] ?? 0;
            mounted.level = level;
            mounted.lit = states[mounted.index]?.lit ?? false;
            mounted.sprite.setAlpha(Math.min(1, level * glow)).setVisible(level > 0);
        }
        this.lampLevels = this.opts.lampLevels();
        this.lampReaches = this.opts.lampReaches?.() ?? [];
        const lamps = this.opts.contract.lamps.length;
        const lanterns = this.opts.lanterns ?? [];
        const lanternLevels = this.lampLevels.slice(lamps);
        const guild = v5GuildGlowLight(this.opts.guildGlow?.() ?? null);
        this.guildLit = guild.length > 0;
        const lights = presentLights([
            ...v5LampLights(this.lampContract, this.lampLevels, this.lampReaches),
            ...v5WindowLights(this.opts.contract, levels),
            ...v5LanternLights(lanterns, lanternLevels, this.lampReaches.slice(lamps)),
            ...v5SpillLights(this.opts.spills ?? [], lanterns, lanternLevels),
            ...guild,
            ...(this.opts.sceneLights?.() ?? []),
        ], frame.duskMix);
        this.presence = nightLightPresence(frame.duskMix);
        this.lightMap.update(lightMapAmbient(frame), lights, time);
    }

    /** What the light map holds at world `x, y` now. */
    sample(x: number, y: number): Rgb {
        return this.lightMap.sample(x, y);
    }

    /** Hide the night's draw (a cutscene staged in daylight). */
    setVisible(visible: boolean): void {
        this.lightMap.setVisible(visible);
    }

    report(): SquareV5NightReport {
        return {
            lightMap: this.lightMap.report(),
            windows: this.windows.map(mounted => ({
                id: mounted.def.id,
                building: mounted.def.building,
                lit: mounted.lit,
                level: mounted.level,
                alpha: mounted.sprite.visible ? mounted.sprite.alpha : 0,
                depth: mounted.sprite.depth,
            })),
            lamps: this.opts.contract.lamps.map((lamp, index) => ({
                id: lamp.id,
                level: this.lampLevels[index] ?? 0,
                reach: this.lampReaches[index] ?? 1,
            })),
            lanterns: (this.opts.lanterns ?? []).map((lantern, index) => ({
                id: lantern.id,
                station: lantern.station,
                level: this.lampLevels[this.opts.contract.lamps.length + index] ?? 0,
            })),
            presence: this.presence,
            guildGlow: this.guildLit,
        };
    }

    readonly destroy = (): void => {
        if (this.dead) return;
        this.dead = true;
        this.scene.events.off(Phaser.Scenes.Events.UPDATE, this.tick);
        this.scene.events.off(Phaser.Scenes.Events.SHUTDOWN, this.destroy);
        this.scene.events.off(Phaser.Scenes.Events.DESTROY, this.destroy);
        for (const mounted of this.windows) mounted.sprite.destroy();
        this.windows.length = 0;
        this.lightMap.destroy();
    };
}
