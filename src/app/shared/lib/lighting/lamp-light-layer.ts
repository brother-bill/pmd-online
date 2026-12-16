import Phaser from 'phaser';
import { BALANCE } from '../../config/balance.config';
import { LampSchedule, bandedGlowAlpha, smoothGlowAlpha } from './lamp-lights';
import type { LampLightDef, LampLightState } from './lamp-lights';

/** Where a lamp layer's two glows draw: the caller's bands (a map's depths). */
export interface LampLightDepths {
    /** The pool on the ground: over the painting, under anything standing. */
    readonly pool: number;
    /** The lantern's own glow: over the walkers and the above painting. */
    readonly head: number;
}

export interface LampLightLayerOptions {
    readonly lamps: readonly LampLightDef[];
    readonly depths: LampLightDepths;
    /** The town's dusk now, 0 day → 1 dusk (`LightingFrame.duskMix`). */
    duskMix(): number;
    /** Read every frame: a Settings change applies at once. */
    reducedMotion(): boolean;
    /**
     * Draw the pool on the ground. False on a map whose light map lights the
     * ground (and everyone on it) itself: only the lantern's glow is drawn.
     */
    readonly pool?: boolean;
    /** Smooth glows instead of banded ones (`lampGlowTexture`): a map with a smooth light map. */
    readonly smooth?: boolean;
    /**
     * Read every frame, 0..1: how much of a lit lamp's glow the hour lets
     * show (`nightGlowPresence` on the square). Absent, all of it. Scales
     * what is drawn, never the schedule: `levels()` stays the flame's own.
     */
    presence?(): number;
    /**
     * Read every frame: a lamp held dark whatever the hour (its level 0,
     * drawn and reported so), and lit on its schedule again the frame it is
     * let go. The square's guild stairs before the guild's books open (doc
     * 87 §3.3). Absent, none is.
     */
    held?(id: string): boolean;
}

/** What a probe reads back (`__pmdTestApi.squareV4`). */
export interface LampLightReport {
    readonly lamps: readonly (LampLightState & { x: number; y: number; headAlpha: number; poolAlpha: number })[];
}

/**
 * A glow texture, drawn once per size and shared by every layer in the game
 * (keyed by its size, band count and style, so a re-tune makes a new one).
 * Banded, it is NEAREST-filtered and drawn 1:1 in world px, so its rings land
 * on the art's own pixel grid at any integer zoom. `smooth` (square v5, whose
 * light map is smooth) is one gradient instead, LINEAR-filtered so the camera's
 * zoom does not turn its texels into steps.
 */
export function lampGlowTexture(textures: Phaser.Textures.TextureManager, rx: number, ry: number, smooth = false): string {
    const tuning = BALANCE.lampLights;
    const key = `lamp-glow:${rx}x${ry}:${smooth ? 'smooth' : tuning.bands}:${tuning.colour.toString(16)}`;
    if (textures.exists(key)) return key;
    const width = rx * 2;
    const height = ry * 2;
    const canvas = textures.createCanvas(key, width, height);
    if (!canvas) return key;
    const ctx = canvas.getContext();
    const image = ctx.createImageData(width, height);
    const [r, g, b] = [(tuning.colour >> 16) & 255, (tuning.colour >> 8) & 255, tuning.colour & 255];
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const dx = x + 0.5 - rx;
            const dy = y + 0.5 - ry;
            const alpha = smooth ? smoothGlowAlpha(dx, dy, rx, ry) : bandedGlowAlpha(dx, dy, rx, ry, tuning.bands);
            image.data.set([r, g, b, Math.round(alpha * 255)], (y * width + x) * 4);
        }
    }
    ctx.putImageData(image, 0, 0);
    canvas.refresh();
    canvas.setFilter(smooth ? Phaser.Textures.FilterMode.LINEAR : Phaser.Textures.FilterMode.NEAREST);
    return key;
}

interface MountedLamp {
    readonly def: LampLightDef;
    readonly head: Phaser.GameObjects.Image;
    readonly pool?: Phaser.GameObjects.Image;
}

