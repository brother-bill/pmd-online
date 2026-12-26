import { ACCESSORIES, cardBadgeFor, isEarnedAccessory } from '../../../shared/config/accessories.config';

/**
 * The earned half of the wardrobe (doc 45 §16.7, settling doc 42 §10.3):
 * which reward pieces this player owns. Game-wide on `PmdTownRecords.wardrobe`
 * rather than inside the café's record, because the next facility to give a
 * hat should not have to read the café's save.
 *
 * Free pieces are never listed — they are in every wardrobe — so the set
 * only ever grows by a grant, and nothing a player wears today can be taken
 * away by a later rule.
 */
export interface PmdWardrobeRecord {
    /** This record's own version. */
    v: 1;
    /** Earned accessory ids, in the order they were granted. */
    owned: string[];
}

/**
 * What the save may own: every earned piece but the ones the player card
 * owns (`cardBadgeFor`), so the save can neither be granted one nor claim it.
 */
const EARNED_IDS = new Set(ACCESSORIES.filter(def => isEarnedAccessory(def) && !cardBadgeFor(def)).map(def => def.id));

export function emptyWardrobeRecord(): PmdWardrobeRecord {
    return { v: 1, owned: [] };
}

/**
 * The record as stored, read defensively: `townRecords` is `z.unknown()` in
 * the save contract. An id the catalogue no longer knows, never marked
 * earned, or gives to the player card is dropped rather than trusted.
 */
export function wardrobeRecordOf(raw: unknown): PmdWardrobeRecord {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return emptyWardrobeRecord();
    const owned = (raw as Record<string, unknown>)['owned'];
    if (!Array.isArray(owned)) return emptyWardrobeRecord();
    const ids = owned.filter((id): id is string => typeof id === 'string' && EARNED_IDS.has(id));
    return { v: 1, owned: [...new Set(ids)] };
}

/** The record with `ids` owned — the same object when every one already was (a no-op write). */
export function grantWardrobe(record: PmdWardrobeRecord, ids: readonly string[]): PmdWardrobeRecord {
    const fresh = ids.filter(id => EARNED_IDS.has(id) && !record.owned.includes(id));
    if (!fresh.length) return record;
    return { v: 1, owned: [...record.owned, ...new Set(fresh)] };
}
