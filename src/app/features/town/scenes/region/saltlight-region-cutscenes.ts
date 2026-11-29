// stage-audit: features/town/scenes/region/saltlight-region-cutscenes.spec.ts
import type { CutsceneAnimationDecl, StageActor, StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { CUTSCENE_WALK_ANIMATIONS, SPRITE_STILL_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { spriteVariantFor } from '../../../../shared/lib/sprites/sprite-variant';
import { bounded, fadeCameraOut } from '../../../../core/scenes/base/camera-fade';
import { CAMERA_FADE_EVENTS } from '../../../../core/scenes/base/camera-fade-events';
import type { StoryScript } from '../../../story/lib/story-script';
import { castLines, lightScene, type SceneLine } from '../../../story/scenes/story-staging';
import { BELL_RING_SFX } from '../../../dungeon/scenes/keeper-scenes.act4';
import { ACT2_LANDING_CAST, ACT2_LANDING_LINES, SALTLIGHT_LAMP } from '../district/act2-landing-cutscenes';
import { ACT2_SALTLIGHT_EPILOGUE_CAST, ACT2_SALTLIGHT_EPILOGUE_LINES } from '../district/act2-saltlight-epilogue';
import { SALTLIGHT_LAMP_POINT, SALTLIGHT_MAP } from './region-maps';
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
} from './region-story-staging';
import { storyMapCues } from '../../lib/story-map/story-map';
import { STORY_MAP_STEPS } from '../../lib/story-map/story-map-views';
import { cueLines } from '../hub-world/line-cues';

/**
 * Saltlight's two story scenes, told on Saltlight's own map (R85: "Saltlight
 * is just a background image, we used to have a map/region people can walk
 * on right?"). The Landing hands each one over (`region-story-handoff.ts`),
 * `SaltlightScene` plays it on arrival, records the beat and sends the
 * player back to the Landing. The lines are the Landing's
 * (`ACT2_LANDING_LINES.saltlight`, `ACT2_SALTLIGHT_EPILOGUE_LINES`), so the
 * story browser's Script tab still reads them there; the painted versions
 * (`playSaltlight`, `playSaltlightEpilogue`) are what the Landing tells while
 * this map's painting will not load.
 *
 * - **A2-1a, Saltlight**, at dusk: the hero and the Partner come along the
 *   beach from the path, past Corsola's shell stall and the Wingulls, to the
 *   water's edge facing the lighthouse, where Lanturn keeps it from the water.
 *   The lamp comes up on the tower, the Wingulls cheer it (the camera takes
 *   them and Corsola in for their lines), it gutters out by the second bell,
 *   and Lanturn turns to the pair to tell them so. The Partner answers
 *   Corsola's "Rainbows don't come out at night" looking back at the stall.
 * - **A2-5e, Ampharos goes to Saltlight**, at dusk after the act card: the
 *   pair watch from the beach. Ampharos walks along it from the path, past
 *   them, to the water's edge across from Lanturn; the lamp comes up on the
 *   tower with a spark off his tail, holds through the second bell (a ring
 *   and a dip), and he walks home the way he came while it burns on. The
 *   Partner's last line is said looking up the coast at it.
 *
 * Each grades the map to dusk (`lightScene`), lights the lamp ON the map over
 * the painted lantern room (`mapLamp`, above the grade), and ends on a fade
 * that the region holds while it sends the player home. Under reduced motion
 * nobody walks and nothing pans: everyone is placed on their mark and the
 * camera cuts. A body whose sprite will not load is left out; its lines still
 * play. The townsfolk stand where the map stands them between scenes
 * (`townsfolkSpot`), which the district hides while a scene plays.
 */

/** The map's points the scenes stand their cast on (`region-saltlight.json`'s Stations layer). */
export type SaltlightAnchor = 'corsola' | 'wingulls' | 'boats' | 'lighthouse';

/**
 * Every walker's mark, as an offset from a point on the map, all held to
 * Saltlight's collision by `saltlight-region-cutscenes.spec.ts`:
 *
 * - `enter`, from the shell stall (`corsola`): where the path meets the
 *   beach, west of the stall.
 * - `watch`, from the boats: the water's edge at the east end of the beach,
 *   facing the lighthouse (A2-1a).
 * - `watchBack`, from the boats: a step back from it, where the pair watch
 *   A2-5e and leave the edge to Ampharos.
 * - `shore`, from the boats: Ampharos at the water's edge across from Lanturn.
 */
export const SALTLIGHT_STORY_MARKS = {
    enter: { hero: { dx: -46, dy: -16 }, partner: { dx: -64, dy: -12 } },
    watch: { hero: { dx: 40, dy: -26 }, partner: { dx: 62, dy: -28 } },
    watchBack: { hero: { dx: 14, dy: -24 }, partner: { dx: -6, dy: -22 } },
    shore: { dx: 70, dy: -26 },
} as const satisfies Record<string, MarkOffset | Record<'hero' | 'partner', MarkOffset>>;

/** The lamp coming up and going out (A2-1a), and coming up to stay (A2-5e). */
export const SALTLIGHT_LAMP_BEATS = {
    lit: { peak: 0.5, inMs: 900 },
    gutter: { peak: 0, inMs: 1400 },
    together: { peak: 0.6, inMs: 900 },
} as const;

/** Where the townsfolk of a Saltlight scene stand, off the map's own rows; null for one the map has no spot for. */
export interface SaltlightSpots {
    lanturn: StagePoint | null;
    corsola: StagePoint | null;
    wingulls: StagePoint[];
}

export function saltlightSpots(anchor: (name: SaltlightAnchor) => StagePoint | null): SaltlightSpots {
    const spot = (poi: string, npc: string, at: SaltlightAnchor) => {
        const point = anchor(at);
        return point ? townsfolkSpot(SALTLIGHT_MAP, poi, npc, point) : null;
    };
    return {
        lanturn: spot('lighthouse', 'lanturn', 'lighthouse'),
        corsola: spot('shells', 'corsola', 'corsola'),
        wingulls: [spot('wingulls', 'wingull-1', 'wingulls'), spot('wingulls', 'wingull-2', 'wingulls')].filter((at): at is StagePoint => at !== null),
    };
}

/** What A2-1a loads before its first beat: the pair walk; the townsfolk stand (Idle). */
export function saltlightAnimations(script: StoryScript): CutsceneAnimationDecl {
    const still = (species: string) => ({ species, animations: SPRITE_STILL_ANIMATIONS });
    return [
        { species: script.cast.hero.species, animations: CUTSCENE_WALK_ANIMATIONS },
        { species: script.cast.partner.species, animations: CUTSCENE_WALK_ANIMATIONS },
        still(ACT2_LANDING_CAST.lanturn.species),
        still(ACT2_LANDING_CAST.corsola.species),
        still(ACT2_LANDING_CAST.wingull.species),
    ];
}

/** What A2-5e loads: Ampharos walks; the pair turn where they stand; Lanturn stays in the water. */
export function saltlightEpilogueAnimations(script: StoryScript): CutsceneAnimationDecl {
    return [
        { species: script.cast.hero.species, animations: SPRITE_STILL_ANIMATIONS },
        { species: script.cast.partner.species, animations: SPRITE_STILL_ANIMATIONS },
        { species: ACT2_SALTLIGHT_EPILOGUE_CAST.ampharos.species, animations: CUTSCENE_WALK_ANIMATIONS },
        { species: ACT2_SALTLIGHT_EPILOGUE_CAST.lanturn.species, animations: SPRITE_STILL_ANIMATIONS },
    ];
}

/**
 * A2-1a on Saltlight's map. Resolves true once told to its last line, the
 * camera faded to black for the way home; throws whatever a beat threw.
 * Strikes its set in `finally` either way (the cast, the grade, the lamp),
 * and the walker stands where the hero stood.
 */
export async function playSaltlightOnMap(ctx: RegionStoryContext): Promise<boolean> {
    const say = castLines(ctx.script, ACT2_LANDING_CAST, ctx.speciesName);
    // The map on screen on the lines that talk about it (`STORY_MAP_STEPS`).
    const tell = (table: readonly SceneLine[]) => ctx.say(cueLines(say(table), storyMapCues(ctx.map, table, STORY_MAP_STEPS.saltlight)));
    const L = ACT2_LANDING_LINES.saltlight;
    const M = SALTLIGHT_STORY_MARKS;
    const kit = regionStoryKit(ctx);
    const camera = ctx.scene.cameras.main;
    const anchor = (name: SaltlightAnchor) => ctx.anchor(name);
    const spots = saltlightSpots(anchor);
    const corsolaAt = anchor('corsola');
    const boats = anchor('boats');
    let light: { destroy(): void } | null = null;
    let lamp: MapLamp | null = null;
    let hero: StageActor | null = null;

    try {
        await bounded(ctx.stage.ensureLoaded(saltlightAnimations(ctx.script)));
        light = lightScene(ctx.scene, 'dusk', { reducedMotion: kit.still });
        lamp = mapLamp(ctx.scene, ctx.director, SALTLIGHT_LAMP_POINT, SALTLIGHT_LAMP, kit.still);

        const { hero: heroMember, partner: partnerMember } = ctx.script.cast;
        // Under reduced motion the pair are already at the water's edge.
        const start = kit.still ? (boats ? { at: boats, marks: M.watch } : null) : corsolaAt ? { at: corsolaAt, marks: M.enter } : null;
        const [heroActor, partner, lanturn, corsola, ...wingulls] = await Promise.all([
            start ? kit.stand(heroMember.species, markFrom(start.at, start.marks.hero), { facing: 'right', footing: 'ground', variant: spriteVariantFor(heroMember) }) : null,
            start ? kit.stand(partnerMember.species, markFrom(start.at, start.marks.partner), { facing: 'right', footing: 'ground', variant: spriteVariantFor(partnerMember) }) : null,
            spots.lanturn ? kit.stand(ACT2_LANDING_CAST.lanturn.species, spots.lanturn, { facing: 'up', footing: 'post' }) : null,
            spots.corsola ? kit.stand(ACT2_LANDING_CAST.corsola.species, spots.corsola, { facing: 'up', footing: 'post' }) : null,
            ...spots.wingulls.map((at, i) => kit.stand(ACT2_LANDING_CAST.wingull.species, at, { facing: i === 0 ? 'right' : 'left', footing: 'post' })),
        ]);
        hero = heroActor;
        ctx.setPlayerVisible(false);

        // Along the beach to the water's edge, the camera coming round to the lighthouse.
        const heroWatch = boats ? markFrom(boats, M.watch.hero) : null;
        const partnerWatch = boats ? markFrom(boats, M.watch.partner) : null;
        const view = framing([...[heroWatch, partnerWatch, spots.lanturn].filter((at): at is StagePoint => at !== null), SALTLIGHT_LAMP_POINT]);
        if (!kit.still && hero && partner) {
            camera.stopFollow();
            camera.centerOn(hero.position.x, hero.position.y);
        }
        const walk = heroWatch && hero ? walkMs(hero.position, heroWatch) : 900;
        await bounded(Promise.all([
            kit.look(view, walk),
            heroWatch ? kit.move(hero, heroWatch) : Promise.resolve(),
            partnerWatch ? kit.move(partner, partnerWatch) : Promise.resolve(),
        ]));
        hero?.face('up-right');
        partner?.face('up-right');
        await tell(L.open);

        // The lamp comes up at dusk; Lanturn says so, and the Wingulls cheer it.
        await lamp.flare(SALTLIGHT_LAMP_BEATS.lit);
        lamp.burn();
        await tell(L.lit.slice(0, 1));
        const shore = framing([...(spots.corsola ? [spots.corsola] : []), ...spots.wingulls]);
        if (spots.corsola || spots.wingulls.length > 0) await kit.look(shore, 900);
        const [wingull] = wingulls;
        if (wingull) await bounded(ctx.director.emote(wingull.sprite, '!', 600));
        await tell(L.lit.slice(1));

        // …and it gutters out by the second bell.
        await kit.look(view, 900);
        await lamp.flare(SALTLIGHT_LAMP_BEATS.gutter);
        if (lanturn) lanturn.faceToward(hero?.position ?? partner?.position ?? lanturn.position);
        if (hero && lanturn) hero.faceToward(lanturn.position);
        await tell(L.out);
        if (lanturn) lanturn.face('up');
        await tell(L.hook.slice(0, 2));
        // "This one does": said back at Corsola's stall, then the Partner's "!" for Mt. Faraway.
        if (partner && corsola) partner.faceToward(corsola.position);
        await tell(L.hook.slice(2));
        if (partner) await bounded(ctx.director.emote(partner.sprite, '!', 600));

        await bounded(fadeCameraOut(camera, 700, CAMERA_FADE_EVENTS));
        return true;
    } finally {
        const standAt = hero?.position;
        kit.strike();
        lamp?.destroy();
        light?.destroy();
        if (standAt) ctx.standPlayer(standAt, 'up-right');
        ctx.setPlayerVisible(true);
        ctx.restoreCamera();
    }
}

/**
 * A2-5e on Saltlight's map. Resolves true once told to its last line, the
 * camera faded to black for the way home; throws whatever a beat threw.
 * Strikes its set in `finally` either way, and the walker stands where the
 * hero stood.
 */
export async function playSaltlightEpilogueOnMap(ctx: RegionStoryContext): Promise<boolean> {
    const say = castLines(ctx.script, ACT2_SALTLIGHT_EPILOGUE_CAST, ctx.speciesName);
    const tell = (table: readonly SceneLine[]) => ctx.say(say(table));
    const L = ACT2_SALTLIGHT_EPILOGUE_LINES;
    const M = SALTLIGHT_STORY_MARKS;
    const kit = regionStoryKit(ctx);
    const camera = ctx.scene.cameras.main;
    const anchor = (name: SaltlightAnchor) => ctx.anchor(name);
    const spots = saltlightSpots(anchor);
    const corsolaAt = anchor('corsola');
    const boats = anchor('boats');
    const enter = corsolaAt ? markFrom(corsolaAt, M.enter.hero) : null;
    const shore = boats ? markFrom(boats, M.shore) : null;
    let light: { destroy(): void } | null = null;
    let lamp: MapLamp | null = null;
    let hero: StageActor | null = null;

    try {
        await bounded(ctx.stage.ensureLoaded(saltlightEpilogueAnimations(ctx.script)));
        light = lightScene(ctx.scene, 'dusk', { reducedMotion: kit.still });
        lamp = mapLamp(ctx.scene, ctx.director, SALTLIGHT_LAMP_POINT, SALTLIGHT_LAMP, kit.still);

        const { hero: heroMember, partner: partnerMember } = ctx.script.cast;
        const ampharosFrom = kit.still ? shore : enter;
        const [heroActor, partner, lanturn, ampharos] = await Promise.all([
            boats ? kit.stand(heroMember.species, markFrom(boats, M.watchBack.hero), { facing: 'up-right', footing: 'ground', variant: spriteVariantFor(heroMember) }) : null,
            boats ? kit.stand(partnerMember.species, markFrom(boats, M.watchBack.partner), { facing: 'up-right', footing: 'ground', variant: spriteVariantFor(partnerMember) }) : null,
            spots.lanturn ? kit.stand(ACT2_SALTLIGHT_EPILOGUE_CAST.lanturn.species, spots.lanturn, { facing: 'up', footing: 'post' }) : null,
            ampharosFrom ? kit.stand(ACT2_SALTLIGHT_EPILOGUE_CAST.ampharos.species, ampharosFrom, { facing: 'right', footing: 'ground' }) : null,
        ]);
        hero = heroActor;
        ctx.setPlayerVisible(false);

        // He came up the coast road on foot: he is still walking it, past the pair, as the box opens.
        const view = framing([...[shore, hero?.position, partner?.position, spots.lanturn].filter((at): at is StagePoint => !!at), SALTLIGHT_LAMP_POINT]);
        if (!kit.still && ampharos) {
            camera.stopFollow();
            camera.centerOn(ampharos.position.x, ampharos.position.y);
        }
        const walk = ampharos && shore ? walkMs(ampharos.position, shore) : 900;
        const walkedUp = bounded(Promise.all([kit.look(view, walk), shore ? kit.move(ampharos, shore) : Promise.resolve()]));
        await tell(L.open);
        await walkedUp;
        // The pair, watching him go by: who he is to Lanturn, and why the lamp.
        await tell(L.why);
        if (ampharos && lanturn) ampharos.faceToward(lanturn.position);
        if (lanturn) {
            lanturn.faceToward(ampharos?.position ?? lanturn.position);
            await bounded(ctx.director.emote(lanturn.sprite, '!', 600));
        }
        await tell(L.meet);

        // Two of them at the lamp: a spark off his tail, and it comes up brighter than it ever did alone.
        if (ampharos) void bounded(ctx.director.sparkle(ampharos.sprite, 4, 14, 360));
        await lamp.flare(SALTLIGHT_LAMP_BEATS.together);
        lamp.burn();
        await tell(L.lit);

        // The second bell, where it always went out: a dip, and this time the light holds.
        ctx.playSfx(BELL_RING_SFX);
        await lamp.dip();
        await tell(L.bell);
        await tell(L.watch);
        await tell(L.thanks);

        // Ampharos walks home in the dark with the light at his back.
        if (ampharos) {
            ampharos.face('left');
            if (kit.still || !enter) ampharos.setAlpha(0);
            else void kit.move(ampharos, enter).then(() => ampharos.setAlpha(0));
        }
        const [close, ...after] = L.close;
        await tell([close]);
        // Looking up the coast at it.
        partner?.face('up-right');
        hero?.face('up-right');
        await tell(after);

        await bounded(fadeCameraOut(camera, 900, CAMERA_FADE_EVENTS));
        return true;
    } finally {
        const standAt = hero?.position;
        kit.strike();
        lamp?.destroy();
        light?.destroy();
        if (standAt) ctx.standPlayer(standAt, 'up-right');
        ctx.setPlayerVisible(true);
        ctx.restoreCamera();
    }
}
