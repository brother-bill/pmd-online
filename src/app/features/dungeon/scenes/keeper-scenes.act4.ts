import type {
    KeeperBeat,
    KeeperCameo,
    KeeperCastMember,
    KeeperChainsDirection,
    KeeperChoice,
    KeeperCondition,
    KeeperLine,
    KeeperSceneSpec,
    KeeperSilhouette,
} from './keeper-scene';
import type { StoryVoice } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { BackdropPoint } from '../../story/scenes/story-staging';
import { AZELF_FIRST, CONFESSION_REPLY_CHOICE_ID, FIRST_VOW_CHOICE_ID } from './keeper-scenes.act2';
import { ARCEUS_FIRST, DARKRAI_VERDICT_CHOICE_ID, SECOND_VOW_CHOICE_ID, YVELTAL_QUESTION_CHOICE_ID } from './keeper-scenes.act3';
import { BOSS_ENDING_BGM, KEEPER_CUE_BGM } from '../../../shared/config/music-registry';
import type { StoryProp } from '../../story/scenes/story-backdrops';
import { storySfxCue, storySfxKey, TOWN_BELL_SFX } from '../../story/config/story-sound.config';
import { THIRD_VOW_CHOICE_ID, THIRD_VOW_OPTIONS } from '../../story/config/vows.config';

/**
 * Act 4's Keeper scenes (doc 71 §4 to §6), Movements 1 to 3: Calyrex at the
 * bottom of Apple Woods' story descent (the steeds, the meal, the little
 * dance and the crossing), Enamorus at Tiny Meadow (optional), the Loyal
 * Three on the three Paths (a chain snaps on each), Ogerpon in Uproar
 * Forest, and Terapagos in Crystal Cave Depths (optional).
 *
 * Written to the voice sheets (doc 71 §14): Calyrex's rustle and regal
 * "we", Glastrier's literal pride, Spectrier's state sandwiches, Enamorus's
 * ribbons, Okidogi's RAWF., Munkidori's Ki-ki-ki., Fezandipiti's preening,
 * Ogerpon's Gapon!, Terapagos's "Mm-hm."
 *
 * STORY scenes, as Acts 2 and 3's: `boss-encounters.config.ts` plays a
 * `*_FIRST` only when the director hands the boss floor its Act 4 beat
 * (`storyKeeperRow`), and the `*_REVISIT` once that beat has played. Keys
 * live under `story.act4.<keeper>.*`.
 *
 * The crossing (A4-1b) is narrated over plain black inside Calyrex's outro
 * (the cold open's format, on purpose: nothing named, nothing shown), with
 * the engine's `{ black }`, `{ pause }` and `{ prompt }` directions
 * (`keeper-scene.ts`). The Loyal Three's chains are drawn (`{ chains }`,
 * `keeper-chains.ts`): a chain of purple light on each one's neck, running
 * up out of sight toward the Chasm, that bites, breaks, re-forms link by
 * link and pulls it away. The palette swap of doc 71 §15 item 6 is not
 * built: the voice change is in the words.
 */

const k = (key: string, emotion?: string): KeeperLine => ({ who: 'keeper', key, emotion });
const hero = (key: string, emotion?: string): KeeperLine => ({ who: 'hero', key, emotion });
const partner = (key: string, emotion?: string): KeeperLine => ({ who: 'partner', key, emotion });
const narrator = (key: string): KeeperLine => ({ who: 'narrator', key });
/** The hero's own mind, not said (doc 14 §4a): the turns where they waver. */
const heroThinks = (key: string, emotion: 'Thinking' | 'Doubtful' = 'Thinking'): KeeperLine => ({ who: 'hero', key, emotion, thought: true });
const glastrier = (key: string, emotion?: string): KeeperLine => ({ who: 'cast:glastrier', key, emotion });
const spectrier = (key: string, emotion?: string): KeeperLine => ({ who: 'cast:spectrier', key, emotion });

/** The plain gift line on a revisit, as Acts 1 to 3. */
const REVISIT_REWARD = { key: 'story.keeper.reward.revisit' };
/** A Keeper's first-scene subtree root, `story.act4.<keeper>.first` (a root, not a line). */
const firstScene = (keeper: string): string => `story.act4.${keeper}.first`;

/** Harrowfield's shrine carrot (A4-1a): the beat having played is the carrot in the bag. */
export const SHRINE_CARROT_BEAT = 'act4.harrowfield';

// ─── Tyranitar, the guest ally (doc 71 §3, §8, §15 item 5) ───

/**
 * Written when Tyranitar joins a Path run as a guest (`story-guests.ts`),
 * one flag per Path: A4-0a's "Yes. Come." The Keeper scene there reads it
 * as `{ guest }` for his body (`TYRANITAR_ON_THE_PATH`).
 */
export const TYRANITAR_PATH_FLAGS = {
    'rock-path': 'act4.tyranitar-guest.rock-path',
    'side-path': 'act4.tyranitar-guest.side-path',
    'forest-path': 'act4.tyranitar-guest.forest-path',
} as const;
export type TyranitarPath = keyof typeof TYRANITAR_PATH_FLAGS;

/** Written when Tyranitar joins the Silent Chasm's descent (doc 71 §8): the Lost and Found counts him. */
export const TYRANITAR_CHASM_FLAG = 'act4.tyranitar-guest.silent-chasm';

/**
 * Tyranitar as a Loyal Three's cast: the story guest walking with the team,
 * his body the live ally beside the hero, by that Path's join flag. He says
 * nothing there; he is on stage while he is on his feet with the team.
 */
const tyranitarGuest = (path: TyranitarPath): KeeperCastMember => ({
    id: 'tyranitar',
    species: 'Tyranitar',
    dexNo: 248,
    offset: { x: -2, y: 2 },
    guest: TYRANITAR_PATH_FLAGS[path],
});

// ─── Calyrex, Apple Woods (A4-1b, key scene, personal) ───

/** The hero's answer to the crossing (doc 71 §13.2): a tone choice, line-swap only. */
export const CROSSING_REPLY_CHOICE_ID = 'crossing-reply';
export const CROSSING_REPLY_OPTIONS = ['asked', 'again', 'dance'] as const;

const C = firstScene('calyrex');

/**
 * The crossing's remembered shapes (`keeper-memory.ts`), on the 320 by 180
 * blank stage, all above the story box: you, at a lamp-lit table; across
 * it, someone larger in your own shape (a grown-up, the one who danced in
 * their chair, `{ shade: 'them', dance: true }`), who goes; and, far off and small in a cool light, a figure
 * on the edge of a well (the Partner, the voice that "sounds like them").
 * On "You let go of the cup to answer" you walk toward it.
 */
export const CROSSING_SHAPES = {
    you: { id: 'you', shape: 'hero', at: { x: 178, y: 112 }, facing: 'left', light: 'lamp' },
    them: { id: 'them', shape: 'hero', at: { x: 134, y: 110 }, scale: 1.35, facing: 'right', light: 'lamp' },
    well: { id: 'well', shape: 'partner', at: { x: 270, y: 62 }, scale: 0.6, facing: 'down-left', light: 'moon' },
    toward: { x: 232, y: 88 },
} as const satisfies Record<'you' | 'them' | 'well', KeeperSilhouette> & { toward: BackdropPoint };

/** Calyrex, thinking out loud: Uxie's rule, made personal. Said after every reply. */
const REVELATION: KeeperBeat[] = [
    k(`${C}.rev.1`),
    // R60: the buyer has a name, and a place at the end of the map.
    k(`${C}.rev.2`, 'Sad'),
    // Owner 2026-11-29 (report §6 change 5): how a forgotten king knows the name.
    k(`${C}.rev.know`),
    k(`${C}.rev.2b`, 'Sad'),
    k(`${C}.rev.3`),
    partner(`${C}.rev.4`, 'Determined'),
    partner(`${C}.rev.5`, 'Sad'),
    // The sum, done twice (doc 71 §23): the Partner's thoughts, narrated.
    narrator(`${C}.rev.5e`),
    // R60: what the rule means for the two of them, said plainly; R30: then nothing, from either.
    partner(`${C}.rev.5b`, 'Crying'),
    hero(`${C}.rev.5c`, 'Teary-Eyed'),
    partner(`${C}.rev.5d`, 'Crying'),
    { pause: 2000 },
    k(`${C}.rev.6`, 'Sad'),
    // Story consistency report 2026-11-29, §8: the rule the Return is built
    // on, from the king a carrot called back, and the Partner keeping it.
    k(`${C}.rev.6b`),
    partner(`${C}.rev.6c`, 'Teary-Eyed'),
    narrator(`${C}.rev.7`),
    // The descent's "there is more" (doc 68 §3.9): 59F, the story walked 20.
    k(`${C}.rev.8`),
];

