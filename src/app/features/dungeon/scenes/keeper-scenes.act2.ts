import type { KeeperCastMember, KeeperDirection, KeeperFormeChange, KeeperLine, KeeperSceneSpec } from './keeper-scene';

/**
 * Act 2's Keeper scenes (doc 68 §2.3, §2.4), Movements 1 and 2: Ho-Oh,
 * Celebi, Latias, Latios, and Team Rascal at the end of the back-lanes
 * chase (not a Keeper, the same engine: doc 68 §1.2).
 *
 * Written to the voice sheets (doc 68 §2.10): every Keeper has its sound
 * (in italics in the doc, in parentheses or as a word here), one habit, at
 * least one line where it thinks out loud, and at most one revelation per
 * scene.
 *
 * These are STORY scenes: `boss-encounters.config.ts` plays a `*_FIRST`
 * only when the director hands this boss floor its Act 2 beat
 * (`storyKeeperRow`), and the `*_REVISIT` only once that beat has played.
 * A save outside Act 2 (the act is unreleased, or free play reached the
 * dungeon first) meets the Keeper's off-story pair instead (`*_WILD_*`,
 * below; #3355), never the guardian template. The Aegis Caves' Regis and
 * Meteor Cave's Deoxys are optional and beatless: plain Keeper rows.
 *
 * Keys live under `story.keeper.<species>.*` like Act 1's: a Keeper's lines
 * belong to the Keeper, not to an act, because the revisit outlives the act.
 * Team Rascal's are `story.act2.rascal.chase.*`: they are a gang in a story,
 * not the guardian of a place.
 *
 * Movements 3 to 5 (Kyogre, Groudon, Rayquaza, Jirachi's bed, the lake
 * trio) follow the same pattern; Jirachi's bed is a `pass` scene (no fight).
 *
 * For the next builder: a new Keeper is a spec here, a
 * `storyKeeperRow` in `boss-encounters.config.ts`, a block of keys, and an
 * entry in `ACT2_KEEPER_SCENES` (the key and script-catalog specs read it).
 * Two-Keeper staging is `cast` plus `{ enter }` / `{ leave }` directions;
 * a choice the fight earns is `outroChoice`; a grey arena is `wash`.
 */

const k = (key: string, emotion?: string): KeeperLine => ({ who: 'keeper', key, emotion });
const hero = (key: string, emotion?: string): KeeperLine => ({ who: 'hero', key, emotion });
const partner = (key: string, emotion?: string): KeeperLine => ({ who: 'partner', key, emotion });
const narrator = (key: string): KeeperLine => ({ who: 'narrator', key });
/**
 * The hero's own mind, before they answer (Act 2 review 2026-11-29, doc 14
 * §4a): a thought line, drawn apart from speech, in brackets in the pack.
 * `Thinking` looks inward (Sigh), `Doubtful` worried; both fall back to the
 * hero's Normal face where a species lacks them.
 */
const heroThinks = (key: string, emotion: 'Thinking' | 'Doubtful' = 'Thinking'): KeeperLine => ({ who: 'hero', key, emotion, thought: true });
const cast = (id: string) => (key: string, emotion?: string): KeeperLine => ({ who: `cast:${id}`, key, emotion });

/** The plain gift line on a revisit, as Act 1's. */
const REVISIT_REWARD = { money: 1000, key: 'story.keeper.reward.revisit' };

/**
 * The legendaries' set pieces from the title film (owner R12,
 * `legend-rings.ts`): each of the shore's three plays its own on its first
 * word and on its challenge, in every scene it has.
 */
const SURGE: KeeperDirection = { rings: 'sea' };
const ROAR: KeeperDirection = { rings: 'magma' };
const STORM: KeeperDirection = { rings: 'storm' };

/**
 * Ho-Oh's fire (owner R15, `keeper-fire.ts`): the tower's last fire, which
 * its lines talk to. Lit as the scene opens, it burns through the
 * challenge; lit again for the outro, where the first scene lets it go out.
 */
const FIRE_LIT: KeeperDirection = { fire: 'lit' };
const FIRE_OUT: KeeperDirection = { fire: 'out' };

// ─── Ho-Oh, Mt. Faraway (A2-1b, key scene) ───

/** Raikou, when the team told it to go and find Ho-Oh (`raikou-wait` = go). */
const RAIKOU_CAST: KeeperCastMember = { id: 'raikou', species: 'Raikou', dexNo: 243, offset: { x: 2, y: 1 } };
const raikou = cast('raikou');

/** The team met all three of Ho-Oh's beasts in Act 1. */
const MET_THE_BEASTS = {
    all: [{ cleared: 'lightning-field' }, { cleared: 'deep-dark-crater' }, { cleared: 'northwind-field' }],
} as const;

export const HO_OH_FIRST: KeeperSceneSpec = {
    mood: 'solemn',
    cast: [RAIKOU_CAST],
    intro: [
        FIRE_LIT,
        partner('story.keeper.ho-oh.first.intro.1', 'Worried'),
        k('story.keeper.ho-oh.first.intro.2'),
        hero('story.keeper.ho-oh.first.intro.3'),
        k('story.keeper.ho-oh.first.intro.4'),
        k('story.keeper.ho-oh.first.intro.5', 'Sad'),
        k('story.keeper.ho-oh.first.intro.6'),
        {
            when: MET_THE_BEASTS,
            lines: [
                partner('story.keeper.ho-oh.first.beasts.1'),
                k('story.keeper.ho-oh.first.beasts.2', 'Sad'),
                k('story.keeper.ho-oh.first.beasts.3', 'Sad'),
            ],
        },
        {
            // R34: the Partner promised Suicune (`story.keeper.suicune.first.outro.4`)
            // to carry its message to Ho-Oh. A team that met Suicune but not
            // all three still keeps that promise, in Suicune's name.
            when: { all: [{ cleared: 'northwind-field' }, { not: MET_THE_BEASTS }] },
            lines: [
                partner('story.keeper.ho-oh.first.suicune.1'),
                k('story.keeper.ho-oh.first.beasts.2', 'Sad'),
                k('story.keeper.ho-oh.first.beasts.3', 'Sad'),
            ],
        },
        {
            when: { choice: 'entei-fire', is: 'let' },
            lines: [k('story.keeper.ho-oh.first.entei-let')],
        },
        {
            // The first Keeper to interrupt another Keeper's scene.
            when: { choice: 'raikou-wait', is: 'go' },
            lines: [
                { enter: 'raikou' },
                raikou('story.keeper.ho-oh.first.raikou.1', 'Determined'),
                k('story.keeper.ho-oh.first.raikou.2', 'Surprised'),
                raikou('story.keeper.ho-oh.first.raikou.3'),
                raikou('story.keeper.ho-oh.first.raikou.4'),
                { leave: 'raikou' },
            ],
        },
    ],
    challenge: [
        k('story.keeper.ho-oh.first.challenge.1', 'Angry'),
        partner('story.keeper.ho-oh.first.challenge.2', 'Worried'),
    ],
    // Why the fire goes out, said before it does (owner playtest 2026-11-29:
    // "im confused on why they let the fire go out"). Ho-Oh kept the fire
    // so it could believe the tower still stood, and so never left it, not
    // even for the three beasts it raised. It names Lugia's mistake as its
    // own, chooses the three over the ash, and only then lets the fire go.
    // Afterwards it says what that means for the team: the act's work is
    // standing with Keepers who hold on alone (Lugia's `healed.4`).
    outro: [
        FIRE_LIT,
        k('story.keeper.ho-oh.first.outro.decide.1', 'Sad'),
        partner('story.keeper.ho-oh.first.outro.decide.2', 'Worried'),
        k('story.keeper.ho-oh.first.outro.decide.3', 'Sad'),
        k('story.keeper.ho-oh.first.outro.decide.4'),
        k('story.keeper.ho-oh.first.outro.decide.5', 'Determined'),
        narrator('story.keeper.ho-oh.first.outro.1'),
        FIRE_OUT,
        k('story.keeper.ho-oh.first.outro.2', 'Sad'),
        k('story.keeper.ho-oh.first.outro.onward.1'),
        k('story.keeper.ho-oh.first.outro.onward.2', 'Determined'),
        narrator('story.keeper.ho-oh.first.outro.3'),
        k('story.keeper.ho-oh.first.outro.4'),
        partner('story.keeper.ho-oh.first.outro.5', 'Worried'),
        k('story.keeper.ho-oh.first.outro.6'),
    ],
    outroChoice: {
        id: 'faraway-ember',
        promptKey: 'story.keeper.ho-oh.first.ember.ask',
        options: ['take', 'leave'],
        replies: {
            take: [
                partner('story.keeper.ho-oh.first.ember.take.1'),
                k('story.keeper.ho-oh.first.ember.take.2', 'Happy'),
            ],
            leave: [k('story.keeper.ho-oh.first.ember.leave.1')],
        },
    },
    reward: { money: 1000, key: 'story.keeper.ho-oh.first.reward' },
    // Lugia's cameo (doc 68 §2.3): two Keepers who have not spoken in a
    // lifetime, and neither says anything. Told over the summit's view of the
    // sea, Lugia's own sprite gliding small and far below (art pass 2), over
    // the sea of clouds and above the story box the whole way.
    after: [
        { black: true, backdrop: 'faraway-sea' },
        { cameo: { species: 'Lugia', at: { x: 300, y: 118 }, to: { x: 170, y: 104 }, ms: 7000, scale: 0.45 } },
        narrator('story.keeper.ho-oh.first.after.1'),
        { black: false },
        narrator('story.keeper.ho-oh.first.after.2'),
    ],
};

