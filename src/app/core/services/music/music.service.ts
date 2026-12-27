import { Injectable, effect, inject, signal } from '@angular/core';
import { loopPoint, loopSeam, musicTrackPath } from '../../../shared/config/music-registry';
import type { LoopSeam } from '../../../shared/config/music-registry';
import { AssetService } from '../asset.service';
import { AudioGraphService } from '../audio-graph/audio-graph.service';
import type { MediaVolume } from '../audio-graph/audio-graph.service';
import { AudioSettingsService } from '../audio-settings/audio-settings.service';
import { isAutoplayBlocked, settleWithin } from '../../boot/boot-sequence';
import { BALANCE } from '../../../shared/config/balance.config';
import { LoopJoin } from './loop-join';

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
 * The element streams; it does not MIX. Every level this service applies —
 * the slider, every fade, a crossfade's two halves — goes through
 * `AudioGraphService`, because `el.volume` is read-only on iOS and writing
 * it there is a silent no-op (see that file). Nothing in here may touch
 * `el.volume` directly.
 *
 * Autoplay: browsers block play() before the first user gesture. When
 * that happens the requested track is parked and retried on the next
 * gesture, so "start BGM on scene create" is always safe to call. Which
 * event a browser counts as the gesture differs (iOS grants media its
 * activation at the END of a tap: `touchend`, `pointerup`), so the retry
 * listens for every one of them and stays armed until the track starts,
 * something newer replaces it, or it fails for a reason a gesture cannot
 * fix (a load or decode error). Only an autoplay refusal ever parks.
 *
 * Loops: the library's files are soundtrack rips, not loops. Nearly every one
 * goes round inside its file (`loopPoint`, `LoopJoin`): the next pass runs
 * muted on a second element until it is on the same music as the playing one,
 * and the two trade places. A track with nowhere to do that starts over from
 * its top under its own ending (`loopSeam`, the owner's two originals among
 * them): a second element is warmed and started just before the seam while the
 * ending pass fades out. Both sit on top of the native loop, which stays the
 * fallback: a timer that fires late (a throttled background tab) finds the
 * pass already wrapped and leaves it alone, so neither is ever worse than a
 * plain loop. Numbers: `BALANCE.musicLoop`.
 *
 * In the background (`AudioGraphService.held`) every element here is paused
 * and none starts, so elements are started and stopped through the graph
 * only. A track asked for or stopped meanwhile wins over the one that was
 * playing; a synchronized one is left for the Stadium to seek and start.
 */
/**
 * Every BGM's level before the player's master × music gain. Exported because
 * the intro film's sound must sit at exactly this level too (`filmGain`):
 * both are mastered to the same loudness, so the same factor makes the film
 * and the title theme after it equally loud at every slider.
 */
export const MUSIC_BASE_VOLUME = 0.35;

@Injectable({ providedIn: 'root' })
export class MusicService {
    private readonly assets = inject(AssetService);
    private readonly settings = inject(AudioSettingsService);
    private readonly graph = inject(AudioGraphService);

    private audio: HTMLAudioElement | null = null;
    private trackValue: string | null = null;
    private readonly sounding = signal<string | null>(null);
    /**
     * The track playing now, as a signal: what `current()` answers, except
     * that a track played with `loop: false` reads null once it has ended.
     * `AmbienceService` ducks a place's loop under any track that is not the
     * place's own, and lets it back up when a stinger is over.
     */
    readonly track = this.sounding.asReadonly();
    private get currentTrack(): string | null {
        return this.trackValue;
    }
    private set currentTrack(track: string | null) {
        this.trackValue = track;
        this.sounding.set(track);
    }
    /** Tracks warmed by preload(), adopted (and removed) by play(). */
    private readonly preloaded = new Map<string, WarmedTrack>();
    /** Track blocked by the autoplay policy, retried on its element from the next gesture. */
    private parked: ParkedTrack | null = null;
    /** Takes the gesture listeners off (`park`), while they are on. */
    private gestureListeners: AbortController | null = null;
    /**
     * Generation of synchronized operations (the Stadium). Every synced call
     * takes a new one, and so do `play()` and `stop()`: an operation that
     * wakes up from an await to find the number moved has been superseded and
     * touches nothing — that is how a seek scheduled for a run the player has
     * since left cannot land on the next scene's music.
     */
    private syncOp = 0;
    /** The track a synced operation last took over, while it still holds it. */
    private syncedTrack: string | null = null;
    /** The loop seam being watched on the playing element, if its track has one. */
    private seam: SeamWatch | null = null;
    /** The next pass of a track that loops inside its file, lining up muted behind the playing one. */
    private join: LoopJoin | null = null;

