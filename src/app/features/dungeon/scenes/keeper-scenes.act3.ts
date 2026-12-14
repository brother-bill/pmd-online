import type { KeeperBeat, KeeperCastMember, KeeperLine, KeeperSceneSpec } from './keeper-scene';
import { CHIME_NORTHERN_RANGE_FLAG, CHIME_SKY_TOWER_FLAG } from './keeper-scenes.act2';
import { SUMMIT_BACKDROP, SUMMIT_STAGING } from '../../story/scenes/summit-staging';
import { SECOND_VOW_CHOICE_ID, SECOND_VOW_OPTIONS } from '../../story/config/vows.config';

/**
 * Act 3's Keeper scenes (doc 70 §4, §6), Movements 1 and 3: Dialga at the
 * top of Temporal Tower, Palkia at the bottom of Spacial Rift, Phione at
 * Miracle Sea (optional, comedy), and Chime under the waystation bell at
 * the end of the Skyreach story run (not a Keeper, the same engine, as
 * Team Rascal's chase was in Act 2).
 *
 * Written to the voice sheets (doc 70 §13): Dialga's _GRRAAAHN._ and the
 * time to the minute, Palkia's _Gyaaah!_ and "of you", Phione's _Fi-fi!_
 * and one more wave, Chime's chime (only when nervous, and through the
 * whole fight).
 *
 * STORY scenes, as Act 2's: `boss-encounters.config.ts` plays a `*_FIRST`
 * only when the director hands the boss floor its Act 3 beat
 * (`storyKeeperRow`), and the `*_REVISIT` once that beat has played.
 * Keys live under `story.keeper.<species>.*`; Chime's under
 * `story.act3.chime.*` (a character in a story, not the guardian of a place).
 *
 * Movements 4 to 7 (part 2): Giratina, Regigigas (optional), Cresselia,
 * Darkrai, Arceus (Vow 2), Shaymin (optional), Reshiram or Zekrom (the
 * pick), Kyurem. Same pattern: a spec here, a `storyKeeperRow`, a block of
 * keys, and an entry in `ACT3_KEEPER_SCENES`.
 */

const k = (key: string, emotion?: string): KeeperLine => ({ who: 'keeper', key, emotion });
const hero = (key: string, emotion?: string): KeeperLine => ({ who: 'hero', key, emotion });
const partner = (key: string, emotion?: string): KeeperLine => ({ who: 'partner', key, emotion });
const narrator = (key: string): KeeperLine => ({ who: 'narrator', key });
/** The hero's own mind (doc 14 §4a, ticket #5209): thought, not said. */
const heroThinks = (key: string, emotion: 'Thinking' | 'Doubtful' = 'Thinking'): KeeperLine => ({ who: 'hero', key, emotion, thought: true });

/**
 * The pair, turned to each other after a Keeper has had its say (owner
 * playtest 2026-11-29: "maybe the hero and the partner have conversations
 * after these outros … to re-establish some things"). The Keeper turns back
 * to its own work first, so the talk is theirs.
 */
const PAIR_TURN_TO_EACH_OTHER: KeeperBeat[] = [
    { face: 'partner', to: 'hero' },
    { face: 'hero', to: 'partner' },
];

/** The plain gift line on a revisit, as Acts 1 and 2. */
const REVISIT_REWARD = { key: 'story.keeper.reward.revisit' };

/**
 * The hero and the Partner turn to the Keeper: where a staged block opens,
 * since the outro finds them wherever the fight left them.
 */
const LEADS_FACE_KEEPER: KeeperBeat[] = [
    { face: 'hero', to: 'keeper' },
    { face: 'partner', to: 'keeper' },
];

/**
 * The key Keepers' staging (`KeeperStagingDirection`). The arena is
 * `buildBossArena`'s fixed room, so in offsets from the Keeper's tile the
 * hero's walk-in stands at (0, 4) and the Partner's flank at (-1, 5)
 * (`bossCutsceneCenter`, `bossCutsceneFlanks`). `keeper-scenes.act3.spec.ts`
 * holds these tiles to that geometry.
 */
export const ACT3_STAGING = {
    /** Arceus steps forward to ask the vow: two tiles, one short of the hero. */
    arceusStep: { x: 0, y: 2 },
    /** Darkrai drifts at the Partner on its threat. */
    darkraiDrift: { x: -1, y: 2 },
    /** …and the hero steps between them, on the Partner's column. */
    heroBetween: { x: -1, y: 3 },
    /** The tower's stopped second (doc 13 §11): every clock holds for one, ms. */
    dialgaStoppedMs: 1000,
} as const;

// ─── Dialga, Temporal Tower (A3-1b, key scene) ───

export const DIALGA_FIRST: KeeperSceneSpec = {
    mood: 'loud',
    ambience: 'clocks-out-of-step',
    intro: [
        ...LEADS_FACE_KEEPER,
        narrator('story.keeper.dialga.first.intro.0'),
        k('story.keeper.dialga.first.intro.1', 'Angry'),
        k('story.keeper.dialga.first.intro.2'),
        { emote: 'hero', glyph: '…' },
        hero('story.keeper.dialga.first.intro.3'),
        { face: 'keeper', to: 'hero' },
        k('story.keeper.dialga.first.intro.4', 'Happy'),
        k('story.keeper.dialga.first.intro.5'),
        // "(to the rattling shelf, quieter)": it pulls east, toward Palkia.
        { face: 'keeper', to: 'right' },
        k('story.keeper.dialga.first.intro.6', 'Sad'),
        k('story.keeper.dialga.first.intro.7', 'Angry'),
    ],
    challenge: [{ face: 'keeper', to: 'hero' }, k('story.keeper.dialga.first.challenge.1', 'Determined')],
    outro: [
        ...LEADS_FACE_KEEPER,
        // The custom beat (doc 13 §11): the whole tower's ticking stops for
        // one second on the last hit, then resumes, in time. The scene's one
        // move: a flash, and that second held with no box, before it is told.
        { flash: 1 },
        { pause: ACT3_STAGING.dialgaStoppedMs },
        narrator('story.keeper.dialga.first.outro.0'),
        k('story.keeper.dialga.first.outro.1'),
        // The pair after the fight (owner 2026-11-29): the rattling shelf is
        // the Partner's town's hour, and the Partner will not let themself
        // hope. Sets up A3-2a, where the town is named.
        { face: 'keeper', to: 'up' },
        narrator('story.keeper.dialga.first.talk.0'),
        { emote: 'hero', glyph: '…' },
        heroThinks('story.keeper.dialga.first.talk.1'),
        ...PAIR_TURN_TO_EACH_OTHER,
        { emote: 'hero', glyph: '?' },
        hero('story.keeper.dialga.first.talk.2'),
        { emote: 'partner', glyph: '…' },
        partner('story.keeper.dialga.first.talk.3', 'Sad'),
        { emote: 'partner', glyph: '…' },
        partner('story.keeper.dialga.first.talk.4', 'Sad'),
        { emote: 'hero', glyph: '!' },
        hero('story.keeper.dialga.first.talk.5'),
        { emote: 'partner', glyph: '…' },
        partner('story.keeper.dialga.first.talk.6', 'Worried'),
    ],
    reward: { key: 'story.keeper.dialga.first.reward' },
};

export const DIALGA_REVISIT: KeeperSceneSpec = {
    mood: 'loud',
    intro: [k('story.keeper.dialga.revisit.intro.1')],
    challenge: [k('story.keeper.dialga.revisit.challenge.1', 'Determined')],
    outro: [k('story.keeper.dialga.revisit.outro.1')],
    reward: REVISIT_REWARD,
};

