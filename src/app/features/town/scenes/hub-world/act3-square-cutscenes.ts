// stage-audit: features/town/scenes/hub-world/square-reask-cutscene.spec.ts
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { stageDirection, type CutsceneAnimationDecl, type StageActor, type StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { spriteVariantFor, type SpriteVariant } from '../../../../shared/lib/sprites/sprite-variant';
import type { Direction8 } from '../../../../shared/types/grid';
import type { StoryScript } from '../../../story/lib/story-script';
import { castLines, lightScene, sceneLine, sceneThought, type BackdropPoint, type SceneCastMember, type SceneLine } from '../../../story/scenes/story-staging';
import { overBackdrop } from '../../../story/scenes/story-backdrops';
import { CHIME_POST_STATION, playSquareReask, type Act2SquareContext } from './act2-square-cutscenes';
import { stageInPainting } from './act2-shore-cutscenes';
import { cueLines, pairRoles, paintingAnimations, paintingRole, PaintingCast, type PaintingMark } from './painting-cast';
import { storyMapCues } from '../../lib/story-map/story-map';
import { STORY_MAP_STEPS } from '../../lib/story-map/story-map-views';
import { stashLabelCues, stashLabelRows } from '../../lib/stash-labels/stash-labels';
import { loadVignetteBell, VIGNETTE_BELL_ART } from './vignette-bell-cutscene';
import { TM_KECLEON_CAST, TM_KECLEON_COAT } from '../../../../shared/config/shops/kecleon-shop.config';
import { BALANCE } from '../../../../shared/config/balance.config';

/**
 * Act 3's square scenes, Movements 0 to 3 (doc 70 §3 to §6, and A3-4a):
 *
 * - A3-0a "The square skips": the light stutters, and the Kecleon brothers,
 *   who have always kept the two counters of one stall, flicker onto each
 *   other's (`SKIPS_SWAP`).
 * - A3-0b "The Refrain": Team Alakazam walk in by the gate and name it.
 * - A3-1a "Halfturn": the ferry village. Since R85 the square hands it to
 *   Halfturn's own map (`region/halfturn-region-cutscene.ts`, with these
 *   lines), which tells it and sends the player back; `playHalfturn` is the
 *   telling over its painting (§14 item 2) the square falls back to while
 *   the village's painting will not load, with Lapras in the river, Hoothoot
 *   on the bell frame, Slowpoke on the path and the pair on the bank
 *   (`HALFTURN_STAGING`).
 * - A3-2a "The Hour Before": the offer at the top of the tower, and the
 *   refusal in the Partner's words (`refusal`). Since doc 70 §14 item 4 the
 *   square hands it to the Temporal Tower summit set
 *   (`region/summit-set-cutscene.ts`, with these lines), which tells it
 *   with the lit door on the map, saves the refusal and sends the player
 *   back; `playHourBefore` is the telling over the `door-of-dusk` painting
 *   the square falls back to while the set's painting will not load, Dialga
 *   and Palkia either side of the door and the pair before it
 *   (`HOUR_BEFORE_STAGING`).
 * - A3-2b "The Long Walk": the next dusk, the bell handed to Chime. Its
 *   lines are here; it is told at the Skyreach waystation, where it happens
 *   (`region/skyreach-long-walk-cutscene.ts`): the square hands it over.
 * - A3-3a "The empty post": Zangoose at the party post from here on.
 * - A3-3b "The stash": since R85 the square hands it to Team Rascal's
 *   hideout set (`region/hideout-set-cutscenes.ts`, with these lines), which
 *   tells it and sends the player back; `playStash` is the telling over the
 *   hideout painting (§14 item 7) the square falls back to while the set's
 *   painting will not load, with the gang, the pair and the Partner's bell on
 *   it (`STASH_STAGING`), and Nib's labels on their panel while they are read
 *   (`ctx.stash`, `stash-labels.ts`).
 * - The climb offer: the square asks whether to go up to Chime tonight; the
 *   climb is the Skyreach story run (`story-runs.config.ts`), and Chime's
 *   fall at its end plays `act3.chime` (`keeper-scenes.act3.ts`). The
 *   Partner asks it beside the walker, as Act 2's chase offer
 *   (`playSquareReask`).
 * - A3-4a "Nib": the morning after, handed to the hideout set as A3-3b is;
 *   `playNib` is the fallback over the hideout painting, Nib on the top shelf
 *   and the gang and the pair below it (`NIB_STAGING`); `nib-nickname`.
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
    // A3-3a's crowd at the post (owner 2026-11-29: "the town looked empty"), who only watch.
    kangaskhan: { species: 'Kangaskhan', dexNo: 115 },
    chansey: { species: 'Chansey', dexNo: 113 },
    sentret: { species: 'Sentret', dexNo: 161 },
    azurill: { species: 'Azurill', dexNo: 298 },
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
const heroThinks = sceneThought('hero');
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
        /**
         * Owner playtest 2026-11-29: the brothers have always stood side by
         * side at one stall, so "Why are you next to me?" was no skip at all.
         * What skips now is which counter each stands at (space) and a
         * sentence answered before it is said (time): Palkia and Dialga
         * pulling, as A3-2a says.
         */
        side: [
            narrator('story.act3.skips.side.0'),
            kecleon('story.act3.skips.side.1', 'Surprised'),
            tmshop('story.act3.skips.side.2'),
            kecleon('story.act3.skips.side.3', 'Angry'),
            tmshop('story.act3.skips.side.4', 'Surprised'),
        ],
        back: [narrator('story.act3.skips.back.1')],
        /** The brothers, without a dinner behind them. */
        alone: [kecleon('story.act3.skips.alone.1', 'Happy')],
        /** After the dinner (`kecleon-messages` carried both ways): the purple one, sideways, to his brother. */
        dinner: [tmshop('story.act3.skips.dinner.1', 'Happy'), kecleon('story.act3.skips.dinner.2')],
        persian: [persian('story.act3.skips.persian.1', 'Happy')],
    },
    // A3-0b
    refrain: {
        arrive: [
            // R34: A2-0b asked for a report "in full sentences", and the hero
            // promised one. Alakazam has it before he starts counting.
            alakazam('story.act3.refrain.report'),
            alakazam('story.act3.refrain.1'),
            charizard('story.act3.refrain.2', 'Angry'),
            alakazam('story.act3.refrain.3'),
            alakazam('story.act3.refrain.3b'),
            partner('story.act3.refrain.4', 'Surprised'),
            alakazam('story.act3.refrain.5'),
        ],
        east: [
            alakazam('story.act3.refrain.6'),
            alakazam('story.act3.refrain.6b'),
            charizard('story.act3.refrain.7', 'Surprised'),
            tyranitar('story.act3.refrain.8'),
        ],
        map: [
            alakazam('story.act3.refrain.9'),
            alakazam('story.act3.refrain.9b'),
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
            // #5072 R53: what the two are fighting over, and why the square skips.
            dialga('story.act3.offer.4b', 'Angry'),
            palkia('story.act3.offer.4c'),
            palkia('story.act3.offer.4d', 'Happy'),
            // Owner 2026-11-29 (the heroes as investigators): the hero's wrong guess, corrected.
            hero('story.act3.offer.4e'),
            palkia('story.act3.offer.4f', 'Angry'),
        ],
        lane: [
            partner('story.act3.offer.5', 'Surprised'),
            partner('story.act3.offer.6', 'Surprised'),
            palkia('story.act3.offer.7', 'Surprised'),
            dialga('story.act3.offer.8', 'Sad'),
            partner('story.act3.offer.8b', 'Teary-Eyed'),
            hero('story.act3.offer.9'),
            palkia('story.act3.offer.10'),
            dialga('story.act3.offer.11'),
            // Story consistency report 2026-11-29, §8: the rule the Return is
            // built on (remembering holds a thing here), noticed by the hero.
            heroThinks('story.act3.offer.11a'),
            // R53: how the town went (all at once, at 6:14, everyone home): Chime's roll call, paid at A3-3d.
            palkia('story.act3.offer.11b', 'Sad'),
            dialga('story.act3.offer.11c', 'Sad'),
            partner('story.act3.offer.11d', 'Teary-Eyed'),
        ],
        offer: [
            dialga('story.act3.offer.12'),
            partner('story.act3.offer.13', 'Determined'),
            dialga('story.act3.offer.14'),
            partner('story.act3.offer.15', 'Determined'),
            palkia('story.act3.offer.16', 'Sad'),
            dialga('story.act3.offer.17', 'Sad'),
            // R53: the cost said to the hero, and the Partner's answer to it (the well, A2-5d).
            dialga('story.act3.offer.17b', 'Sad'),
            partner('story.act3.offer.17c', 'Teary-Eyed'),
            // Owner 2026-11-29 ("conflicting thoughts, inner turmoils"): what the
            // hero would lose, thought; and the Partner wanting it and not, at once.
            heroThinks('story.act3.offer.17d', 'Doubtful'),
            partner('story.act3.offer.17e', 'Teary-Eyed'),
        ],
        door: [narrator('story.act3.offer.door.1'), narrator('story.act3.offer.door.2')],
        /**
         * Owner playtest 2026-11-29 (point 64: "nicer to explore the partner's
         * old town before turning it down"): Dialga lets the pair step into
         * the held hour, over the town's dusk painting, before the song
         * starts. The Partner shows the hero Evensong (the bakery, the tower's
         * roll call, the empty blue step), the hero finds the clue Chime pays
         * at A3-3d, and the Partner finds what they want most is to show it
         * to the hero: what the refusal is made of.
         */
        visit: [
            dialga('story.act3.offer.visit.0', 'Sad'),
            narrator('story.act3.offer.visit.1'),
            partner('story.act3.offer.visit.2', 'Teary-Eyed'),
            hero('story.act3.offer.visit.3'),
            partner('story.act3.offer.visit.4', 'Sad'),
            partner('story.act3.offer.visit.5'),
            heroThinks('story.act3.offer.visit.6', 'Doubtful'),
            partner('story.act3.offer.visit.7', 'Teary-Eyed'),
            partner('story.act3.offer.visit.8', 'Teary-Eyed'),
            heroThinks('story.act3.offer.visit.9'),
            narrator('story.act3.offer.visit.10'),
        ],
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
            // R53: what holding it does now (the square stops skipping) and what is left to do (Act 4).
            palkia('story.act3.offer.26b', 'Sad'),
            dialga('story.act3.offer.26c', 'Determined'),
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
            // Owner 2026-11-29: the hero asks why the door was shut, and the Partner says it plainly.
            hero('story.act3.long-walk.4b'),
            partner('story.act3.long-walk.4c', 'Sad'),
            partner('story.act3.long-walk.4d', 'Happy'),
            heroThinks('story.act3.long-walk.4e'),
        ],
        chime: [chime('story.act3.long-walk.5', 'Happy'), chime('story.act3.long-walk.6')],
        /** Ho-Oh's cracked bell (`faraway-ember` = take): the buyer only wants what is not finished. */
        ember: [chime('story.act3.long-walk.ember.1')],
        give: [partner('story.act3.long-walk.7', 'Sad'), partner('story.act3.long-walk.8')],
        /** #5072 R63: the slip after the promise, a replay clue (Chime only chimes when nervous). */
        hand: [chime('story.act3.long-walk.9', 'Happy'), chime('story.act3.long-walk.9b', 'Worried'), bronzong('story.act3.long-walk.10')],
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
            // Owner 2026-11-29: the hero's first guess (Team Rascal took the post, and the bell), corrected by Nib.
            heroThinks('story.act3.empty-post.6b', 'Doubtful'),
            hero('story.act3.empty-post.6c', 'Angry'),
            zangoose('story.act3.empty-post.6d', 'Worried'),
        ],
        nib: [narrator('story.act3.empty-post.nib.0')],
        /** Nib's first words read `rascal-report`. */
        let: [nib('story.act3.empty-post.nib.let')],
        report: [nib('story.act3.empty-post.nib.report')],
        /** R63: the betrayal said out loud the morning after, and the Partner's disbelief. */
        bell: [
            nib('story.act3.empty-post.7'),
            nib('story.act3.empty-post.7b', 'Sad'),
            partner('story.act3.empty-post.7c', 'Teary-Eyed'),
            // Owner 2026-11-29 ("better at explaining that chimecho was betraying
            // everyone"): to whom, and with what, said in front of the town it
            // was done to; the hero remembers the clue from the heist (A2-2c).
            hero('story.act3.empty-post.7d', 'Worried'),
            nib('story.act3.empty-post.7e', 'Sad'),
            pachirisu('story.act3.empty-post.7f', 'Surprised'),
            magnemite('story.act3.empty-post.7g'),
            heroThinks('story.act3.empty-post.7h', 'Doubtful'),
            zangoose('story.act3.empty-post.8', 'Determined'),
            nib('story.act3.empty-post.8b'),
        ],
        /**
         * Owner 2026-11-29: the buyer's work, left behind. A sweet's wrapper
         * where Chime hung, and the hero adds it to Corsola's pink sweet.
         */
        wrapper: [narrator('story.act3.empty-post.wrapper.1'), heroThinks('story.act3.empty-post.wrapper.2', 'Doubtful')],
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
            // Owner 2026-11-29: why Chime asked for the bell, said to the two it was done to.
            partner('story.act3.stash.16d', 'Worried'),
            sableye('story.act3.stash.16e', 'Sad'),
            // R63: what came before (Chime and the café counter, A2), and what the Partner did.
            hero('story.act3.stash.16b', 'Surprised'),
            sableye('story.act3.stash.16c', 'Angry'),
            partner('story.act3.stash.17', 'Angry'),
            sableye('story.act3.stash.18', 'Angry'),
            partner('story.act3.stash.18b', 'Teary-Eyed'),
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
    },
    // A3-4a
    nib: {
        open: [narrator('story.act3.nib.open.1'), narrator('story.act3.nib.open.2')],
        /**
         * Owner 2026-11-29: the buyer on screen before the Chasm, with no
         * dialogue. Its shadow between the far shelves in the gray, its
         * giggle (a line with no nameplate), and the hero's one thought.
         */
        shadow: [narrator('story.act3.nib.shadow.1'), heroThinks('story.act3.nib.shadow.2', 'Doubtful')],
        shelf: [
            sableye('story.act3.nib.1', 'Angry'),
            nameless('story.act3.nib.2', 'Worried'),
            sableye('story.act3.nib.3', 'Worried'),
            // Owner playtest 2026-11-29 (points 69, 70: "did Nib's name get
            // forgotten?"): yes, and the pair notice it on screen. The ▯▯▯ over
            // its words is the forgetting, not a bug (doc 13 §14 rule 4).
            partner('story.act3.nib.3b', 'Surprised'),
            heroThinks('story.act3.nib.3c', 'Doubtful'),
            zangoose('story.act3.nib.4', 'Worried'),
            nameless('story.act3.nib.5', 'Worried'),
            nameless('story.act3.nib.6', 'Sad'),
            nameless('story.act3.nib.7', 'Sad'),
        ],
        /** #5072 R54: what happened, said by the ones it happened to (the buyer took the name, as it took Evensong). */
        taken: [
            zangoose('story.act3.nib.taken.1', 'Teary-Eyed'),
            sableye('story.act3.nib.taken.2', 'Sad'),
            hero('story.act3.nib.taken.3', 'Sad'),
            nameless('story.act3.nib.taken.4', 'Happy'),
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

/**
 * A3-3a's crowd (owner playtest 2026-11-29, point 66: "the town looked empty
 * in this cutscene even though it mentioned people gathering. should be
 * gathering around chimecho's place where zangoose is now"): townsfolk in a
 * half ring in front of the party post, world px from the post's keeper,
 * all facing it. Pachirisu and Magnemite speak; the rest watch. Each is set
 * down on the nearest ground (`CutsceneStage.spotFor`), and nobody walks.
 */
export const EMPTY_POST_CROWD = [
    { member: ACT3_SQUARE_CAST.pachirisu, dx: -40, dy: 34, facing: 'up-right' },
    { member: ACT3_SQUARE_CAST.magnemite, dx: 44, dy: 30, facing: 'up-left' },
    { member: ACT3_SQUARE_CAST.kangaskhan, dx: -70, dy: 52, facing: 'up-right' },
    { member: ACT3_SQUARE_CAST.chansey, dx: 74, dy: 52, facing: 'up-left' },
    { member: ACT3_SQUARE_CAST.sentret, dx: -16, dy: 58, facing: 'up' },
    { member: ACT3_SQUARE_CAST.azurill, dx: 22, dy: 60, facing: 'up' },
] as const satisfies readonly { member: SceneCastMember; dx: number; dy: number; facing: Direction8 }[];

/**
 * The cast the square stages on its own map, per scene. The scenes told over
 * a painting (A3-1a, A3-2a, A3-3b, A3-4a) declare their own cast inside the
 * scene (`stage.ensureLoaded`).
 */
export function act3SquareAnimations(scene: 'skips' | 'refrain' | 'emptyPost'): CutsceneAnimationDecl {
    const cast =
        scene === 'skips'
            ? [ACT3_SQUARE_CAST.kecleon]
            : scene === 'refrain'
              ? TEAM
              : [ACT3_SQUARE_CAST.zangoose, ACT3_SQUARE_CAST.nib, ...EMPTY_POST_CROWD.map(spot => spot.member)];
    return cast.map(member => ({ species: member.species, animations: CUTSCENE_WALK_ANIMATIONS }));
}

function linesFor(ctx: Act2SquareContext): (table: readonly SceneLine[]) => StoryLine[] {
    return castLines(ctx.script, ACT3_SQUARE_CAST, ctx.speciesName);
}

function pause(ctx: Act2SquareContext, ms: number): Promise<void> {
    return new Promise(resolve => ctx.scene.time.delayedCall(ms, () => resolve()));
}

/**
 * A3-0a's skip, the one thing the square shows rather than says: for the
 * brothers' lines each Kecleon stands behind the OTHER's counter (the green
 * one at the TMs, the purple one at the provisions), then the square puts
 * them back. Each change is one flicker of the night grade, never a walk:
 * neither of them moved. `flickerMs` is how long a flicker holds.
 */
export const SKIPS_SWAP = { flickerMs: 140 } as const;

/** The two twins standing in for the counters' own keepers while the square has them swapped. */
interface SwappedBrothers {
    green: StageActor;
    purple: StageActor;
}

/** One flicker of the night grade around `change` (none under reduced motion: the change is instant). */
async function flicker<T>(ctx: Act3SquareContext, still: boolean, change: () => Promise<T> | T): Promise<T> {
    const flash = still ? null : lightScene(ctx.scene, 'night');
    try {
        const done = await change();
        if (!still) await pause(ctx, SKIPS_SWAP.flickerMs);
        return done;
    } finally {
        flash?.destroy();
    }
}

/**
 * Put each brother at the other's counter: hide the stations' own keepers
 * and stand a twin on each post (`footing: 'post'`, as Jirachi's day 2
 * stands the green one), the purple one in his own coat. Null, with the
 * keepers left as they were, when a twin cannot load.
 */
async function swapCounters(ctx: Act3SquareContext, shop: StagePoint, tms: StagePoint, still: boolean): Promise<SwappedBrothers | null> {
    return flicker(ctx, still, async () => {
        const green = await ctx.stage.spawn(ACT3_SQUARE_CAST.kecleon.species, tms, { facing: 'down', footing: 'post' });
        const purple = await ctx.stage.spawn(TM_KECLEON_CAST.species, shop, { facing: 'down', footing: 'post', variant: TM_KECLEON_COAT });
        if (!green || !purple) {
            for (const twin of [green, purple]) if (twin) ctx.stage.remove(twin);
            return null;
        }
        ctx.setStationNpcVisible('shop', false);
        ctx.setStationNpcVisible('tmshop', false);
        return { green, purple };
    });
}

/** The square puts them back: the twins go, the counters' own keepers return. */
function unswap(ctx: Act3SquareContext, swapped: SwappedBrothers): void {
    ctx.stage.remove(swapped.green);
    ctx.stage.remove(swapped.purple);
    ctx.setStationNpcVisible('shop', true);
    ctx.setStationNpcVisible('tmshop', true);
}

/**
 * A3-0a: the light stutters three times in a minute (a scripted grade, not
 * the real clock: doc 70 §14 item 3), a shake, and the two Kecleon brothers,
 * who share one stall, are each at the other's counter until the square
 * slides back (`SKIPS_SWAP`). Under reduced motion the stutter is one held
 * dusk, there is no shake, and the swap happens without a flicker.
 */
export async function playSquareSkips(ctx: Act3SquareContext, opts: { dinner: boolean }): Promise<void> {
    const say = linesFor(ctx);
    const L = ACT3_SQUARE_LINES.skips;
    const still = ctx.reducedMotion();
    let swapped: SwappedBrothers | null = null;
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
            ctx.director.rumble('light', { reducedMotion: still });
        }
        const shop = ctx.npcAt('shop');
        const tms = ctx.npcAt('tmshop');
        const stall = shop && tms ? { x: (shop.x + tms.x) / 2, y: shop.y } : shop;
        if (stall) await ctx.director.panTo(stall, still ? 0 : 500);
        swapped = shop && tms ? await swapCounters(ctx, shop, tms, still) : null;
        if (swapped) {
            // Each looks at the counter he is standing at, then at his brother.
            void ctx.director.emote(swapped.green.sprite, '?', 700);
            await ctx.director.emote(swapped.purple.sprite, '!', 700);
            swapped.green.faceToward(swapped.purple.position);
            swapped.purple.faceToward(swapped.green.position);
        } else {
            if (shop) void ctx.director.emote(shop, '?', 700);
            if (tms) await ctx.director.emote(tms, '!', 700);
        }
        await ctx.say(say(L.side));
        if (!still) ctx.director.rumble('nudge', { reducedMotion: still });
        const back = swapped;
        swapped = null;
        if (back) await flicker(ctx, still, () => unswap(ctx, back));
        await ctx.say(say(L.back));
        await ctx.say(say(opts.dinner ? L.dinner : L.alone));
        await ctx.say(say(L.persian));
    } finally {
        if (swapped) unswap(ctx, swapped);
        ctx.restoreCamera();
    }
}

