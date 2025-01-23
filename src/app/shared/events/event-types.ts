import { DungeonGenerationResult } from '../../feature/dungeon/dungeon-generator/dungeon-generator';

export const AppEvents = {
    DUNGEON_GENERATED: 'dungeon-generated',
} as const;

export type EventMap = {
    [AppEvents.DUNGEON_GENERATED]: { dungeon: DungeonGenerationResult };
};

export interface TypedEventEmitter<T> {
    emit<K extends keyof T>(event: K, args: T[K]): boolean;
    on<K extends keyof T>(event: K, fn: (args: T[K]) => void): this;
    off<K extends keyof T>(event: K, fn: (args: T[K]) => void): this;
    once<K extends keyof T>(event: K, fn: (args: T[K]) => void): this;
    removeAllListeners<K extends keyof T>(event?: K): this;
}