export const HO_OH_REVISIT: KeeperSceneSpec = {
    mood: 'solemn',
    intro: [
        k('story.keeper.ho-oh.revisit.intro.1'),
        {
            when: { choice: 'faraway-ember', is: 'take' },
            lines: [k('story.keeper.ho-oh.revisit.take.1')],
        },
    ],
    challenge: [k('story.keeper.ho-oh.revisit.challenge.1', 'Determined')],
    outro: [k('story.keeper.ho-oh.revisit.outro.1', 'Happy')],
    reward: REVISIT_REWARD,
};

// ─── Celebi, Purity Forest (A2-1c, optional) ───

export const CELEBI_FIRST: KeeperSceneSpec = {
    mood: 'playful',
    intro: [
        k('story.keeper.celebi.first.intro.1', 'Joyous'),
        partner('story.keeper.celebi.first.intro.2', 'Surprised'),
        k('story.keeper.celebi.first.intro.3'),
        k('story.keeper.celebi.first.intro.4'),
        partner('story.keeper.celebi.first.intro.5'),
        k('story.keeper.celebi.first.intro.6', 'Happy'),
    ],
    challenge: [k('story.keeper.celebi.first.challenge.1', 'Joyous')],
    outro: [
        k('story.keeper.celebi.first.outro.1', 'Happy'),
        // The one line that pays off at the end of the game, said to the
        // Partner, not the hero (doc 68 §2.3).
        k('story.keeper.celebi.first.outro.2'),
        partner('story.keeper.celebi.first.outro.3', 'Surprised'),
        k('story.keeper.celebi.first.outro.4'),
        k('story.keeper.celebi.first.outro.5', 'Joyous'),
    ],
    reward: { money: 1000, key: 'story.keeper.celebi.first.reward' },
    after: [partner('story.keeper.celebi.first.after.1')],
};

export const CELEBI_REVISIT: KeeperSceneSpec = {
    mood: 'playful',
    intro: [k('story.keeper.celebi.revisit.intro.1', 'Joyous')],
    challenge: [k('story.keeper.celebi.revisit.challenge.1', 'Happy')],
    outro: [k('story.keeper.celebi.revisit.outro.1', 'Joyous')],
    reward: REVISIT_REWARD,
};

// ─── Latias, Pitfall Valley (A2-2b) ───

/**
 * The choice that defines Movement 2 (`latias-home`), asked after her test:
 * the fight is how she learns the team can get her to her brother.
 *
 * She is SEEN, waiting on the ledge when the team walks in ('calm'), as she
 * is at the café (A2-2a, `act2-cafe-cutscene.ts`): the owner's call of
 * 2026-11-06, which retired her invisible staging, and with it every line
 * that said so. Plain words, "my brother" with no name, and the summit
 * described (gray, silent) rather than named.
 */
export const LATIAS_HOME_CHOICE_ID = 'latias-home';

export const LATIAS_FIRST: KeeperSceneSpec = {
    mood: 'calm',
    intro: [
        narrator('story.keeper.latias.first.intro.1'),
        k('story.keeper.latias.first.intro.2', 'Surprised'),
        partner('story.keeper.latias.first.intro.3'),
        k('story.keeper.latias.first.intro.4'),
        hero('story.keeper.latias.first.intro.5'),
        k('story.keeper.latias.first.intro.6', 'Sad'),
    ],
    challenge: [
        k('story.keeper.latias.first.challenge.1', 'Determined'),
        partner('story.keeper.latias.first.challenge.2'),
    ],
    outro: [
        k('story.keeper.latias.first.outro.1', 'Happy'),
        // Act 2 review 2026-11-29: at the café she was going "whatever he
        // said"; the Partner holds her to it, and she says why she wavers.
        partner('story.keeper.latias.first.outro.1b', 'Surprised'),
        k('story.keeper.latias.first.outro.1c', 'Worried'),
        k('story.keeper.latias.first.outro.2', 'Sad'),
        heroThinks('story.keeper.latias.first.outro.3', 'Doubtful'),
    ],
    outroChoice: {
        id: LATIAS_HOME_CHOICE_ID,
        promptKey: 'story.keeper.latias.first.ask',
        options: ['stay', 'come'],
        replies: {
            // Why she stays, said where she decides it, and the team's
            // reaction; Latios's floor says it again for whoever skipped.
            stay: [
                k('story.keeper.latias.first.reply.stay.1', 'Sad'),
                partner('story.keeper.latias.first.reply.stay.1b', 'Worried'),
                k('story.keeper.latias.first.reply.stay.1c'),
                k('story.keeper.latias.first.reply.stay.2'),
            ],
            come: [
                k('story.keeper.latias.first.reply.come.1', 'Joyous'),
                partner('story.keeper.latias.first.reply.come.2', 'Determined'),
                k('story.keeper.latias.first.reply.come.3', 'Happy'),
            ],
        },
    },
    reward: { money: 1000, key: 'story.keeper.latias.first.reward' },
};

export const LATIAS_REVISIT: KeeperSceneSpec = {
    mood: 'calm',
    intro: [k('story.keeper.latias.revisit.intro.1', 'Happy')],
    challenge: [k('story.keeper.latias.revisit.challenge.1', 'Determined')],
    outro: [k('story.keeper.latias.revisit.outro.1', 'Happy')],
    reward: REVISIT_REWARD,
};

// ─── Latios, Northern Range (A2-2d) ───

const LATIAS_CAST: KeeperCastMember = { id: 'latias', species: 'Latias', dexNo: 380, offset: { x: -2, y: 1 } };
const latias = cast('latias');
const LATIAS_CAME = { choice: LATIAS_HOME_CHOICE_ID, is: 'come' } as const;

/** Written when Chime joins the Northern Range run as a guest (`story-guests.ts`). */
export const CHIME_NORTHERN_RANGE_FLAG = 'act2.chime-guest.northern-range';

/**
 * Chime as a Keeper scene's cast: the story guest walking with the team
 * (`story-guests.ts`), its body the live ally beside the hero, by the join
 * flag of that run (owner playtest 2026-11-29: "Pikachu talks to Chime in
 * the outro and their sprite isn't there").
 */
const chimeGuest = (flag: string): KeeperCastMember => ({ id: 'chime', species: 'Chimecho', dexNo: 358, name: 'Chime', offset: { x: 2, y: 2 }, guest: flag });
const CHIME_AT_NORTHERN_RANGE = { guest: CHIME_NORTHERN_RANGE_FLAG } as const;