/**
 * A3-0b: Team Alakazam walk in by the gate, as in A2-0b, and Alakazam names
 * the Refrain. The map is rolled; at its far edge, a blank corner.
 */
export async function playRefrain(ctx: Act2SquareContext): Promise<void> {
    const { stage, director } = ctx;
    const lines = linesFor(ctx);
    // The map on screen: the east, the blank corner, the Riven Hours on the Gate (`STORY_MAP_STEPS`).
    const say = (table: readonly SceneLine[]) => cueLines(lines(table), storyMapCues(ctx.map, table, STORY_MAP_STEPS.refrain));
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

/**
 * A3-1a's marks on the Halfturn painting (painting px, each body's middle):
 * Lapras in the river off the jetty, Hoothoot up on the bell frame's beam,
 * Slowpoke on the cobbles down to the jetty, and the pair on the grass of
 * the bank, looking down the river. A village seen from above: everyone at
 * `scale` against the painting, so a body is not as tall as a house.
 */
export const HALFTURN_STAGING = {
    lapras: { at: { x: 248, y: 120 }, facing: 'left' },
    hoothoot: { at: { x: 156, y: 93 }, facing: 'down' },
    slowpoke: { at: { x: 178, y: 108 }, facing: 'left' },
    partner: { at: { x: 128, y: 110 }, facing: 'right' },
    hero: { at: { x: 112, y: 114 }, facing: 'right' },
    scale: 0.7,
} as const satisfies Record<string, PaintingMark | number>;

/** What A3-1a loads (declared in the scene): nobody walks; each stands and turns. */
export function halfturnAnimations(script: StoryScript): CutsceneAnimationDecl {
    return paintingAnimations(
        [ACT3_SQUARE_CAST.lapras, ACT3_SQUARE_CAST.hoothoot, ACT3_SQUARE_CAST.slowpoke, script.cast.hero, script.cast.partner].map(member => ({
            species: member.species,
        })),
    );
}

/**
 * A3-1a: Halfturn, over its painting, with its people on it
 * (`HALFTURN_STAGING`); the fallback to `playHalfturnOnMap`. Lapras sighs at its own ferry; Hoothoot and Slowpoke
 * turn to the pair for their lines; the Partner turns up the path, toward
 * whoever is keeping the time.
 */
export async function playHalfturn(ctx: Act2SquareContext): Promise<void> {
    const say = linesFor(ctx);
    const L = ACT3_SQUARE_LINES.halfturn;
    const S = HALFTURN_STAGING;
    const still = ctx.reducedMotion();
    const black = await overBackdrop(ctx.scene, 'halfturn', still ? 0 : 600);
    let cast: PaintingCast<'lapras' | 'hoothoot' | 'slowpoke' | 'hero' | 'partner'> | null = null;
    try {
        cast = await PaintingCast.stand(
            ctx,
            black,
            {
                lapras: paintingRole(ACT3_SQUARE_CAST.lapras, S.lapras, S.scale),
                hoothoot: paintingRole(ACT3_SQUARE_CAST.hoothoot, S.hoothoot, S.scale),
                slowpoke: paintingRole(ACT3_SQUARE_CAST.slowpoke, S.slowpoke, S.scale),
                ...pairRoles(ctx.script, S, S.scale),
            },
            { still, animations: halfturnAnimations(ctx.script) },
        );
        const c = cast;
        await ctx.say(cueLines(say(L.open), { 0: () => void c.emote('lapras', '…') }));
        await ctx.say(cueLines(say(L.ferry), { 1: () => c.face('lapras', 'up-left') }));
        await ctx.say(
            cueLines(say(L.town), {
                0: () => {
                    c.face('hoothoot', 'down-left');
                    void c.emote('hoothoot', '…');
                },
                1: () => c.face('slowpoke', 'left'),
                3: () => {
                    c.face('partner', 'up');
                    void c.emote('partner', '!');
                },
            }),
        );
        await black.lift(still ? 0 : 700);
    } finally {
        black.destroy();
        cast?.dismiss();
        ctx.restoreCamera();
    }
}

/**
 * A3-2a's marks on the `door-of-dusk` painting (painting px): Dialga and
 * Palkia on the summit either side of the painted door, facing each other
 * across it; the pair in front of it, looking up at it. The Partner walks up
 * to the `threshold` in the door's light for the refusal, and on "walks past
 * you to the stairs" off the bottom of the frame (`stairs`, not checked: it
 * is where the Partner leaves to).
 */
export const HOUR_BEFORE_STAGING = {
    dialga: { at: { x: 90, y: 114 }, facing: 'right' },
    palkia: { at: { x: 232, y: 114 }, facing: 'left' },
    hero: { at: { x: 148, y: 124 }, facing: 'up' },
    partner: { at: { x: 172, y: 124 }, facing: 'up' },
    threshold: { x: 160, y: 112 },
    stairs: { x: 150, y: 200 },
    scale: 0.8,
} as const;

/**
 * A3-2a's visit to the held hour (owner playtest 2026-11-29), on the
 * `partner-town-dusk` painting (painting px): the pair on the lane below the
 * tower, the Partner a step ahead, uphill. The lane's stones are the
 * painting's floor (`story-backdrop-anchors.spec.ts`).
 */
export const HOUR_BEFORE_VISIT_STAGING = {
    hero: { at: { x: 176, y: 131 }, facing: 'up-right' },
    partner: { at: { x: 190, y: 126 }, facing: 'up-right' },
    scale: 0.6,
} as const satisfies Record<string, PaintingMark | number>;

/** What A3-2a loads (declared in the scene): the Partner walks to the door and away; the rest stand and turn. */
export function hourBeforeAnimations(script: StoryScript): CutsceneAnimationDecl {
    return paintingAnimations([
        { species: ACT3_SQUARE_CAST.dialga.species },
        { species: ACT3_SQUARE_CAST.palkia.species },
        { species: script.cast.hero.species },
        { species: script.cast.partner.species, walks: true },
    ]);
}

/**
 * A3-2a: the top of Temporal Tower at dusk, told over the `door-of-dusk`
 * painting with an amber glow for the door, the two guardians and the pair
 * on it (`HOUR_BEFORE_STAGING`). Palkia folds in on the opening line; the
 * two quarrel across the door and turn to the pair when the Partner speaks;
 * the door's light comes up and the guardians turn to it; the Partner walks
 * up to the threshold for the refusal, pushes it shut, and walks off past
 * the hero at the end. The refusal is asked in the Partner's voice (the
 * prompt box carries the Partner's portrait, §14 item 5); the middle option
 * answers what the hero said at the well (`well-reply`), and is left out on
 * a save that never answered it. Resolves with the refusal (a box closed
 * without an answer is `door`: the Partner says nothing, which is one of the
 * three).
 */
export async function playHourBefore(ctx: Act2SquareContext, opts: { wellReply: WellReply | null }): Promise<RefusalAnswer> {
    const say = linesFor(ctx);
    const L = ACT3_SQUARE_LINES.offer;
    const S = HOUR_BEFORE_STAGING;
    const still = ctx.reducedMotion();
    const black = await overBackdrop(ctx.scene, 'door-of-dusk', still ? 0 : 900);
    const dusk = 0xffb35c;
    let cast: PaintingCast<'dialga' | 'palkia' | 'hero' | 'partner'> | null = null;
    try {
        cast = await PaintingCast.stand(
            ctx,
            black,
            { dialga: paintingRole(ACT3_SQUARE_CAST.dialga, S.dialga, S.scale), ...pairRoles(ctx.script, S, S.scale) },
            { still, animations: hourBeforeAnimations(ctx.script) },
        );
        const c = cast;
        // "Then the air folds, and Palkia is there too": a pale flash, and Palkia
        // opens out of a seam in the air (doc 70 §14 item 4; the title screen has
        // no Palkia of its own to borrow). Reduced motion: a cut to the mark.
        await ctx.say(cueLines(say(L.open), { 0: () => void c.enter('palkia', paintingRole(ACT3_SQUARE_CAST.palkia, S.palkia, S.scale), { arrive: 'fold' }) }));
        // Then each turns to the pair to say what the quarrel is about.
        await ctx.say(
            cueLines(say(L.quarrel), {
                0: () => void c.emote('dialga', '💢'),
                3: () => void c.emote('palkia', '♪'),
                4: () => c.face('dialga', 'down-right'),
                5: () => c.face('palkia', 'down-left'),
            }),
        );
        // The Partner speaks up, and knows the lane; the town is named, and how it went.
        await ctx.say(
            cueLines(say(L.lane), {
                0: () => void c.emote('partner', '!'),
                2: () => {
                    c.face('palkia', 'down-left');
                    c.face('dialga', 'down-right');
                },
                4: () => void c.emote('partner', '…'),
                10: () => c.face('partner', 'down'),
            }),
        );
        // "(turning to you)": the Partner, to the hero, on what the hero would get back.
        await ctx.say(
            cueLines(say(L.offer), {
                1: () => c.face('partner', 'left'),
                7: () => {
                    c.face('partner', 'left');
                    void c.emote('partner', '…');
                },
            }),
        );
        // The door of dusk opens; the tower plays the evening song (the score's cue). The guardians and the pair turn to it.
        ctx.playScoreCue();
        void black.flare(dusk, { peak: 0.45, inMs: still ? 0 : 900, holdMs: 4000, outMs: still ? 0 : 1200 });
        c.face('dialga', 'up-right');
        c.face('palkia', 'up-left');
        c.face('partner', 'up');
        // The door opens on Evensong at 6:13; Dialga lets the pair step into the
        // held hour before the song starts (the visit), and the song starts as they come back.
        const [opened, song] = L.door;
        await ctx.say(say([opened]));
        await visitEvensong(ctx, c, still);
        await ctx.say(say([song]));
        // A long silence: four seconds, no box (doc 70 A3-2a). The Partner walks up to the door in it.
        await Promise.all([pause(ctx, still ? 1500 : 4000), c.move('partner', S.threshold, 'up')]);
        await ctx.say(say(L.threshold));
        const answer = await askRefusal(ctx, opts.wellReply);
        // "The song stops in the middle of a phrase." (doc 70 A3-2a)
        ctx.stopMusic?.(250);
        await ctx.say(say(L.shut));
        // The glow goes back to being two halves: the two face each other
        // again, and the scene's own track comes back under them.
        c.face('dialga', 'right');
        c.face('palkia', 'left');
        c.face('partner', 'down');
        ctx.playScoreOpening?.();
        await ctx.say(say(L.hold));
        // "walks past you to the stairs without a word. You follow."
        const leaving = c.move('partner', S.stairs, 'down', { alpha: 0, ms: 2200 });
        c.face('hero', 'down');
        await ctx.say(say(L.close));
        await leaving;
        await black.lift(still ? 0 : 900);
        return answer;
    } finally {
        black.destroy();
        cast?.dismiss();
        ctx.restoreTheme();
        ctx.restoreCamera();
    }
}

/**
 * The visit (`ACT3_SQUARE_LINES.offer.visit`): Dialga's invitation on the
 * summit, then the town's dusk painting over it with the pair on its lane
 * (`HOUR_BEFORE_VISIT_STAGING`) while the Partner shows the hero Evensong,
 * then back to the summit on the last line. The summit's cast is hidden
 * while the town is up (it is pinned above any painting) and fades back as
 * the town lifts. When the town's painting will not load, the lines play
 * over the summit as it is.
 */
async function visitEvensong(
    ctx: Act2SquareContext,
    summit: PaintingCast<'dialga' | 'palkia' | 'hero' | 'partner'>,
    still: boolean,
): Promise<void> {
    const say = linesFor(ctx);
    const V = HOUR_BEFORE_VISIT_STAGING;
    const lines = ACT3_SQUARE_LINES.offer.visit;
    const invite = lines.slice(0, 1);
    const inside = lines.slice(1, -1);
    const back = lines.slice(-1);
    await ctx.say(cueLines(say(invite), { 0: () => summit.face('dialga', 'down-right') }));
    const town = await overBackdrop(ctx.scene, 'partner-town-dusk', still ? 0 : 700);
    const summitCast = (['dialga', 'palkia', 'hero', 'partner'] as const)
        .map(id => summit.actor(id)?.sprite)
        .filter((sprite): sprite is NonNullable<typeof sprite> => !!sprite);
    if (town.hasBackdrop) for (const sprite of summitCast) sprite.setVisible(false);
    let pair: PaintingCast<'hero' | 'partner'> | null = null;
    try {
        pair = await PaintingCast.stand(ctx, town, pairRoles(ctx.script, V, V.scale), {
            still,
            animations: paintingAnimations([{ species: ctx.script.cast.hero.species }, { species: ctx.script.cast.partner.species }]),
        });
        const p = pair;
        await ctx.say(
            cueLines(say(inside), {
                // The bakery, down the lane to the left.
                1: () => p.face('partner', 'left'),
                3: () => p.face('partner', 'up-right'),
                // The tower, and its roll call.
                4: () => {
                    p.face('partner', 'up-right');
                    p.face('hero', 'up-right');
                },
                5: () => void p.emote('hero', '?'),
                // The step: empty.
                6: () => {
                    p.face('partner', 'down');
                    void p.emote('partner', '…');
                },
                // They turn from the town to each other.
                7: () => p.face('partner', 'down-left'),
                8: () => p.face('hero', 'up-right'),
            }),
        );
        await Promise.all([ctx.say(say(back)), town.lift(still ? 0 : 700)]);
    } finally {
        pair?.dismiss();
        town.destroy();
        for (const sprite of summitCast) if (sprite.active) sprite.setVisible(true);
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

/**
 * Ask the refusal (`refusalLine`) and read the answer: a box closed without
 * one is `door`. The summit set asks it the same way (`summit-set-cutscene.ts`).
 */
export async function askRefusal(ctx: Pick<Act2SquareContext, 'script' | 'say'>, wellReply: WellReply | null): Promise<RefusalAnswer> {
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
        // The town is already there when the camera arrives: gathered round the
        // post, where Zangoose stands in Chime's place.
        const keeper = post
            ? await stage.spawn(ACT3_SQUARE_CAST.zangoose.species, post, { facing: 'down', depth: 40, footing: 'post' })
            : null;
        actors.push(keeper);
        const crowd = post
            ? await Promise.all(
                  EMPTY_POST_CROWD.map(spot =>
                      stage.spawn(spot.member.species, { x: post.x + spot.dx, y: post.y + spot.dy }, { facing: spot.facing, depth: 39 }),
                  ),
              )
            : [];
        actors.push(...crowd);
        const [pachirisuActor, magnemiteActor] = crowd;
        if (post) await director.panTo({ x: post.x, y: post.y + 28 }, ctx.reducedMotion() ? 0 : 600);
        await ctx.say(say(L.open));
        await ctx.say(
            cueLines(say(L.crowd), {
                0: () => {
                    if (pachirisuActor) void director.emote(pachirisuActor.sprite, '!', 600);
                },
                1: () => {
                    if (magnemiteActor) void director.emote(magnemiteActor.sprite, '…', 600);
                },
            }),
        );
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
        // The town hears it: whose slips went where.
        const at = (key: string) => L.bell.findIndex(line => line.key === key);
        await ctx.say(
            cueLines(say(L.bell), {
                [at('story.act3.empty-post.7f')]: () => {
                    if (pachirisuActor) void director.emote(pachirisuActor.sprite, '!', 600);
                },
                [at('story.act3.empty-post.7g')]: () => {
                    if (magnemiteActor) void director.emote(magnemiteActor.sprite, '💢', 600);
                },
                [at('story.act3.empty-post.8')]: () => {
                    if (keeper) void director.emote(keeper.sprite, '!', 600);
                },
            }),
        );
        // The wrapper under the slip box: the hero sees it.
        await ctx.say(cueLines(say(L.wrapper), { 0: () => void director.emote(ctx.playerSprite, '?', 600) }));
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
        // The labels on their panel (doc 70 §14 item 7), each singled out as the narrator reads it.
        ctx.stash?.show(stashLabelRows(partnerMember));
        await ctx.say(cueLines(say(L.labels), stashLabelCues(ctx.stash, L.labels)));
        ctx.stash?.hide();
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
        ctx.stash?.hide();
        black.destroy();
        for (const actor of cast) ctx.stage.remove(actor);
        ctx.restoreCamera();
    }
}

/**
 * The climb offer: go up to Chime tonight, or later (asked again on the next
 * square entry). The Partner asks it beside the walker (`playSquareReask`),
 * and the way out is the north road. In a party it is asked the same way; a
 * "go" starts the climb for the whole party (doc 68 §3.8).
 */
export async function playChimeClimbOffer(ctx: Act2SquareContext): Promise<ChimeClimbAnswer> {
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
        lines: { go: say(L.go), later: say(L.later) },
        // Up the north road; straight up from the walker on a map without one.
        leaveToward: ctx.roadAt?.('north') ?? { x: ctx.playerSprite.x, y: ctx.playerSprite.y - 200 },
    });
}

