/**
 * Chunk loads the app starts and never awaits, still in flight: the test
 * API's chunk (`TEST_API_LOADER`'s `import()`) and RxDB's dev-mode plugin
 * (`DatabaseService`'s constructor, in a dev build). Anything else that
 * fires an `import()` and walks away belongs here too.
 *
 * Nothing in the app waits on these: `DebugToolsService.loadTestApi` installs
 * the API whenever the chunk lands, and the dev-mode plugin is added whenever
 * it lands. This exists so the unit suite can wait, the way
 * `ChatService.busReady` lets a spec wait on its lazy EventBus import.
 *
 * Why the suite has to (pointer-bump gate, Build Site Images run 43561426986,
 * 2026-11-14). `AppComponent`'s constructor calls `installTestApi()`, and a
 * spec is a dev build, so the real loader `import()`s `test-api.service.ts`
 * and its ~1,000-module graph with nobody awaiting it. Under the builder's
 * `isolate: false` that load ran on into the next spec files of the worker.
 * Vitest ends every file by rejecting the worker's pending RPCs (each file is
 * its own request under `vitest-recycling-pool.ts`, at one worker or more),
 * so a module fetch the load had in flight at a file boundary failed with
 * `EnvironmentTeardownError`. The module whose static import it was, still
 * mid-evaluation, kept that rejection as its cached promise
 * (vite's `ModuleRunner.cachedRequest`), and every later file in the worker
 * that imported `test-api.service` re-threw it at collection: two test-api
 * spec files with 0 tests and one error, naming whichever file had last
 * requested the importing chunk.
 *
 * The same happened with RxDB's dev-mode plugin (2026-12-03): every spec
 * that builds a real `DatabaseService` (22 files, most by accident through
 * a service that injects it) started that `import()`. Whichever of them
 * loaded it first in a worker could end before it landed on a busy host,
 * and the next file reported an `EnvironmentTeardownError` it had nothing
 * to do with (`home-3d-emote-particles.spec.ts`, after
 * `home-3d-a11y.spec.ts`).
 *
 * So each such load registers here, and `src/testing/worker-state.setup.ts`
 * awaits them after every test: a load a test starts ends inside that test.
 * This module imports nothing, so the setup file can read it without pulling
 * the gate's service graph into every worker ahead of the specs' `vi.mock`s.
 */
const inFlight = new Set<Promise<unknown>>();

/** Registers `load` until it settles; returns it unchanged. */
export function trackBackgroundChunkLoad<T>(load: Promise<T>): Promise<T> {
    inFlight.add(load);
    const settled = () => void inFlight.delete(load);
    // Both arms handled: the caller's own chain reports a failure; this copy
    // must not become an unhandled rejection of its own.
    load.then(settled, settled);
    return load;
}

/** How many loads are in flight right now. */
export function backgroundChunkLoadsInFlight(): number {
    return inFlight.size;
}

/**
 * Resolves once no load is in flight, including one started while waiting,
 * and never rejects (a failed load is its caller's to report). Resolves to
 * how many loads it waited for.
 */
export async function settleBackgroundChunkLoads(): Promise<number> {
    let waited = 0;
    while (inFlight.size > 0) {
        const loads = [...inFlight];
        waited += loads.length;
        await Promise.allSettled(loads);
    }
    return waited;
}
