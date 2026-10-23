import { Injectable, inject } from '@angular/core';
import { AssetService } from '../../../../core/services/asset.service';
import { pickPortraitFace } from './portrait-face';
import type { PortraitCoat, PortraitFace } from './portrait-face';

export interface PortraitVariant {
    id: string;
    path: string;
    traits: string[];
    non_40x40?: {
        trait: string;
        file: string;
        w: number | null;
        h: number | null;
    }[];
}

export interface PortraitManifest {
    id: string;
    default_variant: string;
    variants: Record<string, PortraitVariant>;
    non40?: { rel: string; w: number; h: number }[];
}

interface CachedImage {
    url: string;
    blob?: Blob;
    objectUrl?: string;
    loadState: 'pending' | 'loaded' | 'error';
}

@Injectable({ providedIn: 'root' })
export class PortraitLoaderService {
    private assets = inject(AssetService);

    private manifestCache = new Map<string, PortraitManifest>();
    private imageCache = new Map<string, CachedImage>(); // Key: full relative path
    private loadingPromises = new Map<string, Promise<void>>(); // Prevent duplicate loads
    private traitsMemo = new Map<string, { variantId: string; variant: PortraitVariant | null }>();

    private pad4(id: string) {
        return id.padStart(4, '0');
    }

    private toFlat(v: string) {
        return v.split('/').join('_');
    }

    private toNested(v: string) {
        return v.split('_').join('/');
    }

    private rel(pokemonId: string, variant: PortraitVariant, trait: string) {
        const id = this.pad4(pokemonId);
        const file = `${encodeURIComponent(trait)}.png`;
        return `portraits/${id}/${variant.path}/${file}`;
    }

    async exists(pokemonId: string): Promise<boolean> {
        const id = this.pad4(pokemonId);
        const url = this.assets.getAssetUrl(`portraits/${id}/manifest.json`);
        try {
            const res = await fetch(url, { method: 'HEAD' });
            return res.ok;
        } catch {
            return false;
        }
    }

    async getManifest(pokemonId: string): Promise<PortraitManifest | null> {
        const id = this.pad4(pokemonId);
        const cached = this.manifestCache.get(id);
        if (cached) return cached;

        const url = this.assets.getAssetUrl(`portraits/${id}/manifest.json`);
        try {
            const res = await fetch(url);
            if (!res.ok) return null;
            const data = (await res.json()) as PortraitManifest;
            this.manifestCache.set(id, data);
            return data;
        } catch {
            return null;
        }
    }

    private resolveVariantKey(m: PortraitManifest, want?: string): string | null {
        if (!want) return null;
        const candidates = new Set<string>([want, this.toFlat(want), this.toNested(want)]);
        for (const c of candidates) {
            if (m.variants[c]) return c;
        }
        return null;
    }

    async getTraitsForVariant(
        pokemonId: string,
        variantId?: string,
    ): Promise<{ variantId: string; variant: PortraitVariant | null }> {
        const id = this.pad4(pokemonId);
        const memoKey = `${id}:${variantId || '0000'}`;
        const memoHit = this.traitsMemo.get(memoKey);
        if (memoHit) return memoHit;

        const manifest = await this.getManifest(id);
        if (!manifest) {
            const miss = { variantId: variantId ?? '0000', variant: null };
            this.traitsMemo.set(memoKey, miss);
            return miss;
        }

        let key = this.resolveVariantKey(manifest, variantId);
        if (!key && manifest.variants['0000']) key = '0000';
        if (!key && manifest.default_variant) {
            const k = this.resolveVariantKey(manifest, manifest.default_variant);
            if (k) key = k;
        }
        if (!key) {
            key =
                Object.keys(manifest.variants).find(
                    k => (manifest.variants[k]?.traits?.length ?? 0) > 0,
                ) || '0000';
        }

        const out = { variantId: key, variant: manifest.variants[key] ?? null };
        this.traitsMemo.set(memoKey, out);
        return out;
    }

    /**
     * The memoised answer `getTraitsForVariant` already holds, or null when
     * this id has never been resolved.
     *
     * Synchronous on purpose. Awaiting the async twin costs a microtask even
     * on a pure cache hit, and a microtask is a rendered frame: the story box
     * swapping a speaker's emotion repainted with NO portrait for that frame
     * and then popped the new one in. With this the common case (the trait is
     * memoised and its bitmap is already decoded — `preloadTraits` on the
     * previous line saw to that) resolves in the same tick the line changes,
     * so there is no frame where the portrait is missing.
     */
    peekTraitsForVariant(
        pokemonId: string,
        variantId?: string,
    ): { variantId: string; variant: PortraitVariant | null } | null {
        const id = this.pad4(pokemonId);
        return this.traitsMemo.get(`${id}:${variantId || '0000'}`) ?? null;
    }

    /**
     * The face a speaker shows for `emotion` in their own `coat`
     * (`pickPortraitFace`): the shiny's own portrait, its own Normal when the
     * emotion is missing, the base coat only when the coat has no faces.
     * Null when the species has no portrait manifest.
     */
    async getFace(
        pokemonId: string,
        coat: PortraitCoat | undefined,
        emotion: string | undefined,
    ): Promise<PortraitFace | null> {
        const manifest = await this.getManifest(pokemonId);
        return manifest ? pickPortraitFace(manifest, coat, emotion) : null;
    }

