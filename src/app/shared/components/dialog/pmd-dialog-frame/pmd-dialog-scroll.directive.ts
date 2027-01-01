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
import { UI_TEXT } from '../../../../core/services/i18n/ui-text';
import { PmdDialogFrameMotion } from './frame-height-smoother';

/**
 * The attribute every live dialog scroll region carries, whether or not it
 * currently overflows. `DialogService` reads it to find the region to scroll
 * when the focus walk has nowhere to go, and to leave regions out of the
 * "is this a one-control dialog" count its A button makes.
 */
export const PMD_SCROLL_REGION_ATTR = 'data-pmd-scroll-region';

/**
 * How much of a scroll box's top and bottom something pinned covers, in the
 * box's own px: its `scroll-padding`, which is where a phone's filled dialog
 * states its fixed title and footer. 0 and 0 anywhere else.
 */
export function pinnedInsets(box: HTMLElement): { readonly top: number; readonly bottom: number } {
    const style = getComputedStyle(box);
    return { top: parseFloat(style.scrollPaddingTop) || 0, bottom: parseFloat(style.scrollPaddingBottom) || 0 };
}

/** The height a scroll box really shows: its own, less what is pinned over it. */
export function visibleHeight(box: HTMLElement): number {
    const { top, bottom } = pinnedInsets(box);
    return Math.max(0, box.clientHeight - top - bottom);
}

/**
 * Scroll `region`, and only it, until `target` is in what it shows.
 * `scrollIntoView` would move every ancestor that scrolls as well: a phone's
 * dialog is one scrolling column, and a list or a rail inside it that brings
 * its own row into view would take the column off what the player is at.
 * A target taller than what shows stops at its top.
 */
export function revealInRegion(region: HTMLElement, target: Element): void {
    const box = region.getBoundingClientRect();
    const at = target.getBoundingClientRect();
    // Rects are screen px; scrollTop is the pane's own, before its zoom.
    const zoom = region.clientHeight > 0 && box.height > 0 ? box.height / region.clientHeight : 1;
    const pinned = pinnedInsets(region);
    const top = box.top + pinned.top * zoom;
    const under = Math.max(0, at.bottom - (box.bottom - pinned.bottom * zoom));
    const over = Math.min(at.top - top, under);
    if (over !== 0) region.scrollTop += over / zoom;
}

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
 * A dialog's scroll region carries a marker while — and only while — it owns
 * vertical scrolling. Its sibling `PmdScrollShellComponent` makes the custom
 * scrollbar the focusable, labelled control (WCAG 2.1.1); the content box
 * keeps native scrolling without becoming a tab stop.
 *
 * The bug it closes (owner, 2026-09-23): the pond's Rods & Prizes tab with no
 * tickets holds nothing that takes focus — the rods are plain rows and every
 * prize button was `disabled` — so the d-pad and the arrow keys walked
 * between the tab strip and Leave and the list below the fold could not be
 * reached at all. The custom scrollbar is the focus stop; `DialogService`
 * scrolls its associated region on Up/Down (a line), PageUp/PageDown or the
 * triggers (a page), and Home/End jump to either end.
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
 * A scrollbar on a region that does not overflow is a stop with nothing to
 * do, and it would land in EVERY dialog's walk. The shell creates its control
 * only when this directive measures overflow (a resize OR content change can
 * start or end it). The bar's COLUMN is another matter: the shell holds it
 * for as long as this directive is enabled, so the content's width never
 * changes when overflow does (`PmdScrollShellComponent`, "stable gutter").
 *
 * ## A region that already has a role keeps it
 *
 * The pond's scroller is its `role="tabpanel"`, named by its tab through
 * `aria-labelledby`. This directive preserves that role and name; plain
 * scroll hosts become labelled regions while they overflow, but never gain a
 * tab stop. The separate scrollbar points back with `aria-controls`.
 *
 * ## …measured once the frame has stopped moving
 *
 * While the frame is between heights (`PmdDialogFrameMotion.settling` — a
 * tab switch, content arriving) the region's content is expected to overflow
 * the held frame for a moment, so `overflowing` keeps the value it had and is
 * re-read when the frame settles. Held, not forced off: a cursor moving in an
 * overflowing list changes a class, which counts as a change, and the bar it
 * is scrolling must not blink out under it.
 *
 * The focus ring is the canonical one (`styles.scss`, inset gold, `:focus`)
 * and stays on the narrow scrollbar control instead of outlining the text
 * container.
 */
@Directive({
    selector: '[appPmdDialogScroll]',
    standalone: true,
    exportAs: 'appPmdDialogScroll',
    host: {
        // Literal, not built from PMD_SCROLL_REGION_ATTR: host metadata has
        // to be statically analysable. The two are pinned equal by the spec.
        '[attr.data-pmd-scroll-region]': "enabled() ? '' : null",
        '[attr.role]': "ownRole ?? (accessibleRegion() ? 'region' : null)",
        '[attr.aria-label]': "ownRole ? ownLabel : accessibleRegion() ? accessibleName() : null",
    },
})
export class PmdDialogScrollDirective {
    /** Off makes the host a plain element again (the frame's non-body modes). */
    readonly enabled = input(true, { alias: 'appPmdDialogScroll', transform: booleanAttribute });

    readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private readonly frameName = inject(PmdDialogFrameName, { optional: true });
    private readonly frameMotion = inject(PmdDialogFrameMotion, { optional: true });
    /** The last-resort region name (`UI_TEXT`: the key itself where no pack is provided). */
    private readonly text = inject(UI_TEXT);

    /** Preserve a consumer's static role and name (the pond tabpanel). */
    protected readonly ownRole = this.element.getAttribute('role');
    protected readonly ownLabel = this.element.getAttribute('aria-label');

    /** True while the content is taller than the viewport. */
    readonly overflowing = signal(false);
    protected readonly accessibleRegion = computed(() => this.enabled() && this.overflowing());

    readonly scrollTop = signal(0);
    readonly maxScrollTop = signal(0);
    private readonly nameRevision = signal(0);
    private readonly geometryRevision = signal(0);

    /** The ID used by the ARIA scrollbar control's required aria-controls. */
    readonly targetId = signal('');

    readonly valueNow = computed(() => {
        const max = this.maxScrollTop();
        return max > 0 ? Math.round((this.scrollTop() / max) * 100) : 0;
    });
    readonly valueText = computed(() => `${this.valueNow()}%`);
    readonly accessibleName = computed(() => {
        this.nameRevision();
        const labelledBy = this.element
            .getAttribute('aria-labelledby')
            ?.split(/\s+/)
            .map(id => this.element.ownerDocument.getElementById(id)?.textContent?.trim() ?? '')
            .filter(Boolean)
            .join(' ');
        return (
            this.element.getAttribute('aria-label')?.trim() ||
            labelledBy ||
            this.frameName?.value().trim() ||
            this.text('dialog_frame.content')
        );
    });

    thumbHeightPx = computed(() => {
        this.geometryRevision();
        // The bar runs between the pinned title and footer, so it is measured there.
        const viewport = visibleHeight(this.element);
        if (viewport <= 0) return 0;
        const content = this.element.scrollHeight - (this.element.clientHeight - viewport);
        return Math.min(viewport, Math.max(18, (viewport * viewport) / Math.max(viewport, content)));
    });

    thumbTopPx = computed(() => {
        const travel = Math.max(0, visibleHeight(this.element) - this.thumbHeightPx());
        const max = this.maxScrollTop();
        return max > 0 ? (this.scrollTop() / max) * travel : 0;
    });

    constructor() {
        if (!this.element.id) this.element.id = `pmd-scroll-region-${++scrollRegionId}`;
        this.targetId.set(this.element.id);

        const resize =
            typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => this.remeasure());
        const mutate =
            typeof MutationObserver === 'undefined'
                ? null
                : new MutationObserver(records => {
                      if (records.some(record => record.type === 'attributes')) {
                          this.nameRevision.update(value => value + 1);
                          this.targetId.set(this.element.id);
                      }
                      this.remeasure();
                  });
        const onScroll = () => this.remeasure();
        afterNextRender(() => {
            this.targetId.set(this.element.id);
            resize?.observe(this.element);
            mutate?.observe(this.element, {
                attributes: true,
                attributeFilter: ['aria-label', 'aria-labelledby', 'id'],
                characterData: true,
                childList: true,
                subtree: true,
            });
            this.element.addEventListener('scroll', onScroll, { passive: true });
            this.remeasure();
        });
        effect(() => {
            this.enabled();
            this.frameMotion?.settling();
            untracked(() => this.remeasure());
        });
        inject(DestroyRef).onDestroy(() => {
            resize?.disconnect();
            mutate?.disconnect();
            this.element.removeEventListener('scroll', onScroll);
        });
    }

    /**
     * Re-read the box. Called by the observers; public because jsdom has no
     * layout engine, so a spec stubs the geometry and rings this itself.
     */
    remeasure(): void {
        const max = Math.max(0, this.element.scrollHeight - this.element.clientHeight);
        this.maxScrollTop.set(max);
        this.scrollTop.set(Math.max(0, Math.min(max, this.element.scrollTop)));
        this.geometryRevision.update(value => value + 1);
        // Held while the frame settles; the effect above re-reads it after.
        if (this.frameMotion?.settling()) return;
        this.overflowing.set(this.enabled() && max > AUTO_SCROLL.overflowEpsilonPx);
    }

    setScrollTop(value: number): void {
        const max = Math.max(0, this.element.scrollHeight - this.element.clientHeight);
        this.element.scrollTop = Math.max(0, Math.min(max, value));
        this.remeasure();
    }
}

/** IDs only; not gameplay state. The browser requires a unique aria-controls target. */
let scrollRegionId = 0;
