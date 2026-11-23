import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import type { Signal } from '@angular/core';
import { MediaMatcher } from '@angular/cdk/layout';
import { UI_PHONE_LAYOUT_QUERY, UI_SHORT_SCREEN_QUERY, UI_SHORT_WINDOW_QUERY } from '../../config/ui-scale.config';

/**
 * A device that can point AT something and keep pointing at it — a mouse, a
 * trackpad, a stylus. Both halves matter and neither is enough alone:
 * `(hover: hover)` alone is true of a phone browser emulating hover on tap,
 * and `(pointer: fine)` alone is true of some pen digitisers that have no
 * hover state at all. Together they are the only configuration where "rest
 * the pointer on a thing and read about it" is a gesture that exists.
 */
export const FINE_POINTER_QUERY = '(hover: hover) and (pointer: fine)';

/**
 * Tall and narrow: where a dialog's FOOTER is too far from its grid to read
 * an item's details from (owner, 2026-09-22 — "it is very odd on low-width,
 * tall screens because the dialog footer is far away in portrait").
 *
 * Orientation alone would be too greedy: a 1024px-wide tablet held upright
 * has a dialog whose footer is a glance away, and moving the detail above
 * the grid there would only cost a row of icons. The width bound is in real
 * viewport px — a media query is evaluated against the viewport and so is
 * untouched by the pane's `zoom: --ui-magnification`, which is the one place
 * in this app where a length does NOT need the `--ui-dialog-zoom-inv`
 * correction (shared/config/ui-scale.config.ts).
 */
export const PORTRAIT_DETAIL_QUERY = '(orientation: portrait) and (max-width: 900px)';

/**
 * The media facts a dialog's layout turns on, as signals: the two the
 * hover-detail behaviour started with, and the phone and short-screen
 * questions the tab strip and the stacked dialogs ask.
 *
 * Why a service and not a `matchMedia` call at the point of use: both
 * questions are asked by a directive AND by a template (the portrait rule
 * relocates a pane), the answers can change while a dialog is open (a phone
 * rotates, a tablet's keyboard folio attaches), and a spec has to be able to
 * say "pretend this is a phone" without stubbing a global. `MediaMatcher` is
 * CDK's injectable wrapper around `window.matchMedia`, so overriding it in
 * `TestBed` is the whole of that last one — no global left mutated for the
 * next spec file in the worker (CLAUDE.md, shared module singletons).
 *
 * `providedIn: 'root'` is a per-injector singleton, which TestBed rebuilds
 * per test, so the listeners below cannot leak across specs either.
 */
@Injectable({ providedIn: 'root' })
export class PmdPointerMediaService {
    private readonly matcher = inject(MediaMatcher);
    private readonly destroyRef = inject(DestroyRef);

    /** True while the primary pointer can hover — a mouse, not a finger. */
    readonly finePointer = trackMediaQuery(this.matcher, this.destroyRef, FINE_POINTER_QUERY);
    /** True on the tall, narrow screens whose dialog footer is far away. */
    readonly portraitDetail = trackMediaQuery(this.matcher, this.destroyRef, PORTRAIT_DETAIL_QUERY);
    /**
     * True on a phone, either way up (`UI_PHONE_LAYOUT_QUERY`): where a
     * dialog's header is too narrow to wrap a long tab strip into, so the
     * Wares counter's fourteen shelves scroll in one row instead.
     */
    readonly phone = trackMediaQuery(this.matcher, this.destroyRef, UI_PHONE_LAYOUT_QUERY);
    /**
     * True on a SHORT screen (`UI_SHORT_SCREEN_QUERY`): where a dialog folds
     * the prose over its list away so the list keeps three rows.
     */
    readonly shortScreen = trackMediaQuery(this.matcher, this.destroyRef, UI_SHORT_SCREEN_QUERY);
    /**
     * True on a short WINDOW (`UI_SHORT_WINDOW_QUERY`, 800px or less): a
     * laptop's 720p as well as a phone held sideways, where a dialog over a
     * windowed list folds its intro and its hints to give the list its rows.
     */
    readonly shortWindow = trackMediaQuery(this.matcher, this.destroyRef, UI_SHORT_WINDOW_QUERY);
}

/**
 * A live signal for one query, torn down with `destroyRef`. One function
 * rather than a copy per service because the subscribe/unsubscribe pair is
 * the easy half to get wrong: `addListener` is the deprecated spelling jsdom
 * still ships and some older WebKit builds ship ONLY, so both are attempted
 * and whichever exists is the one torn down.
 */
export function trackMediaQuery(matcher: MediaMatcher, destroyRef: DestroyRef, query: string): Signal<boolean> {
    const list = matcher.matchMedia(query);
    const state = signal(list.matches);
    const onChange = (event: MediaQueryListEvent | MediaQueryList) => state.set(event.matches);
    if (typeof list.addEventListener === 'function') {
        list.addEventListener('change', onChange);
        destroyRef.onDestroy(() => list.removeEventListener('change', onChange));
    } else if (typeof list.addListener === 'function') {
        list.addListener(onChange);
        destroyRef.onDestroy(() => list.removeListener?.(onChange));
    }
    return state.asReadonly();
}
