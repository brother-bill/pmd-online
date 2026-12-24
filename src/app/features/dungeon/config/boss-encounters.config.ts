import { playArticunoIntro, playArticunoOutro } from '../scenes/articuno-encounter';
import { BIDOOF_SAVINGS_CHOICE_ID, playBossIntro, playBossOutro } from '../scenes/boss-cutscene';
import type { BossEncounterContext } from '../scenes/boss-cutscene';
import { playLugiaIntro, playLugiaOutro } from '../scenes/lugia-cutscene';
import { playMewtwoIntro, playMewtwoOutro } from '../scenes/mewtwo-cutscene';
import { playMewIntro } from '../scenes/mew-encounter';
import { moltresEncounter } from '../scenes/moltres-encounter';
import type { EncounterStory } from '../scenes/moltres-encounter';
import type { StoryTextResult } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { playKeeperIntro, playKeeperOutro } from '../scenes/keeper-scene';
import type { KeeperBlock, KeeperFormeChange, KeeperMemory, KeeperSceneSpec, KeeperWaveBreak } from '../scenes/keeper-scene';
import {
    ARTICUNO_REVISIT,
    ENTEI_FIRST,
    ENTEI_REVISIT,
    LUGIA_REVISIT,
    MEW_FIGHT_OUTRO,
    MEW_REVISIT,
    MEWTWO_HEARD,
    MEWTWO_PAYOFF,
    MEWTWO_REVISIT,
    MOLTRES_REVISIT,
    RAIKOU_FIRST,
    RAIKOU_REVISIT,
    SUICUNE_FIRST,
    SUICUNE_REVISIT,
    ZAPDOS_FIRST,
    ZAPDOS_REVISIT,
} from '../scenes/keeper-scenes.act1';
import {
    AZELF_FIRST,
    AZELF_REVISIT,
    AZELF_WILD_FIRST,
    AZELF_WILD_REVISIT,
    CELEBI_FIRST,
    CELEBI_REVISIT,
    CELEBI_WILD_FIRST,
    CELEBI_WILD_REVISIT,
    DEOXYS_FIRST,
    DEOXYS_REVISIT,
    GROUDON_FIRST,
    GROUDON_REVISIT,
    GROUDON_WILD_FIRST,
    GROUDON_WILD_REVISIT,
    HO_OH_FIRST,
    HO_OH_REVISIT,
    HO_OH_WILD_FIRST,
    HO_OH_WILD_REVISIT,
    JIRACHI_REVISIT,
    JIRACHI_WILD_FIRST,
    JIRACHI_WILD_REVISIT,
    JIRACHI_WISH_CAVE,
    KYOGRE_FIRST,
    KYOGRE_REVISIT,
    KYOGRE_WILD_FIRST,
    KYOGRE_WILD_REVISIT,
    LATIAS_FIRST,
    LATIAS_HOME_CHOICE_ID,
    LATIAS_REVISIT,
    LATIAS_WILD_FIRST,
    LATIAS_WILD_REVISIT,
    LATIOS_FIRST,
    LATIOS_REVISIT,
    LATIOS_WILD_FIRST,
    LATIOS_WILD_REVISIT,
    MESPRIT_FIRST,
    MESPRIT_REVISIT,
    MESPRIT_WILD_FIRST,
    MESPRIT_WILD_REVISIT,
    RAYQUAZA_FIRST,
    RAYQUAZA_REVISIT,
    RAYQUAZA_WILD_FIRST,
    RAYQUAZA_WILD_REVISIT,
    REGICE_FIRST,
    REGICE_REVISIT,
    REGIROCK_FIRST,
    REGIROCK_REVISIT,
    REGISTEEL_FIRST,
    REGISTEEL_REVISIT,
    TEAM_RASCAL_CHASE,
    UXIE_FIRST,
    UXIE_REVISIT,
    UXIE_WILD_FIRST,
    UXIE_WILD_REVISIT,
} from '../scenes/keeper-scenes.act2';
import {
    ARCEUS_FIRST,
    ARCEUS_REVISIT,
    ARCEUS_WILD_FIRST,
    ARCEUS_WILD_REVISIT,
    CHIME_BELL,
    CRESSELIA_FIRST,
    CRESSELIA_REVISIT,
    CRESSELIA_WILD_FIRST,
    CRESSELIA_WILD_REVISIT,
    DARKRAI_FIRST,
    DARKRAI_REVISIT,
    DARKRAI_WILD_FIRST,
    DARKRAI_WILD_REVISIT,
    DIALGA_FIRST,
    DIALGA_REVISIT,
    DIALGA_WILD_FIRST,
    DIALGA_WILD_REVISIT,
    GIRATINA_FIRST,
    GIRATINA_REVISIT,
    GIRATINA_WILD_FIRST,
    GIRATINA_WILD_REVISIT,
    KYUREM_FIRST,
    KYUREM_REVISIT,
    KYUREM_WILD_FIRST,
    KYUREM_WILD_REVISIT,
    PALKIA_FIRST,
    PALKIA_REVISIT,
    PALKIA_WILD_FIRST,
    PALKIA_WILD_REVISIT,
    PHIONE_FIRST,
    PHIONE_REVISIT,
    PHIONE_WILD_FIRST,
    PHIONE_WILD_REVISIT,
    REGIGIGAS_FIRST,
    REGIGIGAS_REVISIT,
    REGIGIGAS_WILD_FIRST,
    REGIGIGAS_WILD_REVISIT,
    RESHIRAM_FIRST,
    RESHIRAM_REVISIT,
    RESHIRAM_WILD_FIRST,
    RESHIRAM_WILD_REVISIT,
    SHAYMIN_FIRST,
    SHAYMIN_REVISIT,
    SHAYMIN_WILD_FIRST,
    SHAYMIN_WILD_REVISIT,
    ZEKROM_FIRST,
    ZEKROM_REVISIT,
    ZEKROM_WILD_FIRST,
    ZEKROM_WILD_REVISIT,
} from '../scenes/keeper-scenes.act3';
import {
    CALYREX_FIRST,
    CALYREX_REVISIT,
    CALYREX_WILD_FIRST,
    CALYREX_WILD_REVISIT,
    ENAMORUS_FIRST,
    ENAMORUS_REVISIT,
    ENAMORUS_WILD_FIRST,
    ENAMORUS_WILD_REVISIT,
    FEZANDIPITI_FIRST,
    FEZANDIPITI_REVISIT,
    FEZANDIPITI_WILD_FIRST,
    FEZANDIPITI_WILD_REVISIT,
    MUNKIDORI_FIRST,
    MUNKIDORI_REVISIT,
    MUNKIDORI_WILD_FIRST,
    MUNKIDORI_WILD_REVISIT,
    OGERPON_FIRST,
    OGERPON_REVISIT,
    OGERPON_WILD_FIRST,
    OGERPON_WILD_REVISIT,
    OKIDOGI_FIRST,
    OKIDOGI_REVISIT,
    OKIDOGI_WILD_FIRST,
    OKIDOGI_WILD_REVISIT,
    PECHARUNT_ALSO_PLAYS,
    PECHARUNT_FIRST,
    PECHARUNT_REVISIT,
    PECHARUNT_WILD_FIRST,
    PECHARUNT_WILD_REVISIT,
    TERAPAGOS_FIRST,
    TERAPAGOS_REVISIT,
    TERAPAGOS_WILD_FIRST,
    TERAPAGOS_WILD_REVISIT,
} from '../scenes/keeper-scenes.act4';
import { RASCAL_CHASE_ID, SKYREACH_BELL_ID } from '../../story/config/story-runs.config';
import { MEWTWO_PAYOFF_BEAT } from '../../story/lib/campaigns/act2-epilogue.campaign';
import { BALANCE } from '../../../shared/config/balance.config';
import { GUARDIAN_VOICES } from './guardian-voices.config';
import type { GuardianVoiceId } from './guardian-voices.config';

