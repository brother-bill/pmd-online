import type { ActCompleteData } from '../../../../shared/components/dialog/act-complete-dialog/act-complete-dialog.component';
import type { StoryLine } from '../../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import { BOSS_ENDING_BGM } from '../../../../shared/config/music-registry';
import { castLines, lightScene, overBlack, sceneLine, type HeldBlack, type SceneCastMember, type SceneLine } from '../../../../core/scenes/base/story-staging';
import { overBackdrop, placeStoryProp, type StoryBackdrop } from '../../../../core/scenes/base/story-backdrops';
import type { StagePoint } from '../../../../shared/lib/dungeon/cutscene/cutscene-stage';
import type { Act2SquareContext } from './act2-square-cutscenes';
import type { Act3SquareContext } from './act3-square-cutscenes';
import { BELL_RING_SFX, type THIRD_VOW_OPTIONS } from '../../../../core/scenes/dungeon/keeper-scenes.act4';

/**
 * Act 4's square scenes, Movements 0 to 2 (doc 71 §3 to §5):
 *
 * - A4-0a "Two seats": Tyranitar on the crossroads stone, Starly, the map's
 *   margin note. Told in the square with portraits: the stone has no
 *   staged Tyranitar yet, and the guest ally (doc 71 §15 item 5) is not
 *   built, so the scene ends as doc 71 §3 trims it (Tyranitar stays on the
 *   stone) after the map, without "Come with us".
 * - A4-1a "Harrowfield": over black (no Harrowfield map, §15 item 2). The
 *   shrine carrot is the beat having played.
 * - A4-1c "Hold it for me": that night, under a night grade, to "At the End
 *   of the Day" (§12).
 * - A4-2a "Lastlight": over black (no Lastlight map, §15 item 2).
 * - Kirlia and the three masks, after the third Path: over Lastlight's
 *   painting, the masks laid on the road (black without it).
 *
 * Part 2 (doc 71 §7, §9, §10):
 * - A4-4b "The walk to the gate": the town, a line each, on the game day
 *   after the festival; Ho-Oh's cracked bell on the well (`faraway-ember`).
 * - A4-6b "Three seats": the hill at dusk, over its painting (no hill set), with
 *   `alakazam-charter`'s extra exchange.
 * - A4-6c "The Return": the well's voices at dusk, the bell before the
 *   sprite, the hill over its painting with the tail flame, Vow 3's echo; then
 *   the act card (`ACT4_COMPLETE_CARD`).
 * - The epilogue (A4-7a to A4-7d): Nib's name (over the guild hall
 *   painting), the post (`chime-post`), Evensong (over black, the fallback the
 *   doc names), and Ho-Oh at the well at dusk.
 *
 * Every line is a key in `ACT4_SQUARE_LINES` (the story browser's Script
 * tab imports it). The context is Act 2's (`Act2SquareContext`).
 */

export const ACT4_SQUARE_CAST = {
    tyranitar: { species: 'Tyranitar', dexNo: 248 },
    starly: { species: 'Starly', dexNo: 396 },
    miltank: { species: 'Miltank', dexNo: 241 },
    skwovet: { species: 'Skwovet', dexNo: 819 },
    applin: { species: 'Applin', dexNo: 840 },
    kirlia: { species: 'Kirlia', dexNo: 281 },
    spiritomb: { species: 'Spiritomb', dexNo: 442 },
    lampent: { species: 'Lampent', dexNo: 608 },
    // Part 2: the town (the walk, the festival's people), the hill, the epilogue.
    alakazam: { species: 'Alakazam', dexNo: 65 },
    whiscash: { species: 'Whiscash', dexNo: 340 },
    kangaskhan: { species: 'Kangaskhan', dexNo: 115 },
    chansey: { species: 'Chansey', dexNo: 113 },
    persian: { species: 'Persian', dexNo: 53 },
    magnemite: { species: 'Magnemite', dexNo: 81 },
    kecleon: { species: 'Kecleon', dexNo: 352 },
    tmshop: { species: 'Kecleon', dexNo: 352 },
    munchlax: { species: 'Munchlax', dexNo: 446 },
    pelipper: { species: 'Pelipper', dexNo: 279 },
    manaphy: { species: 'Manaphy', dexNo: 490 },
    wobbuffet: { species: 'Wobbuffet', dexNo: 202 },
    sentret: { species: 'Sentret', dexNo: 161 },
    smeargle: { species: 'Smeargle', dexNo: 235 },
    ampharos: { species: 'Ampharos', dexNo: 181 },
    nib: { species: 'Shuppet', dexNo: 353, name: 'Nib' },
    sableye: { species: 'Sableye', dexNo: 302 },
    zangoose: { species: 'Zangoose', dexNo: 335 },
    chime: { species: 'Chimecho', dexNo: 358, name: 'Chime' },
    slurpuff: { species: 'Slurpuff', dexNo: 685 },
    // Someone small (doc 71 §17 Q1): a Togepi then, a Togekiss now.
    togekiss: { species: 'Togekiss', dexNo: 468, name: 'Someone small' },
    hooh: { species: 'Ho-Oh', dexNo: 250 },
} as const satisfies Record<string, SceneCastMember>;