// ─── Palkia, Spacial Rift (A3-1c, key scene) ───

export const PALKIA_FIRST: KeeperSceneSpec = {
    mood: 'loud',
    ambience: 'spacial-rift',
    intro: [
        k('story.keeper.palkia.first.intro.1', 'Angry'),
        k('story.keeper.palkia.first.intro.2'),
        partner('story.keeper.palkia.first.intro.3', 'Worried'),
        k('story.keeper.palkia.first.intro.4', 'Happy'),
        k('story.keeper.palkia.first.intro.5'),
        k('story.keeper.palkia.first.intro.6', 'Angry'),
    ],
    challenge: [k('story.keeper.palkia.first.challenge.1', 'Determined')],
    outro: [
        k('story.keeper.palkia.first.outro.1'),
        // The pair after the fight (owner 2026-11-29): "somebody outside is
        // still standing in it" is the Partner on the beach, and the reason
        // they go up the tower together is A2-2d's (not holding on alone).
        { face: 'keeper', to: 'up' },
        narrator('story.keeper.palkia.first.talk.0'),
        ...PAIR_TURN_TO_EACH_OTHER,
        partner('story.keeper.palkia.first.talk.1', 'Worried'),
        hero('story.keeper.palkia.first.talk.2'),
        partner('story.keeper.palkia.first.talk.3', 'Sad'),
        heroThinks('story.keeper.palkia.first.talk.4'),
        partner('story.keeper.palkia.first.talk.5', 'Worried'),
        hero('story.keeper.palkia.first.talk.6', 'Determined'),
        partner('story.keeper.palkia.first.talk.7', 'Happy'),
    ],
    reward: { key: 'story.keeper.palkia.first.reward' },
};

export const PALKIA_REVISIT: KeeperSceneSpec = {
    mood: 'loud',
    intro: [k('story.keeper.palkia.revisit.intro.1')],
    challenge: [k('story.keeper.palkia.revisit.challenge.1', 'Determined')],
    outro: [k('story.keeper.palkia.revisit.outro.1')],
    reward: REVISIT_REWARD,
};

// ─── Phione, Miracle Sea (optional, comedy) ───

export const PHIONE_FIRST: KeeperSceneSpec = {
    mood: 'playful',
    intro: [
        k('story.keeper.phione.first.intro.1', 'Joyous'),
        partner('story.keeper.phione.first.intro.2'),
        k('story.keeper.phione.first.intro.3', 'Happy'),
        hero('story.keeper.phione.first.intro.4'),
        k('story.keeper.phione.first.intro.5'),
    ],
    challenge: [k('story.keeper.phione.first.challenge.1', 'Joyous')],
    outro: [k('story.keeper.phione.first.outro.1', 'Sad')],
    reward: { key: 'story.keeper.phione.first.reward' },
    after: [partner('story.keeper.phione.first.after.1')],
};

export const PHIONE_REVISIT: KeeperSceneSpec = {
    mood: 'playful',
    intro: [k('story.keeper.phione.revisit.intro.1', 'Joyous')],
    challenge: [k('story.keeper.phione.revisit.challenge.1', 'Joyous')],
    outro: [k('story.keeper.phione.revisit.outro.1')],
    reward: REVISIT_REWARD,
};

// ─── Chime, under the waystation bell (A3-3d, key scene) ───

/** The hero's verdict on Chime (doc 70 §12.2), read in Act 4 when Chime comes back. */
export const CHIME_VERDICT_CHOICE_ID = 'chime-verdict';
export const CHIME_VERDICT_OPTIONS = ['forgive', 'blame', 'silent'] as const;

/**
 * The boss of the Skyreach story run (`story-runs.config.ts`). Chime quotes
 * what the team said to it on its Act 2 guest runs (doc 70 §14 item 16):
 * the Northern Range line when that run had Chime along, the Sky Tower line
 * when that one did, and a line of its own when neither.
 */
/**
 * The buyer at the end of the chain (owner 2026-11-29, report §6 change 3):
 * a peach-shaped shadow a tile above Chime (the arena's top row), in the dark over the bell,
 * shown as Chime is drawn up and gone with the giggle. Pecharunt's own
 * sprite tinted black (`KeeperCastMember.silhouette`), so the shape is the
 * one the team meets at the bottom of the Chasm. It never speaks.
 */
export const BUYER_SHADOW_CAST: KeeperCastMember = {
    id: 'shadow',
    species: 'Pecharunt',
    dexNo: 1025,
    name: 'A peach-shaped shadow',
    offset: { x: 0, y: -1 },
    silhouette: true,
};

export const CHIME_BELL: KeeperSceneSpec = {
    mood: 'solemn',
    keeperName: 'Chime',
    cast: [BUYER_SHADOW_CAST],
    intro: [
        narrator('story.act3.chime.bell.intro.0'),
        // The chain of light runs from Chime up into the dark (`keeper-chains.ts`).
        // It holds through the fight too, taut on the live Chime
        // (`boss-fight-chain.ts`), until the outro binds it again below.
        { chains: 'keeper', from: 'up' },
        narrator('story.act3.chime.bell.intro.0b'),
        k('story.act3.chime.bell.intro.1', 'Worried'),
        // #5072 R63: the betrayal named first, and Chime owns it.
        partner('story.act3.chime.bell.intro.2', 'Angry'),
        k('story.act3.chime.bell.intro.3', 'Sad'),
        {
            when: { flag: CHIME_NORTHERN_RANGE_FLAG },
            lines: [k('story.act3.chime.bell.intro.northern-range', 'Happy')],
            otherwise: [k('story.act3.chime.bell.intro.kind', 'Happy')],
        },
        {
            when: { flag: CHIME_SKY_TOWER_FLAG },
            lines: [k('story.act3.chime.bell.intro.sky-tower', 'Sad')],
        },
        hero('story.act3.chime.bell.intro.5'),
        k('story.act3.chime.bell.intro.6'),
        k('story.act3.chime.bell.intro.7', 'Happy'),
        partner('story.act3.chime.bell.intro.8', 'Surprised'),
        k('story.act3.chime.bell.intro.9', 'Worried'),
        k('story.act3.chime.bell.intro.10', 'Sad'),
        // R63: 6:14, the hour Dialga and Palkia hold (A3-2a), and who was on the step.
        k('story.act3.chime.bell.intro.10b', 'Crying'),
        partner('story.act3.chime.bell.intro.10c', 'Teary-Eyed'),
        k('story.act3.chime.bell.intro.11', 'Sad'),
        k('story.act3.chime.bell.intro.11b', 'Crying'),
    ],
    // The chain tightens; the voice goes flat.
    challenge: [{ chains: 'keeper', state: 'taut' }, k('story.act3.chime.bell.challenge.1')],
    outro: [
        // Still on its chain as the room comes back; it pulls taut and draws Chime up.
        { chains: 'keeper', from: 'up', reach: false },
        { chains: 'keeper', state: 'taut' },
        narrator('story.act3.chime.bell.outro.0'),
        // Owner 2026-11-29: the buyer on screen before the Chasm, with no
        // dialogue. Its shape shows at the chain's end while Chime is drawn up.
        { enter: BUYER_SHADOW_CAST.id },
        k('story.act3.chime.bell.outro.1', 'Sad'),
        k('story.act3.chime.bell.outro.2', 'Worried'),
        k('story.act3.chime.bell.outro.2b', 'Crying'),
        k('story.act3.chime.bell.outro.3', 'Sad'),
        { leave: 'keeper' },
        // The giggle: a line nobody's nameplate is on, and the shape is gone.
        narrator('story.act3.chime.bell.outro.giggle'),
        { leave: BUYER_SHADOW_CAST.id },
        { emote: 'hero', glyph: '!' },
        heroThinks('story.act3.chime.bell.outro.shape', 'Doubtful'),
        narrator('story.act3.chime.bell.outro.4'),
    ],
    outroChoice: {
        id: CHIME_VERDICT_CHOICE_ID,
        promptKey: 'story.act3.chime.bell.verdict.ask',
        asker: 'hero',
        options: CHIME_VERDICT_OPTIONS,
        // The Partner's answer is the same after any of them (`after`).
        replies: { forgive: [], blame: [], silent: [] },
    },
    after: [partner('story.act3.chime.bell.after.1', 'Sad')],
};

