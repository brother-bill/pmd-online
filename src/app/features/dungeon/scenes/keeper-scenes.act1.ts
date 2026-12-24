import type { KeeperLine, KeeperSceneSpec } from './keeper-scene';

/**
 * Act 1's Keeper scenes (owner, 2026-11-03): every Act 1 guardian that
 * played the shared template now has its own lines, and every Act 1
 * Keeper recognises a team it has met.
 *
 * The roaming beasts are written as one thread: three siblings raised from
 * the ashes of a burned tower, each keeping its place while it waits for
 * the bird of every colour (Ho-Oh, Act 2's opening). Each reads the beasts
 * quest that sent the player to its dungeon, and each asks one question
 * that Act 2 can answer back.
 *
 * Keys live under `story.keeper.<species>.*`: a Keeper's lines belong to
 * the Keeper, not to an act, because the revisit outlives the act.
 */

const k = (key: string, emotion?: string): KeeperLine => ({ who: 'keeper', key, emotion });
const hero = (key: string, emotion?: string): KeeperLine => ({ who: 'hero', key, emotion });
const partner = (key: string, emotion?: string): KeeperLine => ({ who: 'partner', key, emotion });

/** The plain gift line on a revisit: a Keeper does not re-introduce its money. */
const REVISIT_REWARD = { key: 'story.keeper.reward.revisit' };

// ─── Zapdos, Mt. Thunder ───

export const ZAPDOS_FIRST: KeeperSceneSpec = {
    mood: 'loud',
    intro: [
        k('story.keeper.zapdos.first.intro.1', 'Happy'),
        {
            // Mt. Thunder opens with Frosty Forest, so a team can be here
            // first: only one that has met Articuno quotes it.
            when: { cleared: 'frosty-forest' },
            lines: [
                partner('story.keeper.zapdos.first.intro.2'),
                k('story.keeper.zapdos.first.intro.3'),
            ],
        },
        {
            when: { choice: 'mt-blaze-quarrel', is: 'zapdos' },
            lines: [k('story.keeper.zapdos.first.blaze.zapdos', 'Happy')],
        },
        {
            when: { choice: 'mt-blaze-quarrel', is: 'moltres' },
            lines: [k('story.keeper.zapdos.first.blaze.moltres', 'Angry')],
        },
        k('story.keeper.zapdos.first.intro.4'),
        hero('story.keeper.zapdos.first.intro.5'),
        k('story.keeper.zapdos.first.intro.6', 'Worried'),
        k('story.keeper.zapdos.first.intro.7'),
    ],
    choice: {
        id: 'zapdos-quiet',
        promptKey: 'story.keeper.zapdos.first.ask',
        options: ['admit', 'brave', 'partner'],
        replies: {
            admit: [k('story.keeper.zapdos.first.reply.admit')],
            brave: [k('story.keeper.zapdos.first.reply.brave', 'Happy')],
            partner: [
                partner('story.keeper.zapdos.first.reply.partner.1', 'Angry'),
                k('story.keeper.zapdos.first.reply.partner.2', 'Happy'),
            ],
        },
    },
    challenge: [
        k('story.keeper.zapdos.first.challenge.1', 'Determined'),
        partner('story.keeper.zapdos.first.challenge.2'),
        k('story.keeper.zapdos.first.challenge.3', 'Angry'),
    ],
    outro: [
        k('story.keeper.zapdos.first.outro.1', 'Happy'),
        k('story.keeper.zapdos.first.outro.2'),
        k('story.keeper.zapdos.first.outro.3'),
    ],
    reward: { key: 'story.keeper.zapdos.first.reward' },
    after: [partner('story.keeper.zapdos.first.after.1')],
};

export const ZAPDOS_REVISIT: KeeperSceneSpec = {
    mood: 'loud',
    intro: [k('story.keeper.zapdos.revisit.intro.1', 'Happy')],
    challenge: [k('story.keeper.zapdos.revisit.challenge.1', 'Determined')],
    outro: [k('story.keeper.zapdos.revisit.outro.1', 'Happy')],
    reward: REVISIT_REWARD,
};

// ─── Raikou, Lightning Field ───

