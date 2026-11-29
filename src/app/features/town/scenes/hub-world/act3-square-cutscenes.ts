// stage-audit: features/town/scenes/hub-world/square-reask-cutscene.spec.ts
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { stageDirection, type CutsceneAnimationDecl, type StageActor } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { spriteVariantFor, type SpriteVariant } from '../../../../shared/lib/sprites/sprite-variant';
import type { Direction8 } from '../../../../shared/types/grid';
import type { StoryScript } from '../../../story/lib/story-script';
import { castLines, lightScene, sceneLine, type BackdropPoint, type SceneCastMember, type SceneLine } from '../../../story/scenes/story-staging';
import { overBackdrop } from '../../../story/scenes/story-backdrops';
import { CHIME_POST_STATION, playSquareReask, type Act2SquareContext } from './act2-square-cutscenes';
import { stageInPainting } from './act2-shore-cutscenes';
import { loadVignetteBell, VIGNETTE_BELL_ART } from './vignette-bell-cutscene';
import { TM_KECLEON_CAST } from '../../../../shared/config/shops/kecleon-shop.config';

/**
 * Act 3's square scenes, Movements 0 to 3 (doc 70 §3 to §6, and A3-4a):
 *
 * - A3-0a "The square skips": the light stutters, the brothers stand side by side.
 * - A3-0b "The Refrain": Team Alakazam walk in by the gate and name it.
 * - A3-1a "Halfturn": the ferry village, over its painting from the square (§14 item 2).
 * - A3-2a "The Hour Before": the offer at the top of the tower, and the
 *   refusal in the Partner's words (`refusal`). Over the `door-of-dusk`
 *   painting: there is no walkable summit set (§14 item 4).
 * - A3-2b "The Long Walk": the next dusk, the bell handed to Chime. Its
 *   lines are here; it is told at the Skyreach waystation, where it happens
 *   (`region/skyreach-long-walk-cutscene.ts`): the square hands it over.
 * - A3-3a "The empty post": Zangoose at the party post from here on.
 * - A3-3b "The stash": over the hideout painting (no walkable set, §14 item 7),
 *   with the gang, the pair and the Partner's bell on it (`STASH_STAGING`).
 * - The climb offer: the square asks whether to go up to Chime tonight; the
 *   climb is the Skyreach story run (`story-runs.config.ts`), and Chime's
 *   fall at its end plays `act3.chime` (`keeper-scenes.act3.ts`). The
 *   Partner asks it beside the walker, as Act 2's chase offer
 *   (`playSquareReask`).
 * - A3-4a "Nib": the morning after, over the hideout painting; `nib-nickname`.
 *
 * Every line is a key in `ACT3_SQUARE_LINES` (the story browser's Script tab
 * imports it). Stage directions live in the play functions. The context is
 * Act 2's (`Act2SquareContext`), plus the two things the post needs.
 */

export const ACT3_SQUARE_CAST = {
    kecleon: { species: 'Kecleon', dexNo: 352 },
    tmshop: TM_KECLEON_CAST,
    persian: { species: 'Persian', dexNo: 53 },
    alakazam: { species: 'Alakazam', dexNo: 65 },
    charizard: { species: 'Charizard', dexNo: 6 },
    tyranitar: { species: 'Tyranitar', dexNo: 248 },
    lapras: { species: 'Lapras', dexNo: 131 },
    hoothoot: { species: 'Hoothoot', dexNo: 163 },
    slowpoke: { species: 'Slowpoke', dexNo: 79 },
    dialga: { species: 'Dialga', dexNo: 483 },
    palkia: { species: 'Palkia', dexNo: 484 },
    chime: { species: 'Chimecho', dexNo: 358, name: 'Chime' },
    bronzong: { species: 'Bronzong', dexNo: 437 },
    noctowl: { species: 'Noctowl', dexNo: 164 },
    pachirisu: { species: 'Pachirisu', dexNo: 417 },
    magnemite: { species: 'Magnemite', dexNo: 81 },
    zangoose: { species: 'Zangoose', dexNo: 335 },
    sableye: { species: 'Sableye', dexNo: 302 },
    nib: { species: 'Shuppet', dexNo: 353, name: 'Nib' },
    // Nib once its name has gone (doc 13 §14 rule 4: the device is a glyph).
    nameless: { species: 'Shuppet', dexNo: 353, name: '▯▯▯' },
} as const satisfies Record<string, SceneCastMember>;

export const ACT3_SQUARE_DEX_NOS = [...new Set(Object.values(ACT3_SQUARE_CAST).map(member => member.dexNo))];

