// stage-audit: features/town/scenes/region/skyreach-long-walk-cutscene.spec.ts
import type Phaser from 'phaser';
import type { CutsceneDirector } from '../../../../shared/lib/cutscene-stage/cutscene-director';
import type {
    CutsceneAnimationDecl,
    CutsceneStage,
    StageActor,
    StageFooting,
    StagePoint,
} from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { playOneShot } from '../../../../shared/lib/cutscene-stage/one-shot';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { spriteVariantFor } from '../../../../shared/lib/sprites/sprite-variant';
import type { Direction8 } from '../../../../shared/types/grid';
import { bounded, fadeCameraOut } from '../../../../core/scenes/base/camera-fade';
import { CAMERA_FADE_EVENTS } from '../../../../core/scenes/base/camera-fade-events';
import type { StoryLine, StoryTextResult } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryScript } from '../../../story/lib/story-script';
import { castLines, lightScene, type SceneCastMember, type SceneLine } from '../../../story/scenes/story-staging';
import { BELL_RING_SFX } from '../../../dungeon/scenes/keeper-scenes.act4';
import { ACT3_SQUARE_CAST, ACT3_SQUARE_LINES } from '../hub-world/act3-square-cutscenes';
import { poiNpcPoint } from '../district/district-poi';
import { SKYREACH_MAP } from './region-maps';
import type { LongWalkStory } from './region-story-handoff';

/**
 * A3-2b "The Long Walk" (doc 70 §6), at the Skyreach waystation itself
 * (`SkyreachStepsScene`, `SKYREACH_MAP`). The square hands the beat over at
 * the first entry at or after the dusk after the refusal, and this plays on
 * arrival, inside the district's story host (`runStoryScene`), on its stage
 * and with its director. The lines are `ACT3_SQUARE_LINES.longWalk` (the
 * story browser's Script tab reads them there).
 *
 * The pair walk up the pilgrims' stair from its foot (`spawn`), the Partner
 * a step ahead, and stop halfway when the evening bell rings (a ring), the
 * Partner listening up the stair while they talk. They go on up to the
 * waystation, where Chime is beside Bronzong at the bell, tending it (a
 * one-shot with a fallback, then ♪), and Chime turns to them on its lines.
 * On `hand` the Partner steps up to Chime, and Chime takes the bell and
 * chimes twice (a ring and a ♪ each): the clue on screen at the betrayal.
 * Noctowl is on the lookout only at night, and says so last; the camera
 * takes in the lookout for that line. A grade lies over it all (dusk, or
 * night), and the scene ends on a fade with the walker standing where the
 * hero stood, to walk home down the stair.
 *
 * Under reduced motion nobody walks and nothing pans: everyone is placed on
 * their mark and the camera cuts. A body whose sprite will not load is left
 * out; its lines still play.
 */

/** Who stands at the waystation besides the pair (`ACT3_SQUARE_CAST`'s rows). */
export const LONG_WALK_CAST = {
    chime: ACT3_SQUARE_CAST.chime,
    bronzong: ACT3_SQUARE_CAST.bronzong,
    noctowl: ACT3_SQUARE_CAST.noctowl,
} as const satisfies Record<string, SceneCastMember>;

/** Portrait dex numbers, for `runStoryScene`'s pre-warm (the pair are added by the caller). */
export const LONG_WALK_DEX_NOS = Object.values(LONG_WALK_CAST).map(member => member.dexNo);

/** The waystation's points this scene stands its cast on (`region-skyreach.json`'s Stations layer). */
export type LongWalkAnchor = 'spawn' | 'bell' | 'lookout';

interface Offset {
    dx: number;
    dy: number;
}

