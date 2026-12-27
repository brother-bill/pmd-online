/**
 * Why the team goes to each Act 1 dungeon, and what the town hears once it
 * has been (owner playtest 2026-11-29: "I am confused why we are just
 * jumping from one legendary pokemon dungeon to the next. i wish there was
 * more going on in the world to point us in the directions we are going").
 *
 * One row per dungeon of Act 1's place (doc 15, dungeons 1 to 10), in the
 * order the guild sends a team. Each row has two lines:
 * - `why`: who asked and what is wrong there, before the team sets out. The
 *   Set Out gate's detail pane shows it while the dungeon is not cleared
 *   (`set_out.detail.why`), and Ampharos says it at the guild desk while it
 *   is the guild's lead (`act1DeskNews`).
 * - `after`: what changed in town once it is cleared. The gate shows it from
 *   then on (`set_out.detail.after`), and the desk says it before the next
 *   lead.
 *
 * Read in order, the rows are one investigation (owner note on the ticket:
 * the story as a mystery the heroes investigate): each `why` asks the
 * question the team goes out to answer, and each `after` is the clue it
 * brings home, which the next `why` follows, until Lugia names the gray.
 *
 * Every line ties to the thread the act already has: places going quiet
 * (Team Alakazam's "silence spreads", A1-3), the Keepers keeping their
 * places alone, and the gray the act only names at the sea. So no line
 * before Surrounded Sea's `after` says "graypatch": Lugia says it first
 * (owner #5072 R45). Lines are spoken by Ampharos at the desk and read off
 * the gate, so each is written to work in both: the guild's news, in plain
 * words. Team Alakazam's notes are quoted in Alakazam's own haiku (R33).
 *
 * Keys are literal (`i18n-keys.spec.ts` reads them as written); English only
 * until a translation pass, like every new Act 1 line since 2026-11.
 */

export interface Act1Lead {
    readonly dungeonId: string;
    /**
     * The dungeon whose clear brings the story here, null for the first.
     * Nothing on the board names a place before that (`notice-reach.ts`; the
     * side quests' own `dungeonCleared` gates say the same). The road runs
     * down the list to Lugia; the three beasts are a side road off Mt. Blaze,
     * one after another, as Growlithe's jobs send a team to them.
     */
    readonly follows: string | null;
    readonly why: string;
    readonly after: string;
}

/** Tiny Woods is the tutorial's forest; the guild opens only after it, so the desk never leads there. */
export const ACT1_TINY_WOODS_LEAD: Act1Lead = {
    dungeonId: 'tiny-woods',
    follows: null,
    why: 'story.act1.lead.tiny-woods.why',
    after: 'story.act1.lead.tiny-woods.after',
};

/** The guild's leads after the induction, in the order the desk gives them. */
export const ACT1_DESK_LEADS: readonly Act1Lead[] = [
    { dungeonId: 'frosty-forest', follows: 'tiny-woods', why: 'story.act1.lead.frosty-forest.why', after: 'story.act1.lead.frosty-forest.after' },
    { dungeonId: 'mt-thunder', follows: 'frosty-forest', why: 'story.act1.lead.mt-thunder.why', after: 'story.act1.lead.mt-thunder.after' },
    { dungeonId: 'mt-blaze', follows: 'mt-thunder', why: 'story.act1.lead.mt-blaze.why', after: 'story.act1.lead.mt-blaze.after' },
    { dungeonId: 'western-cave', follows: 'mt-blaze', why: 'story.act1.lead.western-cave.why', after: 'story.act1.lead.western-cave.after' },
    { dungeonId: 'buried-relic', follows: 'western-cave', why: 'story.act1.lead.buried-relic.why', after: 'story.act1.lead.buried-relic.after' },
    { dungeonId: 'lightning-field', follows: 'mt-blaze', why: 'story.act1.lead.lightning-field.why', after: 'story.act1.lead.lightning-field.after' },
    { dungeonId: 'deep-dark-crater', follows: 'lightning-field', why: 'story.act1.lead.deep-dark-crater.why', after: 'story.act1.lead.deep-dark-crater.after' },
    { dungeonId: 'northwind-field', follows: 'deep-dark-crater', why: 'story.act1.lead.northwind-field.why', after: 'story.act1.lead.northwind-field.after' },
    { dungeonId: 'surrounded-sea', follows: 'buried-relic', why: 'story.act1.lead.surrounded-sea.why', after: 'story.act1.lead.surrounded-sea.after' },
];

/** Every Act 1 dungeon's row, Tiny Woods first. */
export const ACT1_LEADS: readonly Act1Lead[] = [ACT1_TINY_WOODS_LEAD, ...ACT1_DESK_LEADS];

/** The dungeon whose clear ends Act 1 (Lugia, A1-9): after it the desk has no Act 1 lead. */
export const ACT1_FINALE = 'surrounded-sea';

/** A dungeon's row, or undefined outside Act 1. */
export function act1Lead(dungeonId: string): Act1Lead | undefined {
    return ACT1_LEADS.find(lead => lead.dungeonId === dungeonId);
}

/**
 * The line the Set Out gate shows for a dungeon: why to go while it is not
 * cleared, what changed once it is. Null outside Act 1.
 */
export function act1GateLine(dungeonId: string, cleared: boolean): { kind: 'why' | 'after'; key: string } | null {
    const lead = act1Lead(dungeonId);
    if (!lead) return null;
    return cleared ? { kind: 'after', key: lead.after } : { kind: 'why', key: lead.why };
}

/**
 * What Ampharos tells the team at the guild desk: the town's news from the
 * last place on the list they cleared, then the next place the guild needs
 * a team, and why. The lead is the first desk lead not cleared, so a team
 * that went out of order is still sent somewhere true. The news is the
 * `after` of the cleared row just before that lead (Tiny Woods' before the
 * first). Once the sea is cleared, Act 1 is over and the desk has neither:
 * the beasts the team skipped are side trips, and the gate still says why.
 */
export function act1DeskNews(isCleared: (dungeonId: string) => boolean): { news: string | null; lead: string | null } {
    if (isCleared(ACT1_FINALE)) return { news: null, lead: null };
    const index = ACT1_DESK_LEADS.findIndex(lead => !isCleared(lead.dungeonId));
    if (index < 0) return { news: null, lead: null };
    const before = index === 0 ? ACT1_TINY_WOODS_LEAD : ACT1_DESK_LEADS[index - 1];
    return {
        news: isCleared(before.dungeonId) ? before.after : null,
        lead: ACT1_DESK_LEADS[index].why,
    };
}
