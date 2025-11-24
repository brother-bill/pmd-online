import type { DungeonGenerationResult } from '../types/dungeon-generation';

export const AppEvents = {
    DUNGEON_GENERATED: 'dungeon-generated',
    DUNGEON_CHANGED: 'DUNGEON_CHANGED',
    POKEMON_CHANGED: 'pokemon-changed',
    PLAY_ANIMATION: 'play-animation',
    PLAY_PARTICLE: 'play-particle',
    VARIANT_CHANGED: 'variant-changed',
} as const;

export interface EventMap {
    [AppEvents.DUNGEON_GENERATED]: { dungeon: DungeonGenerationResult };
    [AppEvents.DUNGEON_CHANGED]: { mapName: string };
    [AppEvents.POKEMON_CHANGED]: { pokemonId: string; variantId: string };
    [AppEvents.PLAY_ANIMATION]: { animationName: string; direction: string };
    [AppEvents.PLAY_PARTICLE]: {
        key: string;
        direction?:
            | 'down'
            | 'down-right'
            | 'right'
            | 'up-right'
            | 'up'
            | 'up-left'
            | 'left'
            | 'down-left';
        durationMs?: number;
        mode?: 'once' | 'for' | 'to';
        distanceTiles?: number;
    };
    [AppEvents.VARIANT_CHANGED]: { pokemonId: string; variantId: string };
}

export interface TypedEventEmitter<T> {
    emit<K extends keyof T>(event: K, args: T[K]): boolean;
    on<K extends keyof T>(event: K, fn: (args: T[K]) => void): this;
    off<K extends keyof T>(event: K, fn: (args: T[K]) => void): this;
    once<K extends keyof T>(event: K, fn: (args: T[K]) => void): this;
    removeAllListeners<K extends keyof T>(event?: K): this;
}
