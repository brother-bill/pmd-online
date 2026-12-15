import type { BossEncounterContext, CutsceneActor, CutsceneBody } from './boss-cutscene';
import { payStoryReward } from './boss-cutscene';
import { BOSS_REWARD_GIVEN_KEY } from '../lib/boss-story-reward';
import { cutsceneActorBody, endStaging, heroBody, keeperBody, newStagingState, playStagingDirection, type StagingBodies, type StagingHost } from './floor-staging';
import type { KeeperActorId, KeeperFaceTarget, KeeperStagingDirection } from './floor-staging';

/** The runner's staging contract lives with its one executor (`floor-staging.ts`); re-exported for every spec and scene that reads it here. */
export type { KeeperActorId, KeeperFaceTarget, KeeperStagingDirection };
import type { StoryLine, StorySpeaker, StoryTextResult, StoryVoice } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { speakerOf, type StoryScript, type StorySpeakerInfo } from '../../story/lib/story-script';
import { BOSS_CUTSCENE_BGM, bossFightTrack, bossIntroRow, bossOutroTrack } from '../../../shared/config/music-registry';
import type { AmbienceId } from '../../../core/services/ambience/ambience-registry';
import type { BossSceneBgm } from '../../../shared/config/music-registry';
import { bounded } from '../../../core/scenes/base/camera-fade';
import { KEEPER_REVEAL_CUES, playRevealBeat } from './boss-reveal';
import { overBackdrop, placeStoryActor, placeStoryProp, loadStoryImage, loadStoryProp, loadStorySheet, storyPropTextureKey, type StoryBackdrop, type StoryProp } from '../../story/scenes/story-backdrops';
import { LANTERN_ART } from '../../story/config/lantern-art.config';
import { BACKDROP_UNDER_CAST_DEPTH, overBlack, type BackdropPoint, type HeldBlack } from '../../story/scenes/story-staging';
import { stageDirection } from '../../../shared/lib/cutscene-stage/cutscene-stage';
import { DUNGEON_ACTOR_DEPTH, dungeonActorDepth } from '../../../shared/lib/pokemon-sprite/dungeon-depth';
import { legendRingFrame, playLegendRings } from '../../../shared/lib/cutscene-stage/legend-rings';
import { hideSilhouette, showSilhouette } from '../../../shared/lib/cutscene-stage/silhouette';
import { DungeonConfig } from '../../../shared/lib/floor-generator/tile-config';
import { tileToWorld } from '../../../shared/config/dungeon-grid/dungeon.config';
import { lightKeeperFire, type KeeperFire, type KeeperFireArtLoader } from './keeper-fire';
import { hangKeeperHoard, type KeeperHoard, type KeeperHoardArtLoader } from './keeper-hoard';
import { KeeperChains, type KeeperChainAnchor, type KeeperChainState } from './keeper-chains';
import type { BodyJoint } from '../../../shared/lib/sprites/body-joints';
import { DIR_ORDER } from '../../../shared/lib/grid/grid-util';
import { prefersReducedMotion } from '../../../shared/lib/motion/reduced-motion';
import type { Direction8 } from '../../../shared/types/grid';
import { MemoryShades, type KeeperShadeDirection, type KeeperSilhouette } from '../../../shared/lib/cutscene-stage/memory-shades';
import { ascendAsLight } from '../../../shared/lib/cutscene-stage/light-ascend';
import { raiseSkyOfWells, type SkyOfWells } from './sky-of-wells';

export type { KeeperShadeDirection, KeeperSilhouette };

/**
 * The Keeper scene (doc 13 §11 "Keeper moods", doc 61 §5 item 15, owner
 * 2026-11-03: "legendaries/boss dungeons all got their own lines; only use
 * the template for anything unimplemented").
 *
 * A Keeper scene is DATA: a mood (how the Keeper arrives and how the room
 * sounds), lines (some only when the save remembers something), at most one
 * choice that adds dialog, and an outro. The staging lives here once, so a
 * new Keeper is a table row and a block of i18n keys, never a new script.
 * The bespoke scenes (Mewtwo, Lugia, Moltres, Articuno, Mew) keep their own
 * files: they each do one thing nothing else does.
 *
 * Every scene a Keeper plays the SECOND time is a Keeper scene too (the
 * recognition rule): a Keeper who met you says so.
 */

/** How the Keeper arrives, and what the room sounds like when it does. */
export type KeeperMood =
    /** Thunderclap entrance: flash, shake, roar. Zapdos. */
    | 'loud'
    /** Dashes in from off the arena's edge. Raikou. */
    | 'swift'
    /** The music dies; it fades in already there. Entei, Mewtwo's register. */
    | 'solemn'
    /** No music change, no flash: it is simply waiting. Suicune, Articuno. */
    | 'calm'
    /** Pops in with a sparkle. Mew. */
    | 'playful'
    /**
     * Was there all along, invisible: it shimmers into view with no flash
     * and no change of music. Ogerpon (doc 71). Latias was the first, until
     * the owner made her visible (2026-11-06, doc 68 §2.4).
     */
    | 'unseen';

/**
 * What a Keeper scene sounds like before its fight (ticket #5223): the track
 * the walk-in starts (null: the walk-in changes nothing, the floor's track
 * plays on), and what is sounding when the Keeper says its first line: a
 * track, `'floor'` (the floor's own track, never changed), or null
 * (silence). Pure, so `story-scene-music.spec.ts` reads the same answer the
 * scene plays.
 *
 * - calm, swift and playful: the Keeper's row (`BOSS_INTRO_BGM`), else the
 *   shared room theme, from the walk-in through the talk.
 * - loud: the thunderclap cuts the walk-in's track. A row with `firstLine`
 *   brings the Keeper's track in on its first line, and its walk-in is the
 *   shared room theme; a row without it is the walk-in's track, cut for good
 *   (Act 1's Zapdos).
 * - solemn: the music dies as it comes; with `firstLine` the row comes in on
 *   the first line, else the talk is silent (Act 1's Entei).
 * - unseen: no change as it shimmers in; with `firstLine` the row comes in
 *   on the first line, else the floor's own track plays on.
 */
export function keeperSceneMusic(
    mood: KeeperMood,
    row: Pick<BossSceneBgm, 'track' | 'firstLine'> | null,
): { walkIn: string | null; firstLine: string | 'floor' | null } {
    const own = row?.firstLine ? row.track : null;
    switch (mood) {
        case 'solemn':
            return { walkIn: null, firstLine: own };
        case 'unseen':
            return { walkIn: null, firstLine: own ?? 'floor' };
        case 'loud':
            return { walkIn: own ? BOSS_CUTSCENE_BGM.depths : (row?.track ?? BOSS_CUTSCENE_BGM.depths), firstLine: own };
        default: {
            const walkIn = row?.track ?? BOSS_CUTSCENE_BGM.depths;
            return { walkIn, firstLine: walkIn };
        }
    }
}

/**
 * Who speaks a line./**
 * Who speaks a line. `keeper` is the dungeon's guardian; `cast:<id>` is one
 * of the scene's other speakers (`KeeperSceneSpec.cast`): an interrupting
 * Keeper, a sibling, a gang.
 */
export type KeeperSpeaker = 'keeper' | 'hero' | 'partner' | 'narrator' | `cast:${string}`;

export interface KeeperLine {
    who: KeeperSpeaker;
    key: string;
    emotion?: string;
    /**
     * Said, or heard, by someone with no body on the floor at that moment,
     * and why (a voice from below, a call after a Keeper who has gone). The
     * presence rule (`keeper-scene-presence.ts`) holds every other line's
     * speaker, and every Pokémon it is said to, to a body on stage.
     */
    offstage?: string;
    /**
     * Thought, not said (`StoryLine.thought`): the hero's own mind before
     * they answer (doc 14 §4a). Nobody on stage hears it, so it addresses
     * no one, but the thinker is still on stage.
     */
    thought?: true;
    /**
     * Whose voice it is said in (`StoryLine.voice`, doc 71 §5): a Loyal
     * Three's `bound` voice while its chain holds, its own `free` one
     * between the snap and the re-forming.
     */
    voice?: StoryVoice;
}

/**
 * A second (or third) speaker on the Keeper's stage (doc 68 §3.2 item 3,
 * "two-Keeper staging"): Raikou bursting in on Ho-Oh, Latias reaching her
 * brother first, Team Rascal's three. A cast member speaks through
 * `who: 'cast:<id>'` and is staged either from the start (`present`) or by
 * an `{ enter: id }` direction in a block, so a conditional entrance is a
 * `KeeperVariant` around the direction.
 */
export interface KeeperCastMember {
    id: string;
    species: string;
    dexNo: number;
    /** Display name when it is not the species ('Nib'); the species otherwise. */
    name?: string;
    /** Where it stands, in tiles from the Keeper's own tile. */
    offset: { x: number; y: number };
    /** On stage with the Keeper from its arrival (and again for the outro). */
    present?: boolean;
    /**
     * This member is a story guest (`story-guests.ts`) walking with the
     * team: the join flag that guest sets. Its body is the live ally on the
     * floor, which walks in with the party and fights beside it, so the
     * stage never spawns it (`present` and `{ enter }` do not apply), and
     * it is on stage exactly while `{ guest: flag }` holds.
     */
    guest?: string;
    /** A voice with no body on this floor at all, and why (never staged). */
    offstage?: string;
    /**
     * Staged as a shadow, never as itself (owner 2026-11-29: the buyer
     * glimpsed before the Chasm): its sprite tinted black with no ground
     * shadow, faded in where it stands rather than dashing in, with no
     * arrival cue (`showSilhouette`). It never speaks: a silhouette is a
     * thing a hero sees, and the line that says so is theirs.
     */
    silhouette?: true;
}

