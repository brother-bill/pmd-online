// pokemon-loader.service.ts
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import { BehaviorSubject } from 'rxjs';
import { PokemonSpriteManager } from './pokemon-sprite-manager';
import { spriteVariantKey } from './sprite-variant';
import type { SpriteVariant } from './sprite-variant';
import { AssetService } from '../../../../core/services/asset.service';

/**
 * The padded dex id a cache key belongs to. Keys are
 * `<id>[:shiny][:mega:<forme>][:anims:<names>]`, so the species is always
 * the part before the first colon.
 */
function baseSpeciesOf(cacheKey: string): string {
    const colon = cacheKey.indexOf(':');
    return colon === -1 ? cacheKey : cacheKey.slice(0, colon);
}

interface LoadedPokemon {
    id: string;
    name: string;
    manager?: PokemonSpriteManager;
    loadState: 'not-loaded' | 'loading' | 'loaded' | 'error';
    error?: string;
}

interface PokemonLoad extends LoadedPokemon {
    scene: Phaser.Scene;
    pending: Promise<PokemonSpriteManager | undefined>;
    cancel: () => void;
}

@Injectable({
    providedIn: 'root',
})
export class PokemonLoaderService {
    private assetService = inject(AssetService);

    private loadedPokemon = new Map<string, PokemonLoad>();
    private loadingState$ = new BehaviorSubject<Map<string, LoadedPokemon>>(new Map());

    /**
     * Get loading state as observable
     */
    getLoadingState(): Observable<Map<string, LoadedPokemon>> {
        return this.loadingState$.asObservable();
    }

    /**
     * Check if Pokemon manifest exists (for validation)
     */
    async checkPokemonExists(pokemonId: string): Promise<boolean> {
        const paddedId = pokemonId.padStart(4, '0');
        const manifestUrl = this.assetService.getAssetUrl(`sprites/${paddedId}/manifest.json`);

        try {
            const response = await fetch(manifestUrl, { method: 'HEAD' });
            return response.ok;
        } catch {
            return false;
        }
    }

    /**
     * Load Pokemon on demand. Requests for the same key share a promise only
     * within one scene: managers retain that scene's loader. A new scene
     * replaces the old entry; eviction and scene teardown resolve cancelled
     * requests with undefined and prevent late work from publishing state.
     *
     * `opts.shiny` / `opts.mega` (a `SpriteVariant` — for anything the
     * player owns, `spriteVariantFor(entry)`, never an ad-hoc flag) return a
     * SEPARATE manager instance on that coat (cache key
     * `<id>[:shiny][:mega:<forme>]`). Managers carry a mutable
     * currentVariant that every sprite of that species resolves animations
     * through, so a shiny and a normal of the same species must never share
     * one — switching the shared instance repaints them all. A coat the CDN
     * lacks loads the base one (`pickSpriteVariant`).
     *
     * `opts.animations` (see shared/config/sprite-animation-sets.ts) narrows
     * the load to that set and is part of the cache key: a manager that
     * loaded only `Idle`/`Walk` must never be handed to a caller that needs
     * the full set. Shared atlases across the resulting managers are deduped
     * by Phaser's loader on texture key, so the overlap isn't re-downloaded.
     *
     * To WIDEN a manager you already hold — a scene that turns out to need
     * one more animation — call `PokemonSpriteManager.loadAnimations()` on
     * it rather than asking here for a bigger set, which would hand back a
     * second manager and leave the sprites bound to the first.
     */
    loadPokemon(
        scene: Phaser.Scene,
        pokemonId: string,
        pokemonName: string,
        opts?: SpriteVariant & { animations?: readonly string[] },
    ): Promise<PokemonSpriteManager | undefined> {
        const paddedId = pokemonId.padStart(4, '0');
        const variant: SpriteVariant = { shiny: opts?.shiny, mega: opts?.mega, variantId: opts?.variantId };
        const variantKey = `${paddedId}${spriteVariantKey(variant)}`;
        const cacheKey = opts?.animations
            ? `${variantKey}:anims:${[...opts.animations].sort().join(',')}`
            : variantKey;

        const existing = this.loadedPokemon.get(cacheKey);
        if (existing?.scene === scene && existing.loadState !== 'error') {
            return existing.pending;
        }
        existing?.cancel();

        const manager = new PokemonSpriteManager(scene, paddedId, {
            resolveUrl: rel => this.assetService.getAssetUrl(rel),
            animations: opts?.animations,
        });
        const cancellation = new AbortController();
        let settle!: (manager: PokemonSpriteManager | undefined) => void;
        const pending = new Promise<PokemonSpriteManager | undefined>(resolve => { settle = resolve; });
        const entry: PokemonLoad = {
            id: cacheKey,
            name: pokemonName,
            scene,
            manager,
            loadState: 'loading',
            pending,
            cancel: () => {
                if (cancellation.signal.aborted) return;
                cancellation.abort();
                scene.events?.off('shutdown', entry.cancel);
                scene.events?.off('destroy', entry.cancel);
                manager.destroy();
                if (this.loadedPokemon.get(cacheKey) === entry) {
                    this.loadedPokemon.delete(cacheKey);
                    this.loadingState$.next(new Map(this.loadedPokemon));
                }
                settle(undefined);
            },
        };
        this.loadedPokemon.set(cacheKey, entry);
        scene.events?.once('shutdown', entry.cancel);
        scene.events?.once('destroy', entry.cancel);
        this.loadingState$.next(new Map(this.loadedPokemon));

        // Install the entry before starting work: synchronous subscribers and
        // concurrent callers must join the same request, including its cancellation.
        void (async () => {
            try {
                if (cancellation.signal.aborted) return;
                manager.preloadManifest();
                await new Promise<void>((resolve, reject) => {
                    const cleanup = () => {
                        scene.load.off('complete', complete);
                        scene.load.off('loaderror', fail);
                        cancellation.signal.removeEventListener('abort', abort);
                    };
                    const complete = () => { cleanup(); resolve(); };
                    const fail = (error: unknown) => { cleanup(); reject(error); };
                    const abort = () => { cleanup(); resolve(); };
                    scene.load.once('complete', complete);
                    scene.load.once('loaderror', fail);
                    cancellation.signal.addEventListener('abort', abort, { once: true });
                    try {
                        scene.load.start();
                    } catch (error) {
                        fail(error);
                    }
                });
                if (cancellation.signal.aborted) return;
                await manager.initialize(variant);
                if (cancellation.signal.aborted || this.loadedPokemon.get(cacheKey) !== entry) return;
                entry.loadState = 'loaded';
                this.loadingState$.next(new Map(this.loadedPokemon));
                settle(manager);
            } catch (error) {
                if (cancellation.signal.aborted || this.loadedPokemon.get(cacheKey) !== entry) return;
                console.error(`Failed to load Pokemon ${cacheKey}:`, error);
                manager.destroy();
                scene.events?.off('shutdown', entry.cancel);
                scene.events?.off('destroy', entry.cancel);
                entry.loadState = 'error';
                entry.error = String(error);
                this.loadingState$.next(new Map(this.loadedPokemon));
                settle(undefined);
            }
        })();
        return pending;
    }