// ═══ Part 2: Movements 4 to 7 (doc 70 §7 to §10) ═══

/** Giratina's question to the hero (doc 70 §12.2; the id doc 13 gave Yveltal, kept). */
export const YVELTAL_QUESTION_CHOICE_ID = 'yveltal-question';
export const YVELTAL_QUESTION_OPTIONS = ['deny', 'admit', 'silent'] as const;
/** The hero's verdict on Darkrai (doc 70 §12.2), read by the Chasm's gate in Act 4. */
export const DARKRAI_VERDICT_CHOICE_ID = 'darkrai-verdict';
export const DARKRAI_VERDICT_OPTIONS = ['condemn', 'concede'] as const;
/**
 * The second vow (doc 70 §9, doc 68 §3.4). Asked on the Vow page
 * (`vow: true`) as the party's vote, as Vow 1 is (`FIRST_VOW_CHOICE_ID`);
 * the id and options are the vow table's (`vows.config.ts`), re-exported
 * here for the town's scenes that read them.
 */
export { SECOND_VOW_CHOICE_ID, SECOND_VOW_OPTIONS };
/**
 * The dragon the team asked (doc 70 §10, A3-7a): whichever of Reshiram and
 * Zekrom played first. Recorded by A3-7c (`hub-world.scene.ts`) from the
 * beat that played; Kyurem and Charizard's letter read it.
 */
export const NORTH_DRAGON_CHOICE_ID = 'north-dragon';

// ─── Giratina, World Abyss (A3-4d, key scene) ───

/**
 * Giratina on its painting (painting px): in the air to the right of the
 * hanging door, over the falls, drifting a little toward it as it talks.
 * Nothing in that world stands on anything, so it is a flier.
 */
export const GIRATINA_IN_ITS_WORLD = { species: 'Giratina', at: { x: 236, y: 84 }, to: { x: 214, y: 80 }, ms: 9000, scale: 0.8 } as const;

export const GIRATINA_FIRST: KeeperSceneSpec = {
    mood: 'solemn',
    ambience: 'abyss-backwards-wind',
    intro: [
        // The inverted world (doc 70 item 11): a painting, not a rotated arena; the door hangs in it.
        // Owner R5: the Keeper is seen in it, hanging in the air beside its
        // door, not only heard (`GIRATINA_IN_ITS_WORLD`).
        { black: true, backdrop: 'inverted-world' },
        { cameo: GIRATINA_IN_ITS_WORLD },
        narrator('story.keeper.giratina.first.intro.0'),
        k('story.keeper.giratina.first.intro.1'),
        k('story.keeper.giratina.first.intro.2'),
        partner('story.keeper.giratina.first.intro.3', 'Worried'),
        k('story.keeper.giratina.first.intro.4'),
        k('story.keeper.giratina.first.intro.5'),
        k('story.keeper.giratina.first.intro.6'),
        k('story.keeper.giratina.first.intro.7', 'Angry'),
        narrator('story.keeper.giratina.first.intro.8'),
        k('story.keeper.giratina.first.intro.9'),
        partner('story.keeper.giratina.first.intro.10', 'Sad'),
        partner('story.keeper.giratina.first.intro.11', 'Worried'),
        k('story.keeper.giratina.first.intro.12'),
        k('story.keeper.giratina.first.intro.13', 'Sad'),
        k('story.keeper.giratina.first.intro.14'),
    ],
    choice: {
        id: YVELTAL_QUESTION_CHOICE_ID,
        promptKey: 'story.keeper.giratina.first.question.ask',
        options: YVELTAL_QUESTION_OPTIONS,
        // Giratina says the same to any answer (`challenge`).
        replies: { deny: [], admit: [], silent: [] },
    },
    challenge: [k('story.keeper.giratina.first.challenge.1')],
    outro: [
        narrator('story.keeper.giratina.first.outro.0'),
        partner('story.keeper.giratina.first.outro.1', 'Sad'),
        narrator('story.keeper.giratina.first.outro.2'),
    ],
    reward: { key: 'story.keeper.giratina.first.reward' },
};

export const GIRATINA_REVISIT: KeeperSceneSpec = {
    mood: 'solemn',
    intro: [k('story.keeper.giratina.revisit.intro.1')],
    challenge: [k('story.keeper.giratina.revisit.challenge.1')],
    // R34: the Partner told the door "I'll come back for you", and Giratina's
    // rule lets a forgotten thing out only once everyone remembers it. When
    // Pecharunt opens its hands (A4-5c), Evensong is remembered by everyone,
    // so the door has gone home, and Giratina says so.
    outro: [
        {
            when: { beat: 'act4.pecharunt' },
            lines: [k('story.keeper.giratina.revisit.door-home.1')],
            otherwise: [k('story.keeper.giratina.revisit.outro.1')],
        },
    ],
    reward: REVISIT_REWARD,
};

// ─── Regigigas, Concealed Ruins (optional; the cipher's payoff) ───

export const REGIGIGAS_FIRST: KeeperSceneSpec = {
    mood: 'loud',
    intro: [
        narrator('story.keeper.regigigas.first.intro.0'),
        k('story.keeper.regigigas.first.intro.1'),
        k('story.keeper.regigigas.first.intro.2'),
        partner('story.keeper.regigigas.first.intro.3', 'Surprised'),
        k('story.keeper.regigigas.first.intro.4', 'Determined'),
    ],
    challenge: [k('story.keeper.regigigas.first.challenge.1', 'Determined')],
    outro: [k('story.keeper.regigigas.first.outro.1'), k('story.keeper.regigigas.first.outro.2', 'Happy')],
    reward: { key: 'story.keeper.regigigas.first.reward' },
};

export const REGIGIGAS_REVISIT: KeeperSceneSpec = {
    mood: 'loud',
    intro: [k('story.keeper.regigigas.revisit.intro.1')],
    challenge: [k('story.keeper.regigigas.revisit.challenge.1', 'Determined')],
    outro: [k('story.keeper.regigigas.revisit.outro.1')],
    reward: REVISIT_REWARD,
};

// ─── Cresselia, The Nightmare (A3-5a) ───

export const CRESSELIA_FIRST: KeeperSceneSpec = {
    mood: 'calm',
    ambience: 'nightmare-sleepers',
    intro: [
        k('story.keeper.cresselia.first.intro.1'),
        k('story.keeper.cresselia.first.intro.2', 'Worried'),
        k('story.keeper.cresselia.first.intro.3', 'Angry'),
    ],
    challenge: [k('story.keeper.cresselia.first.challenge.1')],
    outro: [
        k('story.keeper.cresselia.first.outro.1'),
        // The custom beat (doc 70 §8.2): every sleeper in the last room turns over at once.
        narrator('story.keeper.cresselia.first.outro.2'),
    ],
    reward: { key: 'story.keeper.cresselia.first.reward' },
};