const CROSSING_REPLY: KeeperChoice = {
    id: CROSSING_REPLY_CHOICE_ID,
    promptKey: 'story.act4.calyrex.crossing-reply',
    asker: 'partner',
    options: CROSSING_REPLY_OPTIONS,
    replies: {
        asked: [partner(`${C}.reply.asked.1`, 'Sad'), ...REVELATION],
        again: [partner(`${C}.reply.again.1`, 'Crying'), partner(`${C}.reply.again.2`, 'Sad'), ...REVELATION],
        // "The hero does the little dance, badly, on purpose." (R61: the dance at every moment the story says it.)
        dance: [narrator(`${C}.reply.dance.0`), { dance: 'hero' }, partner(`${C}.reply.dance.1`, 'Crying'), ...REVELATION],
    },
};

const vow2 = (is: string): KeeperCondition => ({ choice: SECOND_VOW_CHOICE_ID, is });
const yveltal = (is: string): KeeperCondition => ({ choice: YVELTAL_QUESTION_CHOICE_ID, is });

export const CALYREX_FIRST: KeeperSceneSpec = {
    mood: 'calm',
    ambience: 'orchard-hooves',
    cast: [
        { id: 'glastrier', species: 'Glastrier', dexNo: 896, offset: { x: -2, y: 0 }, present: true },
        { id: 'spectrier', species: 'Spectrier', dexNo: 897, offset: { x: 2, y: 0 }, present: true },
    ],
    intro: [
        // The steeds (trimmable inside the scene, doc 71 §16a).
        narrator(`${C}.intro.0`),
        glastrier(`${C}.intro.1`, 'Determined'),
        spectrier(`${C}.intro.2`, 'Determined'),
        glastrier(`${C}.intro.3`),
        spectrier(`${C}.intro.4`, 'Angry'),
        glastrier(`${C}.intro.5`),
        spectrier(`${C}.intro.6`, 'Angry'),
        k(`${C}.intro.7`),
        k(`${C}.intro.8`, 'Happy'),
        // Owner playtest 2026-11-29 (doc 71 §23): a king, met for the first
        // time, and the question the scene answers.
        { emote: 'partner', glyph: '!' },
        partner(`${C}.intro.8b`, 'Surprised'),
        hero(`${C}.intro.8c`, 'Worried'),
        k(`${C}.intro.9`, 'Worried'),
        {
            // The shrine carrot (A4-1a), if Harrowfield played.
            when: { beat: SHRINE_CARROT_BEAT },
            lines: [
                hero(`${C}.carrot.1`),
                k(`${C}.carrot.2`, 'Joyous'),
                glastrier(`${C}.carrot.3`),
                spectrier(`${C}.carrot.4`),
            ],
            otherwise: [partner(`${C}.no-carrot.1`), k(`${C}.no-carrot.2`, 'Happy')],
        },
        // Persian's clue from the charter (A3 epilogue), and a king who will
        // not answer it before dinner, and says why.
        partner(`${C}.mochi.1`, 'Worried'),
        k(`${C}.mochi.2`, 'Worried'),
    ],
    challenge: [k(`${C}.challenge.1`)],
    outro: [
        // The meal, at the harvest table (a staged prop, art pass 2).
        { prop: 'harvestTable' },
        narrator(`${C}.meal.0`),
        k(`${C}.meal.1`, 'Happy'),
        narrator(`${C}.meal.2`),
        // "…does a little dance": the hero, where they sit at the table (R61).
        { dance: 'hero' },
        // The dance has been seen before (the café, the grief talk: doc 71 §23);
        // the Partner's guess is said, and Calyrex confirms it.
        partner(`${C}.meal.3`, 'Joyous'),
        hero(`${C}.meal.4`),
        partner(`${C}.meal.5`),
        hero(`${C}.meal.6`, 'Worried'),
        partner(`${C}.meal.7`, 'Determined'),
        k(`${C}.meal.8`),
        hero(`${C}.meal.9`, 'Worried'),
        k(`${C}.meal.10`),
        // R31: why the hero has no memories (Act 2's toll), and what the dance is.
        k(`${C}.meal.11`),
        // "Show me.": the hero's choice to look, not a branch.
        { prompt: `${C}.show` },
        k(`${C}.shapes`, 'Sad'),
        // The crossing (doc 13 §2's third twist), over black, second person,
        // on its own track (ticket #5223: the meal's track was still playing),
        // with the remembered shapes standing in it (owner playtest
        // 2026-11-29; `CROSSING_SHAPES`): never a face, never a name.
        { music: KEEPER_CUE_BGM.crossing },
        { black: true, memory: true },
        // Doc 71 §12: a kettle, a chair creak, a laugh, then nothing.
        ...storySfxCue('crossingKitchen'),
        { silhouette: CROSSING_SHAPES.you },
        narrator(`${C}.crossing.1`),
        { silhouette: CROSSING_SHAPES.them },
        narrator(`${C}.crossing.2`),
        // The little dance, in their chair: the same two-step the hero's feet keep, and its hop.
        { shade: 'them', dance: true },
        narrator(`${C}.crossing.3`),
        { shade: 'them', out: true },
        narrator(`${C}.crossing.4`),
        narrator(`${C}.crossing.5`),
        narrator(`${C}.crossing.6`),
        { when: vow2('answered'), lines: [narrator(`${C}.crossing.7.answered`)] },
        { when: vow2('both'), lines: [narrator(`${C}.crossing.7.both`)] },
        { when: vow2('look'), lines: [narrator(`${C}.crossing.7.look`)] },
        // The voice from very far away: small, at the edge of a well.
        { silhouette: CROSSING_SHAPES.well },
        narrator(`${C}.crossing.8`),
        narrator(`${C}.crossing.9`),
        // "You let go of the cup to answer.": the hero walks toward the voice.
        { shade: 'you', to: CROSSING_SHAPES.toward, ms: 2600 },
        narrator(`${C}.crossing.10`),
        { when: yveltal('admit'), lines: [narrator(`${C}.crossing.11.admit`)] },
        { when: yveltal('deny'), lines: [narrator(`${C}.crossing.11.deny`)] },
        { when: yveltal('silent'), lines: [narrator(`${C}.crossing.11.silent`)] },
        { black: false },
        // A long silence, no box.
        { pause: 4000 },
        { when: yveltal('admit'), lines: [partner(`${C}.after.admit`, 'Sad')] },
        { when: yveltal('deny'), lines: [partner(`${C}.after.deny`, 'Sad')] },
        // R30: the Partner's silence is a wordless beat, with its face.
        { when: yveltal('silent'), lines: [partner(`${C}.after.silent`, 'Teary-Eyed')] },
        partner(`${C}.after.1`, 'Sad'),
        partner(`${C}.after.2`, 'Crying'),
    ],
    outroChoice: CROSSING_REPLY,
    reward: { key: `${C}.reward` },
};

export const CALYREX_REVISIT: KeeperSceneSpec = {
    mood: 'calm',
    intro: [k('story.act4.calyrex.revisit.intro.1', 'Happy')],
    challenge: [k('story.act4.calyrex.revisit.challenge.1')],
    outro: [k('story.act4.calyrex.revisit.outro.1', 'Happy')],
    reward: REVISIT_REWARD,
};

// ─── Enamorus, Tiny Meadow (A4-1d, optional) ───

const EN = firstScene('enamorus');

export const ENAMORUS_FIRST: KeeperSceneSpec = {
    mood: 'playful',
    intro: [
        k(`${EN}.intro.1`, 'Joyous'),
        // First sight (doc 71 §23).
        partner(`${EN}.intro.1b`, 'Surprised'),
        partner(`${EN}.intro.2`, 'Surprised'),
        k(`${EN}.intro.3`, 'Happy'),
        k(`${EN}.intro.4`),
        k(`${EN}.intro.5`, 'Worried'),
        k(`${EN}.intro.6`),
    ],
    challenge: [k(`${EN}.challenge.1`, 'Joyous')],
    // The untied ribbon (read at the festival, A4-4a): the beat having played.
    outro: [k(`${EN}.outro.1`), narrator(`${EN}.outro.2`)],
    reward: { key: `${EN}.reward` },
};