export const ACT4_SQUARE_DEX_NOS = [...new Set(Object.values(ACT4_SQUARE_CAST).map(member => member.dexNo))];

const tyranitar = sceneLine('tyranitar');
const starly = sceneLine('starly');
const miltank = sceneLine('miltank');
const skwovet = sceneLine('skwovet');
const applin = sceneLine('applin');
const kirlia = sceneLine('kirlia');
const spiritomb = sceneLine('spiritomb');
const lampent = sceneLine('lampent');
const partner = sceneLine('partner');
const hero = sceneLine('hero');
const narrator = sceneLine('narrator');
const alakazam = sceneLine('alakazam');
const whiscash = sceneLine('whiscash');
const ampharos = sceneLine('ampharos');
const nib = sceneLine('nib');
const sableye = sceneLine('sableye');
const zangoose = sceneLine('zangoose');
const chime = sceneLine('chime');
const slurpuff = sceneLine('slurpuff');
const togekiss = sceneLine('togekiss');
const persian = sceneLine('persian');
const hooh = sceneLine('hooh');

export const ACT4_SQUARE_LINES = {
    // A4-0a
    twoSeats: {
        open: [narrator('story.act4.two-seats.open.1')],
        starly: [starly('story.act4.two-seats.1', 'Happy'), tyranitar('story.act4.two-seats.2'), narrator('story.act4.two-seats.3')],
        map: [
            partner('story.act4.two-seats.4'),
            tyranitar('story.act4.two-seats.5'),
            tyranitar('story.act4.two-seats.6'),
            hero('story.act4.two-seats.7'),
            tyranitar('story.act4.two-seats.8'),
        ],
        margin: [narrator('story.act4.two-seats.9'), partner('story.act4.two-seats.10', 'Sad'), tyranitar('story.act4.two-seats.11')],
        road: [narrator('story.act4.two-seats.road.1')],
    },
    // A4-1a
    harrowfield: {
        open: [narrator('story.act4.harrowfield.open.1')],
        carrot: [
            miltank('story.act4.harrowfield.1'),
            miltank('story.act4.harrowfield.2', 'Happy'),
            narrator('story.act4.harrowfield.3'),
        ],
        village: [
            skwovet('story.act4.harrowfield.4', 'Worried'),
            skwovet('story.act4.harrowfield.5'),
            narrator('story.act4.harrowfield.6'),
            partner('story.act4.harrowfield.7', 'Happy'),
            applin('story.act4.harrowfield.8'),
            applin('story.act4.harrowfield.9'),
        ],
    },
    // A4-1c
    holdIt: {
        open: [narrator('story.act4.hold-it.open.1')],
        talk: [
            partner('story.act4.hold-it.1'),
            hero('story.act4.hold-it.2'),
            partner('story.act4.hold-it.3', 'Sad'),
            hero('story.act4.hold-it.4'),
            hero('story.act4.hold-it.5'),
            partner('story.act4.hold-it.6', 'Teary-Eyed'),
            partner('story.act4.hold-it.7', 'Happy'),
            partner('story.act4.hold-it.8'),
        ],
    },
    // A4-2a
    lastlight: {
        open: [narrator('story.act4.lastlight.open.1'), narrator('story.act4.lastlight.letter.1')],
        lamp: [
            lampent('story.act4.lastlight.1', 'Worried'),
            narrator('story.act4.lastlight.2'),
            kirlia('story.act4.lastlight.3', 'Worried'),
            spiritomb('story.act4.lastlight.4', 'Joyous'),
        ],
        board: [
            kirlia('story.act4.lastlight.5'),
            kirlia('story.act4.lastlight.6', 'Worried'),
            kirlia('story.act4.lastlight.7', 'Sad'),
        ],
    },
    // After the third Path (doc 71 §5): Kirlia and the masks.
    masks: {
        open: [narrator('story.act4.masks.open.1')],
        talk: [kirlia('story.act4.masks.1', 'Sad'), kirlia('story.act4.masks.2')],
    },
    // A4-4b
    walk: {
        open: [narrator('story.act4.walk.open.1'), narrator('story.act4.walk.open.2')],
        well: [whiscash('story.act4.walk.whiscash.1', 'Happy'), narrator('story.act4.walk.well.1')],
        ember: [narrator('story.act4.walk.ember.0'), partner('story.act4.walk.ember.1', 'Sad')],
        town: [
            sceneLine('kangaskhan')('story.act4.walk.kangaskhan.1'),
            sceneLine('chansey')('story.act4.walk.chansey.1', 'Happy'),
            persian('story.act4.walk.persian.1'),
            sceneLine('magnemite')('story.act4.walk.magnemite.1'),
            sceneLine('kecleon')('story.act4.walk.kecleon.1'),
            sceneLine('tmshop')('story.act4.walk.tmshop.1'),
            sceneLine('munchlax')('story.act4.walk.munchlax.1', 'Determined'),
            sceneLine('pelipper')('story.act4.walk.pelipper.1'),
            sceneLine('manaphy')('story.act4.walk.manaphy.1', 'Determined'),
            sceneLine('wobbuffet')('story.act4.walk.wobbuffet.1'),
            sceneLine('sentret')('story.act4.walk.sentret.1', 'Happy'),
            sceneLine('smeargle')('story.act4.walk.smeargle.1', 'Happy'),
        ],
        gate: [narrator('story.act4.walk.gate.1')],
    },
    // A4-6b
    threeSeats: {
        open: [narrator('story.act4.three-seats.open.1'), narrator('story.act4.three-seats.open.2')],
        talk: [
            alakazam('story.act4.three-seats.1'),
            tyranitar('story.act4.three-seats.2'),
            narrator('story.act4.three-seats.3'),
            tyranitar('story.act4.three-seats.4'),
            alakazam('story.act4.three-seats.5'),
        ],
        pay: [alakazam('story.act4.three-seats.pay.1'), tyranitar('story.act4.three-seats.pay.2')],
        close: [narrator('story.act4.three-seats.close.1')],
    },
    // A4-6c
    return: {
        open: [narrator('story.act4.return.open.1'), narrator('story.act4.return.open.2')],
        voices: [
            narrator('story.act4.return.voice.1'),
            narrator('story.act4.return.voice.2'),
            narrator('story.act4.return.voice.3'),
            narrator('story.act4.return.voice.4'),
            narrator('story.act4.return.voice.5'),
            narrator('story.act4.return.voice.6'),
            narrator('story.act4.return.voice.7'),
            narrator('story.act4.return.voice.8'),
            narrator('story.act4.return.voice.9'),
            narrator('story.act4.return.voice.10'),
        ],
        raikouRunning: [narrator('story.act4.return.voice.raikou.running')],
        raikouWaiting: [narrator('story.act4.return.voice.raikou.waiting')],
        voicesEnd: [
            narrator('story.act4.return.voice.11'),
            narrator('story.act4.return.voice.12'),
            narrator('story.act4.return.voice.13'),
            narrator('story.act4.return.lighthouse.1'),
        ],
        narration: [
            narrator('story.act4.return.narration.1'),
            narrator('story.act4.return.narration.2'),
            narrator('story.act4.return.narration.3'),
        ],
        bell: [narrator('story.act4.return.bell.1')],
        hill: [narrator('story.act4.return.hill.1'), narrator('story.act4.return.hill.2')],
        remember: [partner('story.act4.return.vow.remember', 'Happy')],
        thanks: [partner('story.act4.return.vow.thanks', 'Happy')],
        count: [partner('story.act4.return.vow.count', 'Joyous')],
        dance: [partner('story.act4.return.dance.1', 'Happy'), narrator('story.act4.return.dance.2')],
    },
    // A4-7a
    names: {
        open: [narrator('story.act4.names.open.1')],
        call: [ampharos('story.act4.names.1'), narrator('story.act4.names.2'), narrator('story.act4.names.3')],
        nib: [nib('story.act4.names.4', 'Surprised')],
        nickname: [nib('story.act4.names.5', 'Happy')],
        gang: [sableye('story.act4.names.6', 'Happy'), zangoose('story.act4.names.7')],
    },
    // A4-7b
    post: {
        open: [narrator('story.act4.post.open.1')],
        bell: [chime('story.act4.post.1', 'Surprised'), chime('story.act4.post.2', 'Happy')],
        forgive: [partner('story.act4.post.forgive.1', 'Sad'), narrator('story.act4.post.forgive.2')],
        blame: [partner('story.act4.post.blame.1'), narrator('story.act4.post.blame.2'), partner('story.act4.post.blame.3')],
        silent: [narrator('story.act4.post.silent.1'), partner('story.act4.post.silent.2')],
        ask: [chime('story.act4.post.3', 'Worried')],
        handover: [zangoose('story.act4.post.4'), narrator('story.act4.post.5'), zangoose('story.act4.post.6', 'Happy')],
        count: [chime('story.act4.post.7', 'Joyous'), narrator('story.act4.post.close.1')],
    },
    // A4-7c
    evensong: {
        open: [narrator('story.act4.evensong.open.1')],
        lane: [narrator('story.act4.evensong.lane.1'), slurpuff('story.act4.evensong.slurpuff.1', 'Happy'), narrator('story.act4.evensong.lane.2')],
        lamps: [persian('story.act4.evensong.persian.1')],
        step: [
            narrator('story.act4.evensong.step.0'),
            togekiss('story.act4.evensong.step.1'),
            partner('story.act4.evensong.step.2', 'Crying'),
            togekiss('story.act4.evensong.step.3', 'Happy'),
            partner('story.act4.evensong.step.4', 'Crying'),
            togekiss('story.act4.evensong.step.5'),
            togekiss('story.act4.evensong.step.6', 'Surprised'),
            partner('story.act4.evensong.step.7', 'Teary-Eyed'),
            togekiss('story.act4.evensong.step.8', 'Happy'),
        ],
        tower: [narrator('story.act4.evensong.tower.1')],
        name: [partner('story.act4.evensong.lantern.name', 'Happy')],
        song: [partner('story.act4.evensong.lantern.song', 'Happy')],
        fit: [partner('story.act4.evensong.lantern.fit', 'Happy')],
        river: [
            narrator('story.act4.evensong.river.1'),
            whiscash('story.act4.evensong.whiscash.1'),
            whiscash('story.act4.evensong.whiscash.2', 'Sad'),
        ],
    },
    // A4-7d
    well: {
        open: [narrator('story.act4.well.open.1')],
        hooh: [hooh('story.act4.well.1')],
        close: [narrator('story.act4.well.close.1')],
    },
} as const satisfies Record<string, Record<string, readonly SceneLine[]>>;