export const CRESSELIA_REVISIT: KeeperSceneSpec = {
    mood: 'calm',
    intro: [k('story.keeper.cresselia.revisit.intro.1')],
    challenge: [k('story.keeper.cresselia.revisit.challenge.1')],
    outro: [k('story.keeper.cresselia.revisit.outro.1')],
    reward: REVISIT_REWARD,
};

// ─── Darkrai, Dark Crater (A3-5b, key scene) ───

export const DARKRAI_FIRST: KeeperSceneSpec = {
    mood: 'solemn',
    ambience: 'crater-rumble',
    intro: [
        ...LEADS_FACE_KEEPER,
        k('story.keeper.darkrai.first.intro.1', 'Angry'),
        { emote: 'hero', glyph: '…' },
        hero('story.keeper.darkrai.first.intro.2'),
        { face: 'keeper', to: 'hero' },
        k('story.keeper.darkrai.first.intro.3'),
        { emote: 'partner', glyph: '!' },
        partner('story.keeper.darkrai.first.intro.4', 'Determined'),
        { face: 'keeper', to: 'partner' },
        k('story.keeper.darkrai.first.intro.5'),
        k('story.keeper.darkrai.first.intro.6'),
        k('story.keeper.darkrai.first.intro.7'),
        // "(looking away)": the town in the hills.
        { face: 'keeper', to: 'left' },
        // #5072 R56: the town is named (Evensong, the Partner's), so A4-5a and A4-7c can pay it off.
        k('story.keeper.darkrai.first.intro.8', 'Sad'),
        k('story.keeper.darkrai.first.intro.8b'),
        { emote: 'partner', glyph: '…' },
        partner('story.keeper.darkrai.first.intro.9', 'Teary-Eyed'),
        { face: 'keeper', to: 'partner' },
        k('story.keeper.darkrai.first.intro.9b', 'Sad'),
        k('story.keeper.darkrai.first.intro.10'),
    ],
    choice: {
        id: DARKRAI_VERDICT_CHOICE_ID,
        promptKey: 'story.keeper.darkrai.first.verdict.ask',
        asker: 'hero',
        options: DARKRAI_VERDICT_OPTIONS,
        // Darkrai answers after the fight (`outro`, by verdict).
        replies: { condemn: [], concede: [] },
    },
    challenge: [
        // The scene's one move: Darkrai drifts at the Partner on its threat,
        // and the hero steps between them.
        { face: 'keeper', to: 'partner' },
        { walk: 'keeper', to: ACT3_STAGING.darkraiDrift },
        k('story.keeper.darkrai.first.challenge.1', 'Angry'),
        { emote: 'hero', glyph: '!' },
        { walk: 'hero', to: ACT3_STAGING.heroBetween },
        { face: 'hero', to: 'keeper' },
    ],
    outro: [
        ...LEADS_FACE_KEEPER,
        {
            when: { choice: DARKRAI_VERDICT_CHOICE_ID, is: 'concede' },
            lines: [k('story.keeper.darkrai.first.outro.concede', 'Sad')],
            otherwise: [k('story.keeper.darkrai.first.outro.condemn')],
        },
    ],
    reward: { key: 'story.keeper.darkrai.first.reward' },
};

export const DARKRAI_REVISIT: KeeperSceneSpec = {
    mood: 'solemn',
    intro: [k('story.keeper.darkrai.revisit.intro.1')],
    challenge: [k('story.keeper.darkrai.revisit.challenge.1')],
    outro: [k('story.keeper.darkrai.revisit.outro.1')],
    reward: REVISIT_REWARD,
};

// ─── Arceus, Hidden Land (A3-6a, key scene, Vow 2) ───

export const ARCEUS_FIRST: KeeperSceneSpec = {
    mood: 'calm',
    ambience: 'plateau-wind',
    intro: [
        ...LEADS_FACE_KEEPER,
        k('story.keeper.arceus.first.intro.1', 'Happy'),
        k('story.keeper.arceus.first.intro.2'),
        // "Look up." The camera tilts up into the sky of wells (doc 70 §14
        // item 12, `sky-of-wells.ts`): it stays up while Arceus talks about
        // the lights, marks the player's own on the line that points at it,
        // and comes down before Arceus steps forward to ask the vow.
        { sky: 'wells' },
        narrator('story.keeper.arceus.first.intro.3'),
        k('story.keeper.arceus.first.intro.4', 'Happy'),
        k('story.keeper.arceus.first.intro.5'),
        { emote: 'hero', glyph: '?' },
        hero('story.keeper.arceus.first.intro.6'),
        { face: 'keeper', to: 'hero' },
        k('story.keeper.arceus.first.intro.7', 'Joyous'),
        k('story.keeper.arceus.first.intro.8'),
        // "(one hoof toward a small light, low on the horizon) That one's yours."
        { sky: 'yours' },
        k('story.keeper.arceus.first.intro.9', 'Happy'),
        k('story.keeper.arceus.first.intro.10'),
        { sky: 'away' },
        // The scene's one move: Arceus steps forward to ask the vow.
        { walk: 'keeper', to: ACT3_STAGING.arceusStep },
    ],
    choice: {
        id: SECOND_VOW_CHOICE_ID,
        promptKey: 'story.keeper.arceus.first.vow.ask',
        asker: 'keeper',
        options: SECOND_VOW_OPTIONS,
        vow: true,
        // The Partner's line is doc 13's, kept whole; only its lead-in reads the vow.
        replies: {
            answered: [{ emote: 'partner', glyph: '?' }, partner('story.keeper.arceus.first.vow.answered.1', 'Determined')],
            both: [{ emote: 'partner', glyph: '♪' }, partner('story.keeper.arceus.first.vow.both.1', 'Happy')],
            look: [{ emote: 'partner', glyph: '!' }, partner('story.keeper.arceus.first.vow.look.1', 'Surprised')],
        },
    },
    // "(delighted) There.": it answers the Partner.
    challenge: [
        { face: 'keeper', to: 'partner' },
        k('story.keeper.arceus.first.challenge.1', 'Joyous'),
        k('story.keeper.arceus.first.challenge.2'),
    ],
    outro: [...LEADS_FACE_KEEPER, k('story.keeper.arceus.first.outro.1', 'Happy'), narrator('story.keeper.arceus.first.outro.2')],
    reward: { key: 'story.keeper.arceus.first.reward' },
};

export const ARCEUS_REVISIT: KeeperSceneSpec = {
    mood: 'calm',
    intro: [k('story.keeper.arceus.revisit.intro.1', 'Happy')],
    challenge: [k('story.keeper.arceus.revisit.challenge.1')],
    outro: [k('story.keeper.arceus.revisit.outro.1')],
    reward: REVISIT_REWARD,
};

// ─── Shaymin, Sky Peak Summit (optional) ───

export const SHAYMIN_FIRST: KeeperSceneSpec = {
    mood: 'playful',
    intro: [
        narrator('story.keeper.shaymin.first.intro.0'),
        k('story.keeper.shaymin.first.intro.1', 'Happy'),
        partner('story.keeper.shaymin.first.intro.2'),
        k('story.keeper.shaymin.first.intro.3', 'Angry'),
    ],
    challenge: [k('story.keeper.shaymin.first.challenge.1', 'Determined')],
    outro: [k('story.keeper.shaymin.first.outro.1', 'Happy')],
    reward: { key: 'story.keeper.shaymin.first.reward' },
    after: [partner('story.keeper.shaymin.first.after.1')],
};