export const ENAMORUS_REVISIT: KeeperSceneSpec = {
    mood: 'playful',
    intro: [k('story.act4.enamorus.revisit.intro.1', 'Joyous')],
    challenge: [k('story.act4.enamorus.revisit.challenge.1', 'Joyous')],
    outro: [k('story.act4.enamorus.revisit.outro.1')],
    reward: REVISIT_REWARD,
};

// ─── The Loyal Three, the Paths (A4-2b to A4-2d, key scenes) ───

/**
 * `loyal-mercy` (doc 71 §13.2), asked after each chain snaps. One story
 * choice holds one answer, so the three are three ids, one per friend; the
 * finale's waves (A4-5c) and Ogerpon (A4-3a) read each.
 */
export const LOYAL_MERCY_OPTIONS = ['kind', 'silent'] as const;
export const LOYAL_THREE = ['okidogi', 'munkidori', 'fezandipiti'] as const;
export type LoyalOne = (typeof LOYAL_THREE)[number];
export function loyalMercyChoiceId(who: LoyalOne): string {
    return `loyal-mercy-${who}`;
}
/** The prompt the three share: "It wasn't your fault." / "(Say nothing.)" */
export const LOYAL_MERCY_PROMPT = 'story.act4.loyal-mercy.ask';

/** All three answered `kind` (Ogerpon smells it on the masks). */
export const LOYAL_MERCY_ALL_KIND: KeeperCondition = {
    all: LOYAL_THREE.map(who => ({ choice: loyalMercyChoiceId(who), is: 'kind' })),
};

/** The chain pulls a Loyal Three away up the path (the narrator says so), and it is gone. */
function pulledAway(base: string): KeeperBeat[] {
    return [...NECK_CHAIN_PULLS, narrator(`${base}.pulled`), { walk: 'keeper', to: PULLED_AWAY }, { leave: 'keeper' }];
}

function loyalMercy(who: LoyalOne): KeeperChoice {
    const base = `story.act4.${who}.first`;
    return {
        id: loyalMercyChoiceId(who),
        promptKey: LOYAL_MERCY_PROMPT,
        asker: 'hero',
        options: LOYAL_MERCY_OPTIONS,
        replies: {
            // On `kind`, one more line as the chain takes them (bound again); then it bites, and draws them off.
            kind: [{ ...k(`${base}.kind.1`, 'Sad'), voice: 'bound' }, ...pulledAway(base)],
            silent: pulledAway(base),
        },
    };
}

/**
 * A Loyal Three's chain (`keeper-chains.ts`): on its neck, running up out of
 * sight toward the Chasm. `NECK_CHAIN_HELD` is it already there (the Keeper
 * arrives chained); `NECK_CHAIN_SNAPS` glows taut and breaks (the links fall);
 * `NECK_CHAIN_REFORMS` reaches back down link by link; `NECK_CHAIN_PULLS`
 * bites and draws the Keeper off up the path.
 */
export const NECK_CHAIN_HELD: KeeperChainsDirection = { chains: 'keeper', from: 'up', joint: 'neck', reach: false };
const NECK_CHAIN_SNAPS: KeeperBeat[] = [{ chains: 'keeper', state: 'taut' }, { chains: 'keeper', state: 'release' }];
const NECK_CHAIN_REFORMS: KeeperChainsDirection = { chains: 'keeper', from: 'up', joint: 'neck' };
const NECK_CHAIN_PULLS: KeeperBeat[] = [{ chains: 'keeper', state: 'taut' }];
/** Where the chain draws a Loyal Three off to, tiles from its own: up the path, toward the Chasm. */
const PULLED_AWAY = { x: 0, y: -1 } as const;

/** Each friend's mask (doc 71 §5): stone-grey, blue, red. */
const LOYAL_MASK = { okidogi: 'maskCornerstone', munkidori: 'maskWellspring', fezandipiti: 'maskHearthflame' } as const satisfies Record<LoyalOne, StoryProp>;

/** The Keeper's own lines among `beats`, said in `voice` (`KeeperLine.voice`); the rest as they are. */
function inVoice(voice: StoryVoice, beats: readonly KeeperBeat[]): KeeperBeat[] {
    // A line is the one beat with a speaker (no direction has a `who`).
    return beats.map(beat => ('who' in beat && beat.who === 'keeper' ? { ...beat, voice } : beat));
}

/**
 * The snap's lines in their voices (doc 71 §5, §15 item 6): the Keeper's
 * own `free` voice from the break to the chain re-forming, `bound` again
 * after it.
 */
function snapVoices(snap: readonly KeeperBeat[]): KeeperBeat[] {
    const reforms = snap.indexOf(NECK_CHAIN_REFORMS);
    if (reforms < 0) throw new Error('a Loyal Three snap re-forms its chain (NECK_CHAIN_REFORMS)');
    return [...inVoice('free', snap.slice(0, reforms)), ...inVoice('bound', snap.slice(reforms))];
}

/**
 * The shared staging (doc 71 §5): chained at the neck from the start; the
 * fight; the chain glows and breaks; three lines as itself; the chain
 * re-forms (`snap` places `NECK_CHAIN_REFORMS` at the line that says so);
 * the choice; the chain pulls it away toward the Chasm; the mask on the
 * ground. The voice changes with the chain (`KeeperLine.voice`): the
 * Keeper speaks `bound` while it holds and `free` (its face warm again,
 * slower) from the snap until it re-forms.
 */
function loyalOne(
    who: LoyalOne,
    path: TyranitarPath,
    mood: KeeperSceneSpec['mood'],
    intro: KeeperBeat[],
    snap: KeeperBeat[],
): KeeperSceneSpec {
    const base = `story.act4.${who}.first`;
    return {
        mood,
        // Tyranitar walks in with the team when he came (A4-0a's "Yes. Come.").
        cast: [tyranitarGuest(path)],
        // Doc 71 §12: chain links, a toll gate's creak.
        ambience: 'loyal-chains',
        intro: [NECK_CHAIN_HELD, ...inVoice('bound', intro)],
        challenge: inVoice('bound', [k(`${base}.challenge.1`, 'Angry')]),
        // Chained again as the room comes back; the snap's first line is the break.
        outro: [NECK_CHAIN_HELD, ...NECK_CHAIN_SNAPS, ...snapVoices(snap)],
        outroChoice: loyalMercy(who),
        reward: { key: `${base}.reward` },
        // The mask on the ground (a staged prop, art pass 2) while the line says it.
        // R60: the Partner says what the snap showed, after the mask.
        after: [{ prop: LOYAL_MASK[who] }, ...storySfxCue('maskClack'), narrator(`${base}.mask`), partner(`${base}.after.1`, 'Sad')],
    };
}

const OK = firstScene('okidogi');
export const OKIDOGI_FIRST: KeeperSceneSpec = loyalOne(
    'okidogi',
    'rock-path',
    'loud',
    [
        k(`${OK}.intro.1`, 'Angry'),
        // First sight (doc 71 §23): Kirlia's warning, and the chain.
        partner(`${OK}.intro.1b`, 'Worried'),
        hero(`${OK}.intro.2`),
        k(`${OK}.intro.3`),
        k(`${OK}.intro.4`, 'Determined'),
        partner(`${OK}.intro.5`, 'Worried'),
        k(`${OK}.intro.6`, 'Angry'),
    ],
    [
        narrator(`${OK}.snap.0`),
        k(`${OK}.snap.1`, 'Worried'),
        k(`${OK}.snap.2`, 'Sad'),
        k(`${OK}.snap.3`, 'Pain'),
        NECK_CHAIN_REFORMS,
        narrator(`${OK}.snap.4`),
        k(`${OK}.snap.5`, 'Angry'),
    ],
);

const MU = firstScene('munkidori');
export const MUNKIDORI_FIRST: KeeperSceneSpec = loyalOne(
    'munkidori',
    'side-path',
    'swift',
    [
        k(`${MU}.intro.1`, 'Happy'),
        partner(`${MU}.intro.2`),
        k(`${MU}.intro.3`, 'Joyous'),
        k(`${MU}.intro.4`),
        // The kitchen it can see (doc 71 §23): the Partner, afraid, in front of the hero.
        partner(`${MU}.intro.4b`, 'Angry'),
    ],
    [
        narrator(`${MU}.snap.0`),
        k(`${MU}.snap.1`, 'Sad'),
        k(`${MU}.snap.2`, 'Sad'),
        k(`${MU}.snap.3`, 'Worried'),
        NECK_CHAIN_REFORMS,
        narrator(`${MU}.snap.4`),
        k(`${MU}.snap.5`, 'Happy'),
    ],
);

