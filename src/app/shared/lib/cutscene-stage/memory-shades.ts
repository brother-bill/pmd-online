import Phaser from 'phaser';
import { stageDirection } from './cutscene-stage';
import { setPokemonBaseTint } from '../pokemon-sprite/pmd-animation-driver';
import { littleDance, type LittleDanceDriver } from './little-dance';
import type { Direction8, GridPosition } from '../../types/grid';

/**
 * A body the shades borrow, structurally: a dungeon's `CutsceneActor`
 * (`floor-staging.ts`) and a stage's `StageActor` both are one. Moved here
 * from the Keeper scene's folder (doc 90 §2, PS-5) so a player's own story
 * can stand shapes on its memory black too; the Keeper scene imports it
 * from here, and nothing it does changed.
 */
export interface ShadeActor {
    readonly sprite: Phaser.GameObjects.Sprite;
    readonly shadow?: Phaser.GameObjects.Sprite;
    /** Walks and rests; the rest of the little dance's driver (`LittleDanceDriver`) when it has it. */
    readonly driver?: LittleDanceDriver & { playWalk(direction: Direction8): void };
    destroy(): void;
}

/** A point on the held black's 320 by 180 stage (`BackdropPoint`). */
export interface BackdropPoint {
    x: number;
    y: number;
}

/**
 * The part of a held black (`HeldBlack`, story-staging) the shades use,
 * structurally, so this file imports nothing from the story scenes (they sit
 * in an import cycle with the Keeper scene, and a leaf keeps out of it).
 */
export interface ShadeStage {
    readonly hasBackdrop: boolean;
    readonly canStage?: boolean;
    screenPoint(at: BackdropPoint): { x: number; y: number } | null;
    moveTo(obj: Phaser.GameObjects.Sprite, at: BackdropPoint, ms: number): Promise<void>;
}

/** How a figure is pinned to the stage and how deep its light sits: the Keeper scene's `placeStoryActor` and `BACKDROP_UNDER_CAST_DEPTH`. */
export interface ShadeStaging<H extends ShadeStage> {
    place(held: H, actor: ShadeActor, at: BackdropPoint, opts: { scale?: number; inMs?: number }): Promise<boolean>;
    lightDepth: number;
}

/**
 * Remembered shapes on a black (owner playtest 2026-11-29, Calyrex's
 * crossing: "animate things better, maybe have silhouettes of pokemon or
 * make it feel more emotional/relatable"). A Keeper scene holds the screen
 * black as a blank stage (`{ black: true, memory: true }`) and stands
 * figures on it, each a sprite this run already has, filled with one dark
 * ink and lit from behind by a soft glow (a lamp's gold, or a cool night
 * light). A silhouette is a shape and nothing more: no face, no color, no
 * name, which keeps doc 71's rule for the hero's loss ("never named, never
 * shown") while the player sees somebody there.
 *
 * - `{ silhouette }` stands a figure at a point of the 320 by 180 stage.
 *   `shape` is whose sprite it borrows: the hero's or the Partner's own
 *   species in this run (the remembered one is the hero's shape, larger: a
 *   grown-up across the table; the far voice is the Partner's).
 * - `{ shade: id }` acts on one already standing: `hop` hops it in place
 *   (skipped under Reduce motion), `dance` does the little dance
 *   (`little-dance.ts`: two held Walk frames as a wiggle, then a Hop; the
 *   two-step alone under Reduce motion), `to` walks it to
 *   another point over `ms` (a cut under Reduce motion), and `out` fades it
 *   and its light away.
 *
 * Everything here is the block's: the black's lift fades the figures, and
 * the block's end takes them and their lights down (`MemoryShades.dismiss`).
 * On a black that cannot stage (no blank stage, a painting that failed),
 * the directions do nothing and the lines still play.
 */
export interface KeeperSilhouette {
    id: string;
    shape: 'hero' | 'partner';
    at: BackdropPoint;
    /** Times the stage's own scale (1: the sprite's pixels match the stage's). */
    scale?: number;
    facing?: Direction8;
    /** The light behind it; none leaves it dark on dark (a figure nearly gone). */
    light?: 'lamp' | 'moon';
}

export interface KeeperShadeDirection {
    shade: string;
    /** Hop in place this many times (a lift of the whole figure, `SILHOUETTE_LOOK.hopPx`). */
    hop?: number;
    /** Do the little dance (`little-dance.ts`), after any `hop` and before any `to`. */
    dance?: true;
    /** Walk to another stage point over `ms`. */
    to?: BackdropPoint;
    ms?: number;
    /** Fade it and its light away. */
    out?: true;
}