export const SHAYMIN_REVISIT: KeeperSceneSpec = {
    mood: 'playful',
    intro: [k('story.keeper.shaymin.revisit.intro.1', 'Happy')],
    challenge: [k('story.keeper.shaymin.revisit.challenge.1')],
    outro: [k('story.keeper.shaymin.revisit.outro.1')],
    reward: REVISIT_REWARD,
};

// ─── Reshiram, Wyvern Hill, or Zekrom, Far Amp Plains (A3-7b, one is the pick) ───

/** Both dragons' outro (doc 70 §10). */
const DRAGON_OUTRO_KEY = 'story.act3.dragon.outro';

/**
 * #5072 R57 ("vague and confusing … a little more back and forth"): the
 * Partner puts Team Alakazam's question in plain words, the hero ties the cost
 * to what the act has shown (Nib's name, Evensong), and the dragon says where
 * the road goes. Zekrom's scene is the other door and keeps in step: the same
 * question, the hero's interruption, the same road.
 */
export const RESHIRAM_FIRST: KeeperSceneSpec = {
    mood: 'solemn',
    intro: [
        ...LEADS_FACE_KEEPER,
        k('story.keeper.reshiram.first.intro.1'),
        { emote: 'partner', glyph: '!' },
        partner('story.keeper.reshiram.first.intro.1b', 'Worried'),
        k('story.keeper.reshiram.first.intro.1c'),
        k('story.keeper.reshiram.first.intro.2'),
        { emote: 'hero', glyph: '…' },
        hero('story.keeper.reshiram.first.intro.2b', 'Worried'),
        k('story.keeper.reshiram.first.intro.2c', 'Sad'),
        k('story.keeper.reshiram.first.intro.3'),
        { emote: 'partner', glyph: '!' },
        partner('story.keeper.reshiram.first.intro.3b', 'Determined'),
        k('story.keeper.reshiram.first.intro.3c'),
        { emote: 'partner', glyph: '…' },
        partner('story.keeper.reshiram.first.intro.3d', 'Teary-Eyed'),
        // The shipped `tao-embers` quest: if Deino's truth-ember is home, Reshiram notices.
        { when: { flag: 'tao_ember_found' }, lines: [k('story.keeper.reshiram.first.intro.ember', 'Happy')] },
        k('story.keeper.reshiram.first.intro.4'),
    ],
    challenge: [k('story.keeper.reshiram.first.challenge.1', 'Determined')],
    outro: [k(DRAGON_OUTRO_KEY)],
    reward: { key: 'story.keeper.reshiram.first.reward' },
};

export const RESHIRAM_REVISIT: KeeperSceneSpec = {
    mood: 'solemn',
    intro: [k('story.keeper.reshiram.revisit.intro.1')],
    challenge: [k('story.keeper.reshiram.revisit.challenge.1')],
    outro: [k('story.keeper.reshiram.revisit.outro.1')],
    reward: REVISIT_REWARD,
};

export const ZEKROM_FIRST: KeeperSceneSpec = {
    mood: 'loud',
    intro: [
        ...LEADS_FACE_KEEPER,
        k('story.keeper.zekrom.first.intro.1', 'Determined'),
        { emote: 'partner', glyph: '!' },
        partner('story.keeper.zekrom.first.intro.1b', 'Worried'),
        k('story.keeper.zekrom.first.intro.1c'),
        k('story.keeper.zekrom.first.intro.2'),
        // "Someone always interrupts": this time it is the hero.
        { emote: 'hero', glyph: '!' },
        hero('story.keeper.zekrom.first.intro.2b', 'Worried'),
        k('story.keeper.zekrom.first.intro.2c', 'Happy'),
        k('story.keeper.zekrom.first.intro.2d', 'Determined'),
        { emote: 'partner', glyph: '…' },
        partner('story.keeper.zekrom.first.intro.2e', 'Teary-Eyed'),
        k('story.keeper.zekrom.first.intro.3', 'Sad'),
    ],
    challenge: [k('story.keeper.zekrom.first.challenge.1', 'Determined')],
    outro: [k(DRAGON_OUTRO_KEY)],
    reward: { key: 'story.keeper.zekrom.first.reward' },
};

export const ZEKROM_REVISIT: KeeperSceneSpec = {
    mood: 'loud',
    intro: [k('story.keeper.zekrom.revisit.intro.1')],
    challenge: [k('story.keeper.zekrom.revisit.challenge.1', 'Determined')],
    outro: [k('story.keeper.zekrom.revisit.outro.1')],
    reward: REVISIT_REWARD,
};

// ─── Kyurem, Vast Ice Mountain (A3-7d, key scene, the hollow Keeper) ───

export const KYUREM_FIRST: KeeperSceneSpec = {
    mood: 'solemn',
    intro: [
        // Owner R18: the two are seen at the summit, not only narrated (doc
        // 70 §14.1 had them narrated). Over the summit's painting, on the
        // marks the map (A3-7e) stages them on: Alakazam in the snow and
        // Tyranitar beside him; then back to the room, where Kyurem stands
        // between the team and them.
        { black: true, backdrop: SUMMIT_BACKDROP },
        { cameo: { species: 'Alakazam', at: SUMMIT_STAGING.alakazam } },
        { cameo: { species: 'Tyranitar', at: SUMMIT_STAGING.tyranitar } },
        narrator('story.keeper.kyurem.first.intro.0'),
        { black: false },
        k('story.keeper.kyurem.first.intro.1', 'Sad'),
        k('story.keeper.kyurem.first.intro.2'),
        k('story.keeper.kyurem.first.intro.3', 'Sad'),
        {
            when: { choice: NORTH_DRAGON_CHOICE_ID, is: 'zekrom' },
            lines: [k('story.keeper.kyurem.first.intro.zekrom')],
            otherwise: [k('story.keeper.kyurem.first.intro.reshiram')],
        },
        k('story.keeper.kyurem.first.intro.4', 'Sad'),
    ],
    challenge: [k('story.keeper.kyurem.first.challenge.1')],
    outro: [
        k('story.keeper.kyurem.first.outro.1', 'Sad'),
        // "(turning, slowly, to look at Alakazam in the snow)": the summit
        // again, the two on it, for the line that names him; the block's end
        // lifts it.
        { black: true, backdrop: SUMMIT_BACKDROP },
        { cameo: { species: 'Alakazam', at: SUMMIT_STAGING.alakazam } },
        { cameo: { species: 'Tyranitar', at: SUMMIT_STAGING.tyranitar } },
        k('story.keeper.kyurem.first.outro.2'),
    ],
};

export const KYUREM_REVISIT: KeeperSceneSpec = {
    mood: 'solemn',
    intro: [k('story.keeper.kyurem.revisit.intro.1')],
    challenge: [k('story.keeper.kyurem.revisit.challenge.1')],
    outro: [k('story.keeper.kyurem.revisit.outro.1')],
    reward: REVISIT_REWARD,
};

// ═══ Mid-run story encounters (doc 70 §8.1, A3-5c) ═══
//
// Not boss floors: each is staged on one floor of a run
// (`story-floor-encounters.config.ts`, `floor-encounter.ts`). The same spec
// shape, so the story browser and the key checks read them as they read a
// Keeper: `intro` is said when the team reaches the room, `outro` once the
// mochi-bound one falls (or, for the dreaming star, once it is waved at).
// `challenge` is empty: there is no stripes cut on a normal floor.

// ─── The mochi-bound (§8.1): the bound line, a fight, the freed one walks home ───

