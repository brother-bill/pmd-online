// stage-audit: features/town/scenes/region/harrowfield-region-cutscene.spec.ts
import type { CutsceneAnimationDecl, StageActor, StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { CUTSCENE_WALK_ANIMATIONS, SPRITE_STILL_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { spriteVariantFor } from '../../../../shared/lib/sprites/sprite-variant';
import { bounded, fadeCameraOut } from '../../../../core/scenes/base/camera-fade';
import { CAMERA_FADE_EVENTS } from '../../../../core/scenes/base/camera-fade-events';
import type { StoryScript } from '../../../story/lib/story-script';
import type { SceneLine } from '../../../story/scenes/story-staging';
import { ACT4_SQUARE_CAST, ACT4_SQUARE_LINES, act4SquareLines } from '../hub-world/act4-square-cutscenes';
import { HARROWFIELD_MAP } from './region-maps';
import { framing, markFrom, regionStoryKit, townsfolkSpot, walkMs, type MarkOffset, type RegionStoryContext } from './region-story-staging';
import { storyMapCues } from '../../lib/story-map/story-map';
import { STORY_MAP_STEPS } from '../../lib/story-map/story-map-views';
import { cueLines } from '../hub-world/line-cues';

/**
 * A4-1a "Harrowfield", told on Harrowfield's own map (R85: "harrowfield? is
 * just a still background image… I remember we created regions at some
 * point"). The square hands it over (`region-story-handoff.ts`),
 * `HarrowfieldScene` plays it on arrival, records the beat (the shrine
 * carrot: Calyrex reads it) and sends the player back to the square. The
 * lines are the square's (`ACT4_SQUARE_LINES.harrowfield`), so the story
 * browser's Script tab still reads them there; `playHarrowfield` is what the
 * square tells over the painting while this map's painting will not load.
 *
 * By day, with no grade: the hero and the Partner walk in by the west road
 * and down the side path to the old stone, where Miltank stands with the
 * carrot and Skwovet sits by the hay. Miltank turns to them for the carrot,
 * and the carrot going in the bag is a sparkle off the stone to the Partner.
 * Skwovet turns to them for the spoon; on the apple by the fence the camera
 * takes in Applin, who the Partner turns to ask. Applin answers with a "…".
 * The scene ends on a fade that the region holds while it sends the player
 * home.
 *
 * Under reduced motion nobody walks and nothing pans: everyone is placed on
 * their mark and the camera cuts. A body whose sprite will not load is left
 * out; its lines still play. The townsfolk stand where the map stands them
 * between scenes (`townsfolkSpot`).
 */

/** The map's points the scene stands its cast on (`region-harrowfield.json`'s Stations layer). */
export type HarrowfieldAnchor = 'spawn' | 'stone' | 'miltank' | 'skwovet' | 'applin';

/**
 * The pair's marks, as offsets from points on the map, held to Harrowfield's
 * collision by `harrowfield-region-cutscene.spec.ts`:
 *
 * - `enter`, from the arrival (`spawn`): on the west road, the hero a step ahead.
 * - `stone`, from the stone: on the grass above it, beside Skwovet, Miltank below.
 */
export const HARROWFIELD_STORY_MARKS = {
    enter: { hero: { dx: 40, dy: 0 }, partner: { dx: 22, dy: 2 } },
    stone: { hero: { dx: -14, dy: -20 }, partner: { dx: 12, dy: -18 } },
} as const satisfies Record<string, Record<'hero' | 'partner', MarkOffset>>;

/** Where Harrowfield's townsfolk stand, off the map's own rows; null for one the map has no spot for. */
export interface HarrowfieldSpots {
    miltank: StagePoint | null;
    skwovet: StagePoint | null;
    applin: StagePoint | null;
}

export function harrowfieldSpots(anchor: (name: HarrowfieldAnchor) => StagePoint | null): HarrowfieldSpots {
    const spot = (id: 'miltank' | 'skwovet' | 'applin') => {
        const point = anchor(id);
        return point ? townsfolkSpot(HARROWFIELD_MAP, id, id, point) : null;
    };
    return { miltank: spot('miltank'), skwovet: spot('skwovet'), applin: spot('applin') };
}

/** What the scene loads before its first beat: the pair walk; the townsfolk stand (Idle). */
export function harrowfieldAnimations(script: StoryScript): CutsceneAnimationDecl {
    const still = (species: string) => ({ species, animations: SPRITE_STILL_ANIMATIONS });
    return [
        { species: script.cast.hero.species, animations: CUTSCENE_WALK_ANIMATIONS },
        { species: script.cast.partner.species, animations: CUTSCENE_WALK_ANIMATIONS },
        still(ACT4_SQUARE_CAST.miltank.species),
        still(ACT4_SQUARE_CAST.skwovet.species),
        still(ACT4_SQUARE_CAST.applin.species),
    ];
}

/** The line that puts Applin on screen ("There is an apple by the fence, with somebody inside it."). */
export const APPLIN_CUE_KEY = 'story.act4.harrowfield.6';

/** The glint of the chain link by the stone (A4-1a): the purple the narration gives the buyer's chains. */
export const CHAIN_GLINT = { color: '#d9a6ff', stroke: '#4b1d6b' } as const;

/**
 * A4-1a on Harrowfield's map. Resolves true once told to its last line, the
 * camera faded to black for the way home; throws whatever a beat threw.
 * Strikes its set in `finally` either way, and the walker stands where the
 * hero stood.
 */
export async function playHarrowfieldOnMap(ctx: RegionStoryContext): Promise<boolean> {
    const say = act4SquareLines(ctx.script, ctx.speciesName);
    // The map on screen on the lines that talk about it (`STORY_MAP_STEPS`).
    const tell = (table: readonly SceneLine[]) => ctx.say(cueLines(say(table), storyMapCues(ctx.map, table, STORY_MAP_STEPS.harrowfield)));
    const L = ACT4_SQUARE_LINES.harrowfield;
    const M = HARROWFIELD_STORY_MARKS;
    const kit = regionStoryKit(ctx);
    const camera = ctx.scene.cameras.main;
    const anchor = (name: HarrowfieldAnchor) => ctx.anchor(name);
    const spots = harrowfieldSpots(anchor);
    const spawn = anchor('spawn');
    const stone = anchor('stone');
    let hero: StageActor | null = null;

    try {
        await bounded(ctx.stage.ensureLoaded(harrowfieldAnimations(ctx.script)));
        const { hero: heroMember, partner: partnerMember } = ctx.script.cast;
        const start = kit.still ? (stone ? { at: stone, marks: M.stone } : null) : spawn ? { at: spawn, marks: M.enter } : null;
        const [heroActor, partner, miltank, skwovet, applin] = await Promise.all([
            start ? kit.stand(heroMember.species, markFrom(start.at, start.marks.hero), { facing: 'right', footing: 'ground', variant: spriteVariantFor(heroMember) }) : null,
            start ? kit.stand(partnerMember.species, markFrom(start.at, start.marks.partner), { facing: 'right', footing: 'ground', variant: spriteVariantFor(partnerMember) }) : null,
            spots.miltank ? kit.stand(ACT4_SQUARE_CAST.miltank.species, spots.miltank, { facing: 'left', footing: 'post' }) : null,
            spots.skwovet ? kit.stand(ACT4_SQUARE_CAST.skwovet.species, spots.skwovet, { facing: 'down', footing: 'post' }) : null,
            spots.applin ? kit.stand(ACT4_SQUARE_CAST.applin.species, spots.applin, { facing: 'right', footing: 'post' }) : null,
        ]);
        hero = heroActor;
        ctx.setPlayerVisible(false);

        // In by the west road and down the side path to the stone, the camera with them.
        const heroAt = stone ? markFrom(stone, M.stone.hero) : null;
        const partnerAt = stone ? markFrom(stone, M.stone.partner) : null;
        const view = framing([heroAt, partnerAt, stone, spots.miltank, spots.skwovet].filter((at): at is StagePoint => at !== null));
        if (!kit.still && hero) {
            camera.stopFollow();
            camera.centerOn(hero.position.x, hero.position.y);
        }
        const walk = heroAt && hero ? walkMs(hero.position, heroAt) : 900;
        await bounded(Promise.all([
            stone ? kit.look(view, walk) : Promise.resolve(),
            heroAt ? kit.move(hero, heroAt) : Promise.resolve(),
            partnerAt ? kit.move(partner, partnerAt) : Promise.resolve(),
        ]));
        const toward = spots.miltank ?? stone;
        if (toward) {
            hero?.faceToward(toward);
            partner?.faceToward(toward);
        }
        await tell(L.open);

        // The first carrot: Miltank turns to the pair, and it goes in the bag.
        if (miltank) miltank.faceToward(hero?.position ?? partner?.position ?? miltank.position);
        await tell(L.carrot.slice(0, -1));
        if (stone && partner) {
            await bounded(ctx.director.sparkle(stone, 4, 12, 320));
            await bounded(ctx.director.sparkle(partner.sprite, 6, 16, 380));
        }
        await tell(L.carrot.slice(-1));

        // A purple glint by the stone (owner 2026-11-29): one link of chain,
        // gone when the Partner reaches for it. The hero sees it.
        if (stone) await bounded(ctx.director.sparkle(stone, 3, 10, 260, CHAIN_GLINT));
        if (hero) void bounded(ctx.director.emote(hero.sprite, '!', 600));
        await tell(L.link);

        // Skwovet and the spoon; then the apple by the fence, with somebody inside it.
        if (skwovet) {
            skwovet.faceToward(partner?.position ?? hero?.position ?? skwovet.position);
            if (partner) partner.faceToward(skwovet.position);
        }
        const cue = L.village.findIndex(line => line.key === APPLIN_CUE_KEY);
        await tell(L.village.slice(0, cue));
        if (spots.applin) await kit.look(framing([spots.applin, ...(partner ? [partner.position] : [])]), 900);
        if (partner && spots.applin) partner.faceToward(spots.applin);
        if (hero && spots.applin) hero.faceToward(spots.applin);
        await tell(L.village.slice(cue, -2));
        if (applin) await bounded(ctx.director.emote(applin.sprite, '…', 700));
        await tell(L.village.slice(-2));

        await bounded(fadeCameraOut(camera, 700, CAMERA_FADE_EVENTS));
        return true;
    } finally {
        const standAt = hero?.position;
        kit.strike();
        if (standAt) ctx.standPlayer(standAt, 'down');
        ctx.setPlayerVisible(true);
        ctx.restoreCamera();
    }
}
