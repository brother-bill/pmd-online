import type Phaser from 'phaser';
import type { StoryLine } from '../ui/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryScript } from '../lib/story-script';

/**
 * The town-scene staging kit for Act 2 and after (doc 68 §0: "cutscenes use
 * what we have": the day cycle, fades to black over ambient sound, and a
 * painting of the place with narrated subtitles where there is no map).
 *
 * Three pieces, each used by more than one scene:
 *
 * - **Line tables** (`SceneLine`, `castLines`): a scene's lines as data,
 *   `{ who, key, emotion }`, where `who` is the hero, the Partner, the
 *   narrator or one of the scene's own cast by id. The scene file exports
 *   its table so the story browser's Script tab imports it rather than
 *   copying it (`story-script-catalog.ts`), the Jirachi's Week pattern.
 * - **Light** (`lightScene`): a dawn, dusk or night tint over the live map,
 *   and rain, the Tier 1 staging the bell vignette and Jirachi's Week use.
 * - **Lanterns** (`floatLanterns`): paper lanterns drifting out over water,
 *   the festival scene helper (doc 61 §5 item 18, doc 68 A2-4b).
 * - **Black** (`overBlack`): the screen held black (with a light that can
 *   flare in it) while the dialog box narrates, with a painting of the place
 *   over the black (`backdrop`; scenes call `overBackdrop` in
 *   `story-backdrops.ts`, and the black alone shows only while a painting
 *   fails to load).
 *
 * Every visual here is a full-screen layer with scroll factor 0, sized
 * twice the camera so any zoom covers the view, and every one has a
 * `destroy()`: a scene takes its staging down in a `finally`.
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

/** A lantern's paper glow: warm, and lit above the night tint so it reads as light. */
export const LANTERN = { color: 0xffc46b, glow: 0xffe2a8, radius: 3, drift: 26, durationMs: 9000 } as const;

export interface FloatedLanterns {
    destroy(): void;
}

/**
 * Float `count` paper lanterns out from `from` (a pier's edge, in world
 * space), fanned across `spreadPx`, drifting `LANTERN.drift` px away and
 * bobbing. Placed by a fixed lattice, never Math.random, so every screen
 * sees the same pond. Under reduced motion they sit still where they land.
 */
export function floatLanterns(
    scene: Phaser.Scene,
    from: { x: number; y: number },
    opts: { count?: number; spreadPx?: number; reducedMotion?: boolean } = {},
): FloatedLanterns {
    const count = opts.count ?? 9;
    const spread = opts.spreadPx ?? 120;
    const parts: Phaser.GameObjects.GameObject[] = [];
    for (let i = 0; i < count; i++) {
        const t = count === 1 ? 0.5 : i / (count - 1);
        const x = from.x - spread / 2 + t * spread;
        const y = from.y + ((i * 7) % 5) * 3;
        const glow = scene.add.circle(x, y, LANTERN.radius * 2.4, LANTERN.glow, 0.25).setDepth(STORY_LIGHT_DEPTH + 2);
        const body = scene.add.circle(x, y, LANTERN.radius, LANTERN.color, 0.95).setDepth(STORY_LIGHT_DEPTH + 3);
        parts.push(glow, body);
        if (opts.reducedMotion) {
            for (const part of [glow, body]) (part as Phaser.GameObjects.Arc).setY(y - LANTERN.drift);
            continue;
        }
        scene.tweens.add({
            targets: [glow, body],
            y: y - LANTERN.drift - ((i * 5) % 4) * 4,
            x: x + (((i * 3) % 5) - 2) * 3,
            duration: LANTERN.durationMs + i * 400,
            delay: i * 350,
            ease: 'Sine.easeOut',
        });
        scene.tweens.add({ targets: glow, alpha: 0.4, duration: 900 + i * 60, yoyo: true, repeat: -1 });
    }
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
