import type Phaser from 'phaser';
import { mixTint } from '../../../shared/lib/lighting/lighting-clock';
import { clamp01 } from '../../../shared/lib/util/clamp';
import { LANTERN_PALETTE, lanternFlicker } from '../lib/lantern-flame';
import { STORY_LIGHT_DEPTH } from './story-staging';
import { lanternGlowTexture, loadLanternArt, peekLanternArt, type LanternArt } from './story-lantern-art';

/**
 * The festival's lanterns on the water (doc 61 §5 item 18, doc 68 A2-4b,
 * doc 71 A4-4a), and the light they give the place.
 *
 * Each lantern is the paper lantern's art (`story-lantern-art.ts`), its
 * reflection under it on the water, and a soft glow behind it that
 * flickers like the candle inside (`lanternFlicker`, `lantern-flame.ts`): its strength, its size
 * and the paper's own warmth waver together, on three incommensurate beats,
 * so no two lanterns breathe in step (owner, R14 point 30: "better lighting
 * like flickering lights"). Where the art does not come, a lantern is drawn
 * as it was before, paper shapes over a glow, so the scene still plays.
 *
 * Two ways to set them: `launch` lights each from dark where its owner put
 * it in, then drifts it out and bobs it (the festival scenes), or with
 * `settled` puts each straight where it rests, already lit (the lanterns
 * still on the pond for the rest of the festival day, `festival-afterglow.ts`).
 * Under reduced motion nothing drifts, bobs, blooms, rises or flickers.
 */

/**
 * A lantern on the water: warm paper, lit above the night tint so it reads
 * as light. `blank` is the white paper of a lantern with nothing written on
 * it (Jirachi's and the Partner's, doc 68 A2-4b); `dark` is the paper before
 * its candle is lit; `ink` is the name written on the rest (the shapes'
 * stroke where the art does not come). A `bright` one (the Partner's full
 * lantern, doc 71 A4-4a) throws a wider, stronger glow than any other on the
 * water.
 */
export const LANTERN = {
    ...LANTERN_PALETTE,
    /** The art's body is drawn at this scale: 20 source px to 10 world px. */
    scale: 0.5,
    /** Half the paper's width as drawn, in world px (the art's body at `scale`, and the shapes' too). */
    radius: 5,
    /** How far a lantern set with no `drift` of its own drifts (up the screen), in world px. */
    drift: 26,
    durationMs: 9000,
    /** From dark to lit: the glow blooms from `bloomFrom` of its size over this. */
    lightMs: 700,
    bloomFrom: 0.3,
    /** The glow's radius, in paper half-widths. */
    glowRadii: 3.2,
    /** The glow's steady alpha once lit (the bloom ends there), and the flicker's peak. */
    glowAlpha: 0.55,
    flickerAlpha: 0.8,
    /** The flicker's low, as a share of `glowAlpha`. */
    flickerLow: 0.7,
    /** How much the glow's size wavers with the flame, either way. */
    flickerScale: 0.08,
    /** The paper at the flame's lowest (a multiply tint: white is the paper as drawn). */
    flickerPaper: 0xffd2b0,
    /** The reflection: its alpha, and how far under the lantern its top sits (in paper heights). */
    reflectionAlpha: 0.32,
    reflectionDrop: 0.85,
    /** How high a lantern bobs on the water, and how long one bob takes. */
    bobPx: 1.5,
    bobMs: 1100,
    /** A `bright` lantern's glow: this much wider, and its steady and flicker alphas. */
    brightGlowScale: 1.8,
    brightGlowAlpha: 0.8,
    brightFlickerAlpha: 1,
} as const;

/**
 * The light the lanterns give the place as more of them are lit: a warm
 * glow over the water, and the sky (the top of the view) brightening above
 * the night tint. Each reaches its alpha when `expected` lanterns are lit.
 */
export const LANTERN_LIGHT = {
    pondColor: 0xffb45a,
    pondAlpha: 0.22,
    skyColor: 0xffb870,
    /** The sky's three bands, top first: each one's share of the view's height. */
    skyBands: [0.2, 0.35, 0.5],
    skyAlpha: 0.06,
    riseMs: 1200,
} as const;

