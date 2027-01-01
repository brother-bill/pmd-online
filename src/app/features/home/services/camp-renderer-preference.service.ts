import { Injectable, computed, signal } from '@angular/core';

export type HomeRenderer = '2d' | '3d';

/** Where the choice was kept while there was one, until 2026-12-21; and before that, until 2026-11-05. */
export const CAMP_RENDERER_STORAGE_KEY = 'pmd:camp-renderer-v2';
export const CAMP_RENDERER_PREVIEW_KEY = 'pmd:camp-renderer';
/** The old rooms' own choice, until 2026-12-21. */
export const HOME_RENDERER_STORAGE_KEY = 'pmd:home-renderer';

/**
 * Which picture of the outdoor plot is wanted: always the 3D one (owner
 * 2026-12-21: "get rid of 2d view for everyone"; its furniture is 3D models,
 * and 2D is not drawn for them). 2D is only what a device gets that cannot
 * draw 3D, or where 3D failed: `HOME_3D_DEVICE` and the walk service's `held`
 * say so, never a choice.
 *
 * A choice of 2D stored by an older build is dropped unread, or that player
 * would never leave it. `setRenderer` is for the e2e suite, whose software
 * renderer draws 2D scenes many times faster (`__pmdTestApi.resetGame`), and
 * for the way back out of that; it lasts for the page.
 */
@Injectable({ providedIn: 'root' })
export class CampRendererPreferenceService {
    private readonly _choice = signal<HomeRenderer | null>(null);

    /** What a test pinned, or null: nothing else ever does. */
    readonly choice = this._choice.asReadonly();
    readonly renderer = computed<HomeRenderer>(() => this._choice() ?? '3d');

    constructor() {
        try {
            for (const key of [CAMP_RENDERER_STORAGE_KEY, CAMP_RENDERER_PREVIEW_KEY, HOME_RENDERER_STORAGE_KEY]) localStorage.removeItem(key);
        } catch {
            /* Storage may be blocked; then nothing is stored in it either. */
        }
    }

    clearChoice(): void {
        this._choice.set(null);
    }

    setRenderer(renderer: HomeRenderer): void {
        this._choice.set(renderer);
    }
}