/**
 * Which boss scene a run gets (doc 03 §1, owner brief 2026-10-13): the
 * `first` encounter until the guardian has fallen once, the `revisit` one
 * ever after.
 */
export type BossVisit = 'first' | 'revisit';

/**
 * One boss scene, both halves. Each half is a function of the cutscene
 * context (stage, script, party), so a bespoke scene plugs in here and
 * `dungeon.scene.ts` never names a dungeon. (The scripts live beside the
 * scene in `features/dungeon/scenes/`; this table only says which plays where.)
 *
 * `intro` resolves on a WHITE screen with the fight music running — the
 * scene swaps the lone guardian for the real spawn(s) and fades back in.
 * `outro` runs inside the engine's victory hook; any choice it returns
 * (`{ [choiceId]: optionKey }`) is recorded as a story choice.
 */
export interface BossEncounterScript {
    intro(ctx: BossEncounterContext): Promise<void>;
    outro(ctx: BossEncounterContext): Promise<StoryTextResult | void>;
}

/**
 * What a scene may read from (and write to) the save: the choices, the
 * beats and the story flags. Every Keeper scene takes it; the Moltres
 * quarrel only needs the choices.
 */
export type EncounterMemory = EncounterStory & KeeperMemory;

/** A dungeon's two scenes. */
export interface BossEncounter {
    first: BossEncounterScript;
    revisit: BossEncounterScript;
    /** Bind per-client choice persistence when the scene supplies it. */
    firstWithStory?: (storyState: EncounterMemory) => BossEncounterScript;
    /** The same, for the revisit (a Keeper that remembers the team). */
    revisitWithStory?: (storyState: EncounterMemory) => BossEncounterScript;
    /**
     * A STORY Keeper (doc 68, Act 2 on): its scenes belong to a campaign
     * beat, not to the dungeon. `first` plays when the director hands this
     * boss floor `beat`; `revisit` once that beat has played; otherwise the
     * row's own `first`/`revisit` (the template) plays, so a save outside
     * the act, or free play that reached the dungeon before the story did,
     * never meets a scene out of order.
     */
    story?: {
        beat: string;
        first: KeeperSceneSpec;
        revisit: KeeperSceneSpec;
        /**
         * Beats the first scene plays besides its own, recorded after it by
         * the boss floor, each only where it is due on this client's own save
         * (the director's `playedBeat`): Pecharunt's unbinding and farewell
         * (doc 71 §19 item 9), so they are personal by construction.
         */
        alsoPlays?: readonly string[];
        /**
         * The beat a party FOLLOWER's own save needs before it takes the
         * party's `first` scene (doc 71 §16.1): Pecharunt's finale asks for
         * `act4.festival`. A follower without it plays the wild pair and its
         * save writes nothing (`partySceneBeat`, `party-story.ts`). On the
         * row, not on the beat, because it is about this scene. The starter
         * is never asked: its own director handed it the beat.
         */
        partyNeeds?: string;
        /**
         * The first scene's fight answers a choice the save made earlier
         * (doc 68 §2.4, Latios by `latias-home`): every boss on the arena
         * comes in with `scales[answer]` of its HP, 1 for an answer the
         * table does not name or no answer at all. Only when the floor plays
         * `beat` itself, never a revisit, and solo only: a party's clients
         * must agree on every boss's HP (`storyChoiceHpScale`).
         */
        hpByChoice?: { choice: string; scales: Readonly<Record<string, number>> };
    };
    /**
     * A `phases` boss's forme changes (`KeeperSceneSpec.formeChanges`), the
     * same on every visit: what the boss floor says mid-fight as each forme
     * stands up (`bossFormeChanges`).
     */
    formeChanges?: readonly KeeperFormeChange[];
}

