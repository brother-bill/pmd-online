import { Injectable, effect, inject } from '@angular/core';
import { AssetService } from '../asset.service';
import { AudioSettingsService } from '../audio-settings/audio-settings.service';
import { isAutoplayBlocked } from '../../boot/boot-sequence';

/**
 * Streaming background-music player for the R2 CDN soundtrack
 * (`sound/<game>/<track>.mp3`, see docs/asset-cdn.md).
 *
 * Deliberately NOT Phaser-based: Phaser sounds are scene-scoped and
 * `BaseScene.cleanupScene()` calls `sound.stopAll()` on every scene
 * transition, which would kill dungeon BGM on each hub↔dungeon switch.
 * A single HTMLAudioElement owned by this root service survives scene
 * and floor transitions, streams instead of preloading multi-MB mp3s,
 * and loops natively.
 *
 * Autoplay: browsers block play() before the first user gesture. When
 * that happens the requested track is parked and retried on the next
 * pointer/keydown, so "start BGM on scene create" is always safe to call.
 */
@Injectable({ providedIn: 'root' })
export class MusicService {
    private readonly assets = inject(AssetService);
    private readonly settings = inject(AudioSettingsService);

    private audio: HTMLAudioElement | null = null;
    private fadeTimer: ReturnType<typeof setInterval> | null = null;
    private currentTrack: string | null = null;
    /** Tracks warmed by preload(), adopted (and removed) by play(). */
    private readonly preloaded = new Map<string, WarmedTrack>();
    /** Track blocked by the autoplay policy, replayed on first gesture. */
    private pendingGestureTrack: { track: string; opts: PlayOptions } | null = null;
    private gestureHooked = false;

    /** Baseline BGM level before the user's master/music gains apply. */
    private static readonly BASE_VOLUME = 0.35;

    constructor() {
        // Live-apply volume changes from the Audio settings sliders
        effect(() => {
            const volume = this.volume;
            if (this.audio && !this.fadeTimer) this.audio.volume = volume;
        });
    }

    private get volume(): number {
        return MusicService.BASE_VOLUME * this.settings.musicGain();
    }

    /** Currently playing (or autoplay-pending) track path, e.g. `explorers_of_sky/1-19-boss-battle`. */
    current(): string | null {
        return this.currentTrack;
    }

    /**
     * Warm tracks ahead of a scripted beat (boss cutscene stingers): the
     * browser fetches/buffers each file into a detached element that
     * play() adopts, so a first-time player's cue starts on time instead
     * of seconds late while a multi-MB mp3 streams in. Safe to call
     * repeatedly; already-warm or already-playing tracks are skipped.
     *
     * Returns one promise per requested track, index-aligned, resolving when
     * that file is buffered enough to play through (`canplaythrough`). The
     * boot sequence (doc 40 §1) awaits them so the loading bar is telling the
     * truth about the front door's audio; every other caller still fires and
     * forgets. They RESOLVE rather than reject on a failed fetch — a 404
     * track is silence, not a reason to hang a loading screen — so a caller
     * that needs to know cannot learn it here, by design.
     */
    preload(tracks: readonly string[]): Promise<void>[] {
        return tracks.map(track => {
            const warm = this.preloaded.get(track);
            if (warm) return warm.ready;
            if (this.currentTrack === track) return Promise.resolve();
            const el = new Audio(this.trackUrl(track));
            el.preload = 'auto';
            el.crossOrigin = 'anonymous';
            const ready = new Promise<void>(resolve => {
                const settle = () => resolve();
                el.addEventListener('canplaythrough', settle, { once: true });
                el.addEventListener('error', settle, { once: true });
                // Already buffered (a re-`load()` of a cached file can fire
                // the event before this listener is attached).
                if (el.readyState >= 4) settle();
            });
            el.load();
            this.preloaded.set(track, { el, ready });
            return ready;
        });
    }

    /**
     * Play a track, replacing whatever is playing. `track` is the manifest
     * path without extension (`<game>/<file-slug>`) or with `.mp3`.
     * Re-playing the already-playing track is a no-op.
     *
     * Resolves with what the browser actually did. Almost every caller
     * ignores it and should: "start BGM on scene create" stays fire-and-
     * forget, and an autoplay refusal parks the track for the next gesture.
     * The one caller that cares is the boot sequence's audio gate (doc 40
     * §2), which has a PROMPT to put on screen for `'blocked'` and must
     * therefore know — it passes `parkOnBlock: false` so the parked-retry
     * and its own gesture retry do not both fire on the same keypress.
     */
    play(track: string, opts: PlayOptions = {}): Promise<MusicPlayResult> {
        if (this.currentTrack === track && this.audio && !this.audio.paused) {
            return Promise.resolve('playing');
        }
        this.currentTrack = track;
        this.stopFade();

        const previous = this.audio;
        const fadeOutMs = opts.crossfadeMs ?? 0;
        if (previous) {
            if (fadeOutMs > 0) this.fadeOutAndStop(previous, fadeOutMs);
            else this.silence(previous);
        }

        // Adopt the preloaded element when one is warm — its buffer is the
        // whole point. currentTime guard: a reused element may have been
        // partially played by a previous adoption cycle.
        const warmed = this.preloaded.get(track);
        if (warmed) this.preloaded.delete(track);
        const el = warmed?.el ?? new Audio(this.trackUrl(track));
        if (el.currentTime > 0) el.currentTime = 0;
        el.loop = opts.loop ?? true;
        el.volume = opts.fadeInMs ? 0 : this.volume;
        el.crossOrigin = 'anonymous';
        this.audio = el;

        return el.play().then(
            () => {
                this.pendingGestureTrack = null;
                if (opts.fadeInMs) this.fadeTo(el, this.volume, opts.fadeInMs);
                return 'playing' as const;
            },
            (error: unknown) => {
                if (opts.parkOnBlock !== false) {
                    // Autoplay policy — retry on the first user gesture
                    this.pendingGestureTrack = { track, opts };
                    this.hookGestureRetry();
                }
                return isAutoplayBlocked(error) ? ('blocked' as const) : ('failed' as const);
            },
        );
    }

