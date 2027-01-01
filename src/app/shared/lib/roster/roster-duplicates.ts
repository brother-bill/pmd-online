import type {
    PmdProfile,
    PmdRosterEntry,
    RosterOrigin,
} from '../../../core/services/database/database.service';
import { fusedWithWhom, fusionLinks } from '../pokemon-data/fusions';

/**
 * Duplicate Pokémon (#7371, owner 2026-12-21): what counts as the same
 * Pokémon twice, which copy of a group stays, and which copies a mass select
 * may mark. Pure and Angular-free, like `roster-query.ts`, which owns the
 * filter and the order and reads the groups from here.
 *
 * Every function that forms groups wants the WHOLE roster, party included:
 * handed a filtered list it would miss the copy that is out of view, and
 * could offer the last visible one as a spare.
 */

/** The story cast's roster ids; a `PmdProfile` is one. */
export type CastAnchors = Pick<PmdProfile, 'heroRosterId' | 'partnerRosterId'>;

/** Why a Pokémon can never be marked for a mass action. */
export type PermanentReason = 'hero' | 'partner' | 'leader' | 'starter';

/**
 * `SaveService.completeQuiz` and `recruitPartner` file these. Quiz retakes
 * are unlimited, so a save can hold many starters that are not the hero.
 */
const STARTER_ORIGINS: ReadonlySet<RosterOrigin> = new Set<RosterOrigin>(['quiz', 'partner']);

/** Left out of a mass select, though the player can still mark one by one. */
const HAND_PICKED_ORIGINS: ReadonlySet<RosterOrigin> = new Set<RosterOrigin>(['raid', 'gift']);

/**
 * Two entries with the same key are copies of one another: same species, same
 * coat, same arrived form (an Unown B is not a spare Unown A). Nothing else
 * splits a group, a Spinda's spots included.
 */
export function duplicateKey(entry: PmdRosterEntry): string {
    return [entry.species, entry.shiny === true ? 'shiny' : '', entry.arrivedAs?.id ?? ''].join('|');
}

/** How many copies each `duplicateKey` has in the roster. */
export function countCopies(roster: readonly PmdRosterEntry[]): Map<string, number> {
    const counts = new Map<string, number>();
    for (const entry of roster) {
        const key = duplicateKey(entry);
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
}

/** Why this Pokémon is never selectable, or null when it is. */
export function permanentReason(
    entry: PmdRosterEntry,
    anchors: CastAnchors,
): PermanentReason | null {
    if (entry.id === anchors.heroRosterId) return 'hero';
    if (entry.id === anchors.partnerRosterId) return 'partner';
    if (entry.partySlot === 0) return 'leader';
    if (entry.origin && STARTER_ORIGINS.has(entry.origin)) return 'starter';
    return null;
}

/**
 * The order copies of one Pokémon are kept in, the keeper first. Total (it
 * ends on the id), so the keeper never depends on the order the rows came in.
 */
function keeperComparator(
    anchors: CastAnchors,
): (a: PmdRosterEntry, b: PmdRosterEntry) => number {
    const first = (holds: (e: PmdRosterEntry) => boolean) =>
        (a: PmdRosterEntry, b: PmdRosterEntry) => Number(holds(b)) - Number(holds(a));
    const inParty = first(e => e.partySlot >= 0);
    const starred = first(e => e.favorite === true);
    const permanent = first(e => permanentReason(e, anchors) !== null);
    const registered = first(e => e.registered === true);
    return (a, b) =>
        inParty(a, b) ||
        starred(a, b) ||
        permanent(a, b) ||
        registered(a, b) ||
        b.level - a.level ||
        b.xp - a.xp ||
        a.recruitedAt.localeCompare(b.recruitedAt) ||
        a.id.localeCompare(b.id);
}

/** The one copy of each `duplicateKey` that stays, by key. */
export function duplicateKeepers(
    roster: readonly PmdRosterEntry[],
    anchors: CastAnchors,
): Map<string, PmdRosterEntry> {
    const compare = keeperComparator(anchors);
    const keepers = new Map<string, PmdRosterEntry>();
    for (const entry of roster) {
        const key = duplicateKey(entry);
        const held = keepers.get(key);
        if (!held || compare(entry, held) < 0) keepers.set(key, entry);
    }
    return keepers;
}

/**
 * What a mass select may mark, in roster order: every copy but its group's
 * keeper, less anyone permanent, starred or in the party, less raid prizes
 * and gifts, and less both Pokémon of a fusion (doc 113 §3), which cannot
 * leave. Being fused never changes who the keeper is. A Pokémon with no copy is its own keeper, so at least one
 * of every Pokémon is always left.
 */
export function spareDuplicates(
    roster: readonly PmdRosterEntry[],
    anchors: CastAnchors,
): PmdRosterEntry[] {
    const keepers = duplicateKeepers(roster, anchors);
    const fusions = fusionLinks(roster);
    return roster.filter(
        entry =>
            !fusedWithWhom(fusions, entry.id) &&
            keepers.get(duplicateKey(entry))?.id !== entry.id &&
            permanentReason(entry, anchors) === null &&
            entry.favorite !== true &&
            entry.partySlot < 0 &&
            !(entry.origin && HAND_PICKED_ORIGINS.has(entry.origin)),
    );
}
