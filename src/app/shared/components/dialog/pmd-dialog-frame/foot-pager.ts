import type { Signal, WritableSignal } from '@angular/core';

/** A page rail in the frame, for the footer to take in. */
export interface PmdDialogRail {
    /** The rail's host. */
    readonly element: HTMLElement;
    /** False while the rail draws nothing: one page, or the footer's shared pager speaks for it. */
    readonly shown: Signal<boolean>;
}

/** What it reads of the frame's `PmdDialogLists`. */
export interface FootPagerLists {
    /** Every rail a list of the frame draws, the footer's shared one not counted. */
    readonly rails: Signal<readonly PmdDialogRail[]>;
    readonly multiple: Signal<boolean>;
    /** Written: is a pager standing in the footer? */
    readonly footPager: WritableSignal<boolean>;
}

/** The box `element` is laid out in: past every `display: contents` wrapper. */
function layoutParent(element: Element | null): Element | null {
    let box = element;
    while (box && getComputedStyle(box).display === 'contents') box = box.parentElement;
    return box;
}

/**
 * Puts a dialog's page rail in the frame's footer (owner, 2026-12-22: "if there
 * is a lot of empty space, that the page buttons move to the footer (without
 * adding any need to scroll)").
 *
 * The rail's own element moves, and a comment holds its place, so there is one
 * pager in the dialog wherever it stands, and its focus, its announcements and
 * the description its list points at are untouched. It shares a row with what
 * the dialog projects into the footer where both fit (owner, 2026-12-31; the
 * frame's `foot-shared`), as the shared pager of a dialog with two lists does.
 * Its own row leaves the body as it enters the footer, so the list only gains
 * height and nothing new scrolls.
 *
 * It moves only while all of these hold, and goes home when one stops:
 *
 * - the dialog has exactly one rail, and that rail has something to turn;
 * - the frame is a dialog's. The home editor's palette is laid out, and its
 *   rail sized for a finger, by the panel the rail would have left;
 * - the footer is drawn, with something of the dialog's own in it. A footer
 *   that comes and goes with a notice (`quietFooter`) never takes it: the
 *   pager would jump at every notice;
 * - the footer has room under its cap for the rail as well (`max-height`), on
 *   a row of its own if it comes to that, so neither it nor the footer's own
 *   words are ever clipped;
 * - on a phone's filled screen, the footer is on the screen the list is on. A
 *   windowed body there is the whole screen and the footer is scrolled to, so
 *   its pager stays with the list;
 * - the list is on screen at all (a narrow layout can hide its column).
 *
 * With no layout to measure (jsdom) there is no room, and the rail stays home.
 */
export class FootPager {
    private moved: { readonly rail: PmdDialogRail; readonly home: Comment } | null = null;
    private readonly observer: ResizeObserver | null;
    private watched: readonly Element[] = [];

    constructor(
        private readonly foot: HTMLElement,
        private readonly lists: FootPagerLists,
        /** Is this footer one a pager may stand in: always drawn, and on the list's own screen? */
        private readonly open: () => boolean,
    ) {
        this.observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => this.place());
    }

    place(): void {
        const rails = this.lists.rails();
        const only = rails.length === 1 && !this.lists.multiple() ? rails[0]! : null;
        if (this.moved && this.moved.rail !== only) this.putBack();
        // A rail the dialog projects into the footer itself is where it belongs.
        const rail = only && (this.moved || !this.foot.contains(only.element)) ? only : null;
        if (rail) {
            const wanted = this.fits(rail);
            if (wanted && !this.moved) this.move(rail);
            else if (!wanted && this.moved) this.putBack();
        }
        this.lists.footPager.set(rails.some(entry => entry.shown() && this.foot.contains(entry.element)));
        this.watch(rail);
    }

    destroy(): void {
        this.observer?.disconnect();
        this.putBack();
    }

    private fits(rail: PmdDialogRail): boolean {
        if (!this.open() || !rail.shown()) return false;
        if (!Array.from(this.foot.children).some(child => child !== rail.element)) return false;
        // A rail with no height has no room to ask for, so no style is read for it (jsdom has no layout).
        const height = rail.element.offsetHeight;
        if (height <= 0) return false;
        const home = this.homeBox(rail);
        if (!home || home.getClientRects().length === 0) return false;
        const limit = getComputedStyle(this.foot).maxHeight;
        const cap = limit === 'none' ? Infinity : parseFloat(limit);
        // On its way in it asks for a row of its own; once there, for what the two really take.
        return this.foot.scrollHeight + (this.moved ? 0 : height) <= cap;
    }

    private homeBox(rail: PmdDialogRail): Element | null {
        return layoutParent((this.moved?.home ?? rail.element).parentElement);
    }

    private move(rail: PmdDialogRail): void {
        const home = document.createComment('page-rail');
        rail.element.before(home);
        this.moved = { rail, home };
        this.keepingFocus(rail.element, () => this.foot.prepend(rail.element));
    }

    private putBack(): void {
        const moved = this.moved;
        if (!moved) return;
        this.moved = null;
        const { element } = moved.rail;
        // A rail whose view is gone, or whose home went with its parent, must not be left in the footer.
        if (this.lists.rails().includes(moved.rail) && moved.home.isConnected) {
            this.keepingFocus(element, () => moved.home.replaceWith(element));
        } else {
            element.remove();
            moved.home.remove();
        }
    }

    /** Moving an element drops the focus inside it. */
    private keepingFocus(element: HTMLElement, move: () => void): void {
        const active = document.activeElement;
        const held = active instanceof HTMLElement && element.contains(active) ? active : null;
        move();
        held?.focus({ preventScroll: true });
    }

    /** Again whenever the footer, the rail or the list's column changes size (a hidden column is size 0). */
    private watch(rail: PmdDialogRail | null): void {
        // Nothing to watch with (jsdom): finding the list's column reads computed styles.
        if (!this.observer) return;
        const home = rail && this.homeBox(rail);
        const next = rail ? [this.foot, rail.element, ...(home ? [home] : [])] : [];
        if (next.length === this.watched.length && next.every((element, index) => element === this.watched[index])) return;
        this.watched = next;
        this.observer.disconnect();
        for (const element of next) this.observer.observe(element);
    }
}
