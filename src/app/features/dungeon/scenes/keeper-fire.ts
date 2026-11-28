import type Phaser from 'phaser';
import { hashString } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { lampNoise } from '../../../shared/lib/lighting/lamp-lights';
import { dungeonActorDepth } from '../../../shared/lib/pokemon-sprite/dungeon-depth';
import { clamp01 } from '../../../shared/lib/util/clamp';
import { KEEPER_FIRE_ART, KEEPER_FIRE_TEXTURES, type KeeperFireArtRow } from '../config/keeper-fire-art.config';

/**
 * Ho-Oh's fire (owner R15: "Hooh talks about a fire, we should have an
 * animated campfire … Fiery, passionate, and glows"): the last fire of the
 * burned tower, which A2-1b's lines talk to ("(to the fire, quieter)",
 * "Do not come closer to the fire").
 *
 * A `{ prop }` goes at the end of its block, so a fire laid in the intro
 * would be gone before the challenge. This one belongs to the scene's
 * stage instead (`KeeperStage.lightFire`): a `{ fire: 'lit' }` direction
 * lights it, and it burns through the intro, the choice and the challenge
 * until `{ fire: 'out' }` (the outro, where Ho-Oh lets it go out) or the
 * stage comes down. Going out leaves the ring of stones, cold: "It is only
 * ash now."
 *
 * What burns: the objects dump's `Campfire.Flip` (a ring of stones with no
 * flame in it, `STORY_PROPS.campfire`) with flames drawn over it in code,
 * until the animated strip ships (`KEEPER_FIRE_ART`, whose brief is the art
 * request); then the strip plays in its place. Either way a glow breathes
 * round it and embers rise off it, on the lamps' smooth noise
 * (`lampNoise`), only faster. Under Reduce motion: a steady flame at its
 * rest height and a steady glow, no embers, no flicker.
 *
 * The frame is pure (`keeperFireFrame`, a function of the time and the
 * fire's seed), so a spec pins the flicker without a renderer.
 */

/** One tongue of flame this frame, world px from the fire's foot. */
export interface FireTongue {
    readonly dx: number;
    readonly height: number;
    readonly width: number;
    /** How far the tip leans, px. */
    readonly lean: number;
}

/** One ember this frame, world px from the fire's foot. */
export interface FireEmber {
    readonly dx: number;
    readonly dy: number;
    readonly alpha: number;
}

export interface KeeperFireFrame {
    readonly tongues: readonly FireTongue[];
    readonly glow: { readonly radius: number; readonly alpha: number };
    readonly embers: readonly FireEmber[];
}

/** The fire's seed: the same flicker on every client. */
export const KEEPER_FIRE_SEED = hashString('keeper-fire');

/**
 * One frame of the fire, `timeMs` into the scene, at `level` (1 burning,
 * 0 out). Reduce motion: the flame at rest, no embers.
 */
export function keeperFireFrame(timeMs: number, level: number, reducedMotion: boolean, seed = KEEPER_FIRE_SEED): KeeperFireFrame {
    const tune = BALANCE.keeperFire;
    const lit = clamp01(level);
    const t = (timeMs / 1000) * tune.flame.flickerHz;
    const noise = (x: number, salt: number) => (reducedMotion ? 0 : lampNoise(x, (seed ^ salt) >>> 0));
    const n = tune.flame.tongues;
    const tongues: FireTongue[] = [];
    for (let i = 0; i < n; i++) {
        // -1..1 across the ring: the middle tongues are the tallest.
        const across = n > 1 ? (i / (n - 1)) * 2 - 1 : 0;
        const rest = 1 - 0.45 * Math.abs(across);
        const flicker = 1 + tune.flame.flickerShare * noise(t + i * 7.1, 0x51 + i);
        const width = tune.flame.widthPx * (1 - 0.3 * Math.abs(across));
        tongues.push({
            dx: (across * tune.flame.spreadPx) / 2,
            height: tune.flame.heightPx * rest * flicker * lit,
            width: width * (0.4 + 0.6 * lit),
            lean: noise(t * 0.7 + i * 3.3, 0xa7 + i) * width * 0.5,
        });
    }
    const breathe = noise(t * 0.5, 0x91);
    const glow = {
        radius: tune.glow.radiusPx * (1 + tune.glow.flickerShare * breathe) * (0.3 + 0.7 * lit),
        alpha: tune.glow.alpha * (1 + 0.5 * tune.glow.flickerShare * breathe) * lit,
    };
    const embers: FireEmber[] = [];
    if (!reducedMotion && lit > 0) {
        const e = tune.embers;
        for (let i = 0; i < e.count; i++) {
            // Each ember on its own phase of one rise, from its own spot on the ring.
            const phase = (i * 0.618034) % 1;
            const p = (timeMs / e.lifeMs + phase) % 1;
            const from = ((i * 0.381966) % 1) * 2 - 1;
            embers.push({
                dx: (from * tune.flame.spreadPx) / 2 + Math.sin(timeMs / 260 + i * 1.7) * e.swayPx,
                dy: -tune.flame.heightPx * 0.4 - e.risePx * p,
                alpha: Math.sin(p * Math.PI) * lit,
            });
        }
    }
    return { tongues, glow, embers };
}

