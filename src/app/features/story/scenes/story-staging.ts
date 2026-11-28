import type Phaser from 'phaser';
import type { StoryLine } from '../ui/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryScript } from '../lib/story-script';

/**
 * The town-scene staging kit for Act 2 and after (doc 68 §0: "cutscenes use
 * what we have": the day cycle, fades to black over ambient sound, and a
 * painting of the place with narrated subtitles where there is no map).
 *
 * Four pieces, each used by more than one scene:
 *
 * - **Line tables** (`SceneLine`, `castLines`): a scene's lines as data,
 *   `{ who, key, emotion }`, where `who` is the hero, the Partner, the
 *   narrator or one of the scene's own cast by id. The scene file exports
 *   its table so the story browser's Script tab imports it rather than
 *   copying it (`story-script-catalog.ts`), the Jirachi's Week pattern.
 * - **Light** (`lightScene`): a dawn, dusk or night tint over the live map,
 *   and rain, the Tier 1 staging the bell vignette and Jirachi's Week use.
 * - **Lanterns** (`setLanterns`): paper lanterns set on the water, lit
 *   from dark, drifting out and bobbing, and the light they give the place,
 *   the festival scene helper (doc 61 §5 item 18, doc 68 A2-4b, doc 71
 *   A4-4a).
 * - **Black** (`overBlack`): the screen held black (with a light that can
 *   flare in it) while the dialog box narrates, with a painting of the place
 *   over the black (`backdrop`; scenes call `overBackdrop` in
 *   `story-backdrops.ts`, and the black alone shows only while a painting
 *   fails to load).
 *
 * Every full-screen layer here has scroll factor 0 and is sized twice the
 * camera so any zoom covers the view (the lanterns and a pond's glow stand
 * on the map, in world px), and every piece has a `destroy()`: a scene
 * takes its staging down in a `finally`.
 */

// ─── line tables ───

/** Who says a line: the cast, the narrator, or one of the scene's own speakers by id. */
export type SceneSpeaker = 'hero' | 'partner' | 'narrator' | (string & {});

export interface SceneLine {
    who: SceneSpeaker;
    key: string;
    emotion?: string;
}

/** A speaker of the scene's own (`who` other than hero/partner/narrator). */
export interface SceneCastMember {
    species: string;
    dexNo: number;
    /** A proper name ('Nib'); the species' display name otherwise. */
    name?: string;
}

/** Build a line for one speaker. */
export const sceneLine =
    (who: SceneSpeaker) =>
    (key: string, emotion?: string): SceneLine => ({ who, key, ...(emotion ? { emotion } : {}) });

/**
 * Resolve a line table through the keyed pipeline: the hero and the Partner
 * from the live cast, the narrator unattributed, everyone else from `cast`
 * (an id the table names but `cast` lacks speaks as the narrator, so a gap
 * shows as an unattributed line, never a crash).
 */
export function castLines(
    script: StoryScript,
    cast: Readonly<Record<string, SceneCastMember>>,
    speciesName: (species: string) => string,
): (table: readonly SceneLine[]) => StoryLine[] {
    return table =>
        table.map(line => {
            switch (line.who) {
                case 'hero':
                    return script.hero(line.key, line.emotion);
                case 'partner':
                    return script.partner(line.key, line.emotion);
                case 'narrator':
                    return script.narrator(line.key);
                default: {
                    const member = cast[line.who];
                    if (!member) return script.narrator(line.key);
                    return script.as({
                        species: member.species,
                        dexNo: member.dexNo,
                        name: member.name ?? speciesName(member.species),
                    })(line.key, line.emotion);
                }
            }
        });
}

// ─── light ───

/** `heat`: the harsh white sun of the two weathers (doc 68 §2.5). */
export type StoryLight = 'day' | 'dawn' | 'dusk' | 'night' | 'heat';