const kecleon = sceneLine('kecleon');
const tmshop = sceneLine('tmshop');
const persian = sceneLine('persian');
const alakazam = sceneLine('alakazam');
const charizard = sceneLine('charizard');
const tyranitar = sceneLine('tyranitar');
const lapras = sceneLine('lapras');
const hoothoot = sceneLine('hoothoot');
const slowpoke = sceneLine('slowpoke');
const dialga = sceneLine('dialga');
const palkia = sceneLine('palkia');
const chime = sceneLine('chime');
const bronzong = sceneLine('bronzong');
const noctowl = sceneLine('noctowl');
const pachirisu = sceneLine('pachirisu');
const magnemite = sceneLine('magnemite');
const zangoose = sceneLine('zangoose');
const sableye = sceneLine('sableye');
const nib = sceneLine('nib');
const nameless = sceneLine('nameless');
const partner = sceneLine('partner');
const hero = sceneLine('hero');
const narrator = sceneLine('narrator');

/** The refusal (doc 70 §12.2): the Partner's words, chosen by the player (§17 Q1). */
export const REFUSAL_CHOICE = {
    id: 'refusal',
    prompt: 'story.act3.offer.refusal.ask',
    options: ['trade', 'well', 'door'] as const,
} as const;
export type RefusalAnswer = (typeof REFUSAL_CHOICE.options)[number];

/** The well's three replies (`well-reply`, A2-5d), each with its own refusal line. */
export const REFUSAL_WELL_LINES = ['unwish', 'met', 'sit'] as const;
export type WellReply = (typeof REFUSAL_WELL_LINES)[number];

/** The climb to Chime, asked by the Partner in the square (like Act 2's chase offer). */
export const CHIME_CLIMB_CHOICE = {
    id: 'chime-climb-now',
    prompt: 'story.act3.climb.ask',
    options: ['go', 'later'] as const,
} as const;
export type ChimeClimbAnswer = (typeof CHIME_CLIMB_CHOICE.options)[number];

/** Nib's nickname (doc 13 §8, doc 70 §12.2): the town uses it until Act 4. */
export const NIB_NICKNAME_CHOICE = {
    id: 'nib-nickname',
    prompt: 'story.act3.nib.ask',
    options: ['keepsake', 'tag', 'hey-you'] as const,
} as const;
export type NibNickname = (typeof NIB_NICKNAME_CHOICE.options)[number];

/** The nickname itself, for `{{nib}}` (doc 70 §14 item 9). */
export function nibNameKey(nickname: NibNickname): string {
    return `story.act3.nib.name.${nickname}`;
}

/** The nameplate after A3-4a: the nickname with a small ▯ before it, so the glyph never quite leaves. */
export function nibNameplate(name: string): string {
    return `▯ ${name}`;
}

