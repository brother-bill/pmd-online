import { ownDexNo } from '../../../shared/lib/roster/roster-dex-no';

/**
 * Roster rows saved with dex number 0 (`ownDexNo` says how they came to be).
 * The IQ group and the Pokédex order read the number, and a Spar's seal check
 * (`dojo-seal.ts`) refuses a declared 0 beside the register's real one.
 *
 * Run by `DatabaseService` as part of the open, before `ready`, like
 * `level-cap-repair.ts`: every save slot is its own database, mended the
 * first time it is opened. A row that arrives later with a 0 (a cloud copy, a
 * save file, another device's row) is mended on its way in, by
 * `rosterEntryDoc`; a parked Pit copy is read through `ownDexNo` when the run
 * is resumed (`run-copy.ts`).
 *
 * Safe for a Pokémon the register has sealed. The register never held the 0:
 * it takes the number from its own catalogs, and api-time's
 * `immutableMismatch` compares a save's number with it, exempting only 0. So
 * the mended number has to be the register's, and it is, both being the
 * species' own (`dex-no-repair.spec.ts` holds them equal). Only `dexNo` is
 * written: the id, the seal and its date stay as they are.
 *
 * Idempotent: a second pass finds no 0 it can name, and writes nothing.
 */

/** A roster document, as far as the repair reads and writes it. */
interface DexNoDoc {
    toJSON(): { id: string; species: string; dexNo: number };
    incrementalPatch(patch: { dexNo: number }): Promise<unknown>;
}

/** The roster, described by what the repair touches (`LevelCapCollections` says why it is not `DatabaseCollections`). */
export interface DexNoCollections {
    readonly pmdRoster: { find(): { exec(): Promise<DexNoDoc[]> } };
}

/** What one pass mended: the roster ids that held a 0. */
export interface DexNoRepair {
    readonly rosterIds: readonly string[];
}

/** Give every roster row saved with dex number 0 its species' own. */
export async function repairDexNumbers(collections: DexNoCollections): Promise<DexNoRepair> {
    const rosterIds: string[] = [];
    for (const doc of await collections.pmdRoster.find().exec()) {
        const row = doc.toJSON();
        const dexNo = ownDexNo(row);
        if (dexNo === row.dexNo) continue;
        await doc.incrementalPatch({ dexNo });
        rosterIds.push(row.id);
    }
    return { rosterIds };
}
