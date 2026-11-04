import { playArticunoIntro, playArticunoOutro } from '../../core/scenes/dungeon/articuno-encounter';
import { BIDOOF_SAVINGS_CHOICE_ID, playBossIntro, playBossOutro } from '../../core/scenes/dungeon/boss-cutscene';
import type { BossEncounterContext } from '../../core/scenes/dungeon/boss-cutscene';
import { playLugiaIntro, playLugiaOutro } from '../../core/scenes/dungeon/lugia-cutscene';
import { playMewtwoIntro, playMewtwoOutro } from '../../core/scenes/dungeon/mewtwo-cutscene';
import { playMewIntro } from '../../core/scenes/dungeon/mew-encounter';
import { moltresEncounter } from '../../core/scenes/dungeon/moltres-encounter';
import type { EncounterStory } from '../../core/scenes/dungeon/moltres-encounter';
import type { StoryTextResult } from '../components/dialog/story-text-dialog/story-text-dialog.component';
import { playKeeperIntro, playKeeperOutro } from '../../core/scenes/dungeon/keeper-scene';
import type { KeeperMemory, KeeperSceneSpec } from '../../core/scenes/dungeon/keeper-scene';
import {
    ARTICUNO_REVISIT,
    ENTEI_FIRST,
    ENTEI_REVISIT,
    LUGIA_REVISIT,
    MEW_FIGHT_OUTRO,
    MEW_REVISIT,
    MEWTWO_REVISIT,
    MOLTRES_REVISIT,
    RAIKOU_FIRST,
    RAIKOU_REVISIT,
    SUICUNE_FIRST,
    SUICUNE_REVISIT,
    ZAPDOS_FIRST,
    ZAPDOS_REVISIT,
} from '../../core/scenes/dungeon/keeper-scenes.act1';
import {
    AZELF_FIRST,
    AZELF_REVISIT,
    CELEBI_FIRST,
    CELEBI_REVISIT,
    GROUDON_FIRST,
    GROUDON_REVISIT,
    JIRACHI_REVISIT,
    JIRACHI_WISH_CAVE,
    KYOGRE_FIRST,
    KYOGRE_REVISIT,
    MESPRIT_FIRST,
    MESPRIT_REVISIT,
    RAYQUAZA_FIRST,
    RAYQUAZA_REVISIT,
    UXIE_FIRST,
    UXIE_REVISIT,
    HO_OH_FIRST,
    HO_OH_REVISIT,
    LATIAS_FIRST,
    LATIAS_REVISIT,
    LATIOS_FIRST,
    LATIOS_REVISIT,
    TEAM_RASCAL_CHASE,
} from '../../core/scenes/dungeon/keeper-scenes.act2';
import {
    ARCEUS_FIRST,
    ARCEUS_REVISIT,
    CHIME_BELL,
    CRESSELIA_FIRST,
    CRESSELIA_REVISIT,
    DARKRAI_FIRST,
    DARKRAI_REVISIT,
    DIALGA_FIRST,
    DIALGA_REVISIT,
    GIRATINA_FIRST,
    GIRATINA_REVISIT,
    KYUREM_FIRST,
    KYUREM_REVISIT,
    PALKIA_FIRST,
    PALKIA_REVISIT,
    PHIONE_FIRST,
    PHIONE_REVISIT,
    REGIGIGAS_FIRST,
    REGIGIGAS_REVISIT,
    RESHIRAM_FIRST,
    RESHIRAM_REVISIT,
    SHAYMIN_FIRST,
    SHAYMIN_REVISIT,
    ZEKROM_FIRST,
    ZEKROM_REVISIT,
} from '../../core/scenes/dungeon/keeper-scenes.act3';
import {
    CALYREX_FIRST,
    CALYREX_REVISIT,
    ENAMORUS_FIRST,
    ENAMORUS_REVISIT,
    FEZANDIPITI_FIRST,
    FEZANDIPITI_REVISIT,
    MUNKIDORI_FIRST,
    MUNKIDORI_REVISIT,
    OGERPON_FIRST,
    OGERPON_REVISIT,
    OKIDOGI_FIRST,
    OKIDOGI_REVISIT,
    PECHARUNT_ALSO_PLAYS,
    PECHARUNT_FIRST,
    PECHARUNT_REVISIT,
    TERAPAGOS_FIRST,
    TERAPAGOS_REVISIT,
} from '../../core/scenes/dungeon/keeper-scenes.act4';
import { RASCAL_CHASE_ID, SKYREACH_BELL_ID } from './story-runs.config';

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
 * scene in `core/scenes/dungeon/`; this table only says which plays where.)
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
    };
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
    };
}

/**
 * A story Keeper row (see `BossEncounter.story`): the template until the
 * beat is handed out, the scene when it is, the recognition ever after.
 */
