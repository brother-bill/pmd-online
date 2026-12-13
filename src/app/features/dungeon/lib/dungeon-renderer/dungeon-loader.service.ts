// core/services/dungeon-loader.service.ts
import { Injectable, inject } from '@angular/core';
import { AssetService } from '../../../../core/services/asset.service';
import type Phaser from 'phaser';
import { ConnectionHealthService } from '@singularity/ngx-ui';
import { SceneLoadCancelled, SceneLoadVisit } from '../../../../core/scenes/base/scene-load-visit';
import { BALANCE } from '../../../../shared/config/balance.config';
import { texturesOnScreen } from '../../../../shared/lib/rendering/district-texture-budget';

export type DungeonLoadState = 'not-loaded' | 'loading' | 'loaded' | 'error';

interface LoadedDungeon {
    mapName: string;
    atlasKey: string; // e.g. dungeon:atlas:LushPrairie
    imageKey: string; // e.g. dungeon:tiles:LushPrairie
    state: DungeonLoadState;
    error?: string;
}

/**
 * The last stand-in for a dungeon tileset that will not load: Tiny Woods,
 * the first dungeon, whose atlas every new player has already fetched and
 * the deploy smoke test enters. A story run's own stand-in
 * (`StoryRunDef.fallbackTileset`) and a tileset already in the texture
 * cache come before it (`DungeonScene.tilesetStandIns`).
 */
export const TILESET_STAND_IN = 'TinyWoods';

/**
 * The tileset a floor is built on (`loadOrStandIn`): the one asked for, or
 * the first stand-in that loaded, with the one it stands in for.
 */
export interface TilesetChoice {
    readonly mapName: string;
    readonly standInFor?: string;
}

/** Every texture a live scene of `scene`'s game draws (none when it has no scene manager, as a spec's double). */
function texturesLiveScenesDraw(scene: Phaser.Scene): ReadonlySet<string> {
    try {
        const manager = (scene as { scene?: { manager?: { scenes?: unknown } } }).scene?.manager;
        const scenes = Array.isArray(manager?.scenes) ? manager.scenes : [];
        return texturesOnScreen(scenes as Parameters<typeof texturesOnScreen>[0]);
    } catch {
        return new Set();
    }
}

@Injectable({ providedIn: 'root' })
export class DungeonLoaderService {
    private asset = inject(AssetService);
    private connectionHealth = inject(ConnectionHealthService, { optional: true });

    private loaded = new Map<string, LoadedDungeon>();
    private pending = new Map<string, {
        scene: Phaser.Scene;
        visit: SceneLoadVisit;
        result: Promise<LoadedDungeon | undefined>;
    }>();

    // Use these helpers everywhere so keys never collide
    atlasKey(mapName: string) {
        return `dungeon:atlas:${mapName}`;
    }
    imageKey(mapName: string) {
        return `dungeon:tiles:${mapName}`;
    }

    get(mapName: string) {
        return this.loaded.get(mapName);
    }

    /**
     * Whether both atlas files are on the CDN, by HEAD. Bounded by the
     * scene's file bound (`BALANCE.sceneLoading.fileTimeoutMs`): a probe
     * that hangs answers false, as a network error always did, rather than
     * hold the floor at camera alpha 0 for good (iPhone audit F5). The bound
     * is its own controller and timer chained to `signal`, not
     * `AbortSignal.any`/`AbortSignal.timeout` (Safari 17.4 and 16).
     */
    async exists(mapName: string, signal?: AbortSignal): Promise<boolean> {
        const base = `tilesets/${mapName}/dungeon-atlas`;
        const json = this.asset.getAssetUrl(`${base}.json`);
        const png = this.asset.getAssetUrl(`${base}.png`);
        const bound = new AbortController();
        const limitMs = BALANCE.sceneLoading.fileTimeoutMs;
        const startedAt = Date.now();
        let timedOut = false;
        const timer = setTimeout(() => {
            timedOut = true;
            bound.abort();
        }, limitMs);
        const forward = () => bound.abort();
        signal?.addEventListener('abort', forward, { once: true });
        if (signal?.aborted) bound.abort();
        try {
            const [jh, ph] = await Promise.all([
                fetch(json, { method: 'HEAD', signal: bound.signal }),
                fetch(png, { method: 'HEAD', signal: bound.signal }),
            ]);
            return jh.ok && ph.ok;
        } catch {
            if (timedOut) this.connectionHealth?.record('timeout', Date.now() - startedAt);
            return false;
        } finally {
            clearTimeout(timer);
            signal?.removeEventListener('abort', forward);
        }
    }

    /** The tilesets whose atlas is in the texture cache now. */
    loadedNames(): string[] {
        return [...this.loaded.values()].filter(entry => entry.state === 'loaded').map(entry => entry.mapName);
    }

