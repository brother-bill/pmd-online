import { InjectionToken } from '@angular/core';
import type { PmdSaveBlob, SaveRosterRowsMarker } from '@singularity/pmd-contracts';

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
     * a restore or a PUT, which made them one.
     */
    readonly device: WireRoster;
    /** A PUT just stored it: the server's rows were made from it, whatever they held before. */
    readonly stored?: boolean;
}

/**
 * How a save PUT ended, for the rows it held back: stored or refused, or no
 * answer that says which (`unknown`: a timeout, a dead link, a 5xx).
 */
export type PutEnd = 'answered' | 'unknown';

/**
 * What `SyncService` tells the roster's row push, and asks it (doc 96 §6.1,
 * §9 step 6). A seam, so the sync service neither carries RxDB's replication
 * plugin into the boot chunk nor needs it in a spec: without
 * `provideRosterRows()` nothing is ever pushed as rows and no PUT is marked,
 * which is also what a guest, an old server and the community build get.
 */
export interface RosterRowsSync {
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
    /** The PUT `beforePut` was asked for is over; whatever it held back may go. */
    afterPut(end: PutEnd): void;
    /** Stop pushing: the session moved, or a question about the save is up. Nothing is forgotten. */
    pause(): void;
}

export const ROSTER_ROWS_SYNC = new InjectionToken<RosterRowsSync>('ROSTER_ROWS_SYNC', {
    providedIn: 'root',
    factory: () => ({
        serverSaid: () => undefined,
        agreed: () => undefined,
        beforePut: () => null,
        afterPut: () => undefined,
        pause: () => undefined,
    }),
});
