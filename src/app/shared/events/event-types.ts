import { DungeonGenerationResult } from '../../core/components/phaser-game/scenes/dungeon/dungeon-generator/dungeon-generator';
import Phaser from 'phaser';

export const AppEvents = {
    DUNGEON_GENERATED: 'dungeon-generated',
    CURRENT_SCENE_READY: 'current-scene-ready',
} as const;

export type EventMap = {
    [AppEvents.DUNGEON_GENERATED]: { dungeon: DungeonGenerationResult };
    [AppEvents.CURRENT_SCENE_READY]: Phaser.Scene;
};

export interface TypedEventEmitter<T> {
    emit<K extends keyof T>(event: K, args: T[K]): boolean;
    on<K extends keyof T>(event: K, fn: (args: T[K]) => void): this;
    off<K extends keyof T>(event: K, fn: (args: T[K]) => void): this;
    once<K extends keyof T>(event: K, fn: (args: T[K]) => void): this;
    removeAllListeners<K extends keyof T>(event?: K): this;
}
