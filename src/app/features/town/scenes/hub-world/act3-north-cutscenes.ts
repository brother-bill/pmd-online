import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryScript } from '../../../story/lib/story-script';
import { CUTSCENE_WALK_ANIMATIONS, HUB_STATION_ANIMATIONS, LITTLE_DANCE_ANIMATIONS, SPRITE_STILL_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import type { CutsceneAnimationDecl, StageActor, StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { spriteVariantFor } from '../../../../shared/lib/sprites/sprite-variant';
import type { Direction8 } from '../../../../shared/types/grid';
import { bounded, fadeCameraOut } from '../../../../core/scenes/base/camera-fade';
import { CAMERA_FADE_EVENTS } from '../../../../core/scenes/base/camera-fade-events';
import {
    castLines,
    lightScene,
    sceneLine,
    sceneThought,
    STORY_LIGHT_TINTS,
    type BackdropPoint,
    type SceneCastMember,
    type SceneLine,
} from '../../../story/scenes/story-staging';
import { BACKDROP_LOAD_TIMEOUT_MS, overBackdrop } from '../../../story/scenes/story-backdrops';
import { GrayDrain } from '../../../story/scenes/gray-drain';
import { SUMMIT_BACKDROP, SUMMIT_STAGING } from '../../../story/scenes/summit-staging';
import { SummitBlizzard } from './summit-blizzard';
import { CHIME_POST_STATION, type Act2SquareContext } from './act2-square-cutscenes';
import { stageInPainting } from './act2-shore-cutscenes';
import { ACT3_SQUARE_CAST, nibNameplate, type Act3SquareContext } from './act3-square-cutscenes';
import { cueLines, paintingAnimations, paintingRole, PaintingCast, type PaintingMark } from './painting-cast';
import { storyMapCues } from '../../lib/story-map/story-map';
import { STORY_MAP_STEPS } from '../../lib/story-map/story-map-views';

// stage-audit: features/town/scenes/hub-world/worst-oath-cutscene.spec.ts
// stage-audit: features/town/scenes/hub-world/grief-talk-cutscene.spec.ts
// stage-audit: features/town/scenes/hub-world/charizard-goes-cutscene.spec.ts
// stage-audit: features/town/scenes/hub-world/act3-epilogue-cutscene.spec.ts
// stage-audit: features/town/scenes/hub-world/act3-map-cutscene.spec.ts

/**
 * Act 3's square scenes, Movements 4 to 7 and the epilogue (doc 70 §7, §10,
 * §10.1). The boss floors are Keeper scenes (`keeper-scenes.act3.ts`); these
 * are the scenes between them:
 *
 * - A3-4b "Return to sender": the stash goes home, a montage over the pond
 *   in the morning (the return jobs are not board missions yet, §14.1),
 *   Whiscash in the pond and Nib over the last parcel (`RETURNS_STAGING`).
 * - A3-4c "The worst oath": Team Rascal in a row in front of the guild
 *   desk, facing Ampharos (the guild station plays it, `openGuildStation`);
 *   the post's Zangoose steps away from the counter for it
 *   (`WORST_OATH_STAGING`).
 * - A3-4e "The grief talk": that night, the pair sitting on the square's
 *   hill under a night grade, backs to the camera (no plot set at night);
 *   the lead-in reads `yveltal-question` (`GRIEF_STAGING`).
 * - A3-7a "The Observatory": Team Alakazam's camp in the snow. Opens the two
 *   dragon doors. Since R85 the square hands it to the Observatory's own map
 *   (`region/observatory-region-cutscenes.ts`, with these lines), which
 *   tells it and sends the player back; `playObservatory` is the telling
 *   over its painting (§14 item 2) the square falls back to while the camp's
 *   painting will not load, the team and Cubchoo on its snow
 *   (`OBSERVATORY_STAGING`).
 * - A3-7c "Charizard goes": dawn at the camp; one line reads the dragon.
 *   Handed to the Observatory's map as A3-7a is; `playCharizardGoes` is the
 *   fallback over the Observatory's painting with the team on it, Charizard
 *   flying off the top of the frame (`CHARIZARD_GOES_STAGING`).
 * - A3-7e "The Map": the summit in a gray blizzard (`SummitBlizzard`),
 *   Alakazam and Tyranitar on it (`SUMMIT_STAGING`, `SUMMIT_BACKDROP`). The
 *   gray climbs him in three turns as the team sees it; he is Silenced mid-sentence
 *   (his unfinished line stops typing on "about", the box stays open and its
 *   nameplate turns to ▯▯▯, `SceneLine.cutOff`), the
 *   gray takes him from the feet up and he is gone (`GrayDrain`), then
 *   Tyranitar walks home and the act card follows.
 * - §10.1 Charizard's letter (read at the board, the pair in front of it)
 *   and the OVERDUE charter (settled at Persian's bank, `alakazam-charter`:
 *   the pair walks there).
 *
 * Nib speaks under its nickname (`nibNameplate`), and every line may say
 * `{{nib}}` (the script builders inject it, `StoryStateService.storyParams`).
 */

export const ACT3_NORTH_CAST = {
    ...ACT3_SQUARE_CAST,
    ampharos: { species: 'Ampharos', dexNo: 181 },
    whiscash: { species: 'Whiscash', dexNo: 340 },
    cubchoo: { species: 'Cubchoo', dexNo: 613 },
    // Alakazam once he is Silenced (A3-7e): the UI itself grieves (doc 13).
    // His last line is cut off to it (`SceneLine.cutOff`).
    silenced: { species: 'Alakazam', dexNo: 65, name: '▯▯▯' },
} as const satisfies Record<string, SceneCastMember>;

export const ACT3_NORTH_DEX_NOS = [...new Set(Object.values(ACT3_NORTH_CAST).map(member => member.dexNo))];

const alakazam = sceneLine('alakazam');
const charizard = sceneLine('charizard');
const tyranitar = sceneLine('tyranitar');
const cubchoo = sceneLine('cubchoo');
const persian = sceneLine('persian');
const magnemite = sceneLine('magnemite');
const ampharos = sceneLine('ampharos');
const whiscash = sceneLine('whiscash');
const sableye = sceneLine('sableye');
const zangoose = sceneLine('zangoose');
const nib = sceneLine('nib');
const partner = sceneLine('partner');
const hero = sceneLine('hero');
const heroThinks = sceneThought('hero');
const narrator = sceneLine('narrator');

/** The dragon the team asked (A3-7a's `north-dragon`). */
export type NorthDragon = 'reshiram' | 'zekrom';

/** The OVERDUE charter (doc 70 §10.1): pay it at the bank, or leave it. */
export const ALAKAZAM_CHARTER_CHOICE = {
    id: 'alakazam-charter',
    prompt: 'story.act3.charter.ask',
    options: ['pay', 'leave'] as const,
} as const;
export type CharterAnswer = (typeof ALAKAZAM_CHARTER_CHOICE.options)[number];
/** What Persian takes for the charter, "on the team's behalf" (doc 70 §10.1). */
export const CHARTER_FEE = 1000;

export const ACT3_NORTH_LINES = {
    // A3-4b
    returns: {
        open: [narrator('story.act3.returns.open.1'), narrator('story.act3.returns.open.2')],
        shell: [narrator('story.act3.returns.shell.0'), whiscash('story.act3.returns.shell.1', 'Happy')],
        after: [
            nib('story.act3.returns.after.1', 'Happy'),
            // Owner 2026-11-29 (points 69, 70): the gap where the name goes is
            // said to, and the question it leaves (where does a taken name go?)
            // is carried to Giratina (A3-4d).
            partner('story.act3.returns.after.2', 'Determined'),
            heroThinks('story.act3.returns.after.3', 'Doubtful'),
        ],
    },
    // A3-4c
    oath: {
        open: [narrator('story.act3.oath.open.1')],
        words: [
            ampharos('story.act3.oath.1'),
            sableye('story.act3.oath.2'),
            ampharos('story.act3.oath.3'),
            sableye('story.act3.oath.4', 'Happy'),
            ampharos('story.act3.oath.5', 'Angry'),
            sableye('story.act3.oath.6'),
            zangoose('story.act3.oath.7', 'Worried'),
            nib('story.act3.oath.8', 'Happy'),
            ampharos('story.act3.oath.9', 'Happy'),
        ],
        /** `rascal-report` = report: Magnemite reads the terms. */
        report: [magnemite('story.act3.oath.report.1')],
    },
    // A3-4e
    grief: {
        open: [narrator('story.act3.grief.open.1')],
        ask: [partner('story.act3.grief.1', 'Worried'), partner('story.act3.grief.2', 'Worried')],
        /** `yveltal-question` = deny: the Partner noticed. */
        deny: [partner('story.act3.grief.deny.1', 'Sad')],
        /** `yveltal-question` = silent. */
        silent: [partner('story.act3.grief.silent.1', 'Sad')],
        talk: [
            hero('story.act3.grief.3'),
            hero('story.act3.grief.4', 'Sad'),
            hero('story.act3.grief.5', 'Sad'),
            partner('story.act3.grief.6', 'Sad'),
            partner('story.act3.grief.7', 'Determined'),
            partner('story.act3.grief.8', 'Happy'),
        ],
        // The little dance (doc 71 §23): it stops halfway, the hero thinks
        // who ought to be doing it with them (a thought line, doc 14 §4a),
        // and the Partner guesses aloud where it comes from; Calyrex says
        // the guess was right.
        dance: [
            narrator('story.act3.grief.dance.0'),
            partner('story.act3.grief.dance.1', 'Worried'),
            heroThinks('story.act3.grief.dance.2', 'Doubtful'),
            hero('story.act3.grief.dance.3', 'Sad'),
            partner('story.act3.grief.dance.4', 'Determined'),
        ],
    },
    // A3-7a
    observatory: {
        open: [narrator('story.act3.observatory.open.1'), narrator('story.act3.observatory.open.2')],
        talk: [
            // R34: the Refrain's "Go east. Report back." is answered: the
            // east's report is what half filled the blank corner.
            alakazam('story.act3.observatory.report'),
            alakazam('story.act3.observatory.1'),
            alakazam('story.act3.observatory.1b'),
            alakazam('story.act3.observatory.2'),
            charizard('story.act3.observatory.3', 'Angry'),
            alakazam('story.act3.observatory.4'),
            charizard('story.act3.observatory.5', 'Angry'),
            alakazam('story.act3.observatory.6'),
            charizard('story.act3.observatory.7', 'Angry'),
            tyranitar('story.act3.observatory.8', 'Worried'),
            alakazam('story.act3.observatory.9'),
            alakazam('story.act3.observatory.9b'),
            alakazam('story.act3.observatory.10'),
            charizard('story.act3.observatory.11', 'Angry'),
            cubchoo('story.act3.observatory.12'),
        ],
        doors: [narrator('story.act3.observatory.doors.1')],
    },
    // A3-7c
    charizardGoes: {
        open: [narrator('story.act3.charizard-goes.open.1')],
        talk: [
            charizard('story.act3.charizard-goes.1'),
            alakazam('story.act3.charizard-goes.2'),
            charizard('story.act3.charizard-goes.3', 'Angry'),
            // Owner playtest 2026-11-29 (point 94: "more quarrel"): the
            // quarrel, with reasons on both sides. Charizard makes him say the
            // cost; Alakazam says what is at the road's end and what his eleven
            // years were for; Charizard says what nobody can carry him out of.
            // The hero sees both are right; the Partner asks Charizard to help
            // hold it (A2-2d's rule) and hears why he cannot.
            charizard('story.act3.charizard-goes.3b', 'Angry'),
            alakazam('story.act3.charizard-goes.3c'),
            charizard('story.act3.charizard-goes.3d', 'Angry'),
            alakazam('story.act3.charizard-goes.3e'),
            alakazam('story.act3.charizard-goes.3f'),
            charizard('story.act3.charizard-goes.3g', 'Teary-Eyed'),
            heroThinks('story.act3.charizard-goes.3h', 'Doubtful'),
            partner('story.act3.charizard-goes.3i', 'Worried'),
            charizard('story.act3.charizard-goes.3j', 'Angry'),
            charizard('story.act3.charizard-goes.3k', 'Sad'),
            alakazam('story.act3.charizard-goes.4'),
            charizard('story.act3.charizard-goes.5', 'Angry'),
        ],
        reshiram: [charizard('story.act3.charizard-goes.reshiram', 'Angry')],
        zekrom: [charizard('story.act3.charizard-goes.zekrom', 'Angry')],
        last: [
            charizard('story.act3.charizard-goes.6'),
            tyranitar('story.act3.charizard-goes.7'),
            charizard('story.act3.charizard-goes.8', 'Sad'),
            charizard('story.act3.charizard-goes.9', 'Sad'),
        ],
        gone: [narrator('story.act3.charizard-goes.gone.1')],
        stay: [alakazam('story.act3.charizard-goes.10'), narrator('story.act3.charizard-goes.stay.1')],
    },
    // A3-7e
    map: {
        // 2026-11-29 (owner: "more inquisitive/confused when appropriate"):
        // the hero knows the gray on sight, and the Partner cannot believe it.
        open: [narrator('story.act3.map.open.1'), narrator('story.act3.map.open.2')],
        alarm: [partner('story.act3.map.open.3', 'Surprised')],
        hold: [
            alakazam('story.act3.map.1'),
            alakazam('story.act3.map.2'),
            alakazam('story.act3.map.2b'),
            alakazam('story.act3.map.3'),
            alakazam('story.act3.map.3b'),
            // #5072 R58: what is happening, said on the summit: the gray is the
            // mountain forgetting him with itself.
            partner('story.act3.map.3c', 'Worried'),
            alakazam('story.act3.map.3d'),
            // Owner R18: the faces carry it. The Partner pleads in tears,
            // Tyranitar hears the spoons for what they are, and after the
            // gray takes him, Tyranitar's "…" is tears and his "Boss." a sob.
            partner('story.act3.map.4', 'Teary-Eyed'),
            // 2026-11-29 (owner: "conflicting thoughts, inner turmoils"): the
            // Partner's step toward the gray, and the hero's two pulls, with
            // Charizard's warning from A3-7c in the hero's head.
            narrator('story.act3.map.4b'),
            alakazam('story.act3.map.5'),
            narrator('story.act3.map.5a'),
            // R58: the hero offers, Alakazam says why not, and a word for Charizard.
            hero('story.act3.map.5b', 'Determined'),
            alakazam('story.act3.map.5c'),
            alakazam('story.act3.map.5d'),
            alakazam('story.act3.map.6'),
            tyranitar('story.act3.map.7', 'Sad'),
            // R58: Alakazam's goodbye to Tyranitar, still turned to him.
            alakazam('story.act3.map.7b'),
            tyranitar('story.act3.map.7c', 'Teary-Eyed'),
            // Silenced mid-sentence (doc 70 §14 item 14): the line stops on
            // "about", and the same box's nameplate turns to ▯▯▯.
            { ...alakazam('story.act3.map.8'), cutOff: 'silenced' },
        ],
        grey: [narrator('story.act3.map.grey.1')],
        boss: [tyranitar('story.act3.map.9', 'Teary-Eyed'), tyranitar('story.act3.map.10', 'Crying')],
        /** R58: the Partner breaks, the hero says what it means (Giratina's "elsewhere"), and Tyranitar says the boss's line. */
        after: [
            narrator('story.act3.map.after.1'),
            partner('story.act3.map.after.2', 'Crying'),
            // Owner 2026-11-29 ("more dramatic"): the ▯▯▯ over his last words is
            // the gray reaching for his name, as it took Nib's; the hero holds
            // it, and the Partner says it out loud, as Darkrai told them to.
            heroThinks('story.act3.map.after.2b', 'Doubtful'),
            partner('story.act3.map.after.2c', 'Teary-Eyed'),
            hero('story.act3.map.after.3', 'Sad'),
            tyranitar('story.act3.map.after.4', 'Sad'),
        ],
        walk: [narrator('story.act3.map.walk.1')],
    },
    // §10.1
    letter: {
        open: [narrator('story.act3.letter.open.1')],
        text: [narrator('story.act3.letter.1'), narrator('story.act3.letter.2')],
        reshiram: [narrator('story.act3.letter.ps.reshiram')],
        zekrom: [narrator('story.act3.letter.ps.zekrom')],
    },
    charter: {
        open: [narrator('story.act3.charter.open.1')],
        // Owner playtest 2026-11-29 ("doesn't add anything to the plot"): the
        // charter is where the buyer's mochi turns up in town, paying the
        // team's dues as if the team were its own (doc 71 §23). Persian
        // will not guess why, and sends the team to Calyrex.
        mochi: [
            partner('story.act3.charter.mochi.1', 'Worried'),
            persian('story.act3.charter.mochi.2'),
            narrator('story.act3.charter.mochi.3'),
            persian('story.act3.charter.mochi.4'),
            partner('story.act3.charter.mochi.5', 'Surprised'),
            hero('story.act3.charter.mochi.6'),
            persian('story.act3.charter.mochi.7'),
            partner('story.act3.charter.mochi.8', 'Angry'),
            persian('story.act3.charter.mochi.9'),
            narrator('story.act3.charter.mochi.10'),
        ],
        fee: [persian('story.act3.charter.1')],
        short: [narrator('story.act3.charter.short.1')],
        pay: [persian('story.act3.charter.pay.1', 'Happy')],
        leave: [persian('story.act3.charter.leave.1')],
    },
} as const satisfies Record<string, Record<string, readonly SceneLine[]>>;

/** The cast, with Nib under its nickname's nameplate (`▯ Keepsake`). */
function castFor(nibName: string): Record<string, SceneCastMember> {
    return { ...ACT3_NORTH_CAST, nib: { ...ACT3_NORTH_CAST.nib, name: nibNameplate(nibName) } };
}

function linesFor(ctx: Act2SquareContext, nibName = 'Nib'): (table: readonly SceneLine[]) => StoryLine[] {
    return castLines(ctx.script.with({ nib: nibName }), castFor(nibName), ctx.speciesName);
}

/**
 * A3-4b's marks on the `pond-morning` painting (painting px): Whiscash in
 * the pond, facing the jetty, and Nib floating over the last parcel on it.
 * On the shell's line Nib drifts out over the water to him (`toWhiscash`).
 */
export const RETURNS_STAGING = {
    whiscash: { at: { x: 150, y: 104 }, facing: 'left' },
    nib: { at: { x: 114, y: 112 }, facing: 'right' },
    toWhiscash: { x: 132, y: 100 },
} as const;

/** What A3-4b loads (declared in the scene): Nib drifts (the walk cycle is its float), Whiscash stays put. */
export const RETURNS_ANIMATIONS: CutsceneAnimationDecl = paintingAnimations([
    { species: ACT3_NORTH_CAST.whiscash.species },
    { species: ACT3_NORTH_CAST.nib.species, walks: true },
]);

/**
 * A3-4b: the stash goes home, one keepsake at a time, over the pond in the
 * morning, with Whiscash in the pond and Nib over the parcel
 * (`RETURNS_STAGING`). Nib takes the shell out to him; he laughs over it.
 */
export async function playReturnToSender(ctx: Act2SquareContext, opts: { nibName: string }): Promise<void> {
    const say = linesFor(ctx, opts.nibName);
    const L = ACT3_NORTH_LINES.returns;
    const S = RETURNS_STAGING;
    const still = ctx.reducedMotion();
    const black = await overBackdrop(ctx.scene, 'pond-morning', still ? 0 : 600);
    let cast: PaintingCast<'whiscash' | 'nib'> | null = null;
    try {
        cast = await PaintingCast.stand(
            ctx,
            black,
            { whiscash: paintingRole(ACT3_NORTH_CAST.whiscash, S.whiscash), nib: paintingRole(ACT3_NORTH_CAST.nib, S.nib) },
            { still, animations: RETURNS_ANIMATIONS },
        );
        const c = cast;
        await ctx.say(say(L.open));
        await ctx.say(
            cueLines(say(L.shell), {
                0: () => void c.move('nib', S.toWhiscash, 'right'),
                1: () => void c.emote('whiscash', '♪'),
            }),
        );
        await ctx.say(cueLines(say(L.after), { 0: () => c.face('nib', 'down') }));
        await black.lift(still ? 0 : 700);
    } finally {
        black.destroy();
        cast?.dismiss();
        ctx.restoreCamera();
    }
}

/** A mark `{ dx, dy }` from an origin point (world px). */
const markFrom = (origin: StagePoint, mark: { dx: number; dy: number }): StagePoint => ({ x: origin.x + mark.dx, y: origin.y + mark.dy });

/** The guild desk's station key: Ampharos behind it (`stationNpcAt('guild')`). */
export const GUILD_DESK_STATION = 'guild';

/**
 * A3-4c's marks, from the guild desk's NPC (world px): Team Rascal in a row
 * on the square in front of the counter, Sableye (who answers Ampharos) in
 * the middle, Nib floating a head higher than the walkers. Magnemite stands
 * at the row's end, and only when the save reported them (`rascal-report`):
 * it is the one who reads the terms. Each faces Ampharos.
 */
export const WORST_OATH_STAGING = {
    zangoose: { dx: -36, dy: 30 },
    sableye: { dx: -12, dy: 30 },
    nib: { dx: 12, dy: 14 },
    magnemite: { dx: 36, dy: 30 },
    /** The camera sits between the desk and the row. */
    camera: { dx: 0, dy: 16 },
} as const satisfies Record<string, { dx: number; dy: number }>;

/**
 * The glyph each block of A3-4c opens with, and who it is over. On `words`
 * it is Ampharos's "!" as he starts the oath (over the desk's own NPC).
 */
export const WORST_OATH_GLYPHS = {
    /** Standing in a row, pleased with themselves. */
    open: { over: 'sableye', glyph: '♪' },
    words: { over: 'ampharos', glyph: '!' },
    /** BZZT: the terms. */
    report: { over: 'magnemite', glyph: '!' },
} as const satisfies Record<'open' | 'words' | 'report', { over: string; glyph: string }>;

/** Who A3-4c speaks with a portrait (the narrator has none). */
export const WORST_OATH_DEX_NOS = [
    ...new Set([ACT3_NORTH_CAST.ampharos, ACT3_NORTH_CAST.sableye, ACT3_NORTH_CAST.zangoose, ACT3_NORTH_CAST.nib, ACT3_NORTH_CAST.magnemite].map(member => member.dexNo)),
];

/** What A3-4c loads before it plays (`openGuildStation` passes it): Team Rascal, who stand and turn and never walk. */
export const WORST_OATH_ANIMATIONS: CutsceneAnimationDecl = [
    ACT3_NORTH_CAST.sableye,
    ACT3_NORTH_CAST.zangoose,
    ACT3_NORTH_CAST.nib,
    ACT3_NORTH_CAST.magnemite,
].map(member => ({ species: member.species, animations: HUB_STATION_ANIMATIONS }));

/**
 * A3-4c: Team Rascal take the lamp oath at the guild desk; the tail lamp
 * flickers. The four are spawned in a row in front of the desk facing
 * Ampharos, and the post's Zangoose station NPC is hidden while its twin
 * stands here (shown again in `finally`, as `playEmptyPost` does). Nobody
 * walks, so reduced motion changes only the pan. A desk the map does not
 * have leaves the lines to play over the square as before.
 */
export async function playWorstOath(ctx: Act3SquareContext, opts: { nibName: string; rascalReport: 'report' | 'let' | null }): Promise<void> {
    const { stage, director } = ctx;
    const say = linesFor(ctx, opts.nibName);
    const L = ACT3_NORTH_LINES.oath;
    const desk = ctx.npcAt(GUILD_DESK_STATION);
    const reported = opts.rascalReport === 'report';
    const cast: Partial<Record<'sableye' | 'zangoose' | 'nib' | 'magnemite', StageActor>> = {};
    const glyph = async (block: keyof typeof WORST_OATH_GLYPHS): Promise<void> => {
        const { over, glyph: mark } = WORST_OATH_GLYPHS[block];
        const target = over === 'ampharos' ? desk : cast[over]?.sprite;
        if (target) await director.emote(target, mark, 700);
    };
    try {
        ctx.setStationNpcVisible(CHIME_POST_STATION, false);
        if (desk) {
            const S = WORST_OATH_STAGING;
            const members = ['zangoose', 'sableye', 'nib', ...(reported ? (['magnemite'] as const) : [])] as const;
            // Each is recorded as it lands, so a spawn that fails cannot strand the others past `finally`.
            await Promise.all(
                members.map(async key => {
                    const actor = await stage.spawn(ACT3_NORTH_CAST[key].species, markFrom(desk, S[key]), {
                        facing: 'up',
                        depth: key === 'nib' ? 41 : 40,
                        // A Shuppet floats: through the counter's edge, not round it (`StageFooting`).
                        ...(key === 'nib' ? { footing: 'air' as const } : {}),
                    });
                    if (!actor) return;
                    actor.faceToward(desk);
                    cast[key] = actor;
                }),
            );
            await director.panTo(markFrom(desk, S.camera), ctx.reducedMotion() ? 0 : 600);
        }
        await glyph('open');
        await ctx.say(say(L.open));
        await glyph('words');
        await ctx.say(say(L.words));
        if (reported) {
            await glyph('report');
            await ctx.say(say(L.report));
        }
    } finally {
        for (const actor of Object.values(cast)) stage.remove(actor);
        ctx.setStationNpcVisible(CHIME_POST_STATION, true);
        ctx.restoreCamera();
    }
}

/**
 * A3-4e's marks on the square, from its hill (`Act2SquareContext.hill`, world
 * px): the two of them side by side on it, the hero on the left as at A1-6's
 * bell, and the camera a little below them so the pair sits high in frame
 * with the square behind the viewer.
 */
export const GRIEF_STAGING = {
    hero: { dx: -12, dy: 0 },
    partner: { dx: 12, dy: 0 },
    camera: { dx: 0, dy: 28 },
} as const satisfies Record<string, { dx: number; dy: number }>;

/** The glyph over a head for each answer A3-4e reads (`yveltal-question`): who it is over, and what. */
export const GRIEF_GLYPHS = {
    /** "You said it really fast": the Partner did not believe the no. */
    deny: { over: 'partner', glyph: '?' },
    /** "I watched you not answer it": the hero's silence, shown. */
    silent: { over: 'hero', glyph: '…' },
} as const satisfies Record<string, { over: 'hero' | 'partner'; glyph: string }>;

/**
 * What A3-4e loads before it plays (the hub passes it to `playAct2Square`):
 * the pair, who sit and turn and never walk, and the hero's half of the
 * little dance (`LITTLE_DANCE_ANIMATIONS`, the one declaration every scene
 * that dances makes).
 */
export function griefTalkAnimations(script: StoryScript): CutsceneAnimationDecl {
    const hero = script.cast.hero.species;
    const partner = script.cast.partner.species;
    const dancer = { species: hero, animations: [...new Set([...HUB_STATION_ANIMATIONS, ...LITTLE_DANCE_ANIMATIONS])] };
    return hero === partner ? [dancer] : [dancer, { species: partner, animations: HUB_STATION_ANIMATIONS }];
}

/**
 * A3-4e: two sitting, backs to the camera, at night. A cut to the square's
 * hill under a night grade, the walker hidden and the pair spawned on it
 * facing up (away from the camera). The Partner turns to the hero to ask;
 * a deny or a silence (`yveltal-question`) each gets its glyph. On the
 * berries the hero's feet do the little dance and stop halfway (the first
 * held step, then still; the same under Reduce motion). They face
 * the night again before the cut back. A pair that will not load leaves the
 * lines to play over the empty hill.
 */
export async function playGriefTalk(ctx: Act2SquareContext, opts: { question: string | null }): Promise<void> {
    const say = linesFor(ctx);
    const L = ACT3_NORTH_LINES.grief;
    const camera = ctx.scene.cameras.main;
    const cast: StageActor[] = [];
    let light: { destroy(): void } | null = null;
    await fadeCameraOut(camera, 500, CAMERA_FADE_EVENTS);
    try {
        ctx.setPlayerVisible(false);
        light = lightScene(ctx.scene, 'night', { reducedMotion: ctx.reducedMotion() });
        const hill = ctx.hill();
        const view = markFrom(hill, GRIEF_STAGING.camera);
        camera.stopFollow();
        camera.centerOn(view.x, view.y);
        const { hero: heroMember, partner: partnerMember } = ctx.script.cast;
        const [hero, partner] = await Promise.all([
            ctx.stage.spawn(heroMember.species, markFrom(hill, GRIEF_STAGING.hero), { facing: 'up', depth: 40, variant: spriteVariantFor(heroMember) }),
            ctx.stage.spawn(partnerMember.species, markFrom(hill, GRIEF_STAGING.partner), {
                facing: 'up',
                depth: 40,
                variant: spriteVariantFor(partnerMember),
            }),
        ]);
        for (const actor of [hero, partner]) if (actor) cast.push(actor);
        camera.fadeIn(900, 0, 0, 0);
        await ctx.director.wait(900);
        await ctx.say(say(L.open));
        // The ask: the Partner turns to the hero.
        if (partner && hero) partner.faceToward(hero.position);
        await ctx.say(say(L.ask));
        const answer = opts.question === 'deny' || opts.question === 'silent' ? opts.question : null;
        if (answer) {
            const { over, glyph } = GRIEF_GLYPHS[answer];
            const target = over === 'hero' ? hero : partner;
            if (target) await ctx.director.emote(target.sprite, glyph, 900, '#e8ecff');
            await ctx.say(say(L[answer]));
        }
        await ctx.say(say(L.talk));
        // The berries, the little dance and where it stops: the hero turns
        // to the Partner for "somebody used to do that", the Partner to the hero.
        await ctx.say(
            cueLines(say(L.dance), {
                // "Halfway through, they stop."
                0: () => {
                    if (hero) void ctx.director.dance(hero, { facing: 'up', reducedMotion: ctx.reducedMotion(), halfway: true });
                },
                1: () => {
                    if (partner && hero) partner.faceToward(hero.position);
                },
                3: () => {
                    if (partner && hero) hero.faceToward(partner.position);
                },
            }),
        );
        hero?.face('up');
        // Back to the night, side by side, for the fade.
        partner?.face('up');
        await ctx.director.wait(900);
        await fadeCameraOut(camera, 1200, CAMERA_FADE_EVENTS);
    } finally {
        for (const actor of cast) ctx.stage.remove(actor);
        light?.destroy();
        ctx.setPlayerVisible(true);
        ctx.restoreCamera();
        camera.fadeIn(600, 0, 0, 0);
    }
}

/**
 * A3-7a's marks on the Observatory painting (painting px): the team where
 * A3-7c finds them at dawn (`CHARIZARD_GOES_STAGING`), Alakazam and Tyranitar
 * by the telescope facing Charizard across the fire, and Cubchoo under the
 * cabin's awning by the map wall, holding its pin.
 */
export const OBSERVATORY_STAGING = {
    alakazam: { at: { x: 188, y: 124 }, facing: 'right' },
    tyranitar: { at: { x: 160, y: 127 }, facing: 'right' },
    charizard: { at: { x: 222, y: 126 }, facing: 'left' },
    cubchoo: { at: { x: 270, y: 131 }, facing: 'left' },
} as const satisfies Record<string, PaintingMark>;

/** What A3-7a loads (declared in the scene): nobody walks; Charizard stamps (a hop). */
export const OBSERVATORY_ANIMATIONS: CutsceneAnimationDecl = paintingAnimations(
    [ACT3_NORTH_CAST.alakazam, ACT3_NORTH_CAST.tyranitar, ACT3_NORTH_CAST.charizard, ACT3_NORTH_CAST.cubchoo].map(member => ({ species: member.species })),
);

/**
 * A3-7a: the camp in the snow, over its painting with a white flare, the
 * team and Cubchoo on it (`OBSERVATORY_STAGING`); the fallback to
 * `playObservatoryOnMap`. Charizard's every "not
 * you" is a 💢, Tyranitar turns to him on "…Boss.", Alakazam turns to the
 * team for the dragons, and Cubchoo has the last word. Opens both dragon
 * doors.
 */
export async function playObservatory(ctx: Act2SquareContext): Promise<void> {
    const lines = linesFor(ctx);
    // The map on screen: the map wall, the east held, the last road (`STORY_MAP_STEPS`).
    const say = (table: readonly SceneLine[]) => cueLines(lines(table), storyMapCues(ctx.map, table, STORY_MAP_STEPS.observatory));
    const L = ACT3_NORTH_LINES.observatory;
    const S = OBSERVATORY_STAGING;
    const still = ctx.reducedMotion();
    const black = await overBackdrop(ctx.scene, 'observatory', still ? 0 : 600);
    let cast: PaintingCast<keyof typeof OBSERVATORY_STAGING> | null = null;
    try {
        void black.flare(0xe8f0ff, { peak: 0.3, inMs: still ? 0 : 700, holdMs: 1400, outMs: still ? 0 : 900 });
        cast = await PaintingCast.stand(
            ctx,
            black,
            {
                alakazam: paintingRole(ACT3_NORTH_CAST.alakazam, S.alakazam),
                tyranitar: paintingRole(ACT3_NORTH_CAST.tyranitar, S.tyranitar),
                charizard: paintingRole(ACT3_NORTH_CAST.charizard, S.charizard),
                cubchoo: paintingRole(ACT3_NORTH_CAST.cubchoo, S.cubchoo),
            },
            { still, animations: OBSERVATORY_ANIMATIONS },
        );
        const c = cast;
        await ctx.say(say(L.open));
        await ctx.say(
            cueLines(say(L.talk), {
                2: () => void c.emote('charizard', '💢'),
                4: () => void c.emote('charizard', '💢'),
                6: () => void c.hop('charizard'),
                7: () => {
                    c.face('tyranitar', 'right');
                    void c.emote('tyranitar', '…');
                },
                // "(the spoon stops turning)", then "(to the team)": toward the camera.
                8: () => c.face('alakazam', 'up'),
                9: () => c.face('alakazam', 'down'),
                10: () => {
                    void c.emote('charizard', '💢');
                    void c.hop('charizard', 2);
                },
                11: () => {
                    c.face('cubchoo', 'down');
                    void c.emote('cubchoo', '…');
                },
            }),
        );
        await ctx.say(say(L.doors));
        await black.lift(still ? 0 : 700);
    } finally {
        black.destroy();
        cast?.dismiss();
        ctx.restoreCamera();
    }
}

/**
 * A3-7c's marks on the Observatory painting (painting px, each body's
 * middle on the camp's snow, clear of the story box): Tyranitar on the
 * snow between the crates and the telescope, Alakazam on the telescope's
 * fire side, and Charizard across the fire from them, between the cabin's
 * post and its crates, facing them. On "gone" he rises over the fire's
 * smoke and goes off the top of the frame, up and to the north-east.
 */
export const CHARIZARD_GOES_STAGING = {
    tyranitar: { x: 160, y: 127 },
    alakazam: { x: 188, y: 124 },
    charizard: { x: 222, y: 126 },
    /** Up off the snow over the fire, the first beat of the wings (a flier: anywhere in frame). */
    rise: { x: 206, y: 94 },
    /** Off the top of the frame (not checked: it is where he leaves to). */
    exit: { x: 262, y: -60 },
} as const satisfies Record<string, BackdropPoint>;

/** The dawn over the snow: the warm half of the square's dawn grade, flared over the painting. */
const CHARIZARD_GOES_DAWN = STORY_LIGHT_TINTS.dawn[0].color;

/** Who A3-7c puts on the painting. */
const CHARIZARD_GOES_CAST = [ACT3_NORTH_CAST.charizard, ACT3_NORTH_CAST.alakazam, ACT3_NORTH_CAST.tyranitar];

/** What A3-7c loads before it plays (the hub passes it to `playAct2Square`): Charizard's wings (the walk cycle), the other two stand. */
export const CHARIZARD_GOES_ANIMATIONS: CutsceneAnimationDecl = CHARIZARD_GOES_CAST.map(member => ({
    species: member.species,
    animations: member === ACT3_NORTH_CAST.charizard ? CUTSCENE_WALK_ANIMATIONS : HUB_STATION_ANIMATIONS,
}));

/**
 * A3-7c: dawn at the camp, over the Observatory's painting (A3-7a's) with a
 * dawn flare, the team pinned on its snow (`CHARIZARD_GOES_STAGING`); the
 * fallback to `playCharizardGoesOnMap`.
 * Alakazam looks away for "I know" and back for the thanks; Charizard
 * turns to the hero (toward the camera) for his last word to them, and on
 * "gone" rises and leaves off the top. Under reduced motion there is no
 * flare and no flight: he is simply gone, where he stood, on "gone". A
 * sprite that will not load in time is left out; the lines still play.
 */
export async function playCharizardGoes(ctx: Act2SquareContext, opts: { dragon: NorthDragon }): Promise<void> {
    const say = linesFor(ctx);
    const L = ACT3_NORTH_LINES.charizardGoes;
    const S = CHARIZARD_GOES_STAGING;
    const still = ctx.reducedMotion();
    const black = await overBackdrop(ctx.scene, 'observatory', still ? 0 : 600);
    const cast: StageActor[] = [];
    const stand = (member: SceneCastMember, at: BackdropPoint, facing: Direction8) =>
        stageInPainting(ctx, black, { species: member.species, facing, at }, still ? 0 : 500).then(actor => {
            if (actor) cast.push(actor);
            return actor;
        });
    try {
        // The dawn comes up over the snow; under reduced motion, no flare at all.
        if (!still) void black.flare(CHARIZARD_GOES_DAWN, { peak: 0.25, inMs: 900, holdMs: 1600, outMs: 1200 });
        const [charizard, alakazam, tyranitar] = await Promise.all([
            stand(ACT3_NORTH_CAST.charizard, S.charizard, 'left'),
            stand(ACT3_NORTH_CAST.alakazam, S.alakazam, 'right'),
            stand(ACT3_NORTH_CAST.tyranitar, S.tyranitar, 'right'),
        ]);
        await ctx.say(say(L.open));
        await ctx.say(say(L.talk.slice(0, 1)));
        // "I know.": he looks away while he says it.
        alakazam?.face('up');
        await ctx.say(say(L.talk.slice(1, 3)));
        alakazam?.face('right');
        await ctx.say(say(L.talk.slice(3)));
        await ctx.say(say(opts.dragon === 'zekrom' ? L.zekrom : L.reshiram));
        // "(to Tyranitar) Come with me." … "No. Stay." … "…Yeah. Course you do."
        await ctx.say(say(L.last.slice(0, 3)));
        // "(to the hero; quiet)": toward the camera, where the team stands.
        charizard?.face('down');
        await ctx.say(say(L.last.slice(3)));
        // He goes: up off the snow, then off the top, and does not look back.
        // Tyranitar watches him go.
        const flight = charizard ? flyOff(black, charizard, still) : Promise.resolve();
        tyranitar?.face('up-right');
        await ctx.say(say(L.gone));
        await flight;
        // "beside Tyranitar": he turns back to Alakazam, who stays.
        tyranitar?.face('right');
        await ctx.say(say(L.stay));
        await black.lift(still ? 0 : 700);
    } finally {
        black.destroy();
        for (const actor of cast) ctx.stage.remove(actor);
        ctx.restoreCamera();
    }
}

/**
 * Charizard's exit on "gone": facing away, wings going, up to `rise` and
 * then off the top. Under reduced motion nothing moves: he turns away and
 * is gone from his mark at once.
 */
async function flyOff(black: Awaited<ReturnType<typeof overBackdrop>>, charizard: StageActor, still: boolean): Promise<void> {
    const S = CHARIZARD_GOES_STAGING;
    charizard.face('up');
    if (still) {
        charizard.sprite.setAlpha(0);
        return;
    }
    charizard.driver.playWalk('up');
    await black.moveTo(charizard.sprite, S.rise, 900);
    await black.moveTo(charizard.sprite, S.exit, 2400, { alpha: 0 });
}

/** A3-7e's cast on the summit: Alakazam sits still, Tyranitar walks home at the end. */
const MAP_CAST = [ACT3_NORTH_CAST.alakazam, ACT3_NORTH_CAST.tyranitar];

/** What A3-7e loads before it stages anyone (declared in the scene, `stage.ensureLoaded`): Tyranitar's walk, Alakazam standing. */
export const MAP_ANIMATIONS: CutsceneAnimationDecl = MAP_CAST.map(member => ({
    species: member.species,
    animations: member === ACT3_NORTH_CAST.tyranitar ? CUTSCENE_WALK_ANIMATIONS : HUB_STATION_ANIMATIONS,
}));

/**
 * A3-7e's timings, ms (owner R18: "more emotional … make it more apparent
 * what is happening"; 2026-11-29: "more dramatic … much more intense and
 * well animated/sequenced"). The loss is slow on purpose: nothing hurries it.
 */
export const MAP_DRAIN = {
    /**
     * How far up him the gray is at each of the scene's three turns, feet to
     * crown: while the summit is read (his feet and legs), as the Partner
     * sees his arms (`map.3c`), and before the spoons (his chest).
     */
    steps: [0.2, 0.5, 0.75],
    /** The first creep, under the opening narration. */
    creepMs: 2400,
    /** Each later step, with no box up and the wind gusting. */
    stepMs: 2200,
    /** The silence held after a step, before the next line. */
    stepHoldMs: 600,
    /** Silenced: the gray takes the rest of him, feet to crown, with no box up. */
    sweepMs: 3600,
    /** Reduced motion: the last of the loss as a slow fade over the whole body (each step fades over its own time). */
    fadeMs: 3200,
    /** All gray, held in silence, before he goes. */
    holdMs: 900,
    /** "…and is gone": the gray fades, drifting this many painting px up (none under reduced motion). */
    vanishMs: 2200,
    driftPx: 6,
    /** Tyranitar's walk home, off the right of the frame. */
    walkMs: 5200,
} as const;

/**
 * A3-7e: the summit, in a gray blizzard. Alakazam sits on the summit's
 * painting with Tyranitar at his shoulder (`SUMMIT_STAGING`, the marks
 * Kyurem's scene shows them on), and the Silencing is seen, not narrated
 * (owner R18), in three turns that build (2026-11-29):
 *
 * - the score plays from the first line (World Calamity, the theme he named
 *   the Refrain over in A3-0b: `story-score.config.ts`), and the blizzard
 *   is up before anyone speaks (`SummitBlizzard`: the overcast, the
 *   dungeon's snow and the wind's streaks over the painting);
 * - the gray is at his feet as the summit is read, and the team sees it:
 *   the hero knows it on sight, the Partner cannot believe it;
 * - a gust, and with no box up the gray climbs to his waist and arms, just
 *   before the Partner says so; the pleading and the hero's two pulls
 *   (narrated: Charizard's warning comes back); another gust, and it is at
 *   his chest before he turns to Tyranitar for the spoons;
 * - he turns to the hero for the map, and the farewell's music comes in
 *   with it (the score's cue, Through the Sea of Time);
 * - his last line stops on "about" and the box's nameplate turns to ▯▯▯
 *   (`SceneLine.cutOff`); then he stops, and with no box up the gray takes
 *   the rest of him, feet to crown, and holds;
 * - "…and is gone": a last gust whitens the frame and the gray body fades,
 *   drifting up a little, as the line that says so shows; Tyranitar is left
 *   facing the place he sat;
 * - Tyranitar walks home off the right of the frame on the last line, the
 *   snow still falling, and the blizzard goes with the painting (the hub
 *   opens the act card after this resolves).
 *
 * Under reduced motion nothing sweeps, gusts or walks: the color drains
 * from his whole body as slow fades at the same three turns, he fades
 * where he sat, the snow is a still sheet, and Tyranitar is gone from his
 * mark on the last line. A sprite that will not load in time is left out,
 * and on plain black nobody is staged and nothing falls; the lines still
 * play.
 */
export async function playMap(ctx: Act2SquareContext): Promise<void> {
    const lines = linesFor(ctx);
    // The map on screen: the blank corner filling in, line by line (`STORY_MAP_STEPS`).
    const say = (table: readonly SceneLine[]) => cueLines(lines(table), storyMapCues(ctx.map, table, STORY_MAP_STEPS.summit));
    const L = ACT3_NORTH_LINES.map;
    const S = SUMMIT_STAGING;
    const D = MAP_DRAIN;
    const still = ctx.reducedMotion();
    const black = await overBackdrop(ctx.scene, SUMMIT_BACKDROP, still ? 0 : 600);
    const blizzard = SummitBlizzard.over({ scene: ctx.scene, held: black, reducedMotion: still, sky: ctx.weatherSky });
    const cast: StageActor[] = [];
    const stand = (member: SceneCastMember, at: BackdropPoint, facing: Direction8) =>
        stageInPainting(ctx, black, { species: member.species, facing, at }, still ? 0 : 700).then(actor => {
            if (actor) cast.push(actor);
            return actor;
        });
    /** A held silence between lines (bounded: a stalled clock never strands the scene). */
    const hush = (ms: number) => bounded(ctx.director.wait(ms), ms + 1000);
    try {
        if (black.hasBackdrop) await bounded(ctx.stage.ensureLoaded(MAP_ANIMATIONS), BACKDROP_LOAD_TIMEOUT_MS);
        const [alakazam, tyranitar] = await Promise.all([
            stand(ACT3_NORTH_CAST.alakazam, S.alakazam, 'down'),
            stand(ACT3_NORTH_CAST.tyranitar, S.tyranitar, 'left'),
        ]);
        const drain = await GrayDrain.over(ctx.scene, black, alakazam, S.alakazam);
        /** The gray to `level` of him: a sweep from the feet, or under reduced motion a fade over all of him. */
        const grayTo = (level: number, ms: number) =>
            drain ? (still ? drain.fade(level, ms) : drain.rise(level, ms)) : Promise.resolve();
        /** A turn of the loss with no box up: a gust, the gray a step higher, and a held silence. */
        const step = async (level: number) => {
            if (!drain) return;
            void blizzard?.gust();
            await grayTo(level, D.stepMs);
            await hush(D.stepHoldMs);
        };
        // The gray is at his feet already, and rising, as the summit is read.
        const creep = grayTo(D.steps[0], D.creepMs);
        await ctx.say(say(L.open));
        await creep;
        await ctx.say(say(L.alarm));
        // The turns are found by key, not by position: a speech split into one
        // box per haiku (#5072 R33) adds lines before them.
        const at = (key: string) => L.hold.findIndex(line => line.key === key);
        const arms = at('story.act3.map.3c');
        const spoons = at('story.act3.map.6');
        const handOver = at('story.act3.map.8');
        await ctx.say(say(L.hold.slice(0, arms)));
        // "Alakazam… your arms": the gray reaches them just before the Partner says so.
        await step(D.steps[1]);
        await ctx.say(say(L.hold.slice(arms, spoons)));
        // At his chest before he speaks to Tyranitar.
        await step(D.steps[2]);
        // "(opening his eyes; to Tyranitar) The spoons…": to Tyranitar, and Tyranitar's "Boss."
        alakazam?.face('right');
        await ctx.say(say(L.hold.slice(spoons, handOver)));
        // "(rolling the map; holding it out to the hero)": toward the camera, where the team stands.
        // The farewell's music comes in with the map (the score's cue).
        alakazam?.face('down');
        ctx.playScoreCue();
        // His last line is cut off: it stops on "about", under ▯▯▯ (`SceneLine.cutOff`).
        await ctx.say(say(L.hold.slice(handOver)));
        // Silenced: he stops where he is, and the gray takes the rest of him with no box up.
        if (drain && alakazam) {
            alakazam.sprite.anims?.pause();
            await (still ? drain.fade(1, D.fadeMs) : drain.rise(1, D.sweepMs));
            await hush(D.holdMs);
        }
        // "…and is gone": a last gust, and he goes as the line that says so shows.
        // Tyranitar is left facing where he sat.
        if (drain) void blizzard?.gust();
        const gone = drain?.vanish(D.vanishMs, still ? 0 : D.driftPx) ?? Promise.resolve();
        await ctx.say(say(L.grey));
        await gone;
        await ctx.say(say(L.boss));
        await ctx.say(say(L.after));
        // Tyranitar walks home alone, off the right of the frame, as the last line is read.
        const home = tyranitar ? walkHome(black, tyranitar, still) : Promise.resolve();
        await ctx.say(say(L.walk));
        await home;
        const liftMs = still ? 0 : 900;
        await Promise.all([blizzard?.fadeOut(liftMs), black.lift(liftMs)]);
    } finally {
        blizzard?.destroy();
        black.destroy();
        for (const actor of cast) ctx.stage.remove(actor);
        ctx.restoreTheme();
        ctx.restoreCamera();
    }
}

/** Tyranitar's walk home: off the right of the frame, fading as he goes. Under reduced motion he is gone from his mark at once. */
async function walkHome(black: Awaited<ReturnType<typeof overBackdrop>>, tyranitar: StageActor, still: boolean): Promise<void> {
    tyranitar.face('right');
    if (still) {
        tyranitar.sprite.setAlpha(0);
        return;
    }
    tyranitar.driver.playWalk('right');
    await black.moveTo(tyranitar.sprite, SUMMIT_STAGING.walkOff, MAP_DRAIN.walkMs, { alpha: 0 });
}


/** Cut (reduced motion) or pan the camera to a point; a cut also stops the follow. */
async function lookAt(ctx: Act2SquareContext, point: StagePoint, ms: number): Promise<void> {
    if (ctx.reducedMotion()) {
        const camera = ctx.scene.cameras.main;
        camera.stopFollow();
        camera.centerOn(point.x, point.y);
        return;
    }
    await ctx.director.panTo(point, ms);
}

/** The pair's species, each declared once with these animations (a hero and Partner of one species share a row). */
function pairAnimations(script: StoryScript, animations: readonly string[]): CutsceneAnimationDecl {
    return [...new Set([script.cast.hero.species, script.cast.partner.species])].map(species => ({ species, animations }));
}

/** The job board's station key. The board has no keeper, so it is found with `stationAt`, never `npcAt`. */
export const LETTER_BOARD_STATION = 'board';

/**
 * §10.1's letter marks, from the board's point (world px): the pair side by
 * side on the road in front of its legs (a collider: the board is read from
 * the road like a counter), the hero on the left, and the camera between
 * them and the board.
 */
export const CHARIZARD_LETTER_STAGING = {
    hero: { dx: -12, dy: 26 },
    partner: { dx: 12, dy: 26 },
    camera: { dx: 0, dy: 12 },
} as const satisfies Record<string, { dx: number; dy: number }>;

/** What the letter loads before it spawns: the pair, who stand and turn and never walk. */
export function charizardLetterAnimations(script: StoryScript): CutsceneAnimationDecl {
    return pairAnimations(script, SPRITE_STILL_ANIMATIONS);
}

/**
 * §10.1: Charizard's letter, read off the board, with the P.S. by the
 * dragon. All of it is narrated, so nobody speaks with a body: the walker
 * hides and the hero and the Partner stand in front of the board, turned to
 * it, the camera on the board. Before the P.S. the Partner looks back to the
 * hero, with a "…". Nobody walks, so reduced motion changes only the pan
 * (a cut). A map with no board, or a pair that will not load, leaves the
 * lines to play over the square as before.
 */
export async function playCharizardLetter(ctx: Act2SquareContext, opts: { dragon: NorthDragon }): Promise<void> {
    const { stage, director, script } = ctx;
    const say = linesFor(ctx);
    const L = ACT3_NORTH_LINES.letter;
    const board = ctx.stationAt?.(LETTER_BOARD_STATION) ?? null;
    const cast: StageActor[] = [];
    let hero: StageActor | null = null;
    let partner: StageActor | null = null;
    try {
        if (board) {
            await stage.ensureLoaded(charizardLetterAnimations(script));
            const S = CHARIZARD_LETTER_STAGING;
            const { hero: heroMember, partner: partnerMember } = script.cast;
            [hero, partner] = await Promise.all([
                stage.spawn(heroMember.species, markFrom(board, S.hero), { facing: 'up', depth: 40, variant: spriteVariantFor(heroMember) }),
                stage.spawn(partnerMember.species, markFrom(board, S.partner), { facing: 'up', depth: 40, variant: spriteVariantFor(partnerMember) }),
            ]);
            for (const actor of [hero, partner]) {
                if (!actor) continue;
                actor.faceToward(board);
                cast.push(actor);
            }
            if (hero) ctx.setPlayerVisible(false);
            await lookAt(ctx, markFrom(board, S.camera), 700);
        }
        await ctx.say(say(L.open));
        await ctx.say(say(L.text));
        // "Look after Tyranitar": the Partner looks back to the hero before the P.S.
        if (partner && hero) {
            partner.faceToward(hero.position);
            await director.emote(partner.sprite, '…', 700);
        }
        await ctx.say(say(opts.dragon === 'zekrom' ? L.zekrom : L.reshiram));
    } finally {
        for (const actor of cast) stage.remove(actor);
        ctx.setPlayerVisible(true);
        ctx.restoreCamera();
    }
}

/** Persian's bank: the counter the charter is settled at (`npcAt`). */
export const CHARTER_BANK_STATION = 'bank';

/**
 * The charter's marks, from Persian behind the bank's counter (world px):
 * the pair side by side on the street in front of it, the hero on the left,
 * and the camera between them and the counter.
 */
export const CHARTER_STAGING = {
    hero: { dx: -12, dy: 30 },
    partner: { dx: 12, dy: 30 },
    camera: { dx: 0, dy: 16 },
} as const satisfies Record<string, { dx: number; dy: number }>;

/** The Partner sets off this far right of the hero, px (the walker's spot is the hero's). */
const CHARTER_PAIR_GAP = 20;

/** The sound the fee makes as it is paid. */
export const CHARTER_PAY_SFX = 'DUN_Money';

/**
 * The glyphs the charter puts up, and over whom: Persian's "!" as the fee
 * is named, the Partner's "…" when the team cannot pay it, and Persian's
 * "♪" when it is paid (over the bank's own NPC, who is never hidden).
 */
export const CHARTER_GLYPHS = {
    fee: { over: 'persian', glyph: '!' },
    short: { over: 'partner', glyph: '…' },
    pay: { over: 'persian', glyph: '♪' },
    mochi: { over: 'partner', glyph: '!' },
} as const satisfies Record<'fee' | 'short' | 'pay' | 'mochi', { over: 'persian' | 'partner'; glyph: string }>;

/** What the charter loads before it spawns: the pair, who walk to the bank. */
export function overdueCharterAnimations(script: StoryScript): CutsceneAnimationDecl {
    return pairAnimations(script, CUTSCENE_WALK_ANIMATIONS);
}

/**
 * §10.1: the OVERDUE charter, at Persian's bank. `pay` is offered only when
 * the team can afford the fee; `charge` spends it, and a payment that fails
 * is a `leave`. A box closed without an answer is a `leave` too (the
 * trimmed default, doc 70 §10.1).
 *
 * The walker hides and the pair walks from where it stood to the street in
 * front of the counter, the camera panning there; under reduced motion
 * they are set down at the counter and the camera cuts. Persian stays
 * behind her counter (the station's own NPC): a "!" over her as the fee is
 * named, the money sound and a "♪" on a payment, and a "…" over the
 * Partner when the team cannot pay. A map with no bank, or a pair that will
 * not load, leaves the lines to play over the square as before.
 */
export async function playCharter(
    ctx: Act2SquareContext,
    opts: { canPay: boolean; charge: () => Promise<boolean> },
): Promise<CharterAnswer> {
    const { stage, director, script } = ctx;
    const say = linesFor(ctx);
    const L = ACT3_NORTH_LINES.charter;
    const bank = ctx.npcAt(CHARTER_BANK_STATION);
    const cast: StageActor[] = [];
    let partner: StageActor | null = null;
    const glyph = (block: keyof typeof CHARTER_GLYPHS): void => {
        const { over, glyph: mark } = CHARTER_GLYPHS[block];
        const target = over === 'persian' ? bank : partner?.sprite;
        if (target) void director.emote(target, mark, 700);
    };
    /** One table, its first line `at` putting up `block`'s glyph as it shows. */
    const withGlyph = (table: readonly SceneLine[], block: keyof typeof CHARTER_GLYPHS, at = 0): StoryLine[] =>
        say(table).map((line, i) => (i === at ? { ...line, onShow: () => glyph(block) } : line));
    try {
        if (bank) {
            await stage.ensureLoaded(overdueCharterAnimations(script));
            const still = ctx.reducedMotion();
            const S = CHARTER_STAGING;
            const heroMark = markFrom(bank, S.hero);
            const partnerMark = markFrom(bank, S.partner);
            const start = { x: ctx.playerSprite.x, y: ctx.playerSprite.y };
            const { hero: heroMember, partner: partnerMember } = script.cast;
            const [hero, partnerActor] = await Promise.all([
                stage.spawn(heroMember.species, still ? heroMark : start, { facing: 'down', depth: 40, variant: spriteVariantFor(heroMember) }),
                stage.spawn(partnerMember.species, still ? partnerMark : { x: start.x + CHARTER_PAIR_GAP, y: start.y }, {
                    facing: 'down',
                    depth: 40,
                    variant: spriteVariantFor(partnerMember),
                }),
            ]);
            partner = partnerActor;
            for (const actor of [hero, partner]) if (actor) cast.push(actor);
            if (hero) ctx.setPlayerVisible(false);
            const pan = lookAt(ctx, markFrom(bank, S.camera), 900);
            if (!still) await Promise.all([hero?.walkTo(heroMark), partner?.walkTo(partnerMark)]);
            await pan;
            for (const actor of cast) actor.faceToward(bank);
        }
        await ctx.say(say(L.open));
        // The mochi on the counter: a "!" over the Partner as they know it.
        await ctx.say(withGlyph(L.mochi, 'mochi', L.mochi.findIndex(line => line.key === 'story.act3.charter.mochi.5')));
        // "One thousand Poké": the fee, named.
        await ctx.say(withGlyph(L.fee, 'fee'));
        if (!opts.canPay) await ctx.say(withGlyph(L.short, 'short'));
        const options: string[] = opts.canPay ? [...ALAKAZAM_CHARTER_CHOICE.options] : ['leave'];
        const result = await ctx.say([ctx.script.choice(ALAKAZAM_CHARTER_CHOICE.id, ALAKAZAM_CHARTER_CHOICE.prompt, options, ctx.script.cast.hero)]);
        const paid = result[ALAKAZAM_CHARTER_CHOICE.id] === 'pay' && opts.canPay && (await opts.charge());
        const answer: CharterAnswer = paid ? 'pay' : 'leave';
        if (paid) ctx.playSfx(CHARTER_PAY_SFX);
        await ctx.say(paid ? withGlyph(L.pay, 'pay') : say(L.leave));
        return answer;
    } finally {
        for (const actor of cast) stage.remove(actor);
        ctx.setPlayerVisible(true);
        ctx.restoreCamera();
    }
}