/**
 * A3-4a's marks on the hideout painting (painting px), as A3-3b stands its
 * cast there (`STASH_STAGING`): Nib floats on the top shelf among the labels
 * it wrote, Sableye and Zangoose stand below it looking up, and the pair
 * stands in front of the shelves to the right. On `sit` ("sits down on the
 * floor next to the shelf") the Partner walks over under Nib.
 */
export const NIB_STAGING = {
    /** The buyer's shadow, between the far shelves on the right, in the gray (`BUYER_SHADOW`). */
    shadow: { x: 244, y: 82 },
    nameless: { at: { x: 50, y: 72 }, facing: 'down' },
    sableye: { at: { x: 84, y: STASH_FRONT_Y }, facing: 'up-left' },
    zangoose: { at: { x: 108, y: STASH_FRONT_Y }, facing: 'up-left' },
    partner: { at: { x: 150, y: STASH_FRONT_Y }, facing: 'left' },
    hero: { at: { x: 174, y: STASH_FRONT_Y }, facing: 'left' },
    sit: { x: 56, y: STASH_FRONT_Y },
} as const;

/**
 * The buyer's shadow in A3-4a (owner 2026-11-29, report §6 change 3):
 * Pecharunt's own sprite tinted black (`silhouette.ts`), so the shape is the
 * one the team meets at the bottom of the Chasm. It never speaks.
 */