/** The tint layers per light, bottom first. Dusk and night match Jirachi's Week. */
export const STORY_LIGHT_TINTS: Readonly<Record<Exclude<StoryLight, 'day'>, readonly { color: number; alpha: number }[]>> = {
    dawn: [
        { color: 0xffc89a, alpha: 0.18 },
        { color: 0x3a4a7a, alpha: 0.18 },
    ],
    dusk: [
        { color: 0xff8a4a, alpha: 0.22 },
        { color: 0x2a1a4a, alpha: 0.25 },
    ],
    night: [{ color: 0x0b1240, alpha: 0.45 }],
    heat: [
        { color: 0xffb347, alpha: 0.14 },
        { color: 0xfff4c8, alpha: 0.1 },
    ],
};

/** The staging's depths: above the map and its actors (40), under the dialog (DOM). */
export const STORY_LIGHT_DEPTH = 9000;

export interface StagedLight {
    destroy(): void;
}

/**
 * Light the live map for a scene: a tint, and rain when asked. Under
 * reduced motion the rain is a still sheet of streaks, never a moving one.
 */
export function lightScene(
    scene: Phaser.Scene,
    light: StoryLight,
    opts: { rain?: boolean; reducedMotion?: boolean } = {},
): StagedLight {
    const camera = scene.cameras.main;
    const parts: Phaser.GameObjects.GameObject[] = [];
    if (light !== 'day') {
        STORY_LIGHT_TINTS[light].forEach((layer, i) =>
            parts.push(
                scene.add
                    .rectangle(camera.width / 2, camera.height / 2, camera.width * 2, camera.height * 2, layer.color)
                    .setScrollFactor(0)
                    .setDepth(STORY_LIGHT_DEPTH + i)
                    .setAlpha(layer.alpha),
            ),
        );
    }
    if (opts.rain) parts.push(...addRain(scene, opts.reducedMotion === true));
    return {
        destroy: () => {
            for (const part of parts) {
                scene.tweens.killTweensOf(part);
                part.destroy();
            }
            parts.length = 0;
        },
    };
}

/** How many streaks, and how fast they fall (px per second, screen space). */
export const RAIN = { streaks: 70, fallPxPerS: 520, color: 0xa8c4ff, alpha: 0.45 } as const;

function addRain(scene: Phaser.Scene, still: boolean): Phaser.GameObjects.Rectangle[] {
    const camera = scene.cameras.main;
    const width = camera.width * 2;
    const height = camera.height * 2;
    const left = camera.width / 2 - width / 2;
    const top = camera.height / 2 - height / 2;
    const streaks: Phaser.GameObjects.Rectangle[] = [];
    for (let i = 0; i < RAIN.streaks; i++) {
        // Spread by a fixed lattice, not Math.random: the scene's look is
        // the same on every screen and in every spec.
        const x = left + ((i * 137) % 1000) / 1000 * width;
        const y = top + ((i * 389) % 1000) / 1000 * height;
        const streak = scene.add
            .rectangle(x, y, 1, 7, RAIN.color)
            .setScrollFactor(0)
            .setDepth(STORY_LIGHT_DEPTH + 5)
            .setAlpha(RAIN.alpha)
            .setAngle(12);
        if (!still) {
            const distance = top + height - y;
            scene.tweens.add({
                targets: streak,
                y: top + height,
                x: x - distance * 0.2,
                duration: (distance / RAIN.fallPxPerS) * 1000,
                onComplete: () => {
                    if (!streak.active) return;
                    streak.setPosition(x, top);
                    scene.tweens.add({
                        targets: streak,
                        y: top + height,
                        x: x - height * 0.2,
                        duration: (height / RAIN.fallPxPerS) * 1000,
                        repeat: -1,
                    });
                },
            });
        }
        streaks.push(streak);
    }
    return streaks;
}

// ─── black ───

/** A point on a backdrop painting, in its own pixels (0..320 × 0..180 for the story paintings). */
export interface BackdropPoint {
    x: number;
    y: number;
}

/** Something `HeldBlack.place` can pin over the painting: a prop image, an actor's sprite. */
export type BackdropPlaceable = Phaser.GameObjects.Image | Phaser.GameObjects.Sprite;

/**
 * The depth an effect drawn over a painting takes to sit under its cast
 * (the film's rule: particles go behind the Pokémon they belong to): above
 * the painting, below what `HeldBlack.place` pins at its default depth.
 */
