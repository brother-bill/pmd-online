import { isFriendAreaSlug } from './camps.config';
import type { FriendAreaSlug } from './camps.config';
import { friendAreaFor } from '../../config/zones/friend-area';
import { pmdGenerations } from '../pokemon-data/pmd-generations';
import { newestRecruitFirst } from '../roster/recruit-order';

/**
 * Who has a home (doc 65). Pure: no storage, no Angular, no Phaser — the save
 * service, the camps service, the Register and the camp scene all ask here.
 *
 * ## Where ownership lives, and why there
 *
 * An owned camp is a story flag, `camp.owned.<slug>`, on the PROFILE. Three
 * reasons, in order of weight:
 *
 * 1. **The purchase is one document write.** The price comes out of
 *    `profile.money`; the camp goes onto `profile.storyFlags`. RxDB has no
 *    cross-document transaction (the reason `deedPurchase` exists), so a
 *    camp kept anywhere else would be a debit and a grant in two documents,
 *    and a tab closed between them would lose the money or give the camp
 *    away. Here both halves land or neither does.
 * 2. **It survives the cloud save.** `PmdProfileSchema.storyFlags` is a
 *    `record<string, boolean>` in pmd-contracts, so a new key round-trips
 *    with no api-time deploy and no contracts change; a new profile field
 *    would be stripped by the server's `z.object`.
 * 3. **No RxDB version bump.** `storyFlags` is a free-form object, so no
 *    stored schema hash moves and no returning save runs a migration step.
 *
 * ## Who is housed
 *
 * A Pokémon is housed when its habitat (`friendAreaFor`, the Rescue Team
 * table) is owned — or when it is one of the two story anchors, the hero and
 * the Partner. They live at the base itself, so they never need a camp to
 * adventure (the owner: "some starter camp is free … so the starters always
 * have a home"), and their own habitats are granted for free besides so the
 * camp they belong to is visitable from day one.
 *
 * Only JOINING is gated. A Pokémon already in the party stays there — an
 * evolution that moves a family to another habitat never benches a teammate
 * mid-adventure.
 */

export const CAMP_OWNED_PREFIX = 'camp.owned.';
export const CAMP_ASKED_PREFIX = 'camp.asked.';
/**
 * Set once, by the first ledger pass on a save (`planCampLedger`): the
 * grandfathering below has run and never runs again.
 */
export const CAMP_LEDGER_FLAG = 'camp.ledger';

export function campOwnedFlag(slug: FriendAreaSlug): string {
    return `${CAMP_OWNED_PREFIX}${slug}`;
}

/** "This recruit has already asked for its home" — so it asks once, ever. */
export function campAskedFlag(rosterId: string): string {
    return `${CAMP_ASKED_PREFIX}${rosterId}`;
}

/** Every owned camp in a story-flag map, unknown slugs dropped. */
export function ownedCamps(flags: Readonly<Record<string, boolean>> | undefined): Set<FriendAreaSlug> {
    const owned = new Set<FriendAreaSlug>();
    for (const [key, value] of Object.entries(flags ?? {})) {
        if (!value || !key.startsWith(CAMP_OWNED_PREFIX)) continue;
        const slug = key.slice(CAMP_OWNED_PREFIX.length);
        if (isFriendAreaSlug(slug)) owned.add(slug);
    }
    return owned;
}

/** The camp a species lives in. Every species has one (`friendAreaFor` falls back by type). */
export function habitatOf(species: string): FriendAreaSlug {
    const slug = friendAreaFor(species);
    // `friendAreaFor` only ever answers with a Rescue Team friend area, and
    // camps.config prices every one of them; `camps.config.spec.ts` holds the
    // two tables together. The fallback is for a corrupted species string.
    return isFriendAreaSlug(slug) ? slug : 'energetic-forest';
}

/**
 * Does this resident swim in `camp`'s water (doc 65 §5)? A Water type does,
 * and so does anything native to the camp (Waterfall Lake's own Gyarados,
 * Feebas and Milotic), wherever its typing puts it. Only a camp whose map
 * marks "Camp water" offers it any.
 */
export function campSwims(species: string, camp: FriendAreaSlug): boolean {
    const types: readonly string[] = pmdGenerations.get(9).species.get(species)?.types ?? [];
    return types.includes('Water') || habitatOf(species) === camp;
}

/** The parts of a roster entry this module reads. */
export interface HousingEntry {
    readonly id: string;
    readonly species: string;
    readonly partySlot: number;
    /** How it joined; a quiz starter or the Partner is always housed. */
    readonly origin?: string;
}

/** The parts of a profile this module reads. */
export interface HousingProfile {
    readonly heroRosterId?: string | null;
    readonly partnerRosterId?: string | null;
    readonly storyFlags?: Readonly<Record<string, boolean>>;
}

export interface HousingContext {
    readonly owned: ReadonlySet<FriendAreaSlug>;
    /** The hero and the Partner (doc 13 §13). */
    readonly anchors: ReadonlySet<string>;
}

export function housingContext(profile: HousingProfile): HousingContext {
    return {
        owned: ownedCamps(profile.storyFlags),
        anchors: new Set([profile.heroRosterId, profile.partnerRosterId].filter((id): id is string => !!id)),
    };
}

export interface Housing {
    readonly habitat: FriendAreaSlug;
    readonly housed: boolean;
    /** Housed because it is a starter (the hero, a quiz retake, the Partner), whatever is owned. */
    readonly anchor: boolean;
}