export const BUYER_SHADOW = { species: 'Pecharunt', dexNo: 1025 } as const;

/** What A3-4a loads (declared in the scene): the Partner walks to the shelf; the rest stand, turn and float. */
export function nibAnimations(script: StoryScript): CutsceneAnimationDecl {
    return paintingAnimations([
        { species: BUYER_SHADOW.species },
        { species: ACT3_SQUARE_CAST.nameless.species },
        { species: ACT3_SQUARE_CAST.sableye.species },
        { species: ACT3_SQUARE_CAST.zangoose.species },
        { species: script.cast.hero.species },
        { species: script.cast.partner.species, walks: true },
    ]);
}

/**
 * A3-4a: the morning after Chime, at the mill, over the hideout painting and
 * graypatch grey, with Nib on the top shelf and the gang and the pair below
 * it (`NIB_STAGING`). One comedy beat, then none (doc 13 §12 rule 7):
 * Sableye's shout pops a 💢, Nib looks along the shelves at its own labels,
 * the Partner walks over and sits under it, and Nib tries the name on with a
 * ♪. The faces in the box follow the table's emotions (`ACT3_SQUARE_LINES.nib`).
 * Between the shelf and the sitting down, Zangoose, Sableye and the hero say
 * what happened (`taken`, #5072 R54). Its music is the score's
 * (`story-score.config.ts`, R20). Resolves with the nickname (`keepsake` when the box closed
 * without one: the warm one).
 */
