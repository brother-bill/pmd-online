import { Injectable, signal } from '@angular/core';

/** Set once the player has pinched a 3D view; the pinch hint is not shown again on this device. */
export const VIEW_3D_PINCH_LEARNED_KEY = 'pmd:view3d-pinch-learned';
/** The camera cluster folded to its toggle, kept for the next 3D view on this device. */
export const VIEW_3D_TOOLS_COLLAPSED_KEY = 'pmd:view3d-tools-collapsed';

function read(key: string): string | null {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
}

function write(key: string, value: string | null): void {
    try {
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
    } catch {
        /* Blocked storage: the root instance carries it for this session. */
    }
}

/**
 * The 3D views' touch chrome, as one device remembers it (owner 2026-11-06:
 * on a phone the camp's camera buttons took a quarter of the screen). Both
 * the camp (`Camp3dViewComponent`) and the lake (`LakesideViewComponent`)
 * read it, so a pinch learned at the pond is learned at the camp too.
 *
 * - `pinchLearned`: the player has zoomed with two fingers once. Until then
 *   a small pinch icon sits by the camera buttons (`View3dPinchHintComponent`).
 * - `toolsCollapsed`: the camera strip (the camp's and the lake's) is folded to its one toggle.
 *   It opens unfolded the first time, so the turn buttons are seen.
 *
 * Presentation only, device-local, never the save.
 */
@Injectable({ providedIn: 'root' })
export class View3dTouchService {
    private readonly _pinchLearned = signal(read(VIEW_3D_PINCH_LEARNED_KEY) !== null);
    private readonly _toolsCollapsed = signal(read(VIEW_3D_TOOLS_COLLAPSED_KEY) !== null);
    readonly pinchLearned = this._pinchLearned.asReadonly();
    readonly toolsCollapsed = this._toolsCollapsed.asReadonly();

    /** A pinch zoomed a 3D view: the hint has done its job. */
    markPinchLearned(): void {
        if (this._pinchLearned()) return;
        this._pinchLearned.set(true);
        write(VIEW_3D_PINCH_LEARNED_KEY, 'seen');
    }

    setToolsCollapsed(collapsed: boolean): void {
        this._toolsCollapsed.set(collapsed);
        write(VIEW_3D_TOOLS_COLLAPSED_KEY, collapsed ? 'collapsed' : null);
    }
}
