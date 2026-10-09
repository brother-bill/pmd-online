// core/services/dungeon-loader.service.ts
import { Injectable, inject } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { AssetService } from '../../../../core/services/asset.service';
import type Phaser from 'phaser';
import { SceneLoadCancelled, SceneLoadVisit } from '../scene-load-visit';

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
    private pending = new Map<string, {
        scene: Phaser.Scene;
        visit: SceneLoadVisit;
        result: Promise<LoadedDungeon | undefined>;
    }>();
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

    async exists(mapName: string, signal?: AbortSignal): Promise<boolean> {
        const base = `tilesets/${mapName}/dungeon-atlas`;
        const json = this.asset.getAssetUrl(`${base}.json`);
        const png = this.asset.getAssetUrl(`${base}.png`);
        try {
            const [jh, ph] = await Promise.all([
                fetch(json, { method: 'HEAD', signal }),
                fetch(png, { method: 'HEAD', signal }),
            ]);
            return jh.ok && ph.ok;
        } catch {
            return false;
        }
    }

    load(scene: Phaser.Scene, mapName: string): Promise<LoadedDungeon | undefined> {
        const prev = this.loaded.get(mapName);
        if (prev?.state === 'loaded') return Promise.resolve(prev);

        // Phaser does not await preload before creating the scene. Both phases
        // must await the same tileset owner, rather than replace its cache entry.
        const pending = this.pending.get(mapName);
        if (pending?.scene === scene && !pending.visit.signal.aborted) return pending.result;

        const visit = new SceneLoadVisit(scene);
        // Register ownership before publishing loading state (whose subscribers
        // may request the same tileset). Shutdown marks it stale synchronously,
        // so a restarted scene can replace it before cancellation has settled.
        const result = Promise.resolve().then(() => this.loadVisit(scene, mapName, visit));
        this.pending.set(mapName, { scene, visit, result });
        return result;
    }

    private async loadVisit(scene: Phaser.Scene, mapName: string, visit: SceneLoadVisit): Promise<LoadedDungeon | undefined> {
        // A cancelled owner may not have started yet. In particular, it must
        // not publish over a replacement registered in that same turn.
        if (visit.signal.aborted) {
            visit.close();
            if (this.pending.get(mapName)?.visit === visit) this.pending.delete(mapName);
            return undefined;
        }
        const atlasKey = this.atlasKey(mapName);
        const imageKey = this.imageKey(mapName);
        const entry = this.update(mapName, { mapName, state: 'loading', atlasKey, imageKey });
        // Entry identity prevents an outgoing visit from overwriting its replacement.
        const publish = (state: DungeonLoadState, error?: string) => {
            if (this.loaded.get(mapName) !== entry) return;
            this.update(mapName, { ...entry, state, error });
        };
        let ourFileFailed = false;
        const onError = (file?: { key?: string }) => {
            if (!file?.key || file.key === atlasKey || file.key === imageKey) ourFileFailed = true;
        };
        try {
            const exists = await visit.wait(this.exists(mapName, visit.signal));
            visit.check();
            if (!exists) {
                publish('error', 'Missing atlas files');
                return undefined;
            }
            if (!scene.textures.exists(atlasKey)) {
                const pngUrl = this.asset.getAssetUrl(`tilesets/${mapName}/dungeon-atlas.png`);
                const jsonUrl = this.asset.getAssetUrl(`tilesets/${mapName}/dungeon-atlas.json`);
                scene.load.atlas(atlasKey, pngUrl, jsonUrl);
                scene.load.image(imageKey, pngUrl);
                // Another file's failure in the shared batch is not this tileset's.
                scene.load.on('loaderror', onError);
                await visit.start();
                visit.check();
                if (ourFileFailed) throw new Error(`Failed to fetch the ${mapName} tileset`);
            }
            if (this.loaded.get(mapName) !== entry) return undefined;
            publish('loaded');
            return this.loaded.get(mapName);
        } catch (error) {
            if (error instanceof SceneLoadCancelled) {
                // Cancellation is retryable; do not poison the room's swatch cache.
                if (this.loaded.get(mapName) === entry) {
                    this.loaded.delete(mapName);
                    this.state$.next(new Map(this.loaded));
                }
            } else publish('error', String(error));
            return undefined;
        } finally {
            scene.load.off('loaderror', onError);
            visit.close();
            if (this.pending.get(mapName)?.visit === visit) this.pending.delete(mapName);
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
        return next;
    }
}
