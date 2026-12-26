import type { PmdProfile } from '../database/database.service';

/**
 * A set of ids kept as one string of the profile's synced settings bag: the
 * starred dungeons (`./favorite-dungeons.ts`) and the starred items
 * (`./favorite-items.ts`). One key for the whole set, because the bag is
 * bounded by its keys, and no schema version, because the bag is open.
 *
 * An id this build does not know (one from a newer build) is kept, so a
 * change made here never drops it.
 */

/** Never part of an id (each list's spec holds its own catalog to that). */
const SEPARATOR = ',';

/** The ids under `key`, in the order they were added; none when the key is absent. */
export function settingsIdsOf(profile: Pick<PmdProfile, 'settings'> | null, key: string): ReadonlySet<string> {
    const value = profile?.settings?.[key];
    return new Set(typeof value === 'string' ? value.split(SEPARATOR).filter(id => id.length > 0) : []);
}

/** The ids as the setting's value. */
export function joinSettingsIds(ids: Iterable<string>): string {
    return [...ids].join(SEPARATOR);
}

/**
 * The settings bag with `id` in the set or not, or null when it already is
 * as asked. The last id taken out deletes the key, never writes ''.
 */
export function withSettingsId(
    profile: Pick<PmdProfile, 'settings'>,
    key: string,
    id: string,
    listed: boolean,
): NonNullable<PmdProfile['settings']> | null {
    const ids = new Set(settingsIdsOf(profile, key));
    if (ids.has(id) === listed) return null;
    if (listed) ids.add(id);
    else ids.delete(id);
    const { [key]: _former, ...rest } = profile.settings ?? {};
    return ids.size > 0 ? { ...rest, [key]: joinSettingsIds(ids) } : rest;
}
