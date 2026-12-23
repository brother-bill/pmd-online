/**
 * The party's exclusive sets (doc 88 §3 Co-op, §9 Q2; doc 91 §6, EX-1e).
 *
 * Every compatible Pokémon on the team is helped by the bag, and in a party
 * dungeon the team includes the other players' Pokémon, so each screen's bag
 * hook reads the PARTY's items, not just its own. Copies held by two players
 * are still one item (the hook counts each item once per member). Only the
 * set of item names crosses the wire (`exSet`, `ExclusiveSetPayload`).
 *
 * Two rules, both here:
 *   - a non-egg item counts for everyone: the union of every player's;
 *   - an egg item counts only from its OWNER's set (doc 91 §6): roster ids
 *     are unique only within one save, so another player's binding must
 *     never reach a member that happens to share its id.
 *
 * An egg entry is the one that carries a `rosterId` (the wire shape's rule,
 * `ExclusiveBagEntry`), so this file needs no item table: a peer's entry
 * with a roster id is never put in the union, and a peer's egg item sent
 * WITHOUT one goes in as a name no egg test can match (`eggItemHelps` asks
 * for the member's roster id), so it helps nobody.
 *
 * Pure: no Angular, no transport. `PartySessionService` keeps one of these
 * per room.
 */
import type { ExclusiveBagEntry } from '../../../shared/lib/items/exclusive-bag-set';

/** One player's set as the party heard it. */
export interface PlayerExclusiveSet {
    readonly set: readonly ExclusiveBagEntry[];
    /** Their leader's roster id (`ExclusiveSetPayload.leader`), null for none. */
    readonly leader: string | null;
}

/** Each peer's last set, by peer id. */
export type PartyExclusiveSnapshot = ReadonlyMap<string, PlayerExclusiveSet>;

const EMPTY: PartyExclusiveSnapshot = new Map();

/**
 * Each peer's last set, dropped when the peer leaves. `snapshot()` is one
 * object until something changes, so a reader can tell "nothing new" by
 * identity.
 */
export class PartyExclusiveSets {
    private current: PartyExclusiveSnapshot = EMPTY;

    /** Every peer's last set. The same object until a set changes or a peer goes. */
    snapshot(): PartyExclusiveSnapshot {
        return this.current;
    }

    /**
     * Keep `peerId`'s set, replacing the last. An empty set is kept as no
     * set (an older peer that sends nothing reads the same). Returns whether
     * anything changed.
     */
    receive(peerId: string, value: PlayerExclusiveSet): boolean {
        const had = this.current.get(peerId);
        if (value.set.length === 0) return this.drop(peerId);
        if (had && sameSet(had, value)) return false;
        const next = new Map(this.current);
        next.set(peerId, { set: [...value.set], leader: value.leader });
        this.current = next;
        return true;
    }

    /** Forget `peerId`'s set (it left the party). Returns whether it had one. */
    drop(peerId: string): boolean {
        if (!this.current.has(peerId)) return false;
        const next = new Map(this.current);
        next.delete(peerId);
        this.current = next.size > 0 ? next : EMPTY;
        return true;
    }

    /** Forget every peer (this client left the room). */
    clear(): void {
        this.current = EMPTY;
    }
}

/**
 * The set the bag hook reads for ONE player's bodies: that player's own set
 * whole (its egg entries included), and every other player's non-egg items.
 * Each item once, sorted, so the same party gives the same set on every
 * screen whichever player's turn it is to work it out.
 */
export function exclusiveSetFor(
    own: readonly ExclusiveBagEntry[],
    others: Iterable<readonly ExclusiveBagEntry[]>,
): ExclusiveBagEntry[] {
    const entries = new Map<string, ExclusiveBagEntry>();
    for (const entry of own) entries.set(entryKey(entry), entry);
    for (const set of others) {
        for (const entry of set) {
            if (entry.rosterId !== undefined) continue;
            entries.set(entryKey(entry), { item: entry.item });
        }
    }
    return [...entries.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, entry]) => entry);
}

/** A stable key for a set, so a caller can tell whether it changed. */
export function exclusiveSetKey(set: readonly ExclusiveBagEntry[]): string {
    return set.map(entryKey).join('\u0001');
}

function entryKey(entry: ExclusiveBagEntry): string {
    return entry.rosterId === undefined ? entry.item : `${entry.item}\u0000${entry.rosterId}`;
}

function sameSet(a: PlayerExclusiveSet, b: PlayerExclusiveSet): boolean {
    return a.leader === b.leader && exclusiveSetKey(a.set) === exclusiveSetKey(b.set);
}