const FE = firstScene('fezandipiti');
export const FEZANDIPITI_FIRST: KeeperSceneSpec = loyalOne(
    'fezandipiti',
    'forest-path',
    'playful',
    // The chain recognized (doc 71 §23): Corsola's light, and Chime's.
    [k(`${FE}.intro.1`, 'Happy'), hero(`${FE}.intro.2`), k(`${FE}.intro.3`, 'Joyous'), partner(`${FE}.intro.3b`, 'Worried')],
    [
        narrator(`${FE}.snap.0`),
        k(`${FE}.snap.1`, 'Sad'),
        k(`${FE}.snap.2`, 'Sad'),
        NECK_CHAIN_REFORMS,
        narrator(`${FE}.snap.3`),
        k(`${FE}.snap.4`, 'Angry'),
    ],
);

const revisitOf = (who: LoyalOne | 'ogerpon' | 'terapagos', mood: KeeperSceneSpec['mood']): KeeperSceneSpec => ({
    mood,
    intro: [k(`story.act4.${who}.revisit.intro.1`)],
    challenge: [k(`story.act4.${who}.revisit.challenge.1`)],
    outro: [k(`story.act4.${who}.revisit.outro.1`)],
    reward: REVISIT_REWARD,
});

// Its revisit's outro says "(the chain glows, faintly)": the chain is there.
const OKIDOGI_REVISIT_BASE = revisitOf('okidogi', 'loud');
export const OKIDOGI_REVISIT: KeeperSceneSpec = { ...OKIDOGI_REVISIT_BASE, outro: [NECK_CHAIN_HELD, ...OKIDOGI_REVISIT_BASE.outro] };
export const MUNKIDORI_REVISIT = revisitOf('munkidori', 'swift');
export const FEZANDIPITI_REVISIT = revisitOf('fezandipiti', 'playful');

// ─── Ogerpon, Uproar Forest (A4-3a, key scene) ───

const OG = firstScene('ogerpon');

/**
 * The Hiding mood (doc 13 §11), staged: on the first visit the boss floor
 * builds without Ogerpon (doc 71 §15 item 7, `hiding-floor.config.ts`). A
 * mask peeks out of a bush, the team follows it across the floor three
 * times, one `peeks` block a peek, and Ogerpon jumps out at the third
 * ('unseen'). A party with a member whose build cannot play that floor
 * hears the peeks at the start of the intro instead (`introBlock`).
 */
export const OGERPON_FIRST: KeeperSceneSpec = {
    mood: 'unseen',
    ambience: 'hiding-forest',
    // Each peek: the bush with the teal mask in it (art pass 2), its clack
    // and the line. On the live floor the bush stands on the peek's tile
    // (`HidingFloor`), so the `{ prop }` is the intro's, when the peeks are
    // said there (a live floor drops it, `floorEncounterBeats`).
    peeks: [
        [{ prop: 'maskBush' }, ...storySfxCue('maskClack'), narrator(`${OG}.hide.0`)],
        [...storySfxCue('maskClack'), narrator(`${OG}.hide.1`)],
        [...storySfxCue('maskClack'), narrator(`${OG}.hide.2`)],
    ],
    // First sight (doc 71 §23): the Partner, caught with the masks.
    intro: [k(`${OG}.intro.1`, 'Angry'), partner(`${OG}.intro.1b`, 'Surprised')],
    challenge: [k(`${OG}.challenge.1`, 'Worried')],
    outro: [
        hero(`${OG}.outro.1`),
        k(`${OG}.outro.2`, 'Surprised'),
        k(`${OG}.outro.3`, 'Surprised'),
        partner(`${OG}.outro.4`, 'Happy'),
        k(`${OG}.outro.5`, 'Inspired'),
        k(`${OG}.outro.6`, 'Sad'),
        k(`${OG}.outro.7`, 'Worried'),
        k(`${OG}.outro.8`, 'Determined'),
        // R60: who holds the chains, and that opening its hands frees them.
        partner(`${OG}.outro.8b`, 'Determined'),
        {
            // `loyal-mercy`, read: all three kind, or any silent.
            when: LOYAL_MERCY_ALL_KIND,
            lines: [k(`${OG}.mercy.kind`, 'Happy')],
            otherwise: [k(`${OG}.mercy.silent`, 'Sad')],
        },
        k(`${OG}.outro.9`, 'Happy'),
        k(`${OG}.outro.10`, 'Worried'),
        partner(`${OG}.outro.11`, 'Happy'),
        k(`${OG}.outro.12`, 'Joyous'),
    ],
    reward: { key: `${OG}.reward` },
};

export const OGERPON_REVISIT = revisitOf('ogerpon', 'unseen');

// ─── Terapagos, Crystal Cave Depths (A4-3b, optional) ───

const TE = firstScene('terapagos');

/** A test, not a fight in spirit: the team breaks the shell. The Stellar Lamp is the beat. */
export const TERAPAGOS_FIRST: KeeperSceneSpec = {
    mood: 'calm',
    // First sight (doc 71 §23).
    intro: [k(`${TE}.intro.1`), partner(`${TE}.intro.1b`, 'Surprised'), k(`${TE}.intro.2`), k(`${TE}.intro.3`)],
    challenge: [k(`${TE}.challenge.1`)],
    // The Stellar Lamp over the hero's head as it is given (art pass 2).
    outro: [
        narrator(`${TE}.outro.0`),
        k(`${TE}.outro.1`),
        { prop: 'stellarLamp', at: 'hero' },
        narrator(`${TE}.outro.2`),
        // R60: what the lamp is for.
        partner(`${TE}.outro.3`, 'Happy'),
    ],
    reward: { key: `${TE}.reward` },
};

export const TERAPAGOS_REVISIT = revisitOf('terapagos', 'calm');

// ─── Pecharunt, the Silent Chasm (A4-5c, A4-5d: the finale) ───

/**
 * Vow 3 (doc 13 §8, doc 71 §13.2): what the hero says as they fade. Asked
 * on each client alone (`local`), on the Vow page (`vow: true`): it is each
 * player's own goodbye to their own Partner (doc 71 §16.1). Read on the
 * hill (A4-6c). The id and options are the vow table's (`vows.config.ts`),
 * re-exported here for the town's scenes that read them.
 */
export { THIRD_VOW_CHOICE_ID, THIRD_VOW_OPTIONS };

/**
 * THE bell (doc 14 §6): the one ring of the campaign, here and at the
 * Return (A4-6c). Its row in `story-sound.config.ts` plays the sourced
 * ring (`EVT_Story_Bell`, on the CDN since 2026-12-20); every other bell in
 * town keeps the guild's assembly bell (`TOWN_BELL_SFX`).
 */
export const BELL_RING_SFX = storySfxKey('bell') ?? TOWN_BELL_SFX;

/** The Act 3 refusal (doc 70 A3-2a) and the Act 2 well reply it carries. */
const REFUSAL_CHOICE_ID = 'refusal';
const WELL_REPLY_CHOICE_ID = 'well-reply';

const P = firstScene('pecharunt');
const okidogi = (key: string, emotion?: string): KeeperLine => ({ who: 'cast:okidogi', key, emotion });
const munkidori = (key: string, emotion?: string): KeeperLine => ({ who: 'cast:munkidori', key, emotion });
const fezandipiti = (key: string, emotion?: string): KeeperLine => ({ who: 'cast:fezandipiti', key, emotion });
const uxie = (key: string, emotion?: string): KeeperLine => ({ who: 'cast:uxie', key, emotion });
const mesprit = (key: string, emotion?: string): KeeperLine => ({ who: 'cast:mesprit', key, emotion });
const azelf = (key: string, emotion?: string): KeeperLine => ({ who: 'cast:azelf', key, emotion });

const refusal = (is: string): KeeperCondition => ({ choice: REFUSAL_CHOICE_ID, is });
const vow1 = (is: string): KeeperCondition => ({ choice: FIRST_VOW_CHOICE_ID, is });
const confession = (is: string): KeeperCondition => ({ choice: CONFESSION_REPLY_CHOICE_ID, is });
const wellLine = (reply: string): KeeperCondition => ({ all: [refusal('well'), { choice: WELL_REPLY_CHOICE_ID, is: reply }] });

