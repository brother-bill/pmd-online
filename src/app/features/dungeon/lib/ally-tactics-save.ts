import { isRecord } from '../../../shared/lib/util/is-record';
import { DEFAULT_ALLY_TACTIC, isAllyTactic, type AllyTactic } from './turn-system/ally-tactics';

/**
 * Partner tactics, as the SAVE keeps them between runs (owner 2026-12-04,
 * from a playtester's list: "Partner Tactics is saved between dungeons").
 * The in-run state is `DungeonTurnStore.allyTactics`
 * (`turn-system/ally-tactics.ts`); this is the durable copy
 * `AllyOrdersSaveService` seeds it from at each run start and writes back on
 * each change, beside the switched-off moves (`ally-move-switch-save.ts`).
 *
 * Where: ONE key of `profile.settings`, like the move switches, so the save
 * schema and the cloud save's contract take it with no version bump. The
 * value is a short JSON string: party member roster id → its tactic. Only
 * orders other than "Let's go together" are written, so a party on the
 * default has no key at all.
 *
 * Per ROSTER member, and the leader does not matter: an order belongs to
 * the Pokemon it was given to. The leader's own entry is kept too, because a
 * mid-dungeon leader switch makes the old leader an ally under it. What
 * resets one: that Pokemon leaving the party (its entry is dropped at the
 * next run start, so the record stays the party's size), or the player
 * choosing "Let's go together" again.
 */

/** The `profile.settings` key. */
export const ALLY_TACTICS_SETTING = 'allyTactics';

/** Roster id → a tactic other than the default. */
export type SavedTactics = Readonly<Record<string, AllyTactic>>;

/** The stored value read back, or null for absent, junk or a wrong shape. */
export function parseSavedTactics(value: unknown): SavedTactics | null {
    if (typeof value !== 'string' || value === '') return null;
    let raw: unknown;
    try {
        raw = JSON.parse(value);
    } catch {
        return null;
    }
    if (!isRecord(raw)) return null;
    const out: Record<string, AllyTactic> = {};
    for (const [id, tactic] of Object.entries(raw)) {
        if (isAllyTactic(tactic) && tactic !== DEFAULT_ALLY_TACTIC) out[id] = tactic;
    }
    return out;
}

/** The value to store, or null when every member is on the default (the key goes). */
export function serializeTactics(record: SavedTactics): string | null {
    return Object.keys(record).length > 0 ? JSON.stringify(record) : null;
}

/**
 * The orders of the party members in `partyIds`, defaults left out. Used
 * both ways: what a new run starts with (the saved record cut to today's
 * party) and what is written back (the run's orders cut to the party, so a
 * body that is not a party member, a dojo copy or a story guest, is never
 * saved).
 */
export function tacticsForParty(
    tactics: SavedTactics | null,
    partyIds: readonly string[],
): Record<string, AllyTactic> {
    const out: Record<string, AllyTactic> = {};
    if (!tactics) return out;
    for (const id of partyIds) {
        const tactic = tactics[id];
        if (tactic && tactic !== DEFAULT_ALLY_TACTIC) out[id] = tactic;
    }
    return out;
}
