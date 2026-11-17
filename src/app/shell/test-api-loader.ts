import type { Provider } from '@angular/core';
import { TEST_API_LOADER } from '../features/dev-tools/services/debug-tools.service';
import { trackTestApiChunkLoad } from '../features/dev-tools/services/test-api-chunk-loads';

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
 * (`test-api-chunk-loads.ts` says why); the app never waits on it.
 */
export function provideTestApiLoader(): Provider {
    return {
        provide: TEST_API_LOADER,
        useValue: () => trackTestApiChunkLoad(
            import('../core/services/test-api/test-api.service').then(module => module.TestApiService),
        ),
    };
}