/**
 * The credits' new recruits (doc 71 A4-6a: "the Partner at the guild, telling
 * new recruits the story"), on the guild hall's rug (painting px), listening.
 * Two of the town's own small ones, the Azurill by the fountain and a Bidoof,
 * grown into guild age. The Partner who tells it is the save's own species,
 * and a `{ cameo }` names a fixed one, so the teller is heard, not staged.
 */
export const CREDITS_RECRUITS: readonly KeeperCameo[] = [
    { species: 'Azurill', at: { x: 106, y: 128 }, scale: 0.8 },
    { species: 'Bidoof', at: { x: 130, y: 126 }, scale: 0.8 },
];

/** The hero's farewell words, then the Partner lets go (the same for every answer). */
const LETS_GO: KeeperLine[] = [narrator(`${P}.farewell.lets-go`)];

const THIRD_VOW: KeeperChoice = {
    id: THIRD_VOW_CHOICE_ID,
    promptKey: 'story.act4.vow-3.ask',
    asker: 'hero',
    options: THIRD_VOW_OPTIONS,
    replies: { remember: LETS_GO, thanks: LETS_GO, count: LETS_GO },
    local: true,
    vow: true,
};

/** A vow as the credits read it back: the choice that asked it, found in the scene that asks it. */
function vowAskedIn(spec: KeeperSceneSpec, id: string): Pick<KeeperChoice, 'id' | 'promptKey'> {
    const asked = [spec.choice, spec.outroChoice].find(choice => choice?.id === id);
    if (!asked) throw new Error(`keeper-scenes.act4: no scene asks the vow ${id}`);
    return { id: asked.id, promptKey: asked.promptKey };
}

/**
 * The three vows the credits read back in the player's own answers (doc 71
 * A4-6a): Azelf's (Act 2), Arceus's (Act 3) and the hero's goodbye, just
 * asked.
 */
export const CREDITS_VOWS: readonly Pick<KeeperChoice, 'id' | 'promptKey'>[] = [
    vowAskedIn(AZELF_FIRST, FIRST_VOW_CHOICE_ID),
    vowAskedIn(ARCEUS_FIRST, SECOND_VOW_CHOICE_ID),
    { id: THIRD_VOW.id, promptKey: THIRD_VOW.promptKey },
];

/**
 * Pecharunt (doc 71 A4-5c): the hoard, Phase 1 (Pecharunt and the re-bound
 * Loyal Three, the descent's crew, `story-descents.config.ts`), then Phase 2
 * scripted in the outro: Azelf's question, the Partner in the chains, the
 * unbinding, the lake trio, "Keep it.", the farewell and Vow 3 (local), the
 * bell, and the credits (A4-6a) over the guild hall painting.
 *
 * Phase 1 is played together; everything after it reads this client's own
 * save, so each player hears their own Partner's words (doc 71 §16.1). The
 * unbinding and the farewell are recorded by the boss floor after this
 * scene's own beat (`BossEncounter.story.alsoPlays`), each only where it is
 * due, which is what makes them personal.
 *
 * The chains are drawn (`{ chains }`, `keeper-chains.ts`): from Pecharunt's
 * hands to the three friends' necks, and in Phase 2 to the Partner's hands,
 * whatever species the Partner is (the joint dots every sprite carries).
 * They bite, go slack by one link when its hands open a little, bite
 * again, go slack when they open for good, and fall away at the unbinding.
 *
 * The hoard hangs in the dark above the room (`{ hoard }`,
 * `keeper-hoard.ts`): the front door, the festival's paper lanterns, the
 * spoon-shaped light and the music box, swaying on threads, nothing
 * ringing. It hangs in the intro and again as the outro's stage comes up
 * (a new stage after the fight), and lifts with the unbinding's release and
 * its rising rush, up and out of sight with a sweep of motes, while the
 * lines go on.
 *
 * Phase 1 is three waves, one at a time (`CHASM_CREW`, `boss-waves.ts`):
 * Pecharunt stands beside Okidogi, and each friend that falls says its
 * break line on the live floor (`waveBreaks`) as the next stands on its
 * tile. Staging gaps (doc 71 §15 item 20): the kitchen's lamp-yellow is
 * narrated; of the hoard only what has art hangs and lifts (the mountain's
 * song, a little one's name and the town stay in the lines); the hero's
 * bright fade is the room going white; the credits are a narrated roll over
 * the guild hall with the recruits listening (`CREDITS_RECRUITS`), not
 * stills.
 */
