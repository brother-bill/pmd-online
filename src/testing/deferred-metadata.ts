import {
    ɵgetAsyncClassMetadataFn as getAsyncClassMetadataFn,
    ɵsetClassMetadataAsync as setClassMetadataAsync,
    type Type,
} from '@angular/core';

/**
 * Keeps TestBed from importing a component's `@defer` dependencies just to
 * compile it, and returns the undo (call it in `afterAll`).
 *
 * A component with a `@defer` block carries an async-metadata loader
 * (`setClassMetadataAsync`, emitted in dev mode), and the FIRST
 * `compileComponents()` that sees it runs it: a dynamic import of every
 * deferred dependency, so that `TestBed.override*` can reach them.
 * `DeferBlockBehavior.Manual` does not stop it — that only holds the block's
 * own trigger. For `Cafe3dOverlayComponent` the dependency is the kitchen
 * view, and its module graph is the save database, the party session, the
 * scene service, the dungeon registry, every restaurant panel and three.js:
 * 1.5s of imports inside the file's first test when the file runs alone, over
 * the 5s default when the full suite shares the CPUs, so that test timed out
 * (2026-09-28, after an unrelated PR added spec files and changed which
 * files share a worker).
 *
 * Use it only in a spec that overrides nothing inside the deferred block and
 * never renders the block's content; that spec then never loads the chunk at
 * all. It replaces the loader with one that resolves to no dependencies, and
 * does nothing when the loader is already gone (another file in this worker
 * compiled the component first and paid for it).
 */
export function skipDeferredMetadata(component: Type<unknown>): () => void {
    const load = getAsyncClassMetadataFn(component);
    if (!load) return () => undefined;
    setClassMetadataAsync(component, () => [], () => undefined);
    return () => {
        // `load` still runs its own metadata setter; TestBed flattens the nesting.
        setClassMetadataAsync(component, () => [load() as unknown as Promise<Type<unknown>>], () => undefined);
    };
}
