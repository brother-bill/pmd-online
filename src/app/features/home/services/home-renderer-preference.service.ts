import { Injectable, computed, signal } from '@angular/core';

export type HomeRenderer = '2d' | '3d';

export const HOME_RENDERER_STORAGE_KEY = 'pmd:home-renderer';

/**
 * The view a player who has never chosen gets (owner playtest 2026-10-07:
 * "the 3D view should be the DEFAULT view"). It is a WISH, not a promise:
 * the editor still asks the device (`HOME_3D_DEVICE`) and stays in 2D, with
 * the reason beside its toggle, where 3D cannot be drawn.
 */
const DEFAULT_RENDERER: HomeRenderer = '3d';
const HOME_RENDERERS: readonly HomeRenderer[] = ['2d', '3d'];

/**
 * Which picture of the room walking and editing show on this device (ticket
 * #1583): the 2D room or the 3D one. Both edit.
 *
 * Presentation only: it lives in localStorage and never enters the save, a
 * home snapshot or a party message, so a visitor never inherits it.
 *
 * Nothing is stored until the player presses the toggle. Until then — and
 * for anything unreadable in storage — `renderer()` is the default, 3D, and
 * `choice()` is null; once a press has stored a choice it wins every time.
 */
@Injectable({ providedIn: 'root' })
export class HomeRendererPreferenceService {
    private readonly _choice = signal<HomeRenderer | null>(null);

    /** What this device stored, or null when the player has never chosen. */
    readonly choice = this._choice.asReadonly();

    /** The view the room and editor should open in: the stored choice, else the default. */
    readonly renderer = computed<HomeRenderer>(() => this._choice() ?? DEFAULT_RENDERER);

    constructor() {
        try {
            const stored = localStorage.getItem(HOME_RENDERER_STORAGE_KEY);
            if (stored && HOME_RENDERERS.includes(stored as HomeRenderer)) {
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
            localStorage.removeItem(HOME_RENDERER_STORAGE_KEY);
        } catch {
            /* Storage blocked — the default still applies to this session. */
        }
    }

    setRenderer(renderer: HomeRenderer): void {
        this._choice.set(renderer);
        try {
            localStorage.setItem(HOME_RENDERER_STORAGE_KEY, renderer);
        } catch {
            /* Storage full/blocked — the choice lasts for this session. */
        }
    }
}
