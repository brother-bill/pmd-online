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
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { InputBindingsService } from '../../../core/services/input/input-bindings.service';
import { BALANCE } from '../../config/balance.config';
import { INPUT_ACTIONS } from '../../config/input-bindings.config';
import { UI_SFX_VOLUME } from '../../config/ui-sfx.config';
import { clampPage, pageCountFor } from '../../lib/roster/roster-query';
import { measureRowFit } from './row-fit';
import { PmdDialogLists } from './pmd-dialog-lists';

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
    /** Written by the rail with the id of the description it renders. */
    readonly describedBy: WritableSignal<string>;
    pageBy(delta: 1 | -1): void;
}

/**
 * Page turning from a controller; namespaced per doc 10's two input worlds.
 *
 * On the TRIGGERS (`DIALOG_PAGE_PREV`/`NEXT`) since the tab strip took the
 * shoulders. A one-dimensional list gets no edge-paging the way the icon
 * grid does, and cannot: its window follows the cursor a row at a time, so
 * there is no "past the edge of the page" press to hang a page turn on —
 * the only clamp is the end of the whole list. The triggers are also what
 * the touch deck's L/R pills send, so this is the first time a finger can
 * page at all.
 */
const PAD = {
    PAGE_PREV: 'pmdCursorPagePrev',
    PAGE_NEXT: 'pmdCursorPageNext',
} as const;

/**
 * Live cursor lists per gamepad service. `registerAction` overwrites by
 * name on a root singleton, so two lists alive at once must not let the
 * first teardown unregister the survivor's L1/R1 binding. Keyed on the
 * SERVICE rather than the module, for the reason the sprite refcount is
 * keyed on the texture registry: a second TestBed makes a second service
 * and a process-wide count would let one spec's leak veto another's.
 */
