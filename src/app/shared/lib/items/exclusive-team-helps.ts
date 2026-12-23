/**
 * Which members of a team an exclusive item helps (doc 88 §6, EX-1f): the
 * bag hook's member test, and the list the bag's "Helps:" line names.
 *
 * It is not a second compatibility test. An egg item asks `eggItemHelps`
 * (its binding, then the species test), every other item asks
 * `exclusiveItemHelps`, EX-1b's single test. It lives in its own file
 * because `egg-item-binding.ts` imports `exclusive-item-helps.ts`, so the
 * dispatch over both cannot sit in either without an import cycle.
 *
 * Pure: no Angular, no save.
 */
import { EXCLUSIVE_ITEMS_BY_ID } from '../../config/exclusive-items/exclusive-item-id';
import type { ExclusiveBagEntry } from './exclusive-bag-set';
import { eggItemHelps, type EggItemMember } from './egg-item-binding';
import { exclusiveItemHelps } from './exclusive-item-helps';

/**
 * Whether the exclusive item `item` (a bag id) helps `member`, given the
 * set of the player who owns `member` (`exclusiveBagEntries`), which only
 * an egg item reads. An id that is no source item helps nobody.
 */
export function exclusiveItemHelpsMember(
    item: string,
    member: EggItemMember,
    ownerSet: readonly ExclusiveBagEntry[],
): boolean {
    const row = EXCLUSIVE_ITEMS_BY_ID.get(item);
    if (!row) return false;
    return row.group === 'egg' ? eggItemHelps(item, member, ownerSet) : exclusiveItemHelps(row, member.species);
}

/** The members of `team` the exclusive item `item` helps, in the team's order. */
export function teamHelpedBy<M extends EggItemMember>(
    item: string,
    team: readonly M[],
    ownerSet: readonly ExclusiveBagEntry[],
): M[] {
    return team.filter(member => exclusiveItemHelpsMember(item, member, ownerSet));
}

/** The words of the bag's "works from the bag" marker and "Helps:" line (doc 88 §6). */
export const EXCLUSIVE_BAG_KEYS = {
    /** The marker's word, beside its glyph on the row and appended to the row's name. */
    marker: 'story.bag.exclusive.marker',
    /** "Helps: {{names}}." */
    helps: 'story.bag.exclusive.helps',
    /** Nobody on the team is helped. */
    helpsNobody: 'story.bag.exclusive.helps_nobody',
} as const;

/** The marker's glyph, never shown without its word (WCAG 1.4.1). */
export const EXCLUSIVE_BAG_GLYPH = '🎒';

/**
 * The Info box's first line for an exclusive item: "Helps: Bulbasaur and
 * Oddish." or "Helps nobody on this team." `names` are the helped members'
 * names (a nickname, else the species), joined in the player's language.
 */
export function exclusiveHelpsLine(
    names: readonly string[],
    t: (key: string, params?: Record<string, string>) => string,
    locale: string,
): string {
    if (names.length === 0) return t(EXCLUSIVE_BAG_KEYS.helpsNobody);
    return t(EXCLUSIVE_BAG_KEYS.helps, { names: joinNames(names, locale) });
}

/** Names as one phrase in the player's language ("Bulbasaur and Oddish"). */
export function joinNames(names: readonly string[], locale: string): string {
    try {
        return new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(names);
    } catch {
        return names.join(', ');
    }
}
