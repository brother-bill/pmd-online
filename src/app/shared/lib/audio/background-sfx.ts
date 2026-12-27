/**
 * One-shot sound effects in a background tab: dropped, never queued.
 *
 * The bug (owner report, 2026-10-27): with the tab in the background, or
 * the window unfocused on another monitor, ability sounds were silent;
 * clicking back in played them ALL AT ONCE, at what sounded like full
 * volume whatever the sliders said. What happened:
 *
 * 1. Phaser's sound manager has `pauseOnBlur` on by default. On window blur
 *    it calls `context.suspend()` on its AudioContext, and that includes a
 *    window that is still visible on a second monitor.
 * 2. `sound.play()` still works on a suspended context. Each call builds a
 *    buffer source and `start()`s it at `context.currentTime`, which a
 *    suspended context has frozen. Every sound asked for while away was
 *    scheduled for the same instant.
 * 3. On focus Phaser `resume()`s and every queued source starts on the same
 *    sample. Each one WAS at the player's master × sfx level, but twenty
 *    copies of the same waveform add up to twenty times the amplitude and
 *    clip at full scale. Measured in headless Chromium with Phaser 4.2.1:
 *    one sound peaks at 0.085, ten queued ones at 0.849.
 *
 * The fix, applied to the ONE global sound manager every scene shares (so
 * `LibSoundFxService`, `BattleSfxService`, menus and scenes calling
 * `this.sound.play` directly are all covered):
 *
 * - `pauseOnBlur = false`. Blurring the window no longer suspends anything,
 *   so a visible window on another monitor plays its sounds live, at the
 *   moment they happen.
 * - `play()` / `playAudioSprite()` refuse (return `false`) while the page
 *   is hidden or the context is not `running` (suspended before the first
 *   gesture, iOS `interrupted`, Phaser's 100ms suspend/resume on return).
 *   Hidden-time sounds are DROPPED, none deferred, so nothing bursts when
 *   the page comes back. A one-shot is feedback for "now"; heard later it
 *   is noise.
 * - Every sound that does play goes through the settings: the manager's
 *   master gain is re-synced to the player's master × sfx before each
 *   play and whenever the page becomes visible, so even a master node
 *   rebuilt behind our back (Phaser's `setAudioContext`) cannot play at
 *   the default gain of 1.
 *
 * - Phaser's own return-to-the-tab nudge (`onGameVisible`: 100ms later,
 *   `context.suspend()` then `context.resume()`, for iOS) is swapped for one
 *   that catches both promises and waits for the first gesture. Phaser's
 *   leaves both uncaught on every return to the tab, the loading screen
 *   included, and a resume the browser refuses before a gesture is an
 *   unhandled rejection: Firefox rejects a blocked audio start with
 *   "NotAllowedError: The play method is not allowed by the user agent",
 *   which is what Sentry PMD-ONLINE-10 recorded. Before that first gesture
 *   there is nothing to wake anyway; Phaser's own unlock and the boot gate
 *   start the sound on it.
 *
 * - Phaser's per-frame resume is swapped the same way. Its sound manager
 *   calls `context.resume()` on EVERY game step while the context is
 *   suspended or interrupted, with nothing catching the promise. An iPhone
 *   that will not start its audio device rejects each one: "InvalidStateError:
 *   Failed to start the audio device", Sentry PMD-ONLINE-Z. The swap catches
 *   it, asks a few times a second at most, and never on a hidden page.
 * - While the game is held silent in the background (`onHold`, which is
 *   `AudioGraphService`'s), Phaser's context is suspended with everything
 *   else, and resumed on the way back.
 *
 * Music does not go through Phaser: `AudioGraphService` owns it, and what
 * becomes of it in the background.
 */

import { clamp01 } from '../util/clamp';

/** The slice of Phaser's `BaseSoundManager` this touches. */
export interface GuardedSoundManager {
    play(key: string, extra?: unknown): boolean;
    playAudioSprite?(key: string, spriteName: string, config?: unknown): boolean;
    volume: number;
    pauseOnBlur: boolean;
    /** Web Audio only; the HTML5 fallback manager has none. */
    context?: { readonly state: string; resume?(): Promise<void>; suspend?(): Promise<void> };
    /** True until Phaser's own first-gesture unlock has run. */
    locked?: boolean;
    /** Web Audio only: Phaser's handler for the game's `VISIBLE` event. */
    onGameVisible?: () => void;
    /** The game whose `VISIBLE` event that handler is registered on. */
    game?: { events: GameEventsLike };
}

/** The slice of Phaser's game `EventEmitter` the visibility swap needs. */
export interface GameEventsLike {
    on(event: string, fn: () => void, context?: unknown): unknown;
    off(event: string, fn: () => void, context?: unknown): unknown;
}

/** `Phaser.Core.Events.VISIBLE`, the event Phaser's sound manager wakes the context on. */
export const PHASER_GAME_VISIBLE = 'visible';

/** Phaser's wait before its iOS suspend/resume on return (`onGameVisible`). */
export const VISIBLE_NUDGE_DELAY_MS = 100;

/** Phaser's per-step resume asks this often at most. */
export const WAKE_EVERY_MS = 250;

export interface BackgroundSfxOptions {
    /** The player's effective SFX gain (master × sfx), read at play time. */
    gain: () => number;
    /** Told when the game is silenced in the background (true) and when that ends; returns the undo. */
    onHold?: (listener: (held: boolean) => void) => () => void;
    document?: Document;
}

