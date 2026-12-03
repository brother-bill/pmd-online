import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';

/** CDK's overlay hosts that are open as popovers: the dialogs in the top layer. */
export const OPEN_OVERLAY_POPOVERS = '.cdk-overlay-popover:popover-open';

/**
 * Full screen for the page (Settings → Interface, "Full screen"): the browser's
 * own bars go away, the way an installed app's do. It only asks the browser,
 * so the browser decides: a refusal (no user gesture, a policy) leaves the
 * page as it was, and Escape or the browser's own exit leaves full screen
 * without a call here, which `fullscreenchange` reports.
 *
 * iPhone Safari has no page full screen at all (the API is video only), so
 * `supported` is false there and the setting says to add the game to the Home
 * Screen instead, which opens it without the bars (`site.webmanifest`).
 */
@Injectable({ providedIn: 'root' })
export class FullscreenService {
    private readonly doc = inject(DOCUMENT);
    private readonly destroyRef = inject(DestroyRef);
    private readonly _active = signal(false);
    private started = false;

    /** Whether the page is full screen right now, as the browser reports it. */
    readonly active = this._active.asReadonly();

    /** Whether this browser lets a page go full screen at all. */
    get supported(): boolean {
        return typeof this.doc.documentElement.requestFullscreen === 'function'
            && this.doc.fullscreenEnabled !== false;
    }

    /**
     * Follow the browser's `fullscreenchange`, so Escape updates the setting.
     * Idempotent. The Settings dialog calls it: the only way into full screen
     * is its row, so nothing needs the listener before it first opens.
     */
    start(): void {
        if (this.started) return;
        this.started = true;
        const sync = (): void => {
            const active = !!this.doc.fullscreenElement;
            this._active.set(active);
            if (active) this.raiseOpenPopovers();
        };
        this.doc.addEventListener('fullscreenchange', sync);
        this.destroyRef.onDestroy(() => this.doc.removeEventListener('fullscreenchange', sync));
        sync();
    }

    /**
     * Put every open dialog back above the full-screen page.
     *
     * CDK 21 shows each overlay as a popover (`cdk-overlay-popover`), which
     * the browser paints in its top layer. A page entering full screen joins
     * the top layer AFTER them, so it is painted over every dialog open at
     * the time, the Settings dialog that sent it there included: the game
     * canvas covered the dialog and took its clicks. Hiding and showing a
     * popover moves it to the top of that layer again; doing it in document
     * order (CDK's open order) keeps the stack as it was. Hiding moves focus
     * out of the popover, so the focused control is focused again after.
     *
     * Only CDK's overlays: CDK never listens to a popover's own toggle events,
     * so hiding one for a moment changes nothing it tracks. Another component
     * that did listen would read the hide as a close.
     */
    private raiseOpenPopovers(): void {
        let open: Element[];
        try {
            open = Array.from(this.doc.querySelectorAll(OPEN_OVERLAY_POPOVERS));
        } catch {
            return; // no Popover API: nothing is in the top layer to cover
        }
        if (open.length === 0) return;
        const focused = this.doc.activeElement;
        for (const element of open) {
            const popover = element as HTMLElement;
            try {
                popover.hidePopover();
                popover.showPopover();
            } catch {
                /* a popover the page closed meanwhile: leave it */
            }
        }
        if (focused instanceof HTMLElement && focused !== this.doc.activeElement && focused.isConnected) {
            focused.focus({ preventScroll: true });
        }
    }

    /**
     * Enter full screen, or leave it. Resolves `true` when the browser did,
     * `false` when it refused and the page is as it was.
     *
     * Browsers grant full screen only in answer to a tap, a click or a key
     * press. A controller's button is not one: the pad reaches a control as a
     * scripted `click()` from its polling loop, so entering from a pad is
     * refused (leaving never is). The caller says so to the player.
     */
    async toggle(): Promise<boolean> {
        if (!this.supported) return false;
        const wanted = !this.doc.fullscreenElement;
        try {
            if (wanted) await this.doc.documentElement.requestFullscreen();
            else await this.doc.exitFullscreen();
        } catch {
            /* refused: the browser keeps the page as it was */
        }
        const active = !!this.doc.fullscreenElement;
        this._active.set(active);
        return active === wanted;
    }
}
