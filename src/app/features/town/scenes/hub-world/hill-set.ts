import type Phaser from 'phaser';
import type { CutsceneStage, StageActor, StageFooting, StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { spriteVariantFor, type SpriteVariant } from '../../../../shared/lib/sprites/sprite-variant';
import type { Direction8 } from '../../../../shared/types/grid';
import { fadeCameraOut } from '../../../../core/scenes/base/camera-fade';
import { CAMERA_FADE_EVENTS } from '../../../../core/scenes/base/camera-fade-events';
import { STORY_LIGHT_DEPTH, STORY_LIGHT_TINTS } from '../../../story/scenes/story-staging';
import type { StoryScript } from '../../../story/lib/story-script';

// stage-audit: features/town/scenes/hub-world/act4-stone-hill-cutscene.spec.ts
// stage-audit: features/town/scenes/hub-world/act4-return-cutscene.spec.ts

/**
 * The square's evening hill, as A1-6 (`playVignetteBell`, doc 15) first set
 * it: the live map, not a painting. The screen fades out, the evening comes
 * up over the whole view (an amber and a violet sheet, the `dusk` tints of
 * `STORY_LIGHT_TINTS`), the camera holds up-slope of the hill so whoever
 * sits on it is high in frame with the town below, and they sit facing the
 * town. The hill is the square's own: the map's `hill` anchor, else
 * `SQUARE_LAYOUT.hillPoint` (`Act2SquareContext.hill()`).
 *
 * Doc 71 §15 item 13 asks for that set again at the end of the story: A4-6b
 * (`playThreeSeats`) and the Return's second half (`playReturn`) sit on it,
 * where until 2026-12-14 they were told over the `hill-dusk` painting.
 *
 * Under Reduce motion there is no fade: the hill is cut to, and `flare` and
 * `hop` do nothing.
 */
export const HILL_SET = {
    /** Where the camera holds, from the hill (world px): up-slope, so the seated sit high in frame. */
    camera: { x: 0, y: 28 },
    /** The pair's two seats (A1-6), from the hill: side by side, a little apart. */
    hero: { x: -12, y: 0 },
    partner: { x: 12, y: 0 },
    /** Everyone on the hill looks out over the town below it. */
    facing: 'down',
    /** Over the map's own actors' band, under the evening sheets. */
    depth: 40,
    /** The fade out of the square and in on the hill, ms. */
    outMs: 500,
    inMs: 900,
} as const satisfies { camera: StagePoint; hero: StagePoint; partner: StagePoint; facing: Direction8; depth: number; outMs: number; inMs: number };

/** A hop where one sits (the little dance): its height in world px and one leg of it in ms. */
export const HILL_HOP = { px: 4, ms: 140 } as const;

/** A light over the hill (the tail flame on the ridge): its peak alpha and its three legs, ms. */
export interface HillFlare {
    peak?: number;
    inMs?: number;
    holdMs?: number;
    outMs?: number;
}

/** The evening hill, up (`raiseHillSet`). */
export interface HillSet {
    /** The hill, world px. */
    readonly hill: StagePoint;
    /** A point on the hill from an offset (world px). */
    at(offset: StagePoint): StagePoint;
    /**
     * Sit someone on the hill at an offset from it, facing the town (a
     * `facing` of their own otherwise), over the map's actors. Null when
     * their sprite does not load: the lines still play.
     */
    seat(
        species: string,
        offset: StagePoint,
        opts?: { variant?: SpriteVariant; facing?: Direction8; footing?: StageFooting; walkSpeed?: number },
    ): Promise<StageActor | null>;
    /** The hero and the Partner in A1-6's two seats (`HILL_SET.hero`, `HILL_SET.partner`). */
    seatPair(script: StoryScript): Promise<{ hero: StageActor | null; partner: StageActor | null }>;
    /** Fade in on the hill (a cut under Reduce motion: the view is already there). */
    reveal(): void;
    /** A light far off over the hill: up, held, and out, over the evening. Nothing under Reduce motion. */
    flare(color: number, opts?: HillFlare): Promise<void>;
    /** A hop where `actor` sits, `count` times; its shadow stays on the grass. Nothing under Reduce motion. */
    hop(actor: StageActor | null, count?: number): Promise<void>;
    /** Take the evening down (the cast is the stage's to strike). */
    destroy(): void;
}

/**
 * Fade the square out and raise the evening hill (`HILL_SET`): the evening
 * sheets up and the camera held on the hill, still dark until `reveal()`.
 * The scene seats its cast in between, hides the walker itself, and calls
 * `destroy()` in its `finally`.
 */
export async function raiseHillSet(host: {
    scene: Phaser.Scene;
    stage: CutsceneStage;
    hill: StagePoint;
    /** Reduce motion: no fade, no flare, no hop. */
    still?: boolean;
}): Promise<HillSet> {
    const { scene, stage } = host;
    const hill = { x: host.hill.x, y: host.hill.y };
    const still = host.still === true;
    const camera = scene.cameras.main;
    if (!still) await fadeCameraOut(camera, HILL_SET.outMs, CAMERA_FADE_EVENTS);
    const sheet = (color: number, depth: number, alpha: number) =>
        scene.add
            .rectangle(camera.width / 2, camera.height / 2, camera.width * 2, camera.height * 2, color)
            .setScrollFactor(0)
            .setDepth(depth)
            .setAlpha(alpha);
    // The evening (Tier 1: live map + palette tint + framing).
    const evening = STORY_LIGHT_TINTS.dusk.map((layer, i) => sheet(layer.color, STORY_LIGHT_DEPTH + i, layer.alpha));
    const glows: Phaser.GameObjects.Rectangle[] = [];
    camera.stopFollow();
    camera.centerOn(hill.x + HILL_SET.camera.x, hill.y + HILL_SET.camera.y);

    const at = (offset: StagePoint): StagePoint => ({ x: hill.x + offset.x, y: hill.y + offset.y });
    const tween = (target: object, props: Record<string, number>, ms: number): Promise<void> =>
        new Promise(resolve => scene.tweens.add({ targets: target, ...props, duration: ms, onComplete: () => resolve() }));
    const seat: HillSet['seat'] = (species, offset, opts = {}) =>
        stage.spawn(species, at(offset), {
            facing: opts.facing ?? HILL_SET.facing,
            depth: HILL_SET.depth,
            ...(opts.variant ? { variant: opts.variant } : {}),
            ...(opts.footing ? { footing: opts.footing } : {}),
            ...(opts.walkSpeed ? { walkSpeed: opts.walkSpeed } : {}),
        });
    return {
        hill,
        at,
        seat,
        seatPair: async script => {
            const hero = await seat(script.cast.hero.species, HILL_SET.hero, { variant: spriteVariantFor(script.cast.hero) });
            const partner = await seat(script.cast.partner.species, HILL_SET.partner, { variant: spriteVariantFor(script.cast.partner) });
            return { hero, partner };
        },
        reveal: () => {
            if (!still) camera.fadeIn(HILL_SET.inMs, 0, 0, 0);
        },
        flare: async (color, opts = {}) => {
            if (still) return;
            const glow = sheet(color, STORY_LIGHT_DEPTH + 11, 0);
            glows.push(glow);
            await tween(glow, { alpha: opts.peak ?? 0.35 }, opts.inMs ?? 600);
            if (opts.holdMs) await new Promise(resolve => scene.time.delayedCall(opts.holdMs!, resolve));
            await tween(glow, { alpha: 0 }, opts.outMs ?? 1100);
            glow.destroy();
        },
        hop: async (actor, count = 1) => {
            if (still || !actor?.sprite.active) return;
            const ground = actor.sprite.y;
            for (let i = 0; i < count; i++) {
                await tween(actor.sprite, { y: ground - HILL_HOP.px }, HILL_HOP.ms);
                if (!actor.sprite.active) return;
                await tween(actor.sprite, { y: ground }, HILL_HOP.ms);
            }
        },
        destroy: () => {
            for (const part of [...evening, ...glows]) {
                scene.tweens.killTweensOf(part);
                part.destroy();
            }
            evening.length = 0;
            glows.length = 0;
        },
    };
}
