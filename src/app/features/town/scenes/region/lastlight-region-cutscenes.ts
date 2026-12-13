// stage-audit: features/town/scenes/region/lastlight-region-cutscenes.spec.ts
import type { CutsceneAnimationDecl, StageActor, StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { CUTSCENE_WALK_ANIMATIONS, SPRITE_STILL_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { spriteVariantFor } from '../../../../shared/lib/sprites/sprite-variant';
import { bounded, fadeCameraOut } from '../../../../core/scenes/base/camera-fade';
import { CAMERA_FADE_EVENTS } from '../../../../core/scenes/base/camera-fade-events';
import type { StoryScript } from '../../../story/lib/story-script';
import type { SceneLine } from '../../../story/scenes/story-staging';
import { lightScene } from '../../../story/scenes/story-staging';
import type { StoryProp } from '../../../story/scenes/story-backdrops';
import { SALTLIGHT_LAMP } from '../district/act2-landing-cutscenes';
import { ACT4_SQUARE_CAST, ACT4_SQUARE_LINES, act4SquareLines } from '../hub-world/act4-square-cutscenes';
import { LASTLIGHT_LAMP_POINT, LASTLIGHT_MAP } from './region-maps';
import {
    framing,
    mapLamp,
    markFrom,
    regionStoryKit,
    townsfolkSpot,
    walkMs,
    type MapLamp,
    type MarkOffset,
    type RegionStoryContext,
    type RegionStoryKit,
} from './region-story-staging';
import { storyMapCues } from '../../lib/story-map/story-map';
import { STORY_MAP_STEPS } from '../../lib/story-map/story-map-views';
import { cueLines } from '../hub-world/line-cues';

/**
 * Lastlight's two story scenes, told on its own map (R85, doc 71 §15 item
 * 20). The square hands each one over (`region-story-handoff.ts`),
 * `LastlightScene` plays it on arrival, records the beat and sends the
 * player back to the square. The lines are the square's
 * (`ACT4_SQUARE_LINES.lastlight`, `.masks`), so the story browser's Script
 * tab still reads them there; `playLastlight` and `playMasks` are what the
 * square tells over the painting while this map's painting will not load.
 *
 * Both at dusk (doc 71's place table), the map graded (`lightScene`):
 *
 * - **A4-2a, Lastlight**: the hero and the Partner walk in by the west road
 *   to Kirlia's board, Kirlia beside it. The camera goes on down the road to
 *   the lamp at its end, Lampent floating by it and Spiritomb below, for the
 *   lamp and the letter on its post. Lampent lights it (a glow over the
 *   painted lamp head, above the grade, `mapLamp`) and Kirlia flinches, the
 *   camera taking in the lamp and the board at once; Spiritomb is pleased
 *   with its forty. Then back at the board Kirlia turns to the pair to read
 *   it to them, and feels something from the hero. From here on the lamp
 *   burns on the map (`LastlightScene`).
 * - **Kirlia's masks talk**, after the third Path: the pair walk in to the
 *   board, the lamp burning down the road, and lay the three masks before it
 *   (`MASKS_BEFORE_THE_BOARD`, stone-gray, blue, red, as the line names
 *   them). Kirlia looks down at them for "These aren't theirs", and the
 *   Partner answers her.
 *
 * Each ends on a fade that the region holds while it sends the player home.
 * Under reduced motion nobody walks and nothing pans: the pair are placed on
 * their marks, the camera cuts and the lamp steps on. A body whose sprite or
 * a mask whose art will not load is left out; its lines still play. Kirlia
 * and Spiritomb stand where the map stands them between scenes
 * (`townsfolkSpot`).
 */

/** The map's points the scenes stand their cast on (`region-lastlight.json`'s Stations layer). */
export type LastlightAnchor = 'spawn' | 'board' | 'lamp' | 'kirlia' | 'spiritomb';

/**
 * Every mark, as an offset from a point on the map, the walkers' held to
 * Lastlight's collision by `lastlight-region-cutscenes.spec.ts`:
 *
 * - `enter`, from the arrival (`spawn`): on the west road, the hero a step ahead.
 * - `board`, from the board: on the road below it and Kirlia, facing up at them.
 * - `lampent`, from the lamp: floating by the lamp head (a floater: not held
 *   to the ground).
 */
export const LASTLIGHT_STORY_MARKS = {
    enter: { hero: { dx: 40, dy: 4 }, partner: { dx: 22, dy: 6 } },
    board: { hero: { dx: 0, dy: 42 }, partner: { dx: 22, dy: 40 } },
    lampent: { dx: -16, dy: -28 },
} as const satisfies Record<string, MarkOffset | Record<'hero' | 'partner', MarkOffset>>;

/** The three masks before Kirlia's board (offsets from the board), stone-gray, blue, red, as the line names them; and their size on the map. */
export const MASKS_BEFORE_THE_BOARD = {
    masks: [
        { prop: 'maskCornerstone', at: { dx: -12, dy: 10 } },
        { prop: 'maskWellspring', at: { dx: 0, dy: 12 } },
        { prop: 'maskHearthflame', at: { dx: 12, dy: 10 } },
    ],
    scale: 0.6,
} as const satisfies { masks: readonly { prop: StoryProp; at: MarkOffset }[]; scale: number };

/** The lamp coming up (A4-2a): a glow over the painted lamp head. */
export const LASTLIGHT_LAMP_BEATS = {
    lit: { peak: 0.55, inMs: 700 },
} as const;

/** Where Lastlight's people stand; null for one the map has no point for. */
export interface LastlightSpots {
    kirlia: StagePoint | null;
    spiritomb: StagePoint | null;
    lampent: StagePoint | null;
}

export function lastlightSpots(anchor: (name: LastlightAnchor) => StagePoint | null): LastlightSpots {
    const spot = (npc: 'kirlia' | 'spiritomb') => {
        const point = anchor(npc);
        return point ? townsfolkSpot(LASTLIGHT_MAP, npc, npc, point) : null;
    };
    const lamp = anchor('lamp');
    return { kirlia: spot('kirlia'), spiritomb: spot('spiritomb'), lampent: lamp ? markFrom(lamp, LASTLIGHT_STORY_MARKS.lampent) : null };
}

/** What A4-2a loads before its first beat: the pair walk; the rest stand (Idle). */
export function lastlightMapAnimations(script: StoryScript): CutsceneAnimationDecl {
    const still = (species: string) => ({ species, animations: SPRITE_STILL_ANIMATIONS });
    const C = ACT4_SQUARE_CAST;
    return [
        { species: script.cast.hero.species, animations: CUTSCENE_WALK_ANIMATIONS },
        { species: script.cast.partner.species, animations: CUTSCENE_WALK_ANIMATIONS },
        still(C.kirlia.species),
        still(C.spiritomb.species),
        still(C.lampent.species),
    ];
}

/** What the masks talk loads: the pair walk; Kirlia stands. */
export function masksMapAnimations(script: StoryScript): CutsceneAnimationDecl {
    return [
        { species: script.cast.hero.species, animations: CUTSCENE_WALK_ANIMATIONS },
        { species: script.cast.partner.species, animations: CUTSCENE_WALK_ANIMATIONS },
        { species: ACT4_SQUARE_CAST.kirlia.species, animations: SPRITE_STILL_ANIMATIONS },
    ];
}

/** The pair as both scenes bring them in: from the west road to the board, the camera with them. */
async function walkInToBoard(
    ctx: RegionStoryContext,
    kit: RegionStoryKit,
    anchor: (name: LastlightAnchor) => StagePoint | null,
    view: (pair: readonly StagePoint[]) => StagePoint | null,
): Promise<{ hero: StageActor | null; partner: StageActor | null }> {
    const M = LASTLIGHT_STORY_MARKS;
    const spawn = anchor('spawn');
    const board = anchor('board');
    const { hero: heroMember, partner: partnerMember } = ctx.script.cast;
    const [hero, partner] = await Promise.all([
        spawn ? kit.stand(heroMember.species, markFrom(spawn, M.enter.hero), { facing: 'right', footing: 'ground', variant: spriteVariantFor(heroMember) }) : null,
        spawn ? kit.stand(partnerMember.species, markFrom(spawn, M.enter.partner), { facing: 'right', footing: 'ground', variant: spriteVariantFor(partnerMember) }) : null,
    ]);
    const heroAt = board ? markFrom(board, M.board.hero) : null;
    const partnerAt = board ? markFrom(board, M.board.partner) : null;
    const camera = ctx.scene.cameras.main;
    if (!kit.still && hero) {
        camera.stopFollow();
        camera.centerOn(hero.position.x, hero.position.y);
    }
    const look = view([heroAt, partnerAt].filter((at): at is StagePoint => at !== null));
    const walk = heroAt && hero ? walkMs(hero.position, heroAt) : 900;
    await bounded(Promise.all([
        look ? kit.look(look, walk) : Promise.resolve(),
        heroAt ? kit.move(hero, heroAt) : Promise.resolve(),
        partnerAt ? kit.move(partner, partnerAt) : Promise.resolve(),
    ]));
    return { hero, partner };
}

/**
 * A4-2a on Lastlight's map. Resolves true once told to its last line, the
 * camera faded to black for the way home; throws whatever a beat threw.
 * Strikes its set in `finally` either way (the cast, the grade, the lamp),
 * and the walker stands where the hero stood.
 */
export async function playLastlightOnMap(ctx: RegionStoryContext): Promise<boolean> {
    const say = act4SquareLines(ctx.script, ctx.speciesName);
    // The map on screen on the lines that talk about it (`STORY_MAP_STEPS`).
    const tell = (table: readonly SceneLine[]) => ctx.say(cueLines(say(table), storyMapCues(ctx.map, table, STORY_MAP_STEPS.lastlight)));
    const L = ACT4_SQUARE_LINES.lastlight;
    const C = ACT4_SQUARE_CAST;
    const kit = regionStoryKit(ctx);
    const camera = ctx.scene.cameras.main;
    const anchor = (name: LastlightAnchor) => ctx.anchor(name);
    const spots = lastlightSpots(anchor);
    const board = anchor('board');
    let light: { destroy(): void } | null = null;
    let lamp: MapLamp | null = null;
    let hero: StageActor | null = null;

    try {
        await bounded(ctx.stage.ensureLoaded(lastlightMapAnimations(ctx.script)));
        light = lightScene(ctx.scene, 'dusk', { reducedMotion: kit.still });
        lamp = mapLamp(ctx.scene, ctx.director, LASTLIGHT_LAMP_POINT, SALTLIGHT_LAMP, kit.still);
        const [kirlia, spiritomb, lampent] = await Promise.all([
            spots.kirlia ? kit.stand(C.kirlia.species, spots.kirlia, { facing: 'left', footing: 'post' }) : null,
            spots.spiritomb ? kit.stand(C.spiritomb.species, spots.spiritomb, { facing: 'left', footing: 'post' }) : null,
            spots.lampent ? kit.stand(C.lampent.species, spots.lampent, { facing: 'left', footing: 'air' }) : null,
        ]);
        ctx.setPlayerVisible(false);
        const boardView = (pair: readonly StagePoint[]) => {
            const points = [...pair, ...(board ? [board] : []), ...(spots.kirlia ? [spots.kirlia] : [])];
            return points.length > 0 ? framing(points) : null;
        };
        const pair = await walkInToBoard(ctx, kit, anchor, boardView);
        hero = pair.hero;
        const { partner } = pair;
        const pairAt = [hero?.position, partner?.position].filter((at): at is StagePoint => !!at);

        // The lamp at the end of the road, unlit, and the letter on its post.
        const lampView = framing([LASTLIGHT_LAMP_POINT, ...(spots.lampent ? [spots.lampent] : []), ...(spots.spiritomb ? [spots.spiritomb] : [])]);
        hero?.faceToward(LASTLIGHT_LAMP_POINT);
        partner?.faceToward(LASTLIGHT_LAMP_POINT);
        await kit.look(lampView, 1200);
        await tell(L.open);

        // Lampent, helpfully near; it lights the lamp, and up at the board Kirlia flinches.
        if (lampent) void bounded(ctx.director.emote(lampent.sprite, '…', 700));
        await tell(L.lamp.slice(0, 1));
        await kit.look(framing([LASTLIGHT_LAMP_POINT, ...(spots.kirlia ? [spots.kirlia] : []), ...pairAt]), 900);
        await lamp.flare(LASTLIGHT_LAMP_BEATS.lit);
        lamp.burn();
        if (kirlia) void bounded(ctx.director.emote(kirlia.sprite, '!', 600));
        await tell(L.lamp.slice(1, 3));
        if (spiritomb) void bounded(ctx.director.emote(spiritomb.sprite, '♪', 700));
        await tell(L.lamp.slice(3));

        // Back at the board: Kirlia reads it to the pair, and feels something from the hero.
        const back = boardView(pairAt);
        if (back) await kit.look(back, 900);
        if (kirlia) kirlia.faceToward(hero?.position ?? partner?.position ?? kirlia.position);
        if (spots.kirlia) {
            hero?.faceToward(spots.kirlia);
            partner?.faceToward(spots.kirlia);
        }
        const feels = L.board.findIndex(line => line.key === 'story.act4.lastlight.7');
        await tell(L.board.slice(0, feels));
        if (kirlia) {
            if (hero) kirlia.faceToward(hero.position);
            void bounded(ctx.director.emote(kirlia.sprite, '?', 700));
        }
        await tell(L.board.slice(feels));

        await bounded(fadeCameraOut(camera, 700, CAMERA_FADE_EVENTS));
        return true;
    } finally {
        const standAt = hero?.position;
        kit.strike();
        lamp?.destroy();
        light?.destroy();
        if (standAt) ctx.standPlayer(standAt, 'up');
        ctx.setPlayerVisible(true);
        ctx.restoreCamera();
    }
}

/**
 * Kirlia's masks talk on Lastlight's map. Resolves true once told to its
 * last line, the camera faded to black for the way home; throws whatever a
 * beat threw. Strikes its set in `finally` either way (the cast, the masks,
 * the grade, the lamp), and the walker stands where the hero stood.
 */
export async function playMasksOnMap(ctx: RegionStoryContext): Promise<boolean> {
    const say = act4SquareLines(ctx.script, ctx.speciesName);
    const tell = (table: readonly SceneLine[]) => ctx.say(say(table));
    const L = ACT4_SQUARE_LINES.masks;
    const kit = regionStoryKit(ctx);
    const camera = ctx.scene.cameras.main;
    const anchor = (name: LastlightAnchor) => ctx.anchor(name);
    const spots = lastlightSpots(anchor);
    const board = anchor('board');
    let light: { destroy(): void } | null = null;
    let lamp: MapLamp | null = null;
    let hero: StageActor | null = null;

    try {
        await bounded(ctx.stage.ensureLoaded(masksMapAnimations(ctx.script)));
        light = lightScene(ctx.scene, 'dusk', { reducedMotion: kit.still });
        // Lit since A4-2a: it burns above the grade, down the road.
        lamp = mapLamp(ctx.scene, ctx.director, LASTLIGHT_LAMP_POINT, SALTLIGHT_LAMP, kit.still);
        lamp.burn();
        const kirlia = spots.kirlia ? await kit.stand(ACT4_SQUARE_CAST.kirlia.species, spots.kirlia, { facing: 'left', footing: 'post' }) : null;
        ctx.setPlayerVisible(false);
        const boardView = (pair: readonly StagePoint[]) => {
            const points = [...pair, ...(board ? [board] : []), ...(spots.kirlia ? [spots.kirlia] : [])];
            return points.length > 0 ? framing(points) : null;
        };
        const pair = await walkInToBoard(ctx, kit, anchor, boardView);
        hero = pair.hero;
        const { partner } = pair;
        if (kirlia) kirlia.faceToward(hero?.position ?? partner?.position ?? kirlia.position);

        // The three masks laid before the board as the line says so.
        const laid = board ? MASKS_BEFORE_THE_BOARD.masks.map(mask => markFrom(board, mask.at)) : [];
        if (board) {
            hero?.faceToward(board);
            partner?.faceToward(board);
            await bounded(Promise.all(MASKS_BEFORE_THE_BOARD.masks.map(mask => kit.prop(mask.prop, markFrom(board, mask.at), { scale: MASKS_BEFORE_THE_BOARD.scale }))));
        }
        await tell(L.open);

        // "They're not bullies." to the pair; then "(holding the three masks…)", down at them.
        if (spots.kirlia) {
            hero?.faceToward(spots.kirlia);
            partner?.faceToward(spots.kirlia);
        }
        await tell(L.talk.slice(0, 1));
        if (kirlia && laid.length > 0) {
            kirlia.faceToward(framing(laid));
            void bounded(ctx.director.emote(kirlia.sprite, '…', 700));
        }
        await tell(L.talk.slice(1, -1));
        if (partner) void bounded(ctx.director.emote(partner.sprite, '!', 600));
        await tell(L.talk.slice(-1));

        await bounded(fadeCameraOut(camera, 700, CAMERA_FADE_EVENTS));
        return true;
    } finally {
        const standAt = hero?.position;
        kit.strike();
        lamp?.destroy();
        light?.destroy();
        if (standAt) ctx.standPlayer(standAt, 'up');
        ctx.setPlayerVisible(true);
        ctx.restoreCamera();
    }
}