export const LATIOS_FIRST: KeeperSceneSpec = {
    mood: 'solemn',
    wash: 'graypatch',
    cast: [LATIAS_CAST, chimeGuest(CHIME_NORTHERN_RANGE_FLAG)],
    intro: [
        narrator('story.keeper.latios.first.intro.1'),
        // What the gray is, for a player who skipped a day (Act 2 review 2026-11-29).
        partner('story.keeper.latios.first.intro.1b', 'Worried'),
        k('story.keeper.latios.first.intro.2', 'Worried'),
        k('story.keeper.latios.first.intro.3'),
        hero('story.keeper.latios.first.intro.4', 'Determined'),
        {
            // She reaches him first, and the scene is hers (doc 68 §2.4).
            when: LATIAS_CAME,
            lines: [
                { enter: 'latias' },
                // She waited at the gray's edge, as she said at Pitfall Valley.
                narrator('story.keeper.latios.first.come.0'),
                latias('story.keeper.latios.first.come.1', 'Determined'),
                k('story.keeper.latios.first.come.2', 'Surprised'),
                latias('story.keeper.latios.first.come.3'),
            ],
            otherwise: [
                k('story.keeper.latios.first.stay.1', 'Worried'),
                partner('story.keeper.latios.first.stay.2'),
                k('story.keeper.latios.first.stay.3'),
            ],
        },
        k('story.keeper.latios.first.intro.5', 'Sad'),
        // The team asks why he fights the ones his sister sent, and he answers.
        heroThinks('story.keeper.latios.first.intro.6', 'Doubtful'),
        hero('story.keeper.latios.first.intro.7', 'Surprised'),
        k('story.keeper.latios.first.intro.8', 'Sad'),
        k('story.keeper.latios.first.intro.9'),
    ],
    challenge: [
        k('story.keeper.latios.first.challenge.1', 'Determined'),
        {
            when: LATIAS_CAME,
            lines: [latias('story.keeper.latios.first.challenge.come'), { leave: 'latias' }],
        },
    ],
    outro: [
        narrator('story.keeper.latios.first.outro.1'),
        k('story.keeper.latios.first.outro.2', 'Surprised'),
        // Why the mountain stayed, and what that teaches the team about the
        // gray (and, unsaid, the Partner's own town).
        partner('story.keeper.latios.first.outro.3', 'Surprised'),
        k('story.keeper.latios.first.outro.4'),
        k('story.keeper.latios.first.outro.5'),
        heroThinks('story.keeper.latios.first.outro.6'),
        partner('story.keeper.latios.first.outro.7', 'Sad'),
        {
            when: LATIAS_CAME,
            lines: [
                { enter: 'latias' },
                latias('story.keeper.latios.first.outro.come.1', 'Joyous'),
                k('story.keeper.latios.first.outro.come.2'),
                k('story.keeper.latios.first.outro.come.3', 'Happy'),
            ],
            otherwise: [
                k('story.keeper.latios.first.outro.stay.1'),
                k('story.keeper.latios.first.outro.stay.2'),
            ],
        },
    ],
    reward: { money: 1000, key: 'story.keeper.latios.first.reward' },
    after: [
        {
            // Said to Chime, so only while Chime is there to hear it.
            when: CHIME_AT_NORTHERN_RANGE,
            lines: [partner('story.keeper.latios.first.after.chime')],
        },
    ],
};

export const LATIOS_REVISIT: KeeperSceneSpec = {
    mood: 'solemn',
    intro: [k('story.keeper.latios.revisit.intro.1')],
    challenge: [k('story.keeper.latios.revisit.challenge.1', 'Determined')],
    outro: [k('story.keeper.latios.revisit.outro.1')],
    reward: REVISIT_REWARD,
};

// ─── Team Rascal, the end of the back-lanes chase (doc 68 §1.2, §2.4) ───

/** Report them to the guild, or let them run (doc 13 §8, doc 68 §2.9). */
export const RASCAL_REPORT_CHOICE_ID = 'rascal-report';

/** Nib, a Shuppet: the forgotten toy (doc 68 §1.1). Its name is its own. */
export const NIB = { species: 'Shuppet', dexNo: 353, name: 'Nib' } as const;
export const ZANGOOSE = { species: 'Zangoose', dexNo: 335 } as const;

const zangoose = cast('zangoose');
const nib = cast('nib');

export const TEAM_RASCAL_CHASE: KeeperSceneSpec = {
    mood: 'calm',
    cast: [
        { id: 'zangoose', ...ZANGOOSE, offset: { x: -2, y: 0 }, present: true },
        { id: 'nib', ...NIB, offset: { x: 2, y: 0 }, present: true },
    ],
    intro: [
        k('story.act2.rascal.chase.intro.1', 'Happy'),
        zangoose('story.act2.rascal.chase.intro.2', 'Worried'),
        k('story.act2.rascal.chase.intro.3', 'Angry'),
        partner('story.act2.rascal.chase.intro.4', 'Determined'),
        k('story.act2.rascal.chase.intro.5', 'Joyous'),
        narrator('story.act2.rascal.chase.intro.6'),
        nib('story.act2.rascal.chase.intro.7'),
        k('story.act2.rascal.chase.intro.8'),
        k('story.act2.rascal.chase.intro.9'),
    ],
    challenge: [
        k('story.act2.rascal.chase.challenge.1', 'Determined'),
        zangoose('story.act2.rascal.chase.challenge.2', 'Sad'),
    ],
    outro: [
        k('story.act2.rascal.chase.outro.1', 'Pain'),
        zangoose('story.act2.rascal.chase.outro.2', 'Sad'),
        k('story.act2.rascal.chase.outro.3', 'Happy'),
        narrator('story.act2.rascal.chase.outro.4'),
        { leave: 'keeper' },
        { leave: 'zangoose' },
        nib('story.act2.rascal.chase.outro.5'),
        { leave: 'nib' },
        partner('story.act2.rascal.chase.outro.6', 'Angry'),
    ],
    outroChoice: {
        id: RASCAL_REPORT_CHOICE_ID,
        promptKey: 'story.act2.rascal.chase.report.ask',
        asker: 'partner',
        options: ['report', 'let'],
        replies: {
            report: [partner('story.act2.rascal.chase.report.reply.report.1')],
            let: [partner('story.act2.rascal.chase.report.reply.let.1', 'Sad')],
        },
    },
    reward: { money: 500, key: 'story.act2.rascal.chase.reward' },
};

// ─── Movement 3: Shore (doc 68 §2.5) ───

/**
 * The shore choice (doc 68 §2.9): asked by whichever of Kyogre and Groudon
 * the team meets FIRST; the second quotes it back, and Rayquaza quotes it
 * again. `skipWhen` keeps the second Keeper from asking it twice.
 */
export const SHORE_SIDE_CHOICE_ID = 'shore-side';
const SHORE_OPTIONS = ['sea', 'land', 'sand'] as const;

/** Did the team meet the other half of the shore first? */
const MET_GROUDON = { beat: 'act2.groudon' } as const;
const MET_KYOGRE = { beat: 'act2.kyogre' } as const;
const shoreSaid = (option: (typeof SHORE_OPTIONS)[number]) => ({ choice: SHORE_SIDE_CHOICE_ID, is: option }) as const;

export const KYOGRE_FIRST: KeeperSceneSpec = {
    mood: 'calm',
    intro: [
        narrator('story.keeper.kyogre.first.intro.1'),
        SURGE,
        k('story.keeper.kyogre.first.intro.2'),
        {
            // Groudon first: it has heard what the team said on the other side.
            when: MET_GROUDON,
            lines: [
                partner('story.keeper.kyogre.first.second.1'),
                k('story.keeper.kyogre.first.second.2', 'Angry'),
            ],
        },
        { when: { all: [MET_GROUDON, shoreSaid('sea')] }, lines: [k('story.keeper.kyogre.first.quote.sea', 'Happy')] },
        { when: { all: [MET_GROUDON, shoreSaid('land')] }, lines: [k('story.keeper.kyogre.first.quote.land', 'Sad')] },
        { when: { all: [MET_GROUDON, shoreSaid('sand')] }, lines: [k('story.keeper.kyogre.first.quote.sand', 'Surprised')] },
        k('story.keeper.kyogre.first.intro.3'),
        partner('story.keeper.kyogre.first.intro.4'),
        k('story.keeper.kyogre.first.intro.5', 'Worried'),
        {
            when: MET_GROUDON,
            lines: [
                partner('story.keeper.kyogre.first.same.1', 'Surprised'),
                k('story.keeper.kyogre.first.same.2', 'Sad'),
            ],
        },
    ],
    challenge: [
        k('story.keeper.kyogre.first.challenge.1', 'Determined'),
        partner('story.keeper.kyogre.first.challenge.2', 'Surprised'),
        k('story.keeper.kyogre.first.challenge.3'),
        SURGE,
    ],
    outro: [
        narrator('story.keeper.kyogre.first.outro.1'),
        k('story.keeper.kyogre.first.outro.2', 'Happy'),
        k('story.keeper.kyogre.first.outro.3'),
    ],
    outroChoice: {
        id: SHORE_SIDE_CHOICE_ID,
        promptKey: 'story.keeper.kyogre.first.side.ask',
        options: SHORE_OPTIONS,
        skipWhen: MET_GROUDON,
        replies: {
            sea: [k('story.keeper.kyogre.first.side.sea.1', 'Happy')],
            land: [k('story.keeper.kyogre.first.side.land.1', 'Sad')],
            sand: [k('story.keeper.kyogre.first.side.sand.1', 'Surprised')],
        },
    },
    reward: { money: 1000, key: 'story.keeper.kyogre.first.reward' },
    after: [
        {
            when: MET_GROUDON,
            lines: [narrator('story.keeper.kyogre.first.after.both')],
            otherwise: [narrator('story.keeper.kyogre.first.after.1')],
        },
    ],
};

