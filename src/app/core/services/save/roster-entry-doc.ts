import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { isSpotSeed } from '../../../shared/lib/sprites/spot-seed';
import { ownDexNo } from '../../../shared/lib/roster/roster-dex-no';
import type { PmdRosterEntry } from '../database/database.service';

/**
 * A roster entry from the wire (a save blob's, a server row's) as the local
 * `pmdRoster` collection stores it.
 *
 * The contract also takes a `spotSeed` of 0, which this save's schema
 * (1..0xFFFFFFFF) refuses, and one refused row would stop an import halfway:
 * a seed that is not one is left off, and the Spinda derives its own
 * (`spotSeedOf`). A dex number of 0, which older builds saved for a species
 * with no sprite, becomes the species' own (`ownDexNo`).
 */
export function rosterEntryDoc(entry: PmdSaveBlob['roster'][number]): PmdRosterEntry {
    const { spotSeed, ...rest } = entry;
    return {
        ...rest,
        dexNo: ownDexNo(entry),
        heldItem: entry.heldItem ?? null,
        ...(isSpotSeed(spotSeed) ? { spotSeed } : {}),
    } as PmdRosterEntry;
}

/**
 * What only this device knows of a Pokémon: the roster fields
 * `PmdRosterEntrySchema` does not declare, so no save blob and no server row
 * carries them. One the contract learns to carry comes off this list.
 */
export type RosterLocalRow = Pick<PmdRosterEntry, 'id' | 'moves' | 'moveLinks' | 'iqSkillsOff' | 'quizNature'>;

/** The device-only half of `entry`, or null when it has none. */
export function rosterLocalRow(entry: PmdRosterEntry): RosterLocalRow | null {
    const { id, moves, moveLinks, iqSkillsOff, quizNature } = entry;
    if (!moveLinks?.includes(true) && !iqSkillsOff && !quizNature) return null;
    return {
        id,
        moves: [...moves],
        ...(moveLinks ? { moveLinks: [...moveLinks] } : {}),
        ...(iqSkillsOff ? { iqSkillsOff: [...iqSkillsOff] } : {}),
        ...(quizNature ? { quizNature } : {}),
    };
}

/**
 * `doc`, which came off the wire, with what this device alone knew of the
 * same Pokémon (`local`). Without it every restore, and every read of this
 * device's own change back from the server, unlinked its moves (player report
 * 2026-12-24).
 *
 * A link joins two moves, and the moves may have changed elsewhere: it stays
 * where the same two still stand one under the other.
 */
export function withRosterLocal(doc: PmdRosterEntry, local: RosterLocalRow | undefined): PmdRosterEntry {
    if (!local) return doc;
    const { moves, moveLinks, iqSkillsOff, quizNature } = local;
    const linked = (first: string, second: string) =>
        moveLinks?.some((on, gap) => on && moves[gap] === first && moves[gap + 1] === second) === true;
    return {
        ...(moveLinks ? { moveLinks: doc.moves.slice(1).map((move, gap) => linked(doc.moves[gap]!, move)) } : {}),
        ...(iqSkillsOff ? { iqSkillsOff: [...iqSkillsOff] } : {}),
        ...(quizNature ? { quizNature } : {}),
        ...doc,
    };
}