export const ACT3_SQUARE_LINES = {
    // A3-0a
    skips: {
        open: [narrator('story.act3.skips.open.1'), narrator('story.act3.skips.open.2')],
        side: [
            narrator('story.act3.skips.side.0'),
            kecleon('story.act3.skips.side.1'),
            tmshop('story.act3.skips.side.2', 'Surprised'),
            kecleon('story.act3.skips.side.3', 'Angry'),
        ],
        back: [narrator('story.act3.skips.back.1')],
        /** The brothers, without a dinner behind them. */
        alone: [kecleon('story.act3.skips.alone.1', 'Happy')],
        /** After the dinner (`kecleon-messages` carried both ways): across the square instead. */
        dinner: [tmshop('story.act3.skips.dinner.1', 'Happy'), kecleon('story.act3.skips.dinner.2')],
        persian: [persian('story.act3.skips.persian.1', 'Happy')],
    },
    // A3-0b
    refrain: {
        arrive: [
            alakazam('story.act3.refrain.1'),
            charizard('story.act3.refrain.2', 'Angry'),
            alakazam('story.act3.refrain.3'),
            partner('story.act3.refrain.4', 'Surprised'),
            alakazam('story.act3.refrain.5'),
        ],
        east: [
            alakazam('story.act3.refrain.6'),
            charizard('story.act3.refrain.7', 'Surprised'),
            tyranitar('story.act3.refrain.8'),
        ],
        map: [
            alakazam('story.act3.refrain.9'),
            charizard('story.act3.refrain.10', 'Angry'),
            alakazam('story.act3.refrain.11'),
            charizard('story.act3.refrain.12', 'Angry'),
            alakazam('story.act3.refrain.13'),
            alakazam('story.act3.refrain.14'),
        ],
        after: [narrator('story.act3.refrain.after.1')],
    },
    // A3-1a
    halfturn: {
        open: [narrator('story.act3.halfturn.open.1')],
        ferry: [lapras('story.act3.halfturn.lapras.1', 'Sad'), lapras('story.act3.halfturn.lapras.2')],
        town: [
            hoothoot('story.act3.halfturn.hoothoot.1'),
            slowpoke('story.act3.halfturn.slowpoke.1', 'Sad'),
            narrator('story.act3.halfturn.board.1'),
            partner('story.act3.halfturn.partner.1', 'Determined'),
        ],
    },
    // A3-2a
    offer: {
        open: [narrator('story.act3.offer.open.1')],
        quarrel: [
            dialga('story.act3.offer.1', 'Angry'),
            palkia('story.act3.offer.2'),
            dialga('story.act3.offer.3', 'Angry'),
            palkia('story.act3.offer.4', 'Happy'),
        ],
        lane: [
            partner('story.act3.offer.5', 'Surprised'),
            partner('story.act3.offer.6', 'Surprised'),
            palkia('story.act3.offer.7', 'Surprised'),
            dialga('story.act3.offer.8', 'Sad'),
            hero('story.act3.offer.9'),
            palkia('story.act3.offer.10'),
            dialga('story.act3.offer.11'),
        ],
        offer: [
            dialga('story.act3.offer.12'),
            partner('story.act3.offer.13', 'Determined'),
            dialga('story.act3.offer.14'),
            partner('story.act3.offer.15', 'Determined'),
            palkia('story.act3.offer.16', 'Sad'),
            dialga('story.act3.offer.17', 'Sad'),
        ],
        door: [narrator('story.act3.offer.door.1'), narrator('story.act3.offer.door.2')],
        threshold: [
            partner('story.act3.offer.18', 'Sad'),
            partner('story.act3.offer.19', 'Sad'),
            partner('story.act3.offer.20', 'Sad'),
            partner('story.act3.offer.21', 'Sad'),
        ],
        shut: [narrator('story.act3.offer.shut.1')],
        hold: [
            dialga('story.act3.offer.22', 'Sad'),
            palkia('story.act3.offer.23'),
            dialga('story.act3.offer.24'),
            palkia('story.act3.offer.25', 'Happy'),
            dialga('story.act3.offer.26'),
        ],
        close: [narrator('story.act3.offer.close.1')],
    },
    // A3-2b, told at the Skyreach waystation (`region/skyreach-long-walk-cutscene.ts`).
    // The narrator's three lines that only described what the staging now
    // shows (`open.1`, the walk up and the evening bell; `chime.0`, Chime
    // tending the bell; `hand.1`, the two chimes) are out of the table.
    longWalk: {
        open: [],
        count: [
            partner('story.act3.long-walk.1', 'Sad'),
            partner('story.act3.long-walk.2'),
            hero('story.act3.long-walk.3'),
            partner('story.act3.long-walk.4'),
        ],
        chime: [chime('story.act3.long-walk.5', 'Happy'), chime('story.act3.long-walk.6')],
        /** Ho-Oh's cracked bell (`faraway-ember` = take): the buyer only wants what is not finished. */
        ember: [chime('story.act3.long-walk.ember.1')],
        give: [partner('story.act3.long-walk.7', 'Sad'), partner('story.act3.long-walk.8')],
        hand: [chime('story.act3.long-walk.9', 'Happy'), bronzong('story.act3.long-walk.10')],
        /** At night only (Noctowl's rule from Act 2). */
        night: [noctowl('story.act3.long-walk.noctowl.1')],
    },
    // A3-3a
    emptyPost: {
        open: [narrator('story.act3.empty-post.open.1')],
        crowd: [
            pachirisu('story.act3.empty-post.1', 'Surprised'),
            magnemite('story.act3.empty-post.2'),
            zangoose('story.act3.empty-post.3', 'Worried'),
            zangoose('story.act3.empty-post.4'),
            partner('story.act3.empty-post.5', 'Worried'),
            zangoose('story.act3.empty-post.6', 'Sad'),
        ],
        nib: [narrator('story.act3.empty-post.nib.0')],
        /** Nib's first words read `rascal-report`. */
        let: [nib('story.act3.empty-post.nib.let')],
        report: [nib('story.act3.empty-post.nib.report')],
        bell: [nib('story.act3.empty-post.7'), zangoose('story.act3.empty-post.8', 'Determined')],
    },
    // A3-3b
    stash: {
        open: [narrator('story.act3.stash.open.1'), narrator('story.act3.stash.open.2')],
        labels: [
            narrator('story.act3.stash.label.1'),
            narrator('story.act3.stash.label.2'),
            narrator('story.act3.stash.label.3'),
            narrator('story.act3.stash.label.4'),
        ],
        bell: [
            sableye('story.act3.stash.1', 'Happy'),
            partner('story.act3.stash.2', 'Surprised'),
            sableye('story.act3.stash.3'),
            narrator('story.act3.stash.give.1'),
        ],
        why: [
            partner('story.act3.stash.4', 'Angry'),
            sableye('story.act3.stash.5'),
            zangoose('story.act3.stash.6', 'Sad'),
            hero('story.act3.stash.7'),
            sableye('story.act3.stash.8', 'Happy'),
            sableye('story.act3.stash.9'),
            zangoose('story.act3.stash.10', 'Happy'),
            sableye('story.act3.stash.11', 'Sad'),
            sableye('story.act3.stash.12'),
            nib('story.act3.stash.13', 'Sad'),
            sableye('story.act3.stash.14', 'Determined'),
        ],
        slips: [
            partner('story.act3.stash.15', 'Worried'),
            sableye('story.act3.stash.16'),
            partner('story.act3.stash.17', 'Angry'),
            sableye('story.act3.stash.18', 'Angry'),
            sableye('story.act3.stash.19'),
        ],
        /** `rascal-report` = report: Magnemite in the doorway. */
        report: [magnemite('story.act3.stash.report.1'), sableye('story.act3.stash.report.2', 'Angry')],
        decided: [partner('story.act3.stash.20'), sableye('story.act3.stash.21'), partner('story.act3.stash.22', 'Determined')],
    },
    // The climb offer (A3-3d's way in)
    climb: {
        go: [partner('story.act3.climb.go.1', 'Determined')],
        // R74: like the chase, the climb waits on the gate's Story tab.
        later: [partner('story.act3.climb.later.1', 'Sad'), partner('story.act3.climb.later.2')],
        /** A party in the square: the climb is solo, as Act 2's chase was. */
        company: [partner('story.act3.climb.company.1')],
    },
    // A3-4a
    nib: {
        open: [narrator('story.act3.nib.open.1'), narrator('story.act3.nib.open.2')],
        shelf: [
            sableye('story.act3.nib.1', 'Angry'),
            nameless('story.act3.nib.2'),
            sableye('story.act3.nib.3', 'Worried'),
            zangoose('story.act3.nib.4', 'Worried'),
            nameless('story.act3.nib.5', 'Worried'),
            nameless('story.act3.nib.6', 'Sad'),
            nameless('story.act3.nib.7', 'Sad'),
        ],
        sit: [narrator('story.act3.nib.sit.1')],
        /** "Hey You" only: Sableye, of the name he gave by accident. */
        heyYou: [sableye('story.act3.nib.hey-you.1', 'Happy')],
        tried: [nameless('story.act3.nib.8', 'Happy')],
        after: [narrator('story.act3.nib.after.1')],
    },
} as const satisfies Record<string, Record<string, readonly SceneLine[]>>;


