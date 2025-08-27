import { DungeonGenerationResult } from '../types/dungeon-generation';

export const AppEvents = {
    DUNGEON_GENERATED: 'dungeon-generated',
    POKEMON_CHANGED: 'pokemon-changed',
    PLAY_ANIMATION: 'play-animation',
    VARIANT_CHANGED: 'variant-changed',
} as const;

export type EventMap = {
    [AppEvents.DUNGEON_GENERATED]: { dungeon: DungeonGenerationResult };
    [AppEvents.POKEMON_CHANGED]: { pokemonId: string; variantId: string };
    [AppEvents.PLAY_ANIMATION]: { animationName: string; direction: string };
    [AppEvents.VARIANT_CHANGED]: { pokemonId: string; variantId: string };
};

export interface TypedEventEmitter<T> {
    emit<K extends keyof T>(event: K, args: T[K]): boolean;
    on<K extends keyof T>(event: K, fn: (args: T[K]) => void): this;
    off<K extends keyof T>(event: K, fn: (args: T[K]) => void): this;
    once<K extends keyof T>(event: K, fn: (args: T[K]) => void): this;
    removeAllListeners<K extends keyof T>(event?: K): this;
}