export const PECHARUNT_FIRST: KeeperSceneSpec = {
    mood: 'playful',
    ambience: 'silent-chimes',
    cast: [
        { id: 'okidogi', species: 'Okidogi', dexNo: 1014, offset: { x: -2, y: 0 } },
        { id: 'munkidori', species: 'Munkidori', dexNo: 1015, offset: { x: 2, y: 0 } },
        { id: 'fezandipiti', species: 'Fezandipiti', dexNo: 1016, offset: { x: 0, y: -1 } },
        { id: 'uxie', species: 'Uxie', dexNo: 480, offset: { x: -3, y: 1 } },
        { id: 'mesprit', species: 'Mesprit', dexNo: 481, offset: { x: 3, y: 1 } },
        { id: 'azelf', species: 'Azelf', dexNo: 482, offset: { x: 0, y: 2 } },
    ],
    intro: [
        // Everything ever taken, hanging in the dark like wind chimes (doc 71 A4-5c).
        { hoard: 'hang' },
        narrator(`${P}.intro.0`),
        k(`${P}.intro.1`, 'Joyous'),
        // First sight (doc 71 §23): the buyer is small, and the giggle is one
        // the hero has heard twice before (A4-1c on the hill, A4-5b on the stairs).
        { emote: 'partner', glyph: '!' },
        partner(`${P}.intro.1b`, 'Surprised'),
        heroThinks(`${P}.intro.1c`, 'Doubtful'),
        k(`${P}.intro.2`, 'Inspired'),
        partner(`${P}.intro.3`, 'Determined'),
        k(`${P}.intro.4`, 'Happy'),
        // R60: the buyer, named to its face, and what it took.
        partner(`${P}.intro.4b`, 'Angry'),
        k(`${P}.intro.4c`, 'Joyous'),
        k(`${P}.intro.5`),
        hero(`${P}.intro.6`),
        k(`${P}.intro.7`, 'Angry'),
        k(`${P}.intro.8`, 'Joyous'),
        // R30: the hero, hearing about the dancing one, with nothing to say.
        hero(`${P}.intro.9`, 'Teary-Eyed'),
        k(`${P}.intro.10`),
        k(`${P}.intro.11`, 'Angry'),
        // The Partner answers with their own words from the tower (`refusal`).
        { when: refusal('trade'), lines: [partner(`${P}.refusal.trade`, 'Determined')] },
        { when: wellLine('unwish'), lines: [partner(`${P}.refusal.well.unwish`, 'Determined')] },
        { when: wellLine('met'), lines: [partner(`${P}.refusal.well.met`, 'Determined')] },
        { when: wellLine('sit'), lines: [partner(`${P}.refusal.well.sit`, 'Determined')] },
        { when: refusal('door'), lines: [partner(`${P}.refusal.door.1`), narrator(`${P}.refusal.door.2`)] },
        // The re-bound three, dragged up by their chains: Pecharunt holds them.
        narrator(`${P}.intro.12`),
        { enter: 'okidogi' },
        { enter: 'munkidori' },
        { enter: 'fezandipiti' },
        ...LOYAL_THREE.map((who): KeeperChainsDirection => ({ chains: who, joint: 'neck' })),
    ],
    challenge: [k(`${P}.challenge.1`, 'Angry')],
    // Phase 1's three waves, one at a time (`CHASM_CREW`'s `wave`,
    // `boss-waves.ts`): each friend's line as its wave breaks, on the live
    // floor (`loyal-mercy` shortened it, solo).
    waveBreaks: [
        { member: 'Okidogi', beats: [okidogi(`${P}.waves.okidogi`, 'Pain')] },
        { member: 'Munkidori', beats: [munkidori(`${P}.waves.munkidori`, 'Sad')] },
        { member: 'Fezandipiti', beats: [fezandipiti(`${P}.waves.fezandipiti`, 'Sad')] },
    ],
    outro: [
        // The hoard over the room again (the outro's stage is a new one).
        { hoard: 'hang' },
        // The three broken waves back on the stage, still on Pecharunt's chains.
        { enter: 'okidogi' },
        { enter: 'munkidori' },
        { enter: 'fezandipiti' },
        ...LOYAL_THREE.map((who): KeeperChainsDirection => ({ chains: who, joint: 'neck', reach: false })),
        narrator(`${P}.waves.0`),
        // ── Phase 2: scripted, no fight ──
        // Owner playtest 2026-11-29 (doc 71 §23): no instant change of heart.
        // Pecharunt offers the Partner what the Partner wants, the Partner
        // and the hero both want it (the Partner's thoughts narrated, the hero's
        // a thought line, doc 14 §4a), the Partner
        // says so, and refuses anyway; Pecharunt fights it, nearly opens,
        // shuts again, tells why, and agrees only on a threat.
        { music: null },
        narrator(`${P}.phase2.0`),
        // The chains come for the Partner, from Pecharunt's hands to theirs,
        // and the Partner walks into them, toward Pecharunt (drawn on the
        // Partner's own hand points, any species: `keeper-chains.ts`).
        { chains: 'partner' },
        { walk: 'partner', to: { x: 0, y: 1 } },
        { face: 'partner', to: 'keeper' },
        k(`${P}.phase2.offer`, 'Joyous'),
        narrator(`${P}.phase2.waver.0`),
        { face: 'partner', to: 'hero' },
        narrator(`${P}.phase2.waver.1`),
        heroThinks(`${P}.phase2.waver.2`, 'Doubtful'),
        partner(`${P}.phase2.waver.3`, 'Teary-Eyed'),
        { pause: 1500 },
        partner(`${P}.phase2.waver.4`, 'Crying'),
        k(`${P}.phase2.same`, 'Happy'),
        { face: 'partner', to: 'keeper' },
        partner(`${P}.phase2.scared`, 'Sad'),
        narrator(`${P}.phase2.1`),
        // Azelf's question, verbatim (Vow 1, doc 68 §2.7).
        k(`${P}.phase2.ask`),
        { when: vow1('yes'), lines: [hero(`${P}.vow1.yes`)] },
        { when: vow1('later'), lines: [hero(`${P}.vow1.later`)] },
        { when: vow1('silent'), lines: [narrator(`${P}.vow1.silent.0`), partner(`${P}.vow1.silent.1`, 'Determined')] },
        k(`${P}.phase2.2`, 'Sad'),
        narrator(`${P}.phase2.3`),
        // The chains wind round the Partner's arms, and bite.
        { chains: 'partner', state: 'taut' },
        { anim: 'partner', name: 'Hurt', fallback: 'Idle' },
        k(`${P}.phase2.squeeze`, 'Angry'),
        partner(`${P}.phase2.4`, 'Determined'),
        partner(`${P}.phase2.5`),
        k(`${P}.phase2.6`, 'Sad'),
        partner(`${P}.phase2.7`, 'Sad'),
        // The Partner quotes the hero (`confession-reply`, doc 68 §2.9).
        { when: confession('didnt-know'), lines: [partner(`${P}.confession.didnt-know`, 'Sad')] },
        { when: confession('glad'), lines: [partner(`${P}.confession.glad`, 'Teary-Eyed')] },
        { when: confession('paw'), lines: [partner(`${P}.confession.paw.1`, 'Sad'), partner(`${P}.confession.paw.2`, 'Teary-Eyed')] },
        // It nearly opens, and shuts again, and says why: every chain slack
        // by one link, then biting again.
        { chains: 'all', state: 'loosened' },
        narrator(`${P}.phase2.shake.0`),
        { chains: 'all', state: 'taut' },
        { emote: 'keeper', glyph: '…' },
        k(`${P}.phase2.shake.1`, 'Sad'),
        narrator(`${P}.phase2.shake.2`),
        hero(`${P}.phase2.hero`, 'Determined'),
        k(`${P}.phase2.8`, 'Worried'),
        k(`${P}.phase2.shake.3`, 'Angry'),
        partner(`${P}.phase2.9`, 'Determined'),
        // ── The unbinding ──
        { music: BOSS_ENDING_BGM.dontEverForget },
        narrator(`${P}.unbind.0`),
        // Its hands open, and stay open: every chain slack at once.
        { chains: 'all', state: 'slack' },
        narrator(`${P}.unbind.1`),
        narrator(`${P}.unbind.2`),
        // The friends fall out of their chains, and the Partner's let go:
        // everything lifting (doc 71 §12, a rising rush of air).
        { chains: 'all', state: 'release' },
        // Everything hanging in the hollow lifts, slowly, up and out of sight.
        { hoard: 'lift' },
        ...storySfxCue('risingRush'),
        narrator(`${P}.unbind.3`),
        okidogi(`${P}.unbind.4`, 'Happy'),
        // R34: the messages each of them gave the team on its Path (Munkidori's
        // bush for "the big one", Fezandipiti's sorry), said to the others now.
        munkidori(`${P}.unbind.4b`, 'Happy'),
        fezandipiti(`${P}.unbind.4c`, 'Sad'),
        narrator(`${P}.unbind.5`),
        // R60: what going home means, by name, and Alakazam waking.
        narrator(`${P}.unbind.6`),
        // The lake trio, at the edge of the light: Uxie remembers three.
        narrator(`${P}.trio.0`),
        { enter: 'uxie' },
        { enter: 'mesprit' },
        { enter: 'azelf' },
        uxie(`${P}.trio.1`),
        uxie(`${P}.trio.2`, 'Sad'),
        // R34: the other half of Uxie's poem of two springs (Foggy Forest), now earned.
        uxie(`${P}.trio.2b`),
        mesprit(`${P}.trio.3`, 'Worried'),
        azelf(`${P}.trio.4`),
        // The hero remembers (the cold open's format; nothing named, nothing shown).
        { black: true },
        narrator(`${P}.remember.1`),
        { black: false },
        // R30: the grief, with nothing to say.
        hero(`${P}.remember.2`, 'Crying'),
        { pause: 1500 },
        narrator(`${P}.mochi.0`),
        // What the mochi would do, in plain words, and the hero, tempted (doc 71 §23).
        narrator(`${P}.mochi.0b`),
        heroThinks(`${P}.mochi.0c`),
        // "Keep it.": the one option, written by the pen of the Vow page
        // (A4-5c). Recorded nowhere: the unbinding's beat is its record.
        { prompt: `${P}.keep-ask`, vow: true },
        hero(`${P}.keep.1`, 'Determined'),
        k(`${P}.keep.2`, 'Sad'),
        hero(`${P}.keep.3`),
        k(`${P}.keep.4`),
        // ── The farewell (A4-5d): no jokes ──
        { music: null },
        narrator(`${P}.farewell.0`),
        // R60: why the hero is going, in Uxie's words.
        narrator(`${P}.farewell.0b`),
        partner(`${P}.farewell.1`, 'Worried'),
        // R30: slower; a '…' each, and the held silences between.
        hero(`${P}.farewell.1b`, 'Teary-Eyed'),
        { pause: 1500 },
        partner(`${P}.farewell.2`, 'Crying'),
        partner(`${P}.farewell.2b`, 'Crying'),
        { pause: 1500 },
        partner(`${P}.farewell.3`, 'Sad'),
        partner(`${P}.farewell.4`, 'Teary-Eyed'),
        partner(`${P}.farewell.5`, 'Teary-Eyed'),
        // R61: the dance the Partner promised at the festival (A4-4a).
        partner(`${P}.farewell.5b`, 'Crying'),
        hero(`${P}.farewell.5c`, 'Crying'),
    ],
    // Vow 3, then the hero goes, with everyone still there: up through the
    // open Chasm as a small light (owner playtest 2026-11-29: "fly into the
    // sky as a light orb with twinkles and fade away"; a fade under Reduce
    // motion), the bell rings as the light leaves, and a quiet beat with the
    // Partner alone. Only then the white, the credits and the results, which
    // do not say "Dungeon cleared!".
    outroChoice: THIRD_VOW,
    results: { headingKey: `${P}.results.heading`, subheadingKey: `${P}.results.subheading` },
    parting: [
        { ascend: 'hero' },
        // The bell rings. For the first time.
        { sfx: BELL_RING_SFX },
        { pause: 1500 },
        narrator(`${P}.bell.0`),
        narrator(`${P}.bell.1`),
        // R30: alone, with nothing to say yet.
        partner(`${P}.bell.1b`, 'Crying'),
        { pause: 1500 },
        partner(`${P}.bell.2`, 'Teary-Eyed'),
        partner(`${P}.bell.3`, 'Sad'),
        // The quiet beat before anything else is said.
        { pause: 2500 },
    ],
    after: [
        // ── Credits (A4-6a): no beat; the roll, over the guild ("The guild, some time later") ──
        // The new recruits on the rug, listening (`CREDITS_RECRUITS`).
        { black: true, backdrop: 'guild-hall' },
        ...CREDITS_RECRUITS.map(cameo => ({ cameo })),
        { music: BOSS_ENDING_BGM.endingTheme },
        narrator(`${P}.credits.1`),
        // The roll: the act cards' stills, the vows in the player's own
        // answers and the name list, with the Partner's three lines between
        // the blocks (`CreditsRollDialogComponent`).
        {
            credits: {
                between: [partner(`${P}.credits.3`), partner(`${P}.credits.5`), partner(`${P}.credits.7`, 'Happy')],
                vows: CREDITS_VOWS,
            },
        },
        { music: BOSS_ENDING_BGM.epilogueTheme },
        narrator(`${P}.credits.8`),
        narrator(`${P}.credits.9`),
    ] satisfies KeeperBeat[],
};

