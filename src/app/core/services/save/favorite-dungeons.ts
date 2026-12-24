import type { PmdProfile } from '../database/database.service';

/**
 * The dungeons starred on Set Out Exploring (owner 2026-12-24): the gate's
 * Favorites tab lists them.
 *
 * Stored as dungeon ids in one string of the profile's synced settings bag,
 * beside the Town look (`./town-look.ts`), so it needs no schema version and
 * travels with the cloud save. Absent means nothing is starred, which is
 * every save from before this. One key for all of them, because settings keys
 * are the save's binding limit; every dungeon's id at once is well inside
 * `SAVE_LIMITS.settingValueMax` (`save-list-keepers.spec.ts`).
 *
 * An id this build does not know (a dungeon from a newer one) is kept, so
 * starring here never drops it.
 */
export const FAVORITE_DUNGEONS_SETTING = 'favoriteDungeons';

/** Never part of a dungeon id (`favorite-dungeons.save.spec.ts`). */
const SEPARATOR = ',';

/** The starred dungeon ids, in the order they were starred. */
export function favoriteDungeonsOf(profile: Pick<PmdProfile, 'settings'> | null): ReadonlySet<string> {
    const value = profile?.settings?.[FAVORITE_DUNGEONS_SETTING];
    return new Set(typeof value === 'string' ? value.split(SEPARATOR).filter(id => id.length > 0) : []);
}

/**
 * The settings bag with `dungeonId` starred or not, or null when it already
 * is as asked. The last star taken off deletes the key, never writes ''.
 */
export function withFavoriteDungeon(
    profile: Pick<PmdProfile, 'settings'>,
    dungeonId: string,
    favorite: boolean,
): NonNullable<PmdProfile['settings']> | null {
    const ids = new Set(favoriteDungeonsOf(profile));
    if (ids.has(dungeonId) === favorite) return null;
    if (favorite) ids.add(dungeonId);
    else ids.delete(dungeonId);
    const { [FAVORITE_DUNGEONS_SETTING]: _former, ...rest } = profile.settings ?? {};
    return ids.size > 0 ? { ...rest, [FAVORITE_DUNGEONS_SETTING]: [...ids].join(SEPARATOR) } : rest;
}
