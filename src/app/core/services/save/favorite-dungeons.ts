import type { PmdProfile } from '../database/database.service';
import { settingsIdsOf, withSettingsId } from './settings-id-list';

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

/** The starred dungeon ids, in the order they were starred. */
export function favoriteDungeonsOf(profile: Pick<PmdProfile, 'settings'> | null): ReadonlySet<string> {
    return settingsIdsOf(profile, FAVORITE_DUNGEONS_SETTING);
}

/** The settings bag with `dungeonId` starred or not, or null when it already is as asked. */
export function withFavoriteDungeon(
    profile: Pick<PmdProfile, 'settings'>,
    dungeonId: string,
    favorite: boolean,
): NonNullable<PmdProfile['settings']> | null {
    return withSettingsId(profile, FAVORITE_DUNGEONS_SETTING, dungeonId, favorite);
}