export const BACKDROP_UNDER_CAST_DEPTH = STORY_LIGHT_DEPTH + 10.55;

export interface HeldBlack {
    /** True when a painting is showing (`opts.backdrop` loaded); false on plain black. */
    readonly hasBackdrop: boolean;
    /**
     * Pin `obj` over the painting at `at` (painting pixels; the object's own
     * origin lands there), scaled with the painting times `opts.scale`, and
     * fade it in over `opts.inMs`. Above the painting, under the flares; the
     * held black owns it from here (fades it on `lift`, destroys it with the
     * rest). On plain black there is nothing to stand on: `obj` is destroyed
     * and false comes back.
     */
    place(obj: BackdropPlaceable, at: BackdropPoint, opts?: { scale?: number; inMs?: number; depth?: number }): Promise<boolean>;
    /**
     * Where a painting point is on screen, for something drawn over the
     * painting that is not a placed image (a legendary's rings,
     * `legend-rings.ts`), at scroll factor 0 like everything here. Null on
     * plain black.
     */
    screenPoint(at: BackdropPoint): { x: number; y: number } | null;
    /** Tween a placed object to another painting point (a rise, a sink, an exit), then resolve. */
    moveTo(obj: BackdropPlaceable, at: BackdropPoint, ms: number, opts?: { alpha?: number }): Promise<void>;
    /** A light flaring in the dark (a lighthouse, a lantern): up, held, and out. */
    flare(color: number, opts?: { peak?: number; inMs?: number; holdMs?: number; outMs?: number }): Promise<void>;
    /** Lift the black over `ms`, then take it down. */
    lift(ms?: number): Promise<void>;
    destroy(): void;
}

/**
 * The image scale that covers `camera`'s view with `image` at a whole number
 * of canvas pixels per image pixel. A scroll-factor-0 object is still drawn
 * through the camera's zoom, so the whole number is the scale times the
 * zoom; the scale is that number over the zoom.
 */
export function wholePixelCoverScale(
    camera: { width: number; height: number; zoom: number },
    image: { width: number; height: number },
): number {
    const zoom = camera.zoom || 1;
    const cover = Math.max(camera.width / image.width, camera.height / image.height);
    // The epsilon keeps an exact fit (1920 / 320 = 6) from rounding up to 7.
    return Math.max(1, Math.ceil(cover - 1e-6)) / zoom;
}

/**
 * Hold the screen black for a narrated beat, and with `opts.backdrop` the
 * place's painting over the black. Scenes reach it through `overBackdrop`
 * (`story-backdrops.ts`), so the plain black shows only while a painting
 * fails to load. Resolves once the black is fully up; the dialog box is DOM,
 * so it stays readable over it.
 */
