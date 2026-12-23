import { Injectable, inject } from '@angular/core';
import { ModelPrefetchService } from '../../../core/services/graphics/model-prefetch.service';
import { AssetService } from '../../../core/services/asset.service';
import { flatModelAsk } from '../../config/flat-furniture-3d.config';
import { getFurnitureDef } from '../../config/furniture-registry';
import { FLOWER_COLOUR_TINT, type FlowerColour, type FlowerSpecies } from '../../config/flower-genetics';
import { MODEL_REGISTRY, flowerModelId, roomModelId, type ModelRow } from '../../config/model-registry';
import type { ModelPictures } from '../../lib/three/model-pictures';
import { webgl2Capable } from '../../lib/three/three-view-capability';

/** How long the renderer stays with nothing to draw, ms: a turned page asks again at once. */
const IDLE_MS = 5_000;

/** The model a furniture piece stands as in the home's 3D, or null for a flat piece, whose picture IS the piece. */
export function pictureModelId(itemId: string): string | null {
    const def = getFurnitureDef(itemId);
    if (!def) return null;
    const id = flatModelAsk(def) ?? roomModelId(def.id);
    const row = id ? (MODEL_REGISTRY as Readonly<Record<string, ModelRow>>)[id] : undefined;
    return row?.status === 'shipped' ? id : null;
}

/**
 * Pictures of the home's 3D models, each drawn once a session. One shared
 * renderer, one model at a time, fetched (three.js with it) the first time a
 * list asks and let go once nobody has asked for a while, so no list holds a
 * WebGL context. Null means "draw the 2D icon": no model, no WebGL, or the
 * file is out of reach, which is asked again next time.
 */
@Injectable({ providedIn: 'root' })
export class ModelPictureService {
    private readonly assets = inject(AssetService);
    private readonly files = inject(ModelPrefetchService);
    private readonly drawn = new Map<string, Promise<string | null>>();
    private queue: Promise<unknown> = Promise.resolve();
    private studio: Promise<ModelPictures> | null = null;
    private waiting = 0;
    private idle?: ReturnType<typeof setTimeout>;

    /** The piece's picture as a URL. */
    picture(itemId: string): Promise<string | null> {
        const modelId = pictureModelId(itemId);
        return modelId ? this.ask(modelId) : Promise.resolve(null);
    }

    /** A flower in bloom with its petals in `colour`, or as its file has them (null), as a URL. */
    flower(species: FlowerSpecies, colour: FlowerColour | null): Promise<string | null> {
        return this.ask(flowerModelId(species, 'bloom'), colour === null ? undefined : FLOWER_COLOUR_TINT[colour]);
    }

    private ask(modelId: string, petals?: number): Promise<string | null> {
        const key = petals === undefined ? modelId : `${modelId}:${petals}`;
        let pending = this.drawn.get(key);
        if (!pending) {
            this.waiting++;
            clearTimeout(this.idle);
            pending = this.queue.then(() => this.draw(modelId, petals)).catch(() => null);
            this.queue = pending;
            this.drawn.set(key, pending);
            void pending.then(url => {
                if (!url) this.drawn.delete(key);
                if (--this.waiting === 0) this.idle = setTimeout(() => this.close(), IDLE_MS);
            });
        }
        return pending;
    }

    private async draw(modelId: string, petals?: number): Promise<string | null> {
        if (!this.studio) {
            if (!webgl2Capable()) return null;
            this.studio = import('../../lib/three/model-pictures').then(
                chunk => new chunk.ModelPictures({
                    resolveUrl: path => this.assets.getAssetUrl(path),
                    manifest: () => this.files.manifest(),
                }),
            );
            this.studio.catch(() => (this.studio = null));
        }
        const blob = await (await this.studio).draw(modelId, petals);
        return blob && URL.createObjectURL(blob);
    }

    private close(): void {
        void this.studio?.then(studio => studio.dispose(), () => undefined);
        this.studio = null;
    }
}
