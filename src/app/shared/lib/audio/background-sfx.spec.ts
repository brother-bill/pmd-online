import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeAudioContext } from '../../../../testing/fake-audio-context';
import type { GuardedSoundManager } from './background-sfx';
import { PHASER_GAME_VISIBLE, VISIBLE_NUDGE_DELAY_MS, WAKE_EVERY_MS, guardBackgroundSfx } from './background-sfx';

/**
 * Phaser's WebAudioSoundManager as far as this bug goes: `play()` starts a
 * source at `context.currentTime` whatever the context's state, a
 * suspended context holds every such start until `resume()` and then plays
 * them together, and each source sounds at its own volume × the manager's
 * master gain.
 */
class FakeSoundManager implements GuardedSoundManager {
    pauseOnBlur = true;
    locked = false;
    volume = 1;
    readonly context = new FakeAudioContext();
    /** Sources started, held while the context is suspended. */
    private pending: { key: string; at: number; gain: number }[] = [];
    /** What actually came out of the speakers, in order. */
    readonly heard: { key: string; at: number; gain: number }[] = [];
    readonly playCalls: string[] = [];

    play(key: string, extra?: unknown): boolean {
        this.playCalls.push(key);
        const volume = (extra as { volume?: number } | undefined)?.volume ?? 1;
        this.pending.push({ key, at: this.context.currentTime, gain: volume * this.volume });
        this.flush();
        return true;
    }

    playAudioSprite(key: string, spriteName: string, config?: unknown): boolean {
        return this.play(`${key}:${spriteName}`, config);
    }

    /** Phaser's own blur handling (BaseSoundManager.onGameBlur). */
    blur(): void {
        if (this.pauseOnBlur) this.context.state = 'suspended';
    }

    focus(): void {
        this.context.state = 'running';
        this.flush();
    }

    private flush(): void {
        if (this.context.state !== 'running') return;
        this.heard.push(...this.pending);
        this.pending = [];
    }
}

function setVisibility(state: DocumentVisibilityState): void {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
    document.dispatchEvent(new Event('visibilitychange'));
}

describe('guardBackgroundSfx', () => {
    let manager: FakeSoundManager;
    let sfxGain: number;
    let release: () => void;

    beforeEach(() => {
        vi.useFakeTimers();
        setVisibility('visible');
        manager = new FakeSoundManager();
        manager.context.state = 'running';
        sfxGain = 0.3 * 0.8;
        release = guardBackgroundSfx(manager, { gain: () => sfxGain });
    });

    afterEach(() => {
        release();
        delete (document as unknown as Record<string, unknown>)['visibilityState'];
        vi.useRealTimers();
    });

    it('plays through the master × sfx gain while the page is visible', () => {
        expect(manager.play('DUN_Hit_Neutral', { volume: 0.4 })).toBe(true);

        expect(manager.heard).toEqual([{ key: 'DUN_Hit_Neutral', at: 0, gain: 0.4 * 0.3 * 0.8 }]);
    });

    it('does not suspend on blur, so an unfocused window on another monitor plays live', () => {
        expect(manager.pauseOnBlur).toBe(false);
        manager.blur();
        manager.context.currentTime = 3;

        manager.play('DUN_Ember', { volume: 0.4 });
        expect(manager.heard).toEqual([{ key: 'DUN_Ember', at: 3, gain: 0.4 * 0.24 }]);
    });

    it('drops sounds asked for while hidden, and nothing bursts on return', () => {
        setVisibility('hidden');
        for (let i = 0; i < 20; i++) {
            expect(manager.play('DUN_Ember', { volume: 0.4 })).toBe(false);
        }
        expect(manager.playAudioSprite('ui', 'select')).toBe(false);
        expect(manager.playCalls).toEqual([]);

        manager.context.currentTime = 60;
        setVisibility('visible');
        manager.focus();
        vi.advanceTimersByTime(10_000);
        expect(manager.heard).toEqual([]);

        manager.play('DUN_Ember', { volume: 0.4 });
        expect(manager.heard).toEqual([{ key: 'DUN_Ember', at: 60, gain: 0.4 * 0.24 }]);
    });

    it('drops sounds while the context is not running instead of queueing them', () => {
        // Before the first gesture, iOS "interrupted", or Phaser's own
        // suspend/resume on the way back to a visible page.
        manager.context.state = 'suspended';
        manager.locked = true;
        for (let i = 0; i < 5; i++) manager.play('menuSelect');
        expect(manager.context.resumeCalls).toBe(0);
        manager.locked = false;
        manager.focus();

        expect(manager.heard).toEqual([]);
    });

    it('nudges a visible, unlocked context left suspended back to running', async () => {
        manager.context.state = 'suspended';
        expect(manager.play('menuSelect')).toBe(false);
        await Promise.resolve();

        expect(manager.context.resumeCalls).toBe(1);
        expect(manager.context.state).toBe('running');
        expect(manager.play('menuSelect')).toBe(true);
        expect(manager.heard).toHaveLength(1);
    });

    it('does not nudge while hidden', () => {
        setVisibility('hidden');
        manager.context.state = 'suspended';
        manager.play('menuSelect');

        expect(manager.context.resumeCalls).toBe(0);
    });

    it('re-syncs the master gain before each play, so a reset node never plays at full volume', () => {
        // Phaser's setAudioContext rebuilds the master node at gain 1
        manager.volume = 1;
        manager.play('menuSelect', { volume: 0.5 });

        expect(manager.volume).toBeCloseTo(0.24);
        expect(manager.heard[0]?.gain).toBeCloseTo(0.5 * 0.24);
    });

    it('applies the settings again when the page comes back, including changes made while away', () => {
        setVisibility('hidden');
        sfxGain = 0.1;
        manager.volume = 1;
        setVisibility('visible');

        expect(manager.volume).toBeCloseTo(0.1);
    });

    it('treats a zero or broken gain as silence, never as the default of 1', () => {
        sfxGain = Number.NaN;
        manager.play('menuSelect');
        expect(manager.volume).toBe(0);

        sfxGain = 0;
        manager.play('menuSelect');
        expect(manager.heard.every(sound => sound.gain === 0)).toBe(true);
    });

    it('restores the manager on release', () => {
        const guardedPlay = manager.play;
        release();
        expect(manager.play).not.toBe(guardedPlay);
        expect(manager.pauseOnBlur).toBe(true);
        setVisibility('hidden');
        expect(manager.play('menuSelect')).toBe(true);
        release = () => {};
    });
});

