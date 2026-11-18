import { Injectable, inject } from '@angular/core';

import { BALANCE } from '../../../shared/config/balance.config';
import { GRAPHICS } from '../../../shared/config/graphics.config';
import { MODEL_REGISTRY, type ModelRow, type ModelTier } from '../../../shared/config/model-registry';
import { MODEL_MANIFEST_PATH, modelFileCandidates, parseModelManifest, type ModelManifest } from '../../../shared/lib/graphics/model-tiers';
import { AssetService } from '../asset.service';
import { BuildVersionService, withBuildStamp } from '../build-version/build-version.service';

/**
 * The 3D models' CDN side, before any three.js is loaded (#3531): the tier
 * manifest, asked for once a session, and the bytes of the models a view
 * the player is likely to open next, fetched ahead at the tier their video
 * preset names. The camp's 2D plot asks for its 3D view's models while it
 * offers that view (`Camp3dWalkHostComponent`); the view's model library
 * takes them (`PmdModelLibrary`'s `prefetched`) and downloads only what is
 * not here.
 *
 * Only files the manifest lists are fetched ahead, so a prefetch never
 * guesses at a URL, and only up to `GRAPHICS.prefetchMaxBytes` held at once.
 * A failure is quiet: the view asks again itself.
 */
@Injectable({ providedIn: 'root' })
export class ModelPrefetchService {
    private readonly assets = inject(AssetService);
    private readonly build = inject(BuildVersionService);
    private manifestRead?: Promise<ModelManifest | null>;
    /** URL → its bytes on the way, and the size the manifest gave it. */
    private readonly held = new Map<string, { readonly body: Promise<ArrayBuffer | null>; readonly bytes: number }>();
    private heldBytes = 0;

    /**
     * The tier manifest, fetched once a session under the build's stamp
     * (`withBuildStamp`: the file keeps its URL across uploads); null where
     * it is missing or unreadable.
     */
    manifest(): Promise<ModelManifest | null> {
        this.manifestRead ??= this.read(withBuildStamp(MODEL_MANIFEST_PATH, this.build.version()), BALANCE.modelHeadTimeoutMs, async response => parseModelManifest(await response.json()))
            .catch(() => null);
        return this.manifestRead;
    }

    /**
     * Fetch ahead the first file each model would load at `tier`. A model
     * that is not shipped, or a tiered model the manifest does not list,
     * costs nothing: with no shipped tiered model, not even the manifest is
     * asked for.
     */
    async prefetch(ids: readonly string[], tier: ModelTier, registry: Readonly<Record<string, ModelRow>> = MODEL_REGISTRY): Promise<void> {
        const rows = ids.flatMap(id => {
            const row = registry[id];
            return row?.status === 'shipped' && row.tiered ? [{ id, row }] : [];
        });
        if (!rows.length) return;
        const manifest = await this.manifest();
        if (!manifest) return;
        for (const { id, row } of rows) {
            const file = modelFileCandidates(id, row, tier, manifest).find(candidate => candidate.bytes !== null);
            if (!file?.bytes) continue;
            const url = this.assets.getAssetUrl(file.path);
            if (this.held.has(url) || this.heldBytes + file.bytes > GRAPHICS.prefetchMaxBytes) continue;
            const body = this.read(file.path, BALANCE.modelFileTimeoutMs, response => response.arrayBuffer()).catch(() => null);
            this.held.set(url, { body, bytes: file.bytes });
            this.heldBytes += file.bytes;
        }
    }

    /** A file fetched ahead, handed over once (the library keeps it from then): null if it never was. */
    take(url: string): Promise<ArrayBuffer | null> | null {
        const entry = this.held.get(url);
        if (!entry) return null;
        this.held.delete(url);
        this.heldBytes -= entry.bytes;
        return entry.body;
    }

    /** A GET and its body under one bound; null for anything but a 2xx. */
    private async read<T>(path: string, limitMs: number, body: (response: Response) => Promise<T>): Promise<T | null> {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), limitMs);
        try {
            const response = await fetch(this.assets.getAssetUrl(path), { signal: controller.signal });
            return response.ok ? await body(response) : null;
        } finally {
            clearTimeout(timer);
        }
    }
}