export function housingFor(entry: Pick<HousingEntry, 'id' | 'species' | 'origin'>, context: HousingContext): Housing {
    const habitat = habitatOf(entry.species);
    const anchor = context.anchors.has(entry.id) || arrivesHoused(entry.origin);
    return { habitat, anchor, housed: anchor || context.owned.has(habitat) };
}

/**
 * May this Pokémon go from storage into the party? Members already in the
 * party are never asked (see the header).
 */
export function mayJoinParty(entry: HousingEntry, context: HousingContext): boolean {
    return entry.partySlot >= 0 || housingFor(entry, context).housed;
}

/**
 * Origins that are always housed: the quiz starter (the hero, and every quiz
 * retake's new body) and the Partner. They are the starters, and the owner's
 * rule is that the starters always have a home. Read by origin as well as by
 * the profile's anchor ids because `addToRoster` writes the entry before the
 * profile names it.
 */
export function arrivesHoused(origin: string | undefined): boolean {
    return origin === 'quiz' || origin === 'partner';
}

/** The writes one ledger pass makes; empty when there is nothing to do. */
export interface CampLedgerPlan {
    /** Camps to mark owned. */
    readonly grant: readonly FriendAreaSlug[];
    /** Recruits to mark as having asked (so they never ask). */
    readonly quiet: readonly string[];
    /** Stamp `CAMP_LEDGER_FLAG` (the first pass on this save). */
    readonly stamp: boolean;
}

/**
 * The ledger pass (doc 65 §4): what a save needs so that nobody who could
 * adventure yesterday is benched today, and the starters always have a home.
 *
 * Every pass grants the starters' own habitats (the hero, the Partner, any
 * quiz retake), so an evolution into a new habitat still has a camp to visit.
 *
 * The FIRST pass on a save — every save that existed before camps, and a new
 * save on its first hub entry — also grandfathers the party: each member's
 * habitat is granted, so an existing player's team is exactly as playable as
 * it was. Everyone it leaves homeless (the storage box of an older save) is
 * marked as having asked already: a save with 200 resting Pokémon must not
 * open to 200 pleas. They are still listed as needing a home in the
 * Register and at Sudowoodo's; they just do not interrupt.
 *
 * A save with no roster yet (before the quiz) is left alone and unstamped,
 * so its first real pass sees the starters.
 */
export function planCampLedger(roster: readonly HousingEntry[], profile: HousingProfile): CampLedgerPlan {
    const flags = profile.storyFlags ?? {};
    const owned = ownedCamps(flags);
    if (roster.length === 0) return { grant: [], quiet: [], stamp: false };
    const first = !flags[CAMP_LEDGER_FLAG];
    const anchors = new Set([profile.heroRosterId, profile.partnerRosterId].filter((id): id is string => !!id));
    const grant = new Set<FriendAreaSlug>();
    for (const entry of roster) {
        const starter = anchors.has(entry.id) || arrivesHoused(entry.origin);
        if (starter || (first && entry.partySlot >= 0)) grant.add(habitatOf(entry.species));
    }
    for (const slug of owned) grant.delete(slug);
    const quiet: string[] = [];
    if (first) {
        const after = { owned: new Set([...owned, ...grant]), anchors };
        for (const entry of roster) {
            if (!housingFor(entry, after).housed && !flags[campAskedFlag(entry.id)]) quiet.push(entry.id);
        }
    }
    return { grant: [...grant], quiet, stamp: first };
}

/** The story-flag patch a plan writes, merged over the current flags. */
export function applyCampLedger(
    flags: Readonly<Record<string, boolean>>,
    plan: CampLedgerPlan,
): Record<string, boolean> | null {
    if (plan.grant.length === 0 && plan.quiet.length === 0 && !plan.stamp) return null;
    const next = { ...flags };
    for (const slug of plan.grant) next[campOwnedFlag(slug)] = true;
    for (const id of plan.quiet) next[campAskedFlag(id)] = true;
    if (plan.stamp) next[CAMP_LEDGER_FLAG] = true;
    return next;
}

/**
 * The homeless recruits who have not asked yet, newest first — the order
 * the plea goes in (the one you just brought home asks first).
 *
 * Only entries that say how they joined: every recruit since doc 28 carries
 * an `origin`, and the ones that do not are older than that ("unfiled",
 * doc 28 §3) — the storage box the first ledger pass already quieted.
 */
export function unaskedHomeless<T extends HousingEntry & { recruitedAt?: string }>(
    roster: readonly T[],
    profile: HousingProfile,
): T[] {
    const context = housingContext(profile);
    const flags = profile.storyFlags ?? {};
    return roster
        .filter(entry => !!entry.origin && !housingFor(entry, context).housed && !flags[campAskedFlag(entry.id)])
        .sort(newestRecruitFirst);
}

/**
 * Who one plea speaks for: the recruit who asks, and every other homeless
 * recruit still waiting to ask for the SAME camp. They all want the one
 * thing, so they are all marked as having asked (Discord 2026-12-08: five
 * Whiscash Pond catches of one species asked for one camp five times, one
 * square entry after another). The Register and the Friend Areas list still
 * name every one of them as waiting.
 */
export function pleaSpeaksFor<T extends HousingEntry & { recruitedAt?: string }>(
    asker: Pick<HousingEntry, 'id' | 'species'>,
    roster: readonly T[],
    profile: HousingProfile,
): string[] {
    const camp = habitatOf(asker.species);
    const others = unaskedHomeless(roster, profile)
        .filter(entry => entry.id !== asker.id && habitatOf(entry.species) === camp)
        .map(entry => entry.id);
    return [asker.id, ...others];
}