/**
 * Install the guard on the game's sound manager. Returns the undo.
 */
export function guardBackgroundSfx(
    manager: GuardedSoundManager,
    { gain, onHold, document: doc = document }: BackgroundSfxOptions,
): () => void {
    const originalPlay = manager.play;
    const originalSprite = manager.playAudioSprite;
    const originalPauseOnBlur = manager.pauseOnBlur;

    let held = false;
    /** Nobody is in front of the page: nothing plays, and nothing asks for the audio device. */
    const away = (): boolean => held || doc.visibilityState === 'hidden';

    const audible = (): boolean => {
        if (away()) return false;
        const context = manager.context;
        if (context === undefined || context.state === 'running') return true;
        // Visible, unlocked, yet not running: Phaser's suspend/resume on the
        // way back can lose the race and leave it suspended until its next
        // step. Nudge it so the NEXT sound is heard; this one is dropped.
        if (!manager.locked) void context.resume?.().catch(() => undefined);
        return false;
    };

    const syncGain = (): void => {
        const wanted = safeGain(gain());
        // The Web Audio getter reads a float32 AudioParam back (0.3 comes back
        // as 0.30000001), so compare loosely or every play rewrites it.
        if (Math.abs(manager.volume - wanted) > GAIN_EPSILON) manager.volume = wanted;
    };

    manager.pauseOnBlur = false;
    manager.play = function play(this: GuardedSoundManager, key, extra) {
        if (!audible()) return false;
        syncGain();
        return originalPlay.call(manager, key, extra);
    };
    if (originalSprite) {
        manager.playAudioSprite = function playAudioSprite(key, spriteName, config) {
            if (!audible()) return false;
            syncGain();
            return originalSprite.call(manager, key, spriteName, config);
        };
    }

    const onVisibility = (): void => {
        if (doc.visibilityState !== 'hidden') syncGain();
    };
    doc.addEventListener('visibilitychange', onVisibility);
    syncGain();
    const restoreVisibleNudge = quietVisibleNudge(manager, away);
    const restoreWake = quietWake(manager, away);
    const releaseHold = onHold?.(next => {
        held = next;
        const context = manager.context;
        // Before the first gesture there is nothing to suspend, and a resume would be refused.
        if (!context || manager.locked) return;
        void (held ? context.suspend?.() : context.resume?.())?.catch(ignore);
    });

    return () => {
        releaseHold?.();
        restoreWake();
        restoreVisibleNudge();
        doc.removeEventListener('visibilitychange', onVisibility);
        manager.play = originalPlay;
        if (originalSprite) manager.playAudioSprite = originalSprite;
        manager.pauseOnBlur = originalPauseOnBlur;
    };
}

/**
 * Replace Phaser's `onGameVisible` listener with the same iOS nudge, minus
 * its two uncaught promises, and none at all while the manager is still
 * locked (no gesture yet: the browser would refuse the resume). Returns the
 * undo. A manager with no such listener (the HTML5 fallback) is left alone.
 */
function quietVisibleNudge(manager: GuardedSoundManager, away: () => boolean): () => void {
    const events = manager.game?.events;
    const original = manager.onGameVisible;
    if (!events || !original) return () => undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onVisible = (): void => {
        if (timer !== undefined) clearTimeout(timer);
        timer = setTimeout(() => {
            timer = undefined;
            const context = manager.context;
            // Gone again within the wait: what it is now, it stays.
            if (!context || manager.locked || away()) return;
            void context.suspend?.().catch(ignore);
            void context.resume?.().catch(ignore);
        }, VISIBLE_NUDGE_DELAY_MS);
    };
    events.off(PHASER_GAME_VISIBLE, original, manager);
    events.on(PHASER_GAME_VISIBLE, onVisible);
    return () => {
        if (timer !== undefined) clearTimeout(timer);
        events.off(PHASER_GAME_VISIBLE, onVisible);
        events.on(PHASER_GAME_VISIBLE, original, manager);
    };
}

/**
 * Replace Phaser's `onFocus` (a bare `context.resume()`, run by its
 * `update` on every step) with one that catches the promise, waits
 * `WAKE_EVERY_MS` between tries, and does nothing while the page is away.
 * Returns the undo.
 */
function quietWake(manager: GuardedSoundManager, away: () => boolean): () => void {
    // Protected in Phaser's typings, so not on `GuardedSoundManager`.
    const stepped = manager as { onFocus?: () => void };
    const original = stepped.onFocus;
    if (!original) return () => undefined;
    let lastTry = Number.NEGATIVE_INFINITY;
    const wake = (): void => {
        const context = manager.context;
        if (!context || manager.locked || away()) return;
        if (context.state !== 'suspended' && context.state !== 'interrupted') return;
        const now = performance.now();
        if (now - lastTry < WAKE_EVERY_MS) return;
        lastTry = now;
        void context.resume?.().catch(ignore);
    };
    stepped.onFocus = wake;
    return () => {
        stepped.onFocus = original;
    };
}

function ignore(): void {
    /* refused: the next step, gesture or return tries again */
}

const GAIN_EPSILON = 1e-4;

/** NaN or a negative reads as silence, never as Phaser's default of 1. */
function safeGain(value: number): number {
    return Number.isFinite(value) ? clamp01(value) : 0;
}