/** The look, in one place. */
export const SILHOUETTE_LOOK = {
    /** The shape's fill: nearly black, a little warm, so it reads against the glow and not as a hole. */
    ink: 0x140c08,
    lamp: 0xffc865,
    moon: 0xa8b8ff,
    /** The glow's outer radius (stage px), and its rings: how many, and what each adds. */
    glowRadius: 34,
    glowRings: 16,
    ringAlpha: 0.038,
    /** A hop's height (stage px) and one hop's length. */
    hopPx: 4,
    hopMs: 180,
    fadeInMs: 800,
    fadeOutMs: 900,
} as const;

interface StagedShade {
    readonly actor: ShadeActor;
    readonly glow: Phaser.GameObjects.Graphics | null;
    at: BackdropPoint;
    readonly scale: number;
    /** The way it faces (its `facing`, then the way its last `to` walked). */
    facing: Direction8;
}

/**
 * The light behind a remembered figure: stacked soft rings in its color (a
 * lamp's gold, a cool night light), additive, centered on `at` of the held
 * black's stage, starting at alpha 0 for the caller to fade in. Null when
 * the black has nowhere to stand it. The Return's kitchen (A4-6c) lights
 * the hero's shape with the same lamp.
 */
export function silhouetteGlow(
    scene: Phaser.Scene,
    held: ShadeStage,
    at: BackdropPoint,
    kind: 'lamp' | 'moon',
    depth: number,
    scale = 1,
): Phaser.GameObjects.Graphics | null {
    const point = held.screenPoint(at);
    if (!point) return null;
    const px = stagePixel(held) * scale;
    const color = kind === 'lamp' ? SILHOUETTE_LOOK.lamp : SILHOUETTE_LOOK.moon;
    const glow = scene.add.graphics({ x: point.x, y: point.y });
    // Stacked additive rings, widest first: each adds a little, so the light
    // falls off softly from a bright middle instead of ending in a hard disc.
    const rings = SILHOUETTE_LOOK.glowRings;
    for (let i = 0; i < rings; i++) {
        glow.fillStyle(color, SILHOUETTE_LOOK.ringAlpha);
        glow.fillCircle(0, 0, SILHOUETTE_LOOK.glowRadius * px * (1 - i / rings));
    }
    return glow.setScrollFactor(0).setDepth(depth).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
}

/** A tween as a promise; a zero length (Reduce motion) still runs one frame, so it always ends where it was asked to. */
function tween(scene: Phaser.Scene, config: Phaser.Types.Tweens.TweenBuilderConfig): Promise<void> {
    return new Promise(resolve => {
        scene.tweens.add({ ...config, duration: Math.max(1, Number(config.duration ?? 0)), onComplete: () => resolve() });
    });
}

/** One stage pixel, in screen px (the held black's own scale), from two of its points. */
function stagePixel(held: ShadeStage): number {
    const a = held.screenPoint({ x: 0, y: 0 });
    const b = held.screenPoint({ x: 1, y: 0 });
    return a && b ? b.x - a.x : 1;
}

/**
 * What the shades need of a Keeper scene's context (`BossEncounterContext`
 * satisfies it): the save's pair, a spawn, a tile to spawn on before the
 * pin, and the scene to draw lights in. Narrow on purpose, so this file
 * never imports the encounter's context back.
 */
export interface MemoryShadesHost {
    scene: Phaser.Scene;
    script: { cast: { hero: { species: string }; partner: { species: string } } };
    bossTile: GridPosition;
    spawn(species: string, pos: GridPosition): Promise<ShadeActor | null>;
    isActive?: () => boolean;
}

/** The figures a block has standing on its black, by id. */
export class MemoryShades<H extends ShadeStage> {
    private readonly shades = new Map<string, StagedShade>();

    constructor(
        private readonly ctx: MemoryShadesHost,
        private readonly still: boolean,
        private readonly staging: ShadeStaging<H>,
    ) {}

