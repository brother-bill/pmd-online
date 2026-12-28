import { REGISTER_SYNC_ERRORS } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { isRecord } from '../../../shared/lib/util/is-record';

/**
 * A save refused over a registered Pokémon.
 *
 * api-time answers a `PUT /pmd/save` 400 `register.sync.species-mismatch`
 * when a sealed Pokémon's species, dex number or coat is not what the Guild
 * Register says. The whole save is refused, fork or not, and sending it again
 * is the same refusal, so nothing this device plays reaches the cloud until
 * that Pokémon agrees with the register again. The player is told, once until
 * a push lands (`SyncService.refusedByRegister`).
 */

/** The banner line (owner-approved wording, 2026-12-28). */
export const REGISTER_MISMATCH_NOTICE = 'transfer.sync.registerMismatch';

/** Is this 400 that refusal? Read from `code` or `message`, as every keyed api-time refusal is. */
export function isRegisterMismatch(status: number | null, body: unknown): boolean {
    if (status !== 400 || !isRecord(body)) return false;
    return body['code'] === REGISTER_SYNC_ERRORS.speciesMismatch || body['message'] === REGISTER_SYNC_ERRORS.speciesMismatch;
}

/**
 * The species the line names: the refused entry's (`pokemonId`), as the save
 * that was sent has it. A refusal that names no entry of it still has to be
 * told, so it is then just a "Pokémon".
 */
export function refusedSpecies(body: unknown, sent: PmdSaveBlob): string {
    const id = isRecord(body) ? body['pokemonId'] : undefined;
    return sent.roster.find(entry => entry.id === id)?.species ?? 'Pokémon';
}
