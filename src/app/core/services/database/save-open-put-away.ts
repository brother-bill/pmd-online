import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { isIndexedDbError } from './save-database-deleted';

/**
 * The page was put away while the save was still OPENING, and the browser
 * kept it (the back/forward cache: `pagehide` with `persisted` true). When
 * the player comes back, the page reloads.
 *
 * Measured on 2026-12-24 in Chromium 148 and WebKit 26.4 with the e2e build:
 * leaving during the boot and coming back put up "Your save couldn't be
 * opened" and sent crash reports, every time. Two things end such an open,
 * and neither can be waited out:
 *
 * - Dexie closes every connection it holds on a kept `pagehide`, the ones the
 *   open is working through included, and its `BroadcastChannel`. A database
 *   created before `pageshow` opens the channel again fails its open with
 *   `InvalidStateError`; any other call gets `DatabaseClosedError`.
 * - WebKit rejects the Web Lock the open holds (`AbortError`, "the browsing
 *   context is going away").
 *
 * Nothing has been played on a save that is not open yet, so a reload loses
 * nothing: it is the boot the player interrupted, from the start.
 *
 * **Once the save is open this does nothing.** Dexie closes the connections
 * then too, and RxDB's `autoOpen: false` keeps them closed. A write made
 * while the page is away (`PlaytimeService`'s flush on `pagehide`) is refused
 * before it starts a transaction, waits in `closedSaveGuard`, and lands when
 * the page is back and the save has reopened (`save-database-closed.ts`).
 * The closed channel rejects none of those: Dexie resolves a transaction
 * before it posts, and swallows what the post throws.
 *
 * **Do not set `Dexie.disableBfCache` instead.** It keeps the connections
 * open, and WebKit then freezes the page with the `pagehide` write's
 * transaction still running: the store stays locked, and the next page of the
 * game in that tab waits on it (same measurement).
 *
 * `DatabaseService` watches from the start of an open until the reopen has
 * its record of the documents (`SaveReopen.readAll`): before that, a reopen
 * has nothing to check against and closes the save for good.
 */
@Injectable({ providedIn: 'root' })
export class SaveOpenPutAwayService {
    private readonly page = inject(DOCUMENT).defaultView;
    private readonly reloadPage = inject(PAGE_RELOAD);
    private putAway = false;

    /** Watch one open. Returns what ends the watch; a page already put away still reloads after it. */
    watch(): () => void {
        const page = this.page;
        if (!page) return () => undefined;
        const hide = (event: PageTransitionEvent) => {
            if (!event.persisted || this.putAway) return;
            this.putAway = true;
            const show = (shown: PageTransitionEvent) => {
                if (!shown.persisted) return;
                page.removeEventListener('pageshow', show);
                this.reloadPage();
            };
            page.addEventListener('pageshow', show);
        };
        page.addEventListener('pagehide', hide);
        return () => page.removeEventListener('pagehide', hide);
    }

    /** True once the page was put away under an open: it reloads when it comes back. */
    interrupted(): boolean {
        return this.putAway;
    }

    /** Whether `error` is what such an open leaves behind, on a page about to reload. */
    absorbs(error: unknown): boolean {
        return this.putAway && isIndexedDbError(error);
    }
}
