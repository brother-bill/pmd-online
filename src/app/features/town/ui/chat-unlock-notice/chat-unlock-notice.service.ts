import { Injectable, signal } from '@angular/core';

/**
 * Whether the player has closed the square's "Chat unlocks after…" box
 * (`ChatUnlockNoticeComponent`). Memory only, for this page's session, and
 * in a service rather than the component so a game host that is built again
 * does not bring the box back.
 */
@Injectable({ providedIn: 'root' })
export class ChatUnlockNoticeService {
    private readonly _closed = signal(false);
    readonly closed = this._closed.asReadonly();

    close(): void {
        this._closed.set(true);
    }
}
