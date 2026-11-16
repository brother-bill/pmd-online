import Phaser from 'phaser';
import { BALANCE } from '../../../../shared/config/balance.config';
import { SceneLoadCancelled, SceneLoadVisit } from '../../../../shared/lib/dungeon/scene-load-visit';
import { LampSchedule } from '../../../../shared/lib/lighting/lamp-lights';
import { lightMapAmbient } from '../../../../shared/lib/lighting/light-map';
import type { Rgb } from '../../../../shared/lib/lighting/light-map';
import type { SheetSource } from '../../lib/ambient/plant-sway-layer';
import { LightMapLayer } from '../../../../shared/lib/lighting/light-map-layer';
import type { LightMapReport } from '../../../../shared/lib/lighting/light-map-layer';
import type { LightingFrame } from '../../../../shared/lib/lighting/lighting.types';
import type { SquareV5Contract, SquareV5Window } from './square-v5-contract';
import { SQUARE_V5_LIGHT_MAP_DEPTH, v5LampLights, v5WindowDepth, v5WindowLights, v5WindowOwner } from './square-v5-layout';

export interface SquareV5NightOptions {
    readonly contract: SquareV5Contract;
    url(path: string): string;
    /** A sheet already loaded (the square's atlas), or null to load it on its own from `url`. */
    source?(sheet: string): SheetSource | null;
    readonly keyPrefix: string;
    /** The objects' sheet sizes, to find the building a window is cut from. */
    readonly objectSizes: ReadonlyMap<string, { width: number; height: number }>;
    /** The lamps' levels this frame (`LampLightLayer.levels`), in contract order. */
    lampLevels(): readonly number[];
    /** The lamps' reach this frame (`LampLightLayer.reaches`), in contract order: their pools breathe with them. */
    lampReaches?(): readonly number[];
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
        for (const mounted of this.windows) {
            const level = levels[mounted.index] ?? 0;
            mounted.level = level;
            mounted.lit = states[mounted.index]?.lit ?? false;
            mounted.sprite.setAlpha(Math.min(1, level)).setVisible(level > 0);
        }
        this.lampLevels = this.opts.lampLevels();
        this.lampReaches = this.opts.lampReaches?.() ?? [];
        this.lightMap.update(lightMapAmbient(frame), [
            ...v5LampLights(this.opts.contract, this.lampLevels, this.lampReaches),
            ...v5WindowLights(this.opts.contract, levels),
        ], time);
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
