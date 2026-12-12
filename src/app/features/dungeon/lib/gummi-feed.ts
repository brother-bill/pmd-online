import { MAX_IQ, clampIq, getPMDSpecies, iqGroupFor, unlockedIqSkills } from '../../../shared/lib/pokemon-data';

/**
 * Feeding Gummis by the handful (owner, 2026-12-06: a player wrote that
 * "having to eat hundreds of gummies… just takes too long"). Pure: the
 * count a feed stops at, the IQ it ends on, and the IQ skills it unlocks,
 * so the town's item use and Spinda's Café juice bar share one rule and one
 * summary line.
 *
 * A Gummi's gain for a Pokémon is the same every time (its type match, or
 * a flat amount: `SaveService.gummiGainFor`), so a feed of `n` is `n`
 * gains, clamped to `MAX_IQ` as each single Gummi always was.
 */

/**
 * How many Gummis of this gain still raise this IQ: enough to reach the
 * cap, and never fewer than one. One at the cap, because a single Gummi is
 * never refused at any IQ (a dungeon lets a Pokémon eat one at the cap,
 * and town follows it); a feed of more stops there rather than spending
 * copies that change nothing. Zero when the Gummi gives nothing at all.
 */
export function gummisWorthEating(iq: number, gainEach: number): number {
    if (gainEach <= 0) return 0;
    return Math.max(1, Math.ceil((MAX_IQ - iq) / gainEach));
}

/** What a feed of up to `asked` Gummis does: how many are eaten, and the IQ after. */
export interface GummiFeedPlan {
    eaten: number;
    iqBefore: number;
    iqAfter: number;
}

/** The feed `asked` Gummis of `gainEach` come to, from `iq`. */
export function planGummiFeed(iq: number, gainEach: number, asked: number): GummiFeedPlan {
    const eaten = Math.min(Math.max(0, Math.floor(asked)), gummisWorthEating(iq, gainEach));
    return { eaten, iqBefore: iq, iqAfter: clampIq(iq + gainEach * eaten) };
}

/**
 * The IQ skills a Pokémon unlocks going from `before` to `after` IQ, by
 * name, in the order the skill table lists them. Its IQ group is the one
 * a dungeon gives it (`iqGroupFor` over its dex number and egg groups).
 */
export function iqSkillsLearned(
    member: { dexNo: number; species: string },
    before: number,
    after: number,
): string[] {
    if (after <= before) return [];
    const group = iqGroupFor(member.dexNo, getPMDSpecies(member.species)?.eggGroups ?? []);
    const had = new Set(unlockedIqSkills(before, group).map(skill => skill.name));
    return unlockedIqSkills(after, group)
        .map(skill => skill.name)
        .filter(name => !had.has(name));
}
