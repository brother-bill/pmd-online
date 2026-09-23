import {
    DestroyRef,
    Directive,
    ElementRef,
    Injectable,
    afterNextRender,
    booleanAttribute,
    computed,
    effect,
    inject,
    input,
    signal,
    untracked,
} from '@angular/core';
import { AUTO_SCROLL } from '../../../config/auto-scroll.config';

/**
 * The attribute every live dialog scroll region carries, whether or not it
 * currently overflows. `DialogService` reads it to find the region to scroll
 * when the focus walk has nowhere to go, and to leave regions out of the
 * "is this a one-control dialog" count its A button makes.
 */
export const PMD_SCROLL_REGION_ATTR = 'data-pmd-scroll-region';

/**
 * The frame's accessible name, handed down to its scroll region. The frame
 * PROVIDES this (so a projected `appPmdDialogScroll` in a consumer's template
 * reaches it through the element injector, the same way a cursor list
 * reaches `PmdDialogLists`) and writes it from the same effect that names
 * the CDK container — the region is named what the dialog is named.
 */
@Injectable()
export class PmdDialogFrameName {
    readonly value = signal('');
}

/**
 * A dialog's scroll region is a focusable, labelled region while — and only
 * while — its content is taller than it is (WCAG 2.1.1).
 *
 * The bug it closes (owner, 2026-09-23): the pond's Rods & Prizes tab with no
 * tickets holds nothing that takes focus — the rods are plain rows and every
 * prize button was `disabled` — so the d-pad and the arrow keys walked
 * between the tab strip and Leave and the list below the fold could not be
 * reached at all. A scroller that can take focus is the standard remedy, and
 * `DialogService` scrolls a focused one on Up/Down (a line) and
 * PageUp/PageDown or the triggers (a page).
 *
 * `PmdDialogFrameComponent` binds it to `.frame-body` whenever the body owns
 * the scroll (`scroll="body"`), so every such dialog is covered with nothing
 * to opt into. A `scroll="child"` dialog marks its OWN scroller
 * `appPmdDialogScroll` — the frame cannot see inside projection, which is why
 * this is a slot-style marker next to `pmdDialogHeader`/`pmdDialogFooter`
 * rather than a query. `dialog-scroll-ownership.spec.ts` fails a
 * `scroll="child"` dialog that forgets it.
 *
 * ## Only while it overflows
 *
 * A tab stop on a region that does not scroll is a stop with nothing to do,
 * and it would land in EVERY dialog's walk: a confirm prompt would grow a
 * stop between its text and its buttons, and the story text box — whose pad
 * A activates its one control outright — would stop having one control. So
 * `tabindex`, `role` and the name come and go with the overflow, measured
 * the way `AutoScrollOverflowDirective` measures it (a resize OR a content
 * change can start or end it).
 *
 * ## A region that already has a role keeps it
 *
 * The pond's scroller is its `role="tabpanel"`, named by its tab through
 * `aria-labelledby`. Overwriting that with `region` + the dialog title would
 * trade the better name for a worse one, so a host with its own static
 * `role` keeps its role and its name, and only gains the tab stop — which is
 * what the ARIA tabs pattern asks of a panel with no focusable content.
 *
 * The focus ring is the canonical one (`styles.scss`, inset gold, `:focus`),
 * and the one thing styles.scss does differently for a region is NOT give it
 * the ring-clearance padding every other `[tabindex]` gets: that padding
 * appearing the moment content overflows would shift the layout it was
 * measured against.
 */
@Directive({
    selector: '[appPmdDialogScroll]',
    standalone: true,
    exportAs: 'appPmdDialogScroll',
    host: {
        // Literal, not built from PMD_SCROLL_REGION_ATTR: host metadata has
        // to be statically analysable. The two are pinned equal by the spec.
        '[attr.data-pmd-scroll-region]': "enabled() ? '' : null",
        '[attr.tabindex]': 'focusable() ? 0 : null',
        '[attr.role]': "ownRole ?? (focusable() ? 'region' : null)",
        '[attr.aria-label]': 'ownRole ? ownLabel : focusable() ? name() || null : null',
    },
})
export class PmdDialogScrollDirective {
    /** Off makes the host a plain element again (the frame's non-body modes). */
    readonly enabled = input(true, { alias: 'appPmdDialogScroll', transform: booleanAttribute });

    private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private readonly frameName = inject(PmdDialogFrameName, { optional: true });

    /** Static attributes, read before any binding runs — see the class doc. */
    protected readonly ownRole = this.el.getAttribute('role');
    protected readonly ownLabel = this.el.getAttribute('aria-label');

    /** True while the content is genuinely taller than the box. */
    readonly overflowing = signal(false);

    protected readonly focusable = computed(() => this.enabled() && this.overflowing());
    protected readonly name = computed(() => this.frameName?.value() ?? '');

    constructor() {
        const resize =
            typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => this.remeasure());
        const mutate =
            typeof MutationObserver === 'undefined'
                ? null
                : new MutationObserver(() => this.remeasure());
        afterNextRender(() => {
            resize?.observe(this.el);
            mutate?.observe(this.el, { characterData: true, childList: true, subtree: true });
            this.remeasure();
        });
        effect(() => {
            this.enabled();
            untracked(() => this.remeasure());
        });
        inject(DestroyRef).onDestroy(() => {
            resize?.disconnect();
            mutate?.disconnect();
        });
    }

    /**
     * Re-read the box. Called by the observers; public because jsdom has no
     * layout engine, so a spec stubs the geometry and rings this itself.
     */
    remeasure(): void {
        const overflow = this.el.scrollHeight - this.el.clientHeight;
        this.overflowing.set(this.enabled() && overflow > AUTO_SCROLL.overflowEpsilonPx);
    }
}
