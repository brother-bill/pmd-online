import { RegisteredPokemonSchema } from '@singularity/pmd-contracts';
import type { CallableRoute } from '@singularity/ngx-utils';
import { z } from 'zod';
import { isRecord } from '../util/is-record';

/**
 * `POST /pmd/registry/{id}/gender`: a registered Pokémon's other gender, on
 * the server (doc 111 §4). The request names the gender it wants, so asking
 * again after a lost answer changes nothing.
 *
 * A stand-in for pmd-contracts' own `pmdRegister.pmdChangePokemonGender`,
 * `ChangeGenderRequestSchema`, `ChangeGenderResponseSchema` and
 * `REGISTER_GENDER_ERRORS`, with the same shapes, until the pmd-shared this
 * app pins has them (pmd-shared#236). Then this file's first three exports go.
 */
export const changeGenderRoute = {
    operationId: 'pmdChangePokemonGender',
    method: 'post',
    path: '/pmd/registry/{id}/gender',
    params: z.object({ id: z.uuid() }),
    body: z.object({ gender: z.enum(['M', 'F']) }),
} as const satisfies CallableRoute;

export const ChangeGenderAnswerSchema = z.object({
    pokemon: RegisteredPokemonSchema,
    /** The register held that gender before this request, as it does on a repeat. */
    alreadyChanged: z.boolean(),
});

/** The refusals, each a 409 with nothing changed, by the `code` in the body. */
const REFUSAL_CODES = {
    /** In the vault, on sale, in another game, or no longer registered. */
    'register.gender.not-on-team': 'not-on-team',
    /** Its species has no gender, or only one. */
    'register.gender.one-gender': 'one-gender',
    /** It has been in brobot or Minecraft, which keep a gender of their own for it. */
    'register.gender.travelled': 'travelled',
} as const;

/** Why the register said no; `unknown` for an answer this build has no words for. */
export type GenderChangeRefusal = (typeof REFUSAL_CODES)[keyof typeof REFUSAL_CODES] | 'unknown';

export function genderChangeRefusal(body: unknown): GenderChangeRefusal {
    const code = isRecord(body) ? body['code'] : undefined;
    return typeof code === 'string' && Object.hasOwn(REFUSAL_CODES, code) ? REFUSAL_CODES[code as keyof typeof REFUSAL_CODES] : 'unknown';
}

/**
 * What became of the request (`RegistryService.changeGender`). Only `changed`
 * lets the game write anything. `unreachable` is no answer, a 5xx, or a 429:
 * the register may have changed it all the same, and then says so with the
 * next save.
 */
export type GenderChange =
    | { kind: 'changed' | 'unreachable' | 'signed-out' }
    | { kind: 'refused'; why: GenderChangeRefusal };
