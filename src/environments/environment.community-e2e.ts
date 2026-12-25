import { environment as community } from './environment.community';

/**
 * The community build with the test hooks (`ng build --configuration
 * community-e2e`), for `e2e/tests/community-build.spec.ts` only. It is
 * `environment.community.ts` and nothing else but `debugHooks`, which opens
 * `__pmdTestApi` the way `environment.e2e.ts` does, so the spec can walk the
 * journey with the suite's helpers. `environment.spec.ts` pins that every
 * other value is the community build's own.
 */
export const environment = {
    ...community,
    debugHooks: true,
    /**
     * Where the purchased art packs' files are, with a slash at the end
     * (`shared/config/pack-assets.ts`); empty = the packs are off. Dev reads
     * them from this computer's own pack server. Production stays empty until
     * the owner has put the files on the CDN (`environment.spec.ts`).
     */
    packsUrl: '',
    furnitureConversion: false,
    yardPieces: false,
};