export const RAIKOU_FIRST: KeeperSceneSpec = {
    mood: 'swift',
    intro: [
        k('story.keeper.raikou.first.intro.1'),
        k('story.keeper.raikou.first.intro.2'),
        partner('story.keeper.raikou.first.intro.3'),
        k('story.keeper.raikou.first.intro.4'),
        {
            when: { flag: 'beasts_arc_started' },
            lines: [
                k('story.keeper.raikou.first.relic.1'),
                partner('story.keeper.raikou.first.relic.2'),
                k('story.keeper.raikou.first.relic.3'),
            ],
        },
        k('story.keeper.raikou.first.intro.5'),
    ],
    choice: {
        id: 'raikou-wait',
        promptKey: 'story.keeper.raikou.first.ask',
        options: ['forever', 'go', 'unsure'],
        replies: {
            forever: [k('story.keeper.raikou.first.reply.forever')],
            go: [
                k('story.keeper.raikou.first.reply.go.1', 'Sad'),
                k('story.keeper.raikou.first.reply.go.2'),
            ],
            unsure: [k('story.keeper.raikou.first.reply.unsure')],
        },
    },
    challenge: [k('story.keeper.raikou.first.challenge.1', 'Determined')],
    outro: [
        k('story.keeper.raikou.first.outro.1', 'Surprised'),
        k('story.keeper.raikou.first.outro.2'),
    ],
    reward: { key: 'story.keeper.raikou.first.reward' },
    after: [partner('story.keeper.raikou.first.after.1', 'Sad')],
};

export const RAIKOU_REVISIT: KeeperSceneSpec = {
    mood: 'swift',
    intro: [
        k('story.keeper.raikou.revisit.intro.1', 'Happy'),
        {
            when: { choice: 'raikou-wait', is: 'go' },
            lines: [k('story.keeper.raikou.revisit.go.1')],
        },
    ],
    challenge: [k('story.keeper.raikou.revisit.challenge.1', 'Determined')],
    outro: [k('story.keeper.raikou.revisit.outro.1')],
    reward: REVISIT_REWARD,
};

// ─── Entei, Deep Dark Crater ───

export const ENTEI_FIRST: KeeperSceneSpec = {
    mood: 'solemn',
    intro: [
        k('story.keeper.entei.first.intro.1'),
        k('story.keeper.entei.first.intro.2'),
        partner('story.keeper.entei.first.intro.3'),
        k('story.keeper.entei.first.intro.4'),
        k('story.keeper.entei.first.intro.5', 'Sad'),
        {
            when: { flag: 'beasts_arc_crater' },
            lines: [
                k('story.keeper.entei.first.arcanine.1'),
                k('story.keeper.entei.first.arcanine.2'),
            ],
        },
    ],
    choice: {
        id: 'entei-fire',
        promptKey: 'story.keeper.entei.first.ask',
        options: ['worth', 'let', 'quiet'],
        replies: {
            worth: [k('story.keeper.entei.first.reply.worth')],
            let: [
                k('story.keeper.entei.first.reply.let.1', 'Surprised'),
                k('story.keeper.entei.first.reply.let.2'),
            ],
            quiet: [k('story.keeper.entei.first.reply.quiet')],
        },
    },
    challenge: [k('story.keeper.entei.first.challenge.1', 'Determined')],
    outro: [
        k('story.keeper.entei.first.outro.1'),
        k('story.keeper.entei.first.outro.2', 'Sad'),
        {
            when: { choice: 'entei-fire', is: 'let' },
            lines: [k('story.keeper.entei.first.outro.let')],
        },
    ],
    reward: { key: 'story.keeper.entei.first.reward' },
    after: [partner('story.keeper.entei.first.after.1', 'Happy')],
};

export const ENTEI_REVISIT: KeeperSceneSpec = {
    mood: 'solemn',
    intro: [
        k('story.keeper.entei.revisit.intro.1'),
        {
            when: { choice: 'entei-fire', is: 'let' },
            lines: [k('story.keeper.entei.revisit.let.1')],
        },
    ],
    challenge: [k('story.keeper.entei.revisit.challenge.1', 'Determined')],
    outro: [k('story.keeper.entei.revisit.outro.1')],
    reward: REVISIT_REWARD,
};

// ─── Suicune, Northwind Field ───

