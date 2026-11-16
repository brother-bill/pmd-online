import type { StoryLine } from '../../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import { castLines, lightScene, sceneLine, type SceneCastMember, type SceneLine } from '../../../../core/scenes/base/story-staging';
import { overBackdrop } from '../../../../core/scenes/base/story-backdrops';
import type { Act2SquareContext } from './act2-square-cutscenes';
import { ACT3_SQUARE_CAST, nibNameplate } from './act3-square-cutscenes';

/**
 * Act 3's square scenes, Movements 4 to 7 and the epilogue (doc 70 §7, §10,
 * §10.1). The boss floors are Keeper scenes (`keeper-scenes.act3.ts`); these
 * are the scenes between them:
 *
 * - A3-4b "Return to sender": the stash goes home, a montage over black (the
 *   return jobs are not board missions yet, §14.1).
 * - A3-4c "The worst oath": Team Rascal at the guild desk (the guild station
 *   plays it, `openGuildStation`).
 * - A3-4e "The grief talk": that night, under a night grade (no plot set at
 *   night); the lead-in reads `yveltal-question`.
 * - A3-7a "The Observatory": Team Alakazam's camp in the snow, over black
 *   (no Observatory map, §14 item 2). Opens the two dragon doors.
 * - A3-7c "Charizard goes": at dawn; one line reads the dragon.
 * - A3-7e "The Map": the summit, over a grey blizzard; Alakazam is
 *   Silenced mid-sentence (the box shows his unfinished line again under
 *   the ▯▯▯ nameplate), then the act card over Tyranitar walking home.
 * - §10.1 Charizard's letter (read at the board) and the OVERDUE charter
 *   (settled at Persian's bank, `alakazam-charter`).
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
    silenced: { species: 'Alakazam', dexNo: 65, name: '▯▯▯' },
} as const satisfies Record<string, SceneCastMember>;

export const ACT3_NORTH_DEX_NOS = [...new Set(Object.values(ACT3_NORTH_CAST).map(member => member.dexNo))];

const alakazam = sceneLine('alakazam');
const silenced = sceneLine('silenced');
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
        after: [nib('story.act3.returns.after.1', 'Happy')],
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
    },
    // A3-7a
    observatory: {
        open: [narrator('story.act3.observatory.open.1'), narrator('story.act3.observatory.open.2')],
        talk: [
            alakazam('story.act3.observatory.1'),
            alakazam('story.act3.observatory.2'),
            charizard('story.act3.observatory.3', 'Angry'),
            alakazam('story.act3.observatory.4'),
            charizard('story.act3.observatory.5', 'Angry'),
            alakazam('story.act3.observatory.6'),
            charizard('story.act3.observatory.7', 'Angry'),
            tyranitar('story.act3.observatory.8', 'Worried'),
            alakazam('story.act3.observatory.9'),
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
        open: [narrator('story.act3.map.open.1')],
        hold: [
            alakazam('story.act3.map.1'),
            alakazam('story.act3.map.2'),
            alakazam('story.act3.map.3'),
            partner('story.act3.map.4', 'Worried'),
            alakazam('story.act3.map.5'),
            alakazam('story.act3.map.6'),
            tyranitar('story.act3.map.7', 'Worried'),
            alakazam('story.act3.map.8'),
        ],
        /** The same unfinished line, under ▯▯▯: the box never finishes it. */
        silenced: [silenced('story.act3.map.8')],
        grey: [narrator('story.act3.map.grey.1')],
        boss: [tyranitar('story.act3.map.9', 'Sad'), tyranitar('story.act3.map.10', 'Sad')],
        after: [narrator('story.act3.map.after.1')],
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
        open: [narrator('story.act3.charter.open.1'), persian('story.act3.charter.1')],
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

/** A3-4b: the stash goes home, one keepsake at a time, over the pond in the morning (black without it). */
export async function playReturnToSender(ctx: Act2SquareContext, opts: { nibName: string }): Promise<void> {
    const say = linesFor(ctx, opts.nibName);
    const L = ACT3_NORTH_LINES.returns;
    const still = ctx.reducedMotion();
    const black = await overBackdrop(ctx.scene, 'pond-morning', still ? 0 : 600);
    try {
        await ctx.say(say(L.open));
        await ctx.say(say(L.shell));
        await ctx.say(say(L.after));
        await black.lift(still ? 0 : 700);
    } finally {
        black.destroy();
        ctx.restoreCamera();
    }
}

/** A3-4c: Team Rascal take the lamp oath at the guild desk; the tail lamp flickers. */
export async function playWorstOath(ctx: Act2SquareContext, opts: { nibName: string; rascalReport: 'report' | 'let' | null }): Promise<void> {
    const say = linesFor(ctx, opts.nibName);
    const L = ACT3_NORTH_LINES.oath;
    try {
        await ctx.say(say(L.open));
        await ctx.say(say(L.words));
        if (opts.rascalReport === 'report') await ctx.say(say(L.report));
    } finally {
        ctx.restoreCamera();
    }
}

