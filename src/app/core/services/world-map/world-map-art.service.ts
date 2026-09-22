import { Injectable, inject, signal } from '@angular/core';
import { AssetService } from '../asset.service';
import {
    WORLD_MAP_ART,
    WORLD_MAP_EMBLEM_KEYS,
    worldMapEmblemPath,
} from '../../../shared/config/world-map.config';

/**
 * The world map's painting, behind a load check PER ASSET (doc 41 §9 W2).
 *
 * Until the owner uploads `feature/world-map/`, every file here 404s once
 * and the overlay draws its CSS placeholder instead — a blank map is never a
 * possible outcome. Loaded lazily on the map's first open, never by the
 * preloader (§4.6: the title sequence's budget must not grow for a screen
 * the player may not open this session).
 *
 * The probes are chained so a missing painting costs two failed requests,
 * not seventeen: the strips only ever overlay the backdrop, so they are
 * asked for once it has loaded, and the emblems and the party marker ride
 * the node frame they are drawn inside — the owner lands each set as one
 * upload (§9's list).
 */
@Injectable({ providedIn: 'root' })
export class WorldMapArtService {
    private readonly assets = inject(AssetService);

    /** CDN key → a URL that decoded, or null while pending / after a miss. */
    private readonly urls = signal<Readonly<Record<string, string | null>>>({});
    private readonly requested = new Set<string>();

    /** The resolved URL for a key, or null — the placeholder stands. */
    url(path: string): string | null {
        return this.urls()[path] ?? null;
    }

    /** Start the first-open probes; a no-op after the first call. */
    ensureLoaded(): void {
        this.probe(WORLD_MAP_ART.backdrop, () => {
            this.probe(WORLD_MAP_ART.sea);
            this.probe(WORLD_MAP_ART.sky);
        });
        this.probe(WORLD_MAP_ART.nodeFrame, () => {
            for (const key of WORLD_MAP_EMBLEM_KEYS) this.probe(worldMapEmblemPath(key));
            this.probe(WORLD_MAP_ART.markerParty);
        });
    }

    private probe(path: string, onLoad?: () => void): void {
        if (this.requested.has(path)) return;
        this.requested.add(path);
        // No DOM image (a worker, a server render): stay on the placeholder.
        if (typeof Image === 'undefined') return;
        const url = this.assets.getAssetUrl(path);
        const image = new Image();
        image.onload = () => {
            this.urls.update(state => ({ ...state, [path]: url }));
            onLoad?.();
        };
        image.onerror = () => {
            this.urls.update(state => ({ ...state, [path]: null }));
        };
        image.src = url;
    }
}
