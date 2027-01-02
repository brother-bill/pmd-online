import {
    PmdRosterEntrySchema,
    ROSTER_ROW_ERRORS,
    ROSTER_ROWS,
    canonicalJson,
    rosterEntryHash,
    utf8,
    type RosterChangeResult,
    type RosterRow,
    type RosterRowChange,
} from '@singularity/pmd-contracts';
import type { PmdRosterEntry } from '../../database/database.service';
import { filledIn, rosterEntryDoc, rosterEntryForWire, withRosterLocal, type LinkedMoves } from '../../save/roster-entry-doc';
import { byRosterId } from './roster-rows-read';
import type { WireRoster } from './roster-rows-sync';

/**
 * The roster's rows as values: what a local change says on the wire, and what
 * an answer means for the local Pokémon (doc 96 §3.1, §4.1). No I/O; the
 * replication (`roster-rows-replication.ts`) moves them.
 */

type WireEntry = WireRoster[number];

/** A local document as RxDB's replication hands it over. */
export type RosterDoc = PmdRosterEntry & { readonly _deleted?: boolean };

/** One local write: the document now, and as the server was last known to hold it. */
export interface RosterWrite {
    readonly newDocumentState: RosterDoc;
    readonly assumedMasterState?: RosterDoc;
}

/**
 * The entry as the server stores and hashes it: the contract's fields and no
 * others, with nothing `undefined`. Null when the contract would refuse it.
 */
export function wireEntry(doc: LinkedMoves): WireEntry | null {
    const parsed = PmdRosterEntrySchema.safeParse(rosterEntryForWire(doc));
    return parsed.success ? (JSON.parse(JSON.stringify(parsed.data)) as WireEntry) : null;
}

export const sameText = (a: WireEntry, b: WireEntry) => canonicalJson(a) === canonicalJson(b);

/**
 * What the push knows about the server's rows beyond the state RxDB keeps
 * with each document.
 */
export class RosterBases {
    /**
     * Rows whose entry the local schema stores in another spelling
     * (`rosterEntryDoc`): the server's hash, by the local entry it became.
     */
    private readonly respelled = new Map<string, { readonly as: string; readonly hash: string }>();
    /** Pokémon taken off this device because the server said they are gone: their delete is no news to it. */
    private readonly left = new Set<string>();

    constructor(
        /** At the push's start: the server's hash of every entry both sides hold alike (`agreedHashes`). */
        private readonly agreed: ReadonlyMap<string, string>,
        /** Ids the server keeps no row for (`RosterRowsRecord.unbacked`). */
        private readonly unbacked: ReadonlySet<string>,
    ) {}

    /** The server's row was adopted as `doc`. */
    async adopted(doc: PmdRosterEntry, server: WireEntry): Promise<void> {
        this.left.delete(doc.id);
        const local = wireEntry(doc);
        if (local && !sameText(local, server)) this.respelled.set(doc.id, { as: canonicalJson(local), hash: await rosterEntryHash(server) });
        else this.respelled.delete(doc.id);
    }

    /** The server's tombstone took `id` off this device. */
    gone(id: string): void {
        this.left.add(id);
    }

    /** The `baseHash` of a change to `write`'s Pokémon: null when the server is not known to hold it. */
    async of(write: RosterWrite): Promise<string | null> {
        const { id, _deleted } = write.newDocumentState;
        // Back on this device since: its next delete is a release.
        if (!_deleted) this.left.delete(id);
        if (this.unbacked.has(id) || (_deleted && this.left.has(id))) return null;
        const assumed = write.assumedMasterState;
        if (!assumed) return this.agreed.get(id) ?? null;
        // A tombstone is not an entry to have seen: what comes back over one
        // (a Pokémon home from brobot) is new to the slot.
        const entry = assumed._deleted ? null : wireEntry(assumed);
        if (!entry) return null;
        const respelled = this.respelled.get(id);
        return respelled?.as === canonicalJson(entry) ? respelled.hash : rosterEntryHash(entry);
    }
}

/** A write that says nothing the server needs to hear (`none`), or that it would refuse whole (`unreadable`). */
export type PlannedChange =
    | { readonly kind: 'change'; readonly change: RosterRowChange }
    | { readonly kind: 'none' }
    | { readonly kind: 'unreadable'; readonly id: string };

/**
 * The change `write` is. A delete of a Pokémon the server never had is
 * nothing: caught and set free between two batches, or removed by a restore
 * this push started after.
 */
export async function planChange(write: RosterWrite, bases: RosterBases, rekeyed: ReadonlySet<string>): Promise<PlannedChange> {
    const { newDocumentState: doc } = write;
    const baseHash = await bases.of(write);
    if (doc._deleted) {
        if (baseHash === null) return { kind: 'none' };
        return {
            kind: 'change',
            change: { op: 'delete', id: doc.id, baseHash, ...(rekeyed.has(doc.id) ? { reason: 'adopted' as const } : {}) },
        };
    }
    const entry = wireEntry(doc);
    if (!entry) return { kind: 'unreadable', id: doc.id };
    if (baseHash !== null && baseHash === (await rosterEntryHash(entry))) return { kind: 'none' };
    return { kind: 'change', change: { op: 'upsert', id: doc.id, baseHash, entry } };
}