    /** Fade the current track out and stop. Resolves when silent. */
    stop(fadeOutMs = 0): Promise<void> {
        this.currentTrack = null;
        this.pendingGestureTrack = null;
        // Cancel a fade-IN first, or the two timers fight over the same
        // element's volume: the title screen is confirmed within its own
        // 400ms fade-in often enough that this is the ordinary case, not an
        // edge one, and the audible result was a track that would not go away.
        this.stopFade();
        const el = this.audio;
        this.audio = null;
        if (!el) return Promise.resolve();
        if (fadeOutMs <= 0) {
            this.silence(el);
            return Promise.resolve();
        }
        return this.fadeOutAndStop(el, fadeOutMs);
    }

    /**
     * Playback position of the current track in milliseconds, or null when
     * nothing is playing / the element has not started.
     *
     * Exists for the rhythm minigame (doc 26 §7), which judges a keypress
     * against the MUSIC and not against a frame counter: a note is "on time"
     * relative to where the song actually is, and the two diverge the moment
     * the tab is throttled, the mp3 stalls mid-stream, or the audio device
     * resamples. Every other caller should keep ignoring it — BGM does not
     * care where in the loop it is.
     *
     * Returns null rather than 0 for "no clock", so a caller can tell a
     * silent start from the first millisecond of one and fall back to its own
     * timebase instead of judging every note as early.
     */
    positionMs(): number | null {
        const el = this.audio;
        if (!el || el.paused || !Number.isFinite(el.currentTime)) return null;
        return el.currentTime * 1000;
    }

    /** Convenience: fade out the current track, then start the next one. */
    async crossfadeTo(track: string, fadeMs = 600): Promise<void> {
        if (this.currentTrack === track) return;
        await this.stop(fadeMs);
        this.play(track, { fadeInMs: fadeMs });
    }

    private trackUrl(track: string): string {
        const file = track.endsWith('.mp3') || track.endsWith('.ogg') ? track : `${track}.mp3`;
        // Screen themes (MENU_BGM/QUIZ_BGM) live under feature/, not the
        // sound/ library — resolve them against the CDN root
        return this.assets.getAssetUrl(file.startsWith('feature/') ? file : `sound/${file}`);
    }

    private silence(el: HTMLAudioElement): void {
        el.pause();
        el.src = '';
    }

    private fadeOutAndStop(el: HTMLAudioElement, ms: number): Promise<void> {
        return new Promise(resolve => {
            const startVolume = el.volume;
            const steps = Math.max(1, Math.round(ms / 50));
            let step = 0;
            const timer = setInterval(() => {
                step++;
                el.volume = Math.max(0, startVolume * (1 - step / steps));
                if (step >= steps) {
                    clearInterval(timer);
                    this.silence(el);
                    resolve();
                }
            }, 50);
        });
    }

    /** Fade the ACTIVE element toward a target volume (fade-in / duck). */
    private fadeTo(el: HTMLAudioElement, target: number, ms: number): void {
        this.stopFade();
        const startVolume = el.volume;
        const steps = Math.max(1, Math.round(ms / 50));
        let step = 0;
        this.fadeTimer = setInterval(() => {
            step++;
            el.volume = startVolume + (target - startVolume) * Math.min(1, step / steps);
            if (step >= steps) this.stopFade();
        }, 50);
    }

    private stopFade(): void {
        if (this.fadeTimer) {
            clearInterval(this.fadeTimer);
            this.fadeTimer = null;
        }
    }

    private hookGestureRetry(): void {
        if (this.gestureHooked) return;
        this.gestureHooked = true;
        const retry = () => {
            this.gestureHooked = false;
            const pending = this.pendingGestureTrack;
            this.pendingGestureTrack = null;
            // Only replay if nothing newer superseded the parked track
            if (pending && this.currentTrack === pending.track) {
                this.currentTrack = null; // force play() through the no-op guard
                this.play(pending.track, pending.opts);
            }
        };
        window.addEventListener('pointerdown', retry, { once: true });
        window.addEventListener('keydown', retry, { once: true });
    }
}

export interface PlayOptions {
    /** Default true — dungeon/hub BGM loops. */
    loop?: boolean;
    fadeInMs?: number;
    /** Fade-out applied to the PREVIOUS track when replacing it. */
    crossfadeMs?: number;
    /**
     * Default true: an autoplay refusal parks the track and replays it on
     * the first gesture. The boot gate sets this false because it owns the
     * gesture itself — two retries on one keypress is two overlapping plays
     * of the same file.
     */
    parkOnBlock?: boolean;
}

/** What the browser did with a `play()` — see `MusicService.play`. */
export type MusicPlayResult = 'playing' | 'blocked' | 'failed';

/** A track warmed by `preload()`, with the promise that says it is ready. */
interface WarmedTrack {
    el: HTMLAudioElement;
    ready: Promise<void>;
}
