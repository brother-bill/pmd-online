import type { PmdRunState } from '../../../core/services/database/database.service';

/** Everyone in the party of a saved run, but those sent home from it. */
export function membersAway(runs: readonly Pick<PmdRunState, 'party' | 'pitParty' | 'sentHome'>[]): ReadonlySet<string> {
    return new Set(runs.flatMap(({ party = [], pitParty = [], sentHome = [] }) =>
        [...party, ...pitParty].map(({ rosterId }) => rosterId).filter(id => !sentHome.includes(id))));
}
