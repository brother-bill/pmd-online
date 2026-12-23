import { isDevMode } from '@angular/core';

import { environment } from '../../../../environments/environment';

/**
 * The art reset's preview switch (dev or `debugHooks` builds only, never a
 * player's): `localStorage['pmd:art-preview']` names model ids whose files
 * are CANDIDATES authored to the grid, which the preview capture serves in
 * place of the CDN's. A listed id skips every per-model correction the
 * shipped Tripo files need, so a candidate is judged as authored:
 *
 * - no forced smoothing (the file's own samplers stand, nearest included),
 * - no material grade (the one room tint, `chair_wood`'s, still applies),
 * - the registry row's scale, base offset and front yaw are ignored (the
 *   file is in world units, base at y = 0, front +Z),
 * - no fit exception row (stretch, height cap, yaw, anchor).
 *
 * - `art` gives a listed furniture id a new 2D display box (its sprite is
 *   rendered from the candidate model at 16 px a cell, so the old box drawn
 *   for the replaced sheet would squash it), and drops its turnaround.
 *
 * Value: `{ "ids": ["bed"], "art": { "bed": { "w": 32, "h": 40 } } }`.
 * Read once per page.
 */
export interface ArtPreview {
    readonly ids: ReadonlySet<string>;
    readonly art: Readonly<Record<string, { readonly w: number; readonly h: number }>>;
}

const KEY = 'pmd:art-preview';
let cached: ArtPreview | undefined;

export function artPreview(): ArtPreview {
    if (cached) return cached;
    cached = { ids: new Set<string>(), art: {} };
    if (!isDevMode() && !environment.debugHooks) return cached;
    try {
        const raw = globalThis.localStorage?.getItem(KEY);
        if (!raw) return cached;
        const parsed = JSON.parse(raw) as { ids?: unknown; art?: unknown };
        const ids = Array.isArray(parsed.ids) ? parsed.ids.filter((id): id is string => typeof id === 'string') : [];
        const art: Record<string, { w: number; h: number }> = {};
        if (parsed.art && typeof parsed.art === 'object') {
            for (const [id, box] of Object.entries(parsed.art as Record<string, { w?: unknown; h?: unknown }>)) {
                if (typeof box?.w === 'number' && typeof box.h === 'number') art[id] = { w: box.w, h: box.h };
            }
        }
        cached = { ids: new Set(ids), art };
    } catch {
        // A malformed value is no preview.
    }
    return cached;
}

/** Whether `modelId` is a preview candidate on this page. */
export function isArtPreview(modelId: string): boolean {
    return artPreview().ids.has(modelId);
}

/** The candidate 2D display box for furniture `id`, when the preview sets one. */
export function artPreviewBox(id: string): { readonly w: number; readonly h: number } | undefined {
    return artPreview().art[id];
}