/**
 * A stage direction inside a block: a cast member arrives, or goes.
 * `{ leave: 'keeper' }` takes the Keeper itself off (Team Rascal's smoke).
 *
 * Calyrex's crossing (doc 71 A4-1b) added three more, each a block-local
 * effect:
 * - `{ black: true }` cuts to a black screen (the cold open's narrated
 *   black, A1-1) and `{ black: false }` brings the room back; a block that
 *   ends still black is lifted at its end, so a scene can never strand a
 *   player on black.
 * - `{ pause: ms }` holds a silence with no box ("a long silence, 4
 *   seconds").
 * - `{ prompt: key }` asks a one-option prompt ("Show me."): the party
 *   answers it, nothing is recorded. The option is `<key>-opt.go`. With
 *   `vow: true` the box asks it on the Vow page (Pecharunt's "Keep it.",
 *   doc 71 A4-5c: "written by the pen of the Vow UI").
 */
export type KeeperDirection =
    | { enter: string }
    | { leave: string }
    | { black: boolean; backdrop?: StoryBackdrop; memory?: true }
    | { silhouette: KeeperSilhouette }
    | KeeperShadeDirection
    | KeeperAscendDirection
    | KeeperSkyDirection
    | KeeperPropDirection
    | { cameo: KeeperCameo }
    | { pause: number }
    | { prompt: string; vow?: true }
    | KeeperCueDirection
    | KeeperFireDirection
    | KeeperHoardDirection
    | KeeperChainsDirection
    | KeeperCreditsDirection
    | KeeperStagingDirection;

/**
 * A fire on the Keeper's stage (owner R15, Ho-Oh's: `keeper-fire.ts`).
 * Unlike a `{ prop }`, which goes at its block's end, the fire is the
 * stage's: `{ fire: 'lit' }` lights it (at `at`, tiles from the Keeper's
 * own tile; one tile in front of it by default) and it burns through every
 * later block of that half of the scene (the intro, its choice and the
 * challenge; or the outro and its choice) until `{ fire: 'out' }` lets it
 * die down to its cold ring of stones, or the stage comes down. Lit again
 * while burning, it stays where it is.
 */
export interface KeeperFireDirection {
    fire: 'lit' | 'out';
    at?: { x: number; y: number };
}

/**
 * Pecharunt's hoard on the Keeper's stage (doc 71 A4-5c, §15 item 10:
 * `keeper-hoard.ts`). Like the fire, it is the stage's: `{ hoard: 'hang' }`
 * hangs everything ever taken in the arena's dark above the room, swaying
 * (held still under Reduce motion), through every later block of that half
 * of the scene; `{ hoard: 'lift' }` sends it all up and out of sight with a
 * sweep of motes (a fade where it hangs under Reduce motion), and the scene
 * goes on at once while it rises. A lift with nothing hanging (the outro's
 * stage is a new one) hangs it first, already there. A floor encounter's
 * runner drops the direction, and a scene pack has no hoard.
 */
export interface KeeperHoardDirection {
    hoard: 'hang' | 'lift';
}

/**
 * Pecharunt's chains on the Keeper's stage (`keeper-chains.ts`, doc 71
 * A4-5c): thin chains of purple light bound to a body's hand points (or its
 * neck, the Loyal Three's), read off its sprite's joint dots every frame,
 * so they hold any species through a walk, a Hurt and every facing.
 *
 * - `{ chains: id, from }` binds `id` (`partner`, `hero`, `keeper`, a cast
 *   id) from `from`: another body's hands (`keeper` by default: Pecharunt
 *   holds them), or a direction (`up`, …), a point just out of sight that
 *   way ("a chain of light runs from Chime up into the dark"). `joint`
 *   picks the neck, and `reach: false` has it there already rather than
 *   reaching out link by link. One bound again is taken off first.
 * - `{ chains: id, state }` eases what is bound: `taut` (the bite),
 *   `slack`, `loosened` (slack by one link: Pecharunt's hands opening, a
 *   little), or `release` (the links fall and fade). `chains: 'all'` moves
 *   every chain on the stage at once. A state on a body not yet bound binds
 *   it in that state (from the Keeper), except a release.
 *
 * Like the fire, the chains are the stage's: they hold through every later
 * block of that half of the scene until released, or the stage comes down,
 * or the body they bind leaves. A body that is not on stage is skipped. A
 * floor encounter's runner drops the direction (its floor is live).
 */
export interface KeeperChainsDirection {
    chains: KeeperActorId | 'all';
    state?: KeeperChainState;
    from?: KeeperActorId | Direction8;
    joint?: BodyJoint;
    reach?: false;
}

/**
 * The credits roll (doc 71 A4-6a): `{ credits }` opens the roll
 * (`CREDITS_ROLL_DIALOG`) over whatever the block shows, and the scene goes
 * on when the player closes it. It rolls this client's own save: each
 * finished act card's moments as stills on their paintings
 * (`CREDITS_ROLL_ACTS`), each of `vows` in the player's own answer (a vow
 * never answered is left out), and `between`, the lines said between the
 * blocks, as subtitles; then the generated name list. A context that cannot
 * open it (a stand-in, a floor encounter) says `between` as boxes instead,
 * so no line is ever lost.
 */
export interface KeeperCreditsDirection {
    credits: {
        between: readonly KeeperLine[];
        vows: readonly Pick<KeeperChoice, 'id' | 'promptKey'>[];
    };
}

/** Is a chain's `from` a direction (out of sight) rather than a body? */
export function isChainDirection(from: KeeperChainsDirection['from']): from is Direction8 {
    return (DIR_ORDER as readonly string[]).includes(from ?? '');
}

/** Does a `{ chains }` direction bind (rather than only move what is bound)? */
export function chainsDirectionBinds(entry: KeeperChainsDirection, bound: boolean): boolean {
    if (entry.chains === 'all' || entry.state === 'release') return false;
    return entry.from !== undefined || entry.joint !== undefined || !bound;
}

/** Where a fire is lit when its direction does not say: one tile in front of the Keeper. */
export const KEEPER_FIRE_OFFSET = { x: 0, y: 1 } as const;

/** The keys `isKeeperDirection` reads a direction by, one per kind. */
const KEEPER_DIRECTION_KEYS = [
    'enter', 'leave', 'black', 'pause', 'prompt', 'prop', 'cameo', 'white', 'music', 'sfx',
    'walk', 'face', 'emote', 'pan', 'shake', 'flash', 'anim', 'dance', 'rings', 'fire', 'chains',
    'hoard', 'silhouette', 'shade', 'ascend', 'sky', 'credits',
] as const;

/**
 * The owner's Act 4 playtest (2026-11-29) added three, all block-local:
 * - `{ black: true, memory: true }` holds the black as a blank stage (no
 *   painting) that `{ silhouette }` can stand remembered shapes on, and
 *   `{ shade }` move, hop, dance or fade (`memory-shades.ts`): Calyrex's
 *   crossing. `{ shade: id, dance: true }` is the little dance on a
 *   remembered shape, the same choreography as `{ dance: id }` below.
 * - `{ ascend: 'hero' }` takes this client's hero up into the sky as a
 *   small light with twinkles, and leaves them gone
 *   (`light-ascend.ts`; a fade where they stand under Reduce motion): the
 *   farewell, before the bell rings.
 */
export interface KeeperAscendDirection {
    ascend: 'hero';
}

/**
 * Arceus's sky of wells (doc 70 §14 item 12, `sky-of-wells.ts`), block-local
 * like `{ black, backdrop }`:
 * - `{ sky: 'wells' }`: the camera tilts up. A night full of small lit well
 *   mouths comes down over the top of the view, under the cast (cut in
 *   under Reduce motion).
 * - `{ sky: 'yours' }`: the player's own light, small and low on the
 *   horizon, pulses brighter (steady under Reduce motion). It raises the
 *   sky first if it is not up.
 * - `{ sky: 'away' }`: the camera looks down again and the sky goes.
 * A block that ends with the sky still up sends it away at its end. The sky
 * is authored (a fixed seed): every client and every visit draws the same.
 */
export interface KeeperSkyDirection {
    sky: 'wells' | 'yours' | 'away';
}

/**
 * Pecharunt's finale (doc 71 A4-5c, A4-5d) added three cues, each
 * block-local like `{ black }`:
 * - `{ white: true }` fades the room to white and `{ white: false }` brings
 *   it back (the hero going bright, not grey: the crossing reversing); a
 *   block that ends still white is brought back at its end.
 * - `{ music: track }` crossfades to a track (`music-registry.ts` paths);
 *   `{ music: null }` fades the music out.
 * - `{ sfx: key }` plays one sound (any `sound/battle` key): the bell.
 */
export type KeeperCueDirection = { white: boolean } | { music: string | null } | { sfx: string };

/**
 * Art pass 2 (2026-11-04) gave `{ black }` a painting and added two more,
 * all block-local:
 * - `{ black: true, backdrop }` shows a story painting in the black
 *   (`story-backdrops.ts`): Giratina's inverted world, the guild for the
 *   credits, Mt. Faraway's sea. A painting that has not loaded is plain
 *   black, as before.
 * - `{ prop }` lays a staged object down for the rest of the block: on the
 *   painting at `at` (painting pixels) while one shows, else in the room a
 *   step in front of the Keeper (`'keeper'`, the default: Calyrex's table,
 *   Ogerpon's bush), a step ahead of the hero once the Keeper has gone (a
 *   mask left where its friend stood), or over the hero's head (`'hero'`:
 *   the Stellar Lamp, given). It goes at the block's end (the team picks it
 *   up).
 * - `{ cameo }` pins a species' sprite over the painting (Lugia, far below
 *   over the sea), gliding to `to` over `ms` when given. Nothing on plain
 *   black.
 */
export interface KeeperPropDirection {
    prop: StoryProp;
    at?: 'keeper' | 'hero' | BackdropPoint;
    angle?: number;
}

export interface KeeperCameo {
    species: string;
    at: BackdropPoint;
    to?: BackdropPoint;
    ms?: number;
    /** Times the painting's scale (1: the sprite's pixels match the painting's). */
    scale?: number;
}

