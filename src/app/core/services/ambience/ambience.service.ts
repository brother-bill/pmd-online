import { EnvironmentInjector, Injectable, effect, inject, untracked } from '@angular/core';
import type { EffectRef, OnDestroy } from '@angular/core';
import { AssetService } from '../asset.service';
import { AudioGraphService } from '../audio-graph/audio-graph.service';
import type { MediaVolume } from '../audio-graph/audio-graph.service';
import { AudioSettingsService } from '../audio-settings/audio-settings.service';
import { MusicService } from '../music/music.service';
import { isAutoplayBlocked } from '../../boot/boot-sequence';
import { BALANCE } from '../../../shared/config/balance.config';
import { AMBIENCE_REGISTRY } from './ambience-registry';
import type { AmbienceId, AmbienceTrack } from './ambience-registry';

/**
 * A place's ambient sound: the sea at the Landing, the lake while Whiscash
 * Pond is up (owner R21 point 33; owner 2026-11-28 on how it sits with the
 * music, `ambience-registry.ts`).
 *
 * Who asks: `play(id)` claims a place's bed and `stop(id)` lets it go, and
 * the most recent claim still held is THE PLACE. The pond's lake therefore
 * replaces the Landing's sea while the pond is up and gives it back when the
 * pond closes, with no caller knowing about the other. Claims are
 * idempotent: a second `play` of a held bed moves it to the top, a `stop` of
 * a bed nobody holds does nothing.
 *
 * What the place sounds of, two layers:
 *
 * - **Its music.** A row's `music` (a library track the owner named as
 *   ambience) replaces whatever the scene was playing, through
 *   `MusicService` (crossfade `BALANCE.ambience.musicCrossfadeMs`), so the
 *   place has one piece of music, never a second one under it. When the
 *   last claim goes, the track the first claim displaced comes back, unless
 *   the caller is leaving the scene (`handBackMusic: false`: the next scene
 *   plays its own). A theme or a cutscene track that has taken over by then
 *   is left alone; whoever played it restores the place through
 *   `placeMusic()`.
 * - **Its loop.** A row's shipped `file`, one looping `HTMLAudioElement`
 *   owned by this root service, built like `MusicService` for the same
 *   reason: a Phaser loop dies in `BaseScene.cleanupScene`'s
 *   `sound.stopAll()` on every transition. Its level goes through
 *   `AudioGraphService` (a GainNode; `el.volume` is read-only on iOS) and
 *   nowhere else.
 *
 * Behavior (decided): a loop's level is its row's `level` × master × SFX.
 * It is a sound of the world, not a song, so the SFX slider owns it and
 * there is no new slider; muting SFX mutes it, live. The place's music is
 * a song and stays on master × music like every other track.
 *
 * Under any OTHER music (a theme, a cutscene's track, a stinger) the loop
 * does not cut: it ducks to `BALANCE.ambience.duckLevel` of its level over
 * `duckMs`, stays there, and rises back over `riseMs` when the place's own
 * music returns or the other track ends.
 *
 * Elements are made on a loop's first play and kept for the session: a loop
 * that ebbs out is paused, not released, because a released element can
 * never be routed through the graph again (`AudioGraphService.release`).
 */
@Injectable({ providedIn: 'root' })
export class AmbienceService implements OnDestroy {
    private readonly assets = inject(AssetService);
    private readonly settings = inject(AudioSettingsService);
    private readonly graph = inject(AudioGraphService);
    private readonly music = inject(MusicService);
    private readonly injector = inject(EnvironmentInjector);
    private readonly tracks = inject(AMBIENCE_REGISTRY);

    /** Held claims, oldest first. */
    private readonly claims: AmbienceId[] = [];
    private readonly beds = new Map<AmbienceId, Bed>();
    /** The top claim, if any. */
    private place: AmbienceId | null = null;
    /** The loop that sounds (or is swelling in), if any: the place's, once shipped. */
    private audible: AmbienceId | null = null;
    /** The track the first claim's music replaced, handed back when the last claim goes. */
    private displaced: string | null = null;
    /** Whether the audible loop was last leveled ducked. */
    private ducked = false;
    private levelEffect?: EffectRef;
    private releaseGestureRetry?: () => void;

