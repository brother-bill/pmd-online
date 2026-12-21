import { accessorySettingsKey } from '../../../shared/config/accessories.config';
import { CAMP_ASKED_PREFIX, campAskedFlag } from '../../../shared/lib/camp-housing/camp-housing';

/**
 * The profile records named by one roster id, and what is left of them when
 * the Pokémon is gone.
 *
 * Two of the profile's records hold one key per Pokémon: the accessories it
 * wears (`accessories:<id>` in `settings`, `AppearanceService`) and whether it
 * has asked for its camp yet (`camp.asked.<id>` in `storyFlags`, doc 65).
 * Before 2026-12-20 neither was removed when the Pokémon left the roster, so
 * both grew with every Pokémon a player had ever had, toward the save
 * contract's `recordEntriesMax` (4,096 keys a record), past which the whole
 * save stops uploading. `SaveService.removeFromRoster` now drops a freed
 * Pokémon's two keys (`withoutFreedRecords`), and one pass on each save drops
 * the ones already left behind (`SaveService.pruneFreedPokemonRecords`).
 *
 * Every other key in those records is left alone: the Town look, a Lycanroc's
 * spent change of form and the rest are not this file's.
 */

/** Stamped by the first orphan pass on a save: it never runs there again. */
export const FREED_RECORDS_PRUNED_FLAG = 'roster.freedRecordsPruned';

const ACCESSORIES_PREFIX = accessorySettingsKey('');

type Settings = Record<string, string | number | boolean>;
type Flags = Record<string, boolean>;

/** The two records, as far as this file reads and writes them. */
export interface PerPokemonRecords {
    readonly settings?: Readonly<Settings>;
    readonly storyFlags: Readonly<Flags>;
}

/** The records with changed keys, or null when nothing changes. */
export interface PerPokemonPatch {
    settings?: Settings;
    storyFlags?: Flags;
}

/** The roster id a per-Pokémon key names, or null for any other key. */
function accessoriesIdOf(key: string): string | null {
    return key.startsWith(ACCESSORIES_PREFIX) ? key.slice(ACCESSORIES_PREFIX.length) : null;
}

function campAskedIdOf(key: string): string | null {
    return key.startsWith(CAMP_ASKED_PREFIX) ? key.slice(CAMP_ASKED_PREFIX.length) : null;
}

/** Drop the given keys from each record; a record nothing left is not in the patch. */
function dropKeys(current: PerPokemonRecords, settingKeys: readonly string[], flagKeys: readonly string[]): PerPokemonPatch | null {
    const patch: PerPokemonPatch = {};
    const settings = current.settings;
    if (settings && settingKeys.some(key => key in settings)) {
        const next = { ...settings };
        for (const key of settingKeys) delete next[key];
        patch.settings = next;
    }
    if (flagKeys.some(key => key in current.storyFlags)) {
        const next = { ...current.storyFlags };
        for (const key of flagKeys) delete next[key];
        patch.storyFlags = next;
    }
    return patch.settings || patch.storyFlags ? patch : null;
}

/** The records without the keys of these freed Pokémon, or null when they had none. */
export function withoutFreedRecords(current: PerPokemonRecords, freedIds: readonly string[]): PerPokemonPatch | null {
    if (freedIds.length === 0) return null;
    return dropKeys(current, freedIds.map(accessorySettingsKey), freedIds.map(campAskedFlag));
}

/**
 * The per-Pokémon keys of these records naming no Pokémon on the roster.
 *
 * Read the profile BEFORE the roster, and drop only what this returns
 * (`dropOrphanRecords`): a key that was already there when the profile was
 * read names a Pokémon written before it, so a Pokémon missing from the later
 * roster read is really gone. A recruit's key written after the profile read
 * is not in this list, and a register id swap (`adoptServerId`) moves its key
 * to the new id, leaving the old one already gone when the drop lands.
 */
export function orphanRecordKeys(
    profile: PerPokemonRecords,
    rosterIds: ReadonlySet<string>,
): { settings: string[]; storyFlags: string[] } {
    const orphan = (id: string | null): boolean => id !== null && !rosterIds.has(id);
    return {
        settings: Object.keys(profile.settings ?? {}).filter(key => orphan(accessoriesIdOf(key))),
        storyFlags: Object.keys(profile.storyFlags).filter(key => orphan(campAskedIdOf(key))),
    };
}

/** The records without those keys, or null when none of them is still there. */
export function dropOrphanRecords(
    current: PerPokemonRecords,
    keys: { readonly settings: readonly string[]; readonly storyFlags: readonly string[] },
): PerPokemonPatch | null {
    return dropKeys(current, keys.settings, keys.storyFlags);
}