/**
 * Staged on a live floor (`floor-encounter.ts`, `floor-staging.ts`), so the
 * intro moves nobody: the bound one is the turn engine's mini-boss. The hero
 * and the Partner turn to it, a '…' rises over it as it speaks, the floor
 * gives a light shake and the Partner's '!' opens the fight. The outro plays
 * on the freed one's display stand-in at its last tile: the leads turn to
 * it, it comes to (a one-shot and a glyph), turns to the hero to speak, and
 * after the narrator's last line walks `MOCHI_HOMEWARD` off and is gone.
 * The chain is the narrator's words only; there is no chain art.
 */
const MOCHI_HOMEWARD = { x: 0, y: 3 } as const;

/** The bound intro: the leads face it, '…' over it as it speaks (after `asleep`, the sleepwalker's pose), a light shake, '!' over the Partner. */
function mochiBoundIntro(seen: KeeperLine, says: KeeperLine, asleep: KeeperBeat[] = []): KeeperBeat[] {
    return [
        ...LEADS_FACE_KEEPER,
        seen,
        ...asleep,
        { emote: 'keeper', glyph: '…' },
        says,
        { shake: 'light' },
        { emote: 'partner', glyph: '!' },
    ];
}

/**
 * The giggle down a snapped chain (owner 2026-11-29: "the giggle again on
 * each mochi-bound floor"): the narrator's unattributed "Ehehe~", then a
 * hero's one line on it, a shiver or a guess. A '…' rises over whoever
 * says it.
 */
function chainGiggle(giggle: KeeperLine, remark: KeeperLine): KeeperBeat[] {
    return [giggle, { emote: remark.who === 'partner' ? 'partner' : 'hero', glyph: '…' }, remark];
}

/** The freed outro on the stand-in: it comes to (`wake`, then `glyph`), the giggle down the chain, it turns to the hero, speaks, and walks home. */
function mochiFreedOutro(
    lines: { snaps: KeeperLine; giggle: KeeperLine; remark: KeeperLine; says: KeeperLine; home: KeeperLine },
    wake: KeeperBeat,
    glyph: string,
): KeeperBeat[] {
    return [
        ...LEADS_FACE_KEEPER,
        lines.snaps,
        wake,
        { emote: 'keeper', glyph },
        ...chainGiggle(lines.giggle, lines.remark),
        { face: 'keeper', to: 'hero' },
        lines.says,
        lines.home,
        { walk: 'keeper', to: MOCHI_HOMEWARD },
    ];
}

/**
 * Corsola is the first of the mochi-bound, and the first clue to how the
 * buyer gets what it wants (owner playtest 2026-11-29, point 62: "what was
 * that scene all about"). The Partner knows it from Saltlight (A2-1a), the
 * hero asks where the shells are going, and freed it says what happened:
 * a kind voice, a sweet, and then doing what it says, which A3-3b (Sableye
 * paid in mochi) and A3-3d (Chime "ate it") pay off.
 */
export const CORSOLA_BOUND: KeeperSceneSpec = {
    mood: 'calm',
    intro: [
        ...LEADS_FACE_KEEPER,
        narrator('story.act3.mochi.corsola.bound.0'),
        { emote: 'keeper', glyph: '…' },
        k('story.act3.mochi.corsola.bound.1'),
        { emote: 'partner', glyph: '!' },
        partner('story.act3.mochi.corsola.bound.2', 'Surprised'),
        k('story.act3.mochi.corsola.bound.3'),
        hero('story.act3.mochi.corsola.bound.4', 'Worried'),
        k('story.act3.mochi.corsola.bound.5'),
        heroThinks('story.act3.mochi.corsola.bound.6', 'Doubtful'),
        { shake: 'light' },
        { emote: 'partner', glyph: '!' },
    ],
    challenge: [],
    outro: [
        ...LEADS_FACE_KEEPER,
        narrator('story.act3.mochi.corsola.freed.0'),
        { anim: 'keeper', name: 'Nod', fallback: 'Idle' },
        { emote: 'keeper', glyph: '?' },
        // Owner 2026-11-29: the first time the team hears the buyer laugh.
        ...chainGiggle(narrator('story.act3.mochi.corsola.freed.giggle'), partner('story.act3.mochi.corsola.freed.shiver', 'Worried')),
        partner('story.act3.mochi.corsola.freed.3', 'Worried'),
        { face: 'keeper', to: 'partner' },
        k('story.act3.mochi.corsola.freed.4', 'Sad'),
        k('story.act3.mochi.corsola.freed.5', 'Sad'),
        heroThinks('story.act3.mochi.corsola.freed.6'),
        { face: 'keeper', to: 'hero' },
        k('story.act3.mochi.corsola.freed.1', 'Sad'),
        { face: 'partner', to: 'hero' },
        partner('story.act3.mochi.corsola.freed.7', 'Determined'),
        narrator('story.act3.mochi.corsola.freed.2'),
        { walk: 'keeper', to: MOCHI_HOMEWARD },
    ],
};

export const WINGULL_BOUND: KeeperSceneSpec = {
    mood: 'calm',
    keeperName: 'Wingull',
    // It glides past with its eyes shut: asleep on the wing.
    intro: mochiBoundIntro(narrator('story.act3.mochi.wingull.bound.0'), k('story.act3.mochi.wingull.bound.1'), [
        { anim: 'keeper', name: 'Sleep', fallback: 'Idle' },
    ]),
    challenge: [],
    outro: mochiFreedOutro(
        {
            snaps: narrator('story.act3.mochi.wingull.freed.0'),
            giggle: narrator('story.act3.mochi.wingull.freed.giggle'),
            remark: heroThinks('story.act3.mochi.wingull.freed.guess', 'Doubtful'),
            says: k('story.act3.mochi.wingull.freed.1', 'Surprised'),
            home: narrator('story.act3.mochi.wingull.freed.2'),
        },
        { anim: 'keeper', name: 'Hop', fallback: 'Nod' },
        '!',
    ),
};

export const PACHIRISU_BOUND: KeeperSceneSpec = {
    mood: 'calm',
    intro: mochiBoundIntro(narrator('story.act3.mochi.pachirisu.bound.0'), k('story.act3.mochi.pachirisu.bound.1')),
    challenge: [],
    outro: mochiFreedOutro(
        {
            snaps: narrator('story.act3.mochi.pachirisu.freed.0'),
            giggle: narrator('story.act3.mochi.pachirisu.freed.giggle'),
            remark: partner('story.act3.mochi.pachirisu.freed.guess', 'Worried'),
            says: k('story.act3.mochi.pachirisu.freed.1', 'Surprised'),
            home: narrator('story.act3.mochi.pachirisu.freed.2'),
        },
        { anim: 'keeper', name: 'Hop', fallback: 'Nod' },
        '!',
    ),
};

// ─── A3-5c, a star, dreaming (The Nightmare, floor 6; nothing reads it) ───

/**
 * Jirachi does not wake (owner). No fight (`pass`): the intro is said in the
 * room, then the team waves (any emote of the player's, or the Partner after
 * a few seconds, `floor-encounter.ts`), and the outro is the smile.
 */
export const JIRACHI_DREAMING: KeeperSceneSpec = {
    mood: 'calm',
    pass: true,
    intro: [
        narrator('story.act3.star-dreaming.asleep.0'),
        k('story.act3.star-dreaming.asleep.1', 'Happy'),
        k('story.act3.star-dreaming.asleep.2'),
    ],
    challenge: [],
    outro: [narrator('story.act3.star-dreaming.smile.1')],
};

/** Said when the Partner waves for a player who did not (A3-5c). */
export const JIRACHI_PARTNER_WAVE_KEY = 'story.act3.star-dreaming.wave.1';

// ─── Off-story meetings (wild) ───