    /**
     * Arm the live level: the SFX and master sliders, and other music
     * starting or ending, reach a loop that is playing. `provideAmbience()`
     * calls it at boot; a second call is a no-op.
     */
    start(): void {
        if (this.levelEffect) return;
        this.levelEffect = effect(
            () => {
                this.settings.sfxGain();
                this.music.track();
                untracked(() => this.applyLevel());
            },
            { injector: this.injector },
        );
    }

    ngOnDestroy(): void {
        this.releaseGestureRetry?.();
        for (const bed of this.beds.values()) {
            if (bed.playing) bed.el.pause();
            bed.el.src = '';
            this.graph.release(bed.el);
        }
        this.beds.clear();
    }

    /** Claim a place's bed: it sounds now (its music crossfading in, its loop swelling) unless a later claim is held. */
    play(id: AmbienceId): void {
        const at = this.claims.indexOf(id);
        if (at >= 0) this.claims.splice(at, 1);
        this.claims.push(id);
        this.sync(true);
    }

    /**
     * Let a bed go: it ebbs out, and the claim under it (if any) comes back.
     * When it was the last, the track its music replaced comes back too,
     * unless `handBackMusic` is false (the scene is going, and the next one
     * plays its own).
     */
    stop(id: AmbienceId, options: { readonly handBackMusic?: boolean } = {}): void {
        const at = this.claims.indexOf(id);
        if (at < 0) return;
        this.claims.splice(at, 1);
        this.sync(options.handBackMusic !== false);
    }

    /** The loop that sounds now, or null (nothing claimed, or the place's loop is not shipped). */
    current(): AmbienceId | null {
        return this.audible;
    }

    /**
     * The place's music while a bed is claimed, or null. A scene that played
     * a theme over the place goes back to this, not to its own track.
     */
    placeMusic(): string | null {
        return (this.place && this.row(this.place)?.music) ?? null;
    }

    /** True while `id` is claimed, whether or not it can sound yet. */
    isClaimed(id: AmbienceId): boolean {
        return this.claims.includes(id);
    }

    private sync(handBackMusic: boolean): void {
        const place = this.claims.at(-1) ?? null;
        if (place !== this.place) {
            const previous = this.place;
            this.place = place;
            this.moveMusic(previous, place, handBackMusic);
        }
        const row = place ? this.row(place) : undefined;
        const next = row?.file && row.shipped ? row.id : null;
        if (next !== this.audible) {
            const previous = this.audible;
            this.audible = next;
            if (previous) this.ebb(previous);
            if (next) this.swell(next);
        }
        this.ducked = this.isDucked();
    }

    /** The place moved from `previous` to `next`: its music follows, if the place still owns the music. */
    private moveMusic(previous: AmbienceId | null, next: AmbienceId | null, handBack: boolean): void {
        const now = untracked(this.music.track);
        const previousMusic = previous ? this.row(previous)?.music : undefined;
        const nextMusic = next ? this.row(next)?.music : undefined;
        // A theme or a cutscene's track over the place is not ours to cut.
        const placeOwnsMusic = previous === null || previousMusic === undefined || now === null || now === previousMusic;
        if (placeOwnsMusic) {
            if (previous === null) this.displaced = now;
            if (nextMusic) this.playMusic(nextMusic);
            else if (previousMusic && this.displaced && (next !== null || handBack)) this.playMusic(this.displaced);
        }
        if (next === null) this.displaced = null;
    }

    private playMusic(track: string): void {
        const ms = BALANCE.ambience.musicCrossfadeMs;
        void this.music.play(track, { crossfadeMs: ms, fadeInMs: ms });
    }

    /** Other music than the place's own is sounding over an audible loop. */
    private isDucked(): boolean {
        if (!this.audible) return false;
        const now = untracked(this.music.track);
        return now !== null && now !== this.placeMusic();
    }

    private swell(id: AmbienceId): void {
        const row = this.row(id);
        if (!row) return;
        const bed = this.bedFor(row);
        if (!bed) return;
        if (!bed.playing) {
            bed.level.set(0);
            bed.playing = true;
            this.startElement(bed);
        }
        this.retarget(id, BALANCE.ambience.fadeInMs);
    }

