import {
    ACQUISITION_ERRORS,
    ACQUISITION_ERROR_CODES,
    AcquisitionCatalogVersionSchema,
    type AcquisitionErrorCode,
    type AcquisitionGender,
    type AcquisitionSlotGrant,
    registerSpeciesChange,
    type RecruitReceipt,
    type RegisteredPokemon,
} from '@singularity/pmd-contracts';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { speciesGenders } from '../pokemon-data';
import { evolutionLine } from './starter-mint';

/**
 * The wild-recruit acquisition protocol's client rules (doc 28 §3.1), as pure
 * functions: which grant may be shown, which roster entry a grant may seal,
 * and how a refusal is said. Angular-free, so the rules are tested without a
 * service around them.
 *
 * The one rule everything here serves: **a grant never changes a Pokémon.**
 * The roster entry is written FROM the grant, so redemption only adds the
 * seal to what is already there. An entry that no longer looks like its grant
 * stays caught and unsealed; nothing is re-skinned to make it fit.
 */

/** Each refusal code's line, in the Register's voice. Keyed by the contract's codes. */
export const ACQUISITION_REFUSAL_KEYS: Readonly<Record<AcquisitionErrorCode, string>> = {
    [ACQUISITION_ERRORS.protocolUnsupported]: 'story.register.acquisition.protocol-unsupported',
    [ACQUISITION_ERRORS.catalogMismatch]: 'story.register.acquisition.catalog-mismatch',
    [ACQUISITION_ERRORS.dungeonUnknown]: 'story.register.acquisition.dungeon-unknown',
    [ACQUISITION_ERRORS.runDayCap]: 'story.register.acquisition.run-day-cap',
    [ACQUISITION_ERRORS.runUnknown]: 'story.register.acquisition.run-unknown',
    [ACQUISITION_ERRORS.runExpired]: 'story.register.acquisition.run-expired',
    [ACQUISITION_ERRORS.floorOutOfRange]: 'story.register.acquisition.floor-out-of-range',
    [ACQUISITION_ERRORS.floorRegressed]: 'story.register.acquisition.floor-regressed',
    [ACQUISITION_ERRORS.pace]: 'story.register.acquisition.pace',
    [ACQUISITION_ERRORS.speciesNotInPool]: 'story.register.acquisition.species-not-in-pool',
    [ACQUISITION_ERRORS.runCap]: 'story.register.acquisition.run-cap',
    [ACQUISITION_ERRORS.dayCap]: 'story.register.acquisition.day-cap',
    [ACQUISITION_ERRORS.grantUnknown]: 'story.register.acquisition.grant-unknown',
    [ACQUISITION_ERRORS.grantExpired]: 'story.register.acquisition.grant-expired',
    [ACQUISITION_ERRORS.rosterCap]: 'story.register.acquisition.roster-cap',
};

/** A code this build does not know still gets a sentence, never a raw key. */
export const ACQUISITION_REFUSAL_UNKNOWN_KEY = 'story.register.acquisition.unknown';

export function acquisitionRefusalKey(code: AcquisitionErrorCode | null): string {
    return code ? ACQUISITION_REFUSAL_KEYS[code] : ACQUISITION_REFUSAL_UNKNOWN_KEY;
}

/**
 * The keyed code out of an error body. api-time answers
 * `{ statusCode, message: '<code>' }` for a bare `HttpException('<code>')`
 * and `{ statusCode, code, message }` when it throws an object, so both are
 * read, as the market's `parseRefusal` does. Prose and unknown codes are null.
 */
export function parseAcquisitionCode(body: unknown): AcquisitionErrorCode | null {
    if (typeof body !== 'object' || body === null) return null;
    const fields = body as Record<string, unknown>;
    for (const value of [fields['code'], fields['message']]) {
        const known = ACQUISITION_ERROR_CODES.find(code => code === value);
        if (known) return known;
    }
    return null;
}

/**
 * The server's own catalog version out of a `catalog-mismatch` refusal body
 * (`{ statusCode, code, message, catalogVersion }`, #7062), so the client can
 * report which two catalogs disagreed. Null when the body names none (an
 * api-time from before #7062) or names something that is not a catalog
 * version: a malformed value is never repeated into a report.
 */
export function parseAcquisitionCatalogVersion(body: unknown): string | null {
    if (typeof body !== 'object' || body === null) return null;
    const parsed = AcquisitionCatalogVersionSchema.safeParse((body as Record<string, unknown>)['catalogVersion']);
    return parsed.success ? parsed.data : null;
}

/** Does a `catalog-mismatch` refusal say the server has not got this catalog yet (`pending`)? */
export function isCatalogPending(body: unknown): boolean {
    return typeof body === 'object' && body !== null && (body as Record<string, unknown>)['pending'] === true;
}

