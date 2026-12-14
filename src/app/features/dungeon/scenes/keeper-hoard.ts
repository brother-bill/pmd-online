import type Phaser from 'phaser';
import { BALANCE } from '../../../shared/config/balance.config';
import { DUNGEON_ACTOR_DEPTH, DUNGEON_ACTOR_DEPTH_SPAN, dungeonActorDepth } from '../../../shared/lib/pokemon-sprite/dungeon-depth';
import { clamp01 } from '../../../shared/lib/util/clamp';

/**
 * Pecharunt's hoard (doc 71 A4-5c, §15 item 10): "a hollow where everything
 * ever taken hangs on chains like wind chimes … They sway. Nothing rings."
 * And at the unbinding: "Every chain goes slack at once, and everything
 * hanging in the hollow lifts, slowly, like the festival's lanterns on the
 * water going the wrong way: up."
 *
 * Like the fire (`keeper-fire.ts`), the hoard is the stage's
 * (`KeeperStage.hangHoard`): `{ hoard: 'hang' }` hangs it in the arena's
 * dark above the room, and it sways there through every later block of
 * that half of the scene until `{ hoard: 'lift' }` sends it up, or the
 * stage comes down. A lift with nothing hanging hangs it first, at once.
 *
 * Only art that exists (`BALANCE.keeperHoard.things`): the front door
 * (`STORY_PROPS.doorDusk`), the festival's paper lanterns
 * (`story-lantern-art.ts`), and for the spoon-shaped light and the music
 * box a soft glow and nothing else. Each hangs from its hook on a thread of
 * the chains' purple and swings slowly from it. The lift lets the threads
 * fade (the chains letting go) and sends each thing up and out of sight in
 * turn, while a sweep of motes rises through the room.
 *
 * Under Reduce motion nothing sways, no motes rise, and the lift is a fade
 * where each thing hangs. Each client draws its own, from the scene it
 * plays: nothing goes on the wire. The poses are pure (`keeperHoardPose`,
 * `keeperHoardMotes`), so a spec pins them without a renderer.
 */

/** What a thing in the hoard is drawn with. */
export type KeeperHoardArt = 'door' | 'lantern' | 'light';

/** One thing hanging in the hoard (`BALANCE.keeperHoard.things`). */
export interface KeeperHoardThing {
    readonly art: KeeperHoardArt;
    /** Its hook, in tiles from the Keeper's tile. */
    readonly at: { readonly x: number; readonly y: number };
    readonly scale: number;
    /** Where in its sway it starts, 0 to 1 of a period. */
    readonly phase: number;
    /** The color of the light round it, or null for none. */
    readonly glow: number | null;
    /** A glow's height over its width. */
    readonly stretch: number;
}

/** The hoard's things, as the tuning lists them. */
export const KEEPER_HOARD_THINGS: readonly KeeperHoardThing[] = BALANCE.keeperHoard.things;

/** One thing this frame: its swing from the hook (degrees), how far it has risen (px, up is negative), its alpha and its thread's. */
export interface KeeperHoardPose {
    readonly angle: number;
    readonly dy: number;
    readonly alpha: number;
    readonly thread: number;
}

/** One mote this frame, world px from the Keeper's tile. */
export interface KeeperHoardMote {
    readonly dx: number;
    readonly dy: number;
    readonly alpha: number;
}

/**
 * Thing `index` (its sway `phase`), `hungMs` after it was hung and
 * `liftMs` into the lift (null: still hanging).
 */
export function keeperHoardPose(index: number, phase: number, hungMs: number, liftMs: number | null, reducedMotion: boolean): KeeperHoardPose {
    const tune = BALANCE.keeperHoard;
    const shown = tune.fadeInMs > 0 ? clamp01(hungMs / tune.fadeInMs) : 1;
    const angle = reducedMotion ? 0 : tune.sway.degrees * Math.sin(2 * Math.PI * (hungMs / tune.sway.periodMs + phase));
    if (liftMs === null) return { angle, dy: 0, alpha: shown, thread: shown };
    const thread = shown * (1 - clamp01(liftMs / Math.max(1, tune.thread.fadeMs)));
    if (reducedMotion) return { angle, dy: 0, alpha: shown * (1 - clamp01(liftMs / Math.max(1, tune.lift.reducedFadeMs))), thread };
    const t = clamp01((liftMs - index * tune.lift.staggerMs) / Math.max(1, tune.lift.ms));
    // Eased out of its rest and into the dark: slow, like a lantern on the water.
    const risen = 0.5 - 0.5 * Math.cos(Math.PI * t);
    const fadeFrom = 1 - tune.lift.fadeShare;
    const left = t <= fadeFrom ? 1 : 1 - (t - fadeFrom) / Math.max(1e-6, tune.lift.fadeShare);
    return { angle, dy: risen > 0 ? -tune.lift.risePx * risen : 0, alpha: shown * left, thread };
}

