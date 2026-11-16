import type { Scene } from 'phaser';
import { BALANCE } from '../../../../shared/config/balance.config';
import { onReducedMotionChange } from '../../../../shared/lib/motion/reduced-motion';

export interface MotionLayer { destroy(): void; setReducedMotion(reduced: boolean): void }
export interface LiveZoneAnimation { ready: Promise<void>; destroy(): void }

/** One visit owns the subscription, bounded load attempts and mounted native layer. */
export function liveZoneAnimation<T extends MotionLayer>(scene: Scene, options: {
    reducedMotion: () => boolean;
    isCurrent?: () => boolean;
    load(signal: AbortSignal, isCurrent: () => boolean): Promise<T | null>;
    onLayer?(layer: T | undefined): void;
}): LiveZoneAnimation {
    let dead = false, layer: T | undefined;
    let pending: { controller: AbortController; promise: Promise<void> } | undefined;
    const current = () => !dead && (options.isCurrent?.() ?? true);
    const reconcile = (): Promise<void> => {
        if (!current()) { destroy(); return Promise.resolve(); }
        const reduced = options.reducedMotion();
        if (layer) { layer.setReducedMotion(reduced); return Promise.resolve(); }
        if (reduced) {
            pending?.controller.abort(); pending = undefined;
            return Promise.resolve();
        }
        if (pending) return pending.promise;
        const controller = new AbortController();
        const visitCurrent = () => current() && !controller.signal.aborted;
        const owned = () => visitCurrent() && !options.reducedMotion();
        const release = () => { if (pending?.controller === controller) pending = undefined; };
        const promise = (async () => {
            let timer: ReturnType<typeof setTimeout> | undefined;
            let abort!: () => void;
            const cancelled = new Promise<null>(resolve => {
                abort = () => resolve(null);
                controller.signal.addEventListener('abort', abort, { once: true });
                timer = setTimeout(() => controller.abort(), BALANCE.cutsceneBeatDeadlineMs);
            });
            const loading = options.load(controller.signal, visitCurrent).then(result => {
                if (!owned()) { result?.destroy(); return null; }
                return result;
            }, () => null);
            const result = await Promise.race([loading, cancelled]);
            clearTimeout(timer);
            controller.signal.removeEventListener('abort', abort);
            release();
            if (!owned()) { result?.destroy(); return; }
            layer = result ?? undefined;
            layer?.setReducedMotion(options.reducedMotion());
            options.onLayer?.(layer);
        })();
        pending = { controller, promise };
        return promise;
    };
    const stop = onReducedMotionChange(() => { void reconcile(); });
    const destroy = () => {
        if (dead) return;
        dead = true; stop(); pending?.controller.abort(); pending = undefined;
        scene.events.off('shutdown', destroy);
        layer?.destroy(); layer = undefined;
        options.onLayer?.(undefined);
    };
    scene.events.once('shutdown', destroy);
    return { ready: reconcile(), destroy };
}