export const PECHARUNT_REVISIT: KeeperSceneSpec = {
    mood: 'playful',
    intro: [k('story.act4.pecharunt.revisit.intro.1', 'Joyous')],
    challenge: [k('story.act4.pecharunt.revisit.challenge.1')],
    outro: [k('story.act4.pecharunt.revisit.outro.1', 'Happy')],
    reward: REVISIT_REWARD,
};

/** The beats Pecharunt's scene plays besides its own (doc 71 §19 item 9), in order. */
export const PECHARUNT_ALSO_PLAYS = ['act4.unbinding', 'act4.farewell'] as const;

// ─── The Chasm's floors (A4-5a, A4-5b): story floor encounters ───

/**
 * Both are `scene` encounters (`story-floor-encounters.config.ts`):
 * `floor-encounter.ts` stands the speaker beside the stairs as a display
 * actor and plays the intro over the live floor when the team reaches it.
 * The bodies on stage are the `keeper` (that actor), the `hero` and the
 * `partner`; there is no cast. The floor plays the runner's staging
 * directions between the boxes (`floor-staging.ts`) and drops the rest, so
 * no black, prop or tint: the dark, the lamps and the shelves stay told.
 */

/** The leads turn to the Keeper, and it turns to the hero. */
const MOUTH_TURNS: KeeperBeat[] = [
    { face: 'hero', to: 'keeper' },
    { face: 'partner', to: 'keeper' },
    { face: 'keeper', to: 'hero' },
];

/**
 * Darkrai, met again where nobody expects it (owner playtest 2026-11-29:
 * "is this the first time we see darkrai? its odd the party is so
 * nonchalant"): a "!" from the Partner, and the hero's guess, which
 * Darkrai's next line corrects. It was met at Dark Crater (A3-5b).
 */
const MOUTH_SEEN: KeeperBeat[] = [
    { emote: 'partner', glyph: '!' },
    partner('story.act4.mouth.seen', 'Surprised'),
    hero('story.act4.mouth.guess', 'Worried'),
];

/**
 * A4-5a, Darkrai at the mouth, B1F, the `darkrai-verdict` read as a variant.
 * Both sides: the hero and the Partner face Darkrai, and it turns to the
 * hero. On `concede` (the mouth kept dark, told) it parts the dark with a
 * slow Pose (Idle where its sprite has none) and a '…' before it sends them
 * on. On `condemn` (the guild's lamps, told) the room gives a light shake
 * under all that light, and the Partner answers its line with a '…'.
 */
export const DARKRAI_MOUTH: KeeperSceneSpec = {
    mood: 'calm',
    intro: [
        {
            when: { choice: DARKRAI_VERDICT_CHOICE_ID, is: 'concede' },
            lines: [
                narrator('story.act4.mouth.concede.0'),
                ...MOUTH_TURNS,
                ...MOUTH_SEEN,
                k('story.act4.mouth.concede.1'),
                // #5072 R56: the town Darkrai named at Dark Crater is down there.
                k('story.act4.mouth.concede.evensong'),
                { anim: 'keeper', name: 'Pose', fallback: 'Idle' },
                narrator('story.act4.mouth.concede.2'),
                { emote: 'keeper', glyph: '…' },
                k('story.act4.mouth.concede.3', 'Worried'),
                partner('story.act4.mouth.fear', 'Worried'),
                // R60: how far down, and who is there.
                partner('story.act4.mouth.down', 'Determined'),
            ],
            otherwise: [
                narrator('story.act4.mouth.condemn.0'),
                ...MOUTH_TURNS,
                ...MOUTH_SEEN,
                { shake: 'light' },
                k('story.act4.mouth.condemn.1', 'Worried'),
                k('story.act4.mouth.condemn.evensong'),
                { emote: 'partner', glyph: '…' },
                partner('story.act4.mouth.fear', 'Worried'),
                partner('story.act4.mouth.down', 'Determined'),
            ],
        },
    ],
    challenge: [],
    outro: [],
};

/**
 * A4-5b, the Lost and Found, B20F: the hoard's outer room, and Chime, bound,
 * counting. Chime stands with its back to the team (facing up, at the
 * shelves the narration tells) and counts, a '…' per count and a Nod (Idle
 * where its sprite has none) on "Good": three with Tyranitar on his feet
 * beside the team (`{ guest: TYRANITAR_CHASM_FLAG }`), two without. The Partner turns to it with a '!'
 * to ask, and Chime turns to the Partner for its last lines: its counting,
 * then the empty hook and its apology, which the Partner counts with a '…'.
 */
const countGlyphs = (n: number): KeeperBeat[] => Array.from({ length: n }, (): KeeperBeat => ({ emote: 'keeper', glyph: '…' }));
const LOST_AND_FOUND_NOD: KeeperBeat = { anim: 'keeper', name: 'Nod', fallback: 'Idle' };

export const CHIME_LOST_AND_FOUND: KeeperSceneSpec = {
    mood: 'calm',
    keeperName: 'Chime',
    intro: [
        { face: 'keeper', to: 'up' },
        narrator('story.act4.lost-and-found.0'),
        narrator('story.act4.lost-and-found.1'),
        // With Tyranitar on his feet beside the team, "One, two, three."
        // and a '…' each; without him, "One, two." (doc 71 A4-5b).
        {
            when: { guest: TYRANITAR_CHASM_FLAG },
            lines: [...countGlyphs(3), LOST_AND_FOUND_NOD, k('story.act4.lost-and-found.three', 'Sad')],
            otherwise: [...countGlyphs(2), LOST_AND_FOUND_NOD, k('story.act4.lost-and-found.2', 'Sad')],
        },
        k('story.act4.lost-and-found.3', 'Sad'),
        { face: 'partner', to: 'keeper' },
        { emote: 'partner', glyph: '!' },
        partner('story.act4.lost-and-found.4', 'Worried'),
        { face: 'keeper', to: 'partner' },
        k('story.act4.lost-and-found.5'),
        // #5072 R63: the empty hook, and the apology it keeps making; the Partner counts it.
        k('story.act4.lost-and-found.6', 'Sad'),
        { emote: 'partner', glyph: '…' },
        partner('story.act4.lost-and-found.7', 'Sad'),
        // R31: what is on the shelves, by name, and where the rest is.
        partner('story.act4.lost-and-found.8', 'Teary-Eyed'),
        k('story.act4.lost-and-found.9', 'Sad'),
        // Pecharunt, heard from below (doc 71 §23): the giggle from the hill.
        { emote: 'keeper', glyph: '!' },
        narrator('story.act4.lost-and-found.voice.0'),
        { emote: 'partner', glyph: '!' },
        partner('story.act4.lost-and-found.voice.1', 'Worried'),
    ],
    challenge: [],
    outro: [],
};

// ─── Off-story meetings (wild) ───