/**
 * Every mark, as an offset from a point on the map, all held to the
 * waystation's collision by `skyreach-long-walk-cutscene.spec.ts`:
 *
 * - `start`, from the stair's foot (`spawn`): the Partner a step ahead and up.
 * - `stop`, from `spawn`: halfway up the stair, where the evening bell stops them.
 * - `arrive`, from `bell`: the top of the stair, before Chime.
 * - `chime`, from `bell`: Chime beside the bell, on the Bronzong side of the stair.
 * - `hand`, from Chime's mark: where the Partner steps to hand the bell over.
 * - `noctowl`, from `lookout`: perched on the lookout's rail.
 */
export const LONG_WALK_MARKS = {
    start: { hero: { dx: -6, dy: 0 }, partner: { dx: 8, dy: -16 } },
    stop: { hero: { dx: -7, dy: -94 }, partner: { dx: 9, dy: -108 } },
    arrive: { hero: { dx: -9, dy: 78 }, partner: { dx: 13, dy: 70 } },
    chime: { dx: -6, dy: 22 },
    hand: { dx: 6, dy: 20 },
    noctowl: { dx: 0, dy: -4 },
} as const satisfies Record<string, Offset | Record<'hero' | 'partner', Offset>>;

/** How each body meets the waystation (`StageFooting`): the pair and Chime stand on it; Bronzong keeps its post; Noctowl perches. */
export const LONG_WALK_FOOTING = {
    hero: 'ground',
    partner: 'ground',
    chime: 'ground',
    bronzong: 'post',
    noctowl: 'post',
} as const satisfies Record<string, StageFooting>;

/** Chime tending the bell: a swing at it, or a nod where the sprite has no swing (`playOneShot`). */
export const CHIME_TEND = { name: 'Swing', fallback: 'Nod', maxMs: 900 } as const;

/** How many times Chime chimes taking the bell (doc 70 §6: twice, the clue at the betrayal). */
export const HAND_CHIMES = 2;

/** The glyph over Chime as it tends the bell, and at each chime. */
export const CHIME_GLYPH = '♪';

/** Everything the Long Walk needs from the waystation. */
export interface LongWalkContext {
    scene: Phaser.Scene;
    stage: CutsceneStage;
    director: CutsceneDirector;
    script: StoryScript;
    speciesName(species: string): string;
    say(lines: (string | StoryLine)[]): Promise<StoryTextResult>;
    /** A point on the waystation's map; null when the map has none by that name. */
    anchor(name: LongWalkAnchor): StagePoint | null;
    reducedMotion(): boolean;
    playSfx(key: string): void;
    setPlayerVisible(visible: boolean): void;
    /** Stand the walker on a point, facing a way, without a walk. */
    standPlayer(at: StagePoint, facing: Direction8): void;
    restoreCamera(): void;
}

/** Bronzong's spot by the bell: where the waystation's own Bronzong stands (`SKYREACH_MAP`'s bell row). */
export function bronzongSpot(bell: StagePoint): StagePoint {
    const npc = SKYREACH_MAP.pois.find(poi => poi.id === 'bell')?.npcs?.find(row => row.id === 'bronzong');
    return npc ? poiNpcPoint(bell, npc) : { x: bell.x + 30, y: bell.y + 48 };
}

/** A mark: `from` moved by `by`. */
export function markFrom(from: StagePoint, by: Offset): StagePoint {
    return { x: from.x + by.dx, y: from.y + by.dy };
}

/**
 * What the scene loads before its first beat (`CutsceneStage.ensureLoaded`,
 * called from `playLongWalk`): the walk set for everyone on stage (Walk is
 * also `setIdle`'s fallback), and Chime's tending one-shot with its fallback.
 * Noctowl only at night, when it is there.
 */
export function longWalkAnimations(script: StoryScript, night: boolean): CutsceneAnimationDecl {
    const walk = (species: string) => ({ species, animations: CUTSCENE_WALK_ANIMATIONS });
    return [
        walk(script.cast.hero.species),
        walk(script.cast.partner.species),
        { species: LONG_WALK_CAST.chime.species, animations: [...CUTSCENE_WALK_ANIMATIONS, CHIME_TEND.name, CHIME_TEND.fallback] },
        walk(LONG_WALK_CAST.bronzong.species),
        ...(night ? [walk(LONG_WALK_CAST.noctowl.species)] : []),
    ];
}