    /** Stand a figure (`{ silhouette }`). A second one under the same id replaces the first. */
    async stand(held: H | null, figure: KeeperSilhouette): Promise<void> {
        if (!held || !(held.canStage ?? held.hasBackdrop)) return;
        const { ctx } = this;
        const cast = ctx.script.cast;
        const species = figure.shape === 'hero' ? cast.hero.species : cast.partner.species;
        const actor = await ctx.spawn(species, ctx.bossTile).catch(() => null);
        if (!actor) return;
        if (ctx.isActive?.() === false) {
            actor.destroy();
            return;
        }
        const facing = figure.facing ?? 'down';
        actor.driver?.setIdle(facing);
        setPokemonBaseTint(actor.sprite, SILHOUETTE_LOOK.ink, Phaser.TintModes.FILL);
        const scale = figure.scale ?? 1;
        const glow = figure.light ? this.light(held, figure.at, figure.light, scale) : null;
        const inMs = this.still ? 0 : SILHOUETTE_LOOK.fadeInMs;
        const glowIn = glow ? tween(ctx.scene, { targets: glow, alpha: 1, duration: inMs }) : Promise.resolve();
        const placed = await this.staging.place(held, actor, figure.at, { scale, inMs });
        await glowIn;
        if (!placed) {
            actor.destroy();
            glow?.destroy();
            return;
        }
        this.drop(figure.id);
        this.shades.set(figure.id, { actor, glow, at: figure.at, scale, facing });
    }

    /** Act on a figure already standing (`{ shade }`). Nothing when it is not there. */
    async act(held: H | null, direction: KeeperShadeDirection): Promise<void> {
        const shade = this.shades.get(direction.shade);
        if (!shade || !held) return;
        const { scene } = this.ctx;
        const sprite = shade.actor.sprite;
        if (direction.hop && !this.still) {
            const lift = SILHOUETTE_LOOK.hopPx * stagePixel(held) * shade.scale;
            for (let i = 0; i < direction.hop && sprite.active; i++) {
                const y = sprite.y;
                await tween(scene, { targets: sprite, y: y - lift, duration: SILHOUETTE_LOOK.hopMs, ease: 'Sine.easeOut', yoyo: true });
                sprite.y = y;
            }
        }
        if (direction.dance && shade.actor.driver && sprite.active) {
            await littleDance(shade.actor.driver, {
                facing: shade.facing,
                reducedMotion: this.still,
                wait: ms => new Promise<void>(resolve => scene.time.delayedCall(ms, resolve)),
                alive: () => sprite.active,
            });
        }
        if (direction.to) {
            const to = direction.to;
            const ms = this.still ? 0 : (direction.ms ?? 2400);
            const facing = stageDirection(to.x - shade.at.x, to.y - shade.at.y);
            if (ms > 0) shade.actor.driver?.playWalk(facing);
            const point = held.screenPoint(to);
            await Promise.all([
                held.moveTo(sprite, to, ms),
                shade.glow && point ? tween(scene, { targets: shade.glow, x: point.x, y: point.y, duration: ms }) : Promise.resolve(),
            ]);
            shade.actor.driver?.setIdle(facing);
            shade.at = to;
            shade.facing = facing;
        }
        if (direction.out) {
            const ms = this.still ? 0 : SILHOUETTE_LOOK.fadeOutMs;
            await tween(scene, { targets: [sprite, ...(shade.glow ? [shade.glow] : [])], alpha: 0, duration: ms });
            this.drop(direction.shade);
        }
    }

    /** The black is lifting: every figure and its light fade with it, then come down. */
    async release(ms: number): Promise<void> {
        const shades = [...this.shades.values()];
        const targets = shades.flatMap(shade => [shade.actor.sprite, ...(shade.glow ? [shade.glow] : [])]).filter(target => target.active);
        if (targets.length > 0) await tween(this.ctx.scene, { targets, alpha: 0, duration: this.still ? 0 : ms });
        this.dismiss();
    }

    /** The block is over: every figure and light comes down. */
    dismiss(): void {
        for (const id of [...this.shades.keys()]) this.drop(id);
    }

    private drop(id: string): void {
        const shade = this.shades.get(id);
        if (!shade) return;
        this.shades.delete(id);
        if (shade.glow) {
            this.ctx.scene.tweens.killTweensOf(shade.glow);
            shade.glow.destroy();
        }
        this.ctx.scene.tweens.killTweensOf(shade.actor.sprite);
        shade.actor.destroy();
    }

    /** The light behind a figure (`silhouetteGlow`), in the scene this block plays in. */
    private light(held: H, at: BackdropPoint, kind: 'lamp' | 'moon', scale: number): Phaser.GameObjects.Graphics | null {
        return silhouetteGlow(this.ctx.scene, held, at, kind, this.staging.lightDepth, scale);
    }
}
