// stage-audit: features/town/scenes/region/saltlight-region-cutscenes.spec.ts
// stage-audit: features/town/scenes/region/harrowfield-region-cutscene.spec.ts
// stage-audit: features/town/scenes/region/halfturn-region-cutscene.spec.ts
// stage-audit: features/town/scenes/region/observatory-region-cutscenes.spec.ts
// stage-audit: features/town/scenes/region/lastlight-region-cutscenes.spec.ts
// stage-audit: features/town/scenes/region/hideout-set-cutscenes.spec.ts
// stage-audit: features/town/scenes/region/summit-set-cutscene.spec.ts
import type Phaser from 'phaser';
import type { CutsceneDirector } from '../../../../shared/lib/cutscene-stage/cutscene-director';
import type { CutsceneStage, StageActor, StageFooting, StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import type { SpriteVariant } from '../../../../shared/lib/sprites/sprite-variant';
import type { Direction8 } from '../../../../shared/types/grid';
import { bounded } from '../../../../core/scenes/base/camera-fade';
import type { StoryLine, StoryTextResult } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryScript } from '../../../story/lib/story-script';
import { STORY_LIGHT_DEPTH } from '../../../story/scenes/story-staging';
import { loadStoryProp, storyPropTextureKey, type StoryProp } from '../../../story/scenes/story-backdrops';
import { DISTRICT_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';
import { poiNpcPoint } from '../district/district-poi';
import type { RegionMapDef } from './region-maps';
import type { StoryMapStage } from '../../lib/story-map/story-map';
import type { StashLabelsStage } from '../../lib/stash-labels/stash-labels';

/**
 * What a story scene told on a region map needs from it (`RegionScene`,
 * inside the district's story host `runStoryScene`), and the few moves
 * every one of them makes: a pan that is a cut under reduced motion, a walk
 * that is a placing under it, a body stood on the map that is left out when
 * its sprite will not load, a townsfolk's own spot, a prop laid on the
 * ground, and a lamp lit on the map. The Long Walk (`skyreach-long-walk-cutscene.ts`) predates the kit and
 * takes the same context.
 */
export interface RegionStoryContext {
    scene: Phaser.Scene;
    stage: CutsceneStage;
    director: CutsceneDirector;
    script: StoryScript;
    speciesName(species: string): string;
    say(lines: (string | StoryLine)[]): Promise<StoryTextResult>;
    /** A point on the region's map (its Stations layer); null when the map has none by that name. */
    anchor(name: string): StagePoint | null;
    reducedMotion(): boolean;
    playSfx(key: string): void;
    /**
     * The beat's music cue (`story-score.config.ts`), its opening track again
     * after the cue, and a fade of the music out: the square's own three
     * (`Act2SquareContext`), for A3-2a's evening song. Absent (a spec's
     * stand-in context), nothing plays or stops.
     */
    playScoreCue?(): void;
    playScoreOpening?(): void;
    stopMusic?(fadeMs: number): void;
    setPlayerVisible(visible: boolean): void;
    /** Stand the walker on a point, facing a way, without a walk. */
    standPlayer(at: StagePoint, facing: Direction8): void;
    restoreCamera(): void;
    /**
     * The map on screen (`story-map.ts`): a scene cues a view as a line comes
     * up and takes it down a few lines on; the dialogue goes on over it. The
     * story host takes it down when the scene ends. Absent (a spec's stand-in
     * context), the scene plays without it.
     */
    map?: StoryMapStage;
    /**
     * Nib's stash labels on their panel (`stash-labels.ts`, doc 70 §14 item
     * 7), as the square's context has them; the story host takes the panel
     * down when the scene ends. Absent, the scene plays without it.
     */
    stash?: StashLabelsStage;
}

/** A choice the player made in a region story, for the region to record (`StoryStateService.setChoice`). */
export interface RegionStoryChoice {
    readonly id: string;
    readonly value: string;
}

/**
 * How a region story's telling ended: true once told to its last line, or
 * told with the player's answer to a choice in it, which the region records
 * before the beat (`RegionScene.tellRegionStory`), as the square does after
 * its own telling. False when it was not told.
 */
export type RegionStoryTold = boolean | { readonly choice: RegionStoryChoice };

/** A point moved by an offset. */
export interface MarkOffset {
    dx: number;
    dy: number;
}

/** `from` moved by `by`. */
export function markFrom(from: StagePoint, by: MarkOffset): StagePoint {
    return { x: from.x + by.dx, y: from.y + by.dy };
}

/** The middle of some points. */
export function midpoint(points: readonly StagePoint[]): StagePoint {
    return {
        x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
        y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
    };
}

/**
 * The view that takes in some points: their bounding box's middle. A view of
 * the lamp and the beach puts the lamp high in frame and the water's edge low.
 */
export function framing(points: readonly StagePoint[]): StagePoint {
    const xs = points.map(point => point.x);
    const ys = points.map(point => point.y);
    return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
}

/**
 * Where one of a region's townsfolk stands (`region-maps.ts`, a point of
 * interest's `npcs` row), given its point of interest's anchor: the same
 * spot the map stands them on between scenes, so a scene's body replaces
 * them where they were. Null when the region has no such row.
 */
export function townsfolkSpot(region: RegionMapDef, poiId: string, npcId: string, anchorAt: StagePoint): StagePoint | null {
    const npc = region.pois.find(poi => poi.id === poiId)?.npcs?.find(row => row.id === npcId);
    return npc ? poiNpcPoint(anchorAt, npc) : null;
}

/** How fast the cast walks on a region (px/s); a walk's camera pan takes as long as the walk. */
export const REGION_WALK_PX_PER_SEC = 72;

/** How long a walk between two points takes, at least `minMs`. */
export function walkMs(from: StagePoint, to: StagePoint, minMs = 600): number {
    return Math.max(minMs, (Math.hypot(to.x - from.x, to.y - from.y) / REGION_WALK_PX_PER_SEC) * 1000);
}

/** The moves a region scene makes, bound to its context; `cast` is every body it stood up, for the strike. */
export interface RegionStoryKit {
    readonly still: boolean;
    readonly cast: StageActor[];
    /** Put the camera on a point: a pan, or under reduced motion a cut. */
    look(at: StagePoint, ms: number): Promise<void>;
    /** Walk a body to a point, or under reduced motion set it there. Nothing for a body that is not there. */
    move(actor: StageActor | null, to: StagePoint): Promise<void>;
    /** Stand a body on the map; null (and its lines still play) when its sprite will not load. */
    stand(species: string, at: StagePoint, opts: { facing: Direction8; footing: StageFooting; variant?: SpriteVariant }): Promise<StageActor | null>;
    /** Lay a story prop on the ground at a point (its middle); false (and the line that names it still plays) when it will not load. */
    prop(prop: StoryProp, at: StagePoint, opts?: { scale?: number }): Promise<boolean>;
    /** Take every body and every prop off the stage. */
    strike(): void;
}

export function regionStoryKit(ctx: RegionStoryContext): RegionStoryKit {
    const still = ctx.reducedMotion();
    const cast: StageActor[] = [];
    const props: { destroy(): void }[] = [];
    let struck = false;
    const camera = ctx.scene.cameras.main;
    return {
        still,
        cast,
        async look(at, ms) {
            if (still) {
                camera.stopFollow();
                camera.centerOn(at.x, at.y);
                return;
            }
            await bounded(ctx.director.panTo(at, ms));
        },
        async move(actor, to) {
            if (!actor) return;
            if (still) ctx.stage.place(actor, to);
            else await bounded(actor.walkTo(to));
        },
        async stand(species, at, opts) {
            const actor = await bounded(ctx.stage.spawn(species, at, { facing: opts.facing, depth: 40, footing: opts.footing, variant: opts.variant }));
            if (actor) cast.push(actor);
            return actor ?? null;
        },
        async prop(prop, at, opts) {
            const image = await placeMapProp(ctx.scene, prop, at, opts);
            if (!image) return false;
            // A prop that loaded after the set was struck goes at once.
            if (struck) image.destroy();
            else props.push(image);
            return !struck;
        },
        strike() {
            struck = true;
            for (const actor of cast.splice(0)) ctx.stage.remove(actor);
            for (const image of props.splice(0)) image.destroy();
        },
    };
}

/**
 * A story prop (`STORY_PROPS`) lying on a region's ground at `at`, world px,
 * its middle there, at `scale` of its art: above the painting, under
 * everyone standing on it (`DISTRICT_DEPTHS.prop`). Null when it will not load in a story painting's
 * wait. The caller destroys it.
 */
export async function placeMapProp(
    scene: Phaser.Scene,
    prop: StoryProp,
    at: StagePoint,
    opts: { scale?: number } = {},
): Promise<Phaser.GameObjects.Image | null> {
    if (!(await loadStoryProp(scene, prop))) return null;
    return scene.add
        .image(at.x, at.y, storyPropTextureKey(prop))
        .setScale(opts.scale ?? 1)
        .setDepth(DISTRICT_DEPTHS.prop);
}

/** A lamp lit on a region's map: a glow over the painted lamp, above the scene's grade. */
export interface MapLamp {
    /** Come up to `peak`, hold, and go out again (an `outMs` of 0 with no hold leaves it up). */
    flare(opts: { peak: number; inMs: number; holdMs?: number; outMs?: number }): Promise<void>;
    /** Burn steadily from here on, breathing a little (still under reduced motion). */
    burn(): void;
    /** Dip as at the second bell and come back: it holds. */
    dip(): Promise<void>;
    destroy(): void;
}

/** The lamp's gold, its glow's size and its breath. */
export const MAP_LAMP = {
    radius: 16,
    coreRadius: 3,
    core: 0xfff4c8,
    burnAlpha: 0.42,
    breathAlpha: 0.55,
    breathMs: 1600,
    dipAlpha: 0.12,
    dipMs: 450,
} as const;

/**
 * Light a lamp at `at` on the map: unlit (alpha 0) until it flares or burns.
 * The glow sits above the story grade (`STORY_LIGHT_DEPTH`), which is what
 * makes it read as light in the dusk. Its beats are timed on the director's
 * clock (`CutsceneDirector.wait`), the tweens only draw them; under reduced
 * motion it steps from one level to the next and never breathes.
 */
export function mapLamp(scene: Phaser.Scene, director: Pick<CutsceneDirector, 'wait'>, at: StagePoint, color: number, still: boolean): MapLamp {
    const glow = scene.add.circle(at.x, at.y, MAP_LAMP.radius, color, 1).setBlendMode('ADD').setDepth(STORY_LIGHT_DEPTH + 1).setAlpha(0);
    const core = scene.add.circle(at.x, at.y, MAP_LAMP.coreRadius, MAP_LAMP.core, 1).setBlendMode('ADD').setDepth(STORY_LIGHT_DEPTH + 1).setAlpha(0);
    const parts = [glow, core];
    const coreAlpha = (alpha: number) => Math.min(1, alpha * 2);
    const to = async (alpha: number, ms: number): Promise<void> => {
        scene.tweens.killTweensOf(parts);
        if (still || ms <= 0) {
            glow.setAlpha(alpha);
            core.setAlpha(coreAlpha(alpha));
            return;
        }
        scene.tweens.add({ targets: glow, alpha, duration: ms, ease: 'Sine.easeInOut' });
        scene.tweens.add({ targets: core, alpha: coreAlpha(alpha), duration: ms, ease: 'Sine.easeInOut' });
        await bounded(director.wait(ms));
    };
    const burn = (): void => {
        void to(MAP_LAMP.burnAlpha, 0);
        if (still) return;
        scene.tweens.add({ targets: glow, alpha: MAP_LAMP.breathAlpha, duration: MAP_LAMP.breathMs, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    };
    return {
        async flare({ peak, inMs, holdMs = 0, outMs = 0 }) {
            await to(peak, inMs);
            if (holdMs > 0 && !still) await bounded(director.wait(holdMs));
            if (outMs > 0 || holdMs > 0) await to(0, outMs);
        },
        burn,
        async dip() {
            await to(MAP_LAMP.dipAlpha, MAP_LAMP.dipMs);
            await to(MAP_LAMP.burnAlpha, MAP_LAMP.dipMs * 2);
            burn();
        },
        destroy() {
            scene.tweens.killTweensOf(parts);
            for (const part of parts) part.destroy();
        },
    };
}