    /**
     * `getFace`, synchronously, once the manifest is cached (undefined
     * before then). The story box's same-tick swap needs it for the reason
     * `peekTraitsForVariant` gives.
     */
    peekFace(
        pokemonId: string,
        coat: PortraitCoat | undefined,
        emotion: string | undefined,
    ): PortraitFace | null | undefined {
        const manifest = this.manifestCache.get(this.pad4(pokemonId));
        return manifest ? pickPortraitFace(manifest, coat, emotion) : undefined;
    }

    /**
     * Load a single image and cache it properly
     */
    private async loadImage(rel: string): Promise<CachedImage> {
        // Check if already cached
        const cached = this.imageCache.get(rel);
        if (cached && cached.loadState === 'loaded') {
            return cached;
        }

        // Check if already loading
        const existingPromise = this.loadingPromises.get(rel);
        if (existingPromise) {
            await existingPromise;
            return this.imageCache.get(rel)!;
        }

        // Create cache entry
        const url = this.assets.getAssetUrl(rel);
        const cacheEntry: CachedImage = {
            url,
            loadState: 'pending',
        };
        this.imageCache.set(rel, cacheEntry);

        // Create loading promise
        const loadPromise = (async () => {
            try {
                // Use cache: 'force-cache' to leverage browser caching
                const response = await fetch(url, {
                    cache: 'force-cache',
                    mode: 'cors',
                });

                if (!response.ok) {
                    cacheEntry.loadState = 'error';
                    return;
                }

                // Store as blob for potential future use
                const blob = await response.blob();
                cacheEntry.blob = blob;
                cacheEntry.objectUrl = URL.createObjectURL(blob);

                // Decode the bitmap now — otherwise the first <img> paint
                // still pays a decode gap (the "white flash" on src swap)
                try {
                    const img = new Image();
                    img.src = cacheEntry.objectUrl;
                    await img.decode();
                } catch {
                    // Decode failure is non-fatal; the blob URL still works
                }

                cacheEntry.loadState = 'loaded';
            } catch (error) {
                console.error(`Failed to load portrait image: ${rel}`, error);
                cacheEntry.loadState = 'error';
            }
        })();

        this.loadingPromises.set(rel, loadPromise);
        await loadPromise;
        this.loadingPromises.delete(rel);

        return cacheEntry;
    }

    /**
     * Build image URL - returns cached object URL if available, otherwise asset URL
     */
    buildImageUrl(pokemonId: string, variant: PortraitVariant, trait: string): string {
        const rel = this.rel(pokemonId, variant, trait);
        const cached = this.imageCache.get(rel);

        // Return cached object URL if available
        if (cached?.objectUrl) {
            return cached.objectUrl;
        }

        // Return regular asset URL as fallback
        return this.assets.getAssetUrl(rel);
    }

    /**
     * Prefetch all images for a variant
     */
    async ensureVariantImages(pokemonId: string, variant: PortraitVariant): Promise<void> {
        const id = this.pad4(pokemonId);

        console.debug('[PORTRAIT] Warming cache', {
            id,
            path: variant.path,
            traits: variant.traits.length,
        });

        // Load all trait images in parallel
        const loadPromises = (variant.traits ?? []).map(trait => {
            const rel = this.rel(id, variant, trait);
            return this.loadImage(rel);
        });

        await Promise.all(loadPromises);
    }

    /**
     * Enumerate every portrait file (all emotions, default variant) for a
     * set of Pokemon — lets a Phaser scene queue them through its own
     * LoaderPlugin. Missing manifests are skipped; this never throws.
     */
    async listPortraitFiles(dexNos: number[]): Promise<{ rel: string; url: string }[]> {
        const out: { rel: string; url: string }[] = [];
        await Promise.all(
            [...new Set(dexNos)].map(async dexNo => {
                try {
                    const id = String(dexNo).padStart(4, '0');
                    const { variant } = await this.getTraitsForVariant(id);
                    if (!variant) return;
                    for (const trait of variant.traits ?? []) {
                        const rel = this.rel(id, variant, trait);
                        out.push({ rel, url: this.assets.getAssetUrl(rel) });
                    }
                } catch {
                    // Missing manifest/portraits — dialog falls back gracefully
                }
            }),
        );
        return out;
    }

    /**
     * Warm every portrait emotion for a set of Pokemon — call before a
     * cutscene so speaker/emotion swaps never hit the network mid-dialogue.
     * When the files were already fetched by a Phaser loader, this only
     * re-reads the browser HTTP cache to build decoded <img>-ready URLs.
     * Individual failures are swallowed; this never throws.
     */
    async preloadPortraitsFor(dexNos: number[]): Promise<void> {
        await Promise.all(
            [...new Set(dexNos)].map(async dexNo => {
                try {
                    const id = String(dexNo).padStart(4, '0');
                    const { variant } = await this.getTraitsForVariant(id);
                    if (variant) await this.ensureVariantImages(id, variant);
                } catch {
                    // Missing manifest/portraits — dialog falls back gracefully
                }
            }),
        );
    }

    /**
     * Preload specific traits for a Pokemon
     */
    async preloadTraits(
        pokemonId: string,
        variant: PortraitVariant,
        traits: string[],
    ): Promise<void> {
        const id = this.pad4(pokemonId);

        const loadPromises = traits.map(trait => {
            const rel = this.rel(id, variant, trait);
            return this.loadImage(rel);
        });

        await Promise.all(loadPromises);
    }

    /**
     * Check if a specific image is cached
     */
    isImageCached(pokemonId: string, variant: PortraitVariant, trait: string): boolean {
        const rel = this.rel(pokemonId, variant, trait);
        const cached = this.imageCache.get(rel);
        return cached?.loadState === 'loaded';
    }
}
