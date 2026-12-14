import type Phaser from 'phaser';
import type { StoryLine } from '../ui/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryChorusMember, StoryScript } from '../lib/story-script';
import type { PortraitCoat } from '../../../shared/lib/portraits/portrait-face';
import { RAIN_MIN_PIXEL_SCALE, RainLayer, canvasRainPixelScale } from '../../../shared/lib/weather/rain-layer';
import type { RainProfile, ScreenVelocity } from '../../../shared/lib/weather/rain-field';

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
 * - **Lanterns** (`setLanterns`, in `story-lanterns.ts` beside this file):
 *   paper lanterns set on the water, lit from dark, drifting out and
 *   bobbing, their candles flickering, and the light they give the place,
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
 * on the map, in world px; the rain is drawn over the view but keeps to the
 * map, `RainLayer`), and every piece has a `destroy()`: a scene takes its
 * staging down in a `finally`.
 */

// ─── line tables ───

/**
 * Who says a line: the cast, the narrator, one of the scene's own speakers
 * by id, or (`'chorus'`) several of them at once (`SceneLine.chorus`).
 */
export type SceneSpeaker = 'hero' | 'partner' | 'narrator' | 'chorus' | (string & {});

/** `SceneLine.who` on a chorus line (`sceneChorus`). */
export const SCENE_CHORUS = 'chorus' satisfies SceneSpeaker;

export interface SceneLine {
    who: SceneSpeaker;
    key: string;
    emotion?: string;
    /** Thought, not said (`StoryLine.thought`, doc 14 §4a): the hero's own mind. */
    thought?: true;
    /**
     * Said by all of these at once (`StoryLine.chorus`), in this order; set
     * exactly when `who` is `'chorus'`. The hero, the Partner and the
     * scene's own cast by id; the narrator is nobody's face and is left out.
     */
    chorus?: readonly SceneSpeaker[];
    /**
     * Cut off mid-line by this speaker (`StoryLine.cutOff`, doc 70 §14 item
     * 14): the line types to its end, then the box's speaker swaps in place
     * to this one, the ▯▯▯ nameplate of the Silenced. The hero, the Partner
     * or the scene's own cast by id; one with no face (the narrator, an id
     * the cast lacks) leaves the line as it is.
     */
    cutOff?: SceneSpeaker;
}

/** A speaker of the scene's own (`who` other than hero/partner/narrator). */
export interface SceneCastMember {
    species: string;
    dexNo: number;
    /** A proper name ('Nib'); the species' display name otherwise. */
    name?: string;
    /**
     * A fixed coat, so the face matches the body the map draws: the purple
     * Kecleon at the TM counter (`TM_KECLEON_CAST`). Omit for the base coat.
     */
    variant?: PortraitCoat;
}

/** Build a line for one speaker. */
export const sceneLine =
    (who: SceneSpeaker) =>
    (key: string, emotion?: string): SceneLine => ({ who, key, ...(emotion ? { emotion } : {}) });

/**
 * Build a thought for one speaker (`StoryLine.thought`, doc 14 §4a): the
 * hero's mind before they answer. `Thinking` by default, a face PMDCollab
 * files as Sigh (`PORTRAIT_EMOTION_ALIASES`).
 */
export const sceneThought =
    (who: SceneSpeaker) =>
    (key: string, emotion = 'Thinking'): SceneLine => ({ who, key, emotion, thought: true });

/**
 * Build a line said in unison by `who` (`StoryLine.chorus`, doc 71 §7): one
 * box, every face in a row, the line typed once, the name "Everyone". Every
 * face wears `emotion`. A scene whose stage depends on the save narrows the
 * list to who is there (`act4FestivalBeats`).
 */
