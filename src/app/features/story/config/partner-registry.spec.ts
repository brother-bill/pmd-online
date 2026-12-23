import { describe, expect, it } from 'vitest';
import { PARTNER_CANDIDATES as REGISTER_PARTNERS } from '@singularity/pmd-contracts';
import { mintSpecies } from '../../../shared/lib/registry/starter-mint';
import { getPMDSpecies } from '../../../shared/lib/pokemon-data/pmd-species-adapter';
import { PARTNER_CANDIDATES } from './partner-registry';

/**
 * The partner pick offers this list and the register mints from the
 * contract's. A species only the client has is refused with a 400, which
 * drops the registration for good (`RegistryService.mint`), so the two are
 * held equal, order included.
 */
describe('PARTNER_CANDIDATES', () => {
    it("is the register's list, in the same order", () => {
        expect(PARTNER_CANDIDATES).toEqual(REGISTER_PARTNERS);
    });

    it('holds only species the register can mint, under their own dex number', () => {
        for (const species of PARTNER_CANDIDATES) {
            expect(mintSpecies(species, 'partner'), species).toEqual({ species, dexNo: getPMDSpecies(species)!.num });
        }
    });
});