/** What Act 3's square scenes need from the hub besides Act 2's context. */
export interface Act3SquareContext extends Act2SquareContext {
    setStationNpcVisible(key: string, visible: boolean): void;
    /** Put the post's keeper (Chime or Zangoose, by beat) back behind the counter. */
    restagePost(): Promise<void>;
}

const TEAM = [ACT3_SQUARE_CAST.alakazam, ACT3_SQUARE_CAST.charizard, ACT3_SQUARE_CAST.tyranitar];

/** The staged cast per scene: the scenes not listed stage no one (they are told over a painting). */
export function act3SquareAnimations(scene: 'refrain' | 'emptyPost'): CutsceneAnimationDecl {
    const cast = scene === 'refrain' ? TEAM : [ACT3_SQUARE_CAST.zangoose, ACT3_SQUARE_CAST.nib];
    return cast.map(member => ({ species: member.species, animations: CUTSCENE_WALK_ANIMATIONS }));
}

function linesFor(ctx: Act2SquareContext): (table: readonly SceneLine[]) => StoryLine[] {
    return castLines(ctx.script, ACT3_SQUARE_CAST, ctx.speciesName);
}

function pause(ctx: Act2SquareContext, ms: number): Promise<void> {
    return new Promise(resolve => ctx.scene.time.delayedCall(ms, () => resolve()));
}

/**
 * A3-0a: the light stutters three times in a minute (a scripted grade, not
 * the real clock: doc 70 §14 item 3), a shake, and for four seconds the two
 * Kecleon brothers are side by side. Under reduced motion the stutter is one
 * held dusk and there is no shake.
 */
export async function playSquareSkips(ctx: Act2SquareContext, opts: { dinner: boolean }): Promise<void> {
    const say = linesFor(ctx);
    const L = ACT3_SQUARE_LINES.skips;
    const still = ctx.reducedMotion();
    const camera = ctx.scene.cameras.main;
    try {
        if (still) {
            const held = lightScene(ctx.scene, 'dusk', { reducedMotion: true });
            await ctx.say(say(L.open));
            held.destroy();
        } else {
            for (const light of ['dusk', 'dawn', 'night'] as const) {
                const flash = lightScene(ctx.scene, light);
                await pause(ctx, 380);
                flash.destroy();
                await pause(ctx, 160);
            }
            await ctx.say(say(L.open));
            camera.shake(320, 0.004);
        }
        const shop = ctx.npcAt('shop');
        const tms = ctx.npcAt('tmshop');
        if (shop) await ctx.director.panTo(shop, still ? 0 : 500);
        if (shop) void ctx.director.emote(shop, '?', 700);
        if (tms) await ctx.director.emote(tms, '!', 700);
        await ctx.say(say(L.side));
        if (!still) camera.shake(260, 0.003);
        await ctx.say(say(L.back));
        await ctx.say(say(opts.dinner ? L.dinner : L.alone));
        await ctx.say(say(L.persian));
    } finally {
        ctx.restoreCamera();
    }
}

/**
 * A3-0b: Team Alakazam walk in by the gate, as in A2-0b, and Alakazam names
 * the Refrain. The map is rolled; at its far edge, a blank corner.
 */