/** A3-4e: two sitting, backs to the camera, at night. The lead-in reads `yveltal-question`. */
export async function playGriefTalk(ctx: Act2SquareContext, opts: { question: string | null }): Promise<void> {
    const say = linesFor(ctx);
    const L = ACT3_NORTH_LINES.grief;
    const light = lightScene(ctx.scene, 'night', { reducedMotion: ctx.reducedMotion() });
    try {
        await ctx.say(say(L.open));
        await ctx.say(say(L.ask));
        if (opts.question === 'deny') await ctx.say(say(L.deny));
        else if (opts.question === 'silent') await ctx.say(say(L.silent));
        await ctx.say(say(L.talk));
    } finally {
        light.destroy();
        ctx.restoreCamera();
    }
}

/** A3-7a: the camp in the snow, over black with a white flare. Opens both dragon doors. */
export async function playObservatory(ctx: Act2SquareContext): Promise<void> {
    const say = linesFor(ctx);
    const L = ACT3_NORTH_LINES.observatory;
    const still = ctx.reducedMotion();
    const black = await overBackdrop(ctx.scene, 'observatory', still ? 0 : 600);
    try {
        void black.flare(0xe8f0ff, { peak: 0.3, inMs: still ? 0 : 700, holdMs: 1400, outMs: still ? 0 : 900 });
        await ctx.say(say(L.open));
        await ctx.say(say(L.talk));
        await ctx.say(say(L.doors));
        await black.lift(still ? 0 : 700);
    } finally {
        black.destroy();
        ctx.restoreCamera();
    }
}

/** A3-7c: dawn at the camp. Charizard reads the dragon in one line, and goes. */
export async function playCharizardGoes(ctx: Act2SquareContext, opts: { dragon: NorthDragon }): Promise<void> {
    const say = linesFor(ctx);
    const L = ACT3_NORTH_LINES.charizardGoes;
    const light = lightScene(ctx.scene, 'dawn', { reducedMotion: ctx.reducedMotion() });
    try {
        await ctx.say(say(L.open));
        await ctx.say(say(L.talk));
        await ctx.say(say(opts.dragon === 'zekrom' ? L.zekrom : L.reshiram));
        await ctx.say(say(L.last));
        await ctx.say(say(L.gone));
        await ctx.say(say(L.stay));
    } finally {
        light.destroy();
        ctx.restoreCamera();
    }
}

/**
 * A3-7e: the summit, over black and graypatch grey; wind only. Alakazam is
 * Silenced mid-sentence: his last line stops on "about", and the same box
 * comes back under the ▯▯▯ nameplate, still unfinished. Then the walk home
 * the act card sits over (the hub opens the card after this resolves).
 */
export async function playMap(ctx: Act2SquareContext): Promise<void> {
    const say = linesFor(ctx);
    const L = ACT3_NORTH_LINES.map;
    const still = ctx.reducedMotion();
    const black = await overBackdrop(ctx.scene, 'sky-of-wells', still ? 0 : 600);
    try {
        void black.flare(0x9a9a9a, { peak: 0.3, inMs: still ? 0 : 600, holdMs: 2000, outMs: still ? 0 : 900 });
        await ctx.say(say(L.open));
        await ctx.say(say(L.hold));
        await ctx.say(say(L.silenced));
        void black.flare(0x9a9a9a, { peak: 0.55, inMs: still ? 0 : 2000, holdMs: 1000, outMs: still ? 0 : 1200 });
        await ctx.say(say(L.grey));
        await ctx.say(say(L.boss));
        await ctx.say(say(L.after));
        await ctx.say(say(L.walk));
        await black.lift(still ? 0 : 900);
    } finally {
        black.destroy();
        ctx.restoreTheme();
        ctx.restoreCamera();
    }
}

/** §10.1: Charizard's letter, read off the board, with the P.S. by the dragon. */
export async function playCharizardLetter(ctx: Act2SquareContext, opts: { dragon: NorthDragon }): Promise<void> {
    const say = linesFor(ctx);
    const L = ACT3_NORTH_LINES.letter;
    await ctx.say(say(L.open));
    await ctx.say(say(L.text));
    await ctx.say(say(opts.dragon === 'zekrom' ? L.zekrom : L.reshiram));
    ctx.restoreCamera();
}

/**
 * §10.1: the OVERDUE charter, at Persian's bank. `pay` is offered only when
 * the team can afford the fee; `charge` spends it, and a payment that fails
 * is a `leave`. A box closed without an answer is a `leave` too (the
 * trimmed default, doc 70 §10.1).
 */
export async function playCharter(
    ctx: Act2SquareContext,
    opts: { canPay: boolean; charge: () => Promise<boolean> },
): Promise<CharterAnswer> {
    const say = linesFor(ctx);
    const L = ACT3_NORTH_LINES.charter;
    try {
        await ctx.say(say(L.open));
        if (!opts.canPay) await ctx.say(say(L.short));
        const options: string[] = opts.canPay ? [...ALAKAZAM_CHARTER_CHOICE.options] : ['leave'];
        const result = await ctx.say([ctx.script.choice(ALAKAZAM_CHARTER_CHOICE.id, ALAKAZAM_CHARTER_CHOICE.prompt, options, ctx.script.cast.hero)]);
        const paid = result[ALAKAZAM_CHARTER_CHOICE.id] === 'pay' && opts.canPay && (await opts.charge());
        const answer: CharterAnswer = paid ? 'pay' : 'leave';
        await ctx.say(say(answer === 'pay' ? L.pay : L.leave));
        return answer;
    } finally {
        ctx.restoreCamera();
    }
}
