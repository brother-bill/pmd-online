import { EventEmitter } from 'node:events';
import type { Scene } from 'phaser';
import { liveZoneAnimation } from './live-zone-animation';
import { prefersReducedMotion, setReducedMotionOverride } from '../../../../shared/lib/motion/reduced-motion';
import { BALANCE } from '../../../../shared/config/balance.config';

const layer = () => ({ destroy: vi.fn(), setReducedMotion: vi.fn() });
const scene = () => ({ events: new EventEmitter() });
const tick = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

describe('visit-owned live zone motion', () => {
    afterEach(() => vi.useRealTimers());

    it('starts from an initially still painting on the actual toggle, freezes and resumes the mounted layer', async () => {
        setReducedMotionOverride(true);
        const h = scene(), art = layer(), load = vi.fn(async () => art), onLayer = vi.fn();
        const owner = liveZoneAnimation(h as unknown as Scene, { reducedMotion: prefersReducedMotion, load, onLayer });
        await owner.ready;
        expect(load).not.toHaveBeenCalled();
        setReducedMotionOverride(false); await tick();
        expect(load).toHaveBeenCalledOnce(); expect(onLayer).toHaveBeenLastCalledWith(art);
        setReducedMotionOverride(true);
        expect(art.setReducedMotion).toHaveBeenLastCalledWith(true);
        setReducedMotionOverride(false);
        expect(art.setReducedMotion).toHaveBeenLastCalledWith(false);
        expect(load).toHaveBeenCalledOnce();
        owner.destroy(); owner.destroy();
        setReducedMotionOverride(true); setReducedMotionOverride(false);
        expect(load).toHaveBeenCalledOnce(); expect(art.destroy).toHaveBeenCalledOnce();
        expect(h.events.listenerCount('shutdown')).toBe(0);
    });

    it('cancels a pending mount in both toggle directions and destroys a late obsolete result', async () => {
        setReducedMotionOverride(false);
        const h = scene(), onLayer = vi.fn(), signals: AbortSignal[] = [];
        const completions: ((value: ReturnType<typeof layer>) => void)[] = [];
        const load = vi.fn((signal: AbortSignal) => {
            signals.push(signal);
            return new Promise<ReturnType<typeof layer>>(resolve => completions.push(resolve));
        });
        const owner = liveZoneAnimation(h as unknown as Scene, { reducedMotion: prefersReducedMotion, load, onLayer });
        setReducedMotionOverride(true); await owner.ready;
        expect(signals[0].aborted).toBe(true);
        setReducedMotionOverride(false);
        expect(load).toHaveBeenCalledTimes(2);
        const old = layer(); completions[0](old); await tick();
        expect(old.destroy).toHaveBeenCalledOnce(); expect(onLayer).not.toHaveBeenCalled();
        const current = layer(); completions[1](current); await tick();
        expect(onLayer).toHaveBeenLastCalledWith(current);
        h.events.emit('shutdown');
        expect(current.destroy).toHaveBeenCalledOnce();
        setReducedMotionOverride(true); setReducedMotionOverride(false);
        expect(load).toHaveBeenCalledTimes(2);
    });

    it('bounds a stuck sheet load and prevents a stale visit from mounting its late result', async () => {
        vi.useFakeTimers(); setReducedMotionOverride(false);
        const h = scene(), onLayer = vi.fn(); let finish!: (value: ReturnType<typeof layer>) => void;
        let current = true;
        const owner = liveZoneAnimation(h as unknown as Scene, { reducedMotion: prefersReducedMotion,
            isCurrent: () => current, onLayer, load: () => new Promise<ReturnType<typeof layer>>(resolve => { finish = resolve; }) });
        await vi.advanceTimersByTimeAsync(BALANCE.cutsceneBeatDeadlineMs); await owner.ready;
        current = false;
        const late = layer(); finish(late); await tick();
        expect(late.destroy).toHaveBeenCalledOnce(); expect(onLayer).not.toHaveBeenCalled();
        owner.destroy();
    });
});
