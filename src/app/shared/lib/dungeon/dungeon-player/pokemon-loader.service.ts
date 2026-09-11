// pokemon-loader.service.ts
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import { BehaviorSubject } from 'rxjs';
import { PokemonSpriteManager } from './pokemon-sprite-manager';
import { AssetService } from '../../../../core/services/asset.service';

/**
 * The padded dex id a cache key belongs to. Keys are
 * `<id>[:shiny|:mega:<forme>][:anims:<names>]`, so the species is always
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

@Injectable({
    providedIn: 'root',
})
export class PokemonLoaderService {
    private assetService = inject(AssetService);

    private loadedPokemon = new Map<string, LoadedPokemon>();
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
     * Load Pokemon on demand.
     *
     * `opts.shiny` returns a SEPARATE manager instance switched to the shiny
     * variant (cache key `<id>:shiny`). Managers carry a mutable
     * currentVariant that every sprite of that species resolves animations
     * through, so a shiny and a normal of the same species must never share
     * one — switching the shared instance repaints them all.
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
    async loadPokemon(
        scene: Phaser.Scene,
        pokemonId: string,
        pokemonName: string,
        opts?: { shiny?: boolean; mega?: string; animations?: readonly string[] },
    ): Promise<PokemonSpriteManager | undefined> {
        const paddedId = pokemonId.padStart(4, '0');
        const variantKey = opts?.mega
            ? `${paddedId}:mega:${opts.mega}`
            : opts?.shiny
              ? `${paddedId}:shiny`
              : paddedId;
        const cacheKey = opts?.animations
            ? `${variantKey}:anims:${[...opts.animations].sort().join(',')}`
            : variantKey;

        // Check if already loaded
        const existing = this.loadedPokemon.get(cacheKey);
        if (existing?.loadState === 'loaded' && existing.manager) {
            return existing.manager;
        }

        // Mark as loading
        this.updateLoadState(cacheKey, pokemonName, 'loading');

        try {
            // Create manager
            const manager = new PokemonSpriteManager(scene, paddedId, {
                resolveUrl: rel => this.assetService.getAssetUrl(rel),
                animations: opts?.animations,
            });

            // Preload manifest
            manager.preloadManifest();

            // Wait for load
            await new Promise<void>((resolve, reject) => {
                scene.load.once('complete', resolve);
                scene.load.once('loaderror', reject);
                scene.load.start();
            });

            // Initialize manager
            await manager.initialize();

            if (opts?.mega) {
                // Prefer the variant whose forme matches (X/Y); else any mega
                // variant; else the base coat still fights (no mega art yet).
                const megaVariants = manager.getAvailableVariants().filter(v => v.isMega);
                const suffix = opts.mega.slice('Mega'.length).replace('-', '').toLowerCase(); // '', 'x', 'y'
                const match =
                    (suffix &&
                        megaVariants.find(v =>
                            v.name.toLowerCase().replace(/[^a-z]/g, '').endsWith(suffix),
                        )) ||
                    megaVariants[0];
                if (match) await manager.switchVariant(match.id);
            } else if (opts?.shiny) {
                // No shiny pack → the normal coat still fights (pit rule)
                const shiny = manager.getAvailableVariants().find(v => v.isShiny);
                if (shiny) await manager.switchVariant(shiny.id);
            }

            // Mark as loaded
            this.updateLoadState(cacheKey, pokemonName, 'loaded', manager);

            return manager;
        } catch (error) {
            console.error(`Failed to load Pokemon ${cacheKey}:`, error);
            this.updateLoadState(cacheKey, pokemonName, 'error', undefined, String(error));
            return undefined;
        }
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
            pokemon.manager?.destroy();
            this.loadedPokemon.delete(key);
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
            pokemon.manager?.destroy();
            this.loadedPokemon.delete(key);
        }

        this.loadingState$.next(new Map(this.loadedPokemon));
    }

    private updateLoadState(
        pokemonId: string,
        name: string,
        state: LoadedPokemon['loadState'],
        manager?: PokemonSpriteManager,
        error?: string,
    ): void {
        const pokemon: LoadedPokemon = {
            id: pokemonId,
            name: name,
            loadState: state,
            manager,
            error,
        };

        this.loadedPokemon.set(pokemonId, pokemon);
        this.loadingState$.next(new Map(this.loadedPokemon));
    }
}