/**
 * A Keeper scene (keeper-scene.ts) as an encounter script. Without the
 * save it still plays, reading every condition as unmet.
 */
function keeper(spec: KeeperSceneSpec, memory: KeeperMemory = {}): BossEncounterScript {
    return {
        intro: ctx => playKeeperIntro(ctx, spec, memory),
        outro: ctx => playKeeperOutro(ctx, spec, memory),
    };
}

/** A Keeper row: first and revisit scenes, each bound to the save when it is there. */
function keeperRow(first: KeeperSceneSpec | BossEncounterScript, revisit: KeeperSceneSpec): BossEncounter {
    const isSpec = (value: KeeperSceneSpec | BossEncounterScript): value is KeeperSceneSpec => 'mood' in value;
    return {
        first: isSpec(first) ? keeper(first) : first,
        revisit: keeper(revisit),
        ...(isSpec(first) ? { firstWithStory: (memory: EncounterMemory) => keeper(first, memory) } : {}),
        revisitWithStory: memory => keeper(revisit, memory),
        ...(revisit.formeChanges ? { formeChanges: revisit.formeChanges } : {}),
    };
}

/**
 * A story Keeper row (see `BossEncounter.story`): the scene when the beat
 * is handed out, the recognition ever after, and the wild pair (below)
 * whenever the team arrives off the beat.
 */
function storyKeeperRow(
    beat: string,
    first: KeeperSceneSpec,
    revisit: KeeperSceneSpec,
    opts: {
        wild: WildPair;
        alsoPlays?: readonly string[];
        partyNeeds?: string;
        hpByChoice?: NonNullable<BossEncounter['story']>['hpByChoice'];
    },
): BossEncounter {
    const [wildFirst, wildRevisit] = opts.wild;
    return {
        ...keeperRow(wildFirst, wildRevisit),
        story: {
            beat,
            first,
            revisit,
            ...(opts.alsoPlays ? { alsoPlays: opts.alsoPlays } : {}),
            ...(opts.partyNeeds ? { partyNeeds: opts.partyNeeds } : {}),
            ...(opts.hpByChoice ? { hpByChoice: opts.hpByChoice } : {}),
        },
    };
}

