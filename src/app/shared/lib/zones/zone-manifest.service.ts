import { Injectable, inject } from '@angular/core';
import { AssetService } from '../../../core/services/asset.service';
import { ZONE_MANIFEST_PATH, parseZoneManifest, type ZoneManifest, type ZoneManifestEntry } from './zone-manifest';

/**
 * The typed loader for `feature/zone/manifest.json`.
 *
 * One fetch per page, shared by every caller (the promise is kept, not the
 * result, so two callers racing at boot still cost one request). 404-tolerant
 * like the sheet loader: until the owner's upload lands — or if the CDN is
 * unreachable — every lookup answers null and the caller keeps whatever it
 * draws without the painting. A failed load is NOT retried within the page;
 * a reload asks again.
 */
@Injectable({ providedIn: 'root' })
export class ZoneManifestService {
    private readonly assets = inject(AssetService);
    private manifest?: Promise<ZoneManifest | null>;

    load(): Promise<ZoneManifest | null> {
        this.manifest ??= this.fetchManifest();
        return this.manifest;
    }

    async entry(slug: string): Promise<ZoneManifestEntry | null> {
        const manifest = await this.load();
        return manifest?.zones.find(z => z.slug === slug) ?? null;
    }

    /** The painting's CDN key, as the manifest states it (it may be a `feature/district/` key). */
    async imageKey(slug: string): Promise<string | null> {
        return (await this.entry(slug))?.image ?? null;
    }

    /** Full URL of the painting through `AssetService` (the staging override included). */
    async imageUrl(slug: string): Promise<string | null> {
        const key = await this.imageKey(slug);
        return key ? this.assets.getAssetUrl(key) : null;
    }

    private async fetchManifest(): Promise<ZoneManifest | null> {
        try {
            const res = await fetch(this.assets.getAssetUrl(ZONE_MANIFEST_PATH));
            if (!res.ok) return null;
            return parseZoneManifest(await res.json());
        } catch {
            return null;
        }
    }
}