    /** Baseline BGM level before the user's master/music gains apply. */
    private static readonly BASE_VOLUME = MUSIC_BASE_VOLUME;

    constructor() {
        // Live-apply volume changes from the Audio settings sliders
        effect(() => {
            const volume = this.volume;
            const silenced = this.settings.silenced();
            const level = this.audio && this.graph.volumeFor(this.audio);
            // A fade owns the level while it runs, and stamping the slider on
            // top would jump: `fadeIn` lands on the slider's value then. A
            // mute does not wait for it: a fade-in would land on the level
            // from before the mute, and a fade-out cut short still stops.
            if (level && (!level.fading || silenced)) level.set(volume);
        });
    }

    private get volume(): number {
        return MusicService.BASE_VOLUME * this.settings.musicGain();
    }

    /** The gain (or `el.volume` fallback) that owns this element's level. */
    private levelOf(el: HTMLAudioElement): MediaVolume {
        return this.graph.volumeFor(el);
    }

    /** Currently playing (or autoplay-pending) track path, e.g. `explorers_of_sky/1-19-boss-battle`. */
    current(): string | null {
        return this.currentTrack;
    }

    /** The test API's read of the music element (`__pmdTestApi.audioState`); changes nothing. */
    probe(): MusicProbe {
        const el = this.audio;
        const level = el ? this.levelOf(el) : null;
        return {
            track: this.currentTrack,
            playing: !!el && !el.paused,
            routed: level?.routed ?? false,
            fading: level?.fading ?? false,
            gain: level?.heard ?? 0,
        };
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
            const el = this.element(track);
            el.preload = 'auto';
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
        if (this.currentTrack === track && this.audio && (!this.audio.paused || this.graph.holds(this.audio))) {
            return Promise.resolve('playing');
        }
        this.supersedeSynced();
        this.disarmSeam();
        this.unpark();
        this.currentTrack = track;

        const previous = this.audio;
        const fadeOutMs = opts.crossfadeMs ?? 0;
        if (previous) {
            // Cancel a fade-IN on the outgoing element first: its ramp and
            // the fade-out below would otherwise fight over one level.
            this.levelOf(previous).cancel();
            if (fadeOutMs > 0) void this.fadeOutAndStop(previous, fadeOutMs);
            else this.silence(previous);
        }

        // Adopt the preloaded element when one is warm — its buffer is the
        // whole point. currentTime guard: a reused element may have been
        // partially played by a previous adoption cycle.
        const warmed = this.preloaded.get(track);
        if (warmed) this.preloaded.delete(track);
        const el = warmed?.el ?? this.element(track);
        if (el.currentTime > 0) el.currentTime = 0;
        el.loop = opts.loop ?? true;
        if (!el.loop) {
            el.addEventListener(
                'ended',
                () => {
                    if (this.audio === el && this.trackValue === track) this.sounding.set(null);
                },
                { once: true },
            );
        }
        this.levelOf(el).set(opts.fadeInMs ? 0 : this.volume);
        this.audio = el;

        return this.start(el, track, opts);
    }