/**
 * A story Keeper met OFF its beat (#3355, owner 2026-11-03: the template is
 * only for a guardian with no scene): a save the act has not reached yet, an
 * old save that cleared the dungeon before the acts existed, free play by
 * rank, and for good the dragon not picked at A3-7b. First meeting, then
 * every off-story visit after; neither says anything the act's own scene
 * has not said first (each act file's "Off-story meetings" section).
 */
type WildPair = readonly [first: KeeperSceneSpec, revisit: KeeperSceneSpec];

/**
 * The shared guardian confrontation ("You have come here to destroy me!"
 * … "PREPARE TO PERISH", then the life-savings chest), at full length.
 * Bidoof's first battle is the one place it plays this way; raids, the pit
 * and every Keeper without a scene yet get GUARDIAN_TEMPLATE_SHORT (or,
 * on the story's path, the short template in the boss's own voice: `voicedRow`).
 */
export const GUARDIAN_TEMPLATE: BossEncounterScript = {
    intro: playBossIntro,
    outro: ctx => playBossOutro(ctx),
};

/**
 * The template on a revisit, and for every Keeper with no scene yet: one box
 * of dots each way instead of three (doc 61 §5 item 9). Bidoof's first
 * battle keeps the full joke.
 */
export const GUARDIAN_TEMPLATE_SHORT: BossEncounterScript = {
    intro: ctx => playBossIntro(ctx, { dots: 1 }),
    outro: ctx => playBossOutro(ctx, { dots: 1 }),
};

/**
 * The short template in one boss's own voice (`guardian-voices.config.ts`,
 * #5072 R55): the same beats and the one box of dots, some lines its own.
 */
function voicedTemplate(dungeonId: GuardianVoiceId): BossEncounterScript {
    const voice = { dungeonId, voice: GUARDIAN_VOICES[dungeonId] };
    return {
        intro: ctx => playBossIntro(ctx, { dots: 1, voice }),
        outro: ctx => playBossOutro(ctx, { dots: 1, voice }),
    };
}

/** Every voiced or save-bound template script, so `isGuardianTemplate` knows one when it sees it. */
const TEMPLATE_VARIANTS = new WeakSet<BossEncounterScript>();

/** A voiced boss's row: its voice on the first visit and every one after. */
function voicedRow(dungeonId: GuardianVoiceId): BossEncounter {
    const script = voicedTemplate(dungeonId);
    TEMPLATE_VARIANTS.add(script);
    return { first: script, revisit: script };
}

/**
 * Is this the guardian template, plain, voiced or bound to the save? It asks no party
 * question, so a co-op floor with a peer that cannot vote still plays it
 * (`boss-floor.ts`).
 */
export function isGuardianTemplate(script: BossEncounterScript): boolean {
    return script === GUARDIAN_TEMPLATE || script === GUARDIAN_TEMPLATE_SHORT || TEMPLATE_VARIANTS.has(script);
}

/**
 * Bidoof's first battle IS the template — the joke is that the first
 * guardian of the game plays it straight (owner, 2026-10-13). Only the outro
 * differs: the life savings carry the act's first ripple choice
 * (doc 13 §8 `bidoof-savings`), asked once, on the battle that writes it.
 */
const BIDOOF_FIRST: BossEncounterScript = {
    intro: playBossIntro,
    outro: ctx => playBossOutro(ctx, { savingsChoice: BIDOOF_SAVINGS_CHOICE_ID }),
};

/**
 * Bidoof on a revisit: the short template, with the empty chest's line read
 * off the answer this save gave the first time.
 */
function bidoofRevisit(storyState: EncounterStory): BossEncounterScript {
    const script: BossEncounterScript = {
        ...GUARDIAN_TEMPLATE_SHORT,
        outro: async ctx =>
            playBossOutro(ctx, { dots: 1, savingsAnswer: await storyState.getChoice(BIDOOF_SAVINGS_CHOICE_ID) }),
    };
    TEMPLATE_VARIANTS.add(script);
    return script;
}

/** Doc 15 A1-7: the Testing-mood replacement, never spliced into the template. */
const MEWTWO_FIRST: BossEncounterScript = {
    intro: playMewtwoIntro,
    outro: playMewtwoOutro,
};

/** Doc 15 A1-9: the act finale — the sea gray, Lugia grieving, the heal. */
const LUGIA_FIRST: BossEncounterScript = {
    intro: playLugiaIntro,
    outro: playLugiaOutro,
};

/**
 * Mt. Blaze's quarrel with no save to write to (a caller that passes no
 * story state): the scene still plays, the side is just not remembered.
 */
const NO_SAVE: EncounterStory = { getChoice: () => Promise.resolve(null), setChoice: () => Promise.resolve() };