export async function overBlack(
    scene: Phaser.Scene,
    inMs = 600,
    opts: { backdrop?: string } = {},
): Promise<HeldBlack> {
    const camera = scene.cameras.main;
    const sheet = (color: number, depth: number) =>
        scene.add
            .rectangle(camera.width / 2, camera.height / 2, camera.width * 2, camera.height * 2, color)
            .setScrollFactor(0)
            .setDepth(depth)
            .setAlpha(0);
    const black = sheet(0x000000, STORY_LIGHT_DEPTH + 10);
    // A painted place over the black (`story-backdrops.ts`), when its
    // texture is loaded, under the flares so a lighthouse can still flare in
    // it. It covers the view at a WHOLE number of canvas pixels per painting
    // pixel (the smallest that covers: 6 at 16:9, a little more on a wider
    // screen), so no painting pixel is drawn fractionally; the game samples
    // NEAREST (`pixelArt: true`), so there is no smoothing either.
    const backdrop = opts.backdrop && scene.textures?.exists(opts.backdrop)
        ? scene.add.image(camera.width / 2, camera.height / 2, opts.backdrop).setScrollFactor(0).setDepth(STORY_LIGHT_DEPTH + 10.5).setAlpha(0)
        : undefined;
    if (backdrop) backdrop.setScale(wholePixelCoverScale(camera, backdrop));
    const glows: Phaser.GameObjects.Rectangle[] = [];
    const placed: BackdropPlaceable[] = [];
    // Painting pixels to the screen-space position a scroll-factor-0 object
    // takes: the painting is centred on the camera and scaled by its own
    // scale, so a point keeps its place on the painting at any zoom.
    const toScreen = (at: BackdropPoint) => ({
        x: camera.width / 2 + (at.x - (backdrop?.width ?? 0) / 2) * (backdrop?.scaleX ?? 1),
        y: camera.height / 2 + (at.y - (backdrop?.height ?? 0) / 2) * (backdrop?.scaleY ?? 1),
    });
    const tween = (targets: object, props: object, duration: number) =>
        new Promise<void>(resolve => {
            if (duration <= 0) {
                Object.assign(targets, props);
                resolve();
                return;
            }
            scene.tweens.add({ targets, ...props, duration, onComplete: () => resolve() });
        });
    await tween(black, { alpha: 1 }, inMs);
    if (backdrop) await tween(backdrop, { alpha: 1 }, inMs);
    return {
        hasBackdrop: backdrop !== undefined,
        place: async (obj, at, opts = {}) => {
            if (!backdrop || !backdrop.active) {
                obj.destroy();
                return false;
            }
            const point = toScreen(at);
            obj.setScrollFactor(0)
                .setDepth(STORY_LIGHT_DEPTH + 10.5 + (opts.depth ?? 0.1))
                .setPosition(point.x, point.y)
                .setAlpha(0);
            obj.setScale(backdrop.scaleX * (opts.scale ?? 1));
            placed.push(obj);
            await tween(obj, { alpha: 1 }, opts.inMs ?? 400);
            return true;
        },
        screenPoint: at => (backdrop?.active ? toScreen(at) : null),
        moveTo: async (obj, at, ms, opts = {}) => {
            if (!placed.includes(obj) || !obj.active) return;
            const point = toScreen(at);
            await tween(obj, { x: point.x, y: point.y, ...(opts.alpha !== undefined ? { alpha: opts.alpha } : {}) }, ms);
        },
        flare: async (color, opts = {}) => {
            const glow = sheet(color, STORY_LIGHT_DEPTH + 11);
            glows.push(glow);
            await tween(glow, { alpha: opts.peak ?? 0.55 }, opts.inMs ?? 500);
            if (opts.holdMs) await new Promise(resolve => scene.time.delayedCall(opts.holdMs!, resolve));
            await tween(glow, { alpha: 0 }, opts.outMs ?? 900);
        },
        lift: async (ms = 700) => {
            const live = placed.filter(obj => obj.active);
            await Promise.all([
                tween(black, { alpha: 0 }, ms),
                ...(backdrop ? [tween(backdrop, { alpha: 0 }, ms)] : []),
                ...live.map(obj => tween(obj, { alpha: 0 }, ms)),
            ]);
            black.destroy();
            backdrop?.destroy();
            for (const obj of placed) obj.destroy();
            placed.length = 0;
            for (const glow of glows) glow.destroy();
        },
        destroy: () => {
            scene.tweens.killTweensOf(black);
            black.destroy();
            if (backdrop) {
                scene.tweens.killTweensOf(backdrop);
                backdrop.destroy();
            }
            for (const obj of placed) {
                scene.tweens.killTweensOf(obj);
                obj.destroy();
            }
            placed.length = 0;
            for (const glow of glows) {
                scene.tweens.killTweensOf(glow);
                glow.destroy();
            }
        },
    };
}

// ─── lanterns ───

/**
 * A lantern on the water: warm paper, lit above the night tint so it reads
 * as light. `blank` is the white paper of a lantern with nothing written on
 * it (Jirachi's and the Partner's, doc 68 A2-4b); `dark` is the paper before
 * its candle is lit; `ink` is the name written on the rest. A `bright` one
 * (the Partner's full lantern, doc 71 A4-4a) throws a wider, stronger glow
 * than any other on the water.
 */