export const KYOGRE_REVISIT: KeeperSceneSpec = {
    mood: 'calm',
    intro: [SURGE, k('story.keeper.kyogre.revisit.intro.1')],
    challenge: [k('story.keeper.kyogre.revisit.challenge.1'), SURGE],
    outro: [k('story.keeper.kyogre.revisit.outro.1', 'Happy')],
    reward: REVISIT_REWARD,
};

export const GROUDON_FIRST: KeeperSceneSpec = {
    mood: 'loud',
    intro: [
        ROAR,
        k('story.keeper.groudon.first.intro.1', 'Angry'),
        {
            when: MET_KYOGRE,
            lines: [
                partner('story.keeper.groudon.first.second.1'),
                k('story.keeper.groudon.first.second.2', 'Angry'),
            ],
        },
        { when: { all: [MET_KYOGRE, shoreSaid('sea')] }, lines: [k('story.keeper.groudon.first.quote.sea', 'Angry')] },
        { when: { all: [MET_KYOGRE, shoreSaid('land')] }, lines: [k('story.keeper.groudon.first.quote.land', 'Happy')] },
        { when: { all: [MET_KYOGRE, shoreSaid('sand')] }, lines: [k('story.keeper.groudon.first.quote.sand', 'Surprised')] },
        k('story.keeper.groudon.first.intro.2', 'Angry'),
        {
            // The first sign they were something to each other once (doc 68 §1).
            when: MET_KYOGRE,
            lines: [
                partner('story.keeper.groudon.first.same.1', 'Surprised'),
                hero('story.keeper.groudon.first.same.2'),
                narrator('story.keeper.groudon.first.same.3'),
                k('story.keeper.groudon.first.same.4', 'Sad'),
                k('story.keeper.groudon.first.same.5', 'Angry'),
            ],
            otherwise: [k('story.keeper.groudon.first.intro.3', 'Worried')],
        },
    ],
    challenge: [
        k('story.keeper.groudon.first.challenge.1', 'Angry'),
        hero('story.keeper.groudon.first.challenge.2'),
        k('story.keeper.groudon.first.challenge.3', 'Sad'),
        ROAR,
    ],
    outro: [
        narrator('story.keeper.groudon.first.outro.1'),
        k('story.keeper.groudon.first.outro.2'),
        k('story.keeper.groudon.first.outro.3', 'Worried'),
    ],
    outroChoice: {
        id: SHORE_SIDE_CHOICE_ID,
        promptKey: 'story.keeper.groudon.first.side.ask',
        options: SHORE_OPTIONS,
        skipWhen: MET_KYOGRE,
        replies: {
            sea: [k('story.keeper.groudon.first.side.sea.1', 'Angry')],
            land: [k('story.keeper.groudon.first.side.land.1', 'Happy')],
            sand: [k('story.keeper.groudon.first.side.sand.1', 'Surprised')],
        },
    },
    reward: { money: 1000, key: 'story.keeper.groudon.first.reward' },
    after: [
        {
            when: MET_KYOGRE,
            lines: [narrator('story.keeper.groudon.first.after.both')],
            otherwise: [narrator('story.keeper.groudon.first.after.1')],
        },
    ],
};

export const GROUDON_REVISIT: KeeperSceneSpec = {
    mood: 'loud',
    intro: [ROAR, k('story.keeper.groudon.revisit.intro.1', 'Angry')],
    challenge: [k('story.keeper.groudon.revisit.challenge.1', 'Determined'), ROAR],
    outro: [k('story.keeper.groudon.revisit.outro.1')],
    reward: REVISIT_REWARD,
};

/** Set when Chime joins the Sky Tower climb (`story-guests.ts`), read by Rayquaza's `after`. */
export const CHIME_SKY_TOWER_FLAG = 'act2.chime-guest.sky-tower';

const swablu = cast('swablu');
const chime = cast('chime');
const CHIME_AT_SKY_TOWER = { guest: CHIME_SKY_TOWER_FLAG } as const;

export const RAYQUAZA_FIRST: KeeperSceneSpec = {
    mood: 'loud',
    cast: [
        // The Skyreach pilgrim, at the top at last (doc 68 §2.5).
        { id: 'swablu', species: 'Swablu', dexNo: 333, offset: { x: -2, y: 1 }, present: true },
        // Chime, the team's guest ally on the floor, when it climbed with
        // the team and is still on its feet at the top.
        chimeGuest(CHIME_SKY_TOWER_FLAG),
    ],
    // Owner R48: Swablu's and Chime's faces came from nowhere. The narrator
    // says who Swablu is and the pair say how it got here (it followed the
    // team up); Chime, who joined on floor 1 (`story-guests.ts`), is named
    // at the team's side as it speaks.
    intro: [
        narrator('story.keeper.rayquaza.first.pilgrim.1'),
        swablu('story.keeper.rayquaza.first.intro.1', 'Joyous'),
        partner('story.keeper.rayquaza.first.pilgrim.2', 'Surprised'),
        swablu('story.keeper.rayquaza.first.pilgrim.3', 'Joyous'),
        STORM,
        k('story.keeper.rayquaza.first.intro.2'),
        swablu('story.keeper.rayquaza.first.intro.3', 'Happy'),
        k('story.keeper.rayquaza.first.intro.4', 'Angry'),
        {
            when: CHIME_AT_SKY_TOWER,
            lines: [narrator('story.keeper.rayquaza.first.chime.1'), chime('story.keeper.rayquaza.first.chime.2', 'Happy')],
        },
        partner('story.keeper.rayquaza.first.intro.5', 'Worried'),
        k('story.keeper.rayquaza.first.intro.6', 'Joyous'),
        k('story.keeper.rayquaza.first.intro.7'),
        k('story.keeper.rayquaza.first.intro.8', 'Worried'),
        // It quotes the shore choice, and both Keepers' faces (doc 68 §2.5).
        { when: shoreSaid('sea'), lines: [k('story.keeper.rayquaza.first.shore.sea', 'Joyous')] },
        { when: shoreSaid('land'), lines: [k('story.keeper.rayquaza.first.shore.land', 'Joyous')] },
        { when: shoreSaid('sand'), lines: [k('story.keeper.rayquaza.first.shore.sand', 'Joyous')] },
        { when: { choice: 'zapdos-quiet', is: 'admit' }, lines: [k('story.keeper.rayquaza.first.zapdos-admit')] },
        { when: { choice: 'mt-blaze-quarrel', is: 'zapdos' }, lines: [k('story.keeper.rayquaza.first.blaze.zapdos')] },
        { when: { choice: 'mt-blaze-quarrel', is: 'moltres' }, lines: [k('story.keeper.rayquaza.first.blaze.moltres')] },
    ],
    challenge: [
        k('story.keeper.rayquaza.first.challenge.1', 'Determined'),
        partner('story.keeper.rayquaza.first.challenge.1b', 'Worried'),
        k('story.keeper.rayquaza.first.challenge.1c', 'Joyous'),
        STORM,
        swablu('story.keeper.rayquaza.first.challenge.2', 'Worried'),
        { leave: 'swablu' },
    ],
    outro: [
        narrator('story.keeper.rayquaza.first.outro.1'),
        k('story.keeper.rayquaza.first.outro.2', 'Joyous'),
        k('story.keeper.rayquaza.first.outro.3'),
        hero('story.keeper.rayquaza.first.outro.4'),
        k('story.keeper.rayquaza.first.outro.5'),
        k('story.keeper.rayquaza.first.outro.6'),
        narrator('story.keeper.rayquaza.first.outro.7'),
        k('story.keeper.rayquaza.first.outro.8'),
    ],
    reward: { money: 1000, key: 'story.keeper.rayquaza.first.reward' },
    after: [
        narrator('story.keeper.rayquaza.first.after.1'),
        {
            // Chime's second guest run ends on one line from the team, which
            // Act 3 quotes back (doc 68 §1.1, doc 70 §14 item 16).
            when: CHIME_AT_SKY_TOWER,
            lines: [
                chime('story.keeper.rayquaza.first.after.chime.1', 'Worried'),
                chime('story.keeper.rayquaza.first.after.chime.2'),
                hero('story.keeper.rayquaza.first.after.chime.3'),
                chime('story.keeper.rayquaza.first.after.chime.4', 'Happy'),
            ],
        },
    ],
};