export async function playRefrain(ctx: Act2SquareContext): Promise<void> {
    const { stage, director } = ctx;
    const say = linesFor(ctx);
    const L = ACT3_SQUARE_LINES.refrain;
    const gate = ctx.waypoint('gate', 0, 24);
    const leader = await stage.spawn(TEAM[0].species, gate, { facing: 'down', depth: 40 });
    const wing = await stage.spawn(TEAM[1].species, { x: gate.x - 40, y: gate.y }, { facing: 'down', depth: 40 });
    const anchor = await stage.spawn(TEAM[2].species, { x: gate.x + 40, y: gate.y }, { facing: 'down', depth: 40 });
    try {
        if (!leader) {
            ctx.playScoreCue();
            await ctx.say(say([...L.arrive, ...L.east, ...L.map, ...L.after]));
            return;
        }
        ctx.playSting();
        await director.panTo(gate, 500);
        const meet = { x: (gate.x + ctx.playerSprite.x) / 2, y: (gate.y + ctx.playerSprite.y) / 2 };
        void wing?.walkTo({ x: meet.x - 40, y: meet.y - 6 });
        void anchor?.walkTo({ x: meet.x + 40, y: meet.y - 6 });
        await leader.walkTo(meet);
        for (const actor of [leader, wing, anchor]) actor?.faceToward(ctx.playerSprite);
        await ctx.say(say(L.arrive));
        await ctx.say(say(L.east));
        // The map unrolled: a blank corner with a single question mark, and
        // the Refrain named over it, on the score's cue.
        ctx.playScoreCue();
        await director.emote(leader.sprite, '?', 900);
        await ctx.say(say(L.map));
        await Promise.all([
            leader.walkTo(gate),
            wing?.walkTo({ x: gate.x - 40, y: gate.y }) ?? Promise.resolve(),
            anchor?.walkTo({ x: gate.x + 40, y: gate.y }) ?? Promise.resolve(),
        ]);
        await Promise.all([leader, wing, anchor].map(actor => actor?.fadeTo(0, 400) ?? Promise.resolve()));
        await ctx.say(say(L.after));
    } finally {
        stage.destroyAll();
        ctx.restoreTheme();
        ctx.restoreCamera();
    }
}

/** A3-1a: Halfturn, over its painting. */
export async function playHalfturn(ctx: Act2SquareContext): Promise<void> {
    const say = linesFor(ctx);
    const L = ACT3_SQUARE_LINES.halfturn;
    const black = await overBackdrop(ctx.scene, 'halfturn', ctx.reducedMotion() ? 0 : 600);
    try {
        await ctx.say(say(L.open));
        await ctx.say(say(L.ferry));
        await ctx.say(say(L.town));
        await black.lift(ctx.reducedMotion() ? 0 : 700);
    } finally {
        black.destroy();
        ctx.restoreCamera();
    }
}

/**
 * A3-2a: the top of Temporal Tower at dusk, told over the `door-of-dusk`
 * painting with an amber glow for the door. The refusal is asked in the Partner's voice (the
 * prompt box carries the Partner's portrait, §14 item 5); the middle option
 * answers what the hero said at the well (`well-reply`), and is left out on
 * a save that never answered it. Resolves with the refusal (a box closed
 * without an answer is `door`: the Partner says nothing, which is one of the
 * three).
 */
export async function playHourBefore(ctx: Act2SquareContext, opts: { wellReply: WellReply | null }): Promise<RefusalAnswer> {
    const say = linesFor(ctx);
    const L = ACT3_SQUARE_LINES.offer;
    const still = ctx.reducedMotion();
    const black = await overBackdrop(ctx.scene, 'door-of-dusk', still ? 0 : 900);
    const dusk = 0xffb35c;
    try {
        await ctx.say(say(L.open));
        await ctx.say(say(L.quarrel));
        await ctx.say(say(L.lane));
        await ctx.say(say(L.offer));
        // The door of dusk opens; the tower plays the evening song (the score's cue, after silence).
        ctx.playScoreCue();
        void black.flare(dusk, { peak: 0.45, inMs: still ? 0 : 900, holdMs: 4000, outMs: still ? 0 : 1200 });
        await ctx.say(say(L.door));
        // A long silence: four seconds, no box (doc 70 A3-2a).
        await pause(ctx, still ? 1500 : 4000);
        await ctx.say(say(L.threshold));
        const answer = await askRefusal(ctx, opts.wellReply);
        await ctx.say(say(L.shut));
        await ctx.say(say(L.hold));
        await ctx.say(say(L.close));
        await black.lift(still ? 0 : 900);
        return answer;
    } finally {
        black.destroy();
        ctx.restoreTheme();
        ctx.restoreCamera();
    }
}