export const SUICUNE_FIRST: KeeperSceneSpec = {
    mood: 'calm',
    intro: [
        k('story.keeper.suicune.first.intro.1'),
        k('story.keeper.suicune.first.intro.2'),
        {
            when: { flag: 'beasts_arc_done' },
            lines: [k('story.keeper.suicune.first.water.1', 'Happy')],
        },
        {
            when: { cleared: 'lightning-field' },
            lines: [k('story.keeper.suicune.first.met-raikou')],
        },
        {
            when: { cleared: 'deep-dark-crater' },
            lines: [k('story.keeper.suicune.first.met-entei')],
        },
        k('story.keeper.suicune.first.intro.3'),
        partner('story.keeper.suicune.first.intro.4'),
        // The last of the three beasts carries the act's thread (#5072
        // R44): the springs going gray is the sea's trouble arriving early.
        k('story.keeper.suicune.first.intro.5', 'Sad'),
        {
            when: { beat: 'act1.first-graypatch' },
            lines: [partner('story.keeper.suicune.first.intro.6', 'Worried')],
        },
    ],
    challenge: [k('story.keeper.suicune.first.challenge.1', 'Determined')],
    outro: [
        k('story.keeper.suicune.first.outro.1'),
        k('story.keeper.suicune.first.outro.2'),
        k('story.keeper.suicune.first.outro.3', 'Sad'),
        partner('story.keeper.suicune.first.outro.4', 'Determined'),
        // Points the team at the finale, the way Mewtwo's outro does.
        k('story.keeper.suicune.first.outro.5'),
    ],
    reward: { key: 'story.keeper.suicune.first.reward' },
};

export const SUICUNE_REVISIT: KeeperSceneSpec = {
    mood: 'calm',
    intro: [k('story.keeper.suicune.revisit.intro.1')],
    challenge: [k('story.keeper.suicune.revisit.challenge.1', 'Determined')],
    outro: [k('story.keeper.suicune.revisit.outro.1', 'Happy')],
    reward: REVISIT_REWARD,
};

// ─── Mew, Buried Relic: the fight path's own outro ───

/**
 * Mew's look down the road (#5072 R43), said on both of its first-visit
 * paths: after a passed quiz (`mew-encounter.ts`) and after the fight. The
 * beasts ahead, Lugia's gray sea, and the one thing Mew will not joke about.
 */
export const MEW_AHEAD: readonly KeeperLine[] = [
    k('story.act1.mew.ahead.1', 'Happy'),
    k('story.act1.mew.ahead.2'),
    k('story.act1.mew.ahead.3'),
];

export const MEW_FIGHT_OUTRO: KeeperSceneSpec = {
    mood: 'playful',
    intro: [],
    challenge: [],
    outro: [
        k('story.keeper.mew.fight.outro.1', 'Happy'),
        k('story.keeper.mew.fight.outro.2'),
        ...MEW_AHEAD,
        k('story.keeper.mew.fight.outro.3', 'Joyous'),
    ],
    reward: { key: 'story.keeper.mew.fight.reward' },
};

export const MEW_REVISIT: KeeperSceneSpec = {
    mood: 'playful',
    intro: [k('story.keeper.mew.revisit.intro.1', 'Joyous')],
    challenge: [k('story.keeper.mew.revisit.challenge.1', 'Happy')],
    outro: [k('story.keeper.mew.revisit.outro.1', 'Happy')],
    reward: REVISIT_REWARD,
};

// ─── Recognition scenes for the bespoke first visits ───

export const ARTICUNO_REVISIT: KeeperSceneSpec = {
    mood: 'calm',
    intro: [
        k('story.keeper.articuno.revisit.intro.1'),
        partner('story.keeper.articuno.revisit.intro.2'),
        k('story.keeper.articuno.revisit.intro.3'),
    ],
    challenge: [k('story.keeper.articuno.revisit.challenge.1')],
    outro: [
        k('story.keeper.articuno.revisit.outro.1'),
        partner('story.keeper.articuno.revisit.outro.2', 'Surprised'),
        k('story.keeper.articuno.revisit.outro.3'),
    ],
    reward: REVISIT_REWARD,
};

export const MOLTRES_REVISIT: KeeperSceneSpec = {
    mood: 'loud',
    intro: [
        {
            when: { choice: 'mt-blaze-quarrel', is: 'zapdos' },
            lines: [k('story.keeper.moltres.revisit.intro.zapdos', 'Angry')],
            otherwise: [k('story.keeper.moltres.revisit.intro.moltres', 'Happy')],
        },
    ],
    challenge: [k('story.keeper.moltres.revisit.challenge.1', 'Determined')],
    outro: [k('story.keeper.moltres.revisit.outro.1', 'Angry')],
    reward: REVISIT_REWARD,
};