function storyKeeperRow(
    beat: string,
    first: KeeperSceneSpec,
    revisit: KeeperSceneSpec,
    alsoPlays?: readonly string[],
): BossEncounter {
    return {
        first: GUARDIAN_TEMPLATE_SHORT,
        revisit: GUARDIAN_TEMPLATE_SHORT,
        story: { beat, first, revisit, ...(alsoPlays ? { alsoPlays } : {}) },
    };
}

/**
 * The shared guardian confrontation ("You have come here to destroy me!"
 * … "PREPARE TO PERISH", then the life-savings chest), at full length.
 * Bidoof's first battle is the one place it plays this way; raids, the pit
 * and every Keeper without a scene yet get GUARDIAN_TEMPLATE_SHORT.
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
 * Bidoof's first battle IS the template — the joke is that the first
 * guardian of the game plays it straight (owner, 2026-10-13). Only the outro
 * differs: the life savings carry the act's first ripple choice
 * (doc 13 §8 `bidoof-savings`), asked once, on the battle that writes it.
 */
const BIDOOF_FIRST: BossEncounterScript = {
    intro: playBossIntro,
    outro: ctx => playBossOutro(ctx, { savingsChoice: BIDOOF_SAVINGS_CHOICE_ID }),
};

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
    'tiny-woods': { first: BIDOOF_FIRST, revisit: GUARDIAN_TEMPLATE_SHORT },
    'frosty-forest': keeperRow({ intro: playArticunoIntro, outro: playArticunoOutro }, ARTICUNO_REVISIT),
    'mt-thunder': keeperRow(ZAPDOS_FIRST, ZAPDOS_REVISIT),
    'mt-blaze': { ...keeperRow(GUARDIAN_TEMPLATE_SHORT, MOLTRES_REVISIT), firstWithStory: moltresEncounter },
    'western-cave': keeperRow(MEWTWO_FIRST, MEWTWO_REVISIT),
    'buried-relic': keeperRow(MEW_FIRST, MEW_REVISIT),
    'lightning-field': keeperRow(RAIKOU_FIRST, RAIKOU_REVISIT),
    'deep-dark-crater': keeperRow(ENTEI_FIRST, ENTEI_REVISIT),
    'northwind-field': keeperRow(SUICUNE_FIRST, SUICUNE_REVISIT),
    'surrounded-sea': keeperRow(LUGIA_FIRST, LUGIA_REVISIT),
    // ─── Act 2 (doc 68 §2), story Keepers: their beat decides, not the clear ───
    'mt-faraway': storyKeeperRow('act2.ho-oh', HO_OH_FIRST, HO_OH_REVISIT),
    'purity-forest': storyKeeperRow('act2.celebi', CELEBI_FIRST, CELEBI_REVISIT),
    'pitfall-valley': storyKeeperRow('act2.latias', LATIAS_FIRST, LATIAS_REVISIT),
    'northern-range': storyKeeperRow('act2.latios', LATIOS_FIRST, LATIOS_REVISIT),
    'stormy-sea': storyKeeperRow('act2.kyogre', KYOGRE_FIRST, KYOGRE_REVISIT),
    'magma-cavern': storyKeeperRow('act2.groudon', GROUDON_FIRST, GROUDON_REVISIT),
    'sky-tower': storyKeeperRow('act2.rayquaza', RAYQUAZA_FIRST, RAYQUAZA_REVISIT),
    // Day 7 of Jirachi's Week: no fight, Jirachi goes to sleep (a `pass` scene).
    'wish-cave': storyKeeperRow('act2.jirachi-day-7', JIRACHI_WISH_CAVE, JIRACHI_REVISIT),
    'foggy-forest': storyKeeperRow('act2.uxie', UXIE_FIRST, UXIE_REVISIT),
    'quicksand-cave': storyKeeperRow('act2.mesprit', MESPRIT_FIRST, MESPRIT_REVISIT),
    'crystal-crossing': storyKeeperRow('act2.azelf', AZELF_FIRST, AZELF_REVISIT),
    // The back-lanes chase (`story-runs.config.ts`): a story run, never a
    // registry dungeon, so the gang is all it ever plays.
    [RASCAL_CHASE_ID]: keeperRow(TEAM_RASCAL_CHASE, TEAM_RASCAL_CHASE),
    // ─── Act 3 (doc 70), story Keepers ───
    'temporal-tower': storyKeeperRow('act3.dialga', DIALGA_FIRST, DIALGA_REVISIT),
    'spacial-rift': storyKeeperRow('act3.palkia', PALKIA_FIRST, PALKIA_REVISIT),
    'miracle-sea': storyKeeperRow('act3.phione', PHIONE_FIRST, PHIONE_REVISIT),
    'world-abyss': storyKeeperRow('act3.giratina', GIRATINA_FIRST, GIRATINA_REVISIT),
    'concealed-ruins': storyKeeperRow('act3.regigigas', REGIGIGAS_FIRST, REGIGIGAS_REVISIT),
    'the-nightmare': storyKeeperRow('act3.cresselia', CRESSELIA_FIRST, CRESSELIA_REVISIT),
    'dark-crater': storyKeeperRow('act3.darkrai', DARKRAI_FIRST, DARKRAI_REVISIT),
    'hidden-land': storyKeeperRow('act3.arceus', ARCEUS_FIRST, ARCEUS_REVISIT),
    'sky-peak-summit': storyKeeperRow('act3.shaymin', SHAYMIN_FIRST, SHAYMIN_REVISIT),
    // The dragon pick (A3-7b): the first door taken plays its scene; the
    // other's beat is excluded from then on (`excludes`), so it is free play.
    'wyvern-hill': storyKeeperRow('act3.reshiram', RESHIRAM_FIRST, RESHIRAM_REVISIT),
    'far-amp-plains': storyKeeperRow('act3.zekrom', ZEKROM_FIRST, ZEKROM_REVISIT),
    'vast-ice-mountain': storyKeeperRow('act3.kyurem', KYUREM_FIRST, KYUREM_REVISIT),
    // ─── Act 4 (doc 71), Movements 1 to 3: each a story descent (`story-descents.config.ts`) ───
    'apple-woods': storyKeeperRow('act4.calyrex', CALYREX_FIRST, CALYREX_REVISIT),
    'tiny-meadow': storyKeeperRow('act4.enamorus', ENAMORUS_FIRST, ENAMORUS_REVISIT),
    'rock-path': storyKeeperRow('act4.okidogi', OKIDOGI_FIRST, OKIDOGI_REVISIT),
    'side-path': storyKeeperRow('act4.munkidori', MUNKIDORI_FIRST, MUNKIDORI_REVISIT),
    'forest-path': storyKeeperRow('act4.fezandipiti', FEZANDIPITI_FIRST, FEZANDIPITI_REVISIT),
    'uproar-forest': storyKeeperRow('act4.ogerpon', OGERPON_FIRST, OGERPON_REVISIT),
    'crystal-cave-depths': storyKeeperRow('act4.terapagos', TERAPAGOS_FIRST, TERAPAGOS_REVISIT),
    // The finale (A4-5c, A4-5d): Phase 1 together, then the unbinding and the
    // farewell per client, recorded after Pecharunt's own beat.
    'silent-chasm': storyKeeperRow('act4.pecharunt', PECHARUNT_FIRST, PECHARUNT_REVISIT, PECHARUNT_ALSO_PLAYS),
    // Chime under the waystation bell (A3-3d): a story run, as the chase is.
    [SKYREACH_BELL_ID]: keeperRow(CHIME_BELL, CHIME_BELL),
};