const midpoint = (points: readonly StagePoint[]): StagePoint => ({
    x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
    y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
});

/**
 * A3-2b at the waystation. Resolves true once it has been told to its last
 * line; throws whatever a beat threw. Strikes its set in `finally` either
 * way: the cast, the grade and the camera, and the walker stands where the
 * hero stood (or where it was, with no hero on stage).
 */
export async function playLongWalk(ctx: LongWalkContext, story: Pick<LongWalkStory, 'night' | 'tookEmber'>): Promise<boolean> {
    const say = castLines(ctx.script, ACT3_SQUARE_CAST, ctx.speciesName);
    /** One block of lines; a block the staging now shows instead (`open`) is empty and opens no box. */
    const tell = async (table: readonly SceneLine[]) => {
        if (table.length > 0) await ctx.say(say(table));
    };
    const L = ACT3_SQUARE_LINES.longWalk;
    const M = LONG_WALK_MARKS;
    const F = LONG_WALK_FOOTING;
    const still = ctx.reducedMotion();
    const camera = ctx.scene.cameras.main;
    const cast: StageActor[] = [];
    let light: { destroy(): void } | null = null;
    let faded = false;
    let hero: StageActor | null = null;

    const spawn = ctx.anchor('spawn');
    const bell = ctx.anchor('bell');
    const lookout = ctx.anchor('lookout');
    const chimeAt = bell ? markFrom(bell, M.chime) : null;

    /** Put the camera on a point: a pan, or under reduced motion a cut. */
    const look = async (at: StagePoint, ms: number) => {
        if (still) {
            camera.stopFollow();
            camera.centerOn(at.x, at.y);
            return;
        }
        await bounded(ctx.director.panTo(at, ms));
    };
    /** Walk an actor to a mark, or under reduced motion set it there. */
    const move = async (actor: StageActor | null, to: StagePoint) => {
        if (!actor) return;
        if (still) ctx.stage.place(actor, to);
        else await actor.walkTo(to);
    };
    const walkMs = (from: StagePoint, to: StagePoint) => Math.max(600, (Math.hypot(to.x - from.x, to.y - from.y) / 72) * 1000);
    const stand = async (
        species: string,
        at: StagePoint,
        opts: { facing: Direction8; footing: StageFooting; variant?: ReturnType<typeof spriteVariantFor> },
    ): Promise<StageActor | null> => {
        const actor = await bounded(ctx.stage.spawn(species, at, { facing: opts.facing, depth: 40, footing: opts.footing, variant: opts.variant }));
        if (actor) cast.push(actor);
        return actor ?? null;
    };

    try {
        await bounded(ctx.stage.ensureLoaded(longWalkAnimations(ctx.script, story.night)));
        light = lightScene(ctx.scene, story.night ? 'night' : 'dusk', { reducedMotion: still });
        ctx.setPlayerVisible(false);

        const { hero: heroMember, partner: partnerMember } = ctx.script.cast;
        const from = still ? M.stop : M.start;
        const [heroActor, partner, chime, , noctowl] = await Promise.all([
            spawn ? stand(heroMember.species, markFrom(spawn, from.hero), { facing: 'up', footing: F.hero, variant: spriteVariantFor(heroMember) }) : null,
            spawn ? stand(partnerMember.species, markFrom(spawn, from.partner), { facing: 'up', footing: F.partner, variant: spriteVariantFor(partnerMember) }) : null,
            chimeAt ? stand(LONG_WALK_CAST.chime.species, chimeAt, { facing: 'up', footing: F.chime }) : null,
            bell ? stand(LONG_WALK_CAST.bronzong.species, bronzongSpot(bell), { facing: 'down', footing: F.bronzong }) : null,
            story.night && lookout ? stand(LONG_WALK_CAST.noctowl.species, markFrom(lookout, M.noctowl), { facing: 'left', footing: F.noctowl }) : null,
        ]);
        hero = heroActor;

        // Up the stair to halfway, the camera with them; the evening bell stops them.
        if (spawn) {
            const stopHero = markFrom(spawn, M.stop.hero);
            const stopPartner = markFrom(spawn, M.stop.partner);
            const view = midpoint([stopHero, stopPartner]);
            await bounded(Promise.all([
                look(view, walkMs(markFrom(spawn, M.start.partner), stopPartner)),
                move(hero, stopHero),
                move(partner, stopPartner),
            ]));
        }
        ctx.playSfx(BELL_RING_SFX);
        hero?.face('up');
        partner?.face('up');
        await bounded(ctx.director.wait(900));
        await tell(L.open);
        // Not looking at the hero: up the stair at the bell, until "it feels like
        // putting something down", and then to the hero for why the door was shut.
        const turn = L.count.findIndex(line => line.key === 'story.act3.long-walk.4');
        await tell(L.count.slice(0, turn));
        if (partner && hero) partner.faceToward(hero.position);
        await tell(L.count.slice(turn));

        // On up to the waystation, where Chime is tending the bell beside Bronzong.
        if (bell) {
            const arriveHero = markFrom(bell, M.arrive.hero);
            const arrivePartner = markFrom(bell, M.arrive.partner);
            const view = midpoint([arriveHero, arrivePartner, chimeAt ?? bell, bronzongSpot(bell)]);
            const fromPartner = partner?.position ?? arrivePartner;
            partner?.face('up');
            await bounded(Promise.all([look(view, walkMs(fromPartner, arrivePartner)), move(hero, arriveHero), move(partner, arrivePartner)]));
            hero?.face('up');
            partner?.face('up');
        }
        if (chime) {
            await bounded(playOneShot(chime.driver, { ...CHIME_TEND, direction: chime.direction }, ms => ctx.director.wait(ms)));
            await bounded(ctx.director.emote(chime.sprite, CHIME_GLYPH));
            // Chime turns to the pair for its lines.
            chime.faceToward(partner?.position ?? hero?.position ?? chime.position);
        }
        await tell(L.chime);
        if (story.tookEmber) await tell(L.ember);
        if (partner && chime) partner.faceToward(chime.position);
        await tell(L.give);

        // The hand-off: the Partner steps up, and Chime takes the bell and chimes twice.
        if (partner && chimeAt) {
            await bounded(move(partner, markFrom(chimeAt, M.hand)));
            partner.faceToward(chimeAt);
        }
        if (chime) chime.faceToward(partner?.position ?? chime.position);
        for (let ring = 0; ring < HAND_CHIMES; ring++) {
            ctx.playSfx(BELL_RING_SFX);
            if (chime) await bounded(ctx.director.emote(chime.sprite, CHIME_GLYPH));
            else await bounded(ctx.director.wait(550));
        }
        await tell(L.hand);

        // Noctowl's rule, at night only: the camera takes in the lookout.
        if (story.night) {
            if (noctowl) {
                const toward = chime?.position ?? chimeAt ?? noctowl.position;
                noctowl.faceToward(toward);
                await look(midpoint([toward, noctowl.position]), 900);
            }
            await tell(L.night);
        }

        await bounded(fadeCameraOut(camera, 700, CAMERA_FADE_EVENTS));
        faded = true;
        return true;
    } finally {
        const standAt = hero?.position;
        for (const actor of cast) ctx.stage.remove(actor);
        light?.destroy();
        // The walk home is down the stair, from where the hero stood.
        if (standAt) ctx.standPlayer(standAt, 'down');
        ctx.setPlayerVisible(true);
        ctx.restoreCamera();
        if (faded) camera.fadeIn(600, 0, 0, 0);
    }
}
