import { Injectable, computed, signal } from '@angular/core';

import type { HomeRenderer } from './home-renderer-preference.service';

export const CAMP_RENDERER_STORAGE_KEY = 'pmd:camp-renderer-v2';

/**
 * Where the opt-in preview kept the choice (ticket #3303, until 2026-11-05).
 * A choice made there was made against a 2D default, so it is dropped once,
 * unread: every device opens the camp in 3D again, and the first choice
 * after that is kept under `CAMP_RENDERER_STORAGE_KEY`.
 */
export const CAMP_RENDERER_PREVIEW_KEY = 'pmd:camp-renderer';

/**
 * The view a player who has never chosen gets on the camp: 3D (owner
 * 2026-11-05: "If specs detected are enough, we should always default to
 * the 3d view"), the room's default too (`home-renderer-preference.service.ts`).
 * "Enough" is not this service's: `Camp3dWalkService` shows the view only on
 * a camp in `CAMP_3D_TERRAINS` and a device `HOME_3D_DEVICE` passes, so
 * below that the camp is 2D whatever this says.
 */
const DEFAULT_RENDERER: HomeRenderer = '3d';
const CAMP_RENDERERS: readonly HomeRenderer[] = ['2d', '3d'];

/**
 * Which picture of the OUTDOOR plot walking shows on this device (ticket
 * #3303): the 2D camp or the 3D one. J / L3 and the dock's buttons switch
 * it and the switch is kept, so a player who picks the painted camp keeps it. A choice of its own, apart from the
 * room's: a player who likes the 3D room may still want the painted camp.
 *
 * Presentation only, like the room's: it lives in localStorage and never
 * enters the save, a home snapshot or a party message, so a visitor never
 * inherits it. Nothing is stored until the player presses the toggle (or
 * the walk chip's "2D view"); until then, and for anything unreadable in
 * storage, `renderer()` is the default and `choice()` is null.
 */
@Injectable({ providedIn: 'root' })
export class CampRendererPreferenceService {
    private readonly _choice = signal<HomeRenderer | null>(null);

    /** What this device stored, or null when the player has never chosen. */
    readonly choice = this._choice.asReadonly();

    /** The view the camp should open in: the stored choice, else the default. */
    readonly renderer = computed<HomeRenderer>(() => this._choice() ?? DEFAULT_RENDERER);

    constructor() {
        try {
            localStorage.removeItem(CAMP_RENDERER_PREVIEW_KEY);
            const stored = localStorage.getItem(CAMP_RENDERER_STORAGE_KEY);
            if (stored && CAMP_RENDERERS.includes(stored as HomeRenderer)) {
                this._choice.set(stored as HomeRenderer);
            }
        } catch {
            /* Storage may be blocked; the default stands for this session. */
        }
    }

    /** Forget this device's choice, returning to the default without storing it. */
    clearChoice(): void {
        this._choice.set(null);
        try {
            localStorage.removeItem(CAMP_RENDERER_STORAGE_KEY);
        } catch {
            /* Storage blocked — the default still applies to this session. */
        }
    }

    setRenderer(renderer: HomeRenderer): void {
        this._choice.set(renderer);
        try {
            localStorage.setItem(CAMP_RENDERER_STORAGE_KEY, renderer);
        } catch {
            /* Storage full/blocked — the choice lasts for this session. */
        }
    }
}
