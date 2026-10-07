import { Injectable, signal } from '@angular/core';

export const HOME_3D_WALK_HINT_KEY = 'pmd:home-3d-walk-hint';

/** Device-local presentation state, separate from the editor's controls tip. */
@Injectable({ providedIn: 'root' })
export class Home3dWalkHintService {
    private readonly _visible = signal(false);
    private shown = false;
    readonly visible = this._visible.asReadonly();

    /** Offer only after the walk renderer reports a successful mount. */
    offer(): void {
        if (this.shown || this.seen()) return;
        this.shown = true;
        this._visible.set(true);
        try {
            localStorage.setItem(HOME_3D_WALK_HINT_KEY, 'seen');
        } catch {
            /* Blocked storage: the root instance guards this session. */
        }
    }

    dismiss(): void {
        this._visible.set(false);
    }

    private seen(): boolean {
        try {
            return localStorage.getItem(HOME_3D_WALK_HINT_KEY) !== null;
        } catch {
            return false;
        }
    }
}
