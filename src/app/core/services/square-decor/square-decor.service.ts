import { Injectable, inject } from '@angular/core';
import { SquarePaintingService } from '../square-painting/square-painting.service';
import {
    SQUARE_CLOUD_SHADOW,
    SQUARE_V3_DECOR_MANIFEST,
} from '../../../shared/config/square-painting.config';
import { parseSquareDecorManifest } from '../../scenes/hub-world/square-decor';
import type { SquareDecorManifest } from '../../scenes/hub-world/square-decor';

/**
 * The v3 square's decor manifest, fetched once a session (owner
 * 2026-10-20, `square-decor.ts`).
 *
 * The operator publishes it by hand beside the paintings, after them, so for
 * a while it will not exist at all, and that is not an error: a 404 is "no
 * decor yet" and the square draws exactly what it drew before. A 404 is
 * kept for the session, so a square entry never asks twice (a reload asks
 * again, which is how a file uploaded mid-session gets picked up, like
 * `SquarePaintingService`'s pair). A request that got no answer at all is
 * not a 404 and is asked again on the next entry.
 *
 * The cloud shadow is the same: the scene says when its texture did not
 * arrive, and no later entry asks for it again this session.
 */
@Injectable({ providedIn: 'root' })
export class SquareDecorService {
    /** Every decor URL resolves like the preview's art: the local base when one is set. */
    private readonly art = inject(SquarePaintingService);

    private answer?: Promise<SquareDecorManifest | null>;
    private cloudMissing = false;

    /** The manifest, or null when there is none (yet). Never rejects. */
    manifest(): Promise<SquareDecorManifest | null> {
        this.answer ??= this.fetchManifest();
        return this.answer;
    }

    /** A sheet path's URL: on the CDN (or the preview's local base), or a `data:` URL as it stands. */
    url(path: string): string {
        return this.art.url(path);
    }

    /** The cloud shadow's URL, or null once it is known to be absent. */
    cloudShadowUrl(): string | null {
        return this.cloudMissing ? null : this.art.url(SQUARE_CLOUD_SHADOW);
    }

    markCloudMissing(): void {
        this.cloudMissing = true;
    }

    private async fetchManifest(): Promise<SquareDecorManifest | null> {
        let res: Response;
        try {
            res = await fetch(this.art.url(SQUARE_V3_DECOR_MANIFEST));
        } catch {
            // No answer proves nothing: the next entry asks again.
            this.answer = undefined;
            return null;
        }
        if (!res.ok) return null;
        let body: unknown;
        try {
            body = await res.json();
        } catch {
            console.warn('[SquareDecor] square-v3-decor.json is not JSON — no decor this session');
            return null;
        }
        const { manifest, problems } = parseSquareDecorManifest(body);
        if (problems.length) console.warn(`[SquareDecor] square-v3-decor.json: ${problems.join('; ')}`);
        return manifest;
    }
}
