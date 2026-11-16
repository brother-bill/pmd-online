import { Injectable, signal } from '@angular/core';

export const HOME_EDITOR_CONTROLS_HINT_KEY = 'pmd:home-editor-controls-hint';

/**
 * The home editor's first-time tip, "Press ? for controls" (owner playtest
 * 2026-10-07: the key list moved off the editor into the Controls dialog,
 * and a new player has to learn where it went). ONE line, once per device:
 * shown on the first editor visit, until the player dismisses it, opens
 * Controls, or closes the editor.
 *
 * A root service rather than the editor's own state because there are two
 * editors on screen in 3D — the 2D copy under the surface and the docked
 * copy — and the tip is the device's, not either copy's. It is recorded the
 * moment it is shown, so a reload mid-visit does not show it twice.
 * Presentation only, like the 2D/3D choice: localStorage, never the save.
 */
@Injectable({ providedIn: 'root' })
export class HomeEditorControlsHintService {
    private readonly _visible = signal(false);
    /** Belt for blocked storage: never twice in one session either way. */
    private shown = false;

    readonly visible = this._visible.asReadonly();

    /** The editor opened: show the tip if this device has never seen it. */
    offer(): void {
        if (this.shown || this.seen()) return;
        this.shown = true;
        this._visible.set(true);
        try {
            localStorage.setItem(HOME_EDITOR_CONTROLS_HINT_KEY, 'seen');
        } catch {
            /* Storage blocked: shown once per session instead. */
        }
    }

    /** Dismissed, Controls opened, or the editor closed. */
    dismiss(): void {
        this._visible.set(false);
    }

    private seen(): boolean {
        try {
            return localStorage.getItem(HOME_EDITOR_CONTROLS_HINT_KEY) !== null;
        } catch {
            return false;
        }
    }
}