/**
 * The scene a story Keeper plays OUTSIDE its beat (owner 2026-11-03: every
 * legendary has its own lines both ways; ticket #3355): a save the act has
 * not reached yet, an old save that cleared the dungeon before the acts,
 * free play, and for good the dragon NOT picked at A3-7b, whose beat is
 * excluded once the other's scene played. The Keeper is busy with its want
 * and says, in its own way, that this is not the time, so nothing of the
 * act leaks and its story scene still lands when the beat comes.
 * `*_WILD_FIRST` is the first such meeting, `*_WILD_REVISIT` every one after.
 */
const wild = (species: string) => `story.keeper.${species}.wild`;
/** The team went to the OTHER dragon (the pick read off `north-dragon`). */
const pickedReshiram = { choice: NORTH_DRAGON_CHOICE_ID, is: 'reshiram' } as const;
const pickedZekrom = { choice: NORTH_DRAGON_CHOICE_ID, is: 'zekrom' } as const;

const DG = wild('dialga');
export const DIALGA_WILD_FIRST: KeeperSceneSpec = {
    mood: 'loud',
    intro: [
        k(`${DG}.first.intro.1`, 'Angry'),
        hero(`${DG}.first.intro.2`),
        k(`${DG}.first.intro.3`),
        k(`${DG}.first.intro.4`, 'Worried'),
        k(`${DG}.first.intro.5`),
    ],
    challenge: [k(`${DG}.first.challenge.1`, 'Determined')],
    outro: [k(`${DG}.first.outro.1`)],
    reward: { key: `${DG}.first.reward` },
    after: [partner(`${DG}.first.after.1`)],
};
export const DIALGA_WILD_REVISIT: KeeperSceneSpec = {
    mood: 'loud',
    intro: [k(`${DG}.revisit.intro.1`)],
    challenge: [k(`${DG}.revisit.challenge.1`, 'Determined')],
    outro: [k(`${DG}.revisit.outro.1`)],
    reward: REVISIT_REWARD,
};

const PK = wild('palkia');
export const PALKIA_WILD_FIRST: KeeperSceneSpec = {
    mood: 'loud',
    intro: [
        k(`${PK}.first.intro.1`, 'Surprised'),
        k(`${PK}.first.intro.2`),
        partner(`${PK}.first.intro.3`),
        k(`${PK}.first.intro.4`),
        k(`${PK}.first.intro.5`, 'Happy'),
    ],
    challenge: [k(`${PK}.first.challenge.1`, 'Determined')],
    outro: [k(`${PK}.first.outro.1`)],
    reward: { key: `${PK}.first.reward` },
};
export const PALKIA_WILD_REVISIT: KeeperSceneSpec = {
    mood: 'loud',
    intro: [k(`${PK}.revisit.intro.1`)],
    challenge: [k(`${PK}.revisit.challenge.1`, 'Determined')],
    outro: [k(`${PK}.revisit.outro.1`)],
    reward: REVISIT_REWARD,
};

const PH = wild('phione');
export const PHIONE_WILD_FIRST: KeeperSceneSpec = {
    mood: 'playful',
    intro: [
        k(`${PH}.first.intro.1`, 'Joyous'),
        partner(`${PH}.first.intro.2`),
        k(`${PH}.first.intro.3`, 'Happy'),
        k(`${PH}.first.intro.4`),
    ],
    challenge: [k(`${PH}.first.challenge.1`, 'Joyous')],
    outro: [k(`${PH}.first.outro.1`, 'Happy')],
    reward: { key: `${PH}.first.reward` },
    after: [partner(`${PH}.first.after.1`)],
};
export const PHIONE_WILD_REVISIT: KeeperSceneSpec = {
    mood: 'playful',
    intro: [k(`${PH}.revisit.intro.1`, 'Joyous')],
    challenge: [k(`${PH}.revisit.challenge.1`)],
    outro: [k(`${PH}.revisit.outro.1`, 'Happy')],
    reward: REVISIT_REWARD,
};

const GT = wild('giratina');
export const GIRATINA_WILD_FIRST: KeeperSceneSpec = {
    mood: 'solemn',
    intro: [
        k(`${GT}.first.intro.1`),
        k(`${GT}.first.intro.2`),
        partner(`${GT}.first.intro.3`, 'Worried'),
        k(`${GT}.first.intro.4`),
        k(`${GT}.first.intro.5`),
    ],
    challenge: [k(`${GT}.first.challenge.1`, 'Determined')],
    outro: [k(`${GT}.first.outro.1`)],
    reward: { key: `${GT}.first.reward` },
};
export const GIRATINA_WILD_REVISIT: KeeperSceneSpec = {
    mood: 'solemn',
    intro: [k(`${GT}.revisit.intro.1`)],
    challenge: [k(`${GT}.revisit.challenge.1`, 'Determined')],
    outro: [k(`${GT}.revisit.outro.1`)],
    reward: REVISIT_REWARD,
};

const RG = wild('regigigas');
export const REGIGIGAS_WILD_FIRST: KeeperSceneSpec = {
    mood: 'loud',
    intro: [
        narrator(`${RG}.first.intro.0`),
        k(`${RG}.first.intro.1`),
        partner(`${RG}.first.intro.2`, 'Worried'),
        k(`${RG}.first.intro.3`),
    ],
    challenge: [k(`${RG}.first.challenge.1`, 'Determined')],
    outro: [k(`${RG}.first.outro.1`), k(`${RG}.first.outro.2`)],
    reward: { key: `${RG}.first.reward` },
};
export const REGIGIGAS_WILD_REVISIT: KeeperSceneSpec = {
    mood: 'loud',
    intro: [k(`${RG}.revisit.intro.1`)],
    challenge: [k(`${RG}.revisit.challenge.1`, 'Determined')],
    outro: [k(`${RG}.revisit.outro.1`)],
    reward: REVISIT_REWARD,
};

const CR = wild('cresselia');
export const CRESSELIA_WILD_FIRST: KeeperSceneSpec = {
    mood: 'calm',
    intro: [
        k(`${CR}.first.intro.1`),
        partner(`${CR}.first.intro.2`, 'Worried'),
        k(`${CR}.first.intro.3`),
        k(`${CR}.first.intro.4`),
        k(`${CR}.first.intro.5`, 'Angry'),
    ],
    challenge: [k(`${CR}.first.challenge.1`, 'Determined')],
    outro: [k(`${CR}.first.outro.1`)],
    reward: { key: `${CR}.first.reward` },
};
export const CRESSELIA_WILD_REVISIT: KeeperSceneSpec = {
    mood: 'calm',
    intro: [k(`${CR}.revisit.intro.1`)],
    challenge: [k(`${CR}.revisit.challenge.1`)],
    outro: [k(`${CR}.revisit.outro.1`)],
    reward: REVISIT_REWARD,
};

const DK = wild('darkrai');
export const DARKRAI_WILD_FIRST: KeeperSceneSpec = {
    mood: 'solemn',
    intro: [
        k(`${DK}.first.intro.1`),
        hero(`${DK}.first.intro.2`),
        k(`${DK}.first.intro.3`),
        k(`${DK}.first.intro.4`),
        k(`${DK}.first.intro.5`),
    ],
    challenge: [k(`${DK}.first.challenge.1`, 'Determined')],
    outro: [k(`${DK}.first.outro.1`)],
    reward: { key: `${DK}.first.reward` },
    after: [partner(`${DK}.first.after.1`)],
};
export const DARKRAI_WILD_REVISIT: KeeperSceneSpec = {
    mood: 'solemn',
    intro: [k(`${DK}.revisit.intro.1`)],
    challenge: [k(`${DK}.revisit.challenge.1`)],
    outro: [k(`${DK}.revisit.outro.1`)],
    reward: REVISIT_REWARD,
};