/** Part 2's square context: Act 3's, and the music and the one sound the ending cues. */
export interface Act4SquareContext extends Act3SquareContext {
    /** Crossfade to a track (`music-registry.ts` path). */
    playMusic(track: string): void;
    /** One sound (any `sound/battle` key): the bell. */
    playSfx(key: string): void;
}

/** What the post asks (A4-7b, doc 71 §13.2): a tone choice; only Zangoose's line follows. */
export const CHIME_POST_CHOICE = {
    id: 'chime-post',
    prompt: 'story.act4.post.ask',
    options: ['yours', 'zangoose', 'point'] as const,
} as const;

/** Act 4's card (doc 71 A4-6c), opened by the square after the Return: the end of the first campaign. */
export const ACT4_COMPLETE_CARD: ActCompleteData = {
    titleKey: 'story.campaign.act4.card.title',
    momentKeys: ['story.campaign.act4.card.moment.1', 'story.campaign.act4.card.moment.2', 'story.campaign.act4.card.moment.3'],
    nextKey: 'story.campaign.act4.card.next',
};

function linesFor(ctx: Act2SquareContext): (table: readonly SceneLine[]) => StoryLine[] {
    return castLines(ctx.script, ACT4_SQUARE_CAST, ctx.speciesName);
}

/**
 * Tell a scene over black, as Act 3 tells Halfturn: the lines, then the black
 * lifts. With `backdrop`, the place's painting shows in the black when it has
 * loaded (`story-backdrops.ts`); plain black otherwise.
 */