/**
 * `Phaser.BlendModes.ADD`, spelled out because this module imports Phaser
 * for types only (`story-lanterns.spec.ts` holds it to Phaser's own enum).
 */
export const BLEND_ADD = 1;

/** One lantern set on the water: where, which way it drifts, and whether it is blank. */
export interface LanternLaunch {
    x: number;
    y: number;
    /** World px it drifts once lit; the default is `LANTERN.drift` up the screen. */
    drift?: { x: number; y: number };
    /** Nothing written on it: white paper, no ink. */
    blank?: boolean;
    /** The brightest on the water: a wider, stronger glow (`LANTERN.bright*`). */
    bright?: boolean;
}

/** One lantern on the water, as a spec or a probe reads it. */
export interface LanternState {
    /** Where it was set, and where it ends its drift. */
    setAt: { x: number; y: number };
    restsAt: { x: number; y: number };
    blank: boolean;
    bright: boolean;
}

/** A lantern's flame this frame, for a map that is lit by it. */
export interface LanternFlame {
    readonly x: number;
    readonly y: number;
    readonly level: number;
    readonly bright: boolean;
}

export interface LanternWater {
    /**
     * Set lanterns on the water, `staggerMs` apart: each one lights from
     * dark (its glow blooms), then drifts out and bobs, and the place's light
     * rises with them. Resolves once the last one is lit (at once under
     * reduced motion, where they appear lit where they end, still), or when
     * the water is destroyed first. `settled`: each appears lit where it
     * rests and bobs there (still under reduced motion), and the light is at
     * its level at once.
     */
    launch(lanterns: readonly LanternLaunch[], opts?: { staggerMs?: number; settled?: boolean }): Promise<void>;
    /** Every lantern set so far, in order. */
    lanterns(): readonly LanternState[];
    /** Each flame as it is now: where it floats, and how strongly it burns (0 dark, 1 lit). None once destroyed. */
    flames(): readonly LanternFlame[];
    destroy(): void;
}

/** What a pond's light is drawn over: an ellipse round the water, in world px. */
export interface LanternPond {
    x: number;
    y: number;
    radiusX: number;
    radiusY: number;
}

export interface LanternWaterOptions {
    pond?: LanternPond;
    expected?: number;
    reducedMotion?: boolean;
    /**
     * The lanterns' depth; the pond's light goes one under. The story's
     * (`STORY_LIGHT_DEPTH + 2`, over the night tint) by default; a lantern
     * left on a map (the afterglow) passes a map depth, under the walkers.
     */
    depth?: number;
    /**
     * The glow's color (`LANTERN.glow`, a pale gold, by default). Added over
     * blue water a pale one reads cream with a green rim, so the sea's
     * lanterns pass a red.
     */
    glowColor?: number;
    /** Brighten the top of the view as they are lit (the festival's night tint). On by default. */
    sky?: boolean;
    /**
     * 0..1, read every frame: how strongly the lanterns' light shows, where
     * it follows the town's own (the afterglow: faint by day, full at night).
     * Absent, always full.
     */
    glowLevel?: () => number;
}

/** A layer of the place's light: a sky band, or the pond's glow. */
type LightLayer = Phaser.GameObjects.Shape | Phaser.GameObjects.Image;

/** One built lantern, as the flicker moves it. */
interface LitLantern {
    seed: number;
    /** The lantern as it floats: the glow and the paper are its children. */
    body: { readonly x: number; readonly y: number };
    bright: boolean;
    glow: Phaser.GameObjects.Image | Phaser.GameObjects.Arc;
    /** The glow's scale at rest (an image is drawn at its display size). */
    glowScale: number;
    glowAlpha: number;
    flickerAlpha: number;
    paper: Phaser.GameObjects.Image | null;
    /** True once lit: the bloom has finished and the flicker owns the glow. */
    lit: boolean;
}