    /**
     * Load `own`, and when it does not load (a 404, a failed or timed-out
     * request) the first of `standIns` that does, in order. Undefined when
     * none loads, or the scene went away first (then no stand-in is tried,
     * not even one already in the cache). The caller says the stand-in
     * out loud; this only picks it.
     */
    async loadOrStandIn(scene: Phaser.Scene, own: string, standIns: readonly string[]): Promise<TilesetChoice | undefined> {
        if (await this.load(scene, own)) return { mapName: own };
        // Only a real failure publishes 'error'; a load cut off by the scene
        // going away leaves no entry, and is no reason to dress a floor.
        if (this.loaded.get(own)?.state !== 'error') return undefined;
        const tried = new Set([own]);
        for (const name of standIns) {
            if (!name || tried.has(name)) continue;
            tried.add(name);
            if (await this.load(scene, name)) return { mapName: name, standInFor: own };
        }
        return undefined;
    }

    load(scene: Phaser.Scene, mapName: string): Promise<LoadedDungeon | undefined> {
        const prev = this.loaded.get(mapName);
        if (prev?.state === 'loaded') {
            if (this.texturesPresent(scene, prev)) return Promise.resolve(prev);
            // 'loaded' with its texture gone: freed by something other than
            // `unload` (a texture sweep, a removal under a live sprite,
            // Sentry PMD-ONLINE-BJ). Answering 'loaded' built the floor on
            // nothing; it is fetched again instead, and the build waits.
            this.loaded.delete(mapName);
        }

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
            if (!scene.textures.exists(atlasKey) || !scene.textures.exists(imageKey)) {
                const pngUrl = this.asset.getAssetUrl(`tilesets/${mapName}/dungeon-atlas.png`);
                const jsonUrl = this.asset.getAssetUrl(`tilesets/${mapName}/dungeon-atlas.json`);
                // Only what is missing: a texture freed from under the
                // cache may have taken one of the two with it.
                if (!scene.textures.exists(atlasKey)) scene.load.atlas(atlasKey, pngUrl, jsonUrl);
                if (!scene.textures.exists(imageKey)) scene.load.image(imageKey, pngUrl);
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
                if (this.loaded.get(mapName) === entry) this.loaded.delete(mapName);
            } else publish('error', String(error));
            return undefined;
        } finally {
            scene.load.off('loaderror', onError);
            visit.close();
            if (this.pending.get(mapName)?.visit === visit) this.pending.delete(mapName);
        }
    }

    /**
     * Free a tileset's two textures, unless a live scene still draws either.
     *
     * The service is the game's, not a scene's: the dungeon and the home's
     * room swatches (`PlotScene.loadSwatchAtlases`) load through it, and
     * every dungeon build ends by unloading every tileset but its own. So
     * "not the floor's own" is not "nobody's", and a removed atlas under a
     * drawn tile is a dead frame on screen (Sentry PMD-ONLINE-BJ,
     * 2026-12-08, mostly `dungeon:atlas:TinyWoods`, which is the first
     * dungeon, the stand-in for any tileset that will not load and a common
     * room swatch). The display lists of every live scene (running, paused
     * or asleep; containers and tilemaps read through, `texturesOnScreen`)
     * are the set of owners: a tileset any of them shows stays loaded, and
     * stays in this cache, so the next unload frees it once nothing does.
     * A scene being shut down is not live, so its own floor's atlas still
     * goes at its shutdown.
     *
     * And never the last stand-in (`TILESET_STAND_IN`):
     * it is what every floor whose own tileset will not load falls back to,
     * and for a Tiny Woods run it is the floor's own tileset, with nothing
     * behind it. Freed between runs, a re-entry on a slow link had to fetch
     * it again, and one that timed out had no stand-in left at all: "Tileset
     * not found: TinyWoods, and no stand-in loaded" (Sentry PMD-ONLINE-8D).
     * One atlas, fetched once a session, stays.
     */
    unload(scene: Phaser.Scene, mapName: string) {
        if (mapName === TILESET_STAND_IN) return;
        const entry = this.loaded.get(mapName);
        if (!entry) return;
        const drawn = texturesLiveScenesDraw(scene);
        if ((entry.atlasKey && drawn.has(entry.atlasKey)) || (entry.imageKey && drawn.has(entry.imageKey))) return;

        // Remove textures from caches if present
        if (entry.atlasKey && scene.textures.exists(entry.atlasKey)) {
            scene.textures.remove(entry.atlasKey);
        }
        if (entry.imageKey && scene.textures.exists(entry.imageKey)) {
            scene.textures.remove(entry.imageKey);
        }

        this.loaded.delete(mapName);
    }

    unloadAllExcept(scene: Phaser.Scene, keep: string) {
        for (const [name] of this.loaded) {
            if (name !== keep) this.unload(scene, name);
        }
    }

    /** Both of a tileset's textures are in the (game-wide) texture cache. */
    private texturesPresent(scene: Phaser.Scene, entry: LoadedDungeon): boolean {
        return scene.textures.exists(entry.atlasKey) && scene.textures.exists(entry.imageKey);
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
        return next;
    }
}