/** A light's climb has its own deadline: longer than a beat's, since it is several tweens end to end (`LIGHT_ASCEND`). */
const ASCEND_DEADLINE_MS = 9000;

/** The one option of a `{ prompt }` direction. */
export const KEEPER_PROMPT_OPTION = 'go';

/**
 * The watch-or-skip question before a key scene this save witnessed early
 * (doc 68 §3.8, `BossEncounterContext.witnessedSkip`). Its options are
 * `<key>-opt.watch` and `<key>-opt.skip`. Never recorded as a story choice.
 */
export const WITNESSED_SKIP_PROMPT_KEY = 'story.keeper.witnessed-skip';
/** The skip question's options, watch first (the box's first focus). */
export const WITNESSED_SKIP_OPTIONS = ['watch', 'skip'] as const;
/** The id the skip question's answer comes back under (`StoryTextResult`); no save reads it. */
const WITNESSED_SKIP_CHOICE_ID = 'witnessed-skip';

/** What a save can remember, read once before the scene starts. */
export type KeeperCondition =
    | { choice: string; is: string }
    | { flag: string }
    | { beat: string }
    | { cleared: string }
    /** Every one of these (Ho-Oh: the team met all three beasts). */
    | { all: readonly KeeperCondition[] }
    /** This one does not hold (Ho-Oh: Suicune's message, when not all three beasts were met). */
    | { not: KeeperCondition }
    /**
     * The story guest that set this join flag walks with the team on this
     * floor, on its feet (Chime at Latios and at Rayquaza): not merely that
     * it joined once, since a guest that fainted on the way sits the rest
     * of the run out.
     */
    | { guest: string };

/** What a block holds besides variants: a line, or a stage direction. */
export type KeeperBeat = KeeperLine | KeeperDirection;

/** Lines (and directions) that play only when the save remembers something. */
export interface KeeperVariant {
    when: KeeperCondition;
    lines: KeeperBeat[];
    otherwise?: KeeperBeat[];
}

export type KeeperBlock = (KeeperBeat | KeeperVariant)[];

export function isKeeperDirection(entry: KeeperBeat | KeeperVariant): entry is KeeperDirection {
    return KEEPER_DIRECTION_KEYS.some(key => key in entry);
}

/**
 * Is this direction one of the runner's staging directions (`KeeperStagingDirection`)?
 *
 * `{ dance: id }` (doc 71 §15 item 9) is one: the little dance on a body on
 * the floor, `little-dance.ts`, played by `floor-staging.ts` like every
 * staging direction: two Walk frames held left and right as a wiggle, then
 * one Hop, then at rest; the two-step alone under Reduce motion. The
 * bodies it names are declared `LITTLE_DANCE_ANIMATIONS` up front
 * (`keeperSceneAnimations`). A `{ shade, dance: true }` is NOT one: it is
 * the same dance on a remembered shape standing on the memory black, which
 * the block's shades play (`MemoryShades.act`).
 */
export function isKeeperStagingDirection(entry: KeeperDirection): entry is KeeperStagingDirection {
    return (
        'walk' in entry || 'face' in entry || 'emote' in entry || 'pan' in entry || 'shake' in entry || 'flash' in entry || 'anim' in entry || 'rings' in entry
        || ('dance' in entry && !('shade' in entry))
    );
}

export function isKeeperVariant(entry: KeeperBeat | KeeperVariant): entry is KeeperVariant {
    return 'when' in entry;
}

/**
 * One choice per scene, at most (doc 13 §8 tone choice): the Keeper asks,
 * the party answers, and the reply is a few more lines, never a route.
 */
export interface KeeperChoice {
    /** Story choice id; recorded so a later scene can read it. */
    id: string;
    /** Prompt key; options live under `<promptKey>-opt.<option>`. */
    promptKey: string;
    /** Who asks. Defaults to the Keeper. */
    asker?: KeeperSpeaker;
    options: readonly string[];
    /** The reply to each option: lines, and the staging directions between them (`{ emote }` on whoever answers). */
    replies: Readonly<Record<string, KeeperBeat[]>>;
    /**
     * Not asked at all when this holds (Kyogre and Groudon share
     * `shore-side`: only the first of the two asks it, doc 68 §2.5).
     */
    skipWhen?: KeeperCondition;
    /**
     * Asked on this client alone, never as a party vote (doc 71 §16.1: the
     * farewell's Vow 3 is each player's own, to their own Partner). Solo it
     * is the same question either way.
     */
    local?: true;
    /**
     * Ask it on the Vow page (doc 68 §3.4, #6487: `StoryChoice.vow`), with
     * the Partner watching. Only the box changes: the answer recorded is
     * the one the choice records anyway, the pick solo, the party's verdict
     * in a party, this player's own when `local`.
     */
    vow?: true;
}

/**
 * Who watches a vow being written (`StoryVow.watcher`): the Partner, in
 * their own coat, so a shiny Partner watches with the shiny face.
 */
export function keeperVowWatcher(script: Pick<StoryScript, 'cast'>): StorySpeaker {
    return speakerOf(script.cast.partner, 'Normal', 'partner');
}

/**
 * One forme change of a `phases` boss (owner R82, `BossDef.phases`): what is
 * said when the forme before `forme` falls and `forme` stands up on its tile.
 * It plays on the LIVE floor, mid-fight, the way a floor encounter's block
 * does (`floorEncounterBeats`): its lines as story boxes, and of its
 * directions only the floor's staging ones (`{ flash }`, `{ shake }`,
 * `{ emote }` …) and `{ sfx }`. A `keeper` line is said with the face of the
 * forme that stands up.
 */
export interface KeeperFormeChange {
    /** The forme that stands up, by its dex name ('Deoxys-Attack'). */
    forme: string;
    beats: KeeperBlock;
}

/**
 * One wave of a descent crew breaking (doc 71 A4-5c, `boss-waves.ts`): what
 * is said as `member`'s body falls, on the LIVE floor mid-fight, the way a
 * forme change is (`KeeperFormeChange`: story boxes, and only the floor's
 * staging directions and `{ sfx }`). A cast line is said with the face of
 * the member that fell.
 */
export interface KeeperWaveBreak {
    /** The crew member whose wave breaks, by species ('Okidogi'). */
    member: string;
    beats: KeeperBlock;
}

/** A Keeper's gift (`KeeperSceneSpec.reward`): its line, and its share of the curve. */
export interface KeeperReward {
    /** The narrator line; it reads the sum as `{{money}}`. */
    key: string;
    /** The share of `bossStoryRewardMoney` paid (default 1). */
    share?: number;
}

export interface KeeperSceneSpec {
    mood: KeeperMood;
    /**
     * The Keeper's nameplate when it has a name of its own (Chime, doc 70
     * A3-3d, is a Chimecho); the species otherwise.
     */
    keeperName?: string;
    /** Before the fight. */
    intro: KeeperBlock;
    /** Asked after `intro`, answered before `challenge`. */
    choice?: KeeperChoice;
    /**
     * Asked after `outro`, before the money: a choice the fight earns (Ho-Oh's
     * cracked bell, `faraway-ember`; Team Rascal's report, `rascal-report`).
     * A scene has at most one of `choice` and `outroChoice` in spirit (doc 13
     * §8), but the engine does not forbid both.
     */
    outroChoice?: KeeperChoice;
    /** Everyone besides the Keeper who speaks or stands on its stage. */
    cast?: readonly KeeperCastMember[];
    /**
     * The arena's look (doc 68 §2.4 Latios): `graypatch` washes the arena
     * grey from the Keeper's arrival through the fight, and the outro heals
     * it, the Lugia treatment (`setGraypatch` / `healGraypatch`).
     */
    wash?: 'graypatch';
    /** The last word before the stripes, over the fight music. */
    challenge: KeeperBlock;
    /** After the win, with the Keeper still standing there. */
    outro: KeeperBlock;
    /**
     * Money left behind, and the narrator line that says so (`{{money}}`).
     * Paid on the save's first clear only (`boss-story-reward.ts`); a later
     * clear says `BOSS_REWARD_GIVEN_KEY` in its place. The sum follows the
     * run's dungeon level (`bossStoryRewardMoney`); `share` scales it for a
     * smaller gift (default 1, a whole guardian's).
     */
    reward?: KeeperReward;
    /**
     * What the results say over this scene's clear instead of "Dungeon
     * cleared!" (owner playtest 2026-11-29: the farewell then the cleared
     * banner was "odd"): i18n keys, set once the `after` block starts.
     */
    results?: { headingKey: string; subheadingKey?: string };
    /**
     * Said after the outro choice (and the reward) with the stage still
     * standing, before the white transition strikes it: a goodbye that has
     * to happen where everyone is (owner playtest 2026-11-29, the Act 4
     * farewell: the hero rises as a light in front of the Partner, then the
     * quiet, then the credits and the results). A fight's scene only reads
     * it; a passed one says it before `after`.
     */
    parting?: KeeperBlock;
    /** Said once the Keeper has gone (the dry-witness button). */
    after?: KeeperBlock;
    /** A one-shot sound for the entrance; any `sound/battle` key. */
    entranceSfx?: string;
    /**
     * The place's bed under the arrival and the talk before the fight (doc
     * 70 §11, doc 71 §12): held from the walk-in until the intro ends (the
     * fight's white, or a passed floor), through `ctx.placeSound`. A pure
     * loop (no `music` of its own, `keeper-scene-directions.spec.ts`), so it
     * ducks under the Keeper's track instead of replacing it; silent until
     * its loop ships.
     */
    ambience?: AmbienceId;
    /**
     * A `phases` boss's forme changes, in the order they happen (Deoxys:
     * Defense to Attack, Attack to Speed). Said during the fight, between
     * `challenge` and `outro`.
     */
    formeChanges?: readonly KeeperFormeChange[];
    /**
     * A crew fought in waves (`DescentCrewMember.wave`): each wave's break,
     * in the order they fall. Said during the fight, between `challenge`
     * and `outro`.
     */
    waveBreaks?: readonly KeeperWaveBreak[];
    /**
     * A Hiding floor's peeks (doc 71 §15 item 7, `hiding-floor.config.ts`):
     * one block a peek, in the order the team follows them. Each is said on
     * the live floor, before the Keeper is on the board, as the mask bush
     * shows at that peek's tile (only the lines, `{ sfx }` and the staging
     * directions a floor plays: `floorEncounterBeats`). When the floor
     * could not play them (a party with a member whose build does not
     * speak the `hiding` phase), the intro says them first instead
     * (`BossEncounterContext.peeksPlayed`).
     */
    peeks?: readonly KeeperBlock[];
    /**
     * No fight (doc 68 A2-4c, Jirachi going to sleep): `challenge` is not
     * said, and the outro, its choice, the reward and `after` all play in
     * the intro, which ends by passing the floor without a fight
     * (`ctx.passWithoutFight`), the way Mew's quiz does.
     */
    pass?: true;
}

