import { MediaMatcher } from '@angular/cdk/layout';
import type { Provider } from '@angular/core';

/** One query's live state, with a handle to flip it mid-test. */
interface FakeQuery {
    list: MediaQueryList;
    set(matches: boolean): void;
}

/**
 * A `MediaMatcher` whose answers a spec decides.
 *
 * jsdom's own `window.matchMedia` answers `false` to everything and has no
 * way to say otherwise, so a behaviour gated on `(hover: hover)` can only
 * ever be tested in its OFF state — which is the half that does nothing.
 * Stubbing the global would work and is the thing not to do: specs share a
 * worker (`isolate: false`, CLAUDE.md), so a global left mutated is a
 * different spec file's failure. `MediaMatcher` is CDK's injectable wrapper
 * around `matchMedia`, so overriding it in `TestBed` is scoped to the one
 * injector TestBed throws away after each test.
 *
 * ```ts
 * const media = new FakeMediaMatcher({ '(hover: hover) and (pointer: fine)': true });
 * TestBed.configureTestingModule({ providers: [media.provider()] });
 * media.set(PORTRAIT_DETAIL_QUERY, true);   // rotate the phone mid-test
 * ```
 */
export class FakeMediaMatcher implements Pick<MediaMatcher, 'matchMedia'> {
    private readonly queries = new Map<string, FakeQuery>();

    constructor(private readonly initial: Record<string, boolean> = {}) {}

    provider(): Provider {
        return { provide: MediaMatcher, useValue: this };
    }

    matchMedia(query: string): MediaQueryList {
        const existing = this.queries.get(query);
        if (existing) return existing.list;
        const listeners = new Set<(event: MediaQueryListEvent) => void>();
        const state = { matches: this.initial[query] ?? false };
        const list = {
            get matches() {
                return state.matches;
            },
            media: query,
            onchange: null,
            addEventListener: (_type: string, fn: (event: MediaQueryListEvent) => void) =>
                listeners.add(fn),
            removeEventListener: (_type: string, fn: (event: MediaQueryListEvent) => void) =>
                listeners.delete(fn),
            addListener: (fn: (event: MediaQueryListEvent) => void) => listeners.add(fn),
            removeListener: (fn: (event: MediaQueryListEvent) => void) => listeners.delete(fn),
            dispatchEvent: () => true,
        } as unknown as MediaQueryList;
        this.queries.set(query, {
            list,
            set: matches => {
                state.matches = matches;
                const event = { matches, media: query } as MediaQueryListEvent;
                for (const fn of [...listeners]) fn(event);
            },
        });
        return list;
    }

    /** Flip a query and notify anything listening, as a real rotation would. */
    set(query: string, matches: boolean): void {
        this.matchMedia(query);
        this.queries.get(query)!.set(matches);
    }
}