async function toldOverBlack(
    ctx: Act2SquareContext,
    blocks: readonly (readonly SceneLine[])[],
    backdrop?: StoryBackdrop,
    dress?: (held: HeldBlack, block: number) => void,
): Promise<void> {
    const say = linesFor(ctx);
    const still = ctx.reducedMotion();
    const inMs = still ? 0 : 600;
    const black = backdrop ? await overBackdrop(ctx.scene, backdrop, inMs) : await overBlack(ctx.scene, inMs);
    try {
        for (const [i, block] of blocks.entries()) {
            // Props laid on the painting as a block opens (fire and forget: a slow prop never holds a line).
            dress?.(black, i);
            await ctx.say(say(block));
        }
        await black.lift(still ? 0 : 700);
    } finally {
        black.destroy();
        ctx.restoreCamera();
    }
}

/** A4-0a: Tyranitar on the stone, the map, the margin note, the road on the Gate. */
export async function playTwoSeats(ctx: Act2SquareContext): Promise<void> {
    const say = linesFor(ctx);
    const L = ACT4_SQUARE_LINES.twoSeats;
    try {
        await ctx.say(say(L.open));
        await ctx.say(say(L.starly));
        await ctx.say(say(L.map));
        await ctx.say(say(L.margin));
        await ctx.say(say(L.road));
    } finally {
        ctx.restoreCamera();
    }
}

