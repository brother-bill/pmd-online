// core/services/dungeon-loader.service.ts
import { Injectable, inject } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { AssetService } from '../../../../core/services/asset.service';
import type Phaser from 'phaser';

export type DungeonLoadState = 'not-loaded' | 'loading' | 'loaded' | 'error';

interface LoadedDungeon {
    mapName: string;
    atlasKey: string; // e.g. dungeon:atlas:LushPrairie
    imageKey: string; // e.g. dungeon:tiles:LushPrairie
    state: DungeonLoadState;
    error?: string;
}

@Injectable({ providedIn: 'root' })
export class DungeonLoaderService {
    private asset = inject(AssetService);

    private loaded = new Map<string, LoadedDungeon>();
    private state$ = new BehaviorSubject<Map<string, LoadedDungeon>>(new Map());

    // Use these helpers everywhere so keys never collide
    atlasKey(mapName: string) {
        return `dungeon:atlas:${mapName}`;
    }
    imageKey(mapName: string) {
        return `dungeon:tiles:${mapName}`;
    }

    getState$() {
        return this.state$.asObservable();
    }
    get(mapName: string) {
        return this.loaded.get(mapName);
    }

    async exists(mapName: string): Promise<boolean> {
        const base = `tilesets/${mapName}/dungeon-atlas`;
        const json = this.asset.getAssetUrl(`${base}.json`);
        const png = this.asset.getAssetUrl(`${base}.png`);
        try {
            const [jh, ph] = await Promise.all([
                fetch(json, { method: 'HEAD' }),
                fetch(png, { method: 'HEAD' }),
            ]);
            return jh.ok && ph.ok;
        } catch {
            return false;
        }
    }

    async load(scene: Phaser.Scene, mapName: string): Promise<LoadedDungeon | undefined> {
        const prev = this.loaded.get(mapName);
        if (prev?.state === 'loaded') return prev;

        const exists = await this.exists(mapName);
        if (!exists) {
            this.update(mapName, {
                mapName,
                state: 'error',
                atlasKey: '',
                imageKey: '',
                error: 'Missing atlas files',
            });
            return undefined;
        }

        const atlasKey = this.atlasKey(mapName);
        const imageKey = this.imageKey(mapName);
        this.update(mapName, { mapName, state: 'loading', atlasKey, imageKey });

        // Already in cache? (e.g. reusing across scenes)
        if (scene.textures.exists(atlasKey)) {
            this.update(mapName, {
                mapName,
                state: 'loaded',
                atlasKey,
                imageKey,
            });
            return this.loaded.get(mapName);
        }

        // Wire loader
        const pngUrl = this.asset.getAssetUrl(`tilesets/${mapName}/dungeon-atlas.png`);
        const jsonUrl = this.asset.getAssetUrl(`tilesets/${mapName}/dungeon-atlas.json`);
        scene.load.atlas(atlasKey, pngUrl, jsonUrl);
        // Optional: a plain image entry if your tileset class references it
        scene.load.image(imageKey, pngUrl);

        // The loader is SHARED, so another key's failure is not ours — the
        // same filter `SheetLoaderService.ensureLoaded` keeps. Without it the
        // 404 on `bg/manifest.json` (a category the CDN has not been given
        // yet, queued by every scene through `preloadManifests`) rejected
        // THIS promise, and dungeon entry died on "Tileset not found" with
        // the tileset itself sitting there perfectly fine. A tileset that is
        // genuinely missing is still caught — `exists()` HEADs both of its
        // files above, before anything is queued.
        let ourFileFailed = false;
        const onError = (file?: { key?: string }) => {
            if (!file?.key || file.key === atlasKey || file.key === imageKey) {
                ourFileFailed = true;
            }
        };

        try {
            await new Promise<void>((resolve, reject) => {
                // Decided on `complete`, not on the error itself: Phaser
                // finishes the batch either way, and a `loaderror` for one of
                // ours is the thing that turns that completion into a failure.
                scene.load.once('complete', () =>
                    ourFileFailed
                        ? reject(new Error(`Failed to fetch the ${mapName} tileset`))
                        : resolve(),
                );
                scene.load.on('loaderror', onError);
                scene.load.start();
            });
            this.update(mapName, {
                mapName,
                state: 'loaded',
                atlasKey,
                imageKey,
            });
            return this.loaded.get(mapName);
        } catch (e) {
            this.update(mapName, {
                mapName,
                state: 'error',
                atlasKey,
                imageKey,
                error: String(e),
            });
            return undefined;
        } finally {
            scene.load.off('loaderror', onError);
        }
    }

    unload(scene: Phaser.Scene, mapName: string) {
        const entry = this.loaded.get(mapName);
        if (!entry) return;

        // Remove textures from caches if present
        if (entry.atlasKey && scene.textures.exists(entry.atlasKey)) {
            scene.textures.remove(entry.atlasKey);
        }
        if (entry.imageKey && scene.textures.exists(entry.imageKey)) {
            scene.textures.remove(entry.imageKey);
        }

        this.loaded.delete(mapName);
        this.state$.next(new Map(this.loaded));
    }

    unloadAllExcept(scene: Phaser.Scene, keep: string) {
        for (const [name] of this.loaded) {
            if (name !== keep) this.unload(scene, name);
        }
    }

    private update(mapName: string, patch: Partial<LoadedDungeon>) {
        const prev = this.loaded.get(mapName) ?? {
            mapName,
            atlasKey: '',
            imageKey: '',
            state: 'not-loaded' as DungeonLoadState,
        };
        const next = { ...prev, ...patch };
        this.loaded.set(mapName, next);
        this.state$.next(new Map(this.loaded));
    }
}
