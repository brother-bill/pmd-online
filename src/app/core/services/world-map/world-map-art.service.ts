import { Injectable, computed, inject, signal } from '@angular/core';
import { AssetService } from '../asset.service';
import {
    WORLD_MAP_ART,
    WORLD_MAP_EMBLEM_KEYS,
    worldMapEmblemPath,
} from '../../../shared/config/world-map.config';

/**
 * Where the map's painting stands this session:
 * - `idle` — nobody has asked for it yet;
 * - `loading` — the backdrop, the node frame or an emblem is still in flight;
 * - `ready` — the backdrop has decoded and the rest has settled (a single
 *   emblem that 404s keeps its placeholder disc; that is not "missing");
 * - `missing` — the backdrop failed: the CDN is down or the art unpublished,
 *   so the map draws its CSS landmass.
 */
export type WorldMapArtStatus = 'idle' | 'loading' | 'ready' | 'missing';

/** CDN key → a URL that decoded, or null after a miss. Absent = in flight. */
export type WorldMapArtUrls = Readonly<Record<string, string | null>>;

/**
 * The world map's painting, behind a load check PER ASSET (doc 41 §9 W2).
 *
 * A file is reported only once it has DECODED, never on bare `onload`, so an
 * `<img>` bound to it paints whole on its first frame. The overlay waits on
 * `status` and freezes what it draws per open (`snapshot`), which is what
 * keeps the CSS placeholder from ever being the first frame of a map whose
 * painting exists (owner, 2026-10-13: "a weird simplistic drawing of the map
 * and then the map image loads and overlays on top").
 *
 * Started by the square as it comes up (`HubWorldScene.onDistrictReady`),
 * not by the title preloader (§4.6: the title sequence's budget must not
 * grow for a screen the player may not open) — ~64 KB, so by the time the
 * player walks to the gate it has usually landed. The overlay asks again on
 * open, which is a no-op after the first call.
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

    private readonly urls = signal<WorldMapArtUrls>({});
    private readonly requested = new Set<string>();
    /** Held so the decoded bitmaps are not collected before the map shows. */
    private readonly images: HTMLImageElement[] = [];
    private readonly started = signal(false);

    /** See `WorldMapArtStatus`. */
    readonly status = computed<WorldMapArtStatus>(() => {
        if (!this.started()) return 'idle';
        const urls = this.urls();
        const settled = (path: string): boolean => path in urls;
        if (urls[WORLD_MAP_ART.backdrop] === null) return 'missing';
        if (!settled(WORLD_MAP_ART.backdrop) || !settled(WORLD_MAP_ART.nodeFrame)) return 'loading';
        // The emblems are only asked for once the frame they sit in loaded.
        if (
            urls[WORLD_MAP_ART.nodeFrame] &&
            !WORLD_MAP_EMBLEM_KEYS.every(key => settled(worldMapEmblemPath(key)))
        ) {
            return 'loading';
        }
        return 'ready';
    });

    /** The resolved URL for a key, or null — the placeholder stands. */
    url(path: string): string | null {
        return this.urls()[path] ?? null;
    }

    /** Every key that has decoded or failed so far, as of now. */
    snapshot(): WorldMapArtUrls {
        return this.urls();
    }

    /** Start the probes; a no-op after the first call. */
    ensureLoaded(): void {
        this.started.set(true);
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
        const settle = (url: string | null): void => {
            this.urls.update(state => ({ ...state, [path]: url }));
        };
        // No DOM image (a worker, a server render): settle on the placeholder.
        if (typeof Image === 'undefined') {
            settle(null);
            return;
        }
        const url = this.assets.getAssetUrl(path);
        const image = new Image();
        this.images.push(image);
        image.onload = () => {
            // A decode failure after a good load is still a usable image —
            // the browser decodes it at first paint instead.
            const decoded = typeof image.decode === 'function' ? image.decode() : Promise.resolve();
            void decoded
                .catch(() => undefined)
                .then(() => {
                    settle(url);
                    onLoad?.();
                });
        };
        image.onerror = () => settle(null);
        image.src = url;
    }
}
