import { Injectable, signal } from '@angular/core';

export type HomeRenderer = '2d' | '3d';

export const HOME_RENDERER_STORAGE_KEY = 'pmd:home-renderer';

const DEFAULT_RENDERER: HomeRenderer = '2d';
const HOME_RENDERERS: readonly HomeRenderer[] = ['2d', '3d'];

/**
 * Which picture of the room the home editor shows on this device (ticket
 * #1583): the 2D room, where the editing happens, or the view-only 3D one.
 *
 * Presentation only, like `CafeRendererPreferenceService`: it lives in
 * localStorage and never enters the save, a home snapshot or a party
 * message, so a visitor never inherits it and a second device starts on 2D.
 * 2D is the default and the safe answer to anything unreadable.
 */
@Injectable({ providedIn: 'root' })
export class HomeRendererPreferenceService {
    private readonly _renderer = signal<HomeRenderer>(DEFAULT_RENDERER);

    readonly renderer = this._renderer.asReadonly();

    constructor() {
        try {
            const stored = localStorage.getItem(HOME_RENDERER_STORAGE_KEY);
            if (stored && HOME_RENDERERS.includes(stored as HomeRenderer)) {
                this._renderer.set(stored as HomeRenderer);
            }
        } catch {
            /* Storage may be blocked; the default remains session-local. */
        }
    }

    setRenderer(renderer: HomeRenderer): void {
        this._renderer.set(renderer);
        try {
            localStorage.setItem(HOME_RENDERER_STORAGE_KEY, renderer);
        } catch {
            /* Storage full/blocked — the choice lasts for this session. */
        }
    }
}