/**
 * The festival's water (doc 61 §5 item 18, doc 68 A2-4b): lanterns set one
 * by one at their owners' spots, and the light they give the place. Nothing
 * is rolled; every position is the caller's, so every screen sees the same
 * pond. Under reduced motion nothing drifts, bobs, blooms, rises or
 * flickers: each lantern appears lit at its resting place and the light is
 * at its level.
 */
export function setLanterns(scene: Phaser.Scene, opts: LanternWaterOptions = {}): LanternWater {
    const still = opts.reducedMotion === true;
    const expected = Math.max(1, opts.expected ?? 1);
    const depth = opts.depth ?? STORY_LIGHT_DEPTH + 2;
    const glowLevel = opts.glowLevel;
    const glowColor = opts.glowColor ?? LANTERN.glow;
    const parts: Phaser.GameObjects.GameObject[] = [];
    const states: LanternState[] = [];
    const lit: LitLantern[] = [];
    const pending = new Set<() => void>();
    let destroyed = false;

    // The art: in the cache already (the scene preloads it), never (a scene
    // double), or on its way, when each lantern waits for it.
    let art: LanternArt | null | undefined = peekLanternArt(scene);
    const artReady: Promise<LanternArt | null> =
        art === undefined ? loadLanternArt(scene).then(loaded => (art = loaded)) : Promise.resolve(art);
    const glowKey = lanternGlowTexture(scene);

    const camera = scene.cameras.main;
    const zoom = camera.zoom || 1;
    // A scroll-factor-0 layer is drawn through the zoom about the view's
    // center, so the visible top is up from the center by half the height
    // over the zoom.
    const viewTop = camera.height / 2 - camera.height / (2 * zoom);
    const viewHeight = camera.height / zoom;
    const sky =
        opts.sky === false
            ? []
            : LANTERN_LIGHT.skyBands.map(share =>
                  scene.add
                      .rectangle(camera.width / 2, viewTop + (viewHeight * share) / 2, camera.width * 2, viewHeight * share, LANTERN_LIGHT.skyColor)
                      .setScrollFactor(0)
                      .setDepth(STORY_LIGHT_DEPTH + 1)
                      .setAlpha(0),
              );
    parts.push(...sky);
    // The pond's light: the glow's soft falloff stretched over the water,
    // never a flat oval with an edge (a plain ellipse only where there is no
    // glow texture, a scene double).
    const pond = opts.pond;
    const pondGlow: LightLayer | undefined = !pond
        ? undefined
        : glowKey
          ? scene.add
                .image(pond.x, pond.y, glowKey)
                .setDisplaySize(pond.radiusX * 2, pond.radiusY * 2)
                .setTint(LANTERN_LIGHT.pondColor)
                .setBlendMode(BLEND_ADD)
                .setDepth(depth - 1)
                .setAlpha(0)
          : scene.add.ellipse(pond.x, pond.y, pond.radiusX * 2, pond.radiusY * 2, LANTERN_LIGHT.pondColor).setDepth(depth - 1).setAlpha(0);
    if (pondGlow) parts.push(pondGlow);

    /** Each light layer and the alpha it is at with every expected lantern lit. */
    const lightLayers = (): [LightLayer, number][] => {
        const share = Math.min(1, states.length / expected);
        return [
            ...sky.map(band => [band, LANTERN_LIGHT.skyAlpha * share] as [LightLayer, number]),
            ...(pondGlow ? [[pondGlow, LANTERN_LIGHT.pondAlpha * share] as [LightLayer, number]] : []),
        ];
    };
    let lightTargets: [LightLayer, number][] = [];
    const raiseLight = (settled: boolean): void => {
        lightTargets = lightLayers();
        for (const [layer, alpha] of lightTargets) {
            // A followed light (the afterglow) is set every frame instead.
            if (still || settled || glowLevel) {
                layer.setAlpha(alpha * (glowLevel ? clamp01(glowLevel()) : 1));
                continue;
            }
            scene.tweens.killTweensOf(layer);
            scene.tweens.add({ targets: layer, alpha, duration: LANTERN_LIGHT.riseMs, ease: 'Sine.easeOut' });
        }
    };

    /** The flame, every frame: each lit glow and its paper waver; a followed light follows. */
    const tick = (time: number): void => {
        if (destroyed) return;
        const level = glowLevel ? clamp01(glowLevel()) : 1;
        if (glowLevel) for (const [layer, alpha] of lightTargets) layer.setAlpha(alpha * level);
        for (const lantern of lit) {
            if (!lantern.lit) continue;
            if (still) {
                if (glowLevel) lantern.glow.setAlpha(lantern.glowAlpha * level);
                continue;
            }
            const flame = lanternFlicker(time, lantern.seed);
            const low = lantern.glowAlpha * LANTERN.flickerLow;
            lantern.glow.setAlpha((low + (lantern.flickerAlpha - low) * flame) * level);
            lantern.glow.setScale(lantern.glowScale * (1 + LANTERN.flickerScale * (flame - 0.5) * 2));
            lantern.paper?.setTint(mixTint(LANTERN.flickerPaper, 0xffffff, flame));
        }
    };
    scene.events?.on?.('update', tick);

    const setOne = (lantern: LanternLaunch, index: number, delay: number, settled: boolean): Promise<void> => {
        const drift = lantern.drift ?? { x: 0, y: -LANTERN.drift };
        const rest = { x: lantern.x + drift.x, y: lantern.y + drift.y };
        const blank = lantern.blank === true;
        const bright = lantern.bright === true;
        states.push({ setAt: { x: lantern.x, y: lantern.y }, restsAt: rest, blank, bright });
        if (art !== undefined) return build(lantern, index, delay, settled, rest, art);
        return new Promise<void>(resolve => {
            const done = () => {
                pending.delete(done);
                resolve();
            };
            pending.add(done);
            void artReady.then(loaded => (destroyed ? undefined : build(lantern, index, delay, settled, rest, loaded))).then(done);
        });
    };

    const build = (
        lantern: LanternLaunch,
        index: number,
        delay: number,
        settled: boolean,
        rest: { x: number; y: number },
        loaded: LanternArt | null,
    ): Promise<void> => {
        const blank = lantern.blank === true;
        const bright = lantern.bright === true;
        const glowAlpha = bright ? LANTERN.brightGlowAlpha : LANTERN.glowAlpha;
        const flickerAlpha = bright ? LANTERN.brightFlickerAlpha : LANTERN.flickerAlpha;
        // Lit from the start: reduced motion, or a lantern already on the water.
        const atRest = still || settled;
        const level = glowLevel ? clamp01(glowLevel()) : 1;
        const at = atRest ? rest : { x: lantern.x, y: lantern.y };
        const glowRadius = LANTERN.radius * LANTERN.glowRadii * (bright ? LANTERN.brightGlowScale : 1);

        let glow: Phaser.GameObjects.Image | Phaser.GameObjects.Arc;
        let glowScale = 1;
        if (glowKey) {
            const image = scene.add.image(0, 0, glowKey).setBlendMode(BLEND_ADD).setTint(glowColor);
            image.setDisplaySize(glowRadius * 2, glowRadius * 2);
            glowScale = image.scaleX;
            glow = image;
        } else {
            glow = scene.add.circle(0, 0, glowRadius, glowColor, 1);
        }
        glow.setAlpha(atRest ? glowAlpha * level : 0);
        if (!atRest) glow.setScale(glowScale * LANTERN.bloomFrom);

        // What lights: the art (and its reflection), or the shapes where it did not come.
        const children: Phaser.GameObjects.GameObject[] = [];
        const fades: Phaser.GameObjects.GameObject[] = [];
        let paper: Phaser.GameObjects.Image | null = null;
        if (loaded) {
            const texture = blank && loaded.blank ? loaded.blank : loaded.texture;
            const frame = blank && loaded.blank ? undefined : loaded.frame;
            const drawnHeight = loaded.height * LANTERN.scale;
            const reflection = scene.add
                .image(0, drawnHeight * LANTERN.reflectionDrop, texture, frame)
                .setScale(LANTERN.scale)
                .setFlipY(true)
                .setAlpha(atRest ? LANTERN.reflectionAlpha : 0);
            paper = scene.add.image(0, 0, texture, frame).setScale(LANTERN.scale).setAlpha(atRest ? 1 : 0);
            children.push(reflection, glow, paper);
            fades.push(paper);
            if (!atRest) {
                scene.tweens.add({ targets: reflection, alpha: LANTERN.reflectionAlpha, duration: LANTERN.lightMs, delay, ease: 'Sine.easeOut' });
            }
        } else {
            const w = LANTERN.radius * 2;
            const h = LANTERN.radius * 2 + 1;
            const dark = scene.add.rectangle(0, 0, w, h, LANTERN.dark).setAlpha(0.9);
            const shape = scene.add.rectangle(0, 0, w, h, blank ? LANTERN.blank : LANTERN.color).setAlpha(atRest ? 0.95 : 0);
            // The name written on it: a stroke of ink down the paper, none on a blank one.
            const ink = blank ? undefined : scene.add.rectangle(0, 0, 1, h - 2, LANTERN.ink).setAlpha(atRest ? 0.85 : 0);
            children.push(glow, dark, shape, ...(ink ? [ink] : []));
            fades.push(shape, ...(ink ? [ink] : []));
        }
        const body = scene.add.container(at.x, at.y, children).setDepth(depth);
        parts.push(body, ...children);
        const entry: LitLantern = { seed: index + 1, body, bright, glow, glowScale, glowAlpha, flickerAlpha, paper, lit: atRest };
        lit.push(entry);

        const bob = (): void => {
            scene.tweens.add({
                targets: children,
                y: `-=${LANTERN.bobPx}`,
                duration: LANTERN.bobMs + index * 90,
                yoyo: true,
                repeat: -1,
                ease: 'Sine.easeInOut',
            });
        };
        if (still) return Promise.resolve();
        if (settled) {
            bob();
            return Promise.resolve();
        }
        return new Promise<void>(resolve => {
            const done = () => {
                pending.delete(done);
                resolve();
            };
            pending.add(done);
            scene.tweens.add({ targets: glow, alpha: glowAlpha * level, scale: glowScale, duration: LANTERN.lightMs, delay, ease: 'Sine.easeOut' });
            scene.tweens.add({
                targets: fades,
                alpha: loaded ? 1 : 0.95,
                duration: LANTERN.lightMs,
                delay,
                ease: 'Sine.easeOut',
                onComplete: () => {
                    if (destroyed) return;
                    // Out across the water, bobbing, the flame taking the glow.
                    scene.tweens.add({
                        targets: body,
                        x: rest.x,
                        y: rest.y,
                        duration: LANTERN.durationMs + index * 400,
                        ease: 'Sine.easeOut',
                    });
                    bob();
                    entry.lit = true;
                    done();
                },
            });
        });
    };

    const water: LanternWater = {
        launch: async (lanterns, launchOpts = {}) => {
            if (destroyed || lanterns.length === 0) return;
            const settled = launchOpts.settled === true;
            const stagger = still || settled ? 0 : launchOpts.staggerMs ?? 350;
            const first = states.length;
            const lighting = lanterns.map((lantern, i) => setOne(lantern, first + i, i * stagger, settled));
            raiseLight(settled);
            await Promise.all(lighting);
        },
        lanterns: () => states.map(state => ({ ...state })),
        flames: () =>
            destroyed ? [] : lit.map(({ body, bright, glow, glowAlpha }) => ({ x: body.x, y: body.y, level: clamp01(glow.alpha / glowAlpha), bright })),
        destroy: () => {
            if (destroyed) return;
            destroyed = true;
            scene.events?.off?.('update', tick);
            scene.events?.off?.('shutdown', water.destroy);
            for (const part of parts) {
                scene.tweens.killTweensOf(part);
                part.destroy();
            }
            parts.length = 0;
            lit.length = 0;
            for (const resolve of [...pending]) resolve();
            pending.clear();
        },
    };
    // A scene that shuts down with lanterns still up takes them with it.
    scene.events?.once?.('shutdown', water.destroy);
    return water;
}