const AR = wild('arceus');
export const ARCEUS_WILD_FIRST: KeeperSceneSpec = {
    mood: 'calm',
    intro: [
        k(`${AR}.first.intro.1`, 'Happy'),
        k(`${AR}.first.intro.2`),
        partner(`${AR}.first.intro.3`, 'Surprised'),
        k(`${AR}.first.intro.4`),
        k(`${AR}.first.intro.5`, 'Happy'),
    ],
    challenge: [k(`${AR}.first.challenge.1`)],
    outro: [k(`${AR}.first.outro.1`, 'Joyous')],
    reward: { key: `${AR}.first.reward` },
};
export const ARCEUS_WILD_REVISIT: KeeperSceneSpec = {
    mood: 'calm',
    intro: [k(`${AR}.revisit.intro.1`, 'Happy')],
    challenge: [k(`${AR}.revisit.challenge.1`)],
    outro: [k(`${AR}.revisit.outro.1`, 'Happy')],
    reward: REVISIT_REWARD,
};

const SH = wild('shaymin');
export const SHAYMIN_WILD_FIRST: KeeperSceneSpec = {
    mood: 'playful',
    intro: [
        k(`${SH}.first.intro.1`, 'Surprised'),
        hero(`${SH}.first.intro.2`),
        k(`${SH}.first.intro.3`, 'Angry'),
        k(`${SH}.first.intro.4`),
    ],
    challenge: [k(`${SH}.first.challenge.1`, 'Determined')],
    outro: [k(`${SH}.first.outro.1`, 'Happy')],
    reward: { key: `${SH}.first.reward` },
};
export const SHAYMIN_WILD_REVISIT: KeeperSceneSpec = {
    mood: 'playful',
    intro: [k(`${SH}.revisit.intro.1`)],
    challenge: [k(`${SH}.revisit.challenge.1`)],
    outro: [k(`${SH}.revisit.outro.1`)],
    reward: REVISIT_REWARD,
};

const RS = wild('reshiram');
export const RESHIRAM_WILD_FIRST: KeeperSceneSpec = {
    mood: 'solemn',
    intro: [
        k(`${RS}.first.intro.1`),
        partner(`${RS}.first.intro.2`),
        k(`${RS}.first.intro.3`),
        { when: pickedZekrom, lines: [k(`${RS}.first.intro.other`)] },
        k(`${RS}.first.intro.4`),
    ],
    challenge: [k(`${RS}.first.challenge.1`, 'Determined')],
    outro: [k(`${RS}.first.outro.1`)],
    reward: { key: `${RS}.first.reward` },
};
export const RESHIRAM_WILD_REVISIT: KeeperSceneSpec = {
    mood: 'solemn',
    intro: [
        k(`${RS}.revisit.intro.1`),
        { when: pickedZekrom, lines: [k(`${RS}.revisit.intro.other`)] },
    ],
    challenge: [k(`${RS}.revisit.challenge.1`)],
    outro: [k(`${RS}.revisit.outro.1`)],
    reward: REVISIT_REWARD,
};

const ZK = wild('zekrom');
export const ZEKROM_WILD_FIRST: KeeperSceneSpec = {
    mood: 'loud',
    intro: [
        k(`${ZK}.first.intro.1`, 'Determined'),
        partner(`${ZK}.first.intro.2`),
        k(`${ZK}.first.intro.3`),
        { when: pickedReshiram, lines: [k(`${ZK}.first.intro.other`)] },
        k(`${ZK}.first.intro.4`),
    ],
    challenge: [k(`${ZK}.first.challenge.1`, 'Determined')],
    outro: [k(`${ZK}.first.outro.1`, 'Happy')],
    reward: { key: `${ZK}.first.reward` },
};
export const ZEKROM_WILD_REVISIT: KeeperSceneSpec = {
    mood: 'loud',
    intro: [
        k(`${ZK}.revisit.intro.1`),
        { when: pickedReshiram, lines: [k(`${ZK}.revisit.intro.other`)] },
    ],
    challenge: [k(`${ZK}.revisit.challenge.1`, 'Determined')],
    outro: [k(`${ZK}.revisit.outro.1`)],
    reward: REVISIT_REWARD,
};

const KY = wild('kyurem');
export const KYUREM_WILD_FIRST: KeeperSceneSpec = {
    mood: 'solemn',
    intro: [
        k(`${KY}.first.intro.1`),
        partner(`${KY}.first.intro.2`, 'Worried'),
        k(`${KY}.first.intro.3`, 'Sad'),
        k(`${KY}.first.intro.4`),
    ],
    challenge: [k(`${KY}.first.challenge.1`)],
    outro: [k(`${KY}.first.outro.1`)],
    reward: { key: `${KY}.first.reward` },
    after: [partner(`${KY}.first.after.1`, 'Sad')],
};
export const KYUREM_WILD_REVISIT: KeeperSceneSpec = {
    mood: 'solemn',
    intro: [k(`${KY}.revisit.intro.1`)],
    challenge: [k(`${KY}.revisit.challenge.1`)],
    outro: [k(`${KY}.revisit.outro.1`)],
    reward: REVISIT_REWARD,
};

export const ACT3_KEEPER_SCENES: Readonly<Record<string, KeeperSceneSpec>> = {
    DIALGA_FIRST,
    DIALGA_REVISIT,
    PALKIA_FIRST,
    PALKIA_REVISIT,
    PHIONE_FIRST,
    PHIONE_REVISIT,
    CHIME_BELL,
    GIRATINA_FIRST,
    GIRATINA_REVISIT,
    REGIGIGAS_FIRST,
    REGIGIGAS_REVISIT,
    CRESSELIA_FIRST,
    CRESSELIA_REVISIT,
    DARKRAI_FIRST,
    DARKRAI_REVISIT,
    ARCEUS_FIRST,
    ARCEUS_REVISIT,
    SHAYMIN_FIRST,
    SHAYMIN_REVISIT,
    RESHIRAM_FIRST,
    RESHIRAM_REVISIT,
    ZEKROM_FIRST,
    ZEKROM_REVISIT,
    KYUREM_FIRST,
    KYUREM_REVISIT,
    CORSOLA_BOUND,
    WINGULL_BOUND,
    PACHIRISU_BOUND,
    JIRACHI_DREAMING,
    DIALGA_WILD_FIRST,
    DIALGA_WILD_REVISIT,
    PALKIA_WILD_FIRST,
    PALKIA_WILD_REVISIT,
    PHIONE_WILD_FIRST,
    PHIONE_WILD_REVISIT,
    GIRATINA_WILD_FIRST,
    GIRATINA_WILD_REVISIT,
    REGIGIGAS_WILD_FIRST,
    REGIGIGAS_WILD_REVISIT,
    CRESSELIA_WILD_FIRST,
    CRESSELIA_WILD_REVISIT,
    DARKRAI_WILD_FIRST,
    DARKRAI_WILD_REVISIT,
    ARCEUS_WILD_FIRST,
    ARCEUS_WILD_REVISIT,
    SHAYMIN_WILD_FIRST,
    SHAYMIN_WILD_REVISIT,
    RESHIRAM_WILD_FIRST,
    RESHIRAM_WILD_REVISIT,
    ZEKROM_WILD_FIRST,
    ZEKROM_WILD_REVISIT,
    KYUREM_WILD_FIRST,
    KYUREM_WILD_REVISIT,
};
