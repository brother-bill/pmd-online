import { SAVE_LIMITS } from '@singularity/pmd-contracts';
import type { PmdProfile } from '../database/database.service';
import { joinSettingsIds, settingsIdsOf, withSettingsId } from './settings-id-list';

/**
 * The items starred in storage (owner 2026-12-26): first in both of
 * the storage dialog's lists, and left out of everything that throws away or
 * sells several copies at once: today the make-room panel's Throw away, and a
 * new one must read this list too. Selling one by hand is not affected.
 *
 * Stored as the starred dungeons are (`./favorite-dungeons.ts`): item ids in
 * one string of the profile's synced settings bag, so no schema version, and
 * absent means nothing is starred. An id this build does not know is kept.
 *
 * Unlike the dungeons, every item at once does not fit one setting's value
 * (2,058 ids are 28,496 characters), so this list has a bound of its own
 * that refuses the next star (`FAVORITE_ITEMS_MAX_LENGTH`).
 */
export const FAVORITE_ITEMS_SETTING = 'favoriteItems';

/**
 * How long the stored string may grow: half of what the cloud save takes for
 * one setting, so the game always refuses first (`save-list-keepers.spec.ts`).
 * About 150 items of the usual id length, and 72 of the longest there are.
 */
export const FAVORITE_ITEMS_MAX_LENGTH = SAVE_LIMITS.settingValueMax / 2;

/** The starred item ids, in the order they were starred. */
export function favoriteItemsOf(profile: Pick<PmdProfile, 'settings'> | null): ReadonlySet<string> {
    return settingsIdsOf(profile, FAVORITE_ITEMS_SETTING);
}

/**
 * The settings bag with `itemId` starred or not; null when it already is as
 * asked, and 'full' when one more star would not fit. Taking a star off is
 * never refused, even from a list a newer build let grow longer.
 */
export function withFavoriteItem(
    profile: Pick<PmdProfile, 'settings'>,
    itemId: string,
    favorite: boolean,
): NonNullable<PmdProfile['settings']> | null | 'full' {
    if (favorite) {
        const ids = favoriteItemsOf(profile);
        if (!ids.has(itemId) && joinSettingsIds([...ids, itemId]).length > FAVORITE_ITEMS_MAX_LENGTH) return 'full';
    }
    return withSettingsId(profile, FAVORITE_ITEMS_SETTING, itemId, favorite);
}

/** The rows with the starred items first, each half in the order it came. */
export function favoritesFirst<T extends { readonly itemId: string }>(
    rows: readonly T[],
    favorites: ReadonlySet<string>,
): T[] {
    if (favorites.size === 0) return [...rows];
    return [
        ...rows.filter(row => favorites.has(row.itemId)),
        ...rows.filter(row => !favorites.has(row.itemId)),
    ];
}
