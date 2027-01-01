import { InjectionToken } from '@angular/core';
import type { PmdSaveBlob, SaveRosterRows, SaveRosterRowsMarker } from '@singularity/pmd-contracts';

/** A save's roster as the wire carries it. */
export type WireRoster = PmdSaveBlob['roster'];

/** A moment this device and the server agreed on what the save is. */
export interface RosterAgreement {
    /** The account both speak for. */
    readonly account: number;
    /** The roster the server said it holds. */
    readonly server: WireRoster;
    /**
     * This device's roster as it was weighed against it. The same array after
     * a restore or a PUT, which made them one, but for what a restore found
     * only on this device (`withRosterLocal`): that is this device's change.
     */
    readonly device: WireRoster;
    /** How far into the server's rows `server` was read (`RosterRead.since`), when that is known. */
    readonly since?: number;
    /** A PUT just stored it: the server's rows were made from it, whatever they held before. */
    readonly stored?: boolean;
}

/**
 * How a save PUT ended, for the rows it held back: stored or refused, or no
 * answer that says which (`unknown`: a timeout, a dead link, a 5xx).
 */
export type PutEnd = 'answered' | 'unknown';

/** The server's whole roster, read as rows, or why it was not. */
export type RosterRead =
    | { readonly kind: 'read'; readonly roster: WireRoster; readonly since: number }
    /** The slot was replaced while it was read: ask for the save again. */
    | { readonly kind: 'superseded' }
    /** The cookies are another account's. */
    | { readonly kind: 'not-ours' }
    | { readonly kind: 'signed-out' }
    | { readonly kind: 'unanswered' }
    /** This build cannot read this server's rows: `reads` is false from here on. */
    | { readonly kind: 'unreadable' };

/** What pulled rows do to a roster. */
export type RosterMerge = (roster: WireRoster) => WireRoster;

/** What the rows tell `SyncService`. */
export interface RosterRowsListener {
    /** The slot's rows were replaced under this device: its save was, too. */
    superseded(): void;
    /**
     * Another device's rows are about to be written into the roster. Reads the
     * save as it is now, and answers what to call once they are in.
     */
    pulling(): Promise<(merge: RosterMerge) => void>;
    /**
     * `RosterRowsSync.foreign` answers something else now. Not said while a
     * start is still weighing the roster, whose batches each know a part.
     */
    foreignChanged(): void;
}

/**
 * What `SyncService` tells the roster's rows, and asks them (doc 96 §6.1,
 * §9 steps 6 and 7). A seam, so the sync service neither carries RxDB's replication
 * plugin into the boot chunk nor needs it in a spec: without
 * `provideRosterRows()` nothing is ever pushed or read as rows and no PUT is
 * marked, which is also what a guest, an old server and the community build get.
 */
export interface RosterRowsSync {
    /** May a save be asked for without its roster (`rows` on `GET /pmd/save`), to read it with `readRoster`? */
    reads(): boolean;
    /** The whole roster of `account`'s slot, a page at a time, for a save answer that says `rows`. */
    readRoster(account: number, rows: SaveRosterRows): Promise<RosterRead>;
    /**
     * Is the roster on the device a whole one, or has it taken some of another
     * device's changes and not yet the rest? A check that reads one Pokémon
     * against another waits for a whole one.
     */
    whole(): boolean;
    /** Hear what the rows say. Returns the unsubscribe. */
    listen(listener: RosterRowsListener): () => void;
    /** A save answer about `account`'s slot: does this server keep the roster as rows? */
    serverSaid(account: number, body: unknown): void;
    /** Device and server agree on the save: the push may start, or go on. */
    agreed(agreement: RosterAgreement): void;
    /**
     * A PUT is about to be built. Sends what is waiting and answers the
     * marker the PUT carries: `push` when every change is up, nothing when it
     * is not (or `whole`, a fork), and the server then makes the rows from
     * the PUT's roster as it does for an old client. Null at once when there
     * is nothing to ask, so a PUT without rows goes out exactly as before.
     */
    beforePut(account: number, whole: boolean): Promise<SaveRosterRowsMarker | undefined> | null;
    /**
     * The Pokémon here that the server keeps no row for though they were
     * sent (another account's, another save slot's, over the cap). A PUT
     * marked `push` leaves them out: a roster that is not the rows' is not
     * stored as sent, and the save the client then names is not the stored one.
     */
    unbacked(): ReadonlySet<string>;
    /**
     * Those of `unbacked` the server refused as `foreign`: another account's,
     * or one another save slot of this account holds. The rows do not say
     * which of the two. One set free here since may still be named. Null when
     * the rows cannot say: none are kept, or a start is still weighing them.
     */
    foreign(): ReadonlySet<string> | null;
    /** The PUT `beforePut` was asked for is over; whatever it held back may go. */
    afterPut(end: PutEnd): void;
    /** Stop pushing: the session moved, or a question about the save is up. Nothing is forgotten. */
    pause(): void;
}

export const ROSTER_ROWS_SYNC = new InjectionToken<RosterRowsSync>('ROSTER_ROWS_SYNC', {
    providedIn: 'root',
    factory: () => ({
        reads: () => false,
        readRoster: () => Promise.resolve({ kind: 'unreadable' }),
        whole: () => true,
        listen: () => () => undefined,
        serverSaid: () => undefined,
        agreed: () => undefined,
        beforePut: () => null,
        unbacked: () => new Set(),
        foreign: () => null,
        afterPut: () => undefined,
        pause: () => undefined,
    }),
});
