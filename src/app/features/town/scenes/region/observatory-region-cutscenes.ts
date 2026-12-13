// stage-audit: features/town/scenes/region/observatory-region-cutscenes.spec.ts
import type { CutsceneAnimationDecl, StageActor, StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { CUTSCENE_WALK_ANIMATIONS, SPRITE_STILL_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { spriteVariantFor } from '../../../../shared/lib/sprites/sprite-variant';
import { bounded, fadeCameraOut } from '../../../../core/scenes/base/camera-fade';
import { CAMERA_FADE_EVENTS } from '../../../../core/scenes/base/camera-fade-events';
import type { StoryScript } from '../../../story/lib/story-script';
import { castLines, lightScene, type SceneLine } from '../../../story/scenes/story-staging';
import { ACT3_NORTH_CAST, ACT3_NORTH_LINES, type NorthDragon } from '../hub-world/act3-north-cutscenes';
import { OBSERVATORY_MAP } from './region-maps';
import { framing, markFrom, regionStoryKit, townsfolkSpot, walkMs, type MarkOffset, type RegionStoryContext, type RegionStoryKit } from './region-story-staging';
import { storyMapCues } from '../../lib/story-map/story-map';
import { STORY_MAP_STEPS } from '../../lib/story-map/story-map-views';
import { cueLines, type LineCues } from '../hub-world/line-cues';

/**
 * The Observatory's two story scenes, told on its own map (R85, doc 70 §14.1
 * item 2). The square hands each one over (`region-story-handoff.ts`),
 * `ObservatoryScene` plays it on arrival, records the beat and sends the
 * player back to the square. The lines are the square's
 * (`ACT3_NORTH_LINES.observatory`, `.charizardGoes`), so the story browser's
 * Script tab still reads them there; `playObservatory` and
 * `playCharizardGoes` are what the square tells over the painting while
 * this map's painting will not load.
 *
 * Team Alakazam stand round the camp's fire: Alakazam and Tyranitar on the
 * telescope's side, Charizard across the fire from them, under the map
 * wall's awning. Cubchoo keeps the map wall and Deino the fire, where the map
 * stands them between scenes.
 *
 * - **A3-7a, the Observatory**, by day: the hero and the Partner walk in by
 *   the west path to the fire, the camera with them. Charizard's every "not
 *   you" is a 💢, Tyranitar turns to him on "…Boss.", Alakazam looks up as
 *   the spoon stops turning and turns to the pair for the dragons, and
 *   Cubchoo turns to them for the last word.
 * - **A3-7c, Charizard goes**, at dawn: the pair are already at the fire.
 *   Alakazam looks away for "I know" and back for the thanks; Charizard turns
 *   to the hero for his last word to them, and on "gone" rises over the fire
 *   and flies off the top of the map, Tyranitar watching him go. On the last
 *   line the pair turn and walk away west, as the line says.
 *
 * Each ends on a fade that the region holds while it sends the player home.
 * Under reduced motion nobody walks, flies or pans: the pair are placed on
 * their marks, the camera cuts, and Charizard is simply gone on "gone". A
 * body whose sprite will not load is left out; its lines still play.
 */

/** The map's points the scenes stand their cast on (`region-observatory.json`'s Stations layer). */
export type ObservatoryAnchor = 'spawn' | 'telescope' | 'campfire' | 'maps';

/**
 * Every mark, as an offset from a point on the map, the walkers' held to
 * the Observatory's collision by `observatory-region-cutscenes.spec.ts`:
 *
 * - `enter`, from the arrival (`spawn`): on the west path, the hero a step ahead.
 * - `fire`, from the campfire (Deino's spot, below the fire's east side):
 *   on the snow south of the fire, facing the team across it.
 * - `away`, from the campfire: a little way back along the path west, where
 *   the pair walk off to at the end of A3-7c.
 * - `alakazam` and `tyranitar`, from the telescope: on the snow below it,
 *   Alakazam on the fire's side. `charizard`, from the campfire: across the
 *   fire, under the map wall's awning.
 * - `rise` and `exit`, from Charizard's mark: up off the snow over the
 *   fire's smoke, and off the top of the map, north-east (a flier: not
 *   held to the ground).
 */
export const OBSERVATORY_STORY_MARKS = {
    enter: { hero: { dx: 40, dy: 2 }, partner: { dx: 22, dy: 4 } },
    fire: { hero: { dx: -46, dy: 22 }, partner: { dx: -24, dy: 26 } },
    away: { hero: { dx: -112, dy: 18 }, partner: { dx: -94, dy: 22 } },
    alakazam: { dx: 6, dy: 14 },
    tyranitar: { dx: -20, dy: 14 },
    charizard: { dx: 8, dy: -28 },
    rise: { dx: -14, dy: -44 },
    exit: { dx: 140, dy: -260 },
} as const satisfies Record<string, MarkOffset | Record<'hero' | 'partner', MarkOffset>>;

/** Where the team and the camp's townsfolk stand; null for one the map has no point for. */
export interface ObservatorySpots {
    alakazam: StagePoint | null;
    tyranitar: StagePoint | null;
    charizard: StagePoint | null;
    cubchoo: StagePoint | null;
    deino: StagePoint | null;
}

export function observatorySpots(anchor: (name: ObservatoryAnchor) => StagePoint | null): ObservatorySpots {
    const M = OBSERVATORY_STORY_MARKS;
    const telescope = anchor('telescope');
    const campfire = anchor('campfire');
    const maps = anchor('maps');
    return {
        alakazam: telescope ? markFrom(telescope, M.alakazam) : null,
        tyranitar: telescope ? markFrom(telescope, M.tyranitar) : null,
        charizard: campfire ? markFrom(campfire, M.charizard) : null,
        cubchoo: maps ? townsfolkSpot(OBSERVATORY_MAP, 'maps', 'cubchoo', maps) : null,
        deino: campfire ? townsfolkSpot(OBSERVATORY_MAP, 'campfire', 'deino', campfire) : null,
    };
}

/** Deino, who keeps the camp's fire (`region-maps.ts`); not one of the square's cast, it has no lines. */
const DEINO_SPECIES = 'Deino';

/** What A3-7a loads before its first beat: the pair walk; the team and the townsfolk stand (Idle). */
export function observatoryMapAnimations(script: StoryScript): CutsceneAnimationDecl {
    const still = (species: string) => ({ species, animations: SPRITE_STILL_ANIMATIONS });
    const C = ACT3_NORTH_CAST;
    return [
        { species: script.cast.hero.species, animations: CUTSCENE_WALK_ANIMATIONS },
        { species: script.cast.partner.species, animations: CUTSCENE_WALK_ANIMATIONS },
        still(C.alakazam.species),
        still(C.tyranitar.species),
        still(C.charizard.species),
        still(C.cubchoo.species),
        still(DEINO_SPECIES),
    ];
}

/** What A3-7c loads: the pair walk away at the end, Charizard's wings (the walk cycle); the rest stand. */
export function charizardGoesMapAnimations(script: StoryScript): CutsceneAnimationDecl {
    const still = (species: string) => ({ species, animations: SPRITE_STILL_ANIMATIONS });
    const C = ACT3_NORTH_CAST;
    return [
        { species: script.cast.hero.species, animations: CUTSCENE_WALK_ANIMATIONS },
        { species: script.cast.partner.species, animations: CUTSCENE_WALK_ANIMATIONS },
        { species: C.charizard.species, animations: CUTSCENE_WALK_ANIMATIONS },
        still(C.alakazam.species),
        still(C.tyranitar.species),
        still(C.cubchoo.species),
        still(DEINO_SPECIES),
    ];
}

/** Cues by line key within a block: the index `cueLines` wants for each key the block holds. */
function cuesByKey(table: readonly SceneLine[], byKey: Readonly<Record<string, () => void>>): LineCues {
    const cues: Record<number, () => void> = {};
    for (const [i, line] of table.entries()) if (Object.hasOwn(byKey, line.key)) cues[i] = byKey[line.key];
    return cues;
}

/** The camp as both scenes stand it: the team round the fire, Cubchoo at the map wall and Deino at the fire. */
interface CampCast {
    alakazam: StageActor | null;
    tyranitar: StageActor | null;
    charizard: StageActor | null;
    cubchoo: StageActor | null;
}

function standCamp(kit: RegionStoryKit, spots: ObservatorySpots): Promise<CampCast> {
    const C = ACT3_NORTH_CAST;
    return Promise.all([
        spots.alakazam ? kit.stand(C.alakazam.species, spots.alakazam, { facing: 'right', footing: 'post' }) : null,
        spots.tyranitar ? kit.stand(C.tyranitar.species, spots.tyranitar, { facing: 'right', footing: 'post' }) : null,
        // A flier: on A3-7c's "gone" he goes straight up over everything.
        spots.charizard ? kit.stand(C.charizard.species, spots.charizard, { facing: 'left', footing: 'air' }) : null,
        spots.cubchoo ? kit.stand(C.cubchoo.species, spots.cubchoo, { facing: 'left', footing: 'post' }) : null,
        spots.deino ? kit.stand(DEINO_SPECIES, spots.deino, { facing: 'left', footing: 'post' }) : null,
    ]).then(([alakazam, tyranitar, charizard, cubchoo]) => ({ alakazam, tyranitar, charizard, cubchoo }));
}

/** The view round the fire: the team, the pair's marks and the map wall's keeper. */
function campView(spots: ObservatorySpots, pair: readonly (StagePoint | null)[]): StagePoint | null {
    const points = [spots.alakazam, spots.tyranitar, spots.charizard, spots.cubchoo, ...pair].filter((at): at is StagePoint => at !== null);
    return points.length > 0 ? framing(points) : null;
}

/**
 * A3-7a on the Observatory's map. Resolves true once told to its last line,
 * the camera faded to black for the way home; throws whatever a beat threw.
 * Strikes its set in `finally` either way, and the walker stands where the
 * hero stood.
 */
export async function playObservatoryOnMap(ctx: RegionStoryContext): Promise<boolean> {
    const lines = castLines(ctx.script, ACT3_NORTH_CAST, ctx.speciesName);
    // The map on screen on the lines that talk about it (`STORY_MAP_STEPS`), and the scene's own cues.
    const tell = (table: readonly SceneLine[], cues: Readonly<Record<string, () => void>> = {}) =>
        ctx.say(cueLines(cueLines(lines(table), storyMapCues(ctx.map, table, STORY_MAP_STEPS.observatory)), cuesByKey(table, cues)));
    const L = ACT3_NORTH_LINES.observatory;
    const M = OBSERVATORY_STORY_MARKS;
    const kit = regionStoryKit(ctx);
    const camera = ctx.scene.cameras.main;
    const anchor = (name: ObservatoryAnchor) => ctx.anchor(name);
    const spots = observatorySpots(anchor);
    const spawn = anchor('spawn');
    const campfire = anchor('campfire');
    let hero: StageActor | null = null;

    try {
        await bounded(ctx.stage.ensureLoaded(observatoryMapAnimations(ctx.script)));
        const { hero: heroMember, partner: partnerMember } = ctx.script.cast;
        const [heroActor, partner, camp] = await Promise.all([
            spawn ? kit.stand(heroMember.species, markFrom(spawn, M.enter.hero), { facing: 'right', footing: 'ground', variant: spriteVariantFor(heroMember) }) : null,
            spawn ? kit.stand(partnerMember.species, markFrom(spawn, M.enter.partner), { facing: 'right', footing: 'ground', variant: spriteVariantFor(partnerMember) }) : null,
            standCamp(kit, spots),
        ]);
        hero = heroActor;
        const { alakazam, tyranitar, charizard, cubchoo } = camp;
        ctx.setPlayerVisible(false);

        // In by the west path to the fire, the camera with them.
        const heroAt = campfire ? markFrom(campfire, M.fire.hero) : null;
        const partnerAt = campfire ? markFrom(campfire, M.fire.partner) : null;
        const view = campView(spots, [heroAt, partnerAt]);
        if (!kit.still && hero) {
            camera.stopFollow();
            camera.centerOn(hero.position.x, hero.position.y);
        }
        const walk = heroAt && hero ? walkMs(hero.position, heroAt) : 900;
        await bounded(Promise.all([
            view ? kit.look(view, walk) : Promise.resolve(),
            heroAt ? kit.move(hero, heroAt) : Promise.resolve(),
            partnerAt ? kit.move(partner, partnerAt) : Promise.resolve(),
        ]));
        const facing = spots.alakazam ?? spots.charizard;
        if (facing) {
            hero?.faceToward(facing);
            partner?.faceToward(facing);
        }
        await tell(L.open);

        const fume = () => {
            if (charizard) void bounded(ctx.director.emote(charizard.sprite, '💢', 700));
        };
        await tell(L.talk, {
            // "Not you.", and "Then nobody holds it.", and "Not you. Send ME."
            'story.act3.observatory.3': fume,
            'story.act3.observatory.5': fume,
            'story.act3.observatory.7': fume,
            'story.act3.observatory.8': () => {
                if (!tyranitar) return;
                if (spots.charizard) tyranitar.faceToward(spots.charizard);
                void bounded(ctx.director.emote(tyranitar.sprite, '…', 700));
            },
            // "(the spoon stops turning)", then "(to the team)".
            'story.act3.observatory.9': () => alakazam?.face('up'),
            'story.act3.observatory.10': () => {
                if (alakazam && (hero || partner)) alakazam.faceToward((hero ?? partner)!.position);
            },
            'story.act3.observatory.11': fume,
            'story.act3.observatory.12': () => {
                if (!cubchoo) return;
                cubchoo.faceToward(partner?.position ?? hero?.position ?? cubchoo.position);
                void bounded(ctx.director.emote(cubchoo.sprite, '…', 700));
            },
        });
        await tell(L.doors);

        await bounded(fadeCameraOut(camera, 700, CAMERA_FADE_EVENTS));
        return true;
    } finally {
        const standAt = hero?.position;
        kit.strike();
        if (standAt) ctx.standPlayer(standAt, 'up');
        ctx.setPlayerVisible(true);
        ctx.restoreCamera();
    }
}

/**
 * A3-7c on the Observatory's map, at dawn; `dragon` picks the line that
 * reads it. Resolves true once told to its last line, the camera faded to
 * black for the way home; throws whatever a beat threw. Strikes its set in
 * `finally` either way (the cast and the grade), and the walker stands
 * where the hero stood.
 */
export async function playCharizardGoesOnMap(ctx: RegionStoryContext, opts: { dragon: NorthDragon }): Promise<boolean> {
    const say = castLines(ctx.script, ACT3_NORTH_CAST, ctx.speciesName);
    const tell = (table: readonly SceneLine[]) => ctx.say(say(table));
    const L = ACT3_NORTH_LINES.charizardGoes;
    const M = OBSERVATORY_STORY_MARKS;
    const kit = regionStoryKit(ctx);
    const camera = ctx.scene.cameras.main;
    const anchor = (name: ObservatoryAnchor) => ctx.anchor(name);
    const spots = observatorySpots(anchor);
    const campfire = anchor('campfire');
    let light: { destroy(): void } | null = null;
    let hero: StageActor | null = null;

    try {
        await bounded(ctx.stage.ensureLoaded(charizardGoesMapAnimations(ctx.script)));
        light = lightScene(ctx.scene, 'dawn', { reducedMotion: kit.still });
        const { hero: heroMember, partner: partnerMember } = ctx.script.cast;
        // Dawn: the pair are at the fire already.
        const [heroActor, partner, camp] = await Promise.all([
            campfire ? kit.stand(heroMember.species, markFrom(campfire, M.fire.hero), { facing: 'up', footing: 'ground', variant: spriteVariantFor(heroMember) }) : null,
            campfire ? kit.stand(partnerMember.species, markFrom(campfire, M.fire.partner), { facing: 'up', footing: 'ground', variant: spriteVariantFor(partnerMember) }) : null,
            standCamp(kit, spots),
        ]);
        hero = heroActor;
        const { alakazam, tyranitar, charizard } = camp;
        ctx.setPlayerVisible(false);
        const view = campView(spots, [hero?.position ?? null, partner?.position ?? null]);
        if (view) await kit.look(view, 600);
        const toCharizard = spots.charizard;
        if (toCharizard) {
            hero?.faceToward(toCharizard);
            partner?.faceToward(toCharizard);
        }

        await tell(L.open);
        await tell(L.talk.slice(0, 1));
        // "I know.": he looks away while he says it.
        alakazam?.face('up');
        await tell(L.talk.slice(1, 3));
        alakazam?.face('right');
        await tell(L.talk.slice(3));
        await tell(opts.dragon === 'zekrom' ? L.zekrom : L.reshiram);
        // "(to Tyranitar) Come with me." … "No. Stay." … "…Yeah. Course you do."
        if (charizard && spots.tyranitar) charizard.faceToward(spots.tyranitar);
        await tell(L.last.slice(0, 3));
        // "(to the hero; quiet)".
        if (charizard && hero) charizard.faceToward(hero.position);
        await tell(L.last.slice(3));

        // He goes: up off the snow over the fire, then off the top, and does
        // not look back. Tyranitar watches him go.
        const flight = charizard ? flyOff(kit, charizard) : Promise.resolve();
        tyranitar?.face('up-right');
        await tell(L.gone);
        await bounded(flight);
        // "beside Tyranitar": he turns back to Alakazam, who stays.
        if (tyranitar && spots.alakazam) tyranitar.faceToward(spots.alakazam);
        // "…and the team walks away instead": the pair turn west and go.
        const [beforeAway, ...away] = L.stay;
        await tell([beforeAway]);
        const heroAway = campfire ? markFrom(campfire, M.away.hero) : null;
        const partnerAway = campfire ? markFrom(campfire, M.away.partner) : null;
        hero?.face('left');
        partner?.face('left');
        const walkedAway = kit.still
            ? Promise.resolve()
            : bounded(Promise.all([heroAway ? kit.move(hero, heroAway) : Promise.resolve(), partnerAway ? kit.move(partner, partnerAway) : Promise.resolve()]));
        await tell(away);
        await walkedAway;

        await bounded(fadeCameraOut(camera, 900, CAMERA_FADE_EVENTS));
        return true;
    } finally {
        const standAt = hero?.position;
        kit.strike();
        light?.destroy();
        if (standAt) ctx.standPlayer(standAt, 'left');
        ctx.setPlayerVisible(true);
        ctx.restoreCamera();
    }
}

/**
 * Charizard's exit on "gone": facing away, up over the fire to `rise`, then
 * off the top of the map, fading as he goes. Under reduced motion nothing
 * moves: he turns away and is gone from his mark at once.
 */
async function flyOff(kit: RegionStoryKit, charizard: StageActor): Promise<void> {
    const M = OBSERVATORY_STORY_MARKS;
    charizard.face('up');
    if (kit.still) {
        charizard.setAlpha(0);
        return;
    }
    const from = { ...charizard.position };
    await kit.move(charizard, markFrom(from, M.rise));
    await kit.move(charizard, markFrom(from, M.exit));
    charizard.setAlpha(0);
}