/**
 * The team reaches an Act 4 boss outside its story beat: a save the story
 * has not brought here yet, an old save that cleared the dungeon before the
 * acts, free play by rank (`boss-encounters.config.ts`, the row's own
 * `first`/`revisit`). Each boss is busy with its want and says, its own
 * way, that this is not the day, so the story scene still lands when it
 * comes. Nothing here tells Act 4: no crossing, no chain snapping, no word
 * of who holds the chains, no lamp. Keys: `story.act4.<keeper>.wild.*`.
 */

const wildScene = (keeper: string): string => `story.act4.${keeper}.wild.first`;
const wildRevisit = (keeper: string, mood: KeeperSceneSpec['mood']): KeeperSceneSpec => ({
    mood,
    intro: [k(`story.act4.${keeper}.wild.revisit.intro.1`)],
    challenge: [k(`story.act4.${keeper}.wild.revisit.challenge.1`)],
    outro: [k(`story.act4.${keeper}.wild.revisit.outro.1`)],
    reward: REVISIT_REWARD,
});

const CW = wildScene('calyrex');
export const CALYREX_WILD_FIRST: KeeperSceneSpec = {
    mood: 'calm',
    intro: [
        k(`${CW}.intro.1`),
        partner(`${CW}.intro.2`, 'Surprised'),
        k(`${CW}.intro.3`, 'Happy'),
        k(`${CW}.intro.4`, 'Worried'),
        k(`${CW}.intro.5`),
    ],
    challenge: [k(`${CW}.challenge.1`)],
    outro: [k(`${CW}.outro.1`, 'Happy'), k(`${CW}.outro.2`)],
    reward: { key: `${CW}.reward` },
    after: [partner(`${CW}.after.1`)],
};
export const CALYREX_WILD_REVISIT = wildRevisit('calyrex', 'calm');

const EW = wildScene('enamorus');
export const ENAMORUS_WILD_FIRST: KeeperSceneSpec = {
    mood: 'playful',
    intro: [
        k(`${EW}.intro.1`, 'Joyous'),
        hero(`${EW}.intro.2`),
        k(`${EW}.intro.3`, 'Happy'),
        k(`${EW}.intro.4`, 'Worried'),
    ],
    challenge: [k(`${EW}.challenge.1`, 'Joyous')],
    outro: [k(`${EW}.outro.1`)],
    reward: { key: `${EW}.reward` },
};
export const ENAMORUS_WILD_REVISIT = wildRevisit('enamorus', 'playful');

const OW = wildScene('okidogi');
export const OKIDOGI_WILD_FIRST: KeeperSceneSpec = {
    mood: 'loud',
    intro: [
        k(`${OW}.intro.1`, 'Angry'),
        partner(`${OW}.intro.2`, 'Worried'),
        k(`${OW}.intro.3`),
        k(`${OW}.intro.4`, 'Determined'),
        k(`${OW}.intro.5`),
    ],
    challenge: [k(`${OW}.challenge.1`, 'Angry')],
    outro: [k(`${OW}.outro.1`)],
    reward: { key: `${OW}.reward` },
    after: [partner(`${OW}.after.1`, 'Worried')],
};
export const OKIDOGI_WILD_REVISIT = wildRevisit('okidogi', 'loud');

const MW = wildScene('munkidori');
export const MUNKIDORI_WILD_FIRST: KeeperSceneSpec = {
    mood: 'swift',
    intro: [
        k(`${MW}.intro.1`, 'Happy'),
        hero(`${MW}.intro.2`),
        k(`${MW}.intro.3`, 'Joyous'),
        k(`${MW}.intro.4`),
        partner(`${MW}.intro.5`),
    ],
    challenge: [k(`${MW}.challenge.1`, 'Joyous')],
    outro: [k(`${MW}.outro.1`)],
    reward: { key: `${MW}.reward` },
};
export const MUNKIDORI_WILD_REVISIT = wildRevisit('munkidori', 'swift');

const FW = wildScene('fezandipiti');
export const FEZANDIPITI_WILD_FIRST: KeeperSceneSpec = {
    mood: 'playful',
    intro: [
        k(`${FW}.intro.1`, 'Happy'),
        partner(`${FW}.intro.2`),
        k(`${FW}.intro.3`, 'Joyous'),
        k(`${FW}.intro.4`),
    ],
    challenge: [k(`${FW}.challenge.1`, 'Determined')],
    outro: [k(`${FW}.outro.1`, 'Sad')],
    reward: { key: `${FW}.reward` },
};
export const FEZANDIPITI_WILD_REVISIT = wildRevisit('fezandipiti', 'playful');

const GW = wildScene('ogerpon');
export const OGERPON_WILD_FIRST: KeeperSceneSpec = {
    mood: 'unseen',
    intro: [
        narrator(`${GW}.intro.0`),
        k(`${GW}.intro.1`, 'Surprised'),
        partner(`${GW}.intro.2`, 'Happy'),
        k(`${GW}.intro.3`, 'Worried'),
        k(`${GW}.intro.4`),
    ],
    challenge: [k(`${GW}.challenge.1`, 'Determined')],
    outro: [k(`${GW}.outro.1`, 'Happy'), k(`${GW}.outro.2`, 'Sad')],
    reward: { key: `${GW}.reward` },
};
export const OGERPON_WILD_REVISIT = wildRevisit('ogerpon', 'unseen');

const TW = wildScene('terapagos');
export const TERAPAGOS_WILD_FIRST: KeeperSceneSpec = {
    mood: 'calm',
    intro: [
        k(`${TW}.intro.1`),
        partner(`${TW}.intro.2`, 'Surprised'),
        k(`${TW}.intro.3`),
        k(`${TW}.intro.4`),
    ],
    challenge: [k(`${TW}.challenge.1`)],
    outro: [k(`${TW}.outro.1`)],
    reward: { key: `${TW}.reward` },
};
export const TERAPAGOS_WILD_REVISIT = wildRevisit('terapagos', 'calm');

/** Veiled on purpose: the campaign's antagonist, met before its story. A child in a shell, and nothing more said. */
const PW = wildScene('pecharunt');
export const PECHARUNT_WILD_FIRST: KeeperSceneSpec = {
    mood: 'playful',
    intro: [
        narrator(`${PW}.intro.0`),
        k(`${PW}.intro.1`, 'Joyous'),
        partner(`${PW}.intro.2`, 'Worried'),
        k(`${PW}.intro.3`, 'Happy'),
        k(`${PW}.intro.4`),
    ],
    challenge: [k(`${PW}.challenge.1`, 'Joyous')],
    outro: [k(`${PW}.outro.1`, 'Sad'), k(`${PW}.outro.2`, 'Happy')],
    reward: { key: `${PW}.reward` },
    after: [partner(`${PW}.after.1`, 'Worried')],
};
export const PECHARUNT_WILD_REVISIT = wildRevisit('pecharunt', 'playful');

/** Every Act 4 Keeper scene, for the key validator and the specs. */
export const ACT4_KEEPER_SCENES: Readonly<Record<string, KeeperSceneSpec>> = {
    CALYREX_FIRST,
    CALYREX_REVISIT,
    ENAMORUS_FIRST,
    ENAMORUS_REVISIT,
    OKIDOGI_FIRST,
    OKIDOGI_REVISIT,
    MUNKIDORI_FIRST,
    MUNKIDORI_REVISIT,
    FEZANDIPITI_FIRST,
    FEZANDIPITI_REVISIT,
    OGERPON_FIRST,
    OGERPON_REVISIT,
    TERAPAGOS_FIRST,
    TERAPAGOS_REVISIT,
    PECHARUNT_FIRST,
    PECHARUNT_REVISIT,
    DARKRAI_MOUTH,
    CHIME_LOST_AND_FOUND,
    CALYREX_WILD_FIRST,
    CALYREX_WILD_REVISIT,
    ENAMORUS_WILD_FIRST,
    ENAMORUS_WILD_REVISIT,
    OKIDOGI_WILD_FIRST,
    OKIDOGI_WILD_REVISIT,
    MUNKIDORI_WILD_FIRST,
    MUNKIDORI_WILD_REVISIT,
    FEZANDIPITI_WILD_FIRST,
    FEZANDIPITI_WILD_REVISIT,
    OGERPON_WILD_FIRST,
    OGERPON_WILD_REVISIT,
    TERAPAGOS_WILD_FIRST,
    TERAPAGOS_WILD_REVISIT,
    PECHARUNT_WILD_FIRST,
    PECHARUNT_WILD_REVISIT,
};