export const RAYQUAZA_REVISIT: KeeperSceneSpec = {
    mood: 'loud',
    intro: [STORM, k('story.keeper.rayquaza.revisit.intro.1')],
    challenge: [k('story.keeper.rayquaza.revisit.challenge.1', 'Determined'), STORM],
    outro: [k('story.keeper.rayquaza.revisit.outro.1', 'Joyous')],
    reward: REVISIT_REWARD,
};

// ─── Movement 4: Wish Cave, Jirachi's bed (doc 68 §2.6 A2-4c, day 7) ───

/**
 * No fight: Jirachi walked down with the team as a guest (`story-guests.ts`)
 * and goes to sleep in its crystal. The scene passes the floor
 * (`pass`), the way Mew's quiz does.
 */
export const JIRACHI_WISH_CAVE: KeeperSceneSpec = {
    mood: 'calm',
    pass: true,
    intro: [
        narrator('story.keeper.jirachi.first.intro.1'),
        k('story.keeper.jirachi.first.intro.2', 'Happy'),
        k('story.keeper.jirachi.first.intro.3'),
        k('story.keeper.jirachi.first.intro.4'),
        // Owner R49: the hero asks, and the scene is plainer the nearer it
        // gets to the confession. The Old Well is the Charter's row from A2-0b.
        hero('story.keeper.jirachi.first.intro.4b'),
        k('story.keeper.jirachi.first.intro.4c'),
        k('story.keeper.jirachi.first.intro.5', 'Surprised'),
        hero('story.keeper.jirachi.first.intro.5b'),
        k('story.keeper.jirachi.first.intro.6'),
        hero('story.keeper.jirachi.first.intro.6b'),
        partner('story.keeper.jirachi.first.intro.6c', 'Sad'),
        k('story.keeper.jirachi.first.intro.7', 'Sad'),
        partner('story.keeper.jirachi.first.intro.8', 'Sad'),
        k('story.keeper.jirachi.first.intro.9', 'Sad'),
        k('story.keeper.jirachi.first.intro.10', 'Happy'),
    ],
    challenge: [],
    outro: [
        narrator('story.keeper.jirachi.first.outro.1'),
        { leave: 'keeper' },
        narrator('story.keeper.jirachi.first.outro.2'),
    ],
    after: [
        narrator('story.keeper.jirachi.first.after.1'),
        hero('story.keeper.jirachi.first.after.1b'),
        partner('story.keeper.jirachi.first.after.2', 'Sad'),
        narrator('story.keeper.jirachi.first.after.3'),
    ],
};

/**
 * After the week, Jirachi is asleep for a thousand years and the game does
 * not bring it back (doc 68 §2.6). The floor still has a guardian to fight,
 * so the cave fights with one of its dreams (builder's call, doc 68 §8).
 */
export const JIRACHI_REVISIT: KeeperSceneSpec = {
    mood: 'playful',
    intro: [
        narrator('story.keeper.jirachi.revisit.intro.1'),
        partner('story.keeper.jirachi.revisit.intro.2', 'Sad'),
        k('story.keeper.jirachi.revisit.intro.3', 'Joyous'),
    ],
    challenge: [k('story.keeper.jirachi.revisit.challenge.1', 'Happy')],
    outro: [narrator('story.keeper.jirachi.revisit.outro.1')],
    reward: REVISIT_REWARD,
};

// ─── Movement 5: The Toll, the lake trio (doc 68 §2.7) ───

export const UXIE_FIRST: KeeperSceneSpec = {
    mood: 'calm',
    intro: [
        narrator('story.keeper.uxie.first.intro.1'),
        k('story.keeper.uxie.first.intro.2'),
        {
            // Mewtwo's homework from Act 1: "Missing is not the same as destroyed."
            when: { beat: 'act1.mewtwo' },
            lines: [k('story.keeper.uxie.first.mewtwo')],
        },
        k('story.keeper.uxie.first.intro.3'),
        k('story.keeper.uxie.first.intro.4'),
        partner('story.keeper.uxie.first.intro.4b', 'Surprised'),
        k('story.keeper.uxie.first.intro.4c'),
        hero('story.keeper.uxie.first.intro.5'),
        k('story.keeper.uxie.first.intro.6'),
        partner('story.keeper.uxie.first.intro.7', 'Sad'),
        k('story.keeper.uxie.first.intro.8'),
        k('story.keeper.uxie.first.intro.9'),
    ],
    challenge: [k('story.keeper.uxie.first.challenge.1')],
    outro: [k('story.keeper.uxie.first.outro.1'), k('story.keeper.uxie.first.outro.2', 'Sad')],
    reward: { money: 1000, key: 'story.keeper.uxie.first.reward' },
    after: [narrator('story.keeper.uxie.first.after.1')],
};

export const UXIE_REVISIT: KeeperSceneSpec = {
    mood: 'calm',
    intro: [k('story.keeper.uxie.revisit.intro.1')],
    challenge: [k('story.keeper.uxie.revisit.challenge.1')],
    outro: [k('story.keeper.uxie.revisit.outro.1')],
    reward: REVISIT_REWARD,
};

/** The hero's answer to the confession (doc 68 §2.9): the Partner quotes it in the finale. */
export const CONFESSION_REPLY_CHOICE_ID = 'confession-reply';

export const MESPRIT_FIRST: KeeperSceneSpec = {
    mood: 'playful',
    intro: [
        narrator('story.keeper.mesprit.first.intro.1'),
        k('story.keeper.mesprit.first.intro.2', 'Joyous'),
        k('story.keeper.mesprit.first.intro.3'),
        k('story.keeper.mesprit.first.intro.4'),
        partner('story.keeper.mesprit.first.intro.5', 'Sad'),
        k('story.keeper.mesprit.first.intro.6', 'Happy'),
    ],
    challenge: [k('story.keeper.mesprit.first.challenge.1', 'Joyous')],
    // Act 2 review 2026-11-29: the confession is said TO the hero, about
    // being human, and it has to be unmistakable. The Partner turns from
    // Mesprit to the hero and names them; the hero turns back, and their
    // own thought answers first; after the confession, a second thought
    // finds no anger, which is what the reply is made of.
    outro: [
        k('story.keeper.mesprit.first.outro.1', 'Happy'),
        { face: 'partner', to: 'hero' },
        partner('story.keeper.mesprit.first.outro.1b', 'Sad'),
        { face: 'hero', to: 'partner' },
        heroThinks('story.keeper.mesprit.first.outro.1c', 'Doubtful'),
        partner('story.keeper.mesprit.first.outro.2', 'Sad'),
        partner('story.keeper.mesprit.first.outro.3', 'Sad'),
        partner('story.keeper.mesprit.first.outro.4', 'Teary-Eyed'),
        k('story.keeper.mesprit.first.outro.5'),
        heroThinks('story.keeper.mesprit.first.outro.6'),
    ],
    outroChoice: {
        id: CONFESSION_REPLY_CHOICE_ID,
        promptKey: 'story.keeper.mesprit.first.reply.ask',
        asker: 'partner',
        options: ['didnt-know', 'glad', 'paw'],
        replies: {
            'didnt-know': [partner('story.keeper.mesprit.first.reply.didnt-know.1', 'Sad')],
            glad: [
                partner('story.keeper.mesprit.first.reply.glad.1', 'Teary-Eyed'),
                k('story.keeper.mesprit.first.reply.glad.2', 'Happy'),
            ],
            paw: [
                narrator('story.keeper.mesprit.first.reply.paw.1'),
                k('story.keeper.mesprit.first.reply.paw.2', 'Happy'),
            ],
        },
    },
    reward: { money: 1000, key: 'story.keeper.mesprit.first.reward' },
    after: [narrator('story.keeper.mesprit.first.after.1')],
};

export const MESPRIT_REVISIT: KeeperSceneSpec = {
    mood: 'playful',
    intro: [k('story.keeper.mesprit.revisit.intro.1', 'Joyous')],
    challenge: [k('story.keeper.mesprit.revisit.challenge.1', 'Happy')],
    outro: [k('story.keeper.mesprit.revisit.outro.1', 'Happy')],
    reward: REVISIT_REWARD,
};

/**
 * The first vow (doc 13 §8, doc 68 §2.7): Pecharunt repeats the question
 * word for word in the finale. The Vow UI (doc 68 §3.4) is not built; the
 * question is asked as a Keeper choice and recorded under this id.
 */