/** The refusal's choice line, in the Partner's voice. Exported for the spec. */
export function refusalLine(ctx: Pick<Act2SquareContext, 'script'>, wellReply: WellReply | null): StoryLine {
    const { script } = ctx;
    const options = REFUSAL_CHOICE.options.filter(option => option !== 'well' || wellReply !== null);
    const line = script.choice(REFUSAL_CHOICE.id, REFUSAL_CHOICE.prompt, [...options], script.cast.partner, 'Sad');
    if (!line.choice || wellReply === null) return line;
    // The well's option is labelled by what the hero said there.
    const label = script.t(`${REFUSAL_CHOICE.prompt}-opt.well-${wellReply}`);
    return {
        ...line,
        choice: {
            ...line.choice,
            options: line.choice.options.map(option => (option.key === 'well' ? { ...option, label } : option)),
        },
    };
}

async function askRefusal(ctx: Act2SquareContext, wellReply: WellReply | null): Promise<RefusalAnswer> {
    const result = await ctx.say([refusalLine(ctx, wellReply)]);
    const picked = result[REFUSAL_CHOICE.id];
    return picked === 'trade' || picked === 'well' ? picked : 'door';
}

/**
 * A3-3a: the morning after the Long Walk. Chime is not at the post; Zangoose
 * is, and Nib drifts down from the roof. The post changes hands here
 * (`restagePost`), per client.
 */
export async function playEmptyPost(ctx: Act3SquareContext, opts: { rascalReport: 'report' | 'let' | null }): Promise<void> {
    const { stage, director } = ctx;
    const say = linesFor(ctx);
    const L = ACT3_SQUARE_LINES.emptyPost;
    const post = ctx.npcAt(CHIME_POST_STATION);
    const actors: (StageActor | null)[] = [];
    try {
        ctx.setStationNpcVisible(CHIME_POST_STATION, false);
        if (post) await director.panTo(post, ctx.reducedMotion() ? 0 : 600);
        await ctx.say(say(L.open));
        const keeper = post
            ? await stage.spawn(ACT3_SQUARE_CAST.zangoose.species, post, { facing: 'down', depth: 40, footing: 'post' })
            : null;
        actors.push(keeper);
        await ctx.say(say(L.crowd));
        const small = post
            ? // A Shuppet off the roof: through it, not round (`StageFooting`).
              await stage.spawn(ACT3_SQUARE_CAST.nib.species, { x: post.x + 24, y: post.y - 40 }, { facing: 'down', depth: 41, footing: 'air' })
            : null;
        actors.push(small);
        await ctx.say(say(L.nib));
        if (small && post) await small.walkTo({ x: post.x + 24, y: post.y + 6 });
        small?.faceToward(ctx.playerSprite);
        // `let` when the save never answered: Nib came anyway.
        await ctx.say(say(opts.rascalReport === 'report' ? L.report : L.let));
        await ctx.say(say(L.bell));
        if (keeper) await director.emote(keeper.sprite, '!', 600);
    } finally {
        stage.destroyAll();
        await ctx.restagePost();
        ctx.setStationNpcVisible(CHIME_POST_STATION, true);
        ctx.restoreTheme();
        ctx.restoreCamera();
    }
}

/**
 * A3-3b's marks on the hideout painting (painting px), block by block.
 *
 * The painting is shelves floor to ceiling, and its boards show only under
 * the story box. So whoever stands, stands in front of the shelves with
 * their feet on the box's top edge (`STASH_FRONT_Y` is where a body's middle
 * sits for that), and Nib and Magnemite float. Everything keeps between
 * x 40 and 280, inside the frame of a narrower screen as well.
 *
 * - `open`: the gang in the middle, Nib leading the pair in from the light.
 * - `labels`: Sableye and Zangoose at the left-hand shelves, under the tags
 *   Nib wrote; Nib floats up by them.
 * - `bell`: Nib drifts to the bell on the middle shelf, Sableye beside it.
 * - `give`: Sableye takes it over to the Partner.
 * - `why`: the gang back in the middle; the pair steps closer.
 */
export const STASH_FRONT_Y = 124;
export const STASH_STAGING = {
    open: {
        zangoose: { x: 104, y: STASH_FRONT_Y },
        sableye: { x: 130, y: STASH_FRONT_Y },
        nib: { x: 214, y: 94 },
        partner: { x: 242, y: STASH_FRONT_Y },
        hero: { x: 266, y: STASH_FRONT_Y },
    },
    labels: {
        sableye: { x: 70, y: STASH_FRONT_Y },
        zangoose: { x: 96, y: STASH_FRONT_Y },
        nib: { x: 48, y: 98 },
    },
    bell: {
        nib: { x: 163, y: 104 },
        sableye: { x: 184, y: STASH_FRONT_Y },
    },
    give: {
        sableye: { x: 222, y: STASH_FRONT_Y },
    },
    why: {
        zangoose: { x: 104, y: STASH_FRONT_Y },
        sableye: { x: 130, y: STASH_FRONT_Y },
        nib: { x: 116, y: 96 },
        partner: { x: 176, y: STASH_FRONT_Y },
        hero: { x: 202, y: STASH_FRONT_Y },
    },
    /** `rascal-report` = report: Magnemite floating in the light from the door. */
    magnemite: { x: 270, y: 92 },
} as const satisfies Record<string, Record<string, BackdropPoint> | BackdropPoint>;

