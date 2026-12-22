import { Injectable, signal } from '@angular/core';

/**
 * A button the banner shows beside Dismiss, when the line asks the player to
 * do something about it. `sign-in` opens the sign-in dialog
 * (`AuthFlowHostService.openSignIn`): the cloud save paused on a refused
 * session (`SyncService`, `CLOUD_SAVE_PAUSED_NOTICE`). `contact-support`
 * opens the issue report (`IssueReportInputService`): Pokémon registered to
 * another account, which support can move.
 */
export type TransferNoticeAction = 'sign-in' | 'contact-support';

/** One line for the banner: a `transfer.*` key and its params. */
export interface TransferNotice {
    key: string;
    params?: Record<string, string | number>;
    action?: TransferNoticeAction;
}

/**
 * The one line the travelling-Pokémon banner shows (doc 46 §5).
 *
 * Its own service, with no dependencies, because two things raise it that
 * cannot inject each other: `SyncService`, when a PUT reports Pokémon that
 * are now in brobot or Minecraft, and `BrobotTransferService`, when the
 * Twitch link flow returns to the game. The transfer service injects the sync service (a
 * send-back pushes the save first), so the sync service cannot inject it
 * back.
 *
 * A key, not a sentence: the banner resolves it at render time, so a
 * language switch while it is up re-translates it.
 */
@Injectable({ providedIn: 'root' })
export class TransferNoticeService {
    private readonly _notice = signal<TransferNotice | null>(null);
    readonly notice = this._notice.asReadonly();

    show(key: string, params?: Record<string, string | number>, action?: TransferNoticeAction): void {
        this._notice.set({ key, ...(params ? { params } : {}), ...(action ? { action } : {}) });
    }

    /**
     * Takes the line down. With a `key`, only when that line is the one up:
     * a raiser withdrawing its own line never takes another raiser's.
     */
    dismiss(key?: string): void {
        if (key !== undefined && this._notice()?.key !== key) return;
        this._notice.set(null);
    }
}