/** The motes rising `liftMs` into the lift, from the Keeper's tile. None under Reduce motion. */
export function keeperHoardMotes(liftMs: number, reducedMotion: boolean): KeeperHoardMote[] {
    if (reducedMotion) return [];
    const m = BALANCE.keeperHoard.motes;
    const motes: KeeperHoardMote[] = [];
    for (let i = 0; i < m.count; i++) {
        const start = (i / m.count) * m.sweepMs;
        const p = (liftMs - start) / m.lifeMs;
        if (p < 0 || p >= 1) continue;
        // Spread across the room on the golden ratio: no two neighbors start side by side.
        const across = ((i * 0.618034) % 1) * 2 - 1;
        motes.push({
            dx: (across * m.spreadPx) / 2 + Math.sin(liftMs / 300 + i * 1.7) * m.swayPx,
            dy: m.fromDyPx - m.risePx * p,
            alpha: Math.sin(p * Math.PI) * m.alpha,
        });
    }
    return motes;
}

/** How long a lift runs, start to gone: the last thing's rise (or the fade) and the last mote's. */
export function keeperHoardLiftMs(count: number, reducedMotion: boolean): number {
    const tune = BALANCE.keeperHoard;
    if (reducedMotion) return tune.lift.reducedFadeMs;
    const things = Math.max(0, count - 1) * tune.lift.staggerMs + tune.lift.ms;
    return Math.max(things, tune.motes.sweepMs + tune.motes.lifeMs);
}

/** What a scene lends the hoard. */
export type KeeperHoardScene = Pick<Phaser.Scene, 'add' | 'tweens' | 'time'>;

/**
 * How the hoard gets its art off the CDN, lent by the scene that hangs it
 * (`keeper-scene.ts`, over the story's loaders), as the fire's is: this file
 * never imports the story's loaders itself.
 */
export interface KeeperHoardArtLoader {
    /** Load the door's or a lantern's art; its texture key once loaded, else null. Never rejects. */
    art(kind: Exclude<KeeperHoardArt, 'light'>): Promise<string | null>;
}

export interface KeeperHoardOptions {
    /** Reduce motion, read live (the in-game setting can change mid-scene). */
    readonly reducedMotion: () => boolean;
    readonly loader: KeeperHoardArtLoader;
    /** Already there rather than fading in (a lift with nothing hanging). */
    readonly atOnce?: boolean;
    /** What hangs; the tuning's list by default. */
    readonly things?: readonly KeeperHoardThing[];
}

export type KeeperHoardState = 'hanging' | 'lifting' | 'gone';

/** A hung hoard: lift it, or take it all down. */
export interface KeeperHoard {
    readonly state: KeeperHoardState;
    /** How many things hang (a door or lantern whose art never came is left out). */
    readonly count: number;
    /** Send it all up and out of sight; it takes itself down once gone. A second lift is nothing. */
    lift(): void;
    destroy(): void;
}

/** A hoard with nothing to draw it on: it hangs and lifts as a state only. */
function inertHoard(): KeeperHoard {
    let state: KeeperHoardState = 'hanging';
    return {
        get state() {
            return state;
        },
        count: 0,
        lift: () => {
            state = 'gone';
        },
        destroy: () => {
            state = 'gone';
        },
    };
}

/** Over every body and under the dungeon's effects: the sweep passes in front of the room. */
const MOTE_DEPTH = DUNGEON_ACTOR_DEPTH + DUNGEON_ACTOR_DEPTH_SPAN + 0.01;

interface HungThing {
    readonly thing: KeeperHoardThing;
    readonly index: number;
    readonly hook: { readonly x: number; readonly y: number };
    /** The art, swinging from its top edge at the hook; null for a light. */
    readonly image: Phaser.GameObjects.Image | null;
    /** The light round it, drawn once round its own origin and moved each frame. */
    readonly glow: Phaser.GameObjects.Graphics | null;
    /** How far below the hook the glow's center hangs, px. */
    readonly glowDrop: number;
}

/** A soft banded glow round `g`'s origin (the lamps' falloff, as the fire's light). */
function drawGlow(g: Phaser.GameObjects.Graphics, color: number, radius: number, stretch: number): void {
    const { alpha, bands } = BALANCE.keeperHoard.light;
    for (let i = bands; i >= 1; i--) {
        const r = (radius * i) / bands;
        g.fillStyle(color, alpha / bands);
        g.fillEllipse(0, 0, r * 2, r * 2 * stretch);
    }
}

/**
 * Hang the hoard round the Keeper's tile (`keeper`, world px of its
 * center). Resolves once its art has loaded (or failed to) and it hangs.
 */