    /**
     * Preload a small set of Pokemon
     */
    async preloadInitialPokemon(
        scene: Phaser.Scene,
        pokemonList: { id: string; name: string }[],
    ): Promise<void> {
        const promises = pokemonList.map(pokemon =>
            this.loadPokemon(scene, pokemon.id, pokemon.name),
        );

        await Promise.allSettled(promises);
    }

    /**
     * Get loaded Pokemon
     */
    getLoadedPokemon(pokemonId: string): LoadedPokemon | undefined {
        const paddedId = pokemonId.padStart(4, '0');
        return this.loadedPokemon.get(paddedId);
    }

    /**
     * Drop every cached manager for a species — all of them, not just the
     * default-variant one. A species can hold several entries at once (a
     * shiny, a mega, one per animation set), and they all key off the same
     * base id, so unloading "Pikachu" has to mean all the Pikachus.
     */
    unloadPokemon(pokemonId: string): void {
        const paddedId = pokemonId.padStart(4, '0');
        for (const [key, pokemon] of this.loadedPokemon.entries()) {
            if (baseSpeciesOf(key) !== paddedId) continue;
            pokemon.cancel();
        }
        this.loadingState$.next(new Map(this.loadedPokemon));
    }

    /**
     * Evict every cached manager whose species is not in `keepIds` — the
     * scene-boundary sweep (hub ↔ dungeon).
     *
     * Managers are cached per species AND per variant AND per animation
     * set, so without this a session that walks hub → dungeon → hub keeps
     * the hub's twelve counter NPCs alive behind the dungeon's cast and
     * accumulates a new narrowed manager for every set it ever asks for.
     * `PokemonSpriteManager.destroy()` is what makes the eviction real:
     * it hands the atlases and animations back to Phaser.
     *
     * Pass the species the NEXT scene will certainly want (the party) —
     * everything else is cheaper to re-request than to hold.
     */
    unloadAllExcept(keepIds: string[]): void {
        const keepSet = new Set(keepIds.map(id => id.padStart(4, '0')));

        for (const [key, pokemon] of this.loadedPokemon.entries()) {
            // ':shiny', ':mega:…' and ':anims:…' entries survive with their
            // base species, and are evicted with it.
            if (keepSet.has(baseSpeciesOf(key))) continue;
            pokemon.cancel();
        }

        this.loadingState$.next(new Map(this.loadedPokemon));
    }

}
