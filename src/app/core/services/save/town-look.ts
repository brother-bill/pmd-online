import type { PmdProfile, PmdRosterEntry } from '../database/database.service';

/**
 * The Town look (owner 2026-12-06, dec7 review): one of the team's Pokémon
 * the player walks around town as, picked at Chansey. Cosmetic only. The
 * dungeon team, its leader and every number presence carries about them are
 * untouched; only the body drawn in town (and the species and coat other
 * players draw ours as there) change.
 *
 * Stored as a roster id in the profile's synced settings bag, beside the
 * wardrobe (`accessorySettingsKey`), so it needs no schema version and
 * travels with the cloud save. Absent means "look like the leader", which is
 * every save from before this.
 */
export const TOWN_LOOK_SETTING = 'townLook';

/** The roster id the save names as the Town look, or null when it names none. */
export function townLookIdOf(profile: Pick<PmdProfile, 'settings'>): string | null {
    const value = profile.settings?.[TOWN_LOOK_SETTING];
    return typeof value === 'string' && value.length > 0 ? value : null;
}

/**
 * Who leads, and who the town draws the player as. `look` is the leader
 * itself when no Town look is set, when it names the leader, or when the
 * Pokémon it names has left the team (set free, traded): a stale id never
 * leaves the player without a body.
 */
export interface TownLook {
    readonly leader: PmdRosterEntry | undefined;
    readonly look: PmdRosterEntry | undefined;
}

/** True when the town draws the player as someone other than the leader. */
export function hasTownLook(town: TownLook): boolean {
    return !!town.look && town.look.id !== town.leader?.id;
}
