import { BALANCE } from '../../../../shared/config/balance.config';
import {
    beltEmoteIds,
    emoteIdForPrize,
    getEmoteDef,
    ledgerEmoteIds,
    starterEmoteIds,
    storyEmoteIds,
} from '../../../../shared/config/emotes/emote-registry';

/**
 * The emote wheel's slot model and the ownership union (doc 23 §11.2/§11.4).
 *
 * Pure, and deliberately so: this is the half with rules worth testing —
 * what an unowned id may do, what a stale stored id does, what happens when
 * an emote is assigned to a slot it is already in — and the component
 * around it should be nothing but arrows and focus.
 */

/** A slot holds an emote id, or nothing. Length is always `EMOTE_SLOT_COUNT`. */
export type EmoteSlots = readonly (string | null)[];

/** Slot count, from BALANCE (doc 23 §11.2 — eight, and why). */
export const EMOTE_SLOT_COUNT = BALANCE.emoteWheelSlots;

/** An all-empty wheel — the shape everything else normalises to. */
export function emptySlots(): EmoteSlots {
    return Array.from({ length: EMOTE_SLOT_COUNT }, () => null);
}

/**
 * Bring any stored/partial slot list to exactly `EMOTE_SLOT_COUNT` entries,
 * dropping ids this build does not know and ids the player does not own.
 *
 * The stale-id case is real and not defensive: an emote can leave the
 * registry between builds, and a save written by the older one names it. It
 * is dropped rather than rendered, for the same reason the wire drops an
 * unknown id — a slot that cannot be played is worse than an empty one,
 * because the empty one says so.
 *
 * `owned` is checked here too, so a save edited by hand cannot put a
 * 600-Poké animation on the wheel. The wire's own check is independent of
 * this one; neither is load-bearing alone.
 */
export function normaliseSlots(
    stored: readonly (string | null)[],
    owned: ReadonlySet<string>,
): EmoteSlots {
    const seen = new Set<string>();
    const out: (string | null)[] = [];
    for (let i = 0; i < EMOTE_SLOT_COUNT; i++) {
        const id = stored[i] ?? null;
        // Duplicates are dropped rather than kept: two spokes that do the
        // same thing waste a slot the player could have filled.
        if (!id || !getEmoteDef(id) || !owned.has(id) || seen.has(id)) {
            out.push(null);
            continue;
        }
        seen.add(id);
        out.push(id);
    }
    return out;
}

/**
 * Put `emoteId` in `index`. An id already on the wheel MOVES rather than
 * being cloned — putting Happy on slot 5 when it is in slot 2 should leave
 * one Happy, which is what a player means by the gesture.
 *
 * Returns the slots unchanged when the id is unowned or unknown, so a
 * caller that ignores the result still cannot corrupt the wheel.
 */
export function assignSlot(
    slots: EmoteSlots,
    index: number,
    emoteId: string | null,
    owned: ReadonlySet<string>,
): EmoteSlots {
    if (index < 0 || index >= EMOTE_SLOT_COUNT) return slots;
    if (emoteId !== null && (!getEmoteDef(emoteId) || !owned.has(emoteId))) return slots;
    const next = slots.map(id => (emoteId !== null && id === emoteId ? null : id));
    next[index] = emoteId;
    return next;
}

/** `emoteSlots` is a comma-joined string in profile.settings. */
export function serialiseSlots(slots: EmoteSlots): string {
    // Empty slots travel as empty fields, so slot 5 stays slot 5.
    return slots.map(id => id ?? '').join(',');
}

/** ...and back. Never throws: a malformed string reads as the default wheel. */
export function parseSlots(stored: unknown, owned: ReadonlySet<string>): EmoteSlots {
    if (typeof stored !== 'string' || stored.length === 0) {
        return defaultSlots(owned);
    }
    return normaliseSlots(
        stored.split(',').map(part => (part.trim() ? part.trim() : null)),
        owned,
    );
}

/**
 * The wheel a player gets before they have arranged one: their owned
 * emotes in registry order, starters first.
 *
 * A wheel that starts EMPTY is a feature nobody finds — the six free
 * starters exist so the first press of `V` shows something to release on,
 * and the arranging panel is then an improvement rather than a prerequisite.
 */
export function defaultSlots(owned: ReadonlySet<string>): EmoteSlots {
    const starters = starterEmoteIds().filter(id => owned.has(id));
    const rest = [...owned].filter(id => !starters.includes(id)).sort();
    const fill = [...starters, ...rest].slice(0, EMOTE_SLOT_COUNT);
    return Array.from({ length: EMOTE_SLOT_COUNT }, (_, i) => fill[i] ?? null);
}

/** Records the ownership union reads. All already on disk (doc 23 §11.4). */
export interface EmoteOwnershipSources {
    /** `profile.settings.emotesOwned` — what was bought at the Wares counter. */
    readonly purchased: readonly string[];
    /** `pmdTownRecords.dojo.belts`. */
    readonly belts: readonly string[];
    /** Prize ids held in the fishing record (`prizesOwned`). */
    readonly fishingPrizes: readonly string[];
    /** `pmdTownRecords.garden.wild` — species whose Ledger row completed. */
    readonly ledgerSpecies: readonly string[];
    /**
     * Story beats this save has played, of those a `story` row names
     * (`storyEmoteBeats`, read through `PLAYED_BEATS`). Absent: none.
     */
    readonly storyBeats?: readonly string[];
}

/**
 * Everything this save owns.
 *
 * DERIVED, then unioned with the stored purchases — `ChatService.refreshUnlocks`'s
 * shape, for its reasons: every input is a fact already on disk, so the
 * result is idempotent, survives a reload, and cannot be missed by an award
 * site that forgot to call a grant. Nothing new is recorded anywhere, which
 * is the "do not invent a fifth economy" line in the ask.
 *
 * Unknown ids (a purchase of an emote a later build removed) are dropped
 * rather than carried, so the set is always playable.
 */
export function deriveOwnedEmotes(sources: EmoteOwnershipSources): Set<string> {
    const owned = new Set<string>(starterEmoteIds());
    for (const id of sources.purchased) owned.add(id);
    for (const id of beltEmoteIds(sources.belts)) owned.add(id);
    for (const prizeId of sources.fishingPrizes) {
        const id = emoteIdForPrize(prizeId);
        if (id) owned.add(id);
    }
    for (const id of ledgerEmoteIds(sources.ledgerSpecies)) owned.add(id);
    for (const id of storyEmoteIds(sources.storyBeats ?? [])) owned.add(id);
    for (const id of [...owned]) {
        if (!getEmoteDef(id)) owned.delete(id);
    }
    return owned;
}