export const MEWTWO_REVISIT: KeeperSceneSpec = {
    mood: 'solemn',
    intro: [
        k('story.keeper.mewtwo.revisit.intro.1'),
        // R34: Mewtwo asked to hear who called the hero (`story.act1.mewtwo.outro.4`).
        // Once the well (A2-5d) has said it, he hears it in the epilogue's own
        // scene (`MEWTWO_PAYOFF`, #6489), so this revisit no longer says he is
        // still looking at a question. It plays after the well only on a
        // visit the pay-off was not handed (a guest in someone else's party).
        {
            when: { beat: 'act2.old-well' },
            lines: [],
            otherwise: [k('story.keeper.mewtwo.revisit.intro.2')],
        },
    ],
    challenge: [k('story.keeper.mewtwo.revisit.challenge.1')],
    outro: [k('story.keeper.mewtwo.revisit.outro.1')],
    reward: REVISIT_REWARD,
};

/**
 * A2-5e, Mewtwo pays off (doc 68 §2.7, #6489): the next Western Cave visit
 * after Act 2's card, when the epilogue's director hands the boss floor
 * `act2.epilogue.mewtwo`. The recognition R34 wrote for the revisit, as a
 * scene of its own, and an outro that no longer sends the team looking.
 * `calm`, not the revisit's `solemn`: it has been waiting to hear this, and
 * its arrival track plays from the walk-in (the Acts 2-4 music rule, #5223).
 */
export const MEWTWO_PAYOFF: KeeperSceneSpec = {
    mood: 'calm',
    intro: [
        k('story.keeper.mewtwo.revisit.intro.1'),
        k('story.keeper.mewtwo.revisit.called.1'),
        hero('story.keeper.mewtwo.revisit.called.2'),
        k('story.keeper.mewtwo.revisit.called.3'),
    ],
    challenge: [k('story.keeper.mewtwo.revisit.challenge.1')],
    outro: [k('story.keeper.mewtwo.payoff.outro.1'), k('story.keeper.mewtwo.payoff.outro.2')],
    reward: REVISIT_REWARD,
};

/**
 * Every Western Cave visit after the pay-off: Mewtwo has its answer, and says
 * so in one line. Once the epilogue campaign is complete (A4-7e, doc 71 §10,
 * #6497) that line is its last word on the thread instead: the hero came back
 * from the Chasm, which it did not predict. Each client reads its own save.
 */
export const MEWTWO_HEARD: KeeperSceneSpec = {
    mood: 'solemn',
    intro: [
        k('story.keeper.mewtwo.revisit.intro.1'),
        {
            when: { beat: 'act4.epilogue.complete' },
            lines: [k('story.keeper.mewtwo.returned.intro.1')],
            otherwise: [k('story.keeper.mewtwo.heard.intro.1')],
        },
    ],
    challenge: [k('story.keeper.mewtwo.revisit.challenge.1')],
    outro: [k('story.keeper.mewtwo.heard.outro.1')],
    reward: REVISIT_REWARD,
};

export const LUGIA_REVISIT: KeeperSceneSpec = {
    mood: 'calm',
    intro: [
        k('story.keeper.lugia.revisit.intro.1', 'Happy'),
        partner('story.keeper.lugia.revisit.intro.2', 'Surprised'),
        k('story.keeper.lugia.revisit.intro.3'),
    ],
    challenge: [k('story.keeper.lugia.revisit.challenge.1', 'Determined')],
    outro: [k('story.keeper.lugia.revisit.outro.1', 'Happy')],
    reward: REVISIT_REWARD,
};

/** Every Act 1 spec, for the key-coverage spec. */
export const ACT1_KEEPER_SCENES: Readonly<Record<string, KeeperSceneSpec>> = {
    ZAPDOS_FIRST,
    ZAPDOS_REVISIT,
    RAIKOU_FIRST,
    RAIKOU_REVISIT,
    ENTEI_FIRST,
    ENTEI_REVISIT,
    SUICUNE_FIRST,
    SUICUNE_REVISIT,
    MEW_FIGHT_OUTRO,
    MEW_REVISIT,
    ARTICUNO_REVISIT,
    MOLTRES_REVISIT,
    MEWTWO_REVISIT,
    MEWTWO_PAYOFF,
    MEWTWO_HEARD,
    LUGIA_REVISIT,
};