/**
 * The lamps of one map visit, lit: an additive pool on the ground and a glow
 * round each lantern, driven by `LampSchedule` on the scene's update.
 *
 * Additive images, not Phaser's Light2D: Light2D lights per-pixel through a
 * normal-map pipeline every lit sprite has to opt into, which the painted
 * town (one big image, graded by `TownLighting`) does not have, and its
 * smooth falloff is exactly the airbrush the art avoids. Two small images a
 * lamp is a batched draw; the cost is measured in the PR.
 */
export class LampLightLayer {
    private readonly schedule: LampSchedule;
    private readonly mounted: MountedLamp[] = [];
    private states: readonly LampLightState[] = [];
    private dead = false;
    private readonly tick = (time: number): void => this.update(time);

    constructor(private readonly scene: Phaser.Scene, private readonly opts: LampLightLayerOptions) {
        const { head, pool } = BALANCE.lampLights;
        this.schedule = new LampSchedule(opts.lamps);
        const headKey = lampGlowTexture(scene.textures, head.radius, head.radius, opts.smooth);
        const poolKey = lampGlowTexture(scene.textures, pool.radiusX, pool.radiusY, opts.smooth);
        for (const def of opts.lamps) {
            const glow = (x: number, y: number, key: string, depth: number) =>
                scene.add.image(Math.round(x), Math.round(y), key)
                    .setBlendMode(Phaser.BlendModes.ADD)
                    .setDepth(depth)
                    .setAlpha(0)
                    .setVisible(false);
            this.mounted.push({
                def,
                ...(opts.pool === false ? {} : { pool: glow(def.light.x, def.light.y + pool.offsetY, poolKey, opts.depths.pool) }),
                head: glow(def.light.x, def.light.y, headKey, opts.depths.head),
            });
        }
        scene.events.on(Phaser.Scenes.Events.UPDATE, this.tick);
        scene.events.once(Phaser.Scenes.Events.SHUTDOWN, this.destroy);
        scene.events.once(Phaser.Scenes.Events.DESTROY, this.destroy);
        this.update(scene.time?.now ?? 0);
    }

    private update(time: number): void {
        if (this.dead) return;
        const { head, pool } = BALANCE.lampLights;
        const held = this.opts.held;
        const states = this.schedule.update(this.opts.duskMix(), time, this.opts.reducedMotion());
        this.states = held ? states.map(state => (held(state.id) ? { ...state, lit: false, igniting: false, level: 0 } : state)) : states;
        const presence = this.opts.presence?.() ?? 1;
        for (const [index, lamp] of this.mounted.entries()) {
            const level = (this.states[index]?.level ?? 0) * presence;
            const reach = this.states[index]?.reach ?? 1;
            lamp.head.setAlpha(Math.min(1, head.alpha * level)).setScale(reach).setVisible(level > 0);
            lamp.pool?.setAlpha(Math.min(1, pool.alpha * level)).setScale(reach).setVisible(level > 0);
        }
    }

    /** Each lamp's level this frame, in the lamps' order (0 for one unlit). */
    levels(): readonly number[] {
        return this.mounted.map((_, index) => this.states[index]?.level ?? 0);
    }

    /** Each lamp's reach this frame (`LampLightState.reach`), in the lamps' order. */
    reaches(): readonly number[] {
        return this.mounted.map((_, index) => this.states[index]?.reach ?? 1);
    }

    report(): LampLightReport {
        return {
            lamps: this.mounted.map((lamp, index) => ({
                ...(this.states[index] ?? { id: lamp.def.id, lit: false, igniting: false, level: 0, reach: 1 }),
                x: lamp.def.light.x,
                y: lamp.def.light.y,
                headAlpha: lamp.head.visible ? lamp.head.alpha : 0,
                poolAlpha: lamp.pool?.visible ? lamp.pool.alpha : 0,
            })),
        };
    }

    readonly destroy = (): void => {
        if (this.dead) return;
        this.dead = true;
        this.scene.events.off(Phaser.Scenes.Events.UPDATE, this.tick);
        this.scene.events.off(Phaser.Scenes.Events.SHUTDOWN, this.destroy);
        this.scene.events.off(Phaser.Scenes.Events.DESTROY, this.destroy);
        for (const lamp of this.mounted) {
            lamp.head.destroy();
            lamp.pool?.destroy();
        }
        this.mounted.length = 0;
    };
}