export const FIRST_VOW_CHOICE_ID = 'vow-1';

export const AZELF_FIRST: KeeperSceneSpec = {
    mood: 'swift',
    intro: [
        narrator('story.keeper.azelf.first.intro.1'),
        k('story.keeper.azelf.first.intro.2', 'Determined'),
    ],
    choice: {
        id: FIRST_VOW_CHOICE_ID,
        promptKey: 'story.keeper.azelf.first.vow.ask',
        options: ['yes', 'later', 'silent'],
        replies: {
            yes: [k('story.keeper.azelf.first.vow.yes.1', 'Happy')],
            later: [k('story.keeper.azelf.first.vow.later.1')],
            silent: [narrator('story.keeper.azelf.first.vow.silent.1'), k('story.keeper.azelf.first.vow.silent.2')],
        },
    },
    challenge: [narrator('story.keeper.azelf.first.challenge.1'), k('story.keeper.azelf.first.challenge.2', 'Determined')],
    outro: [
        k('story.keeper.azelf.first.outro.1', 'Happy'),
        hero('story.keeper.azelf.first.outro.1b'),
        k('story.keeper.azelf.first.outro.1c'),
        k('story.keeper.azelf.first.outro.2'),
    ],
    reward: { money: 1000, key: 'story.keeper.azelf.first.reward' },
    after: [narrator('story.keeper.azelf.first.after.1')],
};

export const AZELF_REVISIT: KeeperSceneSpec = {
    mood: 'swift',
    intro: [k('story.keeper.azelf.revisit.intro.1')],
    challenge: [k('story.keeper.azelf.revisit.challenge.1', 'Determined')],
    outro: [k('story.keeper.azelf.revisit.outro.1', 'Happy')],
    reward: REVISIT_REWARD,
};

// ─── Off-story meetings (wild) ───

/**
 * A Keeper met OUTSIDE its story beat (`storyKeeperRow`'s `wild` pair): a
 * save that reaches the dungeon before Act 2 sends it there, an old save
 * that cleared it before the acts existed, or free play. The Keeper is busy
 * with its own want and makes clear, in its own way, that the team is not
 * expected yet, so the story scene still lands when it comes. Nothing here
 * says what Act 2 is about. Keys: `story.keeper.<species>.wild.*`.
 */
const wild = (species: string) => `story.keeper.${species}.wild`;

const HO_W = wild('ho-oh');
export const HO_OH_WILD_FIRST: KeeperSceneSpec = {
    mood: 'solemn',
    intro: [
        FIRE_LIT,
        k(`${HO_W}.first.intro.1`),
        partner(`${HO_W}.first.intro.2`, 'Worried'),
        k(`${HO_W}.first.intro.3`),
        k(`${HO_W}.first.intro.4`, 'Sad'),
        k(`${HO_W}.first.intro.5`),
    ],
    challenge: [k(`${HO_W}.first.challenge.1`, 'Angry'), partner(`${HO_W}.first.challenge.2`, 'Surprised')],
    outro: [FIRE_LIT, k(`${HO_W}.first.outro.1`), k(`${HO_W}.first.outro.2`)],
    reward: { money: 1000, key: `${HO_W}.first.reward` },
};

export const HO_OH_WILD_REVISIT: KeeperSceneSpec = {
    mood: 'solemn',
    intro: [FIRE_LIT, k(`${HO_W}.revisit.intro.1`)],
    challenge: [k(`${HO_W}.revisit.challenge.1`, 'Determined')],
    outro: [FIRE_LIT, k(`${HO_W}.revisit.outro.1`)],
    reward: REVISIT_REWARD,
};

const CE_W = wild('celebi');
export const CELEBI_WILD_FIRST: KeeperSceneSpec = {
    mood: 'playful',
    intro: [
        k(`${CE_W}.first.intro.1`, 'Surprised'),
        partner(`${CE_W}.first.intro.2`),
        k(`${CE_W}.first.intro.3`, 'Happy'),
        k(`${CE_W}.first.intro.4`),
    ],
    challenge: [k(`${CE_W}.first.challenge.1`, 'Joyous')],
    outro: [k(`${CE_W}.first.outro.1`, 'Happy'), k(`${CE_W}.first.outro.2`)],
    reward: { money: 1000, key: `${CE_W}.first.reward` },
    after: [partner(`${CE_W}.first.after.1`)],
};

export const CELEBI_WILD_REVISIT: KeeperSceneSpec = {
    mood: 'playful',
    intro: [k(`${CE_W}.revisit.intro.1`, 'Happy')],
    challenge: [k(`${CE_W}.revisit.challenge.1`, 'Joyous')],
    outro: [k(`${CE_W}.revisit.outro.1`, 'Happy')],
    reward: REVISIT_REWARD,
};

const LA_W = wild('latias');
export const LATIAS_WILD_FIRST: KeeperSceneSpec = {
    mood: 'calm',
    intro: [
        narrator(`${LA_W}.first.intro.1`),
        k(`${LA_W}.first.intro.2`, 'Happy'),
        hero(`${LA_W}.first.intro.3`),
        k(`${LA_W}.first.intro.4`),
        k(`${LA_W}.first.intro.5`),
    ],
    challenge: [k(`${LA_W}.first.challenge.1`, 'Determined')],
    outro: [k(`${LA_W}.first.outro.1`, 'Pain'), k(`${LA_W}.first.outro.2`, 'Worried')],
    reward: { money: 1000, key: `${LA_W}.first.reward` },
};

export const LATIAS_WILD_REVISIT: KeeperSceneSpec = {
    mood: 'calm',
    intro: [k(`${LA_W}.revisit.intro.1`, 'Happy')],
    challenge: [k(`${LA_W}.revisit.challenge.1`, 'Determined')],
    outro: [k(`${LA_W}.revisit.outro.1`, 'Happy')],
    reward: REVISIT_REWARD,
};

const LO_W = wild('latios');
export const LATIOS_WILD_FIRST: KeeperSceneSpec = {
    mood: 'solemn',
    intro: [
        k(`${LO_W}.first.intro.1`, 'Angry'),
        k(`${LO_W}.first.intro.2`),
        partner(`${LO_W}.first.intro.3`),
        k(`${LO_W}.first.intro.4`),
        k(`${LO_W}.first.intro.5`, 'Worried'),
    ],
    challenge: [k(`${LO_W}.first.challenge.1`, 'Determined')],
    outro: [k(`${LO_W}.first.outro.1`)],
    reward: { money: 1000, key: `${LO_W}.first.reward` },
    after: [partner(`${LO_W}.first.after.1`, 'Worried')],
};

export const LATIOS_WILD_REVISIT: KeeperSceneSpec = {
    mood: 'solemn',
    intro: [k(`${LO_W}.revisit.intro.1`)],
    challenge: [k(`${LO_W}.revisit.challenge.1`, 'Determined')],
    outro: [k(`${LO_W}.revisit.outro.1`)],
    reward: REVISIT_REWARD,
};

const KY_W = wild('kyogre');
export const KYOGRE_WILD_FIRST: KeeperSceneSpec = {
    mood: 'calm',
    intro: [
        narrator(`${KY_W}.first.intro.1`),
        SURGE,
        k(`${KY_W}.first.intro.2`),
        partner(`${KY_W}.first.intro.3`, 'Worried'),
        k(`${KY_W}.first.intro.4`),
        k(`${KY_W}.first.intro.5`, 'Sad'),
    ],
    challenge: [k(`${KY_W}.first.challenge.1`, 'Determined'), SURGE],
    outro: [k(`${KY_W}.first.outro.1`)],
    reward: { money: 1000, key: `${KY_W}.first.reward` },
};

export const KYOGRE_WILD_REVISIT: KeeperSceneSpec = {
    mood: 'calm',
    intro: [SURGE, k(`${KY_W}.revisit.intro.1`)],
    challenge: [k(`${KY_W}.revisit.challenge.1`), SURGE],
    outro: [k(`${KY_W}.revisit.outro.1`, 'Sad')],
    reward: REVISIT_REWARD,
};

const GR_W = wild('groudon');
export const GROUDON_WILD_FIRST: KeeperSceneSpec = {
    mood: 'loud',
    intro: [
        ROAR,
        k(`${GR_W}.first.intro.1`, 'Angry'),
        hero(`${GR_W}.first.intro.2`),
        k(`${GR_W}.first.intro.3`, 'Angry'),
        partner(`${GR_W}.first.intro.4`),
        k(`${GR_W}.first.intro.5`),
    ],
    challenge: [k(`${GR_W}.first.challenge.1`, 'Determined'), ROAR],
    outro: [k(`${GR_W}.first.outro.1`), k(`${GR_W}.first.outro.2`, 'Angry')],
    reward: { money: 1000, key: `${GR_W}.first.reward` },
};

