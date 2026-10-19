import { Injectable, signal } from '@angular/core';

/** One line for the banner: a `transfer.*` key and its params. */
export interface TransferNotice {
    key: string;
    params?: Record<string, string | number>;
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

    show(key: string, params?: Record<string, string | number>): void {
        this._notice.set(params ? { key, params } : { key });
    }

    dismiss(): void {
        this._notice.set(null);
    }
}