/** Draw the flames onto `g`, which sits at the fire's foot. */
function drawTongues(g: Phaser.GameObjects.Graphics, frame: KeeperFireFrame): void {
    const colors = BALANCE.keeperFire.flame.colors;
    // Outer color first on every tongue, then each brighter layer inside it, so the colors nest.
    colors.forEach((color, layer) => {
        const shrink = 1 - layer * 0.22;
        g.fillStyle(color, 1);
        for (const tongue of frame.tongues) {
            const h = tongue.height * shrink;
            if (h < 1) continue;
            const w = tongue.width * shrink;
            // A teardrop: wide at the belly, the tip leaning with the flicker.
            const tipX = tongue.dx + tongue.lean * shrink;
            const belly = -h * 0.3;
            g.fillTriangle(tongue.dx - w / 2, 0, tongue.dx - w * 0.6, belly, tipX, -h);
            g.fillTriangle(tongue.dx - w / 2, 0, tipX, -h, tongue.dx + w / 2, 0);
            g.fillTriangle(tongue.dx + w / 2, 0, tipX, -h, tongue.dx + w * 0.6, belly);
        }
    });
}

/** Draw the glow and the embers onto `g` (additive), which sits at the fire's foot. */
function drawLight(g: Phaser.GameObjects.Graphics, frame: KeeperFireFrame): void {
    const tune = BALANCE.keeperFire;
    const { radius, alpha } = frame.glow;
    if (alpha > 0.005 && radius > 1) {
        // The lamps' banded falloff: a few flat rings, brightest in the middle.
        const bands = tune.glow.bands;
        for (let i = bands; i >= 1; i--) {
            g.fillStyle(tune.glow.color, alpha / bands);
            g.fillEllipse(0, -tune.flame.heightPx * 0.3, ((radius * i) / bands) * 2, ((radius * i) / bands) * 1.4);
        }
    }
    const size = tune.embers.sizePx;
    for (const ember of frame.embers) {
        if (ember.alpha <= 0.02) continue;
        g.fillStyle(tune.embers.color, ember.alpha);
        g.fillRect(Math.round(ember.dx), Math.round(ember.dy), size, size);
    }
}

/** Half the stone ring's height (`Campfire.Flip` is 32×32, drawn centered on the fire's foot). */
const RING_HALF_PX = 16;

/** What a scene lends the fire. */
export type KeeperFireScene = Pick<Phaser.Scene, 'add' | 'tweens' | 'time'> & Partial<Pick<Phaser.Scene, 'anims'>>;

/**
 * How the fire gets its art off the CDN, lent by the scene that lights it
 * (`keeper-scene.ts`, over `story-backdrops.ts`'s loaders): this file never
 * imports the story's loaders itself, which would put it in their import
 * cycle.
 */
export interface KeeperFireArtLoader {
    /** Load the stone ring (`STORY_PROPS.campfire`); its texture key once loaded, else null. Never rejects. */
    ring(): Promise<string | null>;
    /** Load a strip of `frame`-sized frames from `path` under `key`; true once loaded. Never rejects. */
    strip(key: string, path: string, frame: { frameWidth: number; frameHeight: number }): Promise<boolean>;
}

export interface KeeperFireOptions {
    /** Reduce motion, read live (the in-game setting can change mid-scene). */
    readonly reducedMotion: () => boolean;
    /** Where its art comes from. */
    readonly loader: KeeperFireArtLoader;
    /** Which art it is drawn with; the shipped row's, by default. */
    readonly art?: KeeperFireArtRow;
}

/** A burning fire: put it `out` (the ring stays), or take it all down. */
export interface KeeperFire {
    /** Burning: lit and not yet put out. */
    readonly burning: boolean;
    /** Die down to the cold ring over `BALANCE.keeperFire.outMs` (at once under Reduce motion). */
    out(): Promise<void>;
    destroy(): void;
}

/** A fire with nothing to draw it on: it burns and goes out as a state only. */
function inertFire(): KeeperFire {
    let burning = true;
    return {
        get burning() {
            return burning;
        },
        out: async () => {
            burning = false;
        },
        destroy: () => {
            burning = false;
        },
    };
}

