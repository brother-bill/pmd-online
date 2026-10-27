import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeAudioContext } from '../../../../testing/fake-audio-context';
import type { GuardedSoundManager } from './background-sfx';
import { guardBackgroundSfx } from './background-sfx';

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