/** Where the table is silent: the template, first visit and every visit after. */
const DEFAULT_ENCOUNTER: BossEncounter = { first: GUARDIAN_TEMPLATE_SHORT, revisit: GUARDIAN_TEMPLATE_SHORT };

/** Mew's quiz, and on the fight path Mew's own outro, never the chest gag. */
const MEW_FIRST: BossEncounterScript = {
    intro: playMewIntro,
    outro: ctx => playKeeperOutro(ctx, MEW_FIGHT_OUTRO),
};

/**
 * The boss-encounter table, keyed by registry dungeon id. Act 1 (dungeons
 * 1–10) is listed in full so the next scene to land has a row to change:
 * an Act 1 guardian without its own first scene yet plays the template
 * there too, which is what it played before the table existed.
 */
export const BOSS_ENCOUNTERS: Readonly<Record<string, BossEncounter>> = {
    'tiny-woods': { first: BIDOOF_FIRST, revisit: GUARDIAN_TEMPLATE_SHORT, revisitWithStory: bidoofRevisit },
    'frosty-forest': keeperRow({ intro: playArticunoIntro, outro: playArticunoOutro }, ARTICUNO_REVISIT),
    'mt-thunder': keeperRow(ZAPDOS_FIRST, ZAPDOS_REVISIT),
    'mt-blaze': { ...keeperRow(moltresEncounter(NO_SAVE), MOLTRES_REVISIT), firstWithStory: moltresEncounter },
    // Act 1's Mewtwo by the visit, and Act 2's epilogue pay-off (A2-5e) by
    // its beat: the next visit after the act card plays it, every one after
    // that the heard revisit (#6489).
    'western-cave': {
        ...keeperRow(MEWTWO_FIRST, MEWTWO_REVISIT),
        story: { beat: MEWTWO_PAYOFF_BEAT, first: MEWTWO_PAYOFF, revisit: MEWTWO_HEARD },
    },
    'buried-relic': keeperRow(MEW_FIRST, MEW_REVISIT),
    'lightning-field': keeperRow(RAIKOU_FIRST, RAIKOU_REVISIT),
    'deep-dark-crater': keeperRow(ENTEI_FIRST, ENTEI_REVISIT),
    'northwind-field': keeperRow(SUICUNE_FIRST, SUICUNE_REVISIT),
    'surrounded-sea': keeperRow(LUGIA_FIRST, LUGIA_REVISIT),
    // ─── Act 2 (doc 68 §2), story Keepers: their beat decides, not the clear ───
    'mt-faraway': storyKeeperRow('act2.ho-oh', HO_OH_FIRST, HO_OH_REVISIT, { wild: [HO_OH_WILD_FIRST, HO_OH_WILD_REVISIT] }),
    'purity-forest': storyKeeperRow('act2.celebi', CELEBI_FIRST, CELEBI_REVISIT, { wild: [CELEBI_WILD_FIRST, CELEBI_WILD_REVISIT] }),
    // The Regi archive (optional, doc 68 §2.0): plain Keeper rows, no beat.
    'aegis-cave-rock': keeperRow(REGIROCK_FIRST, REGIROCK_REVISIT),
    'aegis-cave-ice': keeperRow(REGICE_FIRST, REGICE_REVISIT),
    'aegis-cave-steel': keeperRow(REGISTEEL_FIRST, REGISTEEL_REVISIT),
    'pitfall-valley': storyKeeperRow('act2.latias', LATIAS_FIRST, LATIAS_REVISIT, { wild: [LATIAS_WILD_FIRST, LATIAS_WILD_REVISIT] }),
    // Harder or easier by what the team told Latias (`latias-home`, doc 68 §2.4).
    'northern-range': storyKeeperRow('act2.latios', LATIOS_FIRST, LATIOS_REVISIT, {
        wild: [LATIOS_WILD_FIRST, LATIOS_WILD_REVISIT],
        hpByChoice: { choice: LATIAS_HOME_CHOICE_ID, scales: BALANCE.latiasHomeHpScale },
    }),
    'stormy-sea': storyKeeperRow('act2.kyogre', KYOGRE_FIRST, KYOGRE_REVISIT, { wild: [KYOGRE_WILD_FIRST, KYOGRE_WILD_REVISIT] }),
    'magma-cavern': storyKeeperRow('act2.groudon', GROUDON_FIRST, GROUDON_REVISIT, { wild: [GROUDON_WILD_FIRST, GROUDON_WILD_REVISIT] }),
    'sky-tower': storyKeeperRow('act2.rayquaza', RAYQUAZA_FIRST, RAYQUAZA_REVISIT, { wild: [RAYQUAZA_WILD_FIRST, RAYQUAZA_WILD_REVISIT] }),
    // Deoxys (optional, doc 13 §6's later-campaign seed kept a puzzle): no beat.
    'meteor-cave': keeperRow(DEOXYS_FIRST, DEOXYS_REVISIT),
    // Day 7 of Jirachi's Week: no fight, Jirachi goes to sleep (a `pass` scene).
    'wish-cave': storyKeeperRow('act2.jirachi-day-7', JIRACHI_WISH_CAVE, JIRACHI_REVISIT, { wild: [JIRACHI_WILD_FIRST, JIRACHI_WILD_REVISIT] }),
    'foggy-forest': storyKeeperRow('act2.uxie', UXIE_FIRST, UXIE_REVISIT, { wild: [UXIE_WILD_FIRST, UXIE_WILD_REVISIT] }),
    'quicksand-cave': storyKeeperRow('act2.mesprit', MESPRIT_FIRST, MESPRIT_REVISIT, { wild: [MESPRIT_WILD_FIRST, MESPRIT_WILD_REVISIT] }),
    'crystal-crossing': storyKeeperRow('act2.azelf', AZELF_FIRST, AZELF_REVISIT, { wild: [AZELF_WILD_FIRST, AZELF_WILD_REVISIT] }),
    // The back-lanes chase (`story-runs.config.ts`): a story run, never a
    // registry dungeon, so the gang is all it ever plays.
    [RASCAL_CHASE_ID]: keeperRow(TEAM_RASCAL_CHASE, TEAM_RASCAL_CHASE),
    // ─── Act 3 (doc 70), story Keepers ───
    'temporal-tower': storyKeeperRow('act3.dialga', DIALGA_FIRST, DIALGA_REVISIT, { wild: [DIALGA_WILD_FIRST, DIALGA_WILD_REVISIT] }),
    'spacial-rift': storyKeeperRow('act3.palkia', PALKIA_FIRST, PALKIA_REVISIT, { wild: [PALKIA_WILD_FIRST, PALKIA_WILD_REVISIT] }),
    // The bosses on the path with no scene of their own say the template in
    // their own voice (`guardian-voices.config.ts`, #5072 R55).
    'magma-cavern-pit': voicedRow('magma-cavern-pit'),
    'miracle-sea': storyKeeperRow('act3.phione', PHIONE_FIRST, PHIONE_REVISIT, { wild: [PHIONE_WILD_FIRST, PHIONE_WILD_REVISIT] }),
    'waterfall-pond': voicedRow('waterfall-pond'),
    'world-abyss': storyKeeperRow('act3.giratina', GIRATINA_FIRST, GIRATINA_REVISIT, { wild: [GIRATINA_WILD_FIRST, GIRATINA_WILD_REVISIT] }),
    'concealed-ruins': storyKeeperRow('act3.regigigas', REGIGIGAS_FIRST, REGIGIGAS_REVISIT, { wild: [REGIGIGAS_WILD_FIRST, REGIGIGAS_WILD_REVISIT] }),
    'the-nightmare': storyKeeperRow('act3.cresselia', CRESSELIA_FIRST, CRESSELIA_REVISIT, { wild: [CRESSELIA_WILD_FIRST, CRESSELIA_WILD_REVISIT] }),
    'dark-crater': storyKeeperRow('act3.darkrai', DARKRAI_FIRST, DARKRAI_REVISIT, { wild: [DARKRAI_WILD_FIRST, DARKRAI_WILD_REVISIT] }),
    'hidden-land': storyKeeperRow('act3.arceus', ARCEUS_FIRST, ARCEUS_REVISIT, { wild: [ARCEUS_WILD_FIRST, ARCEUS_WILD_REVISIT] }),
    'sky-peak-summit': storyKeeperRow('act3.shaymin', SHAYMIN_FIRST, SHAYMIN_REVISIT, { wild: [SHAYMIN_WILD_FIRST, SHAYMIN_WILD_REVISIT] }),
    // The Northern Reach's first door, the Swords of Justice and the storm genies.
    'final-maze': voicedRow('final-maze'),
    'mt-steel-depths': voicedRow('mt-steel-depths'),
    'great-canyon': voicedRow('great-canyon'),
    'lush-prairie': voicedRow('lush-prairie'),
    'sky-peak-pass': voicedRow('sky-peak-pass'),
    'amp-plains': voicedRow('amp-plains'),
    // The dragon pick (A3-7b): the first door taken plays its scene; the
    // other's beat is excluded from then on (`excludes`), so it is free play.
    'wyvern-hill': storyKeeperRow('act3.reshiram', RESHIRAM_FIRST, RESHIRAM_REVISIT, { wild: [RESHIRAM_WILD_FIRST, RESHIRAM_WILD_REVISIT] }),
    'far-amp-plains': storyKeeperRow('act3.zekrom', ZEKROM_FIRST, ZEKROM_REVISIT, { wild: [ZEKROM_WILD_FIRST, ZEKROM_WILD_REVISIT] }),
    'northern-desert': voicedRow('northern-desert'),
    'vast-ice-mountain': storyKeeperRow('act3.kyurem', KYUREM_FIRST, KYUREM_REVISIT, { wild: [KYUREM_WILD_FIRST, KYUREM_WILD_REVISIT] }),
    // ─── Act 4 (doc 71), Movements 1 to 3: each a story descent (`story-descents.config.ts`) ───
    'apple-woods': storyKeeperRow('act4.calyrex', CALYREX_FIRST, CALYREX_REVISIT, { wild: [CALYREX_WILD_FIRST, CALYREX_WILD_REVISIT] }),
    'tiny-meadow': storyKeeperRow('act4.enamorus', ENAMORUS_FIRST, ENAMORUS_REVISIT, { wild: [ENAMORUS_WILD_FIRST, ENAMORUS_WILD_REVISIT] }),
    'rock-path': storyKeeperRow('act4.okidogi', OKIDOGI_FIRST, OKIDOGI_REVISIT, { wild: [OKIDOGI_WILD_FIRST, OKIDOGI_WILD_REVISIT] }),
    'side-path': storyKeeperRow('act4.munkidori', MUNKIDORI_FIRST, MUNKIDORI_REVISIT, { wild: [MUNKIDORI_WILD_FIRST, MUNKIDORI_WILD_REVISIT] }),
    'forest-path': storyKeeperRow('act4.fezandipiti', FEZANDIPITI_FIRST, FEZANDIPITI_REVISIT, { wild: [FEZANDIPITI_WILD_FIRST, FEZANDIPITI_WILD_REVISIT] }),
    'uproar-forest': storyKeeperRow('act4.ogerpon', OGERPON_FIRST, OGERPON_REVISIT, { wild: [OGERPON_WILD_FIRST, OGERPON_WILD_REVISIT] }),
    'crystal-cave-depths': storyKeeperRow('act4.terapagos', TERAPAGOS_FIRST, TERAPAGOS_REVISIT, { wild: [TERAPAGOS_WILD_FIRST, TERAPAGOS_WILD_REVISIT] }),
    // The finale (A4-5c, A4-5d): Phase 1 together, then the unbinding and the
    // farewell per client, recorded after Pecharunt's own beat. A party
    // member whose own save is before the festival meets the wild Pecharunt
    // instead, and its save keeps nothing of the finale (doc 71 §16.1).
    'silent-chasm': storyKeeperRow('act4.pecharunt', PECHARUNT_FIRST, PECHARUNT_REVISIT, {
        wild: [PECHARUNT_WILD_FIRST, PECHARUNT_WILD_REVISIT],
        alsoPlays: PECHARUNT_ALSO_PLAYS,
        partyNeeds: 'act4.festival',
    }),
    // Chime under the waystation bell (A3-3d): a story run, as the chase is.
    [SKYREACH_BELL_ID]: keeperRow(CHIME_BELL, CHIME_BELL),
};

