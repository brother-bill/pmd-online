import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { isSpotSeed } from '../../../shared/lib/sprites/spot-seed';
import type { PmdRosterEntry } from '../database/database.service';

/**
 * A roster entry from the wire (a save blob's, a server row's) as the local
 * `pmdRoster` collection stores it.
 *
 * The contract also takes a `spotSeed` of 0, which this save's schema
 * (1..0xFFFFFFFF) refuses, and one refused row would stop an import halfway:
 * a seed that is not one is left off, and the Spinda derives its own
 * (`spotSeedOf`).
 */
export function rosterEntryDoc(entry: PmdSaveBlob['roster'][number]): PmdRosterEntry {
    const { spotSeed, ...rest } = entry;
    return {
        ...rest,
        heldItem: entry.heldItem ?? null,
        ...(isSpotSeed(spotSeed) ? { spotSeed } : {}),
    } as PmdRosterEntry;
}