/** What the scene may read from the save. Every reader is optional. */
export interface KeeperMemory {
    getChoice?(choiceId: string): Promise<string | null>;
    setChoice?(choiceId: string, option: string): Promise<void>;
    hasBeat?(beat: string): Promise<boolean>;
    getStoryFlag?(flag: string): Promise<boolean>;
    /** Is the story guest with this join flag on the floor with the team, on its feet (`{ guest }`)? */
    guestWithTeam?(flag: string): boolean | Promise<boolean>;
}

/** Resolve every condition the spec mentions, once, up front. */
export async function readKeeperConditions(
    spec: KeeperSceneSpec,
    memory: KeeperMemory,
    isCleared: (dungeonId: string) => boolean,
): Promise<(condition: KeeperCondition) => boolean> {
    const known = new Map<string, boolean>();
    const keyOf = (c: KeeperCondition): string => JSON.stringify(c);
    const all = [
        ...[spec.intro, spec.challenge, spec.outro, spec.parting ?? [], spec.after ?? []]
            .flat()
            .filter(isKeeperVariant)
            .map(variant => variant.when),
        ...[spec.choice?.skipWhen, spec.outroChoice?.skipWhen].filter(
            (condition): condition is KeeperCondition => condition !== undefined,
        ),
    ];
    const evaluate = async (condition: KeeperCondition): Promise<boolean> => {
        const key = keyOf(condition);
        const cached = known.get(key);
        if (cached !== undefined) return cached;
        let value = false;
        if ('all' in condition) {
            value = true;
            for (const part of condition.all) value = (await evaluate(part)) && value;
        } else if ('not' in condition) {
            value = !(await evaluate(condition.not));
        } else if ('choice' in condition) {
            value = (await memory.getChoice?.(condition.choice)) === condition.is;
        } else if ('flag' in condition) {
            value = (await memory.getStoryFlag?.(condition.flag)) === true;
        } else if ('beat' in condition) {
            value = (await memory.hasBeat?.(condition.beat)) === true;
        } else if ('guest' in condition) {
            value = (await memory.guestWithTeam?.(condition.guest)) === true;
        } else {
            value = isCleared(condition.cleared);
        }
        known.set(key, value);
        return value;
    };
    for (const condition of all) await evaluate(condition);
    return condition => known.get(keyOf(condition)) ?? false;
}

/** Flatten a block into the lines (and directions) this save hears, in order. */
export function resolveKeeperBlock(
    block: KeeperBlock,
    holds: (condition: KeeperCondition) => boolean,
): KeeperBeat[] {
    return block.flatMap(entry => {
        if (!isKeeperVariant(entry)) return [entry];
        return holds(entry.when) ? entry.lines : (entry.otherwise ?? []);
    });
}

/** A block's beats with BOTH sides of every variant, in order: everything it can say or stage. */
function everyBeat(block: KeeperBlock): KeeperBeat[] {
    return block.flatMap(entry => (isKeeperVariant(entry) ? [...entry.lines, ...(entry.otherwise ?? [])] : [entry]));
}

/**
 * Every beat a spec can play, whatever the save remembers: each block with
 * both sides of its variants, then each choice's replies. For a reader of
 * the whole scene (`keeperSceneAnimations` declares its one-shots from it).
 */
export function keeperSceneBeats(spec: KeeperSceneSpec): KeeperBeat[] {
    return [
        ...[spec.intro, spec.challenge, spec.outro, spec.parting ?? [], spec.after ?? []].flatMap(everyBeat),
        ...[spec.choice, spec.outroChoice].flatMap(choice => Object.values(choice?.replies ?? {}).flat()),
    ];
}

/**
 * Every i18n key a spec can speak (for the key validator and specs): its
 * blocks, its choices, its forme changes' and wave breaks' lines (said
 * mid-fight) and its reward line.
 */
export function keeperSceneKeys(spec: KeeperSceneSpec): string[] {
    const keys: string[] = [];
    const beats = (list: readonly KeeperBeat[]) => {
        for (const entry of list) {
            if (!isKeeperDirection(entry)) keys.push(entry.key);
            else if ('prompt' in entry) keys.push(entry.prompt, `${entry.prompt}-opt.${KEEPER_PROMPT_OPTION}`);
            else if ('credits' in entry) keys.push(...entry.credits.between.map(line => line.key));
        }
    };
    beats(everyBeat(spec.intro));
    beats(everyBeat(spec.challenge));
    beats(everyBeat(spec.outro));
    beats(everyBeat(spec.parting ?? []));
    beats(everyBeat(spec.after ?? []));
    for (const choice of [spec.choice, spec.outroChoice]) {
        if (!choice) continue;
        keys.push(choice.promptKey);
        for (const option of choice.options) {
            keys.push(`${choice.promptKey}-opt.${option}`);
            beats(choice.replies[option] ?? []);
        }
    }
    for (const change of spec.formeChanges ?? []) beats(everyBeat(change.beats));
    for (const wave of spec.waveBreaks ?? []) beats(everyBeat(wave.beats));
    for (const peek of spec.peeks ?? []) beats(everyBeat(peek));
    if (spec.reward) keys.push(spec.reward.key);
    return keys;
}

/**
 * A story guest member's live body (`KeeperCastMember.guest`), null while it
 * is not with the team; undefined when `id` is not a guest member at all.
 */
function keeperGuestBody(ctx: BossEncounterContext, spec: KeeperSceneSpec, id: string): CutsceneBody | null | undefined {
    const member = spec.cast?.find(candidate => candidate.id === id);
    if (!member?.guest) return undefined;
    return ctx.guestBody?.(member.guest) ?? null;
}

/** The cast member a `cast:<id>` speaker names, if the spec has it. */
export function keeperCastMember(spec: KeeperSceneSpec, who: KeeperSpeaker): KeeperCastMember | undefined {
    if (!who.startsWith('cast:')) return undefined;
    const id = who.slice('cast:'.length);
    return spec.cast?.find(member => member.id === id);
}

function lineFor(ctx: BossEncounterContext, spec: KeeperSceneSpec, line: KeeperLine): StoryLine {
    const said = spokenLineFor(ctx, spec, line);
    if (!line.thought && !line.voice) return said;
    return { ...said, ...(line.thought ? { thought: true } : {}), ...(line.voice ? { voice: line.voice } : {}) };
}

function spokenLineFor(ctx: BossEncounterContext, spec: KeeperSceneSpec, line: KeeperLine): StoryLine {
    const { script } = ctx;
    const emotion = line.emotion ?? 'Normal';
    switch (line.who) {
        case 'hero':
            return script.hero(line.key, emotion);
        case 'partner':
            return script.partner(line.key, emotion);
        case 'narrator':
            return script.narrator(line.key);
        case 'keeper':
            return script.as(keeperSpeaker(ctx, spec))(line.key, emotion);
        default: {
            const member = keeperCastMember(spec, line.who);
            const speaker = member
                ? { species: member.species, dexNo: member.dexNo, name: member.name ?? member.species }
                : keeperSpeaker(ctx, spec);
            return script.as(speaker)(line.key, emotion);
        }
    }
}

function keeperSpeaker(ctx: BossEncounterContext, spec: KeeperSceneSpec): StorySpeakerInfo {
    return { ...ctx.boss, name: spec.keeperName ?? ctx.boss.species };
}

/** The scene's cast on stage, by id: who is standing there right now. Exported for its spec (`cutscene-assets.spec.ts`). */
export class KeeperStage {
    private readonly actors = new Map<string, CutsceneActor>();
    /** Which way each actor was last turned: a cutscene actor's driver keeps none it can be asked for. Every actor is spawned facing down. */
    private readonly facings = new Map<string, Direction8>();
    /** The stage's fire (`{ fire }`), burning or gone to its cold ring; it comes down with the stage. */
    private fire: KeeperFire | null = null;
    /** The stage's hoard (`{ hoard }`), hanging or lifting; it comes down with the stage. */
    private hoard: KeeperHoard | null = null;
    /** The stage's chains (`{ chains }`), made on the first; they come down with the stage. */
    private chainRig: KeeperChains | null = null;
    private destroyed = false;

    constructor(
        private readonly ctx: BossEncounterContext,
        private readonly spec: KeeperSceneSpec,
    ) {}

    /** Hand the Keeper's own actor to the stage, so `{ leave: 'keeper' }` can take it off. */
    adopt(id: string, actor: CutsceneActor | null): void {
        if (actor) this.actors.set(id, actor);
    }

    /**
     * Stage every `present` member at once (the gang arrives together): the
     * spawns run side by side, so a slow link waits for the slowest sprite,
     * not for each in turn (up to `cutsceneBeatDeadlineMs` apiece, before).
     */
    async stagePresent(): Promise<void> {
        await Promise.all((this.spec.cast ?? [])
            .filter(member => member.present && !member.guest && !member.offstage)
            .map(member => this.enter(member.id, false)));
    }