/** A4-1a: Harrowfield, over its backdrop (black without it); the shrine carrot. */
export function playHarrowfield(ctx: Act2SquareContext): Promise<void> {
    const L = ACT4_SQUARE_LINES.harrowfield;
    return toldOverBlack(ctx, [L.open, L.carrot, L.village], 'harrowfield');
}

/** A4-1c: "Hold it for me", that night. */
export async function playHoldIt(ctx: Act2SquareContext): Promise<void> {
    const say = linesFor(ctx);
    const L = ACT4_SQUARE_LINES.holdIt;
    const light = lightScene(ctx.scene, 'night', { reducedMotion: ctx.reducedMotion() });
    ctx.playNightTheme();
    try {
        await ctx.say(say(L.open));
        await ctx.say(say(L.talk));
    } finally {
        light.destroy();
        ctx.restoreTheme();
        ctx.restoreCamera();
    }
}

/** A4-2a: Lastlight, over its backdrop (black without it); Kirlia's board. */
export function playLastlight(ctx: Act2SquareContext): Promise<void> {
    const L = ACT4_SQUARE_LINES.lastlight;
    return toldOverBlack(ctx, [L.open, L.lamp, L.board], 'lastlight');
}

/** Where the three masks lie before Kirlia's board on Lastlight's road (painting px): stone-grey, blue, red, as the line names them. */
export const MASKS_ON_THE_ROAD = [
    // Clear of the story box, which covers the painting's bottom fifth.
    { prop: 'maskCornerstone', at: { x: 52, y: 126 } },
    { prop: 'maskWellspring', at: { x: 76, y: 128 } },
    { prop: 'maskHearthflame', at: { x: 100, y: 126 } },
] as const;

/** Kirlia's board on Lastlight's road (painting px), behind the masks. */
export const LASTLIGHT_BOARD_AT = { x: 76, y: 98 } as const;