const padHolders = new WeakMap<LibGamepadService, number>();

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
 * - The window follows **at the edge, minimally**. Centring would move the
 *   text under the cursor on every keypress.
 * - A page jump snaps the offset to a page boundary and lands the cursor on
 *   that page's first row, so the window and the counter agree afterwards.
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
 * bubbles to this host. Only page turning needs its own pad binding (the
 * triggers — see `PAD` below), because no key event carries it.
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
        // A host binding, not a stylesheet rule, so the literal string
        // "overflow-y: auto" never appears in a consumer's source and
        // dialog-scroll-ownership.spec.ts's regex audit stays honest.
        '[style.overflow]': '"hidden"',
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
     * at how many rows a dialog can show.
     *
     * Two things the consumer owes it. Rows must be pixel-uniform — that is
     * what makes one measured stride speak for all of them. And the
     * container's height must be BOUNDED by something other than this
     * list's content: a dialog frame that is content-sized gives the list
     * whatever the rows already add up to, which measures nothing. The
     * dungeon gate states a definite panel height in list mode for exactly
     * this reason.
     */
    readonly pageSize = input<number | 'auto'>('auto');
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
     * This is the same seam `PmdGridWindowDirective` spends its `(declined)`
     * output on. Stated as a mode rather than an output because there is no
     * honest way to ask an Angular output whether anybody is listening, and
     * "declined into the void" is precisely the keyboard trap above.
     */
    readonly arrowsOut = input<'walk' | 'pass'>('walk');

    protected readonly dialogLists = inject(PmdDialogLists, { optional: true });
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly documentRef = inject(DOCUMENT);
    private readonly gamepad = inject(LibGamepadService);
    private readonly soundFx = inject(LibSoundFxService);
    private readonly dialog = inject(DialogService);
    private readonly bindings = inject(InputBindingsService);
    private readonly destroyRef = inject(DestroyRef);

    private readonly rawCursor = signal(0);
    private readonly rawOffset = signal(0);
    /**
     * What `pageSize="auto"` last measured, or null before the first
     * measurement (and forever in jsdom, which has no layout: every box is
     * 0, so `remeasure` declines and the declared fallback stands).
     */
    private readonly measuredSize = signal<number | null>(null);
    /** Bumped by key/pad moves only, so first paint never steals focus. */
    private readonly focusRequest = signal(0);
    private readonly rows = new Set<PmdCursorRowLike>();

    /** The list element — a consumer asks it "is focus still inside me?". */
    readonly element = this.host.nativeElement;

    /** Set by the rail, which renders the description it points at. */
    readonly describedBy = signal('');

    readonly total = computed(() => this.items().length);

    /**
     * The window actually in force: the declared count, or the measured one
     * under `pageSize="auto"`. EVERYTHING downstream (the window slice, the
     * offset clamp, the page counter, the edge chevrons) reads this and
     * never `pageSize()` directly — a counter derived from the declared
     * number over a measured window is exactly the "Page 1 while showing
     * page two" bug doc 29 §3.1 fences.
     */
    readonly windowSize = computed(() => {
        const declared = this.pageSize();
        if (declared === 'auto') return this.measuredSize() ?? BALANCE.cursorListWindow;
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

    /** Likewise clamped — a stale offset would render a blank window. */
    private readonly offset = computed(() => {
        const max = Math.max(0, this.total() - this.windowSize());
        const offset = Math.min(Math.max(0, this.rawOffset()), max);
        // A resize must keep the cursor in the rendered window too.
        return Math.max(
            0,
            Math.min(this.cursor(), Math.max(offset, this.cursor() - this.windowSize() + 1)),
        );
    });

    readonly window = computed<readonly PmdCursorSlot<T>[]>(() => {
        const offset = this.offset();
        const cursor = this.cursor();
        return this.items()
            .slice(offset, offset + this.windowSize())
            .map((item, i) => ({ item, index: offset + i, active: offset + i === cursor }));
    });

    /**
     * Reads off the CURSOR, not the offset. Edge-triggered scrolling leaves
     * the offset unaligned (rows 2–9 of 104), so an offset-derived counter
     * would say "Page 1" while showing page two's rows. "Which page-worth of
     * entries am I in" is what the player is being told.
     */
    readonly pageIndex = computed(() => Math.floor(this.cursor() / this.windowSize()));
    readonly pageCount = computed(() => pageCountFor(this.total(), this.windowSize()));

    /**
     * Offset-derived on purpose, and deliberately NOT unified with
     * `pageIndex`: these are the "is there anything above/below the window"
     * facts the chevrons assert, which is a different question from "which
     * page is the cursor on".
     */
    readonly atStart = computed(() => this.offset() === 0);
    readonly atEnd = computed(() => this.offset() + this.windowSize() >= this.total());

    constructor() {
        const unregister = this.dialogLists?.register(this);
        this.destroyRef.onDestroy(() => unregister?.());
        // After render, not synchronously: a move that shifts the window
        // focuses a row that did not exist when the key was pressed. The
        // roving tabindex makes the cursor row the tab stop, so a move that
        // doesn't carry DOM focus is a move no screen reader hears about.
        afterRenderEffect(() => {
            if (this.focusRequest() === 0) return;
            untracked(() => this.focusCursorRow());
        });

        const holders = padHolders.get(this.gamepad) ?? 0;
        if (holders === 0) {
            this.gamepad.registerAction(PAD.PAGE_PREV, {
                gamepad: {
                    buttons: [...this.bindings.buttonsFor(INPUT_ACTIONS.DIALOG_PAGE_PREV)],
                },
            });
            this.gamepad.registerAction(PAD.PAGE_NEXT, {
                gamepad: {
                    buttons: [...this.bindings.buttonsFor(INPUT_ACTIONS.DIALOG_PAGE_NEXT)],
                },
            });
        }
        padHolders.set(this.gamepad, holders + 1);

        const pad = this.gamepad.buttonEvents().subscribe(event => {
            if (event.type !== 'down') return;
            // Pad actions are global: without this every list in the app
            // would turn its page on one press of L1.
            if (!this.host.nativeElement.contains(this.documentRef.activeElement)) return;
            if (event.action === PAD.PAGE_PREV) this.pageBy(-1);
            else if (event.action === PAD.PAGE_NEXT) this.pageBy(1);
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
                : new ResizeObserver(() => this.remeasure());
        afterRenderEffect(() => {
            // Read the rendered slice, so every render of this list checks
            // the measurement again: the first one happens while a dialog
            // is still settling (siblings above the list arrive, the rail's
            // counter takes its box) and can be a row out. Re-running is
            // safe because the box does not depend on the rows in it — the
            // set below is guarded on a change, so a stable measurement
            // stops the cycle instead of feeding it.
            this.window();
            if (!this.auto()) {
                observer?.disconnect();
                return;
            }
            observer?.disconnect();
            observer?.observe(this.host.nativeElement);
            // A loaded font or wrapped label can change row height without
            // resizing the bounded list itself.
            for (const row of Array.from(this.element.children).slice(0, 2)) {
                observer?.observe(row);
            }
            untracked(() => this.remeasure());
        });

        this.destroyRef.onDestroy(() => {
            observer?.disconnect();
            pad.unsubscribe();
            const left = (padHolders.get(this.gamepad) ?? 1) - 1;
            padHolders.set(this.gamepad, left);
            if (left === 0) {
                this.gamepad.unregisterAction(PAD.PAGE_PREV);
                this.gamepad.unregisterAction(PAD.PAGE_NEXT);
            }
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
            this.rawOffset.set(this.offset());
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

    /** One page, snapping the window to a page boundary. */
    pageBy(delta: 1 | -1): void {
        const size = this.windowSize();
        const page = clampPage(this.pageIndex() + delta, this.total(), size);
        if (page === this.pageIndex()) return;
        // Set the offset FIRST and let its clamp settle: a final page with
        // fewer than `size` entries shows the last full window instead of a
        // half-empty one, while the cursor still reads that page's number.
        this.rawOffset.set(page * size);
        this.rawCursor.set(Math.min(page * size, this.total() - 1));
        this.requestFocus();
        this.blip();
    }

    /**
     * Jump the cursor to an absolute index, pulling the window with it.
     *
     * Not `pointTo`, which moves the cursor and leaves the OFFSET where it
     * was — that is how a list ends up showing page two's rows under a
     * counter reading "Page 1" (doc 29 §3.1). Silent, because the callers
     * are state restorations ("land on the piece already in hand") rather
     * than moves the player made.
     */
    moveTo(index: number): void {
        const target = Math.min(Math.max(0, index), Math.max(0, this.total() - 1));
        if (target === this.cursor()) return;
        this.setCursor(target);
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
        switch (event.key) {
            case 'ArrowUp':
                this.moveCursor(-1);
                break;
            case 'ArrowDown':
                this.moveCursor(1);
                break;
            case 'PageUp':
                this.pageBy(-1);
                break;
            case 'PageDown':
                this.pageBy(1);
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
                if (this.arrowsOut() === 'pass') return;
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

    private setCursor(index: number): void {
        const size = this.windowSize();
        const offset = this.offset();
        this.rawCursor.set(index);
        if (index < offset) this.rawOffset.set(index);
        else if (index >= offset + size) this.rawOffset.set(index - size + 1);
        this.requestFocus();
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
    focus(): void;
}
