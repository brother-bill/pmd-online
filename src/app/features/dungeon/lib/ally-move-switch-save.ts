import { isRecord } from '../../../shared/lib/util/is-record';

/**
 * Switched-off partner moves, as the SAVE keeps them between runs (owner
 * 2026-12-03, 5429): the player should not switch the same moves off again
 * every time they enter a dungeon. The in-run state is
 * `DungeonTurnStore.allyMovesOff` (`turn-system/ally-move-switch.ts`); this
 * is the durable copy `AllyOrdersSaveService` seeds it from at each run
 * start and writes back on each change.
 *
 * Where: ONE key of `profile.settings`, the free-form map of flat scalars
 * the emote wheel and the chat mute list already use, so the save schema
 * (and the cloud save's contract, `settings: boundedRecord(string |
 * number | boolean)`) take it with no version bump. The value is a short
 * JSON string: the party leader's roster id the switches were made under,
 * and per partner roster id the move NAMES switched off.
 *
 * What resets it (and nothing else does): a different leader, which drops
 * every partner's switches; a different Pokemon in a partner's slot, whose
 * roster id is simply not in the record, while the old partner's entry is
 * dropped because it is no longer in the party; and a move the Pokemon no
 * longer knows, which is ignored and dropped.
 */

/** The `profile.settings` key. */
export const ALLY_MOVES_OFF_SETTING = 'allyMovesOff';

/** The record behind that key. */
export interface SavedMoveSwitches {
    /** The party leader's roster id the switches were made under. */
    readonly leader: string;
    /** Partner roster id → the move names switched off (never empty). */
    readonly allies: Readonly<Record<string, readonly string[]>>;
}

/** A party member as the save holds it: enough to seed a run. */
export interface MoveSwitchPartyMember {
    readonly id: string;
    readonly partySlot: number;
    readonly moves: readonly string[];
}

/** The stored value read back, or null for absent, junk or a wrong shape. */
export function parseSavedMoveSwitches(value: unknown): SavedMoveSwitches | null {
    if (typeof value !== 'string' || value === '') return null;
    let raw: unknown;
    try {
        raw = JSON.parse(value);
    } catch {
        return null;
    }
    if (!isRecord(raw) || typeof raw['leader'] !== 'string' || !isRecord(raw['allies'])) return null;
    const allies: Record<string, string[]> = {};
    for (const [id, moves] of Object.entries(raw['allies'])) {
        if (!Array.isArray(moves)) continue;
        const names = moves.filter((m): m is string => typeof m === 'string');
        if (names.length > 0) allies[id] = names;
    }
    return { leader: raw['leader'], allies };
}

/** The value to store, or null when nothing is switched off (the key goes). */
export function serializeMoveSwitches(record: SavedMoveSwitches): string | null {
    return Object.keys(record.allies).length > 0 ? JSON.stringify(record) : null;
}

/** The party's leader (slot 0), or undefined for an empty party. */
export function partyLeaderId(party: readonly MoveSwitchPartyMember[]): string | undefined {
    return party.find(member => member.partySlot === 0)?.id;
}

/**
 * What a new run starts with: the saved switches of each partner still in
 * the party, under the same leader, cut to the moves it still knows. A
 * different leader starts everyone with every move on.
 */
export function movesOffForRun(
    saved: SavedMoveSwitches | null,
    party: readonly MoveSwitchPartyMember[],
): Record<string, string[]> {
    const leader = partyLeaderId(party);
    if (!saved || !leader || saved.leader !== leader) return {};
    const out: Record<string, string[]> = {};
    for (const member of party) {
        if (member.partySlot <= 0) continue;
        const known = saved.allies[member.id]?.filter(move => member.moves.includes(move)) ?? [];
        if (known.length > 0) out[member.id] = [...new Set(known)];
    }
    return out;
}

/**
 * The record to store for this run's party: the run's switches of each
 * partner in it (a body that is not a party member, a dojo copy or a story
 * guest, is never written), under the leader the run started with.
 */
export function movesOffToSave(
    leader: string,
    partyIds: readonly string[],
    movesOff: Readonly<Record<string, readonly string[]>>,
): SavedMoveSwitches {
    const allies: Record<string, string[]> = {};
    for (const id of partyIds) {
        if (id === leader) continue;
        const moves = movesOff[id];
        if (moves && moves.length > 0) allies[id] = [...moves];
    }
    return { leader, allies };
}
