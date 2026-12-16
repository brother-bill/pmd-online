import Phaser from 'phaser';
import type { ActCompleteData } from '../../../story/ui/dialog/act-complete-dialog/act-complete-dialog.component';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { BACKDROP_UNDER_CAST_DEPTH, castLines, lightScene, overBlack, sceneLine, sceneThought, type HeldBlack, type SceneCastMember, type SceneLine } from '../../../story/scenes/story-staging';
import { overBackdrop, placeStoryProp, type StoryBackdrop } from '../../../story/scenes/story-backdrops';
import { stageDirection, type CutsceneAnimationDecl, type StageActor, type StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { CUTSCENE_WALK_ANIMATIONS, LITTLE_DANCE_ANIMATIONS, SPRITE_STILL_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { offViewClearancePx } from '../../../../shared/lib/cutscene-stage/off-view';
import { spriteVariantFor } from '../../../../shared/lib/sprites/sprite-variant';
import { setPokemonBaseTint } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { fadeCameraOut } from '../../../../core/scenes/base/camera-fade';
import { quietOnCancel } from '../../../../core/scenes/base/scene-load-cancelled';
import { CAMERA_FADE_EVENTS } from '../../../../core/scenes/base/camera-fade-events';
import type { StoryScript } from '../../../story/lib/story-script';
import { CRACKED_BELL_HANG, OLD_WELL_POINT } from './square-old-well';
import { oldWellMark } from './act2-well-cutscene';
import type { Act2SquareContext } from './act2-square-cutscenes';
import type { Act3SquareContext } from './act3-square-cutscenes';
import { BELL_RING_SFX, type THIRD_VOW_OPTIONS } from '../../../dungeon/scenes/keeper-scenes.act4';
import { storySfxKey } from '../../../story/config/story-sound.config';
import { SILHOUETTE_LOOK, silhouetteGlow } from '../../../../shared/lib/cutscene-stage/memory-shades';
import { riseVoices, type RisingVoices } from '../../../../shared/lib/cutscene-stage/rising-voices';
import { jirachiStageClears } from './jirachi-week-cutscene';
import { CHIME_POST_STATION } from './act2-square-cutscenes';
import { cueLines, pairRoles, paintingAnimations, paintingRole, PaintingCast, type LineCues, type PaintingMark, type PaintingRole } from './painting-cast';
import { storyMapCues, type StoryMapCue } from '../../lib/story-map/story-map';
import { STORY_MAP_STEPS } from '../../lib/story-map/story-map-views';
import { TM_KECLEON_CAST, TM_KECLEON_COAT } from '../../../../shared/config/shops/kecleon-shop.config';
import { HILL_SET, raiseHillSet, type HillSet } from './hill-set';

// stage-audit: features/town/scenes/hub-world/act4-walk-cutscene.spec.ts
// stage-audit: features/town/scenes/hub-world/act4-stone-hill-cutscene.spec.ts
// stage-audit: features/town/scenes/hub-world/square-old-well.spec.ts
// stage-audit: features/town/scenes/hub-world/act4-post-cutscene.spec.ts
// stage-audit: features/town/scenes/hub-world/act4-return-cutscene.spec.ts

/**
 * Act 4's square scenes, Movements 0 to 2 (doc 71 §3 to §5):
 *
 * - A4-0a "Two seats": Tyranitar on the crossroads stone, Starly, the map's
 *   margin note, and "Come with us." to "Yes. Come.": Tyranitar walks the
 *   Paths and the Chasm as a guest ally from here (`story-guests.ts`, doc
 *   71 §15 item 5). Staged on the square: Tyranitar on the stone, the pair
 *   below it, Starly flying in to perch on his head for the rest of the
 *   scene, the map held up by the hero, Tyranitar looking up at the bird
 *   on "Bird stays.", and the camera on the gate for the road
 *   (`playTwoSeats`).
 * - A4-1a "Harrowfield": since R85 the square hands it to Harrowfield's own
 *   map (`harrowfield-region-cutscene.ts`, with these lines), which tells it
 *   and sends the player back; `playHarrowfield` is the telling over the
 *   Harrowfield painting (§15 item 2) the square falls back to while the
 *   village's painting will not load, its people on it
 *   (`HARROWFIELD_STAGING`). The shrine carrot is the beat having played.
 * - A4-1c "Hold it for me": that night, under a night grade, to "At the End
 *   of the Day" (§12). Staged on the square's hill: the pair side by side,
 *   their backs to the camera (`playHoldIt`).
 * - A4-2a "Lastlight": since R85 the square hands it to Lastlight's own map
 *   (`region/lastlight-region-cutscenes.ts`, with these lines), which tells
 *   it and sends the player back; `playLastlight` is the telling over the
 *   Lastlight painting (§15 item 2) the square falls back to while the
 *   outpost's painting will not load, Kirlia's board on the road and
 *   Lampent, Kirlia, Spiritomb and the pair on it (`LASTLIGHT_STAGING`).
 * - Kirlia and the three masks, after the third Path: handed to Lastlight's
 *   map as A4-2a is; `playMasks` is the fallback over Lastlight's painting,
 *   the masks laid on the road.
 *
 * Part 2 (doc 71 §7, §9, §10):
 * - A4-4b "The walk to the gate": the town, a line each, on the game day
 *   after the festival; Ho-Oh's cracked bell on the well (`faraway-ember`).
 *   Staged on the square: the pair walks from the walker to the gate past
 *   the Old Well, Tyranitar a step behind them (doc 71 §3: he comes), the
 *   keepers turn at their stations and the rest of the town lines the road
 *   (`playWalk`).
 * - A4-6b "Three seats": the hill at dusk, on the square's own hill as A1-6
 *   set it (`hill-set.ts`, doc 71 §15 item 13): Tyranitar and Starly in the
 *   first place and Alakazam walking up to the middle one
 *   (`THREE_SEATS_MARKS`), with `alakazam-charter`'s extra exchange.
 * - A4-6c "The Return": staged at the Old Well at dusk (`RETURN_WELL_STAGING`):
 *   the walker hidden, the Partner on the rim, the town's voices rising out
 *   of the well as lines on screen, each after its speaker's name
 *   (`ACT4_RETURN_VOICE_CAST`, `rising-voices.ts`), the hero's kitchen on
 *   a blank stage with the choice to go back (`RETURN_CROSSING_CHOICE`), the
 *   bell heard, then the hero down the hill path with it ringing; then the
 *   square's hill (A1-6's set) with the pair sitting on it and the tail
 *   flame (`RETURN_HILL_MARKS`), Vow 3's echo; then the act card
 *   (`ACT4_COMPLETE_CARD`).
 * - The epilogue (A4-7a to A4-7d): Nib's name (over the guild hall
 *   painting, the guild on it: `NAMES_STAGING`), the post (`chime-post`,
 *   staged at the party post: Chime across the square from the gate, the
 *   pair before the counter, Zangoose stepping out for the handover,
 *   `POST_STAGING`), Evensong (over the Partner's town at dusk), and Ho-Oh at
 *   the well at dusk. Staged on the square: the pair before the well, Ho-Oh
 *   flying in over the cracked bell and off the top of the frame again
 *   (`playWell`).
 *
 * Every painting is on the CDN (`story-backdrops.ts`); plain black shows only
 * while one fails to load.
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
    tmshop: TM_KECLEON_CAST,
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
    // Someone small (doc 71 §17 Q1): a Togepi then, a Togekiss now. Its tag
    // is a description, not a proper name, so it is translated where the
    // lines are built (`ACT4_SQUARE_NAME_KEYS`).
    togekiss: { species: 'Togekiss', dexNo: 468 },
    hooh: { species: 'Ho-Oh', dexNo: 250 },
    // Owner playtest 2026-11-29 (doc 71 §23): the shadow on the hill at A4-1c,
    // and Uxie's voice at the well at A4-6c, saying why the hero came back.
    pecharunt: { species: 'Pecharunt', dexNo: 1025 },
    uxie: { species: 'Uxie', dexNo: 480 },
} as const satisfies Record<string, SceneCastMember>;

export const ACT4_SQUARE_DEX_NOS = [...new Set(Object.values(ACT4_SQUARE_CAST).map(member => member.dexNo))];

/**
 * The town's voices out of the well at A4-6c who are not in the square's own
 * cast (story consistency report 2026-11-29, §8: fourteen unnamed boxes in a
 * row read as noise, not as the town calling). Each line is said by its
 * speaker, by name (rising out of the well as lines on screen, so with no
 * face since doc 71 §15 item 13); nobody here is staged. Whiscash,
 * Kecleon, Magnemite, Sableye, Chime and Miltank speak from
 * `ACT4_SQUARE_CAST`. Kept apart so only the Return warms these portraits
 * (`ACT4_RETURN_DEX_NOS`).
 */
export const ACT4_RETURN_VOICE_CAST = {
    lapras: { species: 'Lapras', dexNo: 131 },
    hoothoot: { species: 'Hoothoot', dexNo: 163 },
    pachirisu: { species: 'Pachirisu', dexNo: 417 },
    lugia: { species: 'Lugia', dexNo: 249 },
    raikou: { species: 'Raikou', dexNo: 243 },
    okidogi: { species: 'Okidogi', dexNo: 1014 },
    ogerpon: { species: 'Ogerpon', dexNo: 1017 },
    jirachi: { species: 'Jirachi', dexNo: 385 },
} as const satisfies Record<string, SceneCastMember>;

/** What the Return warms: the square's cast and the town's voices. */
export const ACT4_RETURN_DEX_NOS = [...new Set([...ACT4_SQUARE_DEX_NOS, ...Object.values(ACT4_RETURN_VOICE_CAST).map(member => member.dexNo)])];

/**
 * Speakers with no single face, by line-table id → the i18n key of the name
 * the box shows (`StoryScript.voice`: the "?" portrait). A4-7a's "Everyone"
 * says Nib's name all together (doc 71: "**Everyone:** Nib."). Nobody here is
 * staged, so none of them is in `ACT4_SQUARE_CAST`.
 */
/** Cast members whose tag is a translated description rather than a proper name or species. */
export const ACT4_SQUARE_NAME_KEYS = {
    togekiss: 'story.speaker.someone_small',
} as const satisfies Partial<Record<keyof typeof ACT4_SQUARE_CAST, string>>;

export const ACT4_SQUARE_VOICES = {
    everyone: 'story.speaker.everyone',
} as const satisfies Record<string, string>;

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
/** The hero's own mind (doc 14 §4a): thought, not said. */
const heroThinks = sceneThought('hero');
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
const uxie = sceneLine('uxie');
const everyone = sceneLine('everyone');

export const ACT4_SQUARE_LINES = {
    // A4-0a
    twoSeats: {
        // R60: what happened to Alakazam, said before anyone speaks.
        open: [narrator('story.act4.two-seats.open.1'), narrator('story.act4.two-seats.open.2')],
        starly: [starly('story.act4.two-seats.1', 'Happy'), tyranitar('story.act4.two-seats.2'), narrator('story.act4.two-seats.3')],
        map: [
            partner('story.act4.two-seats.4'),
            tyranitar('story.act4.two-seats.5'),
            tyranitar('story.act4.two-seats.6'),
            hero('story.act4.two-seats.7'),
            tyranitar('story.act4.two-seats.8'),
        ],
        margin: [narrator('story.act4.two-seats.9'), partner('story.act4.two-seats.10', 'Sad'), tyranitar('story.act4.two-seats.11')],
        // Doc 71 §3, verbatim: he comes, and the bird stays.
        come: [
            partner('story.act4.two-seats.come.1'),
            tyranitar('story.act4.two-seats.come.2'),
            starly('story.act4.two-seats.come.3', 'Happy'),
            tyranitar('story.act4.two-seats.come.4'),
        ],
        // R30, R60: a wordless beat, then the act's job said out loud: where everything went, and that they go to fetch it.
        plain: [
            narrator('story.act4.two-seats.plain.0'),
            tyranitar('story.act4.two-seats.plain.1', 'Teary-Eyed'),
            partner('story.act4.two-seats.plain.2', 'Sad'),
            partner('story.act4.two-seats.plain.3', 'Teary-Eyed'),
            partner('story.act4.two-seats.plain.4', 'Determined'),
            tyranitar('story.act4.two-seats.plain.5', 'Teary-Eyed'),
            hero('story.act4.two-seats.plain.6', 'Determined'),
        ],
        road: [narrator('story.act4.two-seats.road.1'), narrator('story.act4.two-seats.road.2')],
    },
    // A4-1a
    harrowfield: {
        open: [narrator('story.act4.harrowfield.open.1')],
        carrot: [
            miltank('story.act4.harrowfield.1'),
            miltank('story.act4.harrowfield.2', 'Happy'),
            // R60: why a carrot matters, before it goes in the bag.
            partner('story.act4.harrowfield.2b'),
            narrator('story.act4.harrowfield.3'),
        ],
        /**
         * Owner 2026-11-29: the buyer's work felt before Kirlia names it. One
         * purple link by the stone, joined to nothing, gone when reached for.
         */
        link: [narrator('story.act4.harrowfield.link.1'), heroThinks('story.act4.harrowfield.link.2', 'Doubtful')],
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
        open: [narrator('story.act4.hold-it.open.1'), narrator('story.act4.hold-it.open.2')],
        // R31: what Calyrex said, said again, before the bell is offered.
        remind: [
            partner('story.act4.hold-it.remind.1', 'Sad'),
            partner('story.act4.hold-it.remind.2'),
            partner('story.act4.hold-it.remind.3', 'Sad'),
            hero('story.act4.hold-it.remind.4', 'Teary-Eyed'),
            partner('story.act4.hold-it.remind.5', 'Teary-Eyed'),
            narrator('story.act4.hold-it.remind.6'),
        ],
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
        // Pecharunt, before the Chasm (doc 71 §23): a round shadow at the
        // edge of the lamplight, watching the bell, and a giggle.
        shadow: [
            narrator('story.act4.hold-it.shadow.0'),
            narrator('story.act4.hold-it.shadow.1'),
            partner('story.act4.hold-it.shadow.2', 'Surprised'),
            narrator('story.act4.hold-it.shadow.3'),
            hero('story.act4.hold-it.shadow.4'),
            partner('story.act4.hold-it.shadow.5', 'Determined'),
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
            // R60: who the three answer to, and what the player does next.
            kirlia('story.act4.lastlight.8', 'Worried'),
            // Owner 2026-11-29 (report §6 change 5): how Kirlia knows the name.
            kirlia('story.act4.lastlight.8b', 'Sad'),
            kirlia('story.act4.lastlight.9'),
            // The mochi in plain words (doc 71 §23), and the hero's wrong guess, corrected.
            kirlia('story.act4.lastlight.9b', 'Sad'),
            kirlia('story.act4.lastlight.9c'),
            hero('story.act4.lastlight.9d'),
            kirlia('story.act4.lastlight.9e', 'Worried'),
            partner('story.act4.lastlight.10', 'Sad'),
            kirlia('story.act4.lastlight.11'),
            kirlia('story.act4.lastlight.12'),
        ],
    },
    // After the third Path (doc 71 §5): Kirlia and the masks.
    masks: {
        open: [narrator('story.act4.masks.open.1')],
        talk: [kirlia('story.act4.masks.1', 'Sad'), kirlia('story.act4.masks.2'), partner('story.act4.masks.3', 'Determined')],
    },
    // A4-4b
    walk: {
        open: [
            narrator('story.act4.walk.open.1'),
            narrator('story.act4.walk.open.2'),
            // R60: where they are going today, and what it costs.
            partner('story.act4.walk.open.3', 'Sad'),
            partner('story.act4.walk.open.4', 'Teary-Eyed'),
            hero('story.act4.walk.open.5'),
            partner('story.act4.walk.open.6', 'Sad'),
        ],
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
        // R60: why Alakazam is here at all; R30: Tyranitar, with nothing to say.
        open: [
            narrator('story.act4.three-seats.open.1'),
            narrator('story.act4.three-seats.open.2'),
            narrator('story.act4.three-seats.open.3'),
            narrator('story.act4.three-seats.open.4'),
            tyranitar('story.act4.three-seats.open.5', 'Teary-Eyed'),
            // R34: Silenced mid-sentence on the mountain ("You know how I feel
            // about"), he finishes it first. Charizard said he thinks a brave
            // thing is a sentence you finish.
            alakazam('story.act4.three-seats.finish'),
        ],
        talk: [
            alakazam('story.act4.three-seats.1'),
            tyranitar('story.act4.three-seats.2'),
            narrator('story.act4.three-seats.3'),
            tyranitar('story.act4.three-seats.4'),
            alakazam('story.act4.three-seats.5'),
        ],
        pay: [alakazam('story.act4.three-seats.pay.1'), tyranitar('story.act4.three-seats.pay.2')],
        // R60: whose the empty place is.
        close: [narrator('story.act4.three-seats.close.1'), narrator('story.act4.three-seats.close.2')],
    },
    // A4-6c
    return: {
        // R60: how long the hero has been gone.
        open: [narrator('story.act4.return.open.1'), narrator('story.act4.return.open.2'), narrator('story.act4.return.open.3')],
        // The town, by name (report §8): each voice in its speaker's own tic,
        // risen out of the well as lines on screen (`rising-voices.ts`), never a box.
        voices: [
            whiscash('story.act4.return.voice.1', 'Happy'),
            sceneLine('kecleon')('story.act4.return.voice.2'),
            sceneLine('magnemite')('story.act4.return.voice.3'),
            sceneLine('lapras')('story.act4.return.voice.4'),
            sceneLine('hoothoot')('story.act4.return.voice.5'),
            sceneLine('pachirisu')('story.act4.return.voice.6', 'Surprised'),
            sableye('story.act4.return.voice.7', 'Happy'),
            chime('story.act4.return.voice.8', 'Happy'),
            miltank('story.act4.return.voice.9', 'Happy'),
            sceneLine('lugia')('story.act4.return.voice.10'),
        ],
        raikouRunning: [sceneLine('raikou')('story.act4.return.voice.raikou.running', 'Determined')],
        raikouWaiting: [sceneLine('raikou')('story.act4.return.voice.raikou.waiting', 'Determined')],
        voicesEnd: [
            sceneLine('okidogi')('story.act4.return.voice.11', 'Determined'),
            sceneLine('ogerpon')('story.act4.return.voice.12', 'Happy'),
            sceneLine('jirachi')('story.act4.return.voice.13'),
        ],
        // Said in a box while the risen voices hold above the well: the player's continue lets them go.
        lighthouse: [narrator('story.act4.return.lighthouse.1')],
        narration: [
            narrator('story.act4.return.narration.1'),
            narrator('story.act4.return.narration.2'),
            narrator('story.act4.return.narration.3'),
            narrator('story.act4.return.narration.4'),
        ],
        // The reunion's cause, said (doc 71 §23): Uxie's second rule, and why
        // it was held back; then the hero's side of it, the moment and the cost.
        why: [
            narrator('story.act4.return.why.0'),
            uxie('story.act4.return.why.1'),
            // Report §8.2: Uxie's rule would charge the hero their memories
            // again. It does not, and Uxie says why: the holding pays.
            uxie('story.act4.return.why.1b'),
            uxie('story.act4.return.why.2', 'Sad'),
            partner('story.act4.return.why.3', 'Teary-Eyed'),
        ],
        across: [
            narrator('story.act4.return.across.1'),
            narrator('story.act4.return.across.2'),
            narrator('story.act4.return.across.3'),
            narrator('story.act4.return.across.4'),
        ],
        // The hero's own choice to go back (report §8.2: "The hero makes no
        // choice"): a tone choice, line-swap only (`RETURN_CROSSING_CHOICE`).
        // All narration, as the rest of the kitchen: a line of the hero's own
        // would frame the camera on the silhouette, which is pinned to the
        // screen, and move it off the well behind the black.
        go: [narrator('story.act4.return.across.reply.go')],
        look: [narrator('story.act4.return.across.reply.look')],
        wait: [narrator('story.act4.return.across.reply.wait')],
        leave: [narrator('story.act4.return.across.5'), narrator('story.act4.return.across.6')],
        // Heard first, at the well; then seen, coming down the hill path.
        bell: [narrator('story.act4.return.bell.1')],
        arrive: [narrator('story.act4.return.bell.2')],
        hill: [narrator('story.act4.return.hill.1'), narrator('story.act4.return.hill.2')],
        // R30: the two of them, with nothing to say yet.
        seen: [partner('story.act4.return.seen.1', 'Crying'), hero('story.act4.return.seen.2', 'Teary-Eyed')],
        remember: [partner('story.act4.return.vow.remember', 'Happy')],
        thanks: [partner('story.act4.return.vow.thanks', 'Happy')],
        count: [partner('story.act4.return.vow.count', 'Joyous')],
        // R61: the dance the Partner kept, from the festival (A4-4a) and the farewell.
        dance: [partner('story.act4.return.dance.1', 'Happy'), narrator('story.act4.return.dance.2'), partner('story.act4.return.dance.3', 'Joyous')],
    },
    // A4-7a
    names: {
        // R60: whose name it is, and where it went.
        open: [narrator('story.act4.names.open.1'), narrator('story.act4.names.open.2')],
        call: [ampharos('story.act4.names.1'), everyone('story.act4.names.2'), narrator('story.act4.names.3')],
        nib: [nib('story.act4.names.4', 'Surprised'), sableye('story.act4.names.4b', 'Teary-Eyed')],
        nickname: [nib('story.act4.names.5', 'Happy')],
        gang: [sableye('story.act4.names.6', 'Happy'), zangoose('story.act4.names.7')],
    },
    // A4-7b
    post: {
        // R60: why Chime is free to come back.
        open: [narrator('story.act4.post.open.1'), narrator('story.act4.post.open.2')],
        // #5072 R63: the apology Chime could not make by name at A3-3d, made first.
        bell: [chime('story.act4.post.1', 'Surprised'), chime('story.act4.post.1b', 'Sad'), chime('story.act4.post.2', 'Happy')],
        forgive: [partner('story.act4.post.forgive.1', 'Sad'), narrator('story.act4.post.forgive.2')],
        blame: [partner('story.act4.post.blame.1'), narrator('story.act4.post.blame.2'), partner('story.act4.post.blame.3')],
        silent: [narrator('story.act4.post.silent.1'), partner('story.act4.post.silent.2')],
        ask: [chime('story.act4.post.3', 'Worried')],
        handover: [zangoose('story.act4.post.4'), narrator('story.act4.post.5'), zangoose('story.act4.post.6', 'Happy')],
        count: [chime('story.act4.post.7', 'Joyous'), narrator('story.act4.post.close.1')],
    },
    // A4-7c
    evensong: {
        // R60: the town came back, and its years did not.
        open: [narrator('story.act4.evensong.open.1'), narrator('story.act4.evensong.open.2')],
        // R61: the dance, in the Partner's own town now.
        lane: [
            narrator('story.act4.evensong.lane.1'),
            slurpuff('story.act4.evensong.slurpuff.1', 'Happy'),
            narrator('story.act4.evensong.lane.1b'),
            partner('story.act4.evensong.lane.1c', 'Happy'),
            narrator('story.act4.evensong.lane.2'),
        ],
        // #5072 R56: Darkrai said nobody knew Evensong was there (A3-5b).
        lamps: [
            persian('story.act4.evensong.persian.1'),
            narrator('story.act4.evensong.darkrai.1'),
            partner('story.act4.evensong.darkrai.2', 'Teary-Eyed'),
        ],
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
            partner('story.act4.evensong.step.9', 'Crying'),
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
        // R31: where the cracked bell came from.
        open: [narrator('story.act4.well.open.1'), narrator('story.act4.well.open.2')],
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
    /** Say a line to a screen reader, politely: the Return's risen voices, which are canvas text. */
    announce(text: string): void;
}

/** What the post asks (A4-7b, doc 71 §13.2): a tone choice; only Zangoose's line follows. */
export const CHIME_POST_CHOICE = {
    id: 'chime-post',
    prompt: 'story.act4.post.ask',
    options: ['yours', 'zangoose', 'point'] as const,
} as const;

/**
 * What the hero does in the kitchen when the bell rings (A4-6c, report §8):
 * a tone choice; every answer goes back, and only its own line follows.
 */
export const RETURN_CROSSING_CHOICE = {
    id: 'return-crossing',
    prompt: 'story.act4.return.across.ask',
    options: ['go', 'look', 'wait'] as const,
} as const;
export type ReturnCrossing = (typeof RETURN_CROSSING_CHOICE.options)[number];

/** Act 4's card (doc 71 A4-6c), opened by the square after the Return: the end of the first campaign. */
export const ACT4_COMPLETE_CARD: ActCompleteData = {
    titleKey: 'story.campaign.act4.card.title',
    momentKeys: ['story.campaign.act4.card.moment.1', 'story.campaign.act4.card.moment.2', 'story.campaign.act4.card.moment.3'],
    nextKey: 'story.campaign.act4.card.next',
};

function linesFor(ctx: Act2SquareContext): (table: readonly SceneLine[]) => StoryLine[] {
    return act4SquareLines(ctx.script, ctx.speciesName);
}

/**
 * Resolve one of `ACT4_SQUARE_LINES`' tables: a voice (`ACT4_SQUARE_VOICES`)
 * speaks with the "?" face and its name, everyone else as `castLines` has it.
 */
export function act4SquareLines(
    script: StoryScript,
    speciesName: (species: string) => string,
): (table: readonly SceneLine[]) => StoryLine[] {
    const named = { togekiss: { ...ACT4_SQUARE_CAST.togekiss, name: script.t(ACT4_SQUARE_NAME_KEYS.togekiss) } };
    const cast = castLines(script, { ...ACT4_SQUARE_CAST, ...ACT4_RETURN_VOICE_CAST, ...named }, speciesName);
    const voices: Readonly<Record<string, string>> = ACT4_SQUARE_VOICES;
    return table =>
        table.map(line => {
            const nameKey = Object.hasOwn(voices, line.who) ? voices[line.who] : undefined;
            return nameKey ? script.voice(nameKey)(line.key) : cast([line])[0];
        });
}

/**
 * A cast a scene told over its painting stands there (`PaintingCast`): who
 * and where, what they load, and what they do as each block opens (awaited:
 * a walk on, a turn) and as each of its lines shows (a glyph, a turn; never
 * awaited, a cue never holds the box).
 */
interface ToldCast<K extends string> {
    roles: Readonly<Partial<Record<K, PaintingRole>>>;
    animations: CutsceneAnimationDecl;
    before?(cast: PaintingCast<K>, block: number, held: HeldBlack): Promise<void> | void;
    cues?(cast: PaintingCast<K>, block: number, held: HeldBlack): LineCues;
}

/**
 * Tell a scene over the place's painting, as Act 3 tells Halfturn: the
 * lines, then the painting lifts (`story-backdrops.ts`; plain black only
 * when it fails to load). `dress` lays props as a block opens (fire and
 * forget); `cast` stands the speakers on the painting first (owner R5).
 */
async function toldOverBackdrop<K extends string = never>(
    ctx: Act2SquareContext,
    blocks: readonly (readonly SceneLine[])[],
    backdrop: StoryBackdrop,
    opts: {
        dress?: (held: HeldBlack, block: number) => void;
        cast?: ToldCast<K>;
        /** The scene's map step (`STORY_MAP_STEPS`): the map on screen on the lines that talk about it. */
        map?: Readonly<Record<string, StoryMapCue>>;
    } = {},
): Promise<void> {
    const lines = linesFor(ctx);
    const say = (table: readonly SceneLine[]) => cueLines(lines(table), opts.map ? storyMapCues(ctx.map, table, opts.map) : {});
    const still = ctx.reducedMotion();
    const inMs = still ? 0 : 600;
    const black = await overBackdrop(ctx.scene, backdrop, inMs);
    let cast: PaintingCast<K> | null = null;
    try {
        if (opts.cast) cast = await PaintingCast.stand(ctx, black, opts.cast.roles, { still, animations: opts.cast.animations });
        for (const [i, block] of blocks.entries()) {
            // Props laid on the painting as a block opens (fire and forget: a slow prop never holds a line).
            opts.dress?.(black, i);
            if (cast) await opts.cast?.before?.(cast, i, black);
            const cues = cast ? (opts.cast?.cues?.(cast, i, black) ?? {}) : {};
            await ctx.say(cueLines(say(block), cues));
        }
        await black.lift(still ? 0 : 700);
    } finally {
        black.destroy();
        cast?.dismiss();
        ctx.restoreCamera();
    }
}

/** Cut (reduced motion) or pan the camera to a point; a cut also stops any follow. */
async function lookAt(ctx: Act2SquareContext, point: StagePoint, ms: number): Promise<void> {
    if (ctx.reducedMotion()) {
        const camera = ctx.scene.cameras.main;
        camera.stopFollow();
        camera.centerOn(point.x, point.y);
        return;
    }
    await ctx.director.panTo(point, ms);
}

/** Idle and Walk per species, folded so a species two roles share is declared once with both roles' needs. */
function declareAnimations(needs: readonly { species: string; animations: readonly string[] }[]): CutsceneAnimationDecl {
    const bySpecies = new Map<string, Set<string>>();
    for (const need of needs) {
        const set = bySpecies.get(need.species) ?? new Set<string>();
        for (const name of need.animations) set.add(name);
        bySpecies.set(need.species, set);
    }
    return [...bySpecies].map(([species, animations]) => ({ species, animations: [...animations] }));
}

/**
 * A4-0a's marks, from Jirachi's spot on the stone (`ctx.stone()`, map px).
 * The pair stand on the stone's south side where Jirachi's Week puts them
 * (`JIRACHI_STAGE`); Starly comes in high from the east and lands on
 * Tyranitar's head, where it stays.
 */
export const TWO_SEATS_MARKS = {
    hero: { x: -18, y: 32 },
    partner: { x: 16, y: 32 },
    starlyFrom: { x: 150, y: -120 },
    perch: { x: 0, y: -22 },
    camera: { x: 0, y: 14 },
} as const satisfies Record<string, StagePoint>;

/**
 * What A4-0a asks of its cast (`CutsceneStage.ensureLoaded`): Starly flies
 * (Walk, in the air) and settles (Idle); Tyranitar and the pair only stand
 * and turn (Idle).
 */
export function act4TwoSeatsAnimations(script: StoryScript): CutsceneAnimationDecl {
    return declareAnimations([
        { species: ACT4_SQUARE_CAST.tyranitar.species, animations: SPRITE_STILL_ANIMATIONS },
        { species: ACT4_SQUARE_CAST.starly.species, animations: CUTSCENE_WALK_ANIMATIONS },
        { species: script.cast.hero.species, animations: SPRITE_STILL_ANIMATIONS },
        { species: script.cast.partner.species, animations: SPRITE_STILL_ANIMATIONS },
    ]);
}

/**
 * A4-0a: Tyranitar on the stone, the map, the margin note, "Come with
 * us.", the road on the Gate. Tyranitar sits on the stone (a post: it is no
 * ground anyone walks), facing down; the walker hides and the hero and the
 * Partner stand below it, facing up, the camera on the stone. Starly flies
 * in for its line and perches on Tyranitar's head for the rest of the scene
 * (the narration says he does not move). On "Good. Read." the hero holds up
 * the map (a sparkle), and the margin note puts a "…" over the Partner. On
 * "…Bird stays." Tyranitar turns up to the bird on his head, Starly answers
 * with a "♪", and he turns back down for "Yes. Come." The road's line is
 * said with the camera on the gate. A keeper on the stone's rim steps out while it plays
 * (`jirachiStageClears`: Ampharos, on a square that still stands him on the
 * crossroads). Reduced motion: the camera cuts, no easing.
 */
export async function playTwoSeats(ctx: Act3SquareContext): Promise<void> {
    const { stage, director, script } = ctx;
    const lines = linesFor(ctx);
    // The map on screen: the road in the margin, then on the Gate (`STORY_MAP_STEPS`).
    const say = (table: readonly SceneLine[]) => cueLines(lines(table), storyMapCues(ctx.map, table, STORY_MAP_STEPS.twoSeats));
    const L = ACT4_SQUARE_LINES.twoSeats;
    const stone = ctx.stone();
    const mark = (key: keyof typeof TWO_SEATS_MARKS): StagePoint => ({
        x: stone.x + TWO_SEATS_MARKS[key].x,
        y: stone.y + TWO_SEATS_MARKS[key].y,
    });
    const hidden: string[] = [];
    try {
        await stage.ensureLoaded(act4TwoSeatsAnimations(script));
        for (const key of jirachiStageClears(stone, station => ctx.npcAt(station))) {
            ctx.setStationNpcVisible(key, false);
            hidden.push(key);
        }
        const tyranitar = await stage.spawn(ACT4_SQUARE_CAST.tyranitar.species, stone, { facing: 'down', depth: 40, footing: 'post' });
        const hero = await stage.spawn(script.cast.hero.species, mark('hero'), {
            facing: 'up',
            depth: 40,
            variant: spriteVariantFor(script.cast.hero),
        });
        const partner = await stage.spawn(script.cast.partner.species, mark('partner'), {
            facing: 'up',
            depth: 40,
            variant: spriteVariantFor(script.cast.partner),
        });
        if (hero) ctx.setPlayerVisible(false);
        await lookAt(ctx, mark('camera'), 700);

        await ctx.say(say(L.open));

        // Starly, in from the east to his head for its line, and off again.
        const starly = await stage.spawn(ACT4_SQUARE_CAST.starly.species, mark('starlyFrom'), { facing: 'down-left', depth: 42, footing: 'air' });
        if (starly) {
            await starly.walkTo(mark('perch'));
            starly.face('down');
        }
        await ctx.say(say(L.starly));

        // The map, held up by the hero on "Good. Read.": the hero picked it up
        // out of the snow at A3-7e and says "We've got it." here, so it never
        // passes from Tyranitar (story consistency report, 2026-11-29).
        const map = say(L.map);
        const handover = map.length - 1;
        await ctx.say(
            map.map((line, i) =>
                i !== handover
                    ? line
                    : {
                          ...line,
                          onShow: () => {
                              if (hero) void director.sparkle(hero.sprite, 6, 18, 420);
                          },
                      },
            ),
        );

        // The margin note: "He wrote it in the margin."
        const [note, read, always] = say(L.margin);
        await ctx.say([
            note,
            {
                ...read,
                onShow: () => {
                    if (partner) void director.emote(partner.sprite, '…', 700);
                },
            },
            always,
        ]);

        // "Come with us." He looks up at the bird on his head, it chirps, and he comes.
        await ctx.say(
            cueLines(say(L.come), {
                1: () => tyranitar?.face('up'),
                2: () => void (starly && director.emote(starly.sprite, '♪', 700)),
                3: () => tyranitar?.face('down'),
            }),
        );

        // R30, R60: Tyranitar with the spoon (a '…' over him), then the act's job, said out loud.
        await ctx.say(cueLines(say(L.plain), { 1: () => void (tyranitar && director.emote(tyranitar.sprite, '…', 900)) }));

        // The road, on the Dungeon Gate.
        await lookAt(ctx, ctx.waypoint('gate'), 900);
        await ctx.say(say(L.road));
    } finally {
        stage.destroyAll();
        for (const key of hidden) ctx.setStationNpcVisible(key, true);
        ctx.setPlayerVisible(true);
        ctx.restoreCamera();
    }
}

/**
 * A4-1a's marks on the Harrowfield painting (painting px): Miltank on the
 * road by the old stone (the stone itself is under the story box), Skwovet
 * in the yard behind the cottages, Applin by the fence's end, and the pair
 * on the lane past the barn. A village from above: everyone at `scale`.
 */
export const HARROWFIELD_STAGING = {
    miltank: { at: { x: 70, y: 126 }, facing: 'right' },
    skwovet: { at: { x: 164, y: 106 }, facing: 'down' },
    applin: { at: { x: 186, y: 112 }, facing: 'down' },
    hero: { at: { x: 206, y: 118 }, facing: 'left' },
    partner: { at: { x: 222, y: 122 }, facing: 'left' },
    scale: 0.6,
} as const satisfies Record<string, PaintingMark | number>;

/** What A4-1a loads (declared in the scene): nobody walks. */
export function harrowfieldAnimations(script: StoryScript): CutsceneAnimationDecl {
    const C = ACT4_SQUARE_CAST;
    return paintingAnimations([C.miltank, C.skwovet, C.applin, script.cast.hero, script.cast.partner].map(member => ({ species: member.species })));
}

/**
 * A4-1a: Harrowfield, over its painting, its people on it
 * (`HARROWFIELD_STAGING`); the shrine carrot (the fallback to
 * `playHarrowfieldOnMap`). Miltank is pleased about the carrot, Skwovet
 * worries at its stockpile, and the apple by the fence answers the Partner.
 */
export function playHarrowfield(ctx: Act2SquareContext): Promise<void> {
    const L = ACT4_SQUARE_LINES.harrowfield;
    const S = HARROWFIELD_STAGING;
    const C = ACT4_SQUARE_CAST;
    return toldOverBackdrop(ctx, [L.open, L.carrot, L.link, L.village], 'harrowfield', {
        map: STORY_MAP_STEPS.harrowfield,
        cast: {
            roles: {
                miltank: paintingRole(C.miltank, S.miltank, S.scale),
                skwovet: paintingRole(C.skwovet, S.skwovet, S.scale),
                applin: paintingRole(C.applin, S.applin, S.scale),
                ...pairRoles(ctx.script, S, S.scale),
            },
            animations: harrowfieldAnimations(ctx.script),
            cues: (cast, block) =>
                block === 1
                    ? { 1: () => void cast.emote('miltank', '♪') }
                    : block === 2
                      ? // The link in the grass: the hero sees it.
                        { 1: () => void cast.emote('hero', '!') }
                      : block === 3
                      ? {
                            0: () => void cast.emote('skwovet', '…'),
                            1: () => void cast.emote('skwovet', '?'),
                            // "an apple by the fence, with somebody inside it"
                            2: () => {
                                cast.face('hero', 'up-left');
                                cast.face('partner', 'up-left');
                            },
                            3: () => void cast.emote('partner', '♪'),
                            4: () => void cast.hop('applin'),
                            5: () => void cast.emote('applin', '…'),
                        }
                      : {},
        },
    });
}

/** A4-1c's marks, from the hill (`ctx.hill()`, map px): the pair side by side, and where the camera holds (the pair high in frame, as the bell vignette frames it). */
export const HOLD_IT_MARKS = {
    hero: { x: -12, y: 0 },
    partner: { x: 12, y: 0 },
    camera: { x: 0, y: 28 },
    /** Pecharunt's shadow, down the hill at the edge of the lamplight, in frame below the pair. */
    shadow: { x: 60, y: 46 },
} as const satisfies Record<string, StagePoint>;

/** The shadow on the hill: Pecharunt's own sprite, filled with the night's darkest violet (a shape, no face). */
export const HOLD_IT_SHADOW_INK = 0x1c1024;
/** Its fade in and out (ms; a cut under Reduce motion), and how much of it shows (a shape half lost in the dark). */
export const HOLD_IT_SHADOW = { inMs: 900, outMs: 700, alpha: 0.85 } as const;

/** What A4-1c asks of its cast (`CutsceneStage.ensureLoaded`): nobody walks; the pair sit and the Partner turns (Idle). */
export function act4HoldItAnimations(script: StoryScript): CutsceneAnimationDecl {
    return declareAnimations([
        { species: script.cast.hero.species, animations: SPRITE_STILL_ANIMATIONS },
        { species: script.cast.partner.species, animations: SPRITE_STILL_ANIMATIONS },
        { species: ACT4_SQUARE_CAST.pecharunt.species, animations: SPRITE_STILL_ANIMATIONS },
    ]);
}

/**
 * A4-1c: "Hold it for me", that night. The screen fades to the hill under
 * a night grade: the walker hides, and the hero and the Partner sit side by
 * side on it with their backs to the camera, looking out over the town.
 * The Partner turns to the hero on the ask ("Hold it for me") and the scene
 * ends on a ♪ over them before it fades back to the square.
 */
export async function playHoldIt(ctx: Act2SquareContext): Promise<void> {
    const { stage, director, script } = ctx;
    const say = linesFor(ctx);
    const L = ACT4_SQUARE_LINES.holdIt;
    const camera = ctx.scene.cameras.main;
    const hill = ctx.hill();
    const mark = (key: keyof typeof HOLD_IT_MARKS): StagePoint => ({ x: hill.x + HOLD_IT_MARKS[key].x, y: hill.y + HOLD_IT_MARKS[key].y });
    let light: { destroy(): void } | null = null;
    let faded = false;
    try {
        await stage.ensureLoaded(act4HoldItAnimations(script));
        await fadeCameraOut(camera, 500, CAMERA_FADE_EVENTS);
        light = lightScene(ctx.scene, 'night', { reducedMotion: ctx.reducedMotion() });
        ctx.playScoreCue();
        const hero = await stage.spawn(script.cast.hero.species, mark('hero'), {
            facing: 'up',
            depth: 40,
            variant: spriteVariantFor(script.cast.hero),
        });
        const partner = await stage.spawn(script.cast.partner.species, mark('partner'), {
            facing: 'up',
            depth: 40,
            variant: spriteVariantFor(script.cast.partner),
        });
        if (hero) ctx.setPlayerVisible(false);
        const view = mark('camera');
        camera.stopFollow();
        camera.centerOn(view.x, view.y);
        camera.fadeIn(900, 0, 0, 0);

        await ctx.say(say(L.open));
        // R31: Calyrex's revelation, said again; the hero's '…' is a beat with no words.
        await ctx.say(say(L.remind));
        // The ask is the hero's "Hold it for me": the Partner turns to them for it.
        const talk = say(L.talk);
        const ask = L.talk.findIndex(line => line.key === 'story.act4.hold-it.4');
        await ctx.say(
            talk.map((line, i) =>
                i !== ask
                    ? line
                    : {
                          ...line,
                          onShow: () => {
                              if (partner && hero) partner.faceToward(hero.position);
                          },
                      },
            ),
        );
        if (partner) await director.emote(partner.sprite, '♪', 700);
        // Pecharunt, before the Chasm (doc 71 §23): a round shape in the dark
        // down the hill, watching the bell; the giggle; the Partner turns to
        // it with a "!" and it is gone.
        const still = ctx.reducedMotion();
        const shadowAt = mark('shadow');
        const lurker = await stage.spawn(ACT4_SQUARE_CAST.pecharunt.species, shadowAt, { facing: 'up-left', depth: 39 });
        // Through the base tint, so the square's lighting keeps it a shape (it re-tints actors every frame).
        if (lurker) setPokemonBaseTint(lurker.sprite, HOLD_IT_SHADOW_INK, Phaser.TintModes.FILL);
        lurker?.sprite.setAlpha(0);
        lurker?.shadow.setVisible(false);
        const fadeShadow = (alpha: number, ms: number): void => {
            if (!lurker) return;
            if (still || ms <= 0) lurker.sprite.setAlpha(alpha);
            else ctx.scene.tweens.add({ targets: lurker.sprite, alpha, duration: ms });
        };
        await ctx.say(
            cueLines(say(L.shadow), {
                0: () => fadeShadow(HOLD_IT_SHADOW.alpha, HOLD_IT_SHADOW.inMs),
                // "Did you hear that?": the Partner turns down the hill.
                2: () => {
                    if (partner) {
                        partner.faceToward(shadowAt);
                        void director.emote(partner.sprite, '!', 700);
                    }
                },
                // "there is nothing there"
                3: () => fadeShadow(0, HOLD_IT_SHADOW.outMs),
                5: () => {
                    if (partner && hero) partner.faceToward(hero.position);
                },
            }),
        );
        await director.wait(600);
        await fadeCameraOut(camera, 900, CAMERA_FADE_EVENTS);
        faded = true;
    } finally {
        light?.destroy();
        stage.destroyAll();
        ctx.setPlayerVisible(true);
        ctx.restoreTheme();
        ctx.restoreCamera();
        if (faded) camera.fadeIn(600, 0, 0, 0);
    }
}

/**
 * A4-2a's marks on the Lastlight painting (painting px): Lampent floating by
 * the lamp it is "helpfully near", Kirlia beside her board, Spiritomb on the
 * road, and the pair coming up the road toward them.
 */
export const LASTLIGHT_STAGING = {
    lampent: { at: { x: 196, y: 62 }, facing: 'left' },
    kirlia: { at: { x: 100, y: 104 }, facing: 'right' },
    spiritomb: { at: { x: 132, y: 110 }, facing: 'right' },
    hero: { at: { x: 148, y: 118 }, facing: 'left' },
    partner: { at: { x: 164, y: 114 }, facing: 'left' },
    scale: 0.8,
} as const satisfies Record<string, PaintingMark | number>;

/** The lamp coming on at Lastlight: an oil lamp's gold (Saltlight's, `SALTLIGHT_LAMP`). */
const LASTLIGHT_LAMP = 0xffd27a;

/** What A4-2a loads (declared in the scene): nobody walks. */
export function lastlightAnimations(script: StoryScript): CutsceneAnimationDecl {
    const C = ACT4_SQUARE_CAST;
    return paintingAnimations([C.lampent, C.kirlia, C.spiritomb, script.cast.hero, script.cast.partner].map(member => ({ species: member.species })));
}

/**
 * A4-2a: Lastlight, over its painting, with Kirlia's board on the road and
 * its people on it (`LASTLIGHT_STAGING`); the fallback to `playLastlightOnMap`. Lampent lights the lamp (a gold
 * flare) and Kirlia flinches; Spiritomb is pleased with its forty; Kirlia
 * turns to the pair to read them the board, and feels something from the
 * hero.
 */
export function playLastlight(ctx: Act2SquareContext): Promise<void> {
    const L = ACT4_SQUARE_LINES.lastlight;
    const S = LASTLIGHT_STAGING;
    const C = ACT4_SQUARE_CAST;
    const still = ctx.reducedMotion();
    return toldOverBackdrop(ctx, [L.open, L.lamp, L.board], 'lastlight', {
        map: STORY_MAP_STEPS.lastlight,
        dress: (held, block) => {
            if (block === 0) void placeStoryProp(ctx.scene, held, 'lastlightBoard', LASTLIGHT_BOARD_AT, { inMs: 300 });
        },
        cast: {
            roles: {
                lampent: paintingRole(C.lampent, S.lampent, S.scale),
                kirlia: paintingRole(C.kirlia, S.kirlia, S.scale),
                spiritomb: paintingRole(C.spiritomb, S.spiritomb, S.scale),
                ...pairRoles(ctx.script, S, S.scale),
            },
            animations: lastlightAnimations(ctx.script),
            cues: (cast, block, held) =>
                block === 1
                    ? {
                          0: () => void cast.emote('lampent', '…'),
                          // "Lampent lights the lamp. Kirlia flinches, then apologizes."
                          1: () => {
                              const lamp = storySfxKey('lampCatch');
                              if (lamp) ctx.playSfx(lamp);
                              void held.flare(LASTLIGHT_LAMP, { peak: 0.35, inMs: still ? 0 : 500, holdMs: 400, outMs: still ? 0 : 900 });
                              void cast.hop('kirlia');
                          },
                          3: () => void cast.emote('spiritomb', '♪'),
                      }
                    : block === 2
                      ? {
                            0: () => cast.face('kirlia', 'right'),
                            2: () => void cast.emote('kirlia', '?'),
                        }
                      : {},
        },
    });
}

/** Where the three masks lie before Kirlia's board on Lastlight's road (painting px): stone-grey, blue, red, as the line names them. */
export const MASKS_ON_THE_ROAD = [
    // On the road's pale stones, above the story box (the painting's bottom
    // quarter); `story-backdrop-anchors.spec.ts` reads the pixels.
    { prop: 'maskCornerstone', at: { x: 58, y: 126 } },
    { prop: 'maskWellspring', at: { x: 76, y: 128 } },
    { prop: 'maskHearthflame', at: { x: 100, y: 126 } },
] as const;

/** Kirlia's board on Lastlight's road (painting px), behind the masks. */
export const LASTLIGHT_BOARD_AT = { x: 76, y: 98 } as const;

/** After the third Path: Kirlia and the three masks, over Lastlight, the masks laid on the road (the fallback to `playMasksOnMap`). */
export function playMasks(ctx: Act2SquareContext): Promise<void> {
    const L = ACT4_SQUARE_LINES.masks;
    return toldOverBackdrop(ctx, [L.open, L.talk], 'lastlight', {
        dress: (held, block) => {
            if (block !== 0) return;
            void placeStoryProp(ctx.scene, held, 'lastlightBoard', LASTLIGHT_BOARD_AT, { inMs: 300 });
            for (const [i, mask] of MASKS_ON_THE_ROAD.entries()) {
                void placeStoryProp(ctx.scene, held, mask.prop, mask.at, { scale: 0.8, inMs: 400 + i * 350 });
            }
        },
    });
}

// ─── Part 2 (doc 71 §7, §9, §10) ───

/** A4-4b's keepers: who keeps a square station, and which (`square-stations.ts`). They react where they stand. */
export const ACT4_WALK_STATIONS = {
    kangaskhan: 'storage',
    chansey: 'team',
    persian: 'bank',
    kecleon: 'shop',
    tmshop: 'tmshop',
} as const satisfies Partial<Record<keyof typeof ACT4_SQUARE_CAST, string>>;

/** A4-4b's townsfolk with no station on the square: set down along the road, in the order their lines play. */
export const ACT4_WALK_ROADSIDE = ['magnemite', 'munchlax', 'pelipper', 'manaphy', 'wobbuffet', 'sentret', 'smeargle'] as const;

type WalkStationId = keyof typeof ACT4_WALK_STATIONS;
type WalkRoadsideId = (typeof ACT4_WALK_ROADSIDE)[number];
type WalkTownId = WalkStationId | WalkRoadsideId;

/** The glyph each of the town pops as its line plays (`CutsceneDirector.emote`). */
export const ACT4_WALK_REACTIONS: Readonly<Record<WalkTownId | 'whiscash', string>> = {
    whiscash: '♪',
    kangaskhan: '…',
    chansey: '♪',
    persian: '…',
    magnemite: '!',
    kecleon: '!',
    tmshop: '…',
    munchlax: '💢',
    pelipper: '!',
    manaphy: '!',
    wobbuffet: '?',
    sentret: '!',
    smeargle: '♪',
};

/**
 * Marks at the Old Well, from `OLD_WELL_POINT` (map px). The well's art is
 * 42×52 and only its rim is solid (`oldWellFootprint`), so the pair stops on
 * the plaza west of it, Whiscash waits at the rim's front-left, and the
 * Partner hangs the bell from the ground under its rope post
 * (`CRACKED_BELL_HANG`). Each is a walker's mark, so the stage sets it on
 * the nearest ground when the spot itself is not.
 */
export const ACT4_WALK_WELL_MARKS = {
    hero: { x: -58, y: 4 },
    partner: { x: -38, y: -2 },
    whiscash: { x: -26, y: 26 },
    rim: { x: -14, y: 30 },
    bell: { x: CRACKED_BELL_HANG.dx + 4, y: 34 },
} as const;

/** How far either side of the road the townsfolk stand, px. */
export const ACT4_WALK_ROADSIDE_OFFSET = 30;
/** The Partner walks this far beside the hero, px. */
const PAIR_GAP = 20;

/** Where Tyranitar walks at A4-4b, px from the hero's stop: a step behind the pair, between them. */
export const ACT4_WALK_TYRANITAR_BEHIND = { x: -PAIR_GAP / 2, y: 22 } as const satisfies StagePoint;

const wellMark = (key: keyof typeof ACT4_WALK_WELL_MARKS): StagePoint => ({
    x: OLD_WELL_POINT.x + ACT4_WALK_WELL_MARKS[key].x,
    y: OLD_WELL_POINT.y + ACT4_WALK_WELL_MARKS[key].y,
});

/**
 * What the walk asks of its cast (`CutsceneStage.ensureLoaded`): Idle and
 * Walk for the pair, Tyranitar, Whiscash, the roadside townsfolk and the
 * keepers' stand-ins. The scene declares it itself, before its first spawn.
 */
export function act4WalkAnimations(script: StoryScript): CutsceneAnimationDecl {
    const species = new Set<string>([
        script.cast.hero.species,
        script.cast.partner.species,
        ACT4_SQUARE_CAST.tyranitar.species,
        ACT4_SQUARE_CAST.whiscash.species,
        ...Object.keys(ACT4_WALK_STATIONS).map(id => ACT4_SQUARE_CAST[id as WalkStationId].species),
        ...ACT4_WALK_ROADSIDE.map(id => ACT4_SQUARE_CAST[id].species),
    ]);
    return [...species].map(name => ({ species: name, animations: CUTSCENE_WALK_ANIMATIONS }));
}

/** A point `t` (0 to 1) of the way along a polyline, and the unit normal to its leg there. */
function alongRoad(road: readonly StagePoint[], t: number): { at: StagePoint; normal: StagePoint } {
    const legs = road.slice(1).map((to, i) => ({ from: road[i], to, length: Math.hypot(to.x - road[i].x, to.y - road[i].y) }));
    const total = legs.reduce((sum, leg) => sum + leg.length, 0);
    let left = total * t;
    for (const [i, leg] of legs.entries()) {
        if (left > leg.length && i < legs.length - 1) {
            left -= leg.length;
            continue;
        }
        const k = leg.length > 0 ? Math.min(1, left / leg.length) : 0;
        const unit = leg.length > 0 ? { x: (leg.to.x - leg.from.x) / leg.length, y: (leg.to.y - leg.from.y) / leg.length } : { x: 1, y: 0 };
        return {
            at: { x: leg.from.x + (leg.to.x - leg.from.x) * k, y: leg.from.y + (leg.to.y - leg.from.y) * k },
            normal: { x: -unit.y, y: unit.x },
        };
    }
    return { at: { ...road[road.length - 1] }, normal: { x: 0, y: 1 } };
}

/** A spot the roadside townsfolk keep clear of: Jirachi's stone (it may be asleep there), the well. */
export interface WalkClearing {
    at: StagePoint;
    radius: number;
}

/** How far the townsfolk keep from the stone and from the well's middle, px. */
export const ACT4_WALK_CLEARINGS = { stone: 26, well: 34 } as const;

/** How many steps either way along the road a stop may slide to clear its speaker, and each step's share of the gap between stops. */
const ROADSIDE_SLIDE_STEPS = 4;
const ROADSIDE_SLIDE_SHARE = 1 / 8;

/**
 * Where the pair stops for each roadside line and where its speaker
 * stands: evenly along the road from the well to the gate (the ground's own
 * route when the stage has ground, else the straight line), the speakers
 * either side of it in turn. A speaker whose side would put them in a
 * clearing stands on the other side, or on whichever side is farther from
 * it when both are in one.
 *
 * A clearing is judged on the spot the speaker will really stand on:
 * `settle` is the stage's ground (`StageGround.nearest`), which moves a
 * spot off a wall, so a side that looked clear can land in the clearing
 * (the fallback square's east road is one walker deep and runs over
 * Jirachi's stone: both of Magnemite's sides were walls, and the ground put
 * it 14.5 px from the stone, owner R8). When neither side settles clear,
 * the stop slides along the road, a little at a time and never as far as
 * the next stop, to the nearest place where one does; the stand returned is
 * the settled spot.
 */
export function act4WalkRoadside(
    road: readonly StagePoint[],
    clearings: readonly WalkClearing[] = [],
    settle: (point: StagePoint) => StagePoint = point => point,
): { stop: StagePoint; stand: StagePoint }[] {
    const count = ACT4_WALK_ROADSIDE.length;
    /** How far into a clearing a spot is, px (0: clear of all of them). */
    const intrusion = (point: StagePoint): number =>
        Math.max(0, ...clearings.map(zone => zone.radius - Math.hypot(point.x - zone.at.x, point.y - zone.at.y)));
    const placed = (i: number, t: number): { stop: StagePoint; stand: StagePoint; into: number } => {
        const { at, normal } = alongRoad(road, Math.min(1, Math.max(0, t)));
        const side = (sign: number): StagePoint =>
            settle({
                x: Math.round(at.x + normal.x * sign * ACT4_WALK_ROADSIDE_OFFSET),
                y: Math.round(at.y + normal.y * sign * ACT4_WALK_ROADSIDE_OFFSET),
            });
        const preferred = side(i % 2 === 0 ? -1 : 1);
        const other = side(i % 2 === 0 ? 1 : -1);
        const stand = intrusion(preferred) > 0 && intrusion(other) < intrusion(preferred) ? other : preferred;
        return { stop: { x: Math.round(at.x), y: Math.round(at.y) }, stand, into: intrusion(stand) };
    };
    return ACT4_WALK_ROADSIDE.map((_, i) => {
        const t = (i + 1) / (count + 1);
        let best = placed(i, t);
        const step = ROADSIDE_SLIDE_SHARE / (count + 1);
        for (let k = 1; k <= ROADSIDE_SLIDE_STEPS && best.into > 0; k++) {
            for (const dir of [1, -1]) {
                const tried = placed(i, t + dir * k * step);
                if (tried.into < best.into) best = tried;
                if (best.into === 0) break;
            }
        }
        return { stop: best.stop, stand: best.stand };
    });
}

/**
 * A4-4b: the town walks the team to the gate, past the Old Well
 * (`faraway-ember`). The walker hides and the hero and the Partner walk it,
 * Tyranitar a step behind them all the way (A4-0a's "Yes. Come."), the
 * camera on them: to the well, where Whiscash touches the rim (the
 * camera on `OLD_WELL_POINT` for his line and the well's), and the Partner
 * hangs Ho-Oh's cracked bell on the rope post when the team took it. The
 * bell itself is the well's own prop (`mountCrackedBell`), drawn by the
 * square from the beat on, so the scene draws no second one. Then the road
 * to the gate: each keeper turns to the pair from their station and reacts
 * as their line plays, and the rest of the town stands along the road, each
 * turning to the pair as they pass. The three step into the gate and the
 * screen fades. Reduced motion: the camera cuts and holds, no easing.
 */
export async function playWalk(ctx: Act3SquareContext, opts: { tookEmber: boolean }): Promise<void> {
    const { stage, director, script } = ctx;
    const say = linesFor(ctx);
    const L = ACT4_SQUARE_LINES.walk;
    const still = ctx.reducedMotion();
    const camera = ctx.scene.cameras.main;
    const follow = (actor: StageActor | null): void => {
        if (!actor) return;
        const lerp = still ? 1 : 0.1;
        camera.startFollow(actor.sprite, true, lerp, lerp);
    };
    const look = (point: StagePoint, ms: number): Promise<void> => lookAt(ctx, point, ms);

    const hidden: string[] = [];
    let faded = false;
    try {
        await stage.ensureLoaded(act4WalkAnimations(script));
        const start = { x: ctx.playerSprite.x, y: ctx.playerSprite.y };
        const gate = ctx.waypoint('gate');
        const hero = await stage.spawn(script.cast.hero.species, start, {
            facing: 'down',
            depth: 40,
            variant: spriteVariantFor(script.cast.hero),
        });
        const partner = await stage.spawn(
            script.cast.partner.species,
            { x: start.x + PAIR_GAP, y: start.y },
            { facing: 'down', depth: 40, variant: spriteVariantFor(script.cast.partner) },
        );
        // Tyranitar walks with the team (doc 71 §3, §15 item 20), a step behind the pair.
        const behind = (at: StagePoint): StagePoint => ({ x: at.x + ACT4_WALK_TYRANITAR_BEHIND.x, y: at.y + ACT4_WALK_TYRANITAR_BEHIND.y });
        const tyranitar = await stage.spawn(ACT4_SQUARE_CAST.tyranitar.species, behind(start), { facing: 'down', depth: 40 });
        if (hero) ctx.setPlayerVisible(false);
        follow(hero);
        const pair = [hero, partner];
        const pairAt = (): StagePoint => hero?.position ?? partner?.position ?? start;
        /** The pair to a stop: the hero on it, the Partner a step behind and beside, Tyranitar behind them. */
        const walkPair = (to: StagePoint, beside: StagePoint = { x: to.x - PAIR_GAP, y: to.y + 4 }): Promise<unknown> =>
            Promise.all([
                hero?.walkTo(to) ?? Promise.resolve(),
                partner?.walkTo(beside) ?? Promise.resolve(),
                tyranitar?.walkTo(behind(to)) ?? Promise.resolve(),
            ]);

        // The keepers turn from their stations: a stand-in on each post while it acts.
        const keepers = new Map<WalkStationId, StageActor>();
        for (const id of Object.keys(ACT4_WALK_STATIONS) as WalkStationId[]) {
            const key = ACT4_WALK_STATIONS[id];
            const at = ctx.npcAt(key);
            if (!at) continue;
            const keeper = await stage.spawn(ACT4_SQUARE_CAST[id].species, at, {
                facing: 'down',
                depth: 40,
                footing: 'post',
                ...(id === 'tmshop' ? { variant: TM_KECLEON_COAT } : {}),
            });
            if (!keeper) continue;
            ctx.setStationNpcVisible(key, false);
            hidden.push(key);
            keepers.set(id, keeper);
        }

        // At the well: Whiscash, waiting by the rim.
        const whiscash = await stage.spawn(ACT4_SQUARE_CAST.whiscash.species, wellMark('whiscash'), { facing: 'up' });

        await ctx.say(say(L.open));

        // Across the square to the well, Whiscash turning to meet them.
        await walkPair(wellMark('hero'), wellMark('partner'));
        whiscash?.faceToward(pairAt());
        await look(OLD_WELL_POINT, 700);
        const [touch, touchedToo] = say(L.well);
        await ctx.say([
            {
                ...touch,
                onShow: () => {
                    if (!whiscash) return;
                    // Pre-handled: a walk its scene cancelled turns nobody (`quietOnCancel`).
                    void quietOnCancel(whiscash.walkTo(wellMark('rim')).then(() => whiscash.face('up')));
                    void director.emote(whiscash.sprite, ACT4_WALK_REACTIONS.whiscash);
                },
            },
            {
                ...touchedToo,
                onShow: () => {
                    for (const actor of [...pair, tyranitar]) actor?.face('right');
                },
            },
        ]);
        if (opts.tookEmber) {
            // The Partner, to the rope post: the bell is the well's from here on.
            await partner?.walkTo(wellMark('bell'));
            partner?.face('up');
            await ctx.say(say(L.ember));
            if (partner) void director.emote(partner.sprite, '…', 700);
            await partner?.walkTo(wellMark('partner'));
        }

        // The road to the gate, the town along it.
        follow(hero);
        const from = hero?.position ?? wellMark('hero');
        const road = [from, ...(stage.ground ? stage.ground.route(from, gate) : [gate])];
        const ground = stage.ground;
        const roadside = act4WalkRoadside(
            road,
            [
                { at: ctx.stone(), radius: ACT4_WALK_CLEARINGS.stone },
                { at: OLD_WELL_POINT, radius: ACT4_WALK_CLEARINGS.well },
            ],
            // Judge the spot the ground gives, not the one asked for.
            point => (ground ? ground.nearest(point) : point),
        );
        const folk = new Map<WalkRoadsideId, StageActor>();
        for (const [i, id] of ACT4_WALK_ROADSIDE.entries()) {
            const actor = await stage.spawn(ACT4_SQUARE_CAST[id].species, roadside[i].stand, { facing: 'down' });
            if (!actor) continue;
            actor.faceToward(roadside[i].stop);
            folk.set(id, actor);
        }
        const react = (actor: StageActor | null | undefined, glyph: string): void => {
            if (!actor) return;
            actor.faceToward(pairAt());
            void director.emote(actor.sprite, glyph);
        };
        for (const line of L.town) {
            const id = line.who as WalkTownId;
            const at = ACT4_WALK_ROADSIDE.indexOf(id as WalkRoadsideId);
            if (at >= 0) {
                // On to the next of the town, who turns as the pair comes level.
                await walkPair(roadside[at].stop);
            }
            const speaker = at >= 0 ? folk.get(id as WalkRoadsideId) : keepers.get(id as WalkStationId);
            const [shown] = say([line]);
            await ctx.say([{ ...shown, onShow: () => react(speaker, ACT4_WALK_REACTIONS[id]) }]);
        }

        // Into the gate, and the fade.
        await walkPair(gate, { x: gate.x - PAIR_GAP, y: gate.y });
        for (const actor of [...folk.values(), ...keepers.values(), whiscash]) actor?.faceToward(pairAt());
        await ctx.say(say(L.gate));
        await Promise.all([...pair, tyranitar].map(actor => actor?.fadeTo(0, still ? 0 : 500) ?? Promise.resolve()));
        await fadeCameraOut(camera, 700, CAMERA_FADE_EVENTS);
        faded = true;
    } finally {
        stage.destroyAll();
        for (const key of hidden) ctx.setStationNpcVisible(key, true);
        ctx.setPlayerVisible(true);
        ctx.restoreCamera();
        if (faded) camera.fadeIn(700, 0, 0, 0);
    }
}

/**
 * A4-6b's marks on the square's hill (`HILL_SET`, world px from
 * `ctx.hill()`, A1-6's set): three places in a row on the hilltop, looking
 * out over the town below. Tyranitar sits in the first with Starly on his
 * head; Alakazam walks up the slope from the east (`from`, in frame, where
 * he fades in as he sets out) and sits in the middle one. The third
 * (`third`) stays empty.
 */
export const THREE_SEATS_MARKS = {
    tyranitar: { x: -30, y: 0 },
    starly: { x: -30, y: -22 },
    alakazam: { x: 0, y: 0 },
    third: { x: 30, y: 0 },
    from: { x: 96, y: 36 },
} as const satisfies Record<string, StagePoint>;

/** A4-6b's walk up the hill: Alakazam's pace (px a second, unhurried) and his fade in as he sets out (ms; none under Reduce motion). */
export const THREE_SEATS_WALK = { walkPxPerSec: 36, fadeInMs: 600 } as const;

/** What A4-6b loads (declared in the scene): Alakazam walks up the hill; Tyranitar and Starly sit and turn. */
export const THREE_SEATS_ANIMATIONS: CutsceneAnimationDecl = declareAnimations([
    { species: ACT4_SQUARE_CAST.tyranitar.species, animations: SPRITE_STILL_ANIMATIONS },
    { species: ACT4_SQUARE_CAST.starly.species, animations: SPRITE_STILL_ANIMATIONS },
    { species: ACT4_SQUARE_CAST.alakazam.species, animations: CUTSCENE_WALK_ANIMATIONS },
]);

/**
 * Hide a body that is about to set out, and hand back what fades it in
 * where it stands, its shadow with it (a walk on in frame: Alakazam up the
 * hill, the hero down the path to the well).
 */
function waitingToSetOut(ctx: Act2SquareContext, actor: StageActor, ms: number): () => void {
    const shadowAlpha = actor.shadow.alpha;
    actor.sprite.setAlpha(0);
    actor.shadow.setAlpha(0);
    return () => {
        ctx.scene.tweens.add({ targets: actor.sprite, alpha: 1, duration: ms });
        ctx.scene.tweens.add({ targets: actor.shadow, alpha: shadowAlpha, duration: ms });
    };
}

/**
 * A4-6b, mid-credits: the hill at dusk, on the square's own hill as A1-6
 * set it (`raiseHillSet`, doc 71 §15 item 13), with the three places on it
 * (`THREE_SEATS_MARKS`); `alakazam-charter`. The walker hides; Tyranitar
 * and Starly sit in the first place, facing the town. Alakazam fades in down
 * the slope and walks up on "Footsteps.", to sit in the middle place; he
 * turns to the empty third on "looks at the third place", Tyranitar turns to
 * him for "Leave it?", and both look out over the town again on "Leave it."
 * The map is on screen on the lines that talk about it
 * (`STORY_MAP_STEPS.threeSeats`). Reduce motion: no fades and no walk,
 * Alakazam already in his place.
 */
export async function playThreeSeats(ctx: Act2SquareContext, opts: { paidCharter: boolean }): Promise<void> {
    const { stage, director } = ctx;
    const lines = linesFor(ctx);
    const say = (table: readonly SceneLine[], cues: LineCues = {}) =>
        cueLines(cueLines(lines(table), storyMapCues(ctx.map, table, STORY_MAP_STEPS.threeSeats)), cues);
    const L = ACT4_SQUARE_LINES.threeSeats;
    const M = THREE_SEATS_MARKS;
    const C = ACT4_SQUARE_CAST;
    const still = ctx.reducedMotion();
    const camera = ctx.scene.cameras.main;
    let set: HillSet | null = null;
    let faded = false;
    try {
        await stage.ensureLoaded(THREE_SEATS_ANIMATIONS);
        set = await raiseHillSet({ scene: ctx.scene, stage, hill: ctx.hill(), still });
        ctx.setPlayerVisible(false);
        const hill = set;
        const tyranitar = await hill.seat(C.tyranitar.species, M.tyranitar);
        // Starly on his head, to the end.
        await hill.seat(C.starly.species, M.starly, { footing: 'air' });
        const seat = hill.at(M.alakazam);
        const alakazam = await hill.seat(C.alakazam.species, still ? M.alakazam : M.from, {
            facing: still ? HILL_SET.facing : stageDirection(-M.from.x, -M.from.y),
            walkSpeed: THREE_SEATS_WALK.walkPxPerSec,
        });
        const setOut = alakazam && !still ? waitingToSetOut(ctx, alakazam, THREE_SEATS_WALK.fadeInMs) : null;
        hill.reveal();

        let walked: Promise<void> = Promise.resolve();
        await ctx.say(
            say(L.open, {
                // "Footsteps. Alakazam walks up the hill, sits down in the middle place"
                1: () => {
                    if (!alakazam || !setOut) return;
                    setOut();
                    // Awaited after the block; pre-handled so a scene cancelled mid-line leaves no unhandled rejection.
                    walked = quietOnCancel(alakazam.walkTo(seat).then(() => alakazam.face(HILL_SET.facing)));
                },
                // "Tyranitar looks at him for a long time."
                3: () => tyranitar?.face('right'),
                // His "…" with nothing to say, and back to the town.
                4: () => tyranitar?.face(HILL_SET.facing),
            }),
        );
        await walked;
        alakazam?.face(HILL_SET.facing);
        await ctx.say(
            say(L.talk, {
                0: () => alakazam?.face(HILL_SET.facing),
                // "(Alakazam looks at the third place, for a while.)"
                2: () => alakazam?.face('right'),
                // "Leave it?"
                3: () => tyranitar?.face('right'),
                // "Leave it.": both look out over the town again.
                4: () => {
                    alakazam?.face(HILL_SET.facing);
                    tyranitar?.face(HILL_SET.facing);
                },
            }),
        );
        if (opts.paidCharter) {
            await ctx.say(
                say(L.pay, {
                    0: () => {
                        if (alakazam) void director.emote(alakazam.sprite, '…', 700);
                    },
                }),
            );
        }
        await ctx.say(say(L.close));
        if (!still) {
            await fadeCameraOut(camera, 700, CAMERA_FADE_EVENTS);
            faded = true;
        }
    } finally {
        set?.destroy();
        stage.destroyAll();
        ctx.setPlayerVisible(true);
        ctx.restoreCamera();
        if (faded) camera.fadeIn(700, 0, 0, 0);
    }
}

/** The Vow 3 answer the hill echoes, or null for a save that never answered. */
export type ThirdVow = (typeof THIRD_VOW_OPTIONS)[number];

/**
 * A4-6c's marks on the square's hill (world px from `ctx.hill()`): the pair
 * sit in A1-6's two seats (`HILL_SET.hero`, `HILL_SET.partner`), where
 * A4-6b's three sat, looking out over the town; on the dance the Partner
 * leans in (`lean`, a step toward the hero).
 */
export const RETURN_HILL_MARKS = {
    lean: { x: 4, y: 0 },
} as const satisfies Record<string, StagePoint>;

/**
 * A4-6c's other side (owner 2026-11-29, "how the hero player reunites with
 * their partner"): the hero's kitchen, never painted, held as a blank stage
 * (`overBlack`'s `blankStage`, 320 by 180). The hero stands in it as a
 * silhouette of their own shape, lit by the lamp (`silhouetteGlow`, the same
 * gold as Calyrex's crossing), turns at the pull, puts the lamp out, and
 * walks off into the dark (`away`), fading as they go.
 */
export const RETURN_KITCHEN_STAGING = {
    hero: { at: { x: 150, y: 112 }, facing: 'left' },
    lamp: { x: 132, y: 104 },
    away: { x: 262, y: 70 },
    scale: 1,
} as const;

/** What the kitchen loads: the hero stands, turns, and walks away. */
export function returnKitchenAnimations(script: StoryScript): CutsceneAnimationDecl {
    return paintingAnimations([{ species: script.cast.hero.species, walks: true }]);
}

/** What A4-6c's hill loads (declared in the scene): the pair sit and turn; the hero does the little dance; the Partner leans in (a short walk). */
export function returnHillAnimations(script: StoryScript): CutsceneAnimationDecl {
    return declareAnimations([
        { species: script.cast.hero.species, animations: [...SPRITE_STILL_ANIMATIONS, ...LITTLE_DANCE_ANIMATIONS] },
        { species: script.cast.partner.species, animations: CUTSCENE_WALK_ANIMATIONS },
    ]);
}

/**
 * A4-6c's marks in the square (report §8.3: "Stage it in the square"), from
 * the well handed to the scene (`OLD_WELL_POINT`). The Partner sits on the
 * rim where they sat at A2-5d (`OLD_WELL_MARKS.partnerSeat`, a post), alone.
 * The hero comes down the hill path at the bell: from `pathReach` px toward
 * the square's hill (`ctx.hill()`; the hill itself when it is nearer, as on
 * the live square, where it rises just north-west of the well) to the
 * cobbles beside the well (`OLD_WELL_MARKS.beside`), fading in as they set
 * out. The walker is hidden from the first line to the last: the text says
 * the hero has been gone a hundred days.
 */
export const RETURN_WELL_STAGING = {
    pathReach: 90,
    /** The hero's walk down, px a second: unhurried. */
    walkPxPerSec: 48,
    /** The hero's fade in on the path, ms (a cut under Reduce motion). */
    fadeInMs: 600,
    /** Where the town's voices rise from, from the well's center: its mouth. */
    voicesFrom: { dx: 0, dy: -8 },
} as const;

/** Where the hero sets out from: toward the hill, at most `pathReach` from the well. */
export function returnPathStart(well: StagePoint, hill: StagePoint): StagePoint {
    const dx = hill.x - well.x;
    const dy = hill.y - well.y;
    const length = Math.hypot(dx, dy);
    if (length <= RETURN_WELL_STAGING.pathReach) return { x: hill.x, y: hill.y };
    const k = RETURN_WELL_STAGING.pathReach / length;
    return { x: Math.round(well.x + dx * k), y: Math.round(well.y + dy * k) };
}

/** What A4-6c asks of its cast in the square (`CutsceneStage.ensureLoaded`): the Partner sits and turns; the hero walks down the path. */
export function returnWellAnimations(script: StoryScript): CutsceneAnimationDecl {
    return declareAnimations([
        { species: script.cast.partner.species, animations: SPRITE_STILL_ANIMATIONS },
        { species: script.cast.hero.species, animations: CUTSCENE_WALK_ANIMATIONS },
    ]);
}

/**
 * A4-6c, the act's last scene (report §8, owner 2026-11-29: "A reunion fix
 * is good too"). The square fades out, then in at dusk: the walker is
 * hidden for the whole scene and the camera is on the Old Well, where the
 * Partner sits on the rim (`RETURN_WELL_STAGING`). The Partner looks into
 * the well as the town's voices rise out of it (doc 71 §9, §15 item 13):
 * lines on screen, one after another and overlapping, each after its
 * speaker's name (`riseVoices`), each announced to a screen reader. Once
 * all are up they hold over the lighthouse line's box and fade when the
 * player continues past it. The Partner looks in again for Uxie's rule (the
 * reunion's cause, and why it costs the hero no memories this time). The hero's side is the
 * kitchen on a blank stage (`playAcross`), where they choose to go back
 * (`RETURN_CROSSING_CHOICE`). Back at the well the bell is heard before the
 * sprite (doc 13 §9): the ring, the Partner turning round with a "!", then
 * the hero coming down the hill path to the well with the bell ringing in
 * their paw (a ♪ over them). Then the square's own hill, as A1-6 set it
 * (`raiseHillSet`, doc 71 §15 item 13), with the pair sitting on it facing
 * the town, a tail flame on the ridge as a flare, Vow 3's echo (the Partner
 * turns to the hero for it) and the little dance (the hero does it where
 * they sit, `CutsceneDirector.dance`, and the Partner leans in,
 * `RETURN_HILL_MARKS`). Reduced motion: no walk, no fades and no flare, the
 * dance its two-step alone, the hero set down beside the well and the
 * Partner's lean a cut. A sprite that does not load is left out; every
 * line still plays.
 * Resolves with the crossing's answer, null when unanswered.
 */
export async function playReturn(
    ctx: Act4SquareContext,
    opts: { vow: ThirdVow | null; raikouWaiting: boolean; well?: StagePoint },
): Promise<ReturnCrossing | null> {
    const { stage, director, script } = ctx;
    const say = linesFor(ctx);
    const L = ACT4_SQUARE_LINES.return;
    const W = RETURN_WELL_STAGING;
    const well = opts.well ?? OLD_WELL_POINT;
    const still = ctx.reducedMotion();
    const camera = ctx.scene.cameras.main;
    const light = lightScene(ctx.scene, 'dusk', { reducedMotion: still });
    // The walker is gone before anything is seen: the square fades out while
    // the well is set (a cut under Reduce motion: all of it in one frame).
    let dark = false;
    if (!still) {
        await fadeCameraOut(camera, 500, CAMERA_FADE_EVENTS);
        dark = true;
    }
    let voices: RisingVoices | null = null;
    let hill: HillSet | null = null;
    let answer: ReturnCrossing | null = null;
    try {
        ctx.setPlayerVisible(false);
        await stage.ensureLoaded(returnWellAnimations(script));
        const partner = await stage.spawn(script.cast.partner.species, oldWellMark(well, 'partnerSeat'), {
            facing: 'down',
            depth: 40,
            footing: 'post',
            variant: spriteVariantFor(script.cast.partner),
        });
        await lookAt(ctx, well, 0);
        if (dark) {
            camera.fadeIn(900, 0, 0, 0);
            dark = false;
        }

        await ctx.say(cueLines(say(L.open), { 1: () => partner?.face('up') }));
        // The town's voices rise out of the well, the speaker's name on each line (§24's attribution).
        const town = say([...L.voices, ...(opts.raikouWaiting ? L.raikouWaiting : L.raikouRunning), ...L.voicesEnd]);
        const mouth = { x: well.x + W.voicesFrom.dx, y: well.y + W.voicesFrom.dy };
        voices = riseVoices(
            ctx.scene,
            town.map(line => ({ speaker: line.speaker?.name ? script.t('story.box.speaker', { name: line.speaker.name }) : '', text: line.text })),
            { from: mouth, reducedMotion: still, wait: ms => director.wait(ms), announce: text => ctx.announce(text) },
        );
        await voices.risen;
        // Up and held: they stay over the lighthouse line until the player continues past it.
        await ctx.say(say(L.lighthouse));
        await voices.dismiss();
        voices = null;
        // The Partner turns back to the square for the cold open's lines.
        partner?.face('down');
        await ctx.say(say(L.narration));
        // Why the hero can come back, said at last (doc 71 §23): Uxie's
        // second rule, the toll, and why Uxie held it back; the Partner
        // answers down into the well.
        await ctx.say(cueLines(say(L.why), { 0: () => partner?.face('up') }));
        // The hero's side, on a blank stage (never painted, never named).
        answer = await playAcross(ctx, still, well);
        partner?.face('down');
        // The bell is heard before the sprite (doc 13 §9).
        ctx.playSfx(BELL_RING_SFX);
        // The score's cue: A Wish for Peace over the well's voices' track (`story-score.config.ts`).
        ctx.playScoreCue();
        const start = returnPathStart(well, ctx.hill());
        const beside = oldWellMark(well, 'beside');
        await ctx.say(
            cueLines(say(L.bell), {
                // "At the well, {{partner}} turns round."
                0: () => {
                    if (!partner) return;
                    partner.faceToward(start);
                    void director.emote(partner.sprite, '!', 700);
                },
            }),
        );
        // Then seen: down the hill path to the well, the bell ringing in their paw.
        const hero = await stage.spawn(script.cast.hero.species, still ? beside : start, {
            facing: 'down',
            depth: 40,
            walkSpeed: W.walkPxPerSec,
            variant: spriteVariantFor(script.cast.hero),
        });
        let walked: Promise<void> = Promise.resolve();
        if (hero && !still) {
            // Faded in as they set out, their shadow with them.
            waitingToSetOut(ctx, hero, W.fadeInMs)();
            // Awaited after the line; pre-handled so a scene cancelled mid-line leaves no unhandled rejection.
            walked = quietOnCancel(hero.walkTo(beside));
        }
        await ctx.say(
            cueLines(say(L.arrive), {
                0: () => {
                    if (!hero) return;
                    void director.emote(hero.sprite, '♪', 900);
                    partner?.faceToward(hero.position);
                },
            }),
        );
        await walked;
        if (hero && partner) {
            hero.faceToward(partner.position);
            partner.faceToward(hero.position);
        }
        // The hill (A1-6's set, `hill-set.ts`): the square fades out on the
        // pair at the well and in on them sitting up on the hill at evening.
        hill = await raiseHillSet({ scene: ctx.scene, stage, hill: ctx.hill(), still });
        dark = !still;
        stage.destroyAll();
        // The hill brings its own evening, the same dusk: one, not two.
        light.destroy();
        await stage.ensureLoaded(returnHillAnimations(script));
        const set = hill;
        const seated = await set.seatPair(script);
        set.reveal();
        dark = false;
        const toHero = (): void => {
            if (seated.partner && seated.hero) seated.partner.faceToward(seated.hero.position);
            else seated.partner?.face('left');
        };
        await ctx.say(say(L.hill));
        // Charizard's tail flame, far off on the ridge: once, and gone.
        await set.flare(0xff8a3d, { peak: 0.35, inMs: 600, holdMs: 500, outMs: 1100 });
        // R30: the first thing on the hill is nothing at all; the Partner turns to the hero for it.
        await ctx.say(cueLines(say(L.seen), { 0: toHero }));
        if (opts.vow) await ctx.say(cueLines(say(L[opts.vow]), { 0: toHero }));
        await ctx.say(
            cueLines(say(L.dance), {
                0: toHero,
                // "You do the little dance, sitting down. {{partner}} leans on you."
                1: () => {
                    if (seated.hero) void director.dance(seated.hero, { facing: HILL_SET.facing, reducedMotion: still });
                    const partner = seated.partner;
                    if (!partner) return;
                    const lean = set.at(RETURN_HILL_MARKS.lean);
                    if (still) {
                        partner.placeAt(lean);
                        toHero();
                    } else {
                        // Pre-handled: a walk its scene cancelled turns nobody (`quietOnCancel`).
                        void quietOnCancel(partner.walkTo(lean).then(toHero));
                    }
                },
            }),
        );
        if (!still) {
            await fadeCameraOut(camera, 900, CAMERA_FADE_EVENTS);
            dark = true;
        }
        return answer;
    } finally {
        if (dark) camera.fadeIn(600, 0, 0, 0);
        voices?.destroy();
        hill?.destroy();
        stage.destroyAll();
        ctx.setPlayerVisible(true);
        light.destroy();
        ctx.restoreTheme();
        ctx.restoreCamera();
    }
}

/**
 * A4-6c's kitchen (`RETURN_KITCHEN_STAGING`): the `across` lines, with the
 * hero's silhouette in them, the choice to go back
 * (`RETURN_CROSSING_CHOICE`, its own line after), and the leaving; the
 * camera is set back on the well before the kitchen lifts. Resolves with
 * the answer, null when unanswered.
 */
async function playAcross(ctx: Act4SquareContext, still: boolean, well: StagePoint): Promise<ReturnCrossing | null> {
    const say = linesFor(ctx);
    const L = ACT4_SQUARE_LINES.return;
    const K = RETURN_KITCHEN_STAGING;
    const kitchen = await overBlack(ctx.scene, still ? 0 : 700, { blankStage: true });
    let cast: PaintingCast<'hero'> | null = null;
    let lamp: Phaser.GameObjects.Graphics | null = null;
    const fade = (target: Phaser.GameObjects.Graphics | null, alpha: number, ms: number): void => {
        if (!target?.active) return;
        if (still || !ctx.scene.tweens) target.setAlpha(alpha);
        else ctx.scene.tweens.add({ targets: target, alpha, duration: ms });
    };
    try {
        if (ctx.scene.add) {
            lamp = silhouetteGlow(ctx.scene, kitchen, K.lamp, 'lamp', BACKDROP_UNDER_CAST_DEPTH, K.scale);
            fade(lamp, 1, 800);
        }
        const hero = { species: ctx.script.cast.hero.species, ...K.hero, scale: K.scale };
        cast = await PaintingCast.stand(ctx, kitchen, { hero }, { still, animations: returnKitchenAnimations(ctx.script) });
        // A shape, no face: the same ink as the crossing's remembered figures.
        const shape = cast.actor('hero')?.sprite;
        if (shape) setPokemonBaseTint(shape, SILHOUETTE_LOOK.ink, Phaser.TintModes.FILL);
        const c = cast;
        await ctx.say(
            cueLines(say(L.across), {
                // "a pull, like a paw on your sleeve": the hero turns to it.
                0: () => c.face('hero', 'right'),
                // The bell rings by itself.
                1: () => void c.emote('hero', '♪'),
                // "You stand in the kitchen for a long time": back to the lamp.
                3: () => c.face('hero', 'left'),
            }),
        );
        // The hero's choice (report §8.2): every answer goes back.
        const result = await ctx.say([
            ctx.script.choice(RETURN_CROSSING_CHOICE.id, RETURN_CROSSING_CHOICE.prompt, [...RETURN_CROSSING_CHOICE.options]),
        ]);
        const picked = result[RETURN_CROSSING_CHOICE.id];
        const answer = (RETURN_CROSSING_CHOICE.options as readonly string[]).includes(picked ?? '') ? (picked as ReturnCrossing) : null;
        await ctx.say(
            cueLines(say(L[answer ?? 'go']), {
                // "Wait one more day": the bell rings again, louder.
                0: () => {
                    if (answer === 'wait') void c.emote('hero', '♪');
                },
            }),
        );
        await ctx.say(
            cueLines(say(L.leave), {
                // "Then you turn off the lamp."
                0: () => fade(lamp, 0, 1200),
                // "And you go back across the dark": away, fading as they go.
                1: () => void c.move('hero', K.away, 'up-right', { ms: 2600, alpha: 0 }),
            }),
        );
        // Back on the well, whatever framed a line in the dark, before the kitchen lifts.
        await lookAt(ctx, well, 0);
        await kitchen.lift(still ? 0 : 900);
        return answer;
    } finally {
        cast?.dismiss();
        lamp?.destroy();
        kitchen.destroy();
    }
}

/**
 * A4-7a's marks on the guild hall painting (painting px): Ampharos on the
 * boards by the counter with his list, Team Rascal on the rug, Nib floating
 * over them, and the pair between, on the rug and the boards.
 */
export const NAMES_STAGING = {
    ampharos: { at: { x: 196, y: 112 }, facing: 'left' },
    nib: { at: { x: 118, y: 104 }, facing: 'down' },
    sableye: { at: { x: 106, y: 128 }, facing: 'right' },
    zangoose: { at: { x: 130, y: 126 }, facing: 'right' },
    hero: { at: { x: 150, y: 124 }, facing: 'left' },
    partner: { at: { x: 174, y: 114 }, facing: 'left' },
    scale: 0.8,
} as const satisfies Record<string, PaintingMark | number>;

/** What A4-7a loads (declared in the scene): nobody walks. */
export function namesAnimations(script: StoryScript): CutsceneAnimationDecl {
    const C = ACT4_SQUARE_CAST;
    return paintingAnimations([C.ampharos, C.nib, C.sableye, C.zangoose, script.cast.hero, script.cast.partner].map(member => ({ species: member.species })));
}

/**
 * A4-7a: Nib's name, said by everyone, over the guild hall, with the guild
 * on it (`NAMES_STAGING`). Told here only while the hall's own painting will
 * not load: otherwise the square hands it to the walkable hall
 * (`district/guild-hall-story.ts`), which tells it on its floor with these
 * lines (`district/guild-hall-names-cutscene.ts`). Ampharos reads the last name on his list,
 * everyone turns to Nib for "Nib.", the name rings (a ♪ and the "name
 * returned" stinger, `STORY_SFX`), Nib starts (a hop and a "!"), and Team
 * Rascal have their say.
 */
export function playNames(ctx: Act2SquareContext, opts: { hadNickname: boolean }): Promise<void> {
    const L = ACT4_SQUARE_LINES.names;
    const S = NAMES_STAGING;
    const C = ACT4_SQUARE_CAST;
    const blocks = [L.open, L.call, L.nib, ...(opts.hadNickname ? [L.nickname] : []), L.gang];
    return toldOverBackdrop(ctx, blocks, 'guild-hall', {
        cast: {
            roles: {
                ampharos: paintingRole(C.ampharos, S.ampharos, S.scale),
                nib: paintingRole(C.nib, S.nib, S.scale),
                sableye: paintingRole(C.sableye, S.sableye, S.scale),
                zangoose: paintingRole(C.zangoose, S.zangoose, S.scale),
                ...pairRoles(ctx.script, S, S.scale),
            },
            animations: namesAnimations(ctx.script),
            cues: (cast, block) => {
                const lines = blocks[block];
                if (lines === L.call) {
                    return {
                        0: () => void cast.emote('ampharos', '…'),
                        // Everyone, together, to Nib.
                        1: () => {
                            cast.face('sableye', 'up-right');
                            cast.face('zangoose', 'up-left');
                            cast.face('hero', 'up-left');
                            cast.face('partner', 'left');
                            cast.face('ampharos', 'left');
                        },
                        // The name rings: the "name returned" stinger (doc 71 A4-7a, doc 14 §6).
                        2: () => {
                            void cast.emote('nib', '♪');
                            const stinger = storySfxKey('nameReturned');
                            if (stinger) ctx.playSfx(stinger);
                        },
                    };
                }
                if (lines === L.nib) {
                    return {
                        0: () => {
                            void cast.emote('nib', '!');
                            void cast.hop('nib');
                        },
                    };
                }
                if (lines === L.nickname) return { 0: () => void cast.emote('nib', '♪') };
                if (lines === L.gang) return { 0: () => void cast.emote('sableye', '♪'), 1: () => void cast.emote('zangoose', '…') };
                return {};
            },
        },
    });
}

/** `chime-verdict` (doc 70 A3-3d), as the post reads it. */
export type ChimeVerdict = 'forgive' | 'blame' | 'silent';

/**
 * A4-7b's marks, from the party post's keeper (`npcAt(CHIME_POST_STATION)`,
 * map px). The pair stand in front of the counter, facing Zangoose behind
 * it; Chime comes across the square from the gate, slowly, and stops below
 * them (`chime`); for the handover Zangoose steps out from behind the
 * counter to `aside`, and Chime goes up onto the post. Each is a walker's
 * mark, so the stage sets it on the nearest ground when the spot itself is
 * not.
 */
export const POST_STAGING = {
    hero: { x: -14, y: 36 },
    partner: { x: 14, y: 36 },
    chime: { x: 0, y: 64 },
    aside: { x: -34, y: 26 },
    camera: { x: 0, y: 40 },
    /** "slowly": a little over half a walk, px a second. */
    chimePxPerSec: 40,
} as const;

/** What A4-7b asks of its cast (`CutsceneStage.ensureLoaded`): Chime and Zangoose walk; the pair stand and turn. */
export function act4PostAnimations(script: StoryScript): CutsceneAnimationDecl {
    return declareAnimations([
        { species: ACT4_SQUARE_CAST.chime.species, animations: CUTSCENE_WALK_ANIMATIONS },
        { species: ACT4_SQUARE_CAST.zangoose.species, animations: CUTSCENE_WALK_ANIMATIONS },
        { species: script.cast.hero.species, animations: SPRITE_STILL_ANIMATIONS },
        { species: script.cast.partner.species, animations: SPRITE_STILL_ANIMATIONS },
    ]);
}

/**
 * A4-7b: Chime's own bell, and the post back, staged at the party post
 * (`POST_STAGING`). The post's Zangoose steps in as a stand-in behind the
 * counter, the walker hides and the pair stand in front of it, the camera on
 * them. Chime comes across the square from the gate, slowly, holding its
 * bell, and stops below the pair, who turn to it; its first chime is a ♪.
 * The Partner answers `chime-verdict` facing it and takes the bell (a
 * sparkle). Zangoose steps out from behind the counter for the handover and
 * gives Chime the slips (a sparkle on Chime), Chime goes up onto the post,
 * and the post is Chime's again from there (`restagePost`, the station's own
 * keeper shown) for its count. Reduced motion: the camera cuts. A map with
 * no post plays the lines over the square, as before. Resolves with
 * `chime-post`, null when unanswered.
 */
export async function playPost(ctx: Act3SquareContext, opts: { verdict: ChimeVerdict | null }): Promise<string | null> {
    const { stage, director, script } = ctx;
    const say = linesFor(ctx);
    const L = ACT4_SQUARE_LINES.post;
    const S = POST_STAGING;
    const post = ctx.npcAt(CHIME_POST_STATION);
    const mark = (key: 'hero' | 'partner' | 'chime' | 'aside' | 'camera'): StagePoint =>
        post ? { x: post.x + S[key].x, y: post.y + S[key].y } : { x: ctx.playerSprite.x, y: ctx.playerSprite.y };
    let hidPost = false;
    let restaged = false;
    try {
        let zangoose: StageActor | null = null;
        let chime: StageActor | null = null;
        let hero: StageActor | null = null;
        let partner: StageActor | null = null;
        if (post) {
            await stage.ensureLoaded(act4PostAnimations(script));
            zangoose = await stage.spawn(ACT4_SQUARE_CAST.zangoose.species, post, { facing: 'down', depth: 40, footing: 'post' });
            if (zangoose) {
                ctx.setStationNpcVisible(CHIME_POST_STATION, false);
                hidPost = true;
            }
            [hero, partner] = await Promise.all([
                stage.spawn(script.cast.hero.species, mark('hero'), { facing: 'up', depth: 40, variant: spriteVariantFor(script.cast.hero) }),
                stage.spawn(script.cast.partner.species, mark('partner'), { facing: 'up', depth: 40, variant: spriteVariantFor(script.cast.partner) }),
            ]);
            if (hero) ctx.setPlayerVisible(false);
            await lookAt(ctx, mark('camera'), 700);
            // From the gate, slowly; a seat on the post for the end.
            chime = await stage.spawn(ACT4_SQUARE_CAST.chime.species, ctx.waypoint('gate'), {
                facing: 'left',
                depth: 40,
                post,
                walkSpeed: S.chimePxPerSec,
            });
        }
        const pair = [hero, partner];
        const arrived = chime ? chime.walkTo(mark('chime')) : Promise.resolve();
        await ctx.say(say(L.open));
        await arrived;
        chime?.face('up');
        for (const actor of pair) actor?.face('down');
        const [softChime, ...giveBack] = say(L.bell);
        await ctx.say([{ ...softChime, onShow: () => void (chime && director.emote(chime.sprite, '♪', 700)) }, ...giveBack]);
        // The Partner's answer, and the bell taken on the line that takes it ("takes it without a word" opens the silent one).
        const verdict = say(L[opts.verdict ?? 'silent']);
        const take = (opts.verdict ?? 'silent') === 'silent' ? 0 : verdict.length - 1;
        await ctx.say(
            verdict.map((line, i) =>
                i !== take ? line : { ...line, onShow: () => void (partner && chime && director.sparkle(partner.sprite, 5, 14, 420)) },
            ),
        );
        await ctx.say(say(L.ask));
        const result = await ctx.say([ctx.script.choice(CHIME_POST_CHOICE.id, CHIME_POST_CHOICE.prompt, [...CHIME_POST_CHOICE.options], ctx.script.cast.hero)]);
        const picked = result[CHIME_POST_CHOICE.id];
        const answer = (CHIME_POST_CHOICE.options as readonly string[]).includes(picked ?? '') ? picked : null;
        // Zangoose, out from behind the counter, to hand over the slips.
        if (zangoose) {
            await zangoose.walkTo(mark('aside'));
            if (chime) zangoose.faceToward(chime.position);
            else zangoose.face('down');
        }
        const [took, hands, promised] = say(L.handover);
        await ctx.say([took, { ...hands, onShow: () => void (chime && director.sparkle(chime.sprite, 5, 14, 420)) }, promised]);
        // Chime, up onto its post; the post is Chime's again from here (`party-post-keeper.ts`).
        if (chime && post) {
            await chime.walkTo(post);
            chime.face('down');
            stage.remove(chime);
        }
        await ctx.restagePost();
        restaged = true;
        if (hidPost) {
            ctx.setStationNpcVisible(CHIME_POST_STATION, true);
            hidPost = false;
        }
        for (const actor of pair) actor?.face('up');
        zangoose?.face('up-right');
        await ctx.say(say(L.count));
        return answer;
    } finally {
        stage.destroyAll();
        if (hidPost) {
            if (!restaged) await ctx.restagePost();
            ctx.setStationNpcVisible(CHIME_POST_STATION, true);
        }
        ctx.setPlayerVisible(true);
        ctx.restoreCamera();
    }
}

/**
 * Where Evensong's lamps light on the town painting (painting px), nearest
 * first: the lane's verge, then the lane up to the tower's plaza, all above
 * the story box (`story-backdrop-anchors.spec.ts` reads the pixels).
 */
export const EVENSONG_LAMPS = [
    { x: 184, y: 132 },
    { x: 192, y: 127 },
    { x: 202, y: 122 },
    { x: 224, y: 118 },
] as const;

/**
 * A4-7c's marks on the `partner-town-dusk` painting (painting px): the pair
 * on the lane below the tower, uphill of the lamps (`EVENSONG_LAMPS`), the
 * Partner facing down the lane to the left, where the bakery is, and the
 * hero beside them. The lane's stones are the painting's floor
 * (`story-backdrop-anchors.spec.ts`), and each mark stands clear of every
 * lamp.
 */
export const EVENSONG_STAGING = {
    hero: { at: { x: 216, y: 133 }, facing: 'up-right' },
    partner: { at: { x: 232, y: 131 }, facing: 'left' },
    scale: 0.6,
} as const satisfies Record<string, PaintingMark | number>;

/** What A4-7c loads (declared in the scene): the pair stand and turn, and the Partner does the little dance. */
export function evensongAnimations(script: StoryScript): CutsceneAnimationDecl {
    return paintingAnimations([{ species: script.cast.hero.species }, { species: script.cast.partner.species, dances: true }]);
}

/** Where in `ACT4_SQUARE_LINES.evensong.lane` the Partner does the little dance at Slurpuff's bun. */
export const EVENSONG_DANCE_LINE = ACT4_SQUARE_LINES.evensong.lane.findIndex(line => line.key === 'story.act4.evensong.lane.1b');

/** `blank-lantern` (doc 68 A2-4b), as Evensong reads it. */
export type BlankLanternAnswer = 'name' | 'song' | 'fit';

/**
 * A4-7c: the Partner's town at dusk, as the square tells it when Evensong's
 * own painting will not load. The square hands the scene to the district
 * (`evensong-region-cutscene.ts`, R85), which tells these lines on its map;
 * this is the fallback: told over the town's dusk painting
 * (`partner-town-dusk`), to "Goodnight" from the tower. The pair stand on the lane
 * (`EVENSONG_STAGING`), and at Slurpuff's bakery the Partner bites the bun
 * and does the little dance (R61; the two-step alone under Reduce motion).
 * On plain black nobody is staged and the lines play as they are.
 */
export async function playEvensong(ctx: Act4SquareContext, opts: { lantern: BlankLanternAnswer | null }): Promise<void> {
    const say = linesFor(ctx);
    const L = ACT4_SQUARE_LINES.evensong;
    const still = ctx.reducedMotion();
    const black = await overBackdrop(ctx.scene, 'partner-town-dusk', still ? 0 : 700);
    let pair: PaintingCast<'hero' | 'partner'> | null = null;
    try {
        pair = await PaintingCast.stand(ctx, black, pairRoles(ctx.script, EVENSONG_STAGING, EVENSONG_STAGING.scale), {
            still,
            animations: evensongAnimations(ctx.script),
        });
        const partner = pair.actor('partner');
        await ctx.say(say(L.open));
        await ctx.say(
            cueLines(say(L.lane), {
                [EVENSONG_DANCE_LINE]: () => {
                    if (partner) void ctx.director.dance(partner, { facing: EVENSONG_STAGING.partner.facing, reducedMotion: still });
                },
            }),
        );
        // Lamps lit door by door down the lane (`Lantern_Stone_Lit`, art pass 2).
        for (const [i, at] of EVENSONG_LAMPS.entries()) {
            void placeStoryProp(ctx.scene, black, 'lanternLit', at, { scale: 0.5, inMs: still ? 0 : 500 + i * 600 });
        }
        await ctx.say(say(L.lamps));
        await ctx.say(say(L.step));
        // The score's cue: "Goodnight" from the tower, over the evening theme the scene opened on (`story-score.config.ts`).
        ctx.playScoreCue();
        await ctx.say(say(L.tower));
        if (opts.lantern) await ctx.say(say(L[opts.lantern]));
        await ctx.say(say(L.river));
        await black.lift(still ? 0 : 900);
    } finally {
        black.destroy();
        pair?.dismiss();
        ctx.restoreTheme();
        ctx.restoreCamera();
    }
}

/**
 * A4-7d's marks, from the well handed to the scene (`OLD_WELL_POINT`, map
 * px; a sprite's position, whose feet are 16px below it).
 *
 * The pair stand on the cobbles in front of the well, below its art (the
 * art's foot is 26px under its centre) so the feet sort draws them over its
 * ring, on both squares' ground (`square-old-well.spec.ts`). Ho-Oh hovers
 * over the cracked bell (`CRACKED_BELL_HANG`), its feet just above it.
 * `fromDx` and `toDx` are where it comes in and leaves, sideways from the
 * hover: the row is above the camera's frame, read when it flies.
 */
export const WELL_STAGING = {
    hero: { x: -12, y: 30 },
    partner: { x: 12, y: 30 },
    hover: { x: CRACKED_BELL_HANG.dx, y: CRACKED_BELL_HANG.dy - 30 },
    fromDx: 48,
    toDx: -64,
    /** Ho-Oh's flight speed, px a second: a wing beat faster than a walk. */
    flightPxPerSec: 120,
} as const;

/** A mark from `WELL_STAGING` on the well handed to the scene. */
function wellStagingMark(well: StagePoint, key: 'hero' | 'partner' | 'hover'): StagePoint {
    return { x: well.x + WELL_STAGING[key].x, y: well.y + WELL_STAGING[key].y };
}

/**
 * What A4-7d asks of its cast (`CutsceneStage.ensureLoaded`): Ho-Oh flies
 * (Walk, in the air) and hovers (Idle); the pair only stand and look (Idle).
 */
export function act4WellAnimations(script: StoryScript): CutsceneAnimationDecl {
    return declareAnimations([
        { species: ACT4_SQUARE_CAST.hooh.species, animations: CUTSCENE_WALK_ANIMATIONS },
        { species: script.cast.hero.species, animations: SPRITE_STILL_ANIMATIONS },
        { species: script.cast.partner.species, animations: SPRITE_STILL_ANIMATIONS },
    ]);
}

/**
 * The row above the camera's frame once it is on `center`, for a sprite this
 * tall, world px. The frame's top is the higher of where the camera shows
 * now and where a pan to `center` puts it (a pan the map's bounds stop short
 * shows more above, never less), and the row is past it by the whole drawn
 * height plus the off-view margin (`offViewClearancePx`), so no part pokes in.
 */
export function aboveFrameY(camera: Phaser.Cameras.Scene2D.Camera, center: StagePoint, spriteHeightPx?: number): number {
    const zoom = camera.zoom > 0 ? camera.zoom : 1;
    const centered = center.y - camera.height / zoom / 2;
    const shown = (camera.worldView as Phaser.Geom.Rectangle | undefined)?.y;
    const top = typeof shown === 'number' && Number.isFinite(shown) ? Math.min(shown, centered) : centered;
    return top - offViewClearancePx(spriteHeightPx === undefined ? [] : [spriteHeightPx]);
}

/**
 * A4-7d: Ho-Oh at the Old Well, once, at dusk. Only called when the cracked
 * bell hangs there. The dusk grade comes up and the camera pans to the well
 * (`opts.well`: the scene passes `OLD_WELL_POINT`), where the bell hangs on
 * its post. The walker hides; the hero and the Partner stand on the cobbles
 * in front of the well, facing it (`WELL_STAGING`). Ho-Oh flies in from
 * above the frame to hover over the bell, looking down at it for the open
 * line, turns to the pair for its own, sparkles the bell, and flies off the
 * top of the frame; the close line is said over the bell alone, and the
 * grade lifts. Under reduced motion Ho-Oh is set over the bell and is gone
 * from it at once, with no flight. A Ho-Oh with no sprite is left out; the
 * lines still play.
 */
export async function playWell(ctx: Act2SquareContext, opts: { well: StagePoint }): Promise<void> {
    const { stage, director, script } = ctx;
    const say = linesFor(ctx);
    const L = ACT4_SQUARE_LINES.well;
    const S = WELL_STAGING;
    const still = ctx.reducedMotion();
    const camera = ctx.scene.cameras.main;
    const hover = wellStagingMark(opts.well, 'hover');
    const bell = { x: opts.well.x + CRACKED_BELL_HANG.dx, y: opts.well.y + CRACKED_BELL_HANG.dy };
    const light = lightScene(ctx.scene, 'dusk', { reducedMotion: still });
    try {
        await stage.ensureLoaded(act4WellAnimations(script));
        const [hero, partner] = await Promise.all([
            stage.spawn(script.cast.hero.species, wellStagingMark(opts.well, 'hero'), {
                facing: 'up',
                depth: 40,
                variant: spriteVariantFor(script.cast.hero),
            }),
            stage.spawn(script.cast.partner.species, wellStagingMark(opts.well, 'partner'), {
                facing: 'up',
                depth: 40,
                variant: spriteVariantFor(script.cast.partner),
            }),
        ]);
        if (hero) ctx.setPlayerVisible(false);
        await director.panTo(opts.well, still ? 0 : 700);

        // Ho-Oh, down from above the frame to hover over the bell.
        const hooh = await stage.spawn(ACT4_SQUARE_CAST.hooh.species, still ? hover : { x: hover.x + S.fromDx, y: aboveFrameY(camera, opts.well) }, {
            facing: 'down',
            depth: 42,
            footing: 'air',
            walkSpeed: S.flightPxPerSec,
        });
        if (hooh && !still) {
            // Re-read the row for the body it drew: a tall sprite starts higher.
            hooh.placeAt({ x: hover.x + S.fromDx, y: aboveFrameY(camera, opts.well, hooh.sprite.displayHeight) });
            await hooh.walkTo(hover);
        }
        // It looks at the bell.
        hooh?.face('down');
        await ctx.say(say(L.open));

        // To the pair for its line.
        const pair = [hero, partner].filter((actor): actor is StageActor => actor !== null);
        if (hooh && pair.length > 0) {
            hooh.faceToward({
                x: pair.reduce((sum, actor) => sum + actor.position.x, 0) / pair.length,
                y: pair.reduce((sum, actor) => sum + actor.position.y, 0) / pair.length,
            });
        }
        await ctx.say(say(L.hooh));

        if (hooh) {
            // The bell, sparkling under it; then home, off the top.
            await director.sparkle({ ...bell, displayHeight: 12 }, 6, 14, 520);
            hooh.face('up');
            if (!still) await hooh.walkTo({ x: hover.x + S.toDx, y: aboveFrameY(camera, opts.well, hooh.sprite.displayHeight) });
            stage.remove(hooh);
        }
        // The bell, which never rings.
        await ctx.say(say(L.close));
    } finally {
        stage.destroyAll();
        ctx.setPlayerVisible(true);
        light.destroy();
        ctx.restoreCamera();
    }
}