    /**
     * `el.play()` for `play()` and for the gesture retry, and what follows
     * it: the fade-in and the seam once it sounds; on an autoplay refusal,
     * the track parked on this element for the next gesture; on any other
     * failure, nothing parked, since a gesture cannot fix a missing or
     * undecodable file.
     */
    private start(el: HTMLAudioElement, track: string, opts: PlayOptions): Promise<MusicPlayResult> {
        return this.sound(el).then(
            () => {
                if (this.audio !== el) return 'playing' as const;
                this.unpark();
                if (opts.fadeInMs) this.fadeIn(el, opts.fadeInMs);
                this.armSeam(el, track);
                return 'playing' as const;
            },
            (error: unknown) => {
                const blocked = isAutoplayBlocked(error);
                const parked = this.parked;
                if (parked?.el === el) parked.trying = false;
                const ours = this.audio === el && this.currentTrack === track;
                if (blocked && ours && opts.parkOnBlock !== false) {
                    if (parked?.el !== el) this.park({ el, track, opts, trying: false });
                } else if (parked?.el === el) {
                    this.unpark();
                }
                return blocked ? ('blocked' as const) : ('failed' as const);
            },
        );
    }

    /**
     * Start an element. When the player comes back from the background and the
     * browser will not let the current one go on, it is parked for the next
     * gesture as a refused start is.
     */
    private sound(el: HTMLAudioElement): Promise<void> {
        return this.graph.play(el, {
            resume: () => this.syncedElement() !== el,
            refused: error => {
                const track = this.currentTrack;
                if (this.audio !== el || track === null || !isAutoplayBlocked(error)) return;
                this.park({ el, track, opts: {}, trying: false });
            },
        });
    }

