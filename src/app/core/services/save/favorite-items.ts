import { SAVE_LIMITS } from '@singularity/pmd-contracts';
import type { PmdProfile } from '../database/database.service';
import { joinSettingsIds, settingsIdsOf, withSettingsId } from './settings-id-list';

/**
 * The items starred in storage (owner 2026-12-26): first in both of
 * the storage dialog's lists, and left out of everything that throws away or
 * sells several copies at once: the make-room panel's Throw away and the
 * Kecleon counters' How many and Sell all, and a new one must read this list
 * too. Selling one by hand is not affected.
 * Storing the whole bag leaves them in it too, unless the player says
 * otherwise (`KEEP_FAVORITES_SETTING`).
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

/**
 * Whether "Deposit whole bag" leaves the starred items in the bag (owner
 * 2026-12-29): the switch in the storage window, in the same synced settings
 * bag. On unless the player turned it off, so only "off" is ever written.
 */
export const KEEP_FAVORITES_SETTING = 'keepFavoritesInBag';

/** Do the starred items stay in the bag when the whole bag is stored? */
export function keepsFavorites(profile: Pick<PmdProfile, 'settings'> | null): boolean {
    return profile?.settings?.[KEEP_FAVORITES_SETTING] !== false;
}

/** The settings bag with the switch as asked, or null when it already is. */
export function withKeepFavorites(
    profile: Pick<PmdProfile, 'settings'>,
    keep: boolean,
): NonNullable<PmdProfile['settings']> | null {
    if (keepsFavorites(profile) === keep) return null;
    const { [KEEP_FAVORITES_SETTING]: _former, ...rest } = profile.settings ?? {};
    return keep ? rest : { ...rest, [KEEP_FAVORITES_SETTING]: false };
}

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
