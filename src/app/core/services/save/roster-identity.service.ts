import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';

import type { PmdRosterEntry } from '../database/database.service';

/** A roster member whose canonical species/form identity changed in place. */
export interface RosterIdentityChange {
    before: PmdRosterEntry;
    after: PmdRosterEntry;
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
}