export const sceneChorus =
    (who: readonly SceneSpeaker[]) =>
    (key: string, emotion?: string): SceneLine => ({ who: SCENE_CHORUS, key, chorus: who, ...(emotion ? { emotion } : {}) });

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
    const member = (who: SceneSpeaker): StoryChorusMember | null => {
        if (who === 'hero') return 'hero';
        if (who === 'partner') return 'partner';
        const known = cast[who];
        if (!known) return null;
        return {
            who: {
                species: known.species,
                dexNo: known.dexNo,
                name: known.name ?? speciesName(known.species),
                ...(known.variant ? { variant: known.variant } : {}),
            },
            castId: who,
        };
    };
    const said = (line: SceneLine): StoryLine => {
        if (line.chorus) {
            // The narrator and an id `cast` lacks have no face to put in the row.
            const members = line.chorus.flatMap(who => member(who) ?? []);
            return members.length ? script.chorus(members, line.key, line.emotion) : script.narrator(line.key);
        }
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
                const spoken = script.as({
                    species: member.species,
                    dexNo: member.dexNo,
                    name: member.name ?? speciesName(member.species),
                    ...(member.variant ? { variant: member.variant } : {}),
                })(line.key, line.emotion);
                // The cast id travels with the line, so talk staging
                // turns THIS one of two same-species speakers.
                return spoken.speaker ? { ...spoken, speaker: { ...spoken.speaker, who: line.who } } : spoken;
            }
        }
    };
    /** The speaker a line is cut off to (`SceneLine.cutOff`), resolved as a line of their own would be. */
    const cutOff = (line: SceneLine): StoryLine['cutOff'] =>
        line.cutOff === undefined ? undefined : said({ who: line.cutOff, key: line.key, emotion: line.emotion }).speaker;
    return table =>
        table.map(line => {
            const shown = line.thought ? { ...said(line), thought: true } : said(line);
            const to = cutOff(line);
            return to ? { ...shown, cutOff: to } : shown;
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
 * Light the live map for a scene: a tint, and rain when asked. The rain is
 * the dungeon's and the square's (`RainLayer`): drawn over the view, already
 * falling when the scene's first line shows, and kept to the map while a
 * director moves the camera (owner playtest 2026-11-29). Under reduced
 * motion it is a still sheet of streaks, never a moving one.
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
    const rain = opts.rain ? addRain(scene, opts.reducedMotion === true) : undefined;
    return {
        destroy: () => {
            rain?.destroy();
            for (const part of parts) {
                scene.tweens.killTweensOf(part);
                part.destroy();
            }
            parts.length = 0;
        },
    };
}

/**
 * A story scene's rain (a night in the rain, A2-2c): lighter than the
 * square's downpour, the cool blue of the night tint, and blown a little to
 * the left. Velocity in canvas px per second at the dungeon's pixel scale 2;
 * a taller canvas draws it bigger and faster in step (`canvasRainPixelScale`).
 */
export const STORY_RAIN: {
    velocity: ScreenVelocity;
    /** Canvas px for each art px of pixel scale, never under 2 (the square's 360). */
    canvasPxPerPixelScale: number;
    alpha: number;
    profile: RainProfile;
} = {
    velocity: { x: -104, y: 520 },
    canvasPxPerPixelScale: 360,
    alpha: 0.6,
    profile: {
        density: 0.7,
        maxDrops: 160,
        length: [7, 15],
        speed: [0.8, 1.2],
        alpha: [0.55, 1],
        fallSeconds: [0.35, 0.8],
        thickness: 1,
        color: 0xa8c4ff,
        splashChance: 0.2,
        splashMs: 280,
        splashRadius: 3,
        nearLayer: { share: 0.2, parallax: 1.1 },
        reducedMotion: { densityScale: 0.6, speedScale: 1, lengthScale: 0.8 },
    },
};

/** Mount the rain and step it every frame until `destroy`. */
function addRain(scene: Phaser.Scene, still: boolean): { destroy(): void } {
    const pixelScale = canvasRainPixelScale(scene.cameras.main.height, STORY_RAIN.canvasPxPerPixelScale);
    const speedUp = pixelScale / RAIN_MIN_PIXEL_SCALE;
    const layer = new RainLayer(scene, {
        profile: STORY_RAIN.profile,
        velocity: { x: STORY_RAIN.velocity.x * speedUp, y: STORY_RAIN.velocity.y * speedUp },
        pixelScale,
        random: Math.random,
        reducedMotion: still,
        still,
        depth: STORY_LIGHT_DEPTH + 5,
        alpha: STORY_RAIN.alpha,
        name: 'story-light:rain',
    });
    const tick = (_time: number, delta: number) => layer.update(delta);
    scene.events?.on?.('update', tick);
    return {
        destroy: () => {
            scene.events?.off?.('update', tick);
            layer.destroy();
        },
    };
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

/** A blank stage's frame (`overBlack`'s `blankStage`): a story painting's size, with nothing painted on it. */
export const BLANK_STAGE_SIZE = { width: 320, height: 180 } as const;

export interface HeldBlack {
    /** True when a painting is showing (`opts.backdrop` loaded); false on plain black. */
    readonly hasBackdrop: boolean;
    /**
     * True when `place` can pin something: over a painting, or over a plain
     * black held as a blank stage (`opts.blankStage`, the crossing's
     * remembered shapes, owner playtest 2026-11-29). Absent reads as
     * `hasBackdrop`.
     */
    readonly canStage?: boolean;
    /**
     * Pin `obj` over the painting at `at` (painting pixels; the object's own
     * origin lands there), scaled with the painting times `opts.scale`, and
     * fade it in over `opts.inMs`. Above the painting, under the flares; the
     * held black owns it from here (fades it on `lift`, destroys it with the
     * rest). On plain black there is nothing to stand on: `obj` is destroyed
     * and false comes back, unless the black is a blank stage
     * (`opts.blankStage`), which pins in a 320 by 180 frame of its own.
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
    opts: { backdrop?: string; blankStage?: boolean } = {},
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
    // A blank stage (`opts.blankStage`, no painting): the same 320 by 180
    // frame a painting has, laid over the black, so a point on it means
    // what it would on a painting.
    const blankScale = wholePixelCoverScale(camera, BLANK_STAGE_SIZE);
    const frame = backdrop ?? (opts.blankStage ? { ...BLANK_STAGE_SIZE, scaleX: blankScale, scaleY: blankScale, active: true } : undefined);
    const glows: Phaser.GameObjects.Rectangle[] = [];
    const placed: BackdropPlaceable[] = [];
    // Painting pixels to the screen-space position a scroll-factor-0 object
    // takes: the painting is centred on the camera and scaled by its own
    // scale, so a point keeps its place on the painting at any zoom.
    const toScreen = (at: BackdropPoint) => ({
        x: camera.width / 2 + (at.x - (frame?.width ?? 0) / 2) * (frame?.scaleX ?? 1),
        y: camera.height / 2 + (at.y - (frame?.height ?? 0) / 2) * (frame?.scaleY ?? 1),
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
        canStage: frame !== undefined,
        place: async (obj, at, opts = {}) => {
            if (!frame || !frame.active) {
                obj.destroy();
                return false;
            }
            const point = toScreen(at);
            obj.setScrollFactor(0)
                .setDepth(STORY_LIGHT_DEPTH + 10.5 + (opts.depth ?? 0.1))
                .setPosition(point.x, point.y)
                .setAlpha(0);
            obj.setScale(frame.scaleX * (opts.scale ?? 1));
            placed.push(obj);
            await tween(obj, { alpha: 1 }, opts.inMs ?? 400);
            return true;
        },
        screenPoint: at => (frame?.active ? toScreen(at) : null),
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
