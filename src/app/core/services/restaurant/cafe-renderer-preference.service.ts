import { Injectable, signal } from '@angular/core';

export type CafeRenderer = '2d' | '3d';

export const CAFE_RENDERER_STORAGE_KEY = 'pmd:cafe-renderer';

const DEFAULT_RENDERER: CafeRenderer = '2d';
const CAFE_RENDERERS: readonly CafeRenderer[] = ['2d', '3d'];

/**
 * The last café renderer selected on this device. This is presentation-only
 * metadata: it never enters a kitchen setup, save, or multiplayer message.
 * The 2D renderer remains the safe default and its door is always explicit.
 */
@Injectable({ providedIn: 'root' })
export class CafeRendererPreferenceService {
    private readonly _renderer = signal<CafeRenderer>(DEFAULT_RENDERER);

    readonly renderer = this._renderer.asReadonly();

    constructor() {
        try {
            const stored = localStorage.getItem(CAFE_RENDERER_STORAGE_KEY);
            if (stored && CAFE_RENDERERS.includes(stored as CafeRenderer)) {
                this._renderer.set(stored as CafeRenderer);
            }
        } catch {
            /* Storage may be blocked; the default remains session-local. */
        }
    }

    setRenderer(renderer: CafeRenderer): void {
        this._renderer.set(renderer);
        try {
            localStorage.setItem(CAFE_RENDERER_STORAGE_KEY, renderer);
        } catch {
            /* Storage full/blocked — the choice lasts for this session. */
        }
    }
}
