import type Phaser from 'phaser';
import type { CutsceneDirector } from '../../../../shared/lib/cutscene-stage/cutscene-director';
import type { CutsceneAnimationDecl, CutsceneStage, StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import type {
    StoryLine,
    StoryTextResult,
} from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { bounded } from '../../../../core/scenes/base/camera-fade';
import type { StoryScript } from '../../../story/lib/story-script';
import { castLines, lightScene, sceneLine, type SceneCastMember, type SceneLine } from '../../../story/scenes/story-staging';
import { overBackdrop } from '../../../story/scenes/story-backdrops';
import type { LanternWater, LanternWaterOptions } from '../../../story/scenes/story-lanterns';
import { cueLines, pairRoles, paintingAnimations, paintingRole, PaintingCast, type PaintingMark } from '../hub-world/painting-cast';
import { storyMapCues, type StoryMapStage } from '../../lib/story-map/story-map';
import { STORY_MAP_STEPS } from '../../lib/story-map/story-map-views';

/**
 * Act 2 on the Landing (doc 68 §2.2, §2.3):
 *
 * - A2-0a "The sea sound": the first visit after Lugia, at dawn. Whiscash
 *   claims credit, Manaphy claims credit, and the Partner says the flat line.
 * - A2-1a "Saltlight": the lighthouse up the coast. The beat's home is the
 *   Landing, and since R85 the Landing hands it to Saltlight's own map
 *   (`SaltlightScene`, `saltlight-region-cutscenes.ts`), which tells it with
 *   these lines and sends the player back. `playSaltlight` is the telling
 *   over the `saltlight-dusk` painting (`story-backdrops.ts`) that the
 *   Landing falls back to while Saltlight's painting will not load: Lanturn
 *   lights the lamp at dusk, it goes out by the second bell, and the
 *   beasts' hook is a rainbow over Faraway. Lanturn, Wingull, Corsola and
 *   the pair stand on the painting (`SALTLIGHT_STAGING`).
 *
 * Whiscash and Manaphy are the Landing's own station NPCs (the pond pier,
 * the spring on its island); they are reacted over, never staged twice. Every
 * line is a key in `ACT2_LANDING_LINES` (the Script tab imports it).
 */

export const ACT2_LANDING_CAST = {
    whiscash: { species: 'Whiscash', dexNo: 340 },
    manaphy: { species: 'Manaphy', dexNo: 490 },
    lanturn: { species: 'Lanturn', dexNo: 171 },
    corsola: { species: 'Corsola', dexNo: 222 },
    wingull: { species: 'Wingull', dexNo: 278 },
} as const satisfies Record<string, SceneCastMember>;

export const ACT2_LANDING_DEX_NOS = Object.values(ACT2_LANDING_CAST).map(member => member.dexNo);

const whiscash = sceneLine('whiscash');
const manaphy = sceneLine('manaphy');
const lanturn = sceneLine('lanturn');
const corsola = sceneLine('corsola');
const wingull = sceneLine('wingull');
const partner = sceneLine('partner');
const hero = sceneLine('hero');
const narrator = sceneLine('narrator');

export const ACT2_LANDING_LINES = {
    seaSound: {
        open: [narrator('story.act2.sea.open.1')],
        credit: [
            whiscash('story.act2.sea.whiscash.1', 'Happy'),
            whiscash('story.act2.sea.whiscash.2'),
            manaphy('story.act2.sea.manaphy.1', 'Joyous'),
            whiscash('story.act2.sea.whiscash.3', 'Angry'),
            manaphy('story.act2.sea.manaphy.2', 'Happy'),
        ],
        flat: [partner('story.act2.sea.partner.1'), partner('story.act2.sea.partner.2', 'Happy')],
    },
    saltlight: {
        open: [narrator('story.act2.saltlight.open.1'), narrator('story.act2.saltlight.open.2')],
        lit: [
            lanturn('story.act2.saltlight.lanturn.1'),
            wingull('story.act2.saltlight.wingull.1', 'Happy'),
            corsola('story.act2.saltlight.corsola.1'),
        ],
        out: [
            narrator('story.act2.saltlight.out.1'),
            lanturn('story.act2.saltlight.lanturn.2', 'Sad'),
            hero('story.act2.saltlight.hero.1'),
            lanturn('story.act2.saltlight.lanturn.3'),
        ],
        hook: [
            lanturn('story.act2.saltlight.lanturn.4'),
            corsola('story.act2.saltlight.corsola.2', 'Surprised'),
            partner('story.act2.saltlight.partner.1', 'Determined'),
        ],
    },
} as const satisfies Record<string, Record<string, readonly SceneLine[]>>;

/** The lamp's light in the dark: the gold of an oil lamp, not the white of a flash. */
export const SALTLIGHT_LAMP = 0xffd27a;

export interface Act2LandingContext {
    scene: Phaser.Scene;
    director: CutsceneDirector;
    /** The district's story stage (`runStoryScene`): A2-4b stands its cast on it. */
    stage: CutsceneStage;
    script: StoryScript;
    speciesName(species: string): string;
    say(lines: (string | StoryLine)[]): Promise<StoryTextResult>;
    /** A station's live point ('pond' Whiscash, 'spring' Manaphy), null when absent. */
    stationAt(key: string): StagePoint | null;
    playerSprite: { x: number; y: number };
    reducedMotion(): boolean;
    restoreCamera(): void;
    /** The night's music cue (the festival, `story-score.config.ts`); absent, the Landing's own plays on. */
    playScoreCue?(): void;
    /** Back to the Landing's music after `playScoreCue`. */
    restoreTheme?(): void;
    /** Fade the camera to black (`DistrictScene.fadeOut`); resolves when it is. */
    fadeOut?(ms: number): Promise<void>;
    /**
     * Bring the map's own night on whatever the hour (`LandingNight`: its lamps
     * and the lantern wall lit with it), until destroyed. Absent (a spec's
     * stand-in context), a night tint lies over the map instead.
     */
    nightfall?(): { destroy(): void };
    /** Let the lanterns on the water light the map round them, for as long as they are there. */
    lanternLight?(water: LanternWater): void;
    /**
     * How lanterns float where the map lights the night itself, the same as the
     * ones left on the water: under its light, their glow red. Absent, they are
     * the story's own, over the night tint.
     */
    floatingLanterns?: Pick<LanternWaterOptions, 'depth' | 'glowColor'>;
    /** Hide the walker while a staged hero stands in for it, and show it again. */
    setPlayerVisible?(visible: boolean): void;
    /** Stand a station's own keeper somewhere else for a scene, or (null) back at its post. */
    placeStation?(key: string, at: StagePoint | null): void;
    /**
     * A2-0a: look down at the sea, and give it its waves (its color and
     * its song came back when the pond opened). Resolves once the camera is
     * there and they have begun; absent (a spec's stand-in), the scene is told where it stands.
     */
    hearSea?(): Promise<void>;
    /** Turn a station's own keeper toward a point, or (null) back to its rest. */
    faceStation?(key: string, toward: StagePoint | null): void;
    /**
     * An overhead speech bubble over a body, at the chatter layer's readable
     * size, its words announced to a screen reader as `speaker: text`. Null
     * when none can be drawn; the caller destroys it.
     */
    bubbleOver?(body: Phaser.GameObjects.Sprite, text: string, speaker: string): { destroy(): void } | null;
    /**
     * The map on screen (`story-map.ts`): a scene cues a view as a line comes
     * up and takes it down a few lines on; the dialogue goes on over it. The
     * story host takes it down when the scene ends. Absent (a spec's stand-in
     * context), the scene plays without it.
     */
    map?: StoryMapStage;
}

function linesFor(ctx: Act2LandingContext): (table: readonly SceneLine[]) => StoryLine[] {
    return castLines(ctx.script, ACT2_LANDING_CAST, ctx.speciesName);
}

/** A2-0a: dawn on the Landing, the sea heard from here for the first time. */
export async function playSeaSound(ctx: Act2LandingContext): Promise<void> {
    const say = linesFor(ctx);
    const L = ACT2_LANDING_LINES.seaSound;
    const light = lightScene(ctx.scene, 'dawn');
    try {
        await bounded(ctx.hearSea?.() ?? Promise.resolve());
        await ctx.say(say(L.open));
        const pond = ctx.stationAt('pond');
        const spring = ctx.stationAt('spring');
        if (pond) await ctx.director.emote(pond, '♪', 700);
        await ctx.say(say(L.credit.slice(0, 2)));
        if (spring) await ctx.director.emote(spring, '!', 700);
        await ctx.say(say(L.credit.slice(2)));
        await ctx.director.wait(400);
        await ctx.say(say(L.flat));
    } finally {
        light.destroy();
        ctx.restoreCamera();
    }
}

/**
 * A2-1a's marks on the `saltlight-dusk` painting (painting px): Lanturn in
 * the sea off the beach, Corsola at the water's edge, Wingull in the sky by
 * the lighthouse, and the pair on the sand below the huts. Small under the
 * cliff (`scale`), as the epilogue's Ampharos is on the same painting.
 */
export const SALTLIGHT_STAGING = {
    lanturn: { at: { x: 236, y: 122 }, facing: 'left' },
    corsola: { at: { x: 186, y: 114 }, facing: 'left' },
    wingull: { at: { x: 140, y: 40 }, facing: 'right' },
    hero: { at: { x: 150, y: 128 }, facing: 'right' },
    partner: { at: { x: 166, y: 124 }, facing: 'right' },
    scale: 0.6,
} as const satisfies Record<string, PaintingMark | number>;

/** What A2-1a loads (declared in the scene): nobody walks; Wingull hops in the air. */
export function saltlightAnimations(script: StoryScript): CutsceneAnimationDecl {
    const C = ACT2_LANDING_CAST;
    return paintingAnimations([C.lanturn, C.corsola, C.wingull, script.cast.hero, script.cast.partner].map(member => ({ species: member.species })));
}

/**
 * A2-1a: Saltlight, told from the Landing over the `saltlight-dusk` painting
 * (the fallback to `playSaltlightOnMap`), its people on it
 * (`SALTLIGHT_STAGING`). Lanturn looks up at the lamp it lit, Wingull hops
 * at it, Corsola has seen it all before; the light gutters, and the pair
 * turn north on the hook.
 */
export async function playSaltlight(ctx: Act2LandingContext): Promise<void> {
    const lines = linesFor(ctx);
    // The map on screen: where Saltlight is, up the coast (`STORY_MAP_STEPS`).
    const say = (table: readonly SceneLine[]) => cueLines(lines(table), storyMapCues(ctx.map, table, STORY_MAP_STEPS.saltlight));
    const L = ACT2_LANDING_LINES.saltlight;
    const S = SALTLIGHT_STAGING;
    const C = ACT2_LANDING_CAST;
    const still = ctx.reducedMotion();
    const black = await overBackdrop(ctx.scene, 'saltlight-dusk', still ? 0 : 700);
    let cast: PaintingCast<'lanturn' | 'corsola' | 'wingull' | 'hero' | 'partner'> | null = null;
    try {
        // Spawned where the walker stands (it is off the painting at once), as the epilogue's Ampharos.
        const spawn = { x: ctx.playerSprite.x, y: ctx.playerSprite.y };
        cast = await PaintingCast.stand(
            { scene: ctx.scene, stage: ctx.stage, waypoint: () => spawn },
            black,
            {
                lanturn: paintingRole(C.lanturn, S.lanturn, S.scale),
                corsola: paintingRole(C.corsola, S.corsola, S.scale),
                wingull: paintingRole(C.wingull, S.wingull, S.scale),
                ...pairRoles(ctx.script, S, S.scale),
            },
            { still, animations: saltlightAnimations(ctx.script) },
        );
        const c = cast;
        await ctx.say(say(L.open));
        // The lamp comes up at dusk, sweeps once…
        await black.flare(SALTLIGHT_LAMP, { peak: 0.5, inMs: still ? 0 : 900, holdMs: 600, outMs: still ? 0 : 900 });
        await ctx.say(
            cueLines(say(L.lit), {
                0: () => c.face('lanturn', 'up-left'),
                1: () => {
                    void c.emote('wingull', '!');
                    void c.hop('wingull', 2);
                },
                2: () => void c.emote('corsola', '…'),
            }),
        );
        // …and gutters out by the second bell.
        await black.flare(SALTLIGHT_LAMP, { peak: 0.2, inMs: still ? 0 : 300, outMs: still ? 0 : 1400 });
        await ctx.say(
            cueLines(say(L.out), {
                1: () => {
                    c.face('lanturn', 'left');
                    void c.emote('lanturn', '…');
                },
                2: () => void c.emote('hero', '?'),
            }),
        );
        await ctx.say(
            cueLines(say(L.hook), {
                // "I watch the north for them": up the coast.
                0: () => c.face('lanturn', 'up'),
                1: () => void c.emote('corsola', '?'),
                2: () => {
                    c.face('partner', 'up');
                    c.face('hero', 'up');
                    void c.emote('partner', '!');
                },
            }),
        );
        await black.lift(ctx.reducedMotion() ? 0 : 700);
    } finally {
        black.destroy();
        cast?.dismiss();
        ctx.restoreCamera();
    }
}
