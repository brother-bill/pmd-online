import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';

/** CDK's overlay hosts that are open as popovers: the dialogs in the top layer. */
export const OPEN_OVERLAY_POPOVERS = '.cdk-overlay-popover:popover-open';

/**
 * Full screen for the page (Settings → Interface, "Full screen", offered on
 * touch screens): the browser's own bars go away, the way an installed app's
 * do. It only asks the browser, so the browser decides: a refusal (no user
 * gesture, a policy) leaves the page as it was, and the browser's own exit
 * (a back swipe, Escape) leaves full screen without a call here, which
 * `fullscreenchange` reports.
 *
 * Two places need no row:
 * - an install Android opened full screen (`site.webmanifest`'s
 *   `display_override`). That is the display mode, not this API: the page
 *   is not `fullscreenElement` and `exitFullscreen` cannot leave it, so a
 *   row there would read Off and do nothing (`installedFullScreen`).
 * - iPhone Safari, which has no page full screen at all (the API is video
 *   only), so `supported` is false there and the setting says to add the
 *   game to the Home Screen instead; a Home Screen app is already without
 *   the bars (`installedStandalone`).
 */
@Injectable({ providedIn: 'root' })
export class FullscreenService {
    private readonly doc = inject(DOCUMENT);
    private readonly destroyRef = inject(DestroyRef);
    private readonly _active = signal(false);
    private started = false;

    /** Whether the page is full screen right now, as the browser reports it. */
    readonly active = this._active.asReadonly();

    /** Whether an install opened the game full screen (the manifest's display mode). */
    get installedFullScreen(): boolean {
        return this.displayMode('fullscreen');
    }

    /** Whether an install opened the game in its own window (Android, or iOS's Home Screen flag). */
    get installedStandalone(): boolean {
        const nav = this.doc.defaultView?.navigator as (Navigator & { standalone?: boolean }) | undefined;
        return nav?.standalone === true || this.displayMode('standalone');
    }

    private displayMode(mode: 'fullscreen' | 'standalone'): boolean {
        try {
            return this.doc.defaultView?.matchMedia?.(`(display-mode: ${mode})`).matches === true;
        } catch {
            return false;
        }
    }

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
     * Every dialog is a CDK overlay shown as a popover (`cdk-overlay-popover`,
     * see `pmd-row-menu.component.ts` for why the app relies on that), which
     * the browser paints in its top layer, in the order things joined it. A
     * page entering full screen joins it AFTER them, so it is painted over
     * every dialog open at the time, the Settings dialog that sent it there
     * included: the canvas covers the dialog and takes its clicks. Dialogs
     * opened later join after it and are fine.
     *
     * There is no API to reorder the top layer; leaving and rejoining it is
     * the only way back to the top. Measured in Chromium (2026-12-03):
     * full screen on the root, on body or on a wrapper around the game all
     * cover an open popover the same way; hiding and showing it again
     * restores it for the root and body, and nothing does for a wrapper
     * (the popover is outside the full-screen subtree). Turning popovers
     * off app-wide (`OVERLAY_DEFAULT_CONFIG`) would lose the stacking the
     * row menus and hover cards depend on. So the open ones are hidden and
     * shown again, in document order (CDK's open order), which keeps the
     * stack as it was; hiding moves focus out, so it is put back after.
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