    /** A cast member arrives: a dash in from the side, unless `quiet`. */
    async enter(id: string, dash = true): Promise<void> {
        if (this.actors.has(id)) return;
        const member = this.spec.cast?.find(candidate => candidate.id === id);
        // A story guest is already on the floor as a live ally: never a second body.
        if (!member || member.guest || member.offstage) return;
        const tile = { x: this.ctx.bossTile.x + member.offset.x, y: this.ctx.bossTile.y + member.offset.y };
        const actor = await bounded(this.ctx.spawn(member.species, tile).catch(() => null));
        if (!actor) return;
        if (this.ctx.isActive?.() === false) {
            actor.destroy();
            return;
        }
        this.actors.set(id, actor);
        if (member.silhouette) {
            // A shape in the dark: it fades in where it is, with no dash, rumble or reveal.
            await bounded(showSilhouette(this.ctx.scene.tweens, actor.sprite, { still: motionReduced(this.ctx), groundShadow: actor.shadow }));
            return;
        }
        if (!dash) return;
        // In from the side it stands on, fast, the swift mood's entrance.
        const fromX = actor.sprite.x + Math.sign(member.offset.x || 1) * 48;
        const toX = actor.sprite.x;
        for (const part of [actor.sprite, actor.shadow]) part.x = fromX;
        actor.sprite.setAlpha(0);
        await bounded(
            new Promise<void>(resolve => {
                this.ctx.scene.tweens.add({
                    targets: [actor.sprite, actor.shadow],
                    x: toX,
                    duration: 260,
                    ease: 'Quad.easeOut',
                    onComplete: () => resolve(),
                });
                this.ctx.scene.tweens.add({ targets: actor.sprite, alpha: 1, duration: 200 });
            }),
        );
        // A body landing: the softest rumble, and a gang dashing in one
        // after another is one bump (`BALANCE.cameraRumble.minGapMs`).
        this.ctx.director.rumble('nudge', { reducedMotion: motionReduced(this.ctx) });
        // A second Keeper bursting in is an arrival too (Raikou on Ho-Oh's
        // peak): the reveal beat, over the one who arrived.
        await playRevealBeat(this.ctx, actor, KEEPER_REVEAL_CUES.swift);
    }

    /** Where a cast member's feet are in the room right now, or null when it is not on stage. */
    positionOf(id: string): { x: number; y: number } | null {
        const actor = this.actors.get(id);
        return actor?.sprite.active ? { x: actor.sprite.x, y: actor.sprite.y } : null;
    }

    /**
     * A staged actor (the Keeper, a cast member) as a body a direction can
     * move, or null when it is not on stage.
     */
    actorBody(id: string): CutsceneBody | null {
        const guest = keeperGuestBody(this.ctx, this.spec, id);
        if (guest !== undefined) return guest;
        const actor = this.actors.get(id);
        if (!actor?.sprite.active) return null;
        return cutsceneActorBody(this.ctx.scene, ms => this.ctx.director.wait(ms), actor, {
            get: () => this.facings.get(id) ?? 'down',
            set: direction => this.facings.set(id, direction),
        });
    }

    /** A cast member goes: a quick fade. */
    async leave(id: string): Promise<void> {
        const actor = this.actors.get(id);
        if (!actor) return;
        this.actors.delete(id);
        this.facings.delete(id);
        if (this.spec.cast?.find(candidate => candidate.id === id)?.silhouette) {
            await bounded(hideSilhouette(this.ctx.scene.tweens, actor.sprite, { still: motionReduced(this.ctx) }));
            actor.destroy();
            return;
        }
        await bounded(
            new Promise<void>(resolve => {
                this.ctx.scene.tweens.add({
                    targets: [actor.sprite, actor.shadow],
                    alpha: 0,
                    duration: 300,
                    onComplete: () => resolve(),
                });
            }),
        );
        actor.destroy();
    }

    /**
     * Light the stage's fire `offset` tiles from the Keeper's own tile
     * (`{ fire: 'lit' }`): it burns until `putOutFire` or `destroy`. One
     * already burning stays where it is.
     */
    async lightFire(offset: { x: number; y: number }): Promise<void> {
        if (this.fire?.burning) return;
        this.fire?.destroy();
        this.fire = null;
        const foot = { x: tileToWorld(this.ctx.bossTile.x + offset.x), y: tileToWorld(this.ctx.bossTile.y + offset.y) };
        const fire = await lightKeeperFire(this.ctx.scene, foot, { reducedMotion: () => motionReduced(this.ctx), loader: keeperFireLoader(this.ctx.scene) });
        // The scene ended, or the stage came down, while its art loaded.
        if (this.destroyed || this.ctx.isActive?.() === false) {
            fire.destroy();
            return;
        }
        this.fire = fire;
    }

    /** `{ fire: 'out' }`: the fire dies down; its cold ring stays until the stage comes down. */
    async putOutFire(): Promise<void> {
        await this.fire?.out();
    }

    /**
     * `{ hoard: 'hang' }`: hang the hoard round the Keeper's tile. One
     * already hanging stays as it is. `atOnce` hangs it already there.
     */
    async hangHoard(atOnce = false): Promise<void> {
        if (this.destroyed || this.hoard?.state === 'hanging') return;
        this.hoard?.destroy();
        this.hoard = null;
        const keeper = { x: tileToWorld(this.ctx.bossTile.x), y: tileToWorld(this.ctx.bossTile.y) };
        const hoard = await hangKeeperHoard(this.ctx.scene, keeper, DungeonConfig.TILE.TILE_SIZE, {
            reducedMotion: () => motionReduced(this.ctx),
            loader: keeperHoardLoader(this.ctx.scene),
            atOnce,
        });
        // The scene ended, or the stage came down, while its art loaded.
        if (this.destroyed || this.ctx.isActive?.() === false) {
            hoard.destroy();
            return;
        }
        this.hoard = hoard;
    }

    /** `{ hoard: 'lift' }`: send the hoard up (hung first, at once, when nothing hangs); the scene does not wait for it. */
    async liftHoard(): Promise<void> {
        if (this.hoard?.state !== 'hanging') await this.hangHoard(true);
        this.hoard?.lift();
    }

    /** The stage's hoard, for a spec; null before the first `{ hoard }`. */
    get hoardState(): KeeperHoard['state'] | null {
        return this.hoard?.state ?? null;
    }

    /** The stage's chains, for a spec; null before the first `{ chains }`. */
    get chains(): KeeperChains | null {
        return this.chainRig;
    }

    /**
     * Play a `{ chains }` direction on the bodies `bodies` names, and wait
     * while the chain reaches, bites, eases or falls. A body (or a body
     * anchor) that is not on stage is skipped.
     */
    async playChains(entry: KeeperChainsDirection, bodies: StagingBodies): Promise<void> {
        if (this.destroyed) return;
        this.chainRig ??= new KeeperChains(this.ctx.scene, { reducedMotion: () => motionReduced(this.ctx) });
        const rig = this.chainRig;
        let ms = 0;
        if (chainsDirectionBinds(entry, rig.bound(entry.chains))) {
            const target = keeperBody(bodies, entry.chains)?.joints?.() ?? null;
            const from = entry.from ?? 'keeper';
            let anchor: KeeperChainAnchor | null = null;
            if (isChainDirection(from)) anchor = { offView: from };
            else {
                const body = keeperBody(bodies, from)?.joints?.() ?? null;
                anchor = body ? { body } : null;
            }
            if (!target || !anchor) return;
            const state = entry.state && entry.state !== 'release' ? entry.state : 'slack';
            ms = rig.bind(entry.chains, target, anchor, { joint: entry.joint, state, reach: entry.reach !== false });
        } else if (entry.state) ms = rig.set(entry.chains, entry.state);
        if (ms > 0) await bounded(this.ctx.director.wait(ms));
    }

    destroy(): void {
        this.destroyed = true;
        for (const actor of this.actors.values()) actor.destroy();
        this.actors.clear();
        this.facings.clear();
        this.fire?.destroy();
        this.fire = null;
        this.hoard?.destroy();
        this.hoard = null;
        this.chainRig?.destroy();
        this.chainRig = null;
    }
}

/** The fire's art off the CDN through the story's own loaders: the stone ring prop, or the strip once shipped. */
function keeperFireLoader(scene: Phaser.Scene): KeeperFireArtLoader {
    return {
        ring: async () => ((await loadStoryProp(scene, 'campfire')) ? storyPropTextureKey('campfire') : null),
        strip: (key, path, frame) => loadStorySheet(scene, key, path, frame),
    };
}

/** The hoard's art off the CDN: the front door prop, and the festival's paper lantern (its whole sheet, hook and all: it hangs). */
function keeperHoardLoader(scene: Phaser.Scene): KeeperHoardArtLoader {
    return {
        art: async kind => {
            if (kind === 'door') return (await loadStoryProp(scene, 'doorDusk')) ? storyPropTextureKey('doorDusk') : null;
            return (await loadStoryImage(scene, LANTERN_ART.texture, LANTERN_ART.path, LANTERN_ART.loadTimeoutMs)) ? LANTERN_ART.texture : null;
        },
    };
}

/** Is Reduce motion on (the in-game setting, which defaults to the OS)? */
function motionReduced(ctx: BossEncounterContext): boolean {
    return ctx.reducedMotion?.() ?? prefersReducedMotion();
}

/**
 * The boss floor's stage for the runner's directions (`floor-staging.ts`):
 * the hero walks the grid, the Partner is `ctx.partnerBody`, the Keeper and
 * the cast are the stage's actors, and a walk's offset is from the Keeper's
 * tile. Every body walks (the boss floor resyncs the grid after the scene).
 */