/** After the third Path: Kirlia and the three masks, over Lastlight (black without it), the masks laid on the road. */
export function playMasks(ctx: Act2SquareContext): Promise<void> {
    const L = ACT4_SQUARE_LINES.masks;
    return toldOverBlack(ctx, [L.open, L.talk], 'lastlight', (held, block) => {
        if (block !== 0) return;
        void placeStoryProp(ctx.scene, held, 'lastlightBoard', LASTLIGHT_BOARD_AT, { inMs: 300 });
        for (const [i, mask] of MASKS_ON_THE_ROAD.entries()) {
            void placeStoryProp(ctx.scene, held, mask.prop, mask.at, { scale: 0.8, inMs: 400 + i * 350 });
        }
    });
}

// ─── Part 2 (doc 71 §7, §9, §10) ───

/** A4-4b: the town walks the team to the gate, past the Old Well (`faraway-ember`). */
export async function playWalk(ctx: Act2SquareContext, opts: { tookEmber: boolean }): Promise<void> {
    const say = linesFor(ctx);
    const L = ACT4_SQUARE_LINES.walk;
    try {
        await ctx.say(say(L.open));
        await ctx.say(say(L.well));
        if (opts.tookEmber) await ctx.say(say(L.ember));
        await ctx.say(say(L.town));
        await ctx.say(say(L.gate));
    } finally {
        ctx.restoreCamera();
    }
}

/** A4-6b, mid-credits: the hill at dusk, over its painting (black without it); `alakazam-charter`. */
export function playThreeSeats(ctx: Act2SquareContext, opts: { paidCharter: boolean }): Promise<void> {
    const L = ACT4_SQUARE_LINES.threeSeats;
    return toldOverBlack(ctx, [L.open, L.talk, ...(opts.paidCharter ? [L.pay] : []), L.close], 'hill-dusk');
}

/** The Vow 3 answer the hill echoes, or null for a save that never answered. */
export type ThirdVow = (typeof THIRD_VOW_OPTIONS)[number];

/**
 * A4-6c, the act's last scene: the well's voices at dusk, the bell from the
 * hill path, then the hill (over black, a tail flame on the ridge as a
 * flare), Vow 3's echo and the little dance. The rising subtitles are
 * story boxes (doc 71 §15 item 13: several on screen at once is not built).
 */
export async function playReturn(
    ctx: Act4SquareContext,
    opts: { vow: ThirdVow | null; raikouWaiting: boolean },
): Promise<void> {
    const say = linesFor(ctx);
    const L = ACT4_SQUARE_LINES.return;
    const still = ctx.reducedMotion();
    const light = lightScene(ctx.scene, 'dusk', { reducedMotion: still });
    let black: Awaited<ReturnType<typeof overBlack>> | null = null;
    try {
        await ctx.say(say(L.open));
        await ctx.say(say([...L.voices, ...(opts.raikouWaiting ? L.raikouWaiting : L.raikouRunning), ...L.voicesEnd]));
        await ctx.say(say(L.narration));
        // The bell is heard before the sprite (doc 13 §9).
        ctx.playSfx(BELL_RING_SFX);
        ctx.playMusic(BOSS_ENDING_BGM.wishForPeace);
        await ctx.say(say(L.bell));
        black = await overBackdrop(ctx.scene, 'hill-dusk', still ? 0 : 700);
        await ctx.say(say(L.hill));
        // Charizard's tail flame, far off on the ridge: once, and gone.
        if (!still) await black.flare(0xff8a3d, { peak: 0.35, inMs: 600, holdMs: 500, outMs: 1100 });
        if (opts.vow) await ctx.say(say(L[opts.vow]));
        await ctx.say(say(L.dance));
        await black.lift(still ? 0 : 900);
    } finally {
        black?.destroy();
        light.destroy();
        ctx.restoreTheme();
        ctx.restoreCamera();
    }
}

/** A4-7a: Nib's name, said by everyone, over the guild hall (black without it). */
export function playNames(ctx: Act2SquareContext, opts: { hadNickname: boolean }): Promise<void> {
    const L = ACT4_SQUARE_LINES.names;
    return toldOverBlack(ctx, [L.open, L.call, L.nib, ...(opts.hadNickname ? [L.nickname] : []), L.gang], 'guild-hall');
}