/** What the client asked a slot for, and what its catalog says about it. */
export interface SlotAsk {
    readonly runKey: string;
    readonly floor: number;
    readonly species: string;
    /** The catalog's dex number for `species`. */
    readonly dexNo: number;
    /** The catalog's gender rule for `species`. */
    readonly gender: AcquisitionGender;
}

/**
 * May this grant be shown as the offer (§3.1.9 step 4)? It must answer the
 * question asked — this run, this floor, this species, the dex number this
 * client has for it — and its gender must be one the species can have. A
 * grant that fails is dropped and the offer is the local one; the server
 * counts it as an abandoned slot, which is the honest cost of a disagreement.
 */
export function grantAnswersAsk(grant: AcquisitionSlotGrant, ask: SlotAsk): boolean {
    if (
        grant.runKey !== ask.runKey ||
        grant.floor !== ask.floor ||
        grant.species !== ask.species ||
        grant.dexNo !== ask.dexNo ||
        grant.slotKey === grant.acquisitionKey
    ) {
        return false;
    }
    const rule = ask.gender;
    if (rule === 'N') return grant.gender === null;
    if (rule === 'M' || rule === 'F') return grant.gender === rule;
    return grant.gender !== null;
}

/**
 * Is `entry` the Pokémon this grant was accepted as (§3.1.9 step 7)? Same
 * key, under the reserved id, with the granted species and coat, and the
 * granted gender (`null` = genderless, which the roster spells as absent).
 *
 * Deliberately strict: a recruit that has since evolved, or whose entry was
 * written by anything but `acceptGrant`, is not sealed by this grant. It
 * stays caught and unsealed — never re-skinned to match.
 *
 * `evolvedToo` takes one that has evolved since: the register files what
 * joined, and the next save moves its row forward, as for every registered
 * Pokémon. One that evolved into a species with no gender (Nincada into
 * Shedinja) has lost the granted one, and is still that Pokémon.
 */
export function grantMatchesEntry(grant: AcquisitionSlotGrant, entry: PmdRosterEntry, evolvedToo = false): boolean {
    return (
        entry.id === grant.acquisitionKey &&
        entry.acquisitionKey === grant.acquisitionKey &&
        (entry.species === grant.species || (evolvedToo && evolutionLine(entry.species).includes(grant.species))) &&
        (entry.shiny === true) === grant.shiny &&
        ((entry.gender ?? null) === grant.gender ||
            (entry.species !== grant.species && !entry.gender && speciesGenders(entry.species).length === 0))
    );
}

/**
 * Does a redemption receipt name the row this grant reserved, alive and
 * ours? Checked before anything local is touched, like `postRegistration`'s
 * receipt checks, with `'recruit'` as the origin and the gender added.
 */
export function receiptMatchesGrant(pokemon: RegisteredPokemon, grant: AcquisitionSlotGrant): boolean {
    return (
        pokemon.id === grant.acquisitionKey &&
        pokemon.status === 'active' &&
        (pokemon.holder === 'roster' || pokemon.holder === 'vault') &&
        pokemon.origin === 'recruit' &&
        pokemon.species === grant.species &&
        pokemon.dexNo === grant.dexNo &&
        pokemon.shiny === grant.shiny &&
        pokemon.gender === grant.gender
    );
}

/** `now` is `joined`, or a species the register lets a registered `joined` become. */
function isOrBecame(joined: string, now: string): boolean {
    return joined === now || registerSpeciesChange(joined, now) !== null;
}

/**
 * Is `entry` still the Pokémon this receipt was issued for (§3.1.16)? The one
 * it names, in its coat, as it joined or evolved since: the register files
 * what joined, and the next save moves its row forward.
 */
export function receiptFitsEntry(
    receipt: Pick<RecruitReceipt, 'entryId' | 'species' | 'shiny'>,
    entry: Pick<PmdRosterEntry, 'id' | 'species' | 'shiny'>,
): boolean {
    return (
        entry.id === receipt.entryId &&
        isOrBecame(receipt.species, entry.species) &&
        (entry.shiny === true) === receipt.shiny
    );
}

/** Does this row register that receipt's Pokémon, alive and ours? Asked before anything local is touched. */
export function rowRegistersReceipt(
    pokemon: RegisteredPokemon,
    receipt: Pick<RecruitReceipt, 'species' | 'shiny'>,
): boolean {
    return (
        pokemon.status === 'active' &&
        (pokemon.holder === 'roster' || pokemon.holder === 'vault') &&
        pokemon.origin === 'recruit' &&
        // A row registered earlier may have followed a save past the species that joined
        isOrBecame(receipt.species, pokemon.species) &&
        pokemon.shiny === receipt.shiny
    );
}
