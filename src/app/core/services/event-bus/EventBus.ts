import { Events } from 'phaser';
import { DungeonGenerationResult } from '../../components/phaser-game/scenes/dungeon/dungeon-generator/dungeon-generator';

export const AppEvents = {
    DUNGEON_GENERATED: 'dungeon-generated',
    OPEN_DUNGEON_DIALOG: 'open-dungeon-dialog',
    CURRENT_SCENE_READY: 'current-scene-ready',
} as const;

type EventMap = {
    [AppEvents.DUNGEON_GENERATED]: { dungeon: DungeonGenerationResult };
    [AppEvents.OPEN_DUNGEON_DIALOG]: { dungeon: DungeonGenerationResult };
    [AppEvents.CURRENT_SCENE_READY]: Phaser.Scene;
};

export interface TypedEventEmitter<T> {
    emit<K extends keyof T>(event: K, args: T[K]): boolean;
    on<K extends keyof T>(event: K, fn: (args: T[K]) => void): this;
    off<K extends keyof T>(event: K, fn: (args: T[K]) => void): this;
    once<K extends keyof T>(event: K, fn: (args: T[K]) => void): this;
    removeAllListeners<K extends keyof T>(event?: K): this;
}

// Typed wrapper around Phaser.Events.EventEmitter
// Inspired by Claude + https://github.com/andywer/typed-emitter/blob/master/rxjs/index.d.ts
export class AppTypedEventEmitter
    extends Events.EventEmitter
    implements TypedEventEmitter<EventMap>
{
    override emit<K extends keyof EventMap>(
        event: K,
        args: EventMap[K],
    ): boolean {
        return super.emit(event, args);
    }

    override on<K extends keyof EventMap>(
        event: K,
        fn: (args: EventMap[K]) => void,
    ): this {
        return super.on(event, fn);
    }

    override off<K extends keyof EventMap>(
        event: K,
        fn: (args: EventMap[K]) => void,
    ): this {
        return super.off(event, fn);
    }
}

// Used to emit events between Frontend components and Phaser scenes
// https://newdocs.phaser.io/docs/3.70.0/Phaser.Events.EventEmitter
export const EventBus = new AppTypedEventEmitter();
