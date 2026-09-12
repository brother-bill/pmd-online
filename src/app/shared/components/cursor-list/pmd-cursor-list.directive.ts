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
import { LibGamepadButton, LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { BALANCE } from '../../config/balance.config';
import { UI_SFX_VOLUME } from '../../config/ui-sfx.config';
import { clampPage, pageCountFor } from '../../lib/roster/roster-query';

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

/** Page turning from a controller; namespaced per doc 10's two input worlds. */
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
 * - **Left/Right are declined** back to the dialog's walk. If the cursor
 *   clamps AND the list ate all four arrows, a pad user could never reach
 *   the tab strip or the Leave button — a 2.1.1 keyboard trap.
 *
 * Keyboard and pad are ONE code path: `data-pmd-arrow-owner` tells
 * `DialogService` to stop consuming the arrows, and its `forwardToArrowOwner`
 * re-dispatches the d-pad as a real `keydown` on the focused row, which
 * bubbles to this host. Only page turning needs its own pad binding (L1/R1),
 * because no key event carries it.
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
        '(keydown)': 'onKeydown($event)',
    },
})
export class PmdCursorListDirective<T> implements PmdCursorRailHost {
    readonly items = input.required<readonly T[]>({ alias: 'appPmdCursorList' });
    /**
     * Rows rendered at once. DECLARED, never measured — a PMD menu shows a
     * fixed small number of entries, and a measured window is the deliberate
     * v2 (§11 of the doc). Consumers with taller rows or a shorter frame
     * bind a smaller value; nothing scrolls, so a value too large for the
     * frame's height cap CLIPS.
     */
    readonly pageSize = input<number>(BALANCE.cursorListWindow);
    readonly ariaLabel = input('');

    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly documentRef = inject(DOCUMENT);
    private readonly gamepad = inject(LibGamepadService);
    private readonly soundFx = inject(LibSoundFxService);
    private readonly dialog = inject(DialogService);
    private readonly destroyRef = inject(DestroyRef);

    private readonly rawCursor = signal(0);
    private readonly rawOffset = signal(0);
    /** Bumped by key/pad moves only, so first paint never steals focus. */
    private readonly focusRequest = signal(0);
    private readonly rows = new Set<PmdCursorRowLike>();

    /** Set by the rail, which renders the description it points at. */
    readonly describedBy = signal('');

    readonly total = computed(() => this.items().length);

    /**
     * Clamped, so a list that SHRANK under the cursor (an item bought, a
     * Pokémon set free) can't leave it pointing past the end.
     */
    readonly cursor = computed(() =>
        Math.min(Math.max(0, this.rawCursor()), Math.max(0, this.total() - 1)),
    );

    /** Likewise clamped — a stale offset would render a blank window. */
    private readonly offset = computed(() => {
        const max = Math.max(0, this.total() - this.pageSize());
        return Math.min(Math.max(0, this.rawOffset()), max);
    });

    readonly window = computed<readonly PmdCursorSlot<T>[]>(() => {
        const offset = this.offset();
        const cursor = this.cursor();
        return this.items()
            .slice(offset, offset + this.pageSize())
            .map((item, i) => ({ item, index: offset + i, active: offset + i === cursor }));
    });

    /**
     * Reads off the CURSOR, not the offset. Edge-triggered scrolling leaves
     * the offset unaligned (rows 2–9 of 104), so an offset-derived counter
     * would say "Page 1" while showing page two's rows. "Which page-worth of
     * entries am I in" is what the player is being told.
     */
    readonly pageIndex = computed(() => Math.floor(this.cursor() / this.pageSize()));
    readonly pageCount = computed(() => pageCountFor(this.total(), this.pageSize()));

    /**
     * Offset-derived on purpose, and deliberately NOT unified with
     * `pageIndex`: these are the "is there anything above/below the window"
     * facts the chevrons assert, which is a different question from "which
     * page is the cursor on".
     */
    readonly atStart = computed(() => this.offset() === 0);
    readonly atEnd = computed(() => this.offset() + this.pageSize() >= this.total());

    constructor() {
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
                gamepad: { buttons: [LibGamepadButton.LB] },
            });
            this.gamepad.registerAction(PAD.PAGE_NEXT, {
                gamepad: { buttons: [LibGamepadButton.RB] },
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

        this.destroyRef.onDestroy(() => {
            pad.unsubscribe();
            const left = (padHolders.get(this.gamepad) ?? 1) - 1;
            padHolders.set(this.gamepad, left);
            if (left === 0) {
                this.gamepad.unregisterAction(PAD.PAGE_PREV);
                this.gamepad.unregisterAction(PAD.PAGE_NEXT);
            }
        });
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
        const size = this.pageSize();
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
                // DECLINED. DialogService listens in the capture phase and
                // has already bailed for this element, so the list cannot
                // fall through on its own — it hands the direction back.
                this.dialog.walkFocus(event.key === 'ArrowRight' ? 1 : -1);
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
        this.rawCursor.set(index);
        const size = this.pageSize();
        const offset = this.offset();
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
                return;
            }
        }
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