/** The slice of Phaser's EventEmitter the visibility swap touches (`on` / `off` with a context). */
class FakeGameEvents {
    readonly listeners: { event: string; fn: () => void; context?: unknown }[] = [];

    on(event: string, fn: () => void, context?: unknown): this {
        this.listeners.push({ event, fn, context });
        return this;
    }

    off(event: string, fn: () => void, context?: unknown): this {
        const at = this.listeners.findIndex(l => l.event === event && l.fn === fn && (context === undefined || l.context === context));
        if (at >= 0) this.listeners.splice(at, 1);
        return this;
    }

    emit(event: string): void {
        for (const l of [...this.listeners]) if (l.event === event) l.fn.call(l.context);
    }
}

/**
 * Sentry PMD-ONLINE-10: Phaser's WebAudioSoundManager registers
 * `onGameVisible` on the game's VISIBLE event and, 100ms after every return
 * to the tab, calls `context.suspend(); context.resume();` with neither
 * promise caught. Before the first gesture the browser refuses that resume
 * (Firefox: "NotAllowedError: The play method is not allowed by the user
 * agent…"), and nobody handled the rejection.
 */
describe('guardBackgroundSfx: the return-to-tab nudge', () => {
    const refusal = () =>
        Object.assign(new Error('The play method is not allowed by the user agent or the platform in the current context'), {
            name: 'NotAllowedError',
        });

    function phaserLikeManager(locked: boolean) {
        const events = new FakeGameEvents();
        const context = {
            state: 'suspended',
            suspend: vi.fn(() => Promise.resolve()),
            resume: vi.fn(() => Promise.reject(refusal())),
        };
        const manager = {
            pauseOnBlur: true,
            locked,
            volume: 1,
            context,
            game: { events },
            play: () => true,
            // Phaser's own: uncaught on purpose, so a leak fails the spec run.
            onGameVisible(this: { context: typeof context }) {
                setTimeout(() => {
                    void this.context.suspend();
                    void this.context.resume();
                }, 100);
            },
        } satisfies GuardedSoundManager & Record<string, unknown>;
        events.on(PHASER_GAME_VISIBLE, manager.onGameVisible, manager);
        return { manager, events, context };
    }

    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it("takes Phaser's uncaught handler off the VISIBLE event and catches a refused resume", async () => {
        const { manager, events, context } = phaserLikeManager(false);
        const release = guardBackgroundSfx(manager, { gain: () => 1 });

        expect(events.listeners.filter(l => l.fn === manager.onGameVisible)).toEqual([]);
        expect(events.listeners).toHaveLength(1);

        events.emit(PHASER_GAME_VISIBLE);
        await vi.advanceTimersByTimeAsync(VISIBLE_NUDGE_DELAY_MS);
        // The iOS nudge still happens, and its refusal is caught: a leaked
        // rejection would fail this spec file as an unhandled error.
        expect(context.suspend).toHaveBeenCalledOnce();
        expect(context.resume).toHaveBeenCalledOnce();
        await expect(context.resume.mock.results[0].value).rejects.toThrow(/play method/);
        release();
    });

    it('does not ask for a resume before the first gesture (Phaser still locked)', async () => {
        const { manager, events, context } = phaserLikeManager(true);
        const release = guardBackgroundSfx(manager, { gain: () => 1 });

        events.emit(PHASER_GAME_VISIBLE);
        events.emit(PHASER_GAME_VISIBLE);
        await vi.advanceTimersByTimeAsync(VISIBLE_NUDGE_DELAY_MS * 3);
        expect(context.suspend).not.toHaveBeenCalled();
        expect(context.resume).not.toHaveBeenCalled();
        release();
    });

    it("puts Phaser's handler back on release", () => {
        const { manager, events } = phaserLikeManager(false);
        guardBackgroundSfx(manager, { gain: () => 1 })();

        expect(events.listeners).toEqual([{ event: PHASER_GAME_VISIBLE, fn: manager.onGameVisible, context: manager }]);
    });
});