export const GROUDON_WILD_REVISIT: KeeperSceneSpec = {
    mood: 'loud',
    intro: [ROAR, k(`${GR_W}.revisit.intro.1`, 'Angry')],
    challenge: [k(`${GR_W}.revisit.challenge.1`, 'Determined'), ROAR],
    outro: [k(`${GR_W}.revisit.outro.1`)],
    reward: REVISIT_REWARD,
};

const RA_W = wild('rayquaza');
export const RAYQUAZA_WILD_FIRST: KeeperSceneSpec = {
    mood: 'loud',
    intro: [
        STORM,
        k(`${RA_W}.first.intro.1`, 'Angry'),
        partner(`${RA_W}.first.intro.2`),
        k(`${RA_W}.first.intro.3`, 'Joyous'),
        k(`${RA_W}.first.intro.4`, 'Angry'),
        k(`${RA_W}.first.intro.5`),
    ],
    challenge: [k(`${RA_W}.first.challenge.1`, 'Determined'), STORM],
    outro: [k(`${RA_W}.first.outro.1`, 'Happy'), k(`${RA_W}.first.outro.2`)],
    reward: { money: 1000, key: `${RA_W}.first.reward` },
};

export const RAYQUAZA_WILD_REVISIT: KeeperSceneSpec = {
    mood: 'loud',
    intro: [STORM, k(`${RA_W}.revisit.intro.1`)],
    challenge: [k(`${RA_W}.revisit.challenge.1`, 'Determined'), STORM],
    outro: [k(`${RA_W}.revisit.outro.1`, 'Happy')],
    reward: REVISIT_REWARD,
};

/** Before Jirachi's week it is asleep: the team plays with its dream, as on a revisit. */
const JI_W = wild('jirachi');
export const JIRACHI_WILD_FIRST: KeeperSceneSpec = {
    mood: 'playful',
    intro: [
        narrator(`${JI_W}.first.intro.1`),
        partner(`${JI_W}.first.intro.2`, 'Worried'),
        narrator(`${JI_W}.first.intro.3`),
        k(`${JI_W}.first.intro.4`),
        k(`${JI_W}.first.intro.5`, 'Happy'),
    ],
    challenge: [k(`${JI_W}.first.challenge.1`, 'Joyous')],
    outro: [narrator(`${JI_W}.first.outro.1`)],
    reward: { money: 1000, key: `${JI_W}.first.reward` },
    after: [partner(`${JI_W}.first.after.1`)],
};

export const JIRACHI_WILD_REVISIT: KeeperSceneSpec = {
    mood: 'playful',
    intro: [k(`${JI_W}.revisit.intro.1`, 'Happy')],
    challenge: [k(`${JI_W}.revisit.challenge.1`, 'Joyous')],
    outro: [narrator(`${JI_W}.revisit.outro.1`)],
    reward: REVISIT_REWARD,
};

const UX_W = wild('uxie');
export const UXIE_WILD_FIRST: KeeperSceneSpec = {
    mood: 'calm',
    intro: [
        narrator(`${UX_W}.first.intro.1`),
        k(`${UX_W}.first.intro.2`),
        hero(`${UX_W}.first.intro.3`),
        k(`${UX_W}.first.intro.4`),
        k(`${UX_W}.first.intro.5`),
    ],
    challenge: [k(`${UX_W}.first.challenge.1`, 'Determined')],
    outro: [k(`${UX_W}.first.outro.1`)],
    reward: { money: 1000, key: `${UX_W}.first.reward` },
};

export const UXIE_WILD_REVISIT: KeeperSceneSpec = {
    mood: 'calm',
    intro: [k(`${UX_W}.revisit.intro.1`)],
    challenge: [k(`${UX_W}.revisit.challenge.1`)],
    outro: [k(`${UX_W}.revisit.outro.1`)],
    reward: REVISIT_REWARD,
};

const ME_W = wild('mesprit');
export const MESPRIT_WILD_FIRST: KeeperSceneSpec = {
    mood: 'playful',
    intro: [
        narrator(`${ME_W}.first.intro.1`),
        k(`${ME_W}.first.intro.2`, 'Happy'),
        k(`${ME_W}.first.intro.3`),
        partner(`${ME_W}.first.intro.4`, 'Surprised'),
        k(`${ME_W}.first.intro.5`, 'Happy'),
    ],
    challenge: [k(`${ME_W}.first.challenge.1`, 'Joyous')],
    outro: [k(`${ME_W}.first.outro.1`, 'Pain'), k(`${ME_W}.first.outro.2`, 'Happy')],
    reward: { money: 1000, key: `${ME_W}.first.reward` },
};

export const MESPRIT_WILD_REVISIT: KeeperSceneSpec = {
    mood: 'playful',
    intro: [k(`${ME_W}.revisit.intro.1`, 'Happy')],
    challenge: [k(`${ME_W}.revisit.challenge.1`)],
    outro: [k(`${ME_W}.revisit.outro.1`, 'Happy')],
    reward: REVISIT_REWARD,
};

const AZ_W = wild('azelf');
export const AZELF_WILD_FIRST: KeeperSceneSpec = {
    mood: 'swift',
    intro: [
        narrator(`${AZ_W}.first.intro.1`),
        k(`${AZ_W}.first.intro.2`),
        k(`${AZ_W}.first.intro.3`),
        hero(`${AZ_W}.first.intro.4`),
        narrator(`${AZ_W}.first.intro.5`),
        k(`${AZ_W}.first.intro.6`, 'Happy'),
    ],
    challenge: [k(`${AZ_W}.first.challenge.1`, 'Determined')],
    outro: [k(`${AZ_W}.first.outro.1`, 'Happy')],
    reward: { money: 1000, key: `${AZ_W}.first.reward` },
};

export const AZELF_WILD_REVISIT: KeeperSceneSpec = {
    mood: 'swift',
    intro: [k(`${AZ_W}.revisit.intro.1`)],
    challenge: [k(`${AZ_W}.revisit.challenge.1`, 'Determined')],
    outro: [k(`${AZ_W}.revisit.outro.1`, 'Happy')],
    reward: REVISIT_REWARD,
};

// ─── The Aegis Caves (optional, doc 68 §2.0): the Regi archive ───
//
// Three keepers of one wall, each reading its own line of the dot-script the
// Ruin Scholars' quests (`story-quests.ts`, regi-cipher-*) piece together:
// SEALED WHEN THREE / STAND APART / WAKE WHEN THREE STAND TOGETHER, which
// Regigigas reads aloud in Act 3. They do not know who wrote it (the
// puzzle); that it is a pre-Silence archive (doc 13 §6) is left for the
// payoff. Their sounds and habits, after doc 68 §2.10's rules:
// - Regirock: _Klak. Klak._ (stones settling); slow, dutiful; files
//   everything; wants the wall whole.
// - Regice: _(frost spreading: tink… tink.)_; prim, a librarian; says
//   "Shh." first; wants quiet to read.
// - Registeel: _CLANG._; a suspicious night guard; checks your paws for
//   chisels; wants nothing taken.

export const REGIROCK_FIRST: KeeperSceneSpec = {
    mood: 'solemn',
    intro: [
        k('story.keeper.regirock.first.intro.1'),
        k('story.keeper.regirock.first.intro.2'),
        partner('story.keeper.regirock.first.intro.3', 'Surprised'),
        {
            when: { flag: 'regi_cipher_rock' },
            lines: [k('story.keeper.regirock.first.cipher.1', 'Happy')],
        },
        k('story.keeper.regirock.first.intro.4'),
        k('story.keeper.regirock.first.intro.5'),
    ],
    challenge: [k('story.keeper.regirock.first.challenge.1', 'Determined')],
    outro: [
        k('story.keeper.regirock.first.outro.1'),
        k('story.keeper.regirock.first.outro.2'),
    ],
    reward: { money: 1000, key: 'story.keeper.regirock.first.reward' },
    after: [partner('story.keeper.regirock.first.after.1')],
};

export const REGIROCK_REVISIT: KeeperSceneSpec = {
    mood: 'solemn',
    intro: [k('story.keeper.regirock.revisit.intro.1')],
    challenge: [k('story.keeper.regirock.revisit.challenge.1', 'Determined')],
    outro: [k('story.keeper.regirock.revisit.outro.1')],
    reward: REVISIT_REWARD,
};