    /** Fade the current track out and stop. Resolves when silent. */
    stop(fadeOutMs = 0): Promise<void> {
        this.supersedeSynced();
        this.disarmSeam();
        this.unpark();
        this.currentTrack = null;
        const el = this.audio;
        this.audio = null;
        if (!el) return Promise.resolve();
        // Cancel a fade-IN first, or the two ramps fight over the same
        // element's level: the title screen is confirmed within its own
        // 400ms fade-in often enough that this is the ordinary case, not an
        // edge one, and the audible result was a track that would not go away.
        this.levelOf(el).cancel();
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

    // ─── synchronized playback (the Stadium, doc 26 §10.6) ───
    //
    // Ordinary BGM is fire-and-forget; a synchronized run is not. It has to
    // start the song at a position computed AFTER the file is ready (never the
    // one that was true when it was asked for), know whether the browser
    // refused, and be cancellable — the run can end, or the scene can change,
    // while any of this is awaiting. None of it changes `play()`.

    /**
     * Warm `track` for a synchronized start without playing it. A track that
     * is already the current element (the club's ambience IS the chart) is
     * ready as soon as it has metadata. Bounded by
     * `BALANCE.stadiumSync.audioPrepareTimeoutMs`.
     */
    async prepareSynced(track: string): Promise<SyncedPrepareResult> {
        const op = this.syncOp;
        const el = this.currentTrack === track && this.audio ? this.audio : null;
        if (!el) {
            const [ready] = this.preload([track]);
            await withTimeout(ready, BALANCE.stadiumSync.audioPrepareTimeoutMs);
        }
        const target = el ?? this.preloaded.get(track)?.el ?? (this.currentTrack === track ? this.audio : null);
        if (!target) return op === this.syncOp ? 'failed' : 'superseded';
        const meta = await this.whenMetadata(target);
        if (op !== this.syncOp) return 'superseded';
        return meta ? 'ready' : 'failed';
    }

    /**
     * Start `track` at the shared position, as one operation.
     *
     * `positionMs` is CALLED, after the element has metadata and immediately
     * before the seek — a position read when the run asked would be stale by
     * however long the file took. The element is reused when `track` is
     * already current (the ambience, mid-loop), adopted from `preload()` when
     * warm, and created otherwise; whichever it is stops looping. Levels go
     * through `AudioGraphService` as always.
     *
     * Never parks for the gesture retry: the caller owns that gesture (a
     * `'blocked'` result is a retryable status on screen, and the retry seeks
     * again to wherever the song has got to by then).
     */
    async startSynced(track: string, positionMs: () => number): Promise<SyncedPlayResult> {
        const op = ++this.syncOp;
        this.unpark();
        this.disarmSeam();
        let el = this.currentTrack === track ? this.audio : null;
        if (!el) {
            const previous = this.audio;
            if (previous) {
                this.levelOf(previous).cancel();
                this.silence(previous);
            }
            const warmed = this.preloaded.get(track);
            if (warmed) this.preloaded.delete(track);
            el = warmed?.el ?? this.element(track);
            this.currentTrack = track;
            this.audio = el;
        }
        this.syncedTrack = track;
        el.loop = false;
        el.playbackRate = 1;
        const level = this.levelOf(el);
        level.cancel();
        level.set(this.volume);
        return this.seekAndPlay(el, op, positionMs);
    }

    /**
     * Re-seek the synchronized track to `positionMs()` (read after metadata,
     * like `startSynced`) and make sure it is playing — the stall recovery and
     * the retry after a refusal. `'failed'` when no synced track is current.
     */
    async seekSynced(positionMs: () => number): Promise<SyncedPlayResult> {
        const op = ++this.syncOp;
        const el = this.syncedElement();
        if (!el) return 'failed';
        return this.seekAndPlay(el, op, positionMs);
    }

    /**
     * Nudge the synced track's playback rate (drift correction). Ignored when
     * nothing synchronized is playing, so a late call cannot speed up the next
     * scene's BGM.
     */
    setSyncedRate(rate: number): void {
        const el = this.syncedElement();
        if (el && el.playbackRate !== rate) el.playbackRate = rate;
    }

    /**
     * What the synchronized track's element is doing, or null when no synced
     * track holds the element. `buffering` covers a seek in flight and an
     * element that has run out of data — both are "the audio is not
     * advancing", which the Stadium must not judge through.
     */
    syncedHealth(): SyncedHealth | null {
        const el = this.syncedElement();
        if (!el) return null;
        if (el.ended) return 'ended';
        if (el.paused) return 'paused';
        if (el.seeking || el.readyState < HAVE_FUTURE_DATA) return 'buffering';
        return 'playing';
    }

    /**
     * Cancel every synchronized operation still awaiting and let go of the
     * element: rate back to 1. The track itself is left as it is — the caller
     * decides whether it fades (`stop`) or carries on.
     */
    releaseSynced(): void {
        this.syncOp++;
        const el = this.syncedElement();
        if (el) el.playbackRate = 1;
        this.syncedTrack = null;
    }

    private syncedElement(): HTMLAudioElement | null {
        return this.syncedTrack !== null && this.currentTrack === this.syncedTrack ? this.audio : null;
    }

    /** `play()` and `stop()` take the element away from any synced operation. */
    private supersedeSynced(): void {
        this.syncOp++;
        const el = this.syncedElement();
        if (el) el.playbackRate = 1;
        this.syncedTrack = null;
    }

    private async seekAndPlay(
        el: HTMLAudioElement,
        op: number,
        positionMs: () => number,
    ): Promise<SyncedPlayResult> {
        const meta = await this.whenMetadata(el);
        if (op !== this.syncOp || this.audio !== el) return 'superseded';
        if (!meta) return 'failed';
        if (this.graph.held()) {
            // Nobody is listening: start when they are back, at the position of that moment.
            await this.graph.released();
            return this.seekAndPlay(el, op, positionMs);
        }
        const duration = Number.isFinite(el.duration) ? el.duration : Number.POSITIVE_INFINITY;
        el.currentTime = Math.max(0, Math.min(duration, positionMs() / 1000));
        if (!el.paused) return 'playing';
        let started: boolean;
        try {
            started = await settleWithin(this.sound(el).then(() => true), BALANCE.stadiumSync.audioPlayTimeoutMs, false, {
                rejections: 'throw',
            });
        } catch (error: unknown) {
            if (op !== this.syncOp) return 'superseded';
            // The page went away before it sounded.
            if (this.graph.held()) return this.seekAndPlay(el, op, positionMs);
            return isAutoplayBlocked(error) ? 'blocked' : 'failed';
        }
        const ours = op === this.syncOp && this.audio === el;
        if (started) return ours ? 'playing' : 'superseded';
        // A play() that never started (iPhone audit F7: a stalled stream can
        // leave it pending for good). Pause it, which settles it, so a late
        // start cannot sound at a position the run has long since passed;
        // the run goes on without sound. An element somebody newer holds is
        // theirs to leave alone.
        if (!ours) return 'superseded';
        this.graph.pause(el);
        return 'failed';
    }

    /**
     * Resolves true once `el` knows its duration (a seek before that is
     * ignored or throws), false on an error or after
     * `BALANCE.stadiumSync.audioMetadataTimeoutMs`.
     */
    private whenMetadata(el: HTMLAudioElement): Promise<boolean> {
        if (el.error) return Promise.resolve(false);
        if (el.readyState >= HAVE_METADATA) return Promise.resolve(true);
        return new Promise<boolean>(resolve => {
            const done = (ok: boolean) => {
                clearTimeout(timer);
                el.removeEventListener('loadedmetadata', onMeta);
                el.removeEventListener('error', onError);
                resolve(ok);
            };
            const onMeta = () => done(true);
            const onError = () => done(false);
            const timer = setTimeout(() => done(el.readyState >= HAVE_METADATA), BALANCE.stadiumSync.audioMetadataTimeoutMs);
            el.addEventListener('loadedmetadata', onMeta);
            el.addEventListener('error', onError);
        });
    }

    /** Convenience: fade out the current track, then start the next one. */
    async crossfadeTo(track: string, fadeMs = 600): Promise<void> {
        if (this.currentTrack === track) return;
        await this.stop(fadeMs);
        this.play(track, { fadeInMs: fadeMs });
    }

    // ─── loop seams (`loopPoint`, `loopSeam`, `BALANCE.musicLoop`) ───

    /** Watch `el`'s position for its track's loop point or seam, when the track has one and loops. */
    private armSeam(el: HTMLAudioElement, track: string): void {
        this.disarmSeam();
        if (!el.loop || this.audio !== el) return;
        const point = loopPoint(track);
        if (point) {
            this.join = new LoopJoin(el, point, {
                element: () => this.element(track),
                play: next => this.sound(next),
                mute: next => {
                    const level = this.levelOf(next);
                    level.set(0);
                    // A routed level is the graph's to keep, and its `heard` lags a
                    // write by a render quantum; off the graph, iOS ignores the write.
                    return level.routed || level.heard === 0;
                },
                joined: next => this.tradePasses(el, next, track),
                drop: next => this.silence(next),
            });
            return;
        }
        const seam = loopSeam(track);
        if (!seam) return;
        const watch: SeamWatch = { el, track, seam, next: null, timer: null, stop: () => undefined };
        const onTime = () => this.nearSeam(watch);
        el.addEventListener('timeupdate', onTime);
        watch.stop = () => el.removeEventListener('timeupdate', onTime);
        this.seam = watch;
    }

    /** At a loop point: the lined-up pass comes up as the playing one goes down, both on the same music. */
    private tradePasses(old: HTMLAudioElement, next: HTMLAudioElement, track: string): void {
        const { crossfadeMs } = BALANCE.musicLoop.points;
        this.join = null;
        old.loop = false;
        this.levelOf(old).cancel();
        void this.fadeOutAndStop(old, crossfadeMs);
        this.audio = next;
        this.fadeIn(next, crossfadeMs);
        this.armSeam(next, track);
    }

    /** Stop watching, and let go of a warmed next pass nobody started. */
    private disarmSeam(): void {
        this.join?.stop();
        this.join = null;
        const watch = this.seam;
        if (!watch) return;
        this.seam = null;
        watch.stop();
        if (watch.timer !== null) clearTimeout(watch.timer);
        if (watch.next) this.silence(watch.next);
    }

    /** Milliseconds of the pass left before the file ends, or null while the element cannot say. */
    private remainingMs(el: HTMLAudioElement): number | null {
        const left = (el.duration - el.currentTime) * 1000;
        const rate = el.playbackRate > 0 ? el.playbackRate : 1;
        return Number.isFinite(left) ? left / rate : null;
    }

    /** A `timeupdate` on the watched pass: warm the next one, and set the seam's timer once it is close. */
    private nearSeam(watch: SeamWatch): void {
        if (this.seam !== watch || this.audio !== watch.el) return;
        const left = this.remainingMs(watch.el);
        if (left === null || watch.el.paused) return;
        const { warmMs, armMs } = BALANCE.musicLoop;
        if (!watch.next && left <= warmMs) {
            const next = this.element(watch.track);
            next.preload = 'auto';
            next.load();
            watch.next = next;
        }
        if (watch.timer === null && left <= watch.seam.leadMs + armMs) {
            watch.timer = setTimeout(() => this.crossSeam(watch), Math.max(0, left - watch.seam.leadMs));
        }
    }

    /**
     * The seam: the warmed pass starts from the top (fading in over
     * `fadeInMs`, or at full level) and the ending pass fades out over
     * `leadMs` and stops at its end. A timer that came late, after the native
     * loop already wrapped, changes nothing: the next approach re-arms it.
     */
    private crossSeam(watch: SeamWatch): void {
        watch.timer = null;
        if (this.seam !== watch || this.audio !== watch.el) return;
        const old = watch.el;
        const left = this.remainingMs(old);
        // A wrapped pass has a whole loop left; a punctual timer leaves about `leadMs`.
        if (left === null || old.paused || left > watch.seam.leadMs + BALANCE.musicLoop.armMs) return;
        const next = watch.next ?? this.element(watch.track);
        watch.next = null;
        this.disarmSeam();

        old.loop = false;
        const outgoing = this.levelOf(old);
        outgoing.cancel();
        void this.fadeOutAndStop(old, Math.max(1, Math.min(watch.seam.leadMs, left)));

        if (next.currentTime > 0) next.currentTime = 0;
        next.loop = true;
        const { fadeInMs } = watch.seam;
        const level = this.levelOf(next);
        level.set(fadeInMs > 0 ? 0 : this.volume);
        this.audio = next;
        this.sound(next).then(
            () => {
                if (this.audio !== next) return;
                if (fadeInMs > 0) this.fadeIn(next, fadeInMs);
                this.armSeam(next, watch.track);
            },
            () => {
                // Refused mid-session (it was playing a moment ago): replay the
                // track from the top through the ordinary path, gesture retry included.
                if (this.audio !== next || this.currentTrack !== watch.track) return;
                this.currentTrack = null;
                void this.play(watch.track);
            },
        );
    }

    /**
     * A fresh element for a track, CORS-clean.
     *
     * `crossOrigin` is set BEFORE `src` on purpose: the attribute is read
     * when the browser starts resource selection, so assigning it after
     * (`new Audio(url)` then `el.crossOrigin = …`, which is what this used
     * to do) fetches the mp3 without CORS. That element is then TAINTED,
     * and `createMediaElementSource` on a tainted element emits silence
     * instead of throwing — the failure mode is a track that plays with no
     * sound at all, on every browser, not just iOS.
     */
    private element(track: string): HTMLAudioElement {
        const el = new Audio();
        el.crossOrigin = 'anonymous';
        el.src = this.trackUrl(track);
        return el;
    }

    private trackUrl(track: string): string {
        return this.assets.getAssetUrl(musicTrackPath(track));
    }

    /** Done with this element: stop it and hand its nodes back to the graph. */
    private silence(el: HTMLAudioElement): void {
        this.graph.pause(el);
        el.src = '';
        this.graph.release(el);
    }

    /**
     * Fade the playing element up to the slider's level over `ms`, landing on
     * where the slider is at the END: the effect leaves a level alone while a
     * fade owns it, so a slider moved during the ramp was otherwise lost, and
     * the track kept the old level until the next move. A fade cut short by a
     * `play()` or `stop()` finds the element no longer ours, or already on its
     * next fade, and writes nothing.
     */
    private fadeIn(el: HTMLAudioElement, ms: number): void {
        const level = this.levelOf(el);
        void level.fadeTo(this.volume, ms).then(() => {
            if (this.audio === el && !level.fading) level.set(this.volume);
        });
    }

    private fadeOutAndStop(el: HTMLAudioElement, ms: number): Promise<void> {
        // In the background it is already silent, and must not sound again for the rest of a fade.
        return this.levelOf(el)
            .fadeTo(0, this.graph.held() ? 0 : ms)
            .then(() => this.silence(el));
    }

    /** Park a refused track on its element and listen for the gesture that can start it. */
    private park(parked: ParkedTrack): void {
        this.unpark();
        this.parked = parked;
        const listeners = new AbortController();
        this.gestureListeners = listeners;
        const retry = () => this.retryParked();
        for (const type of GESTURE_EVENTS) {
            window.addEventListener(type, retry, { signal: listeners.signal, passive: true });
        }
    }

    /** Forget the parked track and take every gesture listener off. */
    private unpark(): void {
        this.parked = null;
        this.gestureListeners?.abort();
        this.gestureListeners = null;
    }

    /**
     * A gesture: play the parked track's element again, from inside the
     * event. One tap is several events (`pointerdown` … `touchend`,
     * `pointerup`), and on iOS only the late ones can start media, so a
     * refusal on the first leaves the listeners armed for the next. While a
     * retry is still pending (the browser allowed it and is buffering) the
     * next event waits for it rather than playing on top.
     */
    private retryParked(): void {
        const parked = this.parked;
        if (!parked) return;
        if (this.audio !== parked.el || this.currentTrack !== parked.track) {
            this.unpark();
            return;
        }
        if (parked.trying) return;
        parked.trying = true;
        void this.start(parked.el, parked.track, parked.opts);
    }
}

/**
 * The events a parked track is retried on. `pointerdown` and `keydown` are
 * the gesture on a desktop; iOS Safari grants media playback its activation
 * at the end of a tap instead, so `touchend` and `pointerup` too.
 */
const GESTURE_EVENTS = ['pointerdown', 'pointerup', 'touchend', 'keydown'] as const;

/** A track the autoplay policy refused, waiting on its own element for a gesture. */
interface ParkedTrack {
    readonly el: HTMLAudioElement;
    readonly track: string;
    readonly opts: PlayOptions;
    /** A retry's `play()` is pending. */
    trying: boolean;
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

/** `MusicService.probe()`: the element that plays the current track. */
export interface MusicProbe {
    /** The current (or autoplay-pending) track, or null. */
    readonly track: string | null;
    /** Its element is playing (not paused). */
    readonly playing: boolean;
    /** Its level is on a GainNode; false means `el.volume`. */
    readonly routed: boolean;
    /** A fade owns its level right now. */
    readonly fading: boolean;
    /** Its level as heard: the GainNode's value, or `el.volume` off the graph. */
    readonly gain: number;
}

/** What the browser did with a `play()` — see `MusicService.play`. */
export type MusicPlayResult = 'playing' | 'blocked' | 'failed';

/** `prepareSynced` — the file is ready to seek, or why not. */
export type SyncedPrepareResult = 'ready' | 'failed' | 'superseded';

/**
 * `startSynced` / `seekSynced`: `'blocked'` is the autoplay policy (retry from
 * a gesture), `'failed'` anything else, and `'superseded'` means a newer
 * operation, `play()` or `stop()` took the element while this one awaited.
 */
export type SyncedPlayResult = MusicPlayResult | 'superseded';

export type SyncedHealth = 'playing' | 'buffering' | 'paused' | 'ended';

/** `HTMLMediaElement.HAVE_METADATA` / `HAVE_FUTURE_DATA`, spelled without the global. */
const HAVE_METADATA = 1;
const HAVE_FUTURE_DATA = 3;

/** `promise`, or give up waiting for it after `ms` (it keeps running; nobody listens). */
function withTimeout(promise: Promise<void>, ms: number): Promise<void> {
    return new Promise<void>(resolve => {
        const timer = setTimeout(resolve, ms);
        void promise.then(() => {
            clearTimeout(timer);
            resolve();
        });
    });
}

/** The loop seam watched on the playing element (`armSeam`). */
interface SeamWatch {
    readonly el: HTMLAudioElement;
    readonly track: string;
    readonly seam: LoopSeam;
    /** The next pass, warmed `BALANCE.musicLoop.warmMs` ahead. */
    next: HTMLAudioElement | null;
    timer: ReturnType<typeof setTimeout> | null;
    /** Takes the `timeupdate` listener off. */
    stop: () => void;
}

/** A track warmed by `preload()`, with the promise that says it is ready. */
interface WarmedTrack {
    el: HTMLAudioElement;
    ready: Promise<void>;
}
