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
 * Value: `{ "ids": ["bed"] }`.
 * Read once per page.
 */
export interface ArtPreview {
    readonly ids: ReadonlySet<string>;
}

const KEY = 'pmd:art-preview';
let cached: ArtPreview | undefined;

export function artPreview(): ArtPreview {
    if (cached) return cached;
    cached = { ids: new Set<string>() };
    if (!isDevMode() && !environment.debugHooks) return cached;
    try {
        const raw = globalThis.localStorage?.getItem(KEY);
        if (!raw) return cached;
        const parsed = JSON.parse(raw) as { ids?: unknown };
        const ids = Array.isArray(parsed.ids) ? parsed.ids.filter((id): id is string => typeof id === 'string') : [];
        cached = { ids: new Set(ids) };
    } catch {
        // A malformed value is no preview.
    }
    return cached;
}

/** Whether `modelId` is a preview candidate on this page. */
export function isArtPreview(modelId: string): boolean {
    return artPreview().ids.has(modelId);
}