/**
 * Sentry PMD-ONLINE-Z, 44 of 48 events on iOS: Phaser's `update` calls
 * `onFocus`, a bare `context.resume()`, on every step while the context is
 * suspended or interrupted, and an iPhone that will not start its audio
 * device rejects each one.
 */
describe("guardBackgroundSfx: Phaser's per-step resume, and the background", () => {
    function steppedManager(locked = false) {
        const context = {
            state: 'interrupted',
            suspend: vi.fn(() => Promise.resolve()),
            resume: vi.fn(() => Promise.reject(new DOMException('Failed to start the audio device', 'InvalidStateError'))),
        };
        const manager = {
            pauseOnBlur: true,
            locked,
            volume: 1,
            context,
            play: () => true,
            // Phaser's own: uncaught on purpose, so a leak fails the spec run.
            onFocus() {
                void context.resume();
            },
        };
        let tell: (held: boolean) => void = () => undefined;
        const undo = vi.fn();
        const release = guardBackgroundSfx(manager, {
            gain: () => 1,
            onHold: listener => {
                tell = listener;
                return undo;
            },
        });
        return { manager, context, release, undo, hold: (held: boolean) => tell(held) };
    }

    beforeEach(() => {
        vi.useFakeTimers();
        setVisibility('visible');
    });
    afterEach(() => {
        vi.useRealTimers();
        Reflect.deleteProperty(document, 'visibilityState');
    });

    it('catches a refused resume, and asks a few times a second rather than every frame', async () => {
        const { manager, context, release } = steppedManager();
        for (let ms = 0; ms < WAKE_EVERY_MS * 2; ms += 10) {
            manager.onFocus();
            await vi.advanceTimersByTimeAsync(10);
        }
        expect(context.resume).toHaveBeenCalledTimes(2);
        release();
    });

    it('never asks on a hidden page', () => {
        const { manager, context, release } = steppedManager();
        setVisibility('hidden');
        manager.onFocus();
        expect(context.resume).not.toHaveBeenCalled();
        release();
    });

    it('suspends the context with the hold, asks for nothing under it, and resumes it after', () => {
        const { manager, context, release, hold } = steppedManager();
        hold(true);
        expect(context.suspend).toHaveBeenCalledOnce();
        // The page may still say it is visible (`pagehide` alone).
        manager.onFocus();
        expect(manager.play()).toBe(false);
        expect(context.resume).not.toHaveBeenCalled();
        hold(false);
        expect(context.resume).toHaveBeenCalledOnce();
        release();
    });

    it('leaves a context no gesture has started yet alone', () => {
        const { context, release, hold } = steppedManager(true);
        hold(true);
        hold(false);
        expect(context.suspend).not.toHaveBeenCalled();
        expect(context.resume).not.toHaveBeenCalled();
        release();
    });

    it("puts Phaser's resume back on release", () => {
        const { manager, release, undo } = steppedManager();
        const ours = manager.onFocus;
        release();
        expect(manager.onFocus).not.toBe(ours);
        expect(undo).toHaveBeenCalledOnce();
    });
});