/** The beat a story Keeper row waits for (`BossEncounter.story`), if the dungeon has one. */
export function bossStoryBeatOf(dungeonId: string): string | null {
    return BOSS_ENCOUNTERS[dungeonId]?.story?.beat ?? null;
}

/**
 * The HP share a story fight's bosses come in with (`BossEncounter.story.hpByChoice`):
 * the save's answer to the row's choice, read only when `sceneBeat` is the
 * row's own beat. 1 everywhere else: another dungeon, a revisit, the wild
 * pair, an answer the table does not name. `answer` is asked lazily, so a
 * floor with nothing to scale never reads the save.
 */
export async function storyChoiceHpScale(
    dungeonId: string,
    sceneBeat: string | null,
    answer: (choiceId: string) => Promise<string | null>,
): Promise<number> {
    const story = BOSS_ENCOUNTERS[dungeonId]?.story;
    const rule = story?.hpByChoice;
    if (!rule || !sceneBeat || sceneBeat !== story.beat) return 1;
    const picked = await answer(rule.choice);
    return picked !== null && Object.hasOwn(rule.scales, picked) ? rule.scales[picked] : 1;
}

/** The beats a dungeon's story scene plays besides its own (`BossEncounter.story.alsoPlays`). */
export function bossStoryAlsoPlays(dungeonId: string): readonly string[] {
    return BOSS_ENCOUNTERS[dungeonId]?.story?.alsoPlays ?? [];
}

