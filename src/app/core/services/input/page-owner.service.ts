import { DestroyRef, Injectable, inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { DIALOG_PAGE_ACTIONS, INPUT_ACTIONS } from '../../../shared/config/input-bindings.config';
import { acceptsTypedText } from '../../../shared/lib/input/typed-text';
import { DialogService } from '../dialog/dialog.service';
import { DialogPageInputService } from './dialog-page-input.service';
import type { PageDirection } from './dialog-page-input.service';
import { InputBindingsService } from './input-bindings.service';

/**
 * Something a page input can turn: a cursor list, an icon grid, an external
 * pager (`appPmdPager`). Those three also carry `data-pmd-page-owner`
 * (`PMD_PAGE_OWNER_ATTR`) on `element`, which is how `DialogService` knows
 * not to scroll the same pane on the same press. (The 3D room's camera is
 * the one owner that turns nothing — it reads the triggers as its zoom —
 * and it lives in a self-driven surface DialogService never pages.)
 */
export interface PageOwner {
    /** What "focus is in it" and "it is in the pane" are measured against. */
    readonly element: HTMLElement;
    /**
     * False while the frame this owner shares with other lists has another
     * one selected (`PmdDialogLists.active()`). Left out, it is always
     * eligible.
     */
    selected?(): boolean;
    /** One page. Moves DOM focus only if focus was already inside (doc 29 §3.2). */
    pageBy(direction: PageDirection): void;
}

/**
 * A surface that is not a CDK pane and not a claim, but owns the input while
 * `live()` says so: the hub's Tab menu, the 2D home editor, the world map.
 * Each of them already reads its own keys and pad over the canvas and keeps
 * DOM focus where it is, so a claim (which would switch the dialog bridges on
 * for it) is the larger change; this is only "page owners in here are the
 * ones being spoken to".
 */
export interface PageOverlay {
    readonly element: HTMLElement;
    live(): boolean;
}

/**
 * The ONE rule for who answers a page input — `DIALOG_PAGE_*`, PgUp/PgDn on
 * the keyboard and LT/RT (`DialogPageInputService`) on a pad:
 *
 * **the active page owner of the pane that is driving input.**
 *
 * - The PANE is `DialogService.inputPane()` (the top dialog, or the newest
 *   claimed panel over it); else the newest live overlay registered here.
 *   So of two stacked dialogs only the top one pages, and a row menu or a
 *   hover card that has claimed the pad stops the list under it paging.
 * - ACTIVE is the owner holding DOM focus; else the one its frame has
 *   selected (`PmdDialogLists.active()`); else the first in the pane.
 *   Focus on a tab, a filter or the Close button therefore still pages the
 *   list the player is looking at — before 2026-10-12 the list paged only
 *   once the player had clicked into it, and every tabbed dialog opens with
 *   focus on its tab.
 * - With no pane at all (the dungeon ground menu, the `?debug` gallery) only
 *   an owner holding focus answers: the document is the pane, and focus is
 *   the only thing that says which list in it is meant.
 *
 * Owners register here instead of each filtering a global stream (three
 * filters with three answers was the bug). An inactive tab's list is not
 * instantiated, so it is never in the registry at all.
 *
 * The keyboard half listens on the document in the BUBBLE phase and skips a
 * prevented event, so a control that gives the same key a meaning of its own
 * (the quantity spinbuttons' ±10, the Play Yard board) has already spent it,
 * and so has `DialogService`'s scroll paging in a pane with no owner. Text
 * fields keep their keys.
 */
@Injectable({ providedIn: 'root' })
export class PageOwnerService {
    private readonly documentRef = inject(DOCUMENT);
    private readonly dialogs = inject(DialogService);
    private readonly bindings = inject(InputBindingsService);

    private readonly owners = new Set<PageOwner>();
    private readonly overlays: PageOverlay[] = [];

    constructor() {
        const pad = inject(DialogPageInputService)
            .turns()
            .subscribe(direction => this.turn(direction));
        this.documentRef.addEventListener('keydown', this.onKeydown);
        // Off again with the injector, for the reason DialogService gives:
        // a spec worker shares one jsdom document across TestBeds.
        inject(DestroyRef).onDestroy(() => {
            pad.unsubscribe();
            this.documentRef.removeEventListener('keydown', this.onKeydown);
        });
    }

    /** Take part in paging until the returned function is called. */
    register(owner: PageOwner): () => void {
        this.owners.add(owner);
        return () => this.owners.delete(owner);
    }

    /** Count an overlay as a pane while it is live (`PageOverlay`). */
    holdOverlay(overlay: PageOverlay): () => void {
        this.overlays.push(overlay);
        return () => {
            const index = this.overlays.indexOf(overlay);
            if (index >= 0) this.overlays.splice(index, 1);
        };
    }

    /** Turn the active owner's page. False when nobody is spoken to. */
    turn(direction: PageDirection): boolean {
        const owner = this.active();
        if (!owner) return false;
        owner.pageBy(direction);
        return true;
    }

    /** Who a page input would go to right now, or null. */
    active(): PageOwner | null {
        const pane = this.pane();
        const focus = this.documentRef.activeElement;
        const candidates = [...this.owners].filter(owner =>
            pane ? pane.contains(owner.element) : owner.element.contains(focus),
        );
        if (candidates.length === 0) return null;
        const focused = candidates.filter(owner => owner.element.contains(focus));
        // Innermost: an owner nested in another is the more specific answer.
        if (focused.length > 0) {
            return focused.reduce((a, b) => (a.element.contains(b.element) ? b : a));
        }
        const selected = candidates.filter(owner => owner.selected?.() ?? true);
        return firstInDocument(selected.length > 0 ? selected : candidates);
    }

    private pane(): HTMLElement | null {
        const driven = this.dialogs.inputPane();
        if (driven) return driven;
        for (let i = this.overlays.length - 1; i >= 0; i--) {
            if (this.overlays[i].live()) return this.overlays[i].element;
        }
        return null;
    }

    private readonly onKeydown = (event: KeyboardEvent): void => {
        if (event.defaultPrevented || event.isComposing) return;
        const page = this.bindings.actionFor(event, DIALOG_PAGE_ACTIONS);
        if (!page || acceptsTypedText(event.target)) return;
        // The default action only, never the dispatch — Phaser's window
        // listener skips a prevented key, and its `Key.isDown` must still see
        // the keyup (scope-phaser-keyboard.ts).
        if (this.turn(page === INPUT_ACTIONS.DIALOG_PAGE_NEXT ? 1 : -1)) event.preventDefault();
    };
}

function firstInDocument(owners: readonly PageOwner[]): PageOwner {
    return owners.reduce((a, b) =>
        a.element.compareDocumentPosition(b.element) & Node.DOCUMENT_POSITION_PRECEDING ? b : a,
    );
}
