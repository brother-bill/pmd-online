import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryScript } from '../../../story/lib/story-script';
import { castLines, lightScene, sceneLine, sceneThought, type SceneLine } from '../../../story/scenes/story-staging';
import type { CutsceneAnimationDecl, StageActor, StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { spriteVariantFor } from '../../../../shared/lib/sprites/sprite-variant';
import type { Act2SquareContext } from './act2-square-cutscenes';

// stage-audit: features/town/scenes/hub-world/square-old-well.spec.ts

/**
 * A2-5d "The old well" (doc 68 §2.7): the act finale, the square at night.
 * The Partner on the well's rim, the act's one long two-person scene, the
 * thesis said for the first time, and the bell that does not ring. Then
 * the act card (the square opens it, `ActCompleteDialogComponent`).
 *
 * Every player hears the whole story here (owner R51, R52): the Partner
 * picks up from Mesprit's lake, tells the hill's bell (asked or not), the
 * town that went quiet and the night of the wish, to the hero's questions,
 * before asking the question the scene is built on.
 *
 * The camera pans to the well itself (`opts.well`: the scene passes
 * `OLD_WELL_POINT`, the plaza's bottom-right corner since owner 2026-11-04)
 * and holds there. The pair are staged on it (`OLD_WELL_MARKS`): the Partner
 * sitting on the rim, the hero standing in for the hidden walker on the
 * ground beside it. The Partner turns to the hero to begin, up toward the
 * bell for the bell lines, and back to the hero for the wish; the
 * `sit` reply walks the hero onto the rim beside them; at the close the
 * Partner turns to the hero, then both look up while the camera holds.
 * Under reduced motion nobody walks: the hero is set down on the rim.
 */

/**
 * Where the pair stand, from the well's centre (map px; a sprite's position,
 * whose feet are 16px below it).
 *
 * The rim is the stone ring at the bottom of the 42×52 art. Both seats put
 * their feet 2px under the art's foot (`OLD_WELL_POINT.y + 26`), so the feet
 * sort draws whoever sits there in front of the well, not behind its ring.
 * They are inside the rim's footprint (`oldWellFootprint`), so they are
 * posts: the Partner is one, and the hero's seat is the post a walker steps
 * onto (`CutsceneStage.spawn`'s `post`). `beside` is open cobbles west of
 * the rim, on both squares' ground (`square-old-well.spec.ts`), within a
 * walk-up prompt's reach of the hero's seat.
 */
export const OLD_WELL_MARKS = {
    partnerSeat: { dx: 8, dy: 12 },
    heroSeat: { dx: -8, dy: 12 },
    beside: { dx: -29, dy: 12 },
} as const satisfies Record<string, { dx: number; dy: number }>;

/** A mark on the well handed to the scene. */
export function oldWellMark(well: StagePoint, mark: keyof typeof OLD_WELL_MARKS): StagePoint {
    const { dx, dy } = OLD_WELL_MARKS[mark];
    return { x: well.x + dx, y: well.y + dy };
}

/** What the scene asks of its cast (`CutsceneStage.ensureLoaded`): the pair, sitting, turning and one short walk. */
export function oldWellAnimations(script: StoryScript): CutsceneAnimationDecl {
    return [script.cast.hero.species, script.cast.partner.species].map(species => ({
        species,
        animations: CUTSCENE_WALK_ANIMATIONS,
    }));
}

/** The hero's answer on the rim (doc 68 §2.9): the Partner remembers it at Dialga's door. */
export const WELL_REPLY_CHOICE = {
    id: 'well-reply',
    promptKey: 'story.act2.well.ask',
    options: ['unwish', 'met', 'sit'] as const,
} as const;
export type WellReply = (typeof WELL_REPLY_CHOICE.options)[number];

const partner = sceneLine('partner');
const hero = sceneLine('hero');
const heroThinks = sceneThought('hero');
const narrator = sceneLine('narrator');

/**
 * The lines, in the order they play (owner R51, R52: the scene is its own
 * lead-up, whatever the player answered on the hill or skipped, with more
 * back and forth). `lead` picks up Mesprit's confession; `bell` or
 * `bellQuiet` is the hill (A1-6) by its `bell-response`; `town` and `wish`
 * are the night the Partner wished, told to the hero's questions; then the
 * ask, the reply's own line, and the close.
 */
export const ACT2_WELL_LINES = {
    open: [narrator('story.act2.well.open.1'), narrator('story.act2.well.open.2'), narrator('story.act2.well.open.3')],
    lead: [hero('story.act2.well.lead.1'), partner('story.act2.well.lead.2', 'Sad'), partner('story.act2.well.lead.3')],
    /** Act 1's promise kept (`bell-response` = ask): whose bell it is. */
    bell: [partner('story.act2.well.bell.1', 'Sad')],
    /** The hill's other answers (`wait`, `sit-closer`), or none: the bell, unasked. */
    bellQuiet: [partner('story.act2.well.bell.quiet.1', 'Sad')],
    town: [
        partner('story.act2.well.town.1'),
        partner('story.act2.well.town.2', 'Sad'),
        hero('story.act2.well.town.3'),
        partner('story.act2.well.town.4', 'Sad'),
        partner('story.act2.well.bell.2'),
    ],
    wish: [
        hero('story.act2.well.wish.1'),
        partner('story.act2.well.wish.2', 'Sad'),
        partner('story.act2.well.wish.3'),
        hero('story.act2.well.wish.4'),
        // The Toll lands (Act 2 review 2026-11-29): not calm. A wrong first
        // reaction (it was only memories, and those come back), the hero
        // saying what the ties were, then a held silence (`shock`).
        partner('story.act2.well.wish.4b', 'Surprised'),
        hero('story.act2.well.wish.4c'),
    ],
    /** After the held silence: the "…", a sentence that breaks off, the hero's own doubt, and slowly, the understanding. */
    shock: [
        partner('story.act2.well.wish.4d', 'Shocked'),
        partner('story.act2.well.wish.4e', 'Teary-Eyed'),
        heroThinks('story.act2.well.wish.4f', 'Doubtful'),
        partner('story.act2.well.wish.5', 'Crying'),
        hero('story.act2.well.wish.6'),
        partner('story.act2.well.wish.7', 'Sad'),
    ],
    /**
     * The un-wish, said on its own line so the hero's thought can answer it
     * before the reply is picked: part of the hero wants to say yes.
     */
    unwishAsk: [partner('story.act2.well.unwish.1', 'Sad'), heroThinks('story.act2.well.unwish.2')],
    unwish: [partner('story.act2.well.reply.unwish.1', 'Happy')],
    met: [partner('story.act2.well.reply.met.1', 'Sad')],
    sit: [narrator('story.act2.well.reply.sit.1'), partner('story.act2.well.reply.sit.2')],
    close: [
        partner('story.act2.well.close.2', 'Sad'),
        hero('story.act2.well.close.2b'),
        partner('story.act2.well.close.3', 'Happy'),
        narrator('story.act2.well.close.4'),
    ],
} as const satisfies Record<string, readonly SceneLine[]>;

function linesFor(ctx: Act2SquareContext): (table: readonly SceneLine[]) => StoryLine[] {
    return castLines(ctx.script, {}, ctx.speciesName);
}

/** The scene. Resolves with the hero's `well-reply`, null when the box closed unanswered. */
export async function playOldWell(
    ctx: Act2SquareContext,
    opts: { well: StagePoint; keptBellPromise: boolean },
): Promise<WellReply | null> {
    const { stage, script } = ctx;
    const say = linesFor(ctx);
    const L = ACT2_WELL_LINES;
    const still = ctx.reducedMotion();
    const heroSeat = oldWellMark(opts.well, 'heroSeat');
    const light = lightScene(ctx.scene, 'night', { reducedMotion: still });
    ctx.playScoreCue();
    try {
        // The pair are on the well before the camera gets there.
        ctx.setPlayerVisible(false);
        const [partner, hero] = await Promise.all([
            stage.spawn(script.cast.partner.species, oldWellMark(opts.well, 'partnerSeat'), {
                facing: 'down',
                depth: 40,
                footing: 'post',
                variant: spriteVariantFor(script.cast.partner),
            }),
            stage.spawn(script.cast.hero.species, oldWellMark(opts.well, 'beside'), {
                facing: 'right',
                depth: 40,
                post: heroSeat,
                variant: spriteVariantFor(script.cast.hero),
            }),
        ]);
        if (partner) hero?.faceToward(partner.position);
        await ctx.director.panTo(opts.well, still ? 0 : 700);
        await ctx.say(say(L.open));
        // The Partner turns to the hero to begin.
        if (hero) partner?.faceToward(hero.position);
        await ctx.say(say(L.lead));
        // Whose bell it is: the Partner looks up at it.
        partner?.face('up');
        await ctx.say(say(opts.keptBellPromise ? L.bell : L.bellQuiet));
        await ctx.say(say(L.town));
        // The night of the wish, told to the hero's face.
        if (hero) partner?.faceToward(hero.position);
        await ctx.say(say(L.wish));
        // The silence after the toll is named: the Partner looks down at
        // the water, a '…' over them, and nobody speaks for a moment.
        partner?.face('down');
        if (partner) await ctx.director.emote(partner.sprite, '…');
        await ctx.director.wait(still ? 300 : 1200);
        await ctx.say(say(L.shock));
        if (hero) partner?.faceToward(hero.position);
        await ctx.say(say(L.unwishAsk));
        const result = await ctx.say([
            ctx.script.choice(
                WELL_REPLY_CHOICE.id,
                WELL_REPLY_CHOICE.promptKey,
                [...WELL_REPLY_CHOICE.options],
                ctx.script.cast.partner,
                'Sad',
            ),
        ]);
        const picked = result[WELL_REPLY_CHOICE.id];
        const reply = (WELL_REPLY_CHOICE.options as readonly string[]).includes(picked ?? '') ? (picked as WellReply) : null;
        if (reply === 'sit' && hero) await sitDown(hero, heroSeat, still);
        if (reply) await ctx.say(say(L[reply]));
        if (hero) partner?.faceToward(hero.position);
        await ctx.say(say(L.close.slice(0, -1)));
        // The bell, which does not ring: both of them look up at it.
        lookUp(partner, hero);
        await ctx.say(say(L.close.slice(-1)));
        // The camera holds on the bell anyway.
        await ctx.director.wait(still ? 200 : 1400);
        return reply;
    } finally {
        stage.destroyAll();
        ctx.setPlayerVisible(true);
        light.destroy();
        ctx.restoreTheme();
        ctx.restoreCamera();
    }
}

/** The hero onto the rim beside the Partner: the step from the cobbles, or set down there under reduced motion. */
async function sitDown(hero: StageActor, seat: StagePoint, still: boolean): Promise<void> {
    if (still) hero.placeAt(seat);
    else await hero.walkTo(seat);
    hero.face('down');
}

function lookUp(...actors: (StageActor | null)[]): void {
    for (const actor of actors) actor?.face('up');
}