    /** Ramp the audible loop to today's level over `ms`, landing on the sliders' value at the end. */
    private retarget(id: AmbienceId, ms: number): void {
        const row = this.row(id);
        const bed = this.beds.get(id);
        if (!row || !bed) return;
        const generation = ++bed.generation;
        void bed.level.fadeTo(this.target(row), ms).then(() => {
            // A slider may have moved during the ramp, which the effect
            // leaves alone while a fade owns the level: land on today's value.
            if (bed.generation === generation && this.audible === id) bed.level.set(this.target(row));
        });
    }

    private ebb(id: AmbienceId): void {
        const bed = this.beds.get(id);
        if (!bed?.playing) return;
        const generation = ++bed.generation;
        void bed.level.fadeTo(0, BALANCE.ambience.fadeOutMs).then(() => {
            // A swell since then owns the bed; leave it playing. A bed let go
            // at teardown (whose release cancels the fade) is not ours either.
            if (bed.generation !== generation || this.beds.get(id) !== bed) return;
            bed.playing = false;
            bed.el.pause();
        });
    }

    private startElement(bed: Bed): void {
        bed.el.play().catch((error: unknown) => {
            // A loop's file that fails (offline, a decode error) is silence,
            // never a crash, and is marked stopped so its next swell tries
            // again. A refusal before the first gesture is retried on the
            // next one, if the loop is still wanted then.
            if (isAutoplayBlocked(error)) this.retryOnGesture();
            else bed.playing = false;
        });
    }

    private retryOnGesture(): void {
        if (this.releaseGestureRetry || typeof window === 'undefined') return;
        const events = ['pointerdown', 'keydown', 'touchend'] as const;
        const retry = () => {
            this.releaseGestureRetry?.();
            const id = this.audible;
            const bed = id ? this.beds.get(id) : undefined;
            if (id && bed?.playing) this.startElement(bed);
        };
        for (const type of events) window.addEventListener(type, retry, { capture: true, passive: true });
        this.releaseGestureRetry = () => {
            for (const type of events) window.removeEventListener(type, retry, true);
            this.releaseGestureRetry = undefined;
        };
    }

    /** The sliders moved, or other music started or ended. */
    private applyLevel(): void {
        const id = this.audible;
        const row = id ? this.row(id) : undefined;
        const bed = id ? this.beds.get(id) : undefined;
        const ducked = this.isDucked();
        if (ducked !== this.ducked) {
            this.ducked = ducked;
            if (id && bed?.playing) {
                const { duckMs, riseMs } = BALANCE.ambience;
                this.retarget(id, ducked ? duckMs : riseMs);
            }
            return;
        }
        // A fade owns the level while it runs; its own end lands on the slider.
        if (row && bed && !bed.level.fading) bed.level.set(this.target(row));
    }

    private target(row: AmbienceTrack): number {
        const duck = this.isDucked() ? BALANCE.ambience.duckLevel : 1;
        return row.level * this.settings.sfxGain() * duck;
    }

    private row(id: AmbienceId): AmbienceTrack | undefined {
        return this.tracks.find(track => track.id === id);
    }

    private bedFor(row: AmbienceTrack): Bed | undefined {
        const existing = this.beds.get(row.id);
        if (existing) return existing;
        if (!row.file) return undefined;
        const el = new Audio();
        // Before `src`: a tainted element outputs silence through the graph.
        el.crossOrigin = 'anonymous';
        el.loop = true;
        el.preload = 'auto';
        el.src = this.assets.getAssetUrl(row.file);
        const bed: Bed = { el, level: this.graph.volumeFor(el), playing: false, generation: 0 };
        this.beds.set(row.id, bed);
        return bed;
    }
}

interface Bed {
    readonly el: HTMLAudioElement;
    readonly level: MediaVolume;
    /** True from a swell until its ebb has paused it. */
    playing: boolean;
    /** Bumped by every ramp and ebb; a fade that lands to find it moved was overtaken. */
    generation: number;
}
