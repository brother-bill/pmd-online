import { Events } from 'phaser';
import type { EventMap, TypedEventEmitter } from './event-types';

// Typed wrapper around Phaser.Events.EventEmitter
class AppTypedEventEmitter extends Events.EventEmitter implements TypedEventEmitter<EventMap> {
    override emit<K extends keyof EventMap>(event: K, args: EventMap[K]): boolean {
        // Listeners run synchronously inside the EMITTER's call stack — a
        // throwing listener would otherwise unwind into (and kill) the turn
        // engine's loop, freezing all input. Contain it here.
        try {
            return super.emit(event, args);
        } catch (error) {
            console.error(`[EventBus] listener for "${String(event)}" threw`, error);
            return false;
        }
    }

    override on<K extends keyof EventMap>(event: K, fn: (args: EventMap[K]) => void): this {
        return super.on(event, fn);
    }

    override off<K extends keyof EventMap>(event: K, fn: (args: EventMap[K]) => void): this {
        return super.off(event, fn);
    }
}

// Used to emit events between Frontend components and Phaser scenes
// https://newdocs.phaser.io/docs/3.70.0/Phaser.Events.EventEmitter
export const EventBus = new AppTypedEventEmitter();