/** The beat a story Keeper row waits for (`BossEncounter.story`), if the dungeon has one. */
export function bossStoryBeatOf(dungeonId: string): string | null {
    return BOSS_ENCOUNTERS[dungeonId]?.story?.beat ?? null;
}

/** The beats a dungeon's story scene plays besides its own (`BossEncounter.story.alsoPlays`). */
export function bossStoryAlsoPlays(dungeonId: string): readonly string[] {
    return BOSS_ENCOUNTERS[dungeonId]?.story?.alsoPlays ?? [];
}

/** A dungeon's encounter pair — the template both ways when it has no row. */
export function bossEncounter(dungeonId: string): BossEncounter {
    return BOSS_ENCOUNTERS[dungeonId] ?? DEFAULT_ENCOUNTER;
}

/**
 * The scene a boss floor plays. `storyGuardian` is false for a raid (which
 * wears its source dungeon's id to borrow the tileset, but is not that
 * dungeon's story guardian) and for the pit: both always get the template.
 */
export function bossEncounterScript(
    dungeonId: string,
    visit: BossVisit,
    opts: {
        storyGuardian: boolean;
        storyState?: EncounterMemory;
        /** The beat the director handed this boss floor, if any. */
        storyBeat?: string | null;
        /** Has the row's story beat (`BossEncounter.story.beat`) played? */
        storyMet?: boolean;
    },
): BossEncounterScript {
    if (!opts.storyGuardian) return GUARDIAN_TEMPLATE_SHORT;
    const encounter = bossEncounter(dungeonId);
    if (encounter.story) {
        if (opts.storyBeat === encounter.story.beat) return keeper(encounter.story.first, opts.storyState);
        if (opts.storyMet) return keeper(encounter.story.revisit, opts.storyState);
    }
    if (visit === 'first' && opts.storyState && encounter.firstWithStory) {
        return encounter.firstWithStory(opts.storyState);
    }
    if (visit === 'revisit' && opts.storyState && encounter.revisitWithStory) {
        return encounter.revisitWithStory(opts.storyState);
    }
    return encounter[visit];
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
