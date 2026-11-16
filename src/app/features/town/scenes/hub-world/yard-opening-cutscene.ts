import type { CutsceneDirector } from '../../../../shared/lib/dungeon/cutscene/cutscene-director';
import type {
    CutsceneAnimationDecl,
    CutsceneStage,
    StagePoint,
} from '../../../../shared/lib/dungeon/cutscene/cutscene-stage';
import type { Direction8 } from '../../../../shared/lib/dungeon/dungeon-player/pmd-animation-driver';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import type {
    StoryLine,
    StoryTextResult,
} from '../../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryScript } from '../../../../shared/lib/story/story-script';

/** Everything the Play Yard opening needs from the hub scene. */
export interface YardOpeningContext {
    stage: CutsceneStage;
    director: CutsceneDirector;
    /** Keyed line pipeline with the cast params pre-injected (doc 14 §3). */
    script: StoryScript;
    /** Species display name through i18n (doc 13 §14 rule 5). */
    speciesName(species: string): string;
    say(lines: (string | StoryLine)[]): Promise<StoryTextResult>;
    /** Live position of a yard table station, or null if it isn't placed. */
    tableAt(stationKey: string): StagePoint | null;
    /**
     * The chair at a yard table — the station row's own seat
     * (`stationSitterPoint`), or null if that table seats nobody.
     *
     * This scene used to type its staging offsets itself, which is why the
     * yard emptied the moment it ended: the sitters it invented had nowhere
     * to live afterwards. Now the STATION owns the seat, the district keeps
     * somebody in it, and this scene borrows it for the length of the beat.
     */
    sitterAt(stationKey: string): (StagePoint & { facing: Direction8 }) | null;
    playerSprite: { x: number; y: number; displayHeight?: number };
    playSfx(key: string): void;
    restoreCamera(): void;
}

/** The beat this scene records. Once marked, the notice opens the tables. */
export const YARD_OPENING_BEAT = 'square.yard';

const CAST = {
    munchlax: { species: 'Munchlax', dexNo: 446 },
    bidoof: { species: 'Bidoof', dexNo: 399 },
    alakazam: { species: 'Alakazam', dexNo: 65 },
} as const;

/**
 * Which table each of the two players is staged at.
 *
 * The seat itself — where the chair is and which way it faces — belongs to
 * the station row (`StationSitter` in `district-stations.ts`), because
 * somebody sits there when this scene is not running. What stays here is who
 * this scene casts, and `station-sitters.spec.ts` holds the two to agree:
 * the sitter a player walks up to afterwards has to be the one they just
 * watched play.
 */
export const YARD_OPENING_SEATS = {
    'yard-gummi': CAST.bidoof,
    'yard-chess': CAST.alakazam,
} as const;

/** Portrait/sprite dex numbers for the caller's pre-warm. */
export const YARD_OPENING_DEX_NOS = Object.values(CAST).map(member => member.dexNo);

/**
 * What this scene asks of its cast (see `CutsceneStage.ensureLoaded`).
 *
 * Nobody walks: the host stands at the notice board and the two players
 * sit at their tables, all three only turning to face the player. Idle,
 * with Walk as `setIdle`'s fallback.
 *
 * All three are declared even though the two table-sitters are spawned
 * only when their table has a seat — every shipped station table has one, and
 * a declaration for a species the scene skips costs one manager that is
 * never staged, which is what this scene already paid before it declared
 * anything.
 */
export function yardOpeningAnimations(): CutsceneAnimationDecl {
    return Object.values(CAST).map(member => ({
        species: member.species,
        animations: CUTSCENE_WALK_ANIMATIONS,
    }));
}

/**
 * `square.yard` (design doc 26 §6) — Munchlax opens the Play Yard.
 *
 * The scene has one job beyond charm: teach that the tables work whether or
 * not anyone else is online. Munchlax says the quiet part out loud — he will
 * sit down with you himself — because a player who thinks the yard needs a
 * friend to be worth anything will never open it again after the first empty
 * lobby. Bidoof is already mid-game to prove it, and Alakazam is there to be
 * the wall you eventually want to hit.
 *
 * Short by design: in, one exchange, the notice board opens.
 */
export async function playYardOpening(ctx: YardOpeningContext): Promise<void> {
    const { stage, director, script } = ctx;
    const munchlax = script.as({
        ...CAST.munchlax,
        name: ctx.speciesName(CAST.munchlax.species),
    });
    const bidoof = script.as({ ...CAST.bidoof, name: ctx.speciesName(CAST.bidoof.species) });
    const alakazam = script.as({
        ...CAST.alakazam,
        name: ctx.speciesName(CAST.alakazam.species),
    });

    const gummiTable = ctx.tableAt('yard-gummi');
    const gummiSeat = ctx.sitterAt('yard-gummi');
    const chessSeat = ctx.sitterAt('yard-chess');
    const notice = ctx.tableAt('yard');

    // No staging without somewhere to stage: keep the beat, skip the show.
    if (!notice) {
        await ctx.say([
            munchlax('story.yard.opening.1'),
            munchlax('story.yard.opening.2'),
            munchlax('story.yard.opening.5'),
        ]);
        return;
    }

    if (gummiTable) await director.panTo(gummiTable, 500);

    // Sorted by their feet with the yard (`StageFooting`); the depth is what a
    // stage without the map's sort would pin.
    // At the notice and in the seats, exactly: nobody walks (`StageFooting`).
    const host = await stage.spawn(CAST.munchlax.species, notice, {
        facing: 'down',
        depth: 40,
        footing: 'post',
    });
    const player = gummiSeat
        ? await stage.spawn(YARD_OPENING_SEATS['yard-gummi'].species, gummiSeat, {
              facing: gummiSeat.facing,
              depth: 40,
              footing: 'post',
          })
        : null;
    const thinker = chessSeat
        ? await stage.spawn(YARD_OPENING_SEATS['yard-chess'].species, chessSeat, {
              facing: chessSeat.facing,
              depth: 40,
              footing: 'post',
          })
        : null;

    ctx.playSfx('EVT_CH01_Transition');
    await ctx.say([munchlax('story.yard.opening.1'), munchlax('story.yard.opening.2')]);

    // The point of the scene, staged rather than stated: somebody is ALWAYS
    // playing here, and that somebody can be one of the townsfolk.
    if (player) {
        await director.exclaim(player.sprite);
        await ctx.say([bidoof('story.yard.opening.3', 'Joyous')]);
    }
    if (thinker) {
        thinker.faceToward(ctx.playerSprite);
        await ctx.say([alakazam('story.yard.opening.4')]);
    }

    host?.faceToward(ctx.playerSprite);
    await ctx.say([munchlax('story.yard.opening.5', 'Joyous')]);

    stage.destroyAll();
    ctx.restoreCamera();
}
