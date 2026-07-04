import { Dex } from '@pkmn/dex';
import { Generations } from '@pkmn/data';
import type { Data } from '@pkmn/data';

/**
 * PMD includes every real species/move regardless of the current generation's
 * game dex. The @pkmn/data default existence filter drops anything not legal
 * in the generation's own games (e.g. Rattata in gen 9 / Scarlet-Violet),
 * which silently broke stats, damage and sprites for non-SV species — the
 * damage calc fell back to flat 3–5 damage. Keep real past-gen data
 * (isNonstandard 'Past'); exclude CAP/custom/future/LGPE-only content.
 */
function pmdExists(d: Data): boolean {
    if (!d.exists) return false;
    if ('isNonstandard' in d && d.isNonstandard !== null && d.isNonstandard !== 'Past') {
        return false;
    }
    if (d.kind === 'Ability' && d.id === 'noability') return false;
    return true;
}

/** The single shared Generations instance for all PMD data lookups. */
export const pmdGenerations = new Generations(Dex, pmdExists);
