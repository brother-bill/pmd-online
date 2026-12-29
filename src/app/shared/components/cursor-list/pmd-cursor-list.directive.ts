import {
    DestroyRef,
    Directive,
    ElementRef,
    afterRenderEffect,
    computed,
    inject,
    input,
    signal,
    untracked,
} from '@angular/core';
import type { Signal, WritableSignal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { Directionality } from '@angular/cdk/bidi';
import { LibSoundFxService } from '@singularity/ngx-ui';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { PageOwnerService } from '../../../core/services/input/page-owner.service';
import { BALANCE } from '../../config/balance.config';
import { UI_SFX_VOLUME } from '../../config/ui-sfx.config';
import { clampPage, pageCountFor } from '../../lib/roster/roster-query';
import { DragPage } from '../../lib/input/drag-page';
import { WheelPage } from '../../lib/input/wheel-page';
import { pinnedInsets, visibleHeight } from '../dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { measureRowFit } from './row-fit';
import { PmdDialogLists } from './pmd-dialog-lists';

/**
 * The class on the empty rows a short last page is padded with — for a
 * consumer's stylesheet or a spec to tell them from real rows.
 */
export const PMD_CURSOR_PLACEHOLDER_CLASS = 'pmd-cursor-placeholder';

/** One rendered row: the item, its ABSOLUTE index, and cursor state. */
export interface PmdCursorSlot<T> {
    item: T;
    /**
     * Position in the WHOLE list, not in the rendered window. Every ARIA
     * attribute (`aria-posinset`) and every command (`pointTo`) speaks in
     * absolute indices — a window-relative number would have a screen
     * reader announce "1 of 6" for the ninety-first dungeon.
     */
    index: number;
    active: boolean;
}

/**
 * Everything the rail needs from a list. Named as its own interface so the
 * rail is not generic in the item type — `T` never reaches it, so a
 * `PmdCursorListDirective<DungeonRow>` and a `<ShopRow>` are the same thing
 * to the chevrons.
 */
export interface PmdCursorRailHost {
    readonly total: Signal<number>;
    readonly pageIndex: Signal<number>;
    readonly pageCount: Signal<number>;
    readonly atStart: Signal<boolean>;
    readonly atEnd: Signal<boolean>;
    /**
     * There are pages after `pageCount` that nobody has counted yet: a keyset
     * list (the Trade Post Market) knows only whether there is a NEXT page,
     * never how many. The rail then says "Page 3", never "Page 3 / 4", and
     * `pageCount` is only a lower bound. Absent means the count is exact.
     */
    readonly openEnded?: Signal<boolean>;
    /** Written by the rail with the id of the description it renders. */
    readonly describedBy: WritableSignal<string>;
    pageBy(delta: 1 | -1): void;
}


/**
 * Cursor-driven list windowing — the retro answer to a scrollbar
 * (docs/design/29-retro-lists.md).
 *
 * In the games this imitates a list has no scroll position independent of
 * the cursor: you move the cursor, and when it reaches the edge the window
 * follows. The affordance for "there is more below" is a ▲/▼ chevron and a
 * page counter (`app-pmd-cursor-rail`), never a drag handle. So this
 * renders a SLICE — `window()` is `pageSize` rows out of `items()` — and
 * host-binds `overflow: hidden`. There is nothing off-window to scroll to,
 * which is what makes the scrollbar's absence structural rather than
 * cosmetic: pair it with the frame's `scroll="none"`.
 *
 * A directive, not a component, because the nine lists it has to serve
 * render wildly different rows (a dungeon row is three stacked spans, a
 * shop row is a name + price + Buy button). A component that owned row
 * markup would need a per-dialog config object; a component that PROJECTED
 * rows could not render a slice at all, since the consumer's `@for` is what
 * produces the nodes. This leaves the markup alone and still owns every
 * ARIA attribute that must not drift from the window.
 *
 * Interaction contract:
 * - **The cursor clamps, it never wraps.** `board-grid`'s reasoning (a wrap
 *   is disorienting sighted and actively misleading by announcement) plus
 *   one specific to windowing: wrapping would make "▲ is lit" and "Up does
 *   nothing" true at the same time, which is the one thing the chevrons
 *   must never do. This diverges from `DialogService`'s wrapping walk on
 *   purpose — that walk is a cycle of heterogeneous controls and a dialog
 *   has no top, whereas a list has a first item and a last item.
 * - **The window is a page, and only ever a page.** Its offset is
 *   `floor(cursor / size) × size`, so page N shows items N×size up to
 *   (N+1)×size and nothing else. Moving the cursor past the window's last
 *   row turns the whole page, never scrolls it by one. The owner, playtest
 *   2026-09-29, on the sliding window this replaced: a last page that
 *   back-filled with the previous page's tail showed the same entries on
 *   two pages, which is "confusing and hard to track".
 * - **A short last page keeps its height.** The rows it does not have are
 *   empty placeholders (`PMD_CURSOR_PLACEHOLDER_CLASS`) the directive
 *   appends itself, sized from a real row, so the dialog does not jump when
 *   the page turns. They are `aria-hidden`, inert and not rows: nothing
 *   focuses them and `aria-setsize` never counts them.
 * - A page jump lands the cursor on that page's first row (`pageKeepsRow`
 *   keeps the row instead).
 * - At the ends: no move and no sound. An edge blip on every repeat of a
 *   held key is audio spam.
 * - **Left/Right switch lists** inside a frame with multiple lists. At the
 *   outer edges they are declined back to the dialog's walk. If the cursor
 *   clamps AND the list ate all four arrows, a pad user could never reach
 *   the tab strip or the Leave button — a 2.1.1 keyboard trap. A list
 *   outside a dialog says `arrowsOut="pass"` instead and the event is left
 *   alone for its own overlay to handle.
 *
 * Keyboard and pad are ONE code path: `data-pmd-arrow-owner` tells
 * `DialogService` to stop consuming the arrows, and its `forwardToArrowOwner`
 * re-dispatches the d-pad as a real `keydown` on the focused row, which
 * bubbles to this host. Page turning (PgUp/PgDn, LT/RT) is not this host's
 * to hear at all: the list registers as a page owner (`PageOwnerService`),
 * which turns the active list of the pane input is driving whether or not
 * focus is in it — focus on the dialog's tab is the common case. Arrowing
 * past a page's edge needs no hook of its own: the page follows the cursor,
 * so it is a page turn.
 *
 * On a touch screen a SIDEWAYS swipe over the list turns one page too
 * (`DragPage`, doc 29 §3.4): left for the next page, mirrored right to left.
 * Sideways, not up and down, because a phone dialog in fill mode scrolls its
 * whole column vertically, list included, and the list keeps that pan
 * (`touch-action: pan-y`). A mouse wheel or a trackpad over a list with more
 * than one page turns ONE page per gesture (`WheelPage`): down for the next.
 */
@Directive({
    selector: '[appPmdCursorList]',
    standalone: true,
    exportAs: 'appPmdCursorList',
    host: {
        // Set here rather than left to the consumer's <ul>: these lists all
        // carry list-style: none, which drops list semantics in Safari, and
        // that is exactly the thing a consumer forgets.
        '[attr.role]': '"list"',
        '[attr.aria-label]': 'ariaLabel() || null',
        '[attr.aria-describedby]': 'describedBy() || null',
        '[attr.data-pmd-arrow-owner]': '""',
        // PMD_PAGE_OWNER_ATTR: DialogService does not also scroll this pane.
        '[attr.data-pmd-page-owner]': '""',
        // A host binding, not a stylesheet rule, so the literal string
        // "overflow-y: auto" never appears in a consumer's source and
        // dialog-scroll-ownership.spec.ts's regex audit stays honest.
        '[style.overflow]': '"hidden"',
        // A sideways touch swipe turns the page (doc 29 §3.4, `DragPage`),
        // so the browser keeps only the VERTICAL pan: a phone dialog in fill
        // mode scrolls its whole column up and down, and a list that took
        // that pan would hide the footer under it. A host binding for the
        // reason `overflow` gives: no consumer can forget it.
        '[style.touch-action]': '"pan-y"',
        // `pageSize="auto"` measures the list's OWN box, so in auto mode the
        // list must be the flex child that takes the leftover space. Set
        // here, not asked of the consumer: a list sized by its content
        // measures the window it already renders, and any transient
        // undershoot then becomes permanent (fewer rows -> shorter list ->
        // less space -> fewer rows). Growing into the container has one
        // fixed point and one failure mode — an unbounded container gives a
        // zero box, which declines the measurement and leaves the declared
        // fallback in place.
        '[style.flex]': 'auto() ? "1 1 0" : null',
        '[style.min-height]': 'auto() ? "0" : null',
        '[attr.tabindex]': 'total() === 0 ? 0 : -1',
        '(focusin)': 'dialogLists?.activate(this)',
        '(keydown)': 'onKeydown($event)',
    },
})
export class PmdCursorListDirective<T> implements PmdCursorRailHost {
    readonly items = input.required<readonly T[]>({ alias: 'appPmdCursorList' });
    /**
     * Rows rendered at once — a count, or `"auto"` to measure it.
     *
     * Available height is the default. A numeric count is an explicit opt-out
     * for an independently bounded surface; it must not be used as a guess
     * at how many rows a dialog can show. One use of it is a long list in a
     * column that scrolls (the make-room panel's storage): its page may be
     * taller than the column shows, so the wheel is left to the column, and
     * the rail, the page keys and a sideways swipe turn the pages.
     *
     * Two things the consumer owes it. Rows must be pixel-uniform — that is
     * what makes one measured stride speak for all of them. And the
     * container's height must be BOUNDED by something other than this
     * list's content: a dialog frame that is content-sized gives the list
     * whatever the rows already add up to, which measures nothing. The
     * dungeon gate states a definite panel height in list mode for exactly
     * this reason.
     *
     * `"all"` is the list that SCROLLS (the crafting window, owner
     * 2026-12-23: "the previews and right section can't be scrolled"): every
     * row is rendered, inside the consumer's own `appPmdDialogScroll` region,
     * which owns the wheel, the finger's drag and the bar. The list keeps the
     * cursor: the row under it is always brought into that region's view, and
     * a page turn (PgUp/PgDn, LT/RT) moves it by the rows the region shows.
     * There is one page, so no rail and no placeholders.
     */
    readonly pageSize = input<number | 'auto' | 'all'>('auto');
    readonly ariaLabel = input('');
    /**
     * What happens to Left/Right, which this list never uses (it is
     * one-dimensional).
     *
     * `'walk'` — the default: switch to the adjacent list in this frame,
     * or hand the direction to `DialogService.walkFocus`, so a pad can always
     * leave the list. A cursor list that CLAMPS and eats all four arrows is
     * a 2.1.1 keyboard trap, which is why this is the default rather than
     * an opt-in.
     *
     * `'pass'` — for a list that is not in a dialog at all. The home editor's
     * palette lives in an overlay over the Phaser canvas and steers the
     * placement cursor with Left/Right; there is no dialog walk to hand them
     * to, and consuming them would take a control away rather than give one
     * back. So the event is left entirely alone — not prevented, not
     * stopped — and reaches the overlay's own `document:keydown`.
     *
     * This is the same seam `PmdIconGridDirective` hands a clamped arrow to
     * `DialogService.walkFocus` through. Stated as a mode rather than an output because there is no
     * honest way to ask an Angular output whether anybody is listening, and
     * "declined into the void" is precisely the keyboard trap above.
     *
     * `'pass-all'` — `'pass'` for Up/Down too: the list keeps the cursor,
     * Home/End and the page keys, and every arrow goes to the owner. For a
     * list whose rows are laid out in 2D (the world map's nodes), where the
     * owner picks the row an arrow lands on by where it is on screen and
     * moves the cursor itself.
     */
    readonly arrowsOut = input<'walk' | 'pass' | 'pass-all'>('walk');
    /**
     * Where a page turn leaves the cursor: the new page's first row (the
     * default, every dialog list), or the SAME row of the new page — clamped
     * to its last row when a short last page does not have one.
     *
     * The dungeon ground menu's bag opts in (owner playtest 2026-10-07): it
     * turns pages with Left/Right as well as the page keys, and a sideways
     * press that also jumped the cursor to the top read as two moves for
     * one press. Every turn of this list follows it — the chevrons and the
     * triggers too — so the bag never has two meanings for "next page".
     */
    readonly pageKeepsRow = input(false);

    protected readonly dialogLists = inject(PmdDialogLists, { optional: true });
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly documentRef = inject(DOCUMENT);
    private readonly soundFx = inject(LibSoundFxService);
    private readonly dialog = inject(DialogService);
    private readonly destroyRef = inject(DestroyRef);

    private readonly rawCursor = signal(0);
    /**
     * What `pageSize="auto"` last measured, or null before the first
     * measurement (and forever in jsdom, which has no layout: every box is
     * 0, so `remeasure` declines and the declared fallback stands).
     */
    private readonly measuredSize = signal<number | null>(null);
    /** Bumped by key/pad moves only, so first paint never steals focus. */
    private readonly focusRequest = signal(0);
    private readonly rows = new Set<PmdCursorRowLike>();
    /** The placeholder nodes this directive appended to its host. */
    private readonly fillers: HTMLElement[] = [];
    /** Last inline style written to them, so an unchanged render writes none. */
    private fillerStyle = '';

    /** The list element — a consumer asks it "is focus still inside me?". */
    readonly element = this.host.nativeElement;

    /** Set by the rail, which renders the description it points at. */
    readonly describedBy = signal('');

    readonly total = computed(() => this.items().length);

    /**
     * The window actually in force: the declared count, or the measured one
     * under `pageSize="auto"`. EVERYTHING downstream (the window slice, the
     * page offset, the page counter, the placeholders, the edge chevrons)
     * reads this and never `pageSize()` directly — a counter derived from the declared
     * number over a measured window is exactly the "Page 1 while showing
     * page two" bug doc 29 §3.1 fences.
     */
    readonly windowSize = computed(() => {
        const declared = this.pageSize();
        if (declared === 'auto') return this.measuredSize() ?? BALANCE.cursorListWindow;
        if (declared === 'all') return Math.max(1, this.total());
        return Math.max(1, Math.floor(declared));
    });

    /** `pageSize="auto"`, as a signal the host bindings can read. */
    protected readonly auto = computed(() => this.pageSize() === 'auto');

    /**
     * Clamped, so a list that SHRANK under the cursor (an item bought, a
     * Pokémon set free) can't leave it pointing past the end.
     */
    readonly cursor = computed(() =>
        Math.min(Math.max(0, this.rawCursor()), Math.max(0, this.total() - 1)),
    );

    /**
     * Derived, never stored: the page the cursor is on, times the page size.
     * There is no offset state to go stale, so a list that shrank under the
     * cursor (the cursor clamps, the page follows it back) and a measured
     * size that changed (the page is recomputed from the cursor) both land
     * on a page that still has items, aligned, by construction.
     */
    private readonly offset = computed(() => this.pageIndex() * this.windowSize());

    readonly window = computed<readonly PmdCursorSlot<T>[]>(() => {
        const offset = this.offset();
        const cursor = this.cursor();
        return this.items()
            .slice(offset, offset + this.windowSize())
            .map((item, i) => ({ item, index: offset + i, active: offset + i === cursor }));
    });

    /** The page the cursor is on — which is the page on screen. */
    readonly pageIndex = computed(() => Math.floor(this.cursor() / this.windowSize()));
    readonly pageCount = computed(() => pageCountFor(this.total(), this.windowSize()));

    /** Whether there is a page before / after this one, for the chevrons. */
    readonly atStart = computed(() => this.offset() === 0);
    readonly atEnd = computed(() => this.offset() + this.windowSize() >= this.total());

    /**
     * Empty rows under a short LAST page, so it is as tall as the pages
     * before it. None on a list that fits one page: there is no taller page
     * to match, and padding a three-entry menu out to the fallback window
     * would only add blank space.
     */
    readonly placeholderCount = computed(() =>
        this.pageCount() > 1
            ? Math.max(0, this.offset() + this.windowSize() - this.total())
            : 0,
    );

    constructor() {
        const unregister = this.dialogLists?.register(this);
        this.destroyRef.onDestroy(() => unregister?.());
        // After render, not synchronously: a move that shifts the window
        // focuses a row that did not exist when the key was pressed. The
        // roving tabindex makes the cursor row the tab stop, so a move that
        // doesn't carry DOM focus is a move no screen reader hears about.
        afterRenderEffect(() => {
            if (this.focusRequest() === 0) return;
            untracked(() => {
                // Focus already on a control in the cursor's row (the gate's
                // favorite star) stays there: a re-measure asks for focus too,
                // with the cursor where it was.
                for (const row of this.rows) if (row.index() === this.cursor() && row.holdsFocus()) return;
                this.focusCursorRow();
            });
        });

        // A page owner: PgUp/PgDn and LT/RT reach this list whenever it is
        // the active one of the pane input is driving (`PageOwnerService`).
        const unpage = inject(PageOwnerService).register({
            element: this.element,
            selected: () => !this.dialogLists || this.dialogLists.active() === this,
            pageBy: direction => this.pageBy(direction),
        });

        // `pageSize="auto"`: re-measure whenever the container changes size
        // — the window, a rotation, the player's magnification preference.
        // A ResizeObserver rather than a render hook, because none of those
        // are renders of THIS list. Absent in jsdom, where there is no
        // layout to observe anyway; `remeasure` declines a zero-height box,
        // so the declared fallback stands there.
        const observer =
            typeof ResizeObserver === 'undefined'
                ? null
                : new ResizeObserver(() => {
                      this.syncPlaceholders();
                      if (this.auto()) this.remeasure();
                  });
        afterRenderEffect(() => {
            // Read the rendered slice, so every render of this list checks
            // the measurement again: the first one happens while a dialog
            // is still settling (siblings above the list arrive, the rail's
            // counter takes its box) and can be a row out. Re-running is
            // safe because the box does not depend on the rows in it — the
            // set below is guarded on a change, so a stable measurement
            // stops the cycle instead of feeding it.
            this.window();
            const fillers = this.placeholderCount();
            const auto = this.auto();
            untracked(() => {
                observer?.disconnect();
                if (auto) observer?.observe(this.host.nativeElement);
                // A loaded font or wrapped label can change row height
                // without resizing the bounded list itself — and without a
                // render, so the placeholders copying that height need the
                // same observer.
                if (auto || fillers > 0) {
                    for (const row of Array.from(this.element.children).slice(0, 2)) {
                        observer?.observe(row);
                    }
                }
                // Before measuring: with one real row on the page, the second
                // child the measurement reads is a placeholder.
                this.syncPlaceholders();
                if (auto) this.remeasure();
            });
        });

        // `pageSize="all"`: the cursor's row is in the region's view after
        // every move, and after the list becomes another list.
        afterRenderEffect(() => {
            if (this.pageSize() !== 'all') return;
            this.items();
            const cursor = this.cursor();
            untracked(() => this.revealRow(cursor));
        });

        // A sideways touch swipe turns one page, as a ▲/▼ tap does: focus
        // follows only when it was already in the list (`requestFocus`), and
        // the lift's click presses no row (doc 29 §3.4).
        const dir = inject(Directionality, { optional: true });
        const unswipe = new DragPage({
            // A list that scrolls is dragged up and down; sideways is nobody's.
            pageBy: step => { if (this.pageSize() !== 'all') this.pageBy(step); },
            minPx: BALANCE.listDragPageMinPx,
            rightToLeft: () => dir?.value === 'rtl',
        }).attach(this.element);
        // The wheel turns one page per gesture the same way (Discord QoL
        // request 2026-12-18), and leaves a list of one page to the column.
        const unwheel = new WheelPage({
            pageBy: step => this.pageBy(step),
            gapMs: BALANCE.listWheelGapMs,
            paged: () => this.pageCount() > 1 && !this.inScrollingColumn(),
        }).attach(this.element);

        this.destroyRef.onDestroy(() => {
            observer?.disconnect();
            unpage();
            unswipe();
            unwheel();
        });
    }

    /**
     * How many rows fit in the box the container gave this list. The pixel
     * traps live in `measureRowFit` (shared with the register's grid
     * window); what is local here is why the answer cannot spiral.
     *
     * The box comes from `flex: 1 1 0` (the host binding above), so it is
     * what the container had left, not what the rows add up to. Rendering
     * fewer rows therefore does not shrink the box that produced the
     * number, and the measurement has one fixed point. The consumer's side
     * of that bargain is a container with a bounded height; give it a
     * content-sized one and the box is zero, the measurement declines, and
     * the declared fallback stands — wrong, but visibly and consistently
     * wrong rather than silently ratcheting down to a single row.
     */
    private remeasure(): void {
        const fits = measureRowFit(this.host.nativeElement);
        if (fits !== null && fits !== this.measuredSize()) {
            this.requestFocus();
            this.measuredSize.set(fits);
        }
    }

    // ─── Commands ───

    /** One row, clamped: at an end nothing moves and nothing sounds. */
    moveCursor(delta: 1 | -1): void {
        const next = this.cursor() + delta;
        if (next < 0 || next >= this.total()) return;
        this.setCursor(next);
        this.blip();
    }

    /** One page, landing on its first row (or the same row — `pageKeepsRow`). */
    pageBy(delta: 1 | -1): void {
        if (this.pageSize() === 'all') {
            const target = Math.min(Math.max(0, this.cursor() + delta * this.rowsInView()), Math.max(0, this.total() - 1));
            if (target === this.cursor()) return;
            this.setCursor(target);
            this.blip();
            return;
        }
        const size = this.windowSize();
        const page = clampPage(this.pageIndex() + delta, this.total(), size);
        if (page === this.pageIndex()) return;
        const row = this.pageKeepsRow() ? this.cursor() - this.offset() : 0;
        this.rawCursor.set(Math.min(page * size + row, this.total() - 1));
        this.requestFocus();
        this.blip();
    }

    /**
     * Jump the cursor to an absolute index, pulling the window with it.
     *
     * Not `pointTo`, which is for a row already on screen and does not take
     * focus. Silent, because the callers are state restorations ("land on
     * the piece already in hand") rather than moves the player made.
     */
    moveTo(index: number): void {
        const target = Math.min(Math.max(0, index), Math.max(0, this.total() - 1));
        if (target === this.cursor()) return;
        this.setCursor(target);
    }

    /**
     * A move the PLAYER made to a row the owner picked — a `'pass-all'`
     * list's arrow, aimed by where the rows are on screen. `moveTo` with the
     * navigate blip, and like every move the list makes itself, nothing at
     * all when it would not move.
     */
    stepTo(index: number): void {
        if (index < 0 || index >= this.total() || index === this.cursor()) return;
        this.setCursor(index);
        this.blip();
    }

    /** Home / End. */
    toEdge(edge: -1 | 1): void {
        if (this.total() === 0) return;
        const target = edge === 1 ? this.total() - 1 : 0;
        if (target === this.cursor()) return;
        this.setCursor(target);
        this.blip();
    }

    /**
     * Move the cursor WITHOUT taking focus — for `(focus)` and mouse hover,
     * where focus is already where it belongs. Tabbing or clicking into the
     * middle of the list keeps the cursor in sync this way.
     */
    pointTo(index: number): void {
        if (index === this.cursor()) return;
        this.rawCursor.set(index);
    }

    /** True while DOM focus is on one of this list's rows. */
    holdsFocus(): boolean {
        return this.element.contains(this.documentRef.activeElement);
    }

    /**
     * Put DOM focus on the cursor row from OUTSIDE the list.
     *
     * The internal moves never need this — they only pull focus when it was
     * already inside (a chevron tap must not yank it off the ▼). A consumer
     * that drives the list from a document-level key or pad handler does: the
     * home editor opens by destroying the button that had focus, so its first
     * arrow press arrives with focus on `<body>` and has to ENTER the list at
     * the cursor rather than step past it.
     */
    focusCursor(): void {
        this.focusCursorRow();
    }

    // ─── Row registry (how the list finds the node to focus) ───

    registerRow(row: PmdCursorRowLike): void {
        this.rows.add(row);
    }

    unregisterRow(row: PmdCursorRowLike): void {
        this.rows.delete(row);
    }

    // ─── Internals ───

    protected onKeydown(event: KeyboardEvent): void {
        // The page keys are not here: `PageOwnerService` hears them for the
        // whole pane, focus in this list or not.
        switch (event.key) {
            case 'ArrowUp':
            case 'ArrowDown':
                if (this.arrowsOut() === 'pass-all') return;
                this.moveCursor(event.key === 'ArrowUp' ? -1 : 1);
                break;
            case 'Home':
                this.toEdge(-1);
                break;
            case 'End':
                this.toEdge(1);
                break;
            case 'ArrowLeft':
            case 'ArrowRight':
                // DECLINED, one of two ways (see `arrowsOut`). In a dialog,
                // DialogService listens in the capture phase and has already
                // bailed for this element, so the list cannot fall through on
                // its own — it hands the direction back. Outside one there is
                // no walk to hand it to, and the right answer is to touch the
                // event at all: leave it to bubble.
                if (this.arrowsOut() !== 'walk') return;
                {
                    const direction = event.key === 'ArrowRight' ? 1 : -1;
                    if (!this.dialogLists?.switchFrom(this, direction)) {
                        this.dialog.walkFocus(direction);
                    } else {
                        this.blip();
                    }
                }
                break;
            default:
                // Enter/Space belong to the focused row button; intercepting
                // them here would double-fire the activation.
                return;
        }
        event.preventDefault();
        event.stopPropagation();
    }

    /** The page follows on its own: the offset is derived from the cursor. */
    private setCursor(index: number): void {
        this.rawCursor.set(index);
        this.requestFocus();
    }

    /**
     * Keep `placeholderCount()` empty rows at the END of the host, each the
     * size of a real row.
     *
     * The directive writes them, not the consumer: twenty-odd lists render
     * wildly different rows, and a placeholder a consumer can forget is a
     * dialog that jumps on its last page. Appended after Angular's own
     * nodes, so the rows the consumer's loop inserts (always before its
     * anchor comment) stay above them.
     *
     * Sized from the first real row with the two geometry reads
     * `measureRowFit` trusts — `offsetHeight` and the computed margins, in
     * the row's own layout px, so a zoomed pane agrees with itself — and
     * everything else a consumer's row rule might give an li (padding,
     * border, a flex factor, a min-height) is zeroed inline. Invisible, not
     * merely blank: `visibility: hidden` also takes them out of hit testing
     * and the accessibility tree, and `aria-hidden` + `inert` say so twice.
     */
    private syncPlaceholders(): void {
        const count = this.placeholderCount();
        const host = this.element;
        while (this.fillers.length > count) this.fillers.pop()?.remove();
        if (count === 0) return;
        const tag = host.tagName === 'UL' || host.tagName === 'OL' ? 'li' : 'div';
        while (this.fillers.length < count) {
            const filler = this.documentRef.createElement(tag);
            filler.className = PMD_CURSOR_PLACEHOLDER_CLASS;
            filler.setAttribute('aria-hidden', 'true');
            filler.setAttribute('inert', '');
            this.fillers.push(filler);
        }

        const row = Array.from(host.children).find(
            child => !child.classList.contains(PMD_CURSOR_PLACEHOLDER_CLASS),
        ) as HTMLElement | undefined;
        const rowStyle = row ? this.documentRef.defaultView?.getComputedStyle(row) : undefined;
        const style =
            `box-sizing: border-box; height: ${row?.offsetHeight ?? 0}px; ` +
            'min-height: 0; max-height: none; padding: 0; border: 0; ' +
            `margin: ${rowStyle?.marginTop || '0px'} 0 ${rowStyle?.marginBottom || '0px'}; ` +
            'flex: none; list-style: none; visibility: hidden; pointer-events: none;';
        const restyle = style !== this.fillerStyle;
        this.fillerStyle = style;

        // Only touch the DOM when something moved: the dialog frame's height
        // smoother watches this subtree, and a no-op re-append is still a
        // mutation it would have to wait out.
        const tail = Array.from(host.children).slice(-count);
        const inPlace = tail.length === count && tail.every((el, i) => el === this.fillers[i]);
        for (const filler of this.fillers) {
            if (restyle || !filler.style.cssText) filler.style.cssText = style;
            if (!inPlace) host.appendChild(filler);
        }
    }

    /**
     * Pull DOM focus to the cursor row — but only if focus was already
     * INSIDE the list. A key press or a pad page-turn always satisfies that
     * (the event reached here from a focused row). A chevron TAP does not,
     * and must not: yanking focus off the ▼ button the player just pressed
     * means they cannot press it twice.
     */
    private requestFocus(): void {
        if (!this.host.nativeElement.contains(this.documentRef.activeElement)) return;
        this.focusRequest.update(n => n + 1);
    }

    private focusCursorRow(): void {
        const cursor = this.cursor();
        for (const row of this.rows) {
            if (row.index() === cursor) {
                row.focus();
                if (!this.holdsFocus()) this.element.focus();
                return;
            }
        }
        // Empty lists (or a list whose rows are all disabled) still need a
        // focus destination, so Left/Right can leave them on a controller.
        this.element.focus();
    }

    /** A list with a declared count, in a column that scrolls it: the wheel is the column's. */
    private inScrollingColumn(): boolean {
        return typeof this.pageSize() === 'number' && this.scroller() !== null;
    }

    /** The scroll region the list stands in. */
    private scroller(): HTMLElement | null {
        return this.element.closest<HTMLElement>('[data-pmd-scroll-region]');
    }

    /** Whole rows the scroll region shows at once: a page of a `pageSize="all"` list. */
    private rowsInView(): number {
        const [first, second] = Array.from(this.element.children);
        const stride = first && second ? second.getBoundingClientRect().top - first.getBoundingClientRect().top : 0;
        const region = this.scroller();
        const box = region?.getBoundingClientRect().height ?? 0;
        const height = region && region.clientHeight > 0 ? (box * visibleHeight(region)) / region.clientHeight : box;
        // No layout to measure (jsdom): the declared fallback.
        return stride > 0 && height > 0 ? Math.max(1, Math.floor(height / stride)) : BALANCE.cursorListWindow;
    }

    /**
     * Scroll the region, and only the region, until row `index` is in view.
     * `scrollIntoView` would move every ancestor that scrolls as well: a
     * phone's dialog is one scrolling column, and choosing a tab would push
     * the tabs off it.
     */
    private revealRow(index: number): void {
        const region = this.scroller();
        const row = this.element.children[index];
        if (!region || !row) return;
        const box = region.getBoundingClientRect();
        const at = row.getBoundingClientRect();
        // Rects are screen px; scrollTop is the pane's own, before its zoom.
        const zoom = region.clientHeight > 0 ? box.height / region.clientHeight : 1;
        const pinned = pinnedInsets(region);
        const top = box.top + pinned.top * zoom;
        const over = at.top < top ? at.top - top : Math.max(0, at.bottom - (box.bottom - pinned.bottom * zoom));
        if (over !== 0) region.scrollTop += over / zoom;
    }

    /** The same navigate blip the dialog walk and the game menus play. */
    private blip(): void {
        this.soundFx.play('menuSelect', { volume: UI_SFX_VOLUME.menuNav });
    }
}

/**
 * What the list needs from a row, so the two directives don't have to import
 * each other (the row already injects the list).
 */
export interface PmdCursorRowLike {
    index(): number;
    /** DOM focus is on the row or on any control in it. */
    holdsFocus(): boolean;
    focus(): void;
}