/**
 * Owner R47: the team asked about "a book" and was not fazed by a legend.
 * Now they are: the Partner whispers that the old stories were true, and the
 * hero asks what Regice can be reading on a bare wall, which is how the dots
 * become words.
 */
export const REGICE_FIRST: KeeperSceneSpec = {
    mood: 'calm',
    intro: [
        narrator('story.keeper.regice.first.intro.1'),
        partner('story.keeper.regice.first.intro.2', 'Surprised'),
        k('story.keeper.regice.first.intro.3'),
        k('story.keeper.regice.first.intro.4'),
        hero('story.keeper.regice.first.intro.5'),
        k('story.keeper.regice.first.intro.6', 'Angry'),
        partner('story.keeper.regice.first.intro.7', 'Worried'),
        {
            when: { flag: 'regi_cipher_ice' },
            lines: [k('story.keeper.regice.first.cipher.1')],
        },
        k('story.keeper.regice.first.intro.8'),
    ],
    challenge: [k('story.keeper.regice.first.challenge.1', 'Determined')],
    outro: [
        k('story.keeper.regice.first.outro.1'),
        k('story.keeper.regice.first.outro.2'),
    ],
    reward: { money: 1000, key: 'story.keeper.regice.first.reward' },
    after: [partner('story.keeper.regice.first.after.1')],
};

export const REGICE_REVISIT: KeeperSceneSpec = {
    mood: 'calm',
    intro: [k('story.keeper.regice.revisit.intro.1')],
    challenge: [k('story.keeper.regice.revisit.challenge.1', 'Determined')],
    outro: [k('story.keeper.regice.revisit.outro.1')],
    reward: REVISIT_REWARD,
};

export const REGISTEEL_FIRST: KeeperSceneSpec = {
    mood: 'loud',
    intro: [
        k('story.keeper.registeel.first.intro.1', 'Angry'),
        k('story.keeper.registeel.first.intro.2'),
        partner('story.keeper.registeel.first.intro.3', 'Worried'),
        k('story.keeper.registeel.first.intro.4'),
        {
            when: { flag: 'regi_cipher_done' },
            lines: [
                k('story.keeper.registeel.first.cipher.1', 'Happy'),
                k('story.keeper.registeel.first.cipher.2'),
            ],
        },
        k('story.keeper.registeel.first.intro.5'),
    ],
    challenge: [k('story.keeper.registeel.first.challenge.1', 'Determined')],
    outro: [
        k('story.keeper.registeel.first.outro.1'),
        k('story.keeper.registeel.first.outro.2'),
    ],
    reward: { money: 1000, key: 'story.keeper.registeel.first.reward' },
    after: [partner('story.keeper.registeel.first.after.1', 'Happy')],
};

export const REGISTEEL_REVISIT: KeeperSceneSpec = {
    mood: 'loud',
    intro: [k('story.keeper.registeel.revisit.intro.1')],
    challenge: [k('story.keeper.registeel.revisit.challenge.1', 'Determined')],
    outro: [k('story.keeper.registeel.revisit.outro.1')],
    reward: REVISIT_REWARD,
};

// ─── Deoxys, Meteor Cave (optional) ───
//
// Doc 13 §6 seeds Deoxys for a later campaign ("fell from somewhere that
// isn't there anymore"); this scene keeps that a puzzle Deoxys has not
// solved, not a pronouncement, but ties it to this story: its star, and
// others, are going quiet (R50). Sound _(a hum that changes pitch)_; curious,
// clinical, polite; wants to find which way is up; switches Forme
// mid-sentence when it changes its mind.

/**
 * The fight is three formes in a row (owner R82: "killing the first one
 * creates the next form (defense, attack, speed)"): Deoxys-Defense stands at
 * the fight's start, and each fall stands the next up on its tile at full
 * HP (`BossDef.phases`). One line per change, in the new forme's face, said
 * on the live floor with a white flash for the change.
 */
export const DEOXYS_FORME_CHANGES: readonly KeeperFormeChange[] = [
    { forme: 'Deoxys-Attack', beats: [{ flash: 1 }, k('story.keeper.deoxys.forme.attack', 'Determined')] },
    { forme: 'Deoxys-Speed', beats: [{ flash: 1 }, k('story.keeper.deoxys.forme.speed', 'Happy')] },
];

export const DEOXYS_FIRST: KeeperSceneSpec = {
    mood: 'swift',
    intro: [
        k('story.keeper.deoxys.first.intro.1'),
        k('story.keeper.deoxys.first.intro.2'),
        partner('story.keeper.deoxys.first.intro.3', 'Surprised'),
        k('story.keeper.deoxys.first.intro.4'),
        // Owner R50: the hole and the changing sky now mean something. Its
        // star has gone quiet, and others with it, which is the Silence
        // reaching the sky; it sends the team up to Rayquaza's tower, the
        // same mountains' other Keeper.
        k('story.keeper.deoxys.first.intro.5', 'Worried'),
        hero('story.keeper.deoxys.first.intro.6'),
        k('story.keeper.deoxys.first.intro.7'),
        partner('story.keeper.deoxys.first.intro.8', 'Worried'),
        k('story.keeper.deoxys.first.intro.9'),
    ],
    challenge: [k('story.keeper.deoxys.first.challenge.1', 'Determined')],
    outro: [
        k('story.keeper.deoxys.first.outro.1'),
        k('story.keeper.deoxys.first.outro.2'),
    ],
    formeChanges: DEOXYS_FORME_CHANGES,
    reward: { money: 1000, key: 'story.keeper.deoxys.first.reward' },
    after: [partner('story.keeper.deoxys.first.after.1'), partner('story.keeper.deoxys.first.after.2', 'Worried')],
};

export const DEOXYS_REVISIT: KeeperSceneSpec = {
    mood: 'swift',
    intro: [k('story.keeper.deoxys.revisit.intro.1')],
    challenge: [k('story.keeper.deoxys.revisit.challenge.1', 'Determined')],
    formeChanges: DEOXYS_FORME_CHANGES,
    outro: [k('story.keeper.deoxys.revisit.outro.1')],
    reward: REVISIT_REWARD,
};

/** Every Act 2 spec, for the key-coverage and script-catalog specs. */
export const ACT2_KEEPER_SCENES: Readonly<Record<string, KeeperSceneSpec>> = {
    HO_OH_FIRST,
    HO_OH_REVISIT,
    CELEBI_FIRST,
    CELEBI_REVISIT,
    LATIAS_FIRST,
    LATIAS_REVISIT,
    LATIOS_FIRST,
    LATIOS_REVISIT,
    TEAM_RASCAL_CHASE,
    KYOGRE_FIRST,
    KYOGRE_REVISIT,
    GROUDON_FIRST,
    GROUDON_REVISIT,
    RAYQUAZA_FIRST,
    RAYQUAZA_REVISIT,
    JIRACHI_WISH_CAVE,
    JIRACHI_REVISIT,
    UXIE_FIRST,
    UXIE_REVISIT,
    MESPRIT_FIRST,
    MESPRIT_REVISIT,
    AZELF_FIRST,
    AZELF_REVISIT,
    HO_OH_WILD_FIRST,
    HO_OH_WILD_REVISIT,
    CELEBI_WILD_FIRST,
    CELEBI_WILD_REVISIT,
    LATIAS_WILD_FIRST,
    LATIAS_WILD_REVISIT,
    LATIOS_WILD_FIRST,
    LATIOS_WILD_REVISIT,
    KYOGRE_WILD_FIRST,
    KYOGRE_WILD_REVISIT,
    GROUDON_WILD_FIRST,
    GROUDON_WILD_REVISIT,
    RAYQUAZA_WILD_FIRST,
    RAYQUAZA_WILD_REVISIT,
    JIRACHI_WILD_FIRST,
    JIRACHI_WILD_REVISIT,
    UXIE_WILD_FIRST,
    UXIE_WILD_REVISIT,
    MESPRIT_WILD_FIRST,
    MESPRIT_WILD_REVISIT,
    AZELF_WILD_FIRST,
    AZELF_WILD_REVISIT,
    REGIROCK_FIRST,
    REGIROCK_REVISIT,
    REGICE_FIRST,
    REGICE_REVISIT,
    REGISTEEL_FIRST,
    REGISTEEL_REVISIT,
    DEOXYS_FIRST,
    DEOXYS_REVISIT,
};