/**
 * The Partner's hand bell (A1-6's art, `VIGNETTE_BELL_ART`): it stands on the
 * middle shelf's board until Sableye takes it down. Drawn by its foot, so
 * these are where its base rests. Held, it is in front of the holder's
 * paws, on the side they face.
 */
export const STASH_BELL = {
    shelf: { x: 163, y: 130 },
    held: (holder: BackdropPoint, facing: 'left' | 'right'): BackdropPoint => ({
        x: holder.x + (facing === 'left' ? -8 : 8),
        y: STASH_FRONT_Y + 6,
    }),
} as const;

/** How fast the cast crosses the painting between blocks (painting px a second). */
const STASH_PACE_PX_PER_SEC = 60;

/** Who A3-3b puts on the painting besides the player's pair. */
const STASH_GANG = [ACT3_SQUARE_CAST.sableye, ACT3_SQUARE_CAST.zangoose, ACT3_SQUARE_CAST.nib, ACT3_SQUARE_CAST.magnemite];

/** What A3-3b loads before it plays (the hub passes it to `playAct2Square`): idle, and the walk between marks. */
export function stashAnimations(script: StoryScript): CutsceneAnimationDecl {
    return [...STASH_GANG.map(member => member.species), script.cast.hero.species, script.cast.partner.species].map(species => ({
        species,
        animations: CUTSCENE_WALK_ANIMATIONS,
    }));
}

/**
 * A3-3b: Team Rascal's hideout behind the old mill, over its painting, with
 * the gang, the pair and the Partner's bell on it (`STASH_STAGING`). Under
 * reduced motion everyone is placed at once and changes marks without a
 * walk. A sprite that will not load in time is left out; the lines still play.
 */
export async function playStash(ctx: Act2SquareContext, opts: { rascalReport: 'report' | 'let' | null }): Promise<void> {
    const say = linesFor(ctx);
    const L = ACT3_SQUARE_LINES.stash;
    const S = STASH_STAGING;
    const still = ctx.reducedMotion();
    const black = await overBackdrop(ctx.scene, 'hideout', still ? 0 : 600);
    const cast: StageActor[] = [];
    const at = new Map<StageActor, BackdropPoint>();
    const stand = (species: string, point: BackdropPoint, facing: Direction8, variant?: SpriteVariant) =>
        stageInPainting(ctx, black, { species, facing, at: point, variant }, still ? 0 : 500).then(actor => {
            if (actor) {
                cast.push(actor);
                at.set(actor, point);
            }
            return actor;
        });
    /** To another mark on the painting: a walk there, then facing `facing`; at once under reduced motion. */
    const move = async (actor: StageActor | null, to: BackdropPoint, facing: Direction8): Promise<void> => {
        const from = actor ? at.get(actor) : undefined;
        if (!actor || !from) return;
        at.set(actor, to);
        const distance = Math.hypot(to.x - from.x, to.y - from.y);
        if (!still && distance > 0) actor.driver.playWalk(stageDirection(to.x - from.x, to.y - from.y));
        await black.moveTo(actor.sprite, to, still ? 0 : Math.max(400, (distance / STASH_PACE_PX_PER_SEC) * 1000));
        actor.face(facing);
    };
    try {
        const { hero: heroMember, partner: partnerMember } = ctx.script.cast;
        const [sableye, zangoose, nib, partner, hero, bellArt] = await Promise.all([
            stand(ACT3_SQUARE_CAST.sableye.species, S.open.sableye, 'right'),
            stand(ACT3_SQUARE_CAST.zangoose.species, S.open.zangoose, 'right'),
            stand(ACT3_SQUARE_CAST.nib.species, S.open.nib, 'left'),
            stand(partnerMember.species, S.open.partner, 'left', spriteVariantFor(partnerMember)),
            stand(heroMember.species, S.open.hero, 'left', spriteVariantFor(heroMember)),
            black.hasBackdrop ? loadVignetteBell(ctx.scene) : Promise.resolve(false),
        ]);
        // The bell on its shelf, from the start: one more labelled thing among the rest.
        const bell = bellArt ? ctx.scene.add.image(0, 0, VIGNETTE_BELL_ART.key).setOrigin(0.5, 1) : null;
        const bellPlaced = bell ? await black.place(bell, STASH_BELL.shelf, { inMs: still ? 0 : 500, depth: 0.05 }) : false;
        const moveBell = (to: BackdropPoint) => (bell && bellPlaced ? black.moveTo(bell, to, still ? 0 : 500) : Promise.resolve());
        await ctx.say(say(L.open));
        // The gang shows the labels; Nib floats up by its own handwriting.
        await Promise.all([move(sableye, S.labels.sableye, 'up'), move(zangoose, S.labels.zangoose, 'up'), move(nib, S.labels.nib, 'down')]);
        await ctx.say(say(L.labels));
        // Nib drifts to the bell, Sableye beside it; Zangoose back to the middle.
        await Promise.all([move(nib, S.bell.nib, 'down'), move(sableye, S.bell.sableye, 'left'), move(zangoose, S.why.zangoose, 'right')]);
        await ctx.say(say(L.bell.slice(0, 2)));
        // In Sableye's paws "a moment too long", then over to the Partner.
        await moveBell(STASH_BELL.held(S.bell.sableye, 'left'));
        await ctx.say(say(L.bell.slice(2, 3)));
        await move(sableye, S.give.sableye, 'right');
        await moveBell(STASH_BELL.held(S.open.partner, 'left'));
        await ctx.say(say(L.bell.slice(3)));
        // "You stole it": the pair steps closer; the gang stands together.
        await Promise.all([
            move(sableye, S.why.sableye, 'right'),
            move(nib, S.why.nib, 'right'),
            move(partner, S.why.partner, 'left'),
            move(hero, S.why.hero, 'left'),
            moveBell(STASH_BELL.held(S.why.partner, 'left')),
        ]);
        await ctx.say(say(L.why));
        await ctx.say(say(L.slips));
        if (opts.rascalReport === 'report') {
            await stand(ACT3_SQUARE_CAST.magnemite.species, S.magnemite, 'left');
            await ctx.say(say(L.report));
        }
        await ctx.say(say(L.decided));
        await black.lift(still ? 0 : 700);
    } finally {
        black.destroy();
        for (const actor of cast) ctx.stage.remove(actor);
        ctx.restoreCamera();
    }
}