/** `chime-verdict` (doc 70 A3-3d), as the post reads it. */
export type ChimeVerdict = 'forgive' | 'blame' | 'silent';

/** A4-7b: Chime's own bell, and the post back. Resolves with `chime-post`, null when unanswered. */
export async function playPost(ctx: Act3SquareContext, opts: { verdict: ChimeVerdict | null }): Promise<string | null> {
    const say = linesFor(ctx);
    const L = ACT4_SQUARE_LINES.post;
    try {
        await ctx.say(say(L.open));
        await ctx.say(say(L.bell));
        await ctx.say(say(L[opts.verdict ?? 'silent']));
        await ctx.say(say(L.ask));
        const result = await ctx.say([
            ctx.script.choice(CHIME_POST_CHOICE.id, CHIME_POST_CHOICE.prompt, [...CHIME_POST_CHOICE.options], ctx.script.cast.hero),
        ]);
        const picked = result[CHIME_POST_CHOICE.id];
        const answer = (CHIME_POST_CHOICE.options as readonly string[]).includes(picked ?? '') ? picked : null;
        await ctx.say(say(L.handover));
        // The post is Chime's again from here (`party-post-keeper.ts`).
        await ctx.restagePost();
        await ctx.say(say(L.count));
        return answer;
    } finally {
        ctx.restoreCamera();
    }
}

/** Where Evensong's lamps light on the town painting (painting px), nearest first. */
export const EVENSONG_LAMPS = [
    { x: 150, y: 156 },
    { x: 172, y: 140 },
    { x: 190, y: 128 },
    { x: 214, y: 120 },
] as const;

/** `blank-lantern` (doc 68 A2-4b), as Evensong reads it. */
export type BlankLanternAnswer = 'name' | 'song' | 'fit';

/**
 * A4-7c: the Partner's town at dusk. No Evensong district yet (doc 71 §15
 * item 14): told over the town's dusk backdrop (`partner-town-dusk`; black
 * when it has not loaded, the fallback the doc names), to "Goodnight" from
 * the tower.
 */
export async function playEvensong(ctx: Act4SquareContext, opts: { lantern: BlankLanternAnswer | null }): Promise<void> {
    const say = linesFor(ctx);
    const L = ACT4_SQUARE_LINES.evensong;
    const still = ctx.reducedMotion();
    const black = await overBackdrop(ctx.scene, 'partner-town-dusk', still ? 0 : 700);
    try {
        await ctx.say(say(L.open));
        await ctx.say(say(L.lane));
        // Lamps lit door by door down the lane (`Lantern_Stone_Lit`, art pass 2).
        for (const [i, at] of EVENSONG_LAMPS.entries()) {
            void placeStoryProp(ctx.scene, black, 'lanternLit', at, { scale: 0.5, inMs: still ? 0 : 500 + i * 600 });
        }
        await ctx.say(say(L.lamps));
        await ctx.say(say(L.step));
        ctx.playMusic(BOSS_ENDING_BGM.goodnight);
        await ctx.say(say(L.tower));
        if (opts.lantern) await ctx.say(say(L[opts.lantern]));
        await ctx.say(say(L.river));
        await black.lift(still ? 0 : 900);
    } finally {
        black.destroy();
        ctx.restoreTheme();
        ctx.restoreCamera();
    }
}

/**
 * A4-7d: Ho-Oh at the Old Well, once, at dusk. Only called when the cracked
 * bell hangs there. The camera pans to the well (`opts.well`: the scene
 * passes `OLD_WELL_POINT`), where the bell hangs on its post.
 */
export async function playWell(ctx: Act2SquareContext, opts: { well: StagePoint }): Promise<void> {
    const say = linesFor(ctx);
    const L = ACT4_SQUARE_LINES.well;
    const light = lightScene(ctx.scene, 'dusk', { reducedMotion: ctx.reducedMotion() });
    try {
        await ctx.director.panTo(opts.well, ctx.reducedMotion() ? 0 : 700);
        await ctx.say(say(L.open));
        await ctx.say(say(L.hooh));
        await ctx.say(say(L.close));
    } finally {
        light.destroy();
        ctx.restoreCamera();
    }
}