/**
 * `changes` in batches the server takes: at most `maxBatch` changes and
 * `maxBatchBytes`, with room left for the request around them. Deletes go
 * first, so the two halves of a re-key never count twice toward the cap
 * (doc 96 §4.4); otherwise in the order they were written.
 */
export function batchChanges(changes: readonly RosterRowChange[], maxBatch: number): RosterRowChange[][] {
    const ordered = [...changes.filter(change => change.op === 'delete'), ...changes.filter(change => change.op === 'upsert')];
    const room = ROSTER_ROWS.maxBatchBytes - 1024;
    const batches: RosterRowChange[][] = [];
    let bytes = 0;
    for (const change of ordered) {
        const size = utf8(JSON.stringify(change)).length + 1;
        const batch = batches.at(-1);
        if (!batch || batch.length >= Math.min(maxBatch, ROSTER_ROWS.maxBatch) || bytes + size > room) {
            batches.push([change]);
            bytes = size;
        } else {
            batch.push(change);
            bytes += size;
        }
    }
    return batches;
}

/** What an answer means for the Pokémon on this device. */
export type Settlement =
    /** The server holds what was sent. */
    | { readonly kind: 'held' }
    /** The server's row replaces the local entry. */
    | { readonly kind: 'adopt'; readonly doc: PmdRosterEntry; readonly server: WireEntry }
    /** The Pokémon left the slot elsewhere: the local entry goes too. */
    | { readonly kind: 'drop'; readonly row: RosterRow }
    /**
     * It stays here with no row on the server: over the cap (`full`), another
     * account's or save slot's (`foreign`), or for a reason it did not name.
     */
    | { readonly kind: 'unbacked'; readonly why: 'full' | 'foreign' | null };

/**
 * Per Pokémon the server's row wins (doc 96 §4.1).
 *
 * One answer is not followed to the letter: `roster.foreign`, another
 * account's Pokémon (or another slot's), says to drop the entry. A whole PUT
 * that meets the same Pokémon leaves the roster alone and tells the player
 * how to reach support (owner, 2026-12-19, `SyncService.tellRegisteredElsewhere`),
 * and a push that runs beside it must not do otherwise. It stays, unbacked.
 */
export function settle(result: RosterChangeResult): Settlement {
    if (result.outcome === 'applied' || result.outcome === 'unchanged') return { kind: 'held' };
    if (result.outcome === 'refused') {
        if (result.code === ROSTER_ROW_ERRORS.cap) return { kind: 'unbacked', why: 'full' };
        if (result.code === ROSTER_ROW_ERRORS.foreign) return { kind: 'unbacked', why: 'foreign' };
    }
    const { row } = result;
    if (!row) return { kind: 'unbacked', why: null };
    if (row.entry) return { kind: 'adopt', doc: rosterEntryDoc(row.entry), server: row.entry };
    return row.deletedReason === 'foreign' ? { kind: 'unbacked', why: 'foreign' } : { kind: 'drop', row };
}

/**
 * The change that gives the server's row what it leaves out and this device
 * knows (`withRosterLocal`): move links and switched-off IQ skills, on a row
 * written by a build from before the contract carried them. `doc` is
 * `server` with those filled in. Null when nothing was.
 */
export async function fillChange(server: WireEntry, doc: PmdRosterEntry): Promise<RosterRowChange | null> {
    const entry = filledIn(server, doc) ? wireEntry(doc) : null;
    return entry && { op: 'upsert', id: entry.id, baseHash: await rosterEntryHash(server), entry };
}

/**
 * What the server's row of a Pokémon is once `change` (`fillChange`) was
 * answered with `result`: the filled one, for the device to adopt like any
 * other, or whatever the server says instead.
 */
export function filledResult(change: RosterRowChange, result: RosterChangeResult, row: RosterRow): RosterChangeResult {
    if (change.op !== 'upsert' || (result.outcome !== 'applied' && result.outcome !== 'unchanged')) return result;
    return { id: change.id, outcome: 'adjusted', row: { ...row, seq: result.seq, entry: change.entry } };
}

/**
 * The server's hash of every entry of `server` this device holds alike
 * (`RosterBases.agreed`). One that only leaves out what the device knows
 * (`withRosterLocal`) is alike too: the device has seen all it says, so its
 * change goes up against that entry instead of being refused for it.
 */
export async function agreedHashes(server: WireRoster, device: WireRoster): Promise<Map<string, string>> {
    const mine = new Map(device.map(entry => [entry.id, entry]));
    const hashes = new Map<string, string>();
    for (const row of server) {
        const theirs = wireEntry(row);
        const own = mine.get(row.id);
        const ours = own === row ? theirs : own ? wireEntry(own) : null;
        if (theirs && ours && sameText(withRosterLocal(theirs, ours), ours)) hashes.set(row.id, await rosterEntryHash(theirs));
    }
    return hashes;
}

/** `roster` once `arrived` were written into it and `gone` taken off, as the save lists it. */
export function mergeRoster(roster: WireRoster, arrived: readonly WireEntry[], gone: ReadonlySet<string>): WireRoster {
    const entries = new Map(roster.filter(entry => !gone.has(entry.id)).map(entry => [entry.id, entry]));
    for (const entry of arrived) entries.set(entry.id, entry);
    return [...entries.values()].sort(byRosterId);
}
