import { playArticunoIntro, playArticunoOutro } from '../../core/scenes/dungeon/articuno-encounter';
import { BIDOOF_SAVINGS_CHOICE_ID, playBossIntro, playBossOutro } from '../../core/scenes/dungeon/boss-cutscene';
import type { BossEncounterContext } from '../../core/scenes/dungeon/boss-cutscene';
import { playLugiaIntro, playLugiaOutro } from '../../core/scenes/dungeon/lugia-cutscene';
import { playMewtwoIntro, playMewtwoOutro } from '../../core/scenes/dungeon/mewtwo-cutscene';
import { playMewIntro } from '../../core/scenes/dungeon/mew-encounter';
import { moltresEncounter } from '../../core/scenes/dungeon/moltres-encounter';
import type { EncounterStory } from '../../core/scenes/dungeon/moltres-encounter';
import type { StoryTextResult } from '../components/dialog/story-text-dialog/story-text-dialog.component';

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

/** A dungeon's two scenes. */
export interface BossEncounter {
    first: BossEncounterScript;
    revisit: BossEncounterScript;
    /** Bind per-client choice persistence when the scene supplies it. */
    firstWithStory?: (storyState: EncounterStory) => BossEncounterScript;
}

/**
 * The shared guardian confrontation ("You have come here to destroy me!"
 * … "PREPARE TO PERISH", then the life-savings chest). Every revisit, every
 * raid and the pit play it.
 */
export const GUARDIAN_TEMPLATE: BossEncounterScript = {
    intro: playBossIntro,
    outro: ctx => playBossOutro(ctx),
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
const DEFAULT_ENCOUNTER: BossEncounter = { first: GUARDIAN_TEMPLATE, revisit: GUARDIAN_TEMPLATE };

/**
 * The boss-encounter table, keyed by registry dungeon id. Act 1 (dungeons
 * 1–10) is listed in full so the next scene to land has a row to change:
 * an Act 1 guardian without its own first scene yet plays the template
 * there too, which is what it played before the table existed.
 */
export const BOSS_ENCOUNTERS: Readonly<Record<string, BossEncounter>> = {
    'tiny-woods': { first: BIDOOF_FIRST, revisit: GUARDIAN_TEMPLATE },
    'frosty-forest': { first: { intro: playArticunoIntro, outro: playArticunoOutro }, revisit: GUARDIAN_TEMPLATE },
    'mt-thunder': DEFAULT_ENCOUNTER,
    // Retain the template until DungeonScene supplies its story-state dependency.
    'mt-blaze': { ...DEFAULT_ENCOUNTER, firstWithStory: moltresEncounter },
    'western-cave': { first: MEWTWO_FIRST, revisit: GUARDIAN_TEMPLATE },
    'buried-relic': { first: { intro: playMewIntro, outro: ctx => playBossOutro(ctx) }, revisit: GUARDIAN_TEMPLATE },
    'lightning-field': DEFAULT_ENCOUNTER,
    'deep-dark-crater': DEFAULT_ENCOUNTER,
    'northwind-field': DEFAULT_ENCOUNTER,
    'surrounded-sea': { first: LUGIA_FIRST, revisit: GUARDIAN_TEMPLATE },
};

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
    opts: { storyGuardian: boolean; storyState?: EncounterStory },
): BossEncounterScript {
    if (!opts.storyGuardian) return GUARDIAN_TEMPLATE;
    const encounter = bossEncounter(dungeonId);
    if (visit === 'first' && opts.storyState && encounter.firstWithStory) {
        return encounter.firstWithStory(opts.storyState);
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
