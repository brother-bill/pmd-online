/**
 * Whether this player hatched a Pokémon from an Egg, which is what gives it
 * Electivire's lower egg-move price (`BALANCE.eggMoveHatchedCost`).
 *
 * A hatchling is saved with roster origin `egg` (`hatchlingRosterOrigin`).
 * The ones hatched before 2026-12-25 were saved `unfiled`, which many other
 * Pokémon are too, and nothing migrates them. Two marks in the save still
 * prove an `unfiled` one hatched here, and nothing else writes either:
 *
 * - its roster id is one only the hatch makes (`isHatchRosterId`): a
 *   guest's hatchling, or one the register would never mint;
 * - an Egg's record binds its egg item to that roster id (doc 91 §6).
 *
 * A registered hatchling that brought no egg item has neither, and pays the
 * full price: only the register's own row says it came from an Egg.
 *
 * A Pokémon traded away and withdrawn has origin `vault`, whoever hatched it.
 */
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { eggBindings, eggRecordOf } from '../../../../shared/lib/records/egg-records';
import { originOf } from '../../../../shared/lib/roster/roster-query';
import { isHatchRosterId } from './egg-hatch';

/** `eggs` is `PmdTownRecords.eggs` as stored. */
export function hatchedHere(entry: PmdRosterEntry, eggs: unknown): boolean {
    const origin = originOf(entry);
    if (origin === 'egg') return true;
    if (origin !== 'unfiled') return false;
    // Where a waiting Egg is does not matter here: only hatched ones are read.
    return isHatchRosterId(entry.id) || eggBindings(eggRecordOf(eggs, false)).some(egg => egg.rosterId === entry.id);
}