/**
 * What a dungeon's story scene asks of a party follower's own save
 * (`BossEncounter.story.partyNeeds`): the scene's beat and the beat it
 * needs, or null when the row asks nothing.
 */
export function bossStoryPartyNeed(dungeonId: string): { beat: string; needs: string } | null {
    const story = BOSS_ENCOUNTERS[dungeonId]?.story;
    return story?.partyNeeds ? { beat: story.beat, needs: story.partyNeeds } : null;
}

/** A dungeon's encounter pair — the template both ways when it has no row. */
export function bossEncounter(dungeonId: string): BossEncounter {
    return BOSS_ENCOUNTERS[dungeonId] ?? DEFAULT_ENCOUNTER;
}

/** The forme change that stands `forme` up on this dungeon's boss floor, or null (`BossEncounter.formeChanges`). */
export function bossFormeChange(dungeonId: string, forme: string): KeeperFormeChange | null {
    return bossEncounter(dungeonId).formeChanges?.find(change => change.forme === forme) ?? null;
}

/**
 * What is said as `member`'s wave breaks on this dungeon's boss floor, or
 * null (`KeeperSceneSpec.waveBreaks`). Waves are a story descent's crew
 * (`DescentCrewMember.wave`), so they are read off the row's story scene.
 */
export function bossWaveBreak(dungeonId: string, member: string): KeeperWaveBreak | null {
    return bossEncounter(dungeonId).story?.first.waveBreaks?.find(wave => wave.member === member) ?? null;
}

