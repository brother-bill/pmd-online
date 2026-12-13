// stage-audit: features/town/scenes/region/halfturn-region-cutscene.spec.ts
import type { CutsceneAnimationDecl, StageActor, StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { CUTSCENE_WALK_ANIMATIONS, SPRITE_STILL_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { spriteVariantFor } from '../../../../shared/lib/sprites/sprite-variant';
import { bounded, fadeCameraOut } from '../../../../core/scenes/base/camera-fade';
import { CAMERA_FADE_EVENTS } from '../../../../core/scenes/base/camera-fade-events';
import type { StoryScript } from '../../../story/lib/story-script';
import { castLines, type SceneLine } from '../../../story/scenes/story-staging';
import { ACT3_SQUARE_CAST, ACT3_SQUARE_LINES } from '../hub-world/act3-square-cutscenes';
import { HALFTURN_MAP } from './region-maps';
import { framing, markFrom, regionStoryKit, townsfolkSpot, walkMs, type MarkOffset, type RegionStoryContext } from './region-story-staging';

/**
 * A3-1a "Halfturn", told on Halfturn's own map (R85, doc 70 §14.1 item 2).
 * The square hands it over (`region-story-handoff.ts`), `HalfturnScene` plays
 * it on arrival, records the beat and sends the player back to the square.
 * The lines are the square's (`ACT3_SQUARE_LINES.halfturn`), so the story
 * browser's Script tab still reads them there; `playHalfturn` is what the
 * square tells over the painting while this map's painting will not load.
 *
 * At noon, with no grade: the hero and the Partner stand on the jetty where
 * Lapras has just set them down, Lapras in the river beside it. Lapras sighs
 * at its own ferry and turns to the pair for its lines. Then the pair walk
 * up from the river to the sundial's plaza, where Hoothoot and Slowpoke turn
 * to them for theirs, and the Partner turns up to the sundial, toward
 * whoever is keeping the time. The scene ends on a fade that the region
 * holds while it sends the player home.
 *
 * Under reduced motion nobody walks and nothing pans: the pair are placed on
 * their marks and the camera cuts. A body whose sprite will not load is left
 * out; its lines still play. The townsfolk stand where the map stands them
 * between scenes (`townsfolkSpot`).
 */

/** The map's points the scene stands its cast on (`region-halfturn.json`'s Stations layer). */
export type HalfturnAnchor = 'spawn' | 'sundial' | 'lapras' | 'hoothoot' | 'slowpoke';

/**
 * The pair's marks, as offsets from points on the map, held to Halfturn's
 * collision by `halfturn-region-cutscene.spec.ts`:
 *
 * - `jetty`, from the arrival (`spawn`): on the ferry's jetty, one behind
 *   the other (it is one walker wide), Lapras in the river beside it.
 * - `plaza`, from the sundial: on the plaza's flagstones below it, between
 *   Hoothoot and Slowpoke.
 */
export const HALFTURN_STORY_MARKS = {
    jetty: { hero: { dx: 0, dy: -6 }, partner: { dx: 0, dy: 8 } },
    plaza: { hero: { dx: -8, dy: 34 }, partner: { dx: 12, dy: 32 } },
} as const satisfies Record<string, Record<'hero' | 'partner', MarkOffset>>;

/** Where Halfturn's townsfolk stand, off the map's own rows; null for one the map has no spot for. */
export interface HalfturnSpots {
    lapras: StagePoint | null;
    hoothoot: StagePoint | null;
    slowpoke: StagePoint | null;
}

export function halfturnSpots(anchor: (name: HalfturnAnchor) => StagePoint | null): HalfturnSpots {
    const spot = (poi: string, npc: 'lapras' | 'hoothoot' | 'slowpoke') => {
        const point = anchor(npc);
        return point ? townsfolkSpot(HALFTURN_MAP, poi, npc, point) : null;
    };
    return { lapras: spot('ferry', 'lapras'), hoothoot: spot('hoothoot', 'hoothoot'), slowpoke: spot('slowpoke', 'slowpoke') };
}

/** What the scene loads before its first beat: the pair walk; the townsfolk stand (Idle). */
export function halfturnMapAnimations(script: StoryScript): CutsceneAnimationDecl {
    const still = (species: string) => ({ species, animations: SPRITE_STILL_ANIMATIONS });
    return [
        { species: script.cast.hero.species, animations: CUTSCENE_WALK_ANIMATIONS },
        { species: script.cast.partner.species, animations: CUTSCENE_WALK_ANIMATIONS },
        still(ACT3_SQUARE_CAST.lapras.species),
        still(ACT3_SQUARE_CAST.hoothoot.species),
        still(ACT3_SQUARE_CAST.slowpoke.species),
    ];
}

/**
 * A3-1a on Halfturn's map. Resolves true once told to its last line, the
 * camera faded to black for the way home; throws whatever a beat threw.
 * Strikes its set in `finally` either way, and the walker stands where the
 * hero stood.
 */
export async function playHalfturnOnMap(ctx: RegionStoryContext): Promise<boolean> {
    const say = castLines(ctx.script, ACT3_SQUARE_CAST, ctx.speciesName);
    const tell = (table: readonly SceneLine[]) => ctx.say(say(table));
    const L = ACT3_SQUARE_LINES.halfturn;
    const M = HALFTURN_STORY_MARKS;
    const kit = regionStoryKit(ctx);
    const camera = ctx.scene.cameras.main;
    const anchor = (name: HalfturnAnchor) => ctx.anchor(name);
    const spots = halfturnSpots(anchor);
    const spawn = anchor('spawn');
    const sundial = anchor('sundial');
    let hero: StageActor | null = null;

    try {
        await bounded(ctx.stage.ensureLoaded(halfturnMapAnimations(ctx.script)));
        const { hero: heroMember, partner: partnerMember } = ctx.script.cast;
        const [heroActor, partner, lapras, hoothoot, slowpoke] = await Promise.all([
            spawn ? kit.stand(heroMember.species, markFrom(spawn, M.jetty.hero), { facing: 'up', footing: 'ground', variant: spriteVariantFor(heroMember) }) : null,
            spawn ? kit.stand(partnerMember.species, markFrom(spawn, M.jetty.partner), { facing: 'up', footing: 'ground', variant: spriteVariantFor(partnerMember) }) : null,
            spots.lapras ? kit.stand(ACT3_SQUARE_CAST.lapras.species, spots.lapras, { facing: 'right', footing: 'post' }) : null,
            spots.hoothoot ? kit.stand(ACT3_SQUARE_CAST.hoothoot.species, spots.hoothoot, { facing: 'down', footing: 'post' }) : null,
            spots.slowpoke ? kit.stand(ACT3_SQUARE_CAST.slowpoke.species, spots.slowpoke, { facing: 'left', footing: 'post' }) : null,
        ]);
        hero = heroActor;
        ctx.setPlayerVisible(false);

        // Set down on the jetty: the ferry reached the bank before it left, and Lapras sighs.
        const jettyView = framing([...[hero?.position, partner?.position, spots.lapras].filter((at): at is StagePoint => !!at)]);
        if (hero || partner || spots.lapras) await kit.look(jettyView, 600);
        if (lapras) void bounded(ctx.director.emote(lapras.sprite, '…', 700));
        await tell(L.open);
        if (lapras) lapras.faceToward(hero?.position ?? partner?.position ?? lapras.position);
        if (spots.lapras) {
            hero?.faceToward(spots.lapras);
            partner?.faceToward(spots.lapras);
        }
        await tell(L.ferry);

        // Up from the river to the sundial's plaza, the camera with them.
        const heroAt = sundial ? markFrom(sundial, M.plaza.hero) : null;
        const partnerAt = sundial ? markFrom(sundial, M.plaza.partner) : null;
        const plazaView = framing([heroAt, partnerAt, sundial, spots.hoothoot, spots.slowpoke].filter((at): at is StagePoint => at !== null));
        const walk = heroAt && hero ? walkMs(hero.position, heroAt) : 900;
        await bounded(Promise.all([
            sundial ? kit.look(plazaView, walk) : Promise.resolve(),
            heroAt ? kit.move(hero, heroAt) : Promise.resolve(),
            partnerAt ? kit.move(partner, partnerAt) : Promise.resolve(),
        ]));

        // Hoothoot, who has stopped saying the hour out loud, and Slowpoke, early for once.
        if (hoothoot) {
            hoothoot.faceToward(hero?.position ?? partner?.position ?? hoothoot.position);
            void bounded(ctx.director.emote(hoothoot.sprite, '…', 700));
            hero?.faceToward(hoothoot.position);
            partner?.faceToward(hoothoot.position);
        }
        await tell(L.town.slice(0, 1));
        if (slowpoke) {
            slowpoke.faceToward(partner?.position ?? hero?.position ?? slowpoke.position);
            hero?.faceToward(slowpoke.position);
            partner?.faceToward(slowpoke.position);
        }
        await tell(L.town.slice(1, -1));
        // "…Let's go and find whoever's keeping the time.": up, at the sundial.
        if (partner) {
            partner.face('up');
            void bounded(ctx.director.emote(partner.sprite, '!', 600));
        }
        await tell(L.town.slice(-1));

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