export async function hangKeeperHoard(
    scene: KeeperHoardScene,
    keeper: { readonly x: number; readonly y: number },
    tileSize: number,
    opts: KeeperHoardOptions,
): Promise<KeeperHoard> {
    const tune = BALANCE.keeperHoard;
    if (typeof scene.add?.graphics !== 'function') return inertHoard();
    const list = opts.things ?? KEEPER_HOARD_THINGS;
    const kinds = [...new Set(list.map(thing => thing.art).filter((art): art is Exclude<KeeperHoardArt, 'light'> => art !== 'light'))];
    const keys = new Map(await Promise.all(kinds.map(async kind => [kind, await opts.loader.art(kind)] as const)));

    const objects: Phaser.GameObjects.GameObject[] = [];
    const hung: HungThing[] = [];
    // The threads: behind everything that hangs.
    const highest = Math.min(...list.map(thing => keeper.y + thing.at.y * tileSize));
    const threads = scene.add.graphics().setDepth(dungeonActorDepth(highest) - 0.002);
    objects.push(threads);
    list.forEach((thing, index) => {
        const hook = { x: keeper.x + thing.at.x * tileSize, y: keeper.y + thing.at.y * tileSize };
        // A hair behind a body on the same floor line, as every prop sorts.
        const depth = dungeonActorDepth(hook.y) - 0.001;
        let image: Phaser.GameObjects.Image | null = null;
        if (thing.art !== 'light') {
            const key = keys.get(thing.art);
            // Art that never came: that thing is left out, the rest still hang.
            if (!key) return;
            image = scene.add.image(hook.x, hook.y, key).setOrigin(0.5, 0).setScale(thing.scale).setDepth(depth);
            objects.push(image);
        }
        let glow: Phaser.GameObjects.Graphics | null = null;
        if (thing.glow !== null) {
            glow = scene.add.graphics().setDepth(depth - 0.0005).setBlendMode('ADD');
            drawGlow(glow, thing.glow, tune.light.radiusPx * thing.scale, thing.stretch);
            objects.push(glow);
        }
        hung.push({ thing, index, hook, image, glow, glowDrop: tune.light.hangPx * thing.scale });
    });

    const started = scene.time.now - (opts.atOnce ? tune.fadeInMs : 0);
    let liftedAt: number | null = null;
    let motes: Phaser.GameObjects.Graphics | null = null;
    let state: KeeperHoardState = 'hanging';

    let clock: Phaser.Tweens.Tween | null = null;
    function destroy(): void {
        clock?.stop();
        clock = null;
        state = 'gone';
        for (const object of objects) {
            scene.tweens.killTweensOf(object);
            if (object.active) object.destroy();
        }
        objects.length = 0;
        hung.length = 0;
        motes = null;
    }

    const draw = () => {
        if (state === 'gone') return;
        const now = scene.time.now;
        const reduced = opts.reducedMotion();
        const liftMs = liftedAt === null ? null : now - liftedAt;
        threads.clear();
        for (const item of hung) {
            const pose = keeperHoardPose(item.index, item.thing.phase, now - started, liftMs, reduced);
            const y = item.hook.y + pose.dy;
            item.image?.setPosition(item.hook.x, y).setAngle(pose.angle).setAlpha(pose.alpha);
            if (item.glow) {
                // The glow hangs below the hook and swings with what it lights.
                const rad = (pose.angle * Math.PI) / 180;
                item.glow.setPosition(item.hook.x - item.glowDrop * Math.sin(rad), y + item.glowDrop * Math.cos(rad)).setAlpha(pose.alpha);
            }
            if (pose.thread > 0.01) {
                threads.lineStyle(tune.thread.widthPx, tune.thread.color, tune.thread.alpha * pose.thread);
                threads.lineBetween(item.hook.x, item.hook.y - tune.thread.lengthPx, item.hook.x, item.hook.y);
            }
        }
        if (motes && liftMs !== null) {
            motes.clear();
            const size = tune.motes.sizePx;
            for (const mote of keeperHoardMotes(liftMs, reduced)) {
                if (mote.alpha <= 0.02) continue;
                motes.fillStyle(tune.motes.color, mote.alpha);
                motes.fillRect(Math.round(mote.dx), Math.round(mote.dy), size, size);
            }
        }
        if (liftMs !== null && liftMs >= keeperHoardLiftMs(hung.length, reduced)) destroy();
    };
    draw();
    // Redrawn every frame on the scene's own clock; a scene's tweens go with it at shutdown.
    clock = scene.tweens.addCounter({ from: 0, to: 1, duration: 1000, repeat: -1, onUpdate: draw });

    return {
        get state() {
            return state;
        },
        get count() {
            return hung.length;
        },
        lift: () => {
            if (state !== 'hanging') return;
            state = 'lifting';
            liftedAt = scene.time.now;
            motes = scene.add.graphics().setPosition(keeper.x, keeper.y).setDepth(MOTE_DEPTH).setBlendMode('ADD');
            objects.push(motes);
            draw();
        },
        destroy,
    };
}