/** Load the art the fire is drawn with: the animated strip once shipped, else the stone ring (its texture key). */
async function loadFireArt(loader: KeeperFireArtLoader, art: KeeperFireArtRow): Promise<{ kind: 'animated' } | { kind: 'ring'; key: string } | null> {
    if (art.shipped) {
        const frame = { frameWidth: art.frameSize.w, frameHeight: art.frameSize.h };
        if (await loader.strip(KEEPER_FIRE_TEXTURES.animated, art.file, frame)) return { kind: 'animated' };
    }
    const key = await loader.ring();
    return key ? { kind: 'ring', key } : null;
}

/**
 * Light the fire at `foot` (world px, the ring's center on the floor),
 * y-sorted with the actors by that floor. Resolves once it is burning.
 * With no art at all (a slow link, a spec's stand-in) the drawn flames burn
 * on their own: the fire the lines talk to is never missing.
 */
export async function lightKeeperFire(
    scene: KeeperFireScene,
    foot: { readonly x: number; readonly y: number },
    opts: KeeperFireOptions,
): Promise<KeeperFire> {
    const tune = BALANCE.keeperFire;
    // A scene that cannot draw (a spec's stand-in): a fire that is only a state.
    if (typeof scene.add?.graphics !== 'function') return inertFire();
    const art = opts.art ?? KEEPER_FIRE_ART.animated;
    const loaded = await loadFireArt(opts.loader, art);
    const depth = dungeonActorDepth(foot.y);
    const objects: Phaser.GameObjects.GameObject[] = [];
    const fadeIn = (target: Phaser.GameObjects.GameObject & { setAlpha(value: number): unknown }) => {
        target.setAlpha(0);
        objects.push(target);
        scene.tweens.add({ targets: target, alpha: 1, duration: tune.fadeInMs });
    };
    let strip: Phaser.GameObjects.Sprite | null = null;
    if (loaded?.kind === 'ring') {
        // A hair behind a Pokémon on the same floor line, as every prop sorts.
        fadeIn(scene.add.image(foot.x, foot.y, loaded.key).setDepth(depth - 0.001));
    } else if (loaded?.kind === 'animated') {
        // The ring's bottom edge on the floor where `Campfire.Flip`'s is (the brief puts it on the strip's bottom row).
        strip = scene.add
            .sprite(foot.x, foot.y + RING_HALF_PX, KEEPER_FIRE_TEXTURES.animated, 0)
            .setOrigin(0.5, 1)
            .setDepth(depth - 0.0005);
        fadeIn(strip);
        if (scene.anims && !scene.anims.exists(KEEPER_FIRE_TEXTURES.loop)) {
            scene.anims.create({
                key: KEEPER_FIRE_TEXTURES.loop,
                frames: scene.anims.generateFrameNumbers(KEEPER_FIRE_TEXTURES.animated, { start: 0, end: art.frames - 1 }),
                frameRate: art.fps,
                repeat: -1,
            });
        }
        if (!opts.reducedMotion()) strip.play(KEEPER_FIRE_TEXTURES.loop);
    }
    const baseY = foot.y + tune.flame.baseDyPx;
    // The light over the ring and the floor (additive, under the flames), and the flames themselves.
    const light = scene.add.graphics().setPosition(foot.x, baseY).setDepth(depth - 0.0008).setBlendMode('ADD');
    const flames = strip ? null : scene.add.graphics().setPosition(foot.x, baseY).setDepth(depth - 0.0005);
    fadeIn(light);
    if (flames) fadeIn(flames);

    const state = { level: 1, burning: true };
    const started = scene.time.now;
    const draw = () => {
        if (!light.active) return;
        const frame = keeperFireFrame(scene.time.now - started, state.level, opts.reducedMotion());
        light.clear();
        drawLight(light, frame);
        if (flames?.active) {
            flames.clear();
            drawTongues(flames, frame);
        }
    };
    draw();
    // Redrawn every frame on the scene's own clock; a scene's tweens go with it at shutdown.
    const clock = scene.tweens.addCounter({ from: 0, to: 1, duration: 1000, repeat: -1, onUpdate: draw });

    const destroy = () => {
        clock.stop();
        state.burning = false;
        for (const object of objects) {
            scene.tweens.killTweensOf(object);
            if (object.active) object.destroy();
        }
        objects.length = 0;
    };

    return {
        get burning() {
            return state.burning;
        },
        out: async () => {
            if (!state.burning) return;
            state.burning = false;
            // The strip is the flames and its stones at once: it fades with the light.
            if (strip?.active) strip.stop();
            const ms = opts.reducedMotion() ? 0 : tune.outMs;
            if (ms <= 0) {
                state.level = 0;
                strip?.setAlpha(0);
            } else {
                if (strip) scene.tweens.add({ targets: strip, alpha: 0, duration: ms });
                await new Promise<void>(resolve => {
                    scene.tweens.add({ targets: state, level: 0, duration: ms, ease: 'Sine.easeIn', onComplete: () => resolve() });
                });
            }
            // Out: no flame left to draw, only the cold ring.
            clock.stop();
            draw();
        },
        destroy,
    };
}