/**
 * The climb offer: go up to Chime tonight, or later (asked again on the next
 * square entry). The Partner asks it beside the walker (`playSquareReask`),
 * and the way out is the north road. In a party the climb is solo, so the
 * Partner says that instead and nothing is asked.
 */
export async function playChimeClimbOffer(ctx: Act2SquareContext, opts: { company?: boolean } = {}): Promise<ChimeClimbAnswer> {
    const say = linesFor(ctx);
    const { script } = ctx;
    const L = ACT3_SQUARE_LINES.climb;
    const ask = async (): Promise<ChimeClimbAnswer> => {
        const result = await ctx.say([
            script.choice(CHIME_CLIMB_CHOICE.id, CHIME_CLIMB_CHOICE.prompt, [...CHIME_CLIMB_CHOICE.options], script.cast.partner, 'Determined'),
        ]);
        // Closed without an answer is a "later": the climb never starts on nobody's say-so.
        return result[CHIME_CLIMB_CHOICE.id] === 'go' ? 'go' : 'later';
    };
    return playSquareReask(ctx, {
        ask,
        lines: { go: say(L.go), later: say(L.later), company: say(L.company) },
        // Up the north road; straight up from the walker on a map without one.
        leaveToward: ctx.roadAt?.('north') ?? { x: ctx.playerSprite.x, y: ctx.playerSprite.y - 200 },
        company: opts.company ?? false,
    });
}

/**
 * A3-4a: the morning after Chime, at the mill, over the hideout painting and
 * graypatch grey. One comedy beat, then none (doc 13 §12 rule 7).
 * No music. Resolves with the nickname (`keepsake` when the box closed
 * without one: the warm one).
 */
export async function playNib(ctx: Act2SquareContext): Promise<NibNickname> {
    const say = linesFor(ctx);
    const L = ACT3_SQUARE_LINES.nib;
    const still = ctx.reducedMotion();
    const black = await overBackdrop(ctx.scene, 'hideout', still ? 0 : 600);
    try {
        await ctx.say(say(L.open));
        void black.flare(0x9a9a9a, { peak: 0.35, inMs: still ? 0 : 600, holdMs: 1200, outMs: still ? 0 : 900 });
        await ctx.say(say(L.shelf));
        await ctx.say(say(L.sit));
        const sableye = ACT3_SQUARE_CAST.sableye;
        const result = await ctx.say([
            ctx.script.choice(
                NIB_NICKNAME_CHOICE.id,
                NIB_NICKNAME_CHOICE.prompt,
                [...NIB_NICKNAME_CHOICE.options],
                { species: sableye.species, dexNo: sableye.dexNo, name: ctx.speciesName(sableye.species) },
                'Happy',
            ),
        ]);
        const picked = result[NIB_NICKNAME_CHOICE.id];
        const nickname: NibNickname = picked === 'tag' || picked === 'hey-you' ? picked : 'keepsake';
        if (nickname === 'hey-you') await ctx.say(say(L.heyYou));
        // ▯▯▯ tries it on: `{{nib}}` is the nickname from here.
        const named = castLines(ctx.script.with({ nib: ctx.script.t(nibNameKey(nickname)) }), ACT3_SQUARE_CAST, ctx.speciesName);
        await ctx.say(named(L.tried));
        await ctx.say(say(L.after));
        await black.lift(still ? 0 : 700);
        return nickname;
    } finally {
        black.destroy();
        ctx.restoreTheme();
        ctx.restoreCamera();
    }
}
