import { Events } from 'phaser';
import { EventMap, TypedEventEmitter } from './event-types';

// Typed wrapper around Phaser.Events.EventEmitter
class AppTypedEventEmitter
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
