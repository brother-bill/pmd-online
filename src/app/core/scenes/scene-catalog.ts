import { Injectable, InjectionToken, inject } from '@angular/core';
import type Phaser from 'phaser';
import type { Scenes } from '../../shared/enums/scenes';

export type SceneClass = new (...args: any[]) => Phaser.Scene;

/** How a scene's class is reached: already in the bundle, or a chunk to fetch. */
export type SceneSource = { readonly scene: SceneClass } | { readonly load: () => Promise<SceneClass> };

export type SceneSources = Readonly<Partial<Record<Scenes, SceneSource>>>;

/**
 * The scenes the app is built with: each provider adds a list (`multi`). The
 * shell provides the game's (`provideGameScenes`, `shell/game-scenes.ts`).
 */
export const SCENE_SOURCES = new InjectionToken<readonly SceneSources[]>('SCENE_SOURCES');

/**
 * Scene key → its class, for every scene a handoff can name.
 *
 * A scene leaves for another by KEY (`BaseScene.transitionTo(Scenes.Plot)`)
 * and this catalog supplies the class, so no scene imports another scene.
 * They used to: the square imported the dungeon, the dungeon imported the
 * beach, the beach imported the square, and each new door added an edge to
 * that cycle, plus a private key → loader table wherever a caller could not
 * import the class (the region gate, the map browser, the story browser).
 *
 * The app shell owns the list (`shell/game-scenes.ts`) and provides it in
 * `app.config.ts` (`SCENE_SOURCES`). Nothing below the shell names a scene
 * class it does not define.
 */
@Injectable({
    providedIn: 'root',
    useFactory: () => new SceneCatalog(inject(SCENE_SOURCES, { optional: true }) ?? []),
})
export class SceneCatalog {
    private sources: SceneSources;
    /** Lazy scenes already asked for by `prefetch`, by key: one fetch each. */
    private readonly prefetched = new Map<Scenes, Promise<void>>();

    constructor(provided: readonly SceneSources[] = []) {
        this.sources = Object.assign({}, ...provided);
    }

    /** Add scenes on top of the provided ones: how a spec stubs a door. */
    register(sources: SceneSources): void {
        this.sources = { ...this.sources, ...sources };
    }

    has(key: string): boolean {
        return key in this.sources;
    }

    /** True for a scene whose code is a chunk still to fetch on first use. */
    isLazy(key: Scenes): boolean {
        const source = this.sources[key];
        return !!source && 'load' in source;
    }

    /**
     * The class for `key`: at once for a bundled scene, a promise for a lazy
     * one. Throws for a key nothing registered: that is a scene missing from
     * `shell/game-scenes.ts`, never a state to fall back from.
     */
    resolve(key: Scenes): SceneClass | Promise<SceneClass> {
        const source = this.sources[key];
        if (!source) throw new Error(`Scene "${key}" is not in the scene catalog (shell/game-scenes.ts)`);
        return 'scene' in source ? source.scene : source.load();
    }

    /**
     * Warm a lazy scene's chunk before anyone walks through its door (the
     * game host does it for the dungeon at idle, so a new player's tutorial
     * never waits on a fetch). Idempotent: the source is asked once per key,
     * and later calls share that answer. Never rejects: a failed fetch is
     * dropped here, because the real door fetches again under its curtain,
     * which has Retry. A bundled or unknown key is a no-op.
     */
    prefetch(key: Scenes): Promise<void> {
        const known = this.prefetched.get(key);
        if (known) return known;
        const source = this.sources[key];
        if (!source || !('load' in source)) return Promise.resolve();
        const warming = Promise.resolve()
            .then(() => source.load())
            .then(() => undefined, () => undefined);
        this.prefetched.set(key, warming);
        return warming;
    }
}
