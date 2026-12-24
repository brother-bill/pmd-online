import { describe, expect, it, vi } from 'vitest';
import { ColosseumPresenter } from './colosseum-presenter';

/** A knocked-out fighter turns once at the bout's speed, then fades; the bout waits for neither. */
function presenter(opts: { reducedMotion: boolean }) {
    const timers: { ms: number; run: () => void }[] = [];
    const part = () => ({ scene: {}, x: 0, anims: { timeScale: 1 } });
    const fighter = {
        id: 'b0', side: 'blue', alive: true, hp: 3, dir: 'left', sprite: part(), shadow: part(), ring: part(), glow: part(),
        driver: { hasAnimation: () => true, getAnimDurationMs: () => 300, playEmote: vi.fn(), endEmote: vi.fn(), setIdle: vi.fn() },
    };
    const tween = vi.fn();
    const subject = Object.assign(Object.create(ColosseumPresenter.prototype), {
        scene: { time: { delayedCall: (ms: number, run: () => void) => timers.push({ ms, run }) }, tweens: { add: tween } },
        opts, speed: 3, hooks: {}, fighters: new Map([['b0', fighter]]), badges: new Map(), changed: vi.fn(),
        falling: new Set(), fallWaiters: [],
    }) as ColosseumPresenter;
    const faint = () => ColosseumPresenter.prototype['faint'].call(subject, [{ k: 'faint', id: 'b0' }]);
    return { subject, fighter, tween, timers, faint };
}

describe('a Colosseum faint', () => {
    it('spins at the bout’s speed, then fades', async () => {
        const h = presenter({ reducedMotion: false });
        h.faint();
        expect(h.fighter.alive).toBe(false);
        expect(h.fighter.driver.playEmote).toHaveBeenCalledExactlyOnceWith('Rotate', 'left', 300);
        expect(h.fighter.sprite.anims.timeScale).toBe(2);
        expect(h.timers.map(t => t.ms)).toEqual([150]);
        expect(h.tween).not.toHaveBeenCalled();
        h.timers[0]!.run();
        await vi.waitFor(() => expect(h.tween).toHaveBeenCalledTimes(1));
    });

    it('never fades a fighter the next bout already cleared', async () => {
        const h = presenter({ reducedMotion: false });
        h.faint();
        h.subject['fighters'].clear();
        h.timers[0]!.run();
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(h.tween).not.toHaveBeenCalled();
    });

    it('only fades under Reduce motion', () => {
        const h = presenter({ reducedMotion: true });
        h.faint();
        expect(h.fighter.driver.playEmote).not.toHaveBeenCalled();
        expect(h.tween).toHaveBeenCalledTimes(1);
    });

    it('lets `lastFall` go once the body has spun and faded, and at once when nobody is falling', async () => {
        const h = presenter({ reducedMotion: false });
        await h.subject.lastFall();
        h.faint();
        const fell = vi.fn();
        void h.subject.lastFall().then(fell);
        h.timers[0]!.run();
        await vi.waitFor(() => expect(h.tween).toHaveBeenCalledTimes(1));
        expect(fell).not.toHaveBeenCalled();
        (h.tween.mock.calls[0]![0] as { onComplete: () => void }).onComplete();
        await vi.waitFor(() => expect(fell).toHaveBeenCalledTimes(1));
    });
});
