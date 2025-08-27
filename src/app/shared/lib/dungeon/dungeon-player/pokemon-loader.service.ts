// pokemon-loader.service.ts
import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { PokemonSpriteManager } from '../lib/dungeon/dungeon-player/pokemon-sprite-manager';
import { AssetService } from '../../core/services/asset.service';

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
    private loadedPokemon = new Map<string, LoadedPokemon>();
    private loadingState$ = new BehaviorSubject<Map<string, LoadedPokemon>>(
        new Map(),
    );

    constructor(private assetService: AssetService) {}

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
        const manifestUrl = this.assetService.getAssetUrl(
            `sprites/${paddedId}/manifest.json`,
        );

        try {
            const response = await fetch(manifestUrl, { method: 'HEAD' });
            return response.ok;
        } catch {
            return false;
        }
    }

    /**
     * Load Pokemon on demand
     */
    async loadPokemon(
        scene: Phaser.Scene,
        pokemonId: string,
        pokemonName: string,
    ): Promise<PokemonSpriteManager | undefined> {
        const paddedId = pokemonId.padStart(4, '0');

        // Check if already loaded
        const existing = this.loadedPokemon.get(paddedId);
        if (existing?.loadState === 'loaded' && existing.manager) {
            return existing.manager;
        }

        // Mark as loading
        this.updateLoadState(paddedId, pokemonName, 'loading');

        try {
            // Create manager
            const manager = new PokemonSpriteManager(scene, paddedId, {
                resolveUrl: rel => this.assetService.getAssetUrl(rel),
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

            // Mark as loaded
            this.updateLoadState(paddedId, pokemonName, 'loaded', manager);

            return manager;
        } catch (error) {
            console.error(`Failed to load Pokemon ${paddedId}:`, error);
            this.updateLoadState(
                paddedId,
                pokemonName,
                'error',
                undefined,
                String(error),
            );
            return undefined;
        }
    }

    /**
     * Preload a small set of Pokemon
     */
    async preloadInitialPokemon(
        scene: Phaser.Scene,
        pokemonList: Array<{ id: string; name: string }>,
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
     * Clear a Pokemon from memory (for memory management)
     */
    unloadPokemon(pokemonId: string): void {
        const paddedId = pokemonId.padStart(4, '0');
        const pokemon = this.loadedPokemon.get(paddedId);

        if (pokemon?.manager) {
            pokemon.manager.destroy();
        }

        this.loadedPokemon.delete(paddedId);
        this.loadingState$.next(new Map(this.loadedPokemon));
    }

    /**
     * Clear all except specified Pokemon (for memory management)
     */
    unloadAllExcept(keepIds: string[]): void {
        const keepSet = new Set(keepIds.map(id => id.padStart(4, '0')));

        for (const [id, pokemon] of this.loadedPokemon.entries()) {
            if (!keepSet.has(id)) {
                if (pokemon.manager) {
                    pokemon.manager.destroy();
                }
                this.loadedPokemon.delete(id);
            }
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