export const LANTERN = {
    color: 0xffc46b,
    blank: 0xfff4dc,
    dark: 0x2b2118,
    ink: 0x6a3b1a,
    glow: 0xffe2a8,
    /** Half the paper's width, in world px. */
    radius: 3,
    /** How far a lantern set with no `drift` of its own drifts (up the screen), in world px. */
    drift: 26,
    durationMs: 9000,
    /** From dark to lit: the glow blooms from `bloomFrom` of its size over this. */
    lightMs: 700,
    bloomFrom: 0.3,
    /** The glow's steady alpha once lit, and the flicker it breathes to. */
    glowAlpha: 0.35,
    flickerAlpha: 0.45,
    /** How high a lantern bobs on the water, and how long one bob takes. */
    bobPx: 1.5,
    bobMs: 1100,
    /** A `bright` lantern's glow: this much wider, and its steady and flicker alphas. */
    brightGlowScale: 1.8,
    brightGlowAlpha: 0.6,
    brightFlickerAlpha: 0.75,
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

export interface LanternWater {
    /**
     * Set lanterns on the water, `staggerMs` apart: each one lights from
     * dark (its glow blooms), then drifts out and bobs, and the place's light
     * rises with them. Resolves once the last one is lit (at once under
     * reduced motion, where they appear lit where they end, still), or when
     * the water is destroyed first.
     */
    launch(lanterns: readonly LanternLaunch[], opts?: { staggerMs?: number }): Promise<void>;
    /** Every lantern set so far, in order. */
    lanterns(): readonly LanternState[];
    destroy(): void;
}

/** What a pond's light is drawn over: an ellipse round the water, in world px. */
export interface LanternPond {
    x: number;
    y: number;
    radiusX: number;
    radiusY: number;
}

/**
 * The festival's water (doc 61 §5 item 18, doc 68 A2-4b): lanterns set one
 * by one at their owners' spots, and the light they give the place. Nothing
 * is rolled; every position is the caller's, so every screen sees the same
 * pond. Under reduced motion nothing drifts, bobs, blooms or rises: each
 * lantern appears lit at its resting place and the light is at its level.
 */
export function setLanterns(
    scene: Phaser.Scene,
    opts: { pond?: LanternPond; expected?: number; reducedMotion?: boolean } = {},
): LanternWater {
    const still = opts.reducedMotion === true;
    const expected = Math.max(1, opts.expected ?? 1);
    const parts: Phaser.GameObjects.GameObject[] = [];
    const states: LanternState[] = [];
    const pending = new Set<() => void>();
    let destroyed = false;

    const camera = scene.cameras.main;
    const zoom = camera.zoom || 1;
    // A scroll-factor-0 layer is drawn through the zoom about the view's
    // centre, so the visible top is up from the centre by half the height
    // over the zoom.
    const viewTop = camera.height / 2 - camera.height / (2 * zoom);
    const viewHeight = camera.height / zoom;
    const sky = LANTERN_LIGHT.skyBands.map(share =>
        scene.add
            .rectangle(camera.width / 2, viewTop + (viewHeight * share) / 2, camera.width * 2, viewHeight * share, LANTERN_LIGHT.skyColor)
            .setScrollFactor(0)
            .setDepth(STORY_LIGHT_DEPTH + 1)
            .setAlpha(0),
    );
    parts.push(...sky);
    const pondGlow = opts.pond
        ? scene.add
              .ellipse(opts.pond.x, opts.pond.y, opts.pond.radiusX * 2, opts.pond.radiusY * 2, LANTERN_LIGHT.pondColor)
              .setDepth(STORY_LIGHT_DEPTH + 1)
              .setAlpha(0)
        : undefined;
    if (pondGlow) parts.push(pondGlow);

    const raiseLight = (): void => {
        const share = Math.min(1, states.length / expected);
        const lights: [Phaser.GameObjects.Shape, number][] = [
            ...sky.map(band => [band, LANTERN_LIGHT.skyAlpha * share] as [Phaser.GameObjects.Shape, number]),
            ...(pondGlow ? [[pondGlow, LANTERN_LIGHT.pondAlpha * share] as [Phaser.GameObjects.Shape, number]] : []),
        ];
        for (const [layer, alpha] of lights) {
            if (still) {
                layer.setAlpha(alpha);
                continue;
            }
            scene.tweens.killTweensOf(layer);
            scene.tweens.add({ targets: layer, alpha, duration: LANTERN_LIGHT.riseMs, ease: 'Sine.easeOut' });
        }
    };

    const setOne = (lantern: LanternLaunch, index: number, delay: number): Promise<void> => {
        const drift = lantern.drift ?? { x: 0, y: -LANTERN.drift };
        const rest = { x: lantern.x + drift.x, y: lantern.y + drift.y };
        const blank = lantern.blank === true;
        const bright = lantern.bright === true;
        const glowAlpha = bright ? LANTERN.brightGlowAlpha : LANTERN.glowAlpha;
        const flickerAlpha = bright ? LANTERN.brightFlickerAlpha : LANTERN.flickerAlpha;
        states.push({ setAt: { x: lantern.x, y: lantern.y }, restsAt: rest, blank, bright });
        const at = still ? rest : { x: lantern.x, y: lantern.y };
        const w = LANTERN.radius * 2;
        const h = LANTERN.radius * 2 + 1;
        const glowRadius = LANTERN.radius * 2.6 * (bright ? LANTERN.brightGlowScale : 1);
        const glow = scene.add.circle(0, 0, glowRadius, LANTERN.glow, 1).setAlpha(still ? glowAlpha : 0);
        if (!still) glow.setScale(LANTERN.bloomFrom);
        const dark = scene.add.rectangle(0, 0, w, h, LANTERN.dark).setAlpha(0.9);
        const lit = scene.add.rectangle(0, 0, w, h, blank ? LANTERN.blank : LANTERN.color).setAlpha(still ? 0.95 : 0);
        // The name written on it: a stroke of ink down the paper, none on a blank one.
        const ink = blank ? undefined : scene.add.rectangle(0, 0, 1, h - 2, LANTERN.ink).setAlpha(still ? 0.85 : 0);
        const children = [glow, dark, lit, ...(ink ? [ink] : [])];
        const body = scene.add.container(at.x, at.y, children).setDepth(STORY_LIGHT_DEPTH + 2);
        parts.push(body, ...children);
        if (still) return Promise.resolve();
        return new Promise<void>(resolve => {
            const done = () => {
                pending.delete(done);
                resolve();
            };
            pending.add(done);
            scene.tweens.add({ targets: glow, alpha: glowAlpha, scale: 1, duration: LANTERN.lightMs, delay, ease: 'Sine.easeOut' });
            scene.tweens.add({
                targets: ink ? [lit, ink] : [lit],
                alpha: 0.95,
                duration: LANTERN.lightMs,
                delay,
                ease: 'Sine.easeOut',
                onComplete: () => {
                    if (destroyed) return;
                    // Out across the water, bobbing, the glow breathing.
                    scene.tweens.add({
                        targets: body,
                        x: rest.x,
                        y: rest.y,
                        duration: LANTERN.durationMs + index * 400,
                        ease: 'Sine.easeOut',
                    });
                    scene.tweens.add({
                        targets: children,
                        y: -LANTERN.bobPx,
                        duration: LANTERN.bobMs + index * 90,
                        yoyo: true,
                        repeat: -1,
                        ease: 'Sine.easeInOut',
                    });
                    scene.tweens.add({ targets: glow, alpha: flickerAlpha, duration: 900 + index * 60, yoyo: true, repeat: -1 });
                    done();
                },
            });
        });
    };

    return {
        launch: async (lanterns, launchOpts = {}) => {
            if (destroyed || lanterns.length === 0) return;
            const stagger = still ? 0 : launchOpts.staggerMs ?? 350;
            const first = states.length;
            const lit = lanterns.map((lantern, i) => setOne(lantern, first + i, i * stagger));
            raiseLight();
            await Promise.all(lit);
        },
        lanterns: () => states.map(state => ({ ...state })),
        destroy: () => {
            destroyed = true;
            for (const part of parts) {
                scene.tweens.killTweensOf(part);
                part.destroy();
            }
            parts.length = 0;
            for (const resolve of [...pending]) resolve();
            pending.clear();
        },
    };
}