/**
 * A Hiding floor's peeks (doc 71 §15 item 7, `KeeperSceneSpec.peeks`): one
 * block a peek, read off the row's first-visit scene, or null.
 */
export function bossHidingPeeks(dungeonId: string): readonly KeeperBlock[] | null {
    return bossEncounter(dungeonId).story?.first.peeks ?? null;
}

/** What a boss floor is deciding between (`bossSceneSource`). */
export interface BossSceneOptions {
    storyGuardian: boolean;
    storyState?: EncounterMemory;
    /** The beat the director handed this boss floor, if any. */
    storyBeat?: string | null;
    /** Has the row's story beat (`BossEncounter.story.beat`) played? */
    storyMet?: boolean;
}

/**
 * Which of a row's scenes a boss floor plays, as a name: the decision
 * `bossEncounterScript` makes, kept pure so a spec can read it without
 * staging a scene. A handed beat wins over everything but a raid; a met
 * beat wins over the off-story (`row`) pair.
 */
export type BossSceneSource = 'template' | 'story-first' | 'story-revisit' | 'row-with-save' | 'row';

export function bossSceneSource(dungeonId: string, visit: BossVisit, opts: BossSceneOptions): BossSceneSource {
    if (!opts.storyGuardian) return 'template';
    const encounter = bossEncounter(dungeonId);
    if (encounter.story) {
        if (opts.storyBeat === encounter.story.beat) return 'story-first';
        if (opts.storyMet) return 'story-revisit';
    }
    const withSave = visit === 'first' ? encounter.firstWithStory : encounter.revisitWithStory;
    return opts.storyState && withSave ? 'row-with-save' : 'row';
}

/**
 * The scene a boss floor plays. `storyGuardian` is false for a raid (which
 * wears its source dungeon's id to borrow the tileset, but is not that
 * dungeon's story guardian) and for the pit: both always get the template.
 */
export function bossEncounterScript(dungeonId: string, visit: BossVisit, opts: BossSceneOptions): BossEncounterScript {
    const encounter = bossEncounter(dungeonId);
    switch (bossSceneSource(dungeonId, visit, opts)) {
        case 'template':
            return GUARDIAN_TEMPLATE_SHORT;
        case 'story-first':
            return keeper(encounter.story!.first, opts.storyState);
        case 'story-revisit':
            return keeper(encounter.story!.revisit, opts.storyState);
        case 'row-with-save':
            return (visit === 'first' ? encounter.firstWithStory! : encounter.revisitWithStory!)(opts.storyState!);
        case 'row':
            return encounter[visit];
    }
}

/**
 * The story flag a guardian's first encounter leaves behind. Written when
 * the `first` scene's guardian falls, and back-filled at run start for a
 * dungeon cleared before the flag existed.
 */
export function bossFirstMetFlag(dungeonId: string): string {
    return `bossFirstMet.${dungeonId}`;
}

/**
 * First or revisit, decided ONCE at run start (never from the per-run
 * `bossIntroDone`): a dungeon already cleared, or whose first encounter is
 * already on record, is a revisit. A lost first battle is not a clear, so
 * the retry plays the first scene again.
 */
export function bossVisitFor(record: { cleared: boolean; firstMet: boolean }): BossVisit {
    return record.cleared || record.firstMet ? 'revisit' : 'first';
}