export async function playNib(ctx: Act2SquareContext): Promise<NibNickname> {
    const say = linesFor(ctx);
    const L = ACT3_SQUARE_LINES.nib;
    const S = NIB_STAGING;
    const still = ctx.reducedMotion();
    const black = await overBackdrop(ctx.scene, 'hideout', still ? 0 : 600);
    let cast: PaintingCast<'nameless' | 'sableye' | 'zangoose' | 'hero' | 'partner'> | null = null;
    try {
        cast = await PaintingCast.stand(
            ctx,
            black,
            {
                nameless: paintingRole(ACT3_SQUARE_CAST.nameless, S.nameless),
                sableye: paintingRole(ACT3_SQUARE_CAST.sableye, S.sableye),
                zangoose: paintingRole(ACT3_SQUARE_CAST.zangoose, S.zangoose),
                ...pairRoles(ctx.script, S),
            },
            { still, animations: nibAnimations(ctx.script) },
        );
        const c = cast;
        await ctx.say(say(L.open));
        void black.flare(0x9a9a9a, { peak: 0.35, inMs: still ? 0 : 600, holdMs: 1200, outMs: still ? 0 : 900 });
        // Between the far shelves, in the gray: a peach-shaped shadow, a giggle, and gone.
        const shadow = await stageInPainting(ctx, black, { species: BUYER_SHADOW.species, facing: 'left', at: S.shadow, silhouette: true }, still ? 0 : BALANCE.storySilhouette.fadeInMs);
        await ctx.say(
            cueLines(say(L.shadow), {
                1: () => {
                    if (shadow) void black.moveTo(shadow.sprite, S.shadow, still ? 0 : BALANCE.storySilhouette.fadeOutMs, { alpha: 0 });
                    void c.emote('hero', '!');
                },
            }),
        );
        if (shadow) ctx.stage.remove(shadow);
        await ctx.say(
            cueLines(say(L.shelf), {
                0: () => void c.emote('sableye', '💢'),
                1: () => void c.emote('nameless', '…'),
                2: () => void c.hop('sableye'),
                // The Partner reaches for the name, and it is not there.
                3: () => void c.emote('partner', '!'),
                4: () => void c.emote('hero', '…'),
                5: () => {
                    c.face('zangoose', 'left');
                    void c.emote('zangoose', '…');
                },
                // "looking along the shelves, at every label in its own handwriting": the labels' panel, for that line.
                7: () => {
                    c.face('nameless', 'right');
                    ctx.stash?.show(stashLabelRows(ctx.script.cast.partner));
                },
                8: () => {
                    ctx.stash?.hide();
                    c.face('nameless', 'down');
                    void c.emote('nameless', '…');
                },
            }),
        );
        // What happened, from the ones it happened to; ▯▯▯ looks down at them for its last word.
        await ctx.say(
            cueLines(say(L.taken), {
                0: () => {
                    c.face('zangoose', 'right');
                    void c.emote('zangoose', '…');
                },
                1: () => c.face('sableye', 'right'),
                2: () => void c.emote('hero', '…'),
                3: () => c.face('nameless', 'down'),
            }),
        );
        // "sits down on the floor next to the shelf, and says nothing".
        c.face('zangoose', 'up-left');
        await Promise.all([ctx.say(say(L.sit)), c.move('partner', S.sit, 'up')]);
        const sableye = ACT3_SQUARE_CAST.sableye;
        c.face('sableye', 'up');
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
        if (nickname === 'hey-you') await ctx.say(cueLines(say(L.heyYou), { 0: () => void c.emote('sableye', '♪') }));
        // ▯▯▯ tries it on: `{{nib}}` is the nickname from here.
        const named = castLines(ctx.script.with({ nib: ctx.script.t(nibNameKey(nickname)) }), ACT3_SQUARE_CAST, ctx.speciesName);
        await ctx.say(
            cueLines(named(L.tried), {
                0: () => {
                    void c.emote('nameless', '♪');
                    void c.hop('nameless');
                },
            }),
        );
        await ctx.say(say(L.after));
        await black.lift(still ? 0 : 700);
        return nickname;
    } finally {
        ctx.stash?.hide();
        black.destroy();
        cast?.dismiss();
        ctx.restoreTheme();
        ctx.restoreCamera();
    }
}
