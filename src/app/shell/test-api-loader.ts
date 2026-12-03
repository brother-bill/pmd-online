import type { Provider } from '@angular/core';
import { TEST_API_LOADER } from '../features/dev-tools/services/debug-tools.service';
import { trackBackgroundChunkLoad } from '../shared/lib/util/background-chunk-loads';
import { loadPmdDex } from '../shared/lib/pokemon-data/pmd-generations';

/**
 * How the test API's chunk is fetched (`TEST_API_LOADER`, audit PMD-06).
 *
 * The ONE reference to `test-api.service.ts` outside its own folder, and a
 * dynamic `import()`: `test-api-chunk.spec.ts` holds both. It is here, in the
 * shell, because the test API reaches into every feature and the developer
 * gate that decides whether to load it (`DebugToolsService.installTestApi`)
 * is read by most of them; the gate asks for a loader and the shell hands it
 * one.
 *
 * Tracked so the unit suite can await a load a spec started
 * (`background-chunk-loads.ts` says why); the app never waits on it.
 *
 * The API goes up with the Pokémon dex in (`loadPmdDex`, PMD-04): its hooks
 * recruit, grant and fight from the title screen, where the dex is still a
 * chunk on its way, so a hook can never read it early.
 */
export function provideTestApiLoader(): Provider {
    return {
        provide: TEST_API_LOADER,
        useValue: () => trackBackgroundChunkLoad(
            Promise.all([import('./test-api/test-api.service'), loadPmdDex()]).then(
                ([module]) => module.TestApiService,
            ),
        ),
    };
}
