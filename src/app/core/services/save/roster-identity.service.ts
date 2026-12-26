import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';

import type { PmdRosterEntry } from '../database/database.service';

/** A roster member whose canonical species/form identity changed in place. */
export interface RosterIdentityChange {
    before: PmdRosterEntry;
    after: PmdRosterEntry;
}

/** A roster member's id became another: the Guild Register's, for the one it was made with here. */
export interface RosterIdChange {
    from: string;
    to: string;
}

/**
 * The live half of a persisted roster identity change.
 *
 * The roster remains the source of truth; this is only the prompt for bodies
 * that already exist to re-read it now. Keeping the whole before/after rows
 * makes the leader decision stable even when another roster write follows the
 * evolution before a listener gets its turn.
 */
@Injectable({ providedIn: 'root' })
export class RosterIdentityService {
    private readonly changed = new Subject<RosterIdentityChange>();

    readonly changes = this.changed.asObservable();

    publish(change: RosterIdentityChange): void {
        this.changed.next(change);
    }

    private readonly adopted = new Subject<string>();
    /**
     * The local id of an entry about to be re-keyed to its register id
     * (`SaveService.adoptRegisteredId`): its document is removed next, and
     * that is not a Pokémon leaving the roster. The roster rows' push names
     * the delete `adopted` by it.
     */
    readonly adoptions = this.adopted.asObservable();

    publishAdoption(localId: string): void {
        this.adopted.next(localId);
    }

    private readonly renamed = new Subject<RosterIdChange>();
    /** A re-key that is done: the entry stands under its new id, and the profile names it so. */
    readonly renames = this.renamed.asObservable();
    /** Every id this page saw replaced, for whoever still holds the old one. */
    private readonly replacedBy = new Map<string, string>();

    publishRename(change: RosterIdChange): void {
        this.replacedBy.set(change.from, change.to);
        this.renamed.next(change);
    }

    /** The id an entry goes by now, given one it has had. */
    currentId(id: string): string {
        const next = this.replacedBy.get(id);
        return next === undefined ? id : this.currentId(next);
    }

    /** Another save takes this one's place: its roster may hold an id this one replaced. */
    forgetRenames(): void {
        this.replacedBy.clear();
    }

    private using = 0;
    private allDone: (() => void) | null = null;
    private rekeying: Promise<void> | null = null;

    /**
     * One read or write of the roster, never in the middle of a re-key. That
     * is a remove and an insert, and in between the member is on the roster
     * under neither id: a write found nobody, and a team read there was one
     * short. Never call this inside itself or inside `rekey`.
     */
    async use<T>(act: () => Promise<T>): Promise<T> {
        while (this.rekeying) await this.rekeying;
        this.using++;
        try {
            return await act();
        } finally {
            if (--this.using === 0) this.allDone?.();
        }
    }

    /** A re-key: after every `use` under way, and before any that comes later. */
    rekey<T>(change: () => Promise<T>): Promise<T> {
        const done = (this.rekeying ?? Promise.resolve()).then(async () => {
            if (this.using > 0) await new Promise<void>(resolve => { this.allDone = resolve; });
            this.allDone = null;
            return change();
        });
        const over: Promise<void> = done.then(() => undefined, () => undefined).then(() => {
            if (this.rekeying === over) this.rekeying = null;
        });
        this.rekeying = over;
        return done;
    }
}