function keeperStagingHost(ctx: BossEncounterContext, spec: KeeperSceneSpec, stage: KeeperStage | null): StagingHost {
    return {
        bodies: {
            hero: () => heroBody(ctx.player),
            partner: () => ctx.partnerBody?.() ?? null,
            // A story guest is the floor's, not the stage's: there after the Keeper has gone too.
            actor: id => stage?.actorBody(id) ?? keeperGuestBody(ctx, spec, id) ?? null,
        },
        origin: ctx.bossTile,
        director: ctx.director,
        camera: () => ctx.scene.cameras.main,
        reducedMotion: () => motionReduced(ctx),
        reframe: () => ctx.reframe?.(),
        panTarget: at => ctx.cameraTarget?.(at) ?? { x: at.x, y: at.y },
        // In the room, under every Pokémon and over their shadows (the particles' own under-layer).
        legendRings: (look, at) =>
            playLegendRings(ctx.scene, look, at, {
                frame: legendRingFrame(ctx.scene.cameras.main, 1),
                depth: DUNGEON_ACTOR_DEPTH - 0.5,
                scrollFactor: 1,
                reducedMotion: motionReduced(ctx),
            }).done,
    };
}

/**
 * Say a resolved block: consecutive lines share one dialog batch (so the box
 * and the portrait never blink between two sentences), and a direction
 * closes the batch, stages, and opens the next.
 */
async function sayBeats(
    ctx: BossEncounterContext,
    spec: KeeperSceneSpec,
    beats: readonly KeeperBeat[],
    stage: KeeperStage | null,
): Promise<void> {
    let batch: KeeperLine[] = [];
    let dark = false;
    let white = false;
    // A painted black (`{ black: true, backdrop }`), and what the block laid on it or in the room.
    let held: HeldBlack | null = null;
    const props: Phaser.GameObjects.Image[] = [];
    const cameos: CutsceneActor[] = [];
    const shades = new MemoryShades<HeldBlack>(ctx, motionReduced(ctx), { place: placeStoryActor, lightDepth: BACKDROP_UNDER_CAST_DEPTH });
    // The sky of wells (`{ sky }`), while it is up.
    let sky: SkyOfWells | null = null;
    const staging = newStagingState();
    const host = keeperStagingHost(ctx, spec, stage);
    const flush = async () => {
        if (batch.length === 0) return;
        const lines = batch;
        batch = [];
        await ctx.say(lines.map(line => lineFor(ctx, spec, line)));
    };
    try {
        for (const entry of beats) {
            if (ctx.isActive?.() === false) return;
            if (!isKeeperDirection(entry)) {
                batch.push(entry);
                continue;
            }
            await flush();
            if (isKeeperStagingDirection(entry)) await playStagingDirection(host, entry, staging);
            else if ('chains' in entry) await stage?.playChains(entry, host.bodies);
            else if ('fire' in entry) {
                if (entry.fire === 'lit') await bounded(stage?.lightFire(entry.at ?? KEEPER_FIRE_OFFSET) ?? Promise.resolve());
                else await bounded(stage?.putOutFire() ?? Promise.resolve());
            } else if ('hoard' in entry) {
                if (entry.hoard === 'hang') await bounded(stage?.hangHoard() ?? Promise.resolve());
                else await bounded(stage?.liftHoard() ?? Promise.resolve());
            } else if ('enter' in entry) await stage?.enter(entry.enter);
            else if ('leave' in entry) await stage?.leave(entry.leave);
            else if ('black' in entry) {
                if (entry.black && !dark && entry.backdrop) {
                    held = (await bounded(overBackdrop(ctx.scene, entry.backdrop, 700))) ?? null;
                    if (!held) await toBlack(ctx, true);
                } else if (entry.black && !dark && entry.memory) {
                    held = (await bounded(overBlack(ctx.scene, 700, { blankStage: true }))) ?? null;
                    if (!held) await toBlack(ctx, true);
                } else if (!entry.black && held) {
                    await Promise.all([bounded(shades.release(900)), liftHeld(held)]);
                    held = null;
                } else if (entry.black !== dark) await toBlack(ctx, entry.black);
                dark = entry.black;
            } else if ('prop' in entry) {
                const image = await bounded(layProp(ctx, stage, held, entry));
                if (image) props.push(image);
            } else if ('cameo' in entry) {
                const actor = held ? await bounded(stageCameo(ctx, held, entry.cameo)) : null;
                if (actor) cameos.push(actor);
            } else if ('silhouette' in entry) await bounded(shades.stand(held, entry.silhouette));
            else if ('shade' in entry) await bounded(shades.act(held, entry));
            else if ('ascend' in entry) {
                const sprite = ctx.player.sprite;
                if (sprite) {
                    await bounded(
                        ascendAsLight(ctx.scene, { sprite, shadow: ctx.player.shadow }, { reducedMotion: motionReduced(ctx) }),
                        ASCEND_DEADLINE_MS,
                    );
                }
            } else if ('sky' in entry) {
                if (entry.sky === 'away') {
                    if (sky) await bounded(sky.away());
                    sky = null;
                } else {
                    if (!sky) {
                        const raising = raiseSkyOfWells(ctx.scene, {
                            reducedMotion: () => motionReduced(ctx),
                            pulses: () => ctx.skyPulses?.() ?? null,
                        });
                        sky = (await bounded(raising)) ?? null;
                        // A sky that comes up after its deadline is nobody's: it goes as it arrives.
                        if (!sky) void raising.then(late => late.destroy(), () => undefined);
                    }
                    if (entry.sky === 'yours') await bounded(sky?.mark() ?? Promise.resolve());
                }
            } else if ('white' in entry) {
                if (entry.white !== white) await toWhite(ctx, entry.white);
                white = entry.white;
            } else if ('music' in entry) {
                if (entry.music) ctx.music.play(entry.music, { fadeInMs: 900, crossfadeMs: 900 });
                else void ctx.music.stop(900);
            } else if ('sfx' in entry) void ctx.sfx.play(entry.sfx);
            else if ('pause' in entry) await bounded(ctx.director.wait(entry.pause));
            else if ('credits' in entry) await rollCredits(ctx, spec, entry);
            else await askPrompt(ctx, spec, entry.prompt, entry.vow);
        }
        await flush();
    } finally {
        await bounded(fadeProps(ctx, props));
        if (held) {
            if (ctx.isActive?.() !== false) await liftHeld(held);
            else held.destroy();
        } else if (dark && ctx.isActive?.() !== false) await toBlack(ctx, false);
        for (const actor of cameos) actor.destroy();
        shades.dismiss();
        // The sky is the block's: still up at its end, the camera looks down again.
        if (sky) {
            if (ctx.isActive?.() !== false) await bounded(sky.away());
            sky.destroy();
        }
        if (white && ctx.isActive?.() !== false) await toWhite(ctx, false);
        // A pan is the block's: the scene's own framing takes the camera back.
        if (ctx.isActive?.() !== false) endStaging(host, staging);
    }
}

/** Lift a painted black and take it down, on a deadline. */
async function liftHeld(held: HeldBlack): Promise<void> {
    await bounded(held.lift(900));
    held.destroy();
}

/** Props go at a block's end: a quick fade, then gone. */
async function fadeProps(ctx: BossEncounterContext, props: Phaser.GameObjects.Image[]): Promise<void> {
    const live = props.filter(image => image.active);
    await Promise.all(
        live.map(
            image =>
                new Promise<void>(resolve => {
                    ctx.scene.tweens.add({ targets: image, alpha: 0, duration: 300, onComplete: () => resolve() });
                }),
        ),
    );
    for (const image of props) image.destroy();
}

/** The depth a room prop draws at: over the floor and the actors, under the dialog's own staging. */
const KEEPER_PROP_DEPTH = 8000;
/** A step, in room px: a prop stands this far in front of the Keeper, or (it has gone) ahead of the hero. */
const KEEPER_PROP_STEP_PX = 20;

/**
 * Lay a `{ prop }`: on the painting when one shows (at `at`, or its middle),
 * else in the room: where the Keeper stands, or over the hero's head. Null
 * when the prop is not on the CDN or there is nowhere to put it.
 */
async function layProp(
    ctx: BossEncounterContext,
    stage: KeeperStage | null,
    held: HeldBlack | null,
    entry: KeeperPropDirection,
): Promise<Phaser.GameObjects.Image | null> {
    if (held?.hasBackdrop) {
        const at = typeof entry.at === 'object' ? entry.at : { x: 160, y: 90 };
        return placeStoryProp(ctx.scene, held, entry.prop, at, { angle: entry.angle });
    }
    if (typeof entry.at === 'object' || !(await loadStoryProp(ctx.scene, entry.prop))) return null;
    if (ctx.isActive?.() === false) return null;
    const hero = ctx.player.sprite;
    // Over the hero's head for a gift; else where the Keeper stands, or (it
    // has gone) on the ground a step ahead of the hero.
    const keeper = entry.at === 'hero' ? null : stage?.positionOf('keeper');
    const point =
        entry.at === 'hero'
            ? { x: hero.x, y: hero.y - (hero.displayHeight || 24) }
            : keeper
              ? { x: keeper.x, y: keeper.y + KEEPER_PROP_STEP_PX }
              : { x: hero.x, y: hero.y - KEEPER_PROP_STEP_PX };
    // Its bottom on the ground it stands on, sorted with the actors by that
    // ground (a table in front of the Keeper hides its feet, not its face);
    // over the hero's head, above everyone.
    const image = ctx.scene.add
        .image(point.x, point.y, storyPropTextureKey(entry.prop))
        .setOrigin(0.5, 1)
        .setAngle(entry.angle ?? 0)
        .setDepth(entry.at === 'hero' ? KEEPER_PROP_DEPTH : dungeonActorDepth(point.y))
        .setAlpha(0);
    await new Promise<void>(resolve => {
        ctx.scene.tweens.add({ targets: image, alpha: 1, duration: 300, onComplete: () => resolve() });
    });
    return image;
}

/** Pin a cameo's sprite over the painting and glide it, if asked. The caller destroys it. */
async function stageCameo(ctx: BossEncounterContext, held: HeldBlack, cameo: KeeperCameo): Promise<CutsceneActor | null> {
    if (!held.hasBackdrop) return null;
    const actor = await ctx.spawn(cameo.species, ctx.bossTile).catch(() => null);
    if (!actor) return null;
    if (ctx.isActive?.() === false || !(await placeStoryActor(held, actor, cameo.at, { scale: cameo.scale, inMs: 700 }))) {
        actor.destroy();
        return null;
    }
    if (cameo.to) {
        actor.driver?.playWalk(stageDirection(cameo.to.x - cameo.at.x, cameo.to.y - cameo.at.y));
        void held.moveTo(actor.sprite, cameo.to, cameo.ms ?? 4000);
    }
    return actor;
}

/** Fade the room to white, or back from it (the farewell's bright fade). */
async function toWhite(ctx: BossEncounterContext, white: boolean): Promise<void> {
    if (white) await bounded(ctx.director.fadeToWhite(1600));
    else await bounded(ctx.director.fadeFromWhite(900));
}

/** Cut the camera to black, or bring it back, and wait for it (a deadline, never an event). */
async function toBlack(ctx: BossEncounterContext, black: boolean): Promise<void> {
    const camera = ctx.scene.cameras.main;
    const ms = black ? 700 : 900;
    if (black) camera.fadeOut(ms, 0, 0, 0);
    else camera.fadeIn(ms, 0, 0, 0);
    await bounded(ctx.director.wait(ms));
}

/**
 * A `{ credits }`: the roll, for as long as the player keeps it open (no
 * deadline: it is theirs to watch or close). A context with no roll to
 * open says the lines between its blocks instead.
 */
async function rollCredits(ctx: BossEncounterContext, spec: KeeperSceneSpec, entry: KeeperCreditsDirection): Promise<void> {
    if (ctx.rollCredits) {
        await ctx.rollCredits(entry.credits);
        return;
    }
    if (entry.credits.between.length > 0) await ctx.say(entry.credits.between.map(line => lineFor(ctx, spec, line)));
}

/**
 * A one-option prompt ("Show me."): asked through the party vote, recorded
 * nowhere. A `vow` one ("Keep it.") is asked on the Vow page.
 */
async function askPrompt(ctx: BossEncounterContext, spec: KeeperSceneSpec, promptKey: string, vow?: true): Promise<void> {
    await ctx.partyChoice({
        step: `prompt:${promptKey}`,
        promptKey,
        optionKeys: [KEEPER_PROMPT_OPTION],
        tieBreak: KEEPER_PROMPT_OPTION,
        speaker: keeperSpeaker(ctx, spec),
        ...(vow ? { vow } : {}),
    });
}

function choiceAsker(ctx: BossEncounterContext, spec: KeeperSceneSpec, who: KeeperSpeaker): StorySpeakerInfo {
    if (who === 'partner') return ctx.script.cast.partner;
    if (who === 'hero') return ctx.script.cast.hero;
    const member = keeperCastMember(spec, who);
    if (member) return { species: member.species, dexNo: member.dexNo, name: member.name ?? member.species };
    return keeperSpeaker(ctx, spec);
}

/**
 * Ask watch-or-skip before a key scene this save witnessed early (doc 68
 * §3.8), once per visit: a no-op with no offer on the context, or with the
 * answer already given (the outro after the intro asked). This client's own
 * story box, never the party vote: the offer is solo only, and the box is
 * the Keeper choice's own (keyboard, pad, touch; Enter and Space press an
 * option). A box that closed unanswered watches.
 */
export async function offerWitnessedSkip(ctx: BossEncounterContext): Promise<void> {
    const offer = ctx.witnessedSkip;
    if (!offer || offer.skipped !== null) return;
    const result = await ctx.say([ctx.script.choice(WITNESSED_SKIP_CHOICE_ID, WITNESSED_SKIP_PROMPT_KEY, [...WITNESSED_SKIP_OPTIONS])]);
    offer.skipped = result[WITNESSED_SKIP_CHOICE_ID] === 'skip';
}

/**
 * A block as this save hears it: its variants resolved, or nothing at all
 * when the player chose to skip a witnessed scene (`offerWitnessedSkip`).
 * Skipping drops the blocks (intro, challenge, outro, parting, after), with
 * their lines and their staging; the choices, their replies, the fight, the
 * reward and the beat writes all still happen.
 */
/**
 * The intro as this floor says it: a Hiding floor's peeks first when the
 * floor did not play them (`KeeperSceneSpec.peeks`), then the intro.
 */
export function introBlock(ctx: Pick<BossEncounterContext, 'peeksPlayed'>, spec: Pick<KeeperSceneSpec, 'intro' | 'peeks'>): KeeperBlock {
    if (!spec.peeks?.length || ctx.peeksPlayed) return spec.intro;
    return [...spec.peeks.flat(), ...spec.intro];
}

function heardBlock(ctx: BossEncounterContext, block: KeeperBlock, holds: (condition: KeeperCondition) => boolean): KeeperBeat[] {
    if (ctx.witnessedSkip?.skipped === true) return [];
    return resolveKeeperBlock(block, holds);
}

/** Ask a Keeper choice through the party vote; record it; say its reply. Null when the scene ended. */
async function askKeeperChoice(
    ctx: BossEncounterContext,
    spec: KeeperSceneSpec,
    choice: KeeperChoice,
    memory: KeeperMemory,
    stage: KeeperStage | null,
    holds: (condition: KeeperCondition) => boolean = () => false,
): Promise<string | null> {
    const active = () => ctx.isActive?.() !== false;
    // Skipped, not cancelled: the scene goes on.
    if (choice.skipWhen && holds(choice.skipWhen)) return '';
    const asker = choiceAsker(ctx, spec, choice.asker ?? 'keeper');
    const option = choice.local
        ? await askLocally(ctx, choice, asker)
        : await ctx.partyChoice({
              step: choice.id,
              promptKey: choice.promptKey,
              optionKeys: [...choice.options],
              tieBreak: 'seeded',
              speaker: asker,
              ...(choice.vow ? { vow: choice.vow } : {}),
          });
    if (!active()) return null;
    await memory.setChoice?.(choice.id, option);
    if (!active()) return null;
    await sayBeats(ctx, spec, choice.replies[option] ?? [], stage);
    return option;
}

/** A `local` choice: this client's own story box, never the party vote. The first option if the box closed unanswered. */
async function askLocally(ctx: BossEncounterContext, choice: KeeperChoice, asker: StorySpeakerInfo): Promise<string> {
    const line = ctx.script.choice(choice.id, choice.promptKey, [...choice.options], asker);
    if (choice.vow && line.choice) line.choice.vow = { watcher: keeperVowWatcher(ctx.script) };
    const result = await ctx.say([line]);
    const picked = result[choice.id];
    return picked && choice.options.includes(picked) ? picked : choice.options[0];
}

/** A lone guardian sprite that a slow CDN can never hold the scene hostage for. */
async function stageKeeper(ctx: BossEncounterContext): Promise<CutsceneActor | null> {
    let expired = false;
    const owned: { actor: CutsceneActor | null } = { actor: null };
    const work = ctx.spawnLoneBoss(ctx.bossTile).then(actor => {
        owned.actor = actor;
        if (expired || ctx.isActive?.() === false) {
            actor?.destroy();
            owned.actor = null;
            return null;
        }
        return actor;
    }).catch(() => null);
    const actor = await bounded(work);
    if (actor === undefined) {
        expired = true;
        owned.actor?.destroy();
        owned.actor = null;
    }
    return actor ?? null;
}

/**
 * The arrival, by mood. Resolves with the Keeper on screen and the screen
 * clear. Every mood ends its arrival on the reveal beat (`boss-reveal.ts`,
 * owner R11): the "!" over the Keeper and the mood's sound, at the moment
 * the Keeper is first seen, a body or not.
 */
async function arrive(ctx: BossEncounterContext, spec: KeeperSceneSpec): Promise<CutsceneActor | null> {
    const { director, music, sfx } = ctx;
    const entrance = () => {
        if (spec.entranceSfx) void sfx.play(spec.entranceSfx);
    };
    const reveal = (actor: CutsceneActor | null) => playRevealBeat(ctx, actor, KEEPER_REVEAL_CUES[spec.mood]);
    switch (spec.mood) {
        case 'loud': {
            void music.stop(300);
            entrance();
            director.rumble('heavy', { reducedMotion: motionReduced(ctx) });
            await bounded(director.flashWhite(2, 120, 90));
            await bounded(director.fadeToWhite(250));
            const actor = await stageKeeper(ctx);
            await bounded(director.fadeFromWhite(300));
            await reveal(actor);
            return actor;
        }
        case 'swift': {
            entrance();
            await bounded(director.fadeToWhite(200));
            const actor = await stageKeeper(ctx);
            await bounded(director.fadeFromWhite(200));
            director.rumble('light', { reducedMotion: motionReduced(ctx) });
            await reveal(actor);
            return actor;
        }
        case 'solemn': {
            void music.stop(900);
            await bounded(director.wait(900));
            entrance();
            await bounded(director.fadeToWhite(500));
            const actor = await stageKeeper(ctx);
            await bounded(director.wait(600));
            await bounded(director.fadeFromWhite(600));
            await reveal(actor);
            return actor;
        }
        case 'playful': {
            entrance();
            await bounded(director.fadeToWhite(250));
            const actor = await stageKeeper(ctx);
            await bounded(director.fadeFromWhite(250));
            await reveal(actor);
            if (actor) await bounded(director.emote(actor.sprite, '♪'));
            return actor;
        }
        case 'unseen': {
            // Invisible until it chooses not to be: a shimmer, then there.
            const actor = await stageKeeper(ctx);
            // A Keeper with no body (no sprite anywhere, or one a slow link
            // never delivered) still announces itself.
            entrance();
            if (actor) {
                actor.sprite.setAlpha(0);
                actor.shadow.setAlpha(0);
                await bounded(director.sparkle(actor.sprite, 6, 16, 500));
                await bounded(
                    new Promise<void>(resolve =>
                        ctx.scene.tweens.add({
                            targets: [actor.sprite, actor.shadow],
                            alpha: 1,
                            duration: 900,
                            onComplete: () => resolve(),
                        }),
                    ),
                );
            }
            await reveal(actor);
            return actor;
        }
        default: {
            // calm: no flash, the Keeper is just there when you look
            const actor = await stageKeeper(ctx);
            entrance();
            await reveal(actor);
            return actor;
        }
    }
}

/**
 * Before the fight. Resolves on a WHITE screen with the fight music up,
 * exactly like the template: the caller swaps in the real spawn and fades
 * back in.
 */
export async function playKeeperIntro(
    ctx: BossEncounterContext,
    spec: KeeperSceneSpec,
    memory: KeeperMemory = {},
): Promise<void> {
    if (ctx.isActive?.() === false) return;
    const bed = spec.ambience;
    if (bed) ctx.placeSound?.play(bed);
    try {
        await runKeeperIntro(ctx, spec, memory);
    } finally {
        // The fight (or the next scene) plays its own; the bed was the talk's.
        if (bed) ctx.placeSound?.stop(bed, { handBackMusic: false });
    }
}

async function runKeeperIntro(ctx: BossEncounterContext, spec: KeeperSceneSpec, memory: KeeperMemory): Promise<void> {
    const active = () => ctx.isActive?.() !== false;
    if (!active()) return;
    // Before the first spawn, so the Keeper's and the cast's loads carry
    // every one-shot the scene's `{ anim }` names.
    ctx.declareKeeperAnimations?.(spec);
    const { director, music, player } = ctx;
    const isCleared = (id: string) => ctx.progress?.isCleared(id) ?? false;
    if (ctx.progress) await ctx.progress.whenLoaded();
    const holds = await readKeeperConditions(spec, memory, isCleared);
    if (!active()) return;

    player.turnLocked = true;
    // Watch or skip, before anything of the scene plays (doc 68 §3.8).
    await offerWitnessedSkip(ctx);
    if (!active()) return;
    // The grey is there before anyone walks in (Latios holds it back).
    if (spec.wash === 'graypatch') ctx.setGraypatch(true);
    // The boss's own arrival track where it has one (`BOSS_INTRO_BGM`).
    const score = keeperSceneMusic(spec.mood, bossIntroRow(ctx.dungeonId));
    if (score.walkIn) void music.play(score.walkIn, { fadeInMs: 400, crossfadeMs: 300 });
    await bounded(Promise.all([
        ctx.walkAlliesTo(ctx.walkInTarget),
        player.cinematicWalkTo(ctx.walkInTarget.x, ctx.walkInTarget.y, 72),
    ]));
    if (!active()) return;
    await bounded(director.wait(250));

    const stage = new KeeperStage(ctx, spec);
    stage.adopt('keeper', await arrive(ctx, spec));
    try {
        if (!active()) return;
        // An arrival that cut the music, or left the floor's playing: the
        // Keeper's own track comes in as it speaks (`keeperSceneMusic`).
        if (score.firstLine && score.firstLine !== 'floor' && score.firstLine !== score.walkIn) {
            void music.play(score.firstLine, { fadeInMs: 700, crossfadeMs: 700 });
        }
        await stage.stagePresent();
        if (!active()) return;
        player.face('up');
        ctx.setEncounterStep?.('keeper.intro');
        await sayBeats(ctx, spec, heardBlock(ctx, introBlock(ctx, spec), holds), stage);
        if (!active()) return;

        if (spec.choice) {
            ctx.setEncounterStep?.('keeper.choice');
            if ((await askKeeperChoice(ctx, spec, spec.choice, memory, stage, holds)) === null) return;
        }

        if (spec.pass) {
            await playKeeperPass(ctx, spec, memory, stage, holds);
            return;
        }

        music.play(bossFightTrack(ctx.dungeonId) ?? BOSS_CUTSCENE_BGM.fight, { fadeInMs: 200 });
        ctx.setEncounterStep?.('keeper.challenge');
        await sayBeats(ctx, spec, heardBlock(ctx, spec.challenge, holds), stage);
        if (!active()) return;
        await bounded(director.stripeWipe(650));
        if (!active()) return;
        await bounded(director.fadeToWhite(450));
        director.clearStripes();
    } finally {
        stage.destroy();
    }
    // Caller: spawn the real Keeper, then fadeFromWhite()
}

/**
 * A `pass` scene's second half, inside the intro: the outro's lines, its
 * choice, the gift and the witness, then white and the floor passed.
 */
async function playKeeperPass(
    ctx: BossEncounterContext,
    spec: KeeperSceneSpec,
    memory: KeeperMemory,
    stage: KeeperStage,
    holds: (condition: KeeperCondition) => boolean,
): Promise<void> {
    const active = () => ctx.isActive?.() !== false;
    const { director, music, sfx } = ctx;
    // Nothing was fought, so nothing is reconciled: the calm legendary
    // scene's own track, not the reconciliation theme (`BOSS_CUTSCENE_BGM.pass`).
    music.play(BOSS_CUTSCENE_BGM.pass, { fadeInMs: 400, crossfadeMs: 400 });
    ctx.setEncounterStep?.('keeper.outro');
    await sayBeats(ctx, spec, heardBlock(ctx, spec.outro, holds), stage);
    if (!active()) return;
    if (spec.outroChoice) {
        ctx.setEncounterStep?.('keeper.outro-choice');
        if ((await askKeeperChoice(ctx, spec, spec.outroChoice, memory, stage, holds)) === null) return;
    }
    if (spec.reward) {
        await sayKeeperReward(ctx, spec.reward);
        if (!active()) return;
    }
    if (spec.results) ctx.setResultsHeading?.(spec.results);
    await sayBeats(ctx, spec, heardBlock(ctx, [...(spec.parting ?? []), ...(spec.after ?? [])], holds), stage);
    if (!active()) return;
    void sfx.play('EVT_CH01_Transition');
    await bounded(director.fadeToWhite(500));
    if (!active()) return;
    await ctx.passWithoutFight();
    if (!active()) return;
    await bounded(music.stop(900));
}

/**
 * The Keeper's gift: paid and said on the first clear, and on a later one
 * the line that says it went to that clear (owner 2026-12-06).
 */
async function sayKeeperReward(ctx: BossEncounterContext, reward: KeeperReward): Promise<void> {
    const paid = payStoryReward(ctx, reward.share);
    if (paid) void ctx.sfx.play('DUN_Money');
    await ctx.say([paid ? ctx.script.with(paid).narrator(reward.key) : ctx.script.narrator(BOSS_REWARD_GIVEN_KEY)]);
}

/** After the win: the Keeper's last word, its gift, and the witness. */
export async function playKeeperOutro(
    ctx: BossEncounterContext,
    spec: KeeperSceneSpec,
    memory: KeeperMemory = {},
): Promise<StoryTextResult> {
    const active = () => ctx.isActive?.() !== false;
    if (!active()) return {};
    ctx.declareKeeperAnimations?.(spec);
    const { director, music, sfx, player } = ctx;
    const isCleared = (id: string) => ctx.progress?.isCleared(id) ?? false;
    const holds = await readKeeperConditions(spec, memory, isCleared);
    if (!active()) return {};

    player.turnLocked = true;
    // Asked here only when the intro never asked (a no-op after it did).
    await offerWitnessedSkip(ctx);
    if (!active()) return {};
    await bounded(director.wait(600));
    await bounded(director.fadeToWhite(700));
    if (!active()) return {};
    // Each boss's own after-battle track (`BOSS_OUTRO_BGM`, owner playtest
    // 2026-11-29: every outro played Bidoof's); the template's for a boss
    // without a row.
    music.play(bossOutroTrack(ctx.dungeonId) ?? BOSS_CUTSCENE_BGM.heartwarming, { fadeInMs: 400, crossfadeMs: 400 });
    const stage = new KeeperStage(ctx, spec);
    stage.adopt('keeper', await stageKeeper(ctx));
    try {
        if (!active()) return {};
        await stage.stagePresent();
        if (!active()) return {};
        player.face('up');
        await bounded(director.fadeFromWhite(700));
        if (!active()) return {};
        ctx.setEncounterStep?.('keeper.outro');
        // The heal beat: the grey lifts off the arena as the Keeper lets go.
        if (spec.wash === 'graypatch') await bounded(ctx.healGraypatch(2200));
        if (!active()) return {};
        await sayBeats(ctx, spec, heardBlock(ctx, spec.outro, holds), stage);
        if (!active()) return {};
        if (spec.outroChoice) {
            ctx.setEncounterStep?.('keeper.outro-choice');
            if ((await askKeeperChoice(ctx, spec, spec.outroChoice, memory, stage, holds)) === null) return {};
        }
        if (spec.reward) {
            await sayKeeperReward(ctx, spec.reward);
            if (!active()) return {};
        }
        if (spec.results) ctx.setResultsHeading?.(spec.results);
        if (spec.parting) {
            ctx.setEncounterStep?.('keeper.parting');
            await sayBeats(ctx, spec, heardBlock(ctx, spec.parting, holds), stage);
            if (!active()) return {};
        }
        void sfx.play('EVT_CH01_Transition');
        await bounded(director.fadeToWhite(500));
    } finally {
        stage.destroy();
    }
    if (!active()) return {};
    await bounded(director.wait(300));
    await bounded(director.fadeFromWhite(500));
    if (!active()) return {};
    await sayBeats(ctx, spec, heardBlock(ctx, spec.after ?? [], holds), null);
    await bounded(music.stop(1200));
    return {};
}
