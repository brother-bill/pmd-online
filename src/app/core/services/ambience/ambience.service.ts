import { EnvironmentInjector, Injectable, effect, inject, untracked } from '@angular/core';
import type { EffectRef, OnDestroy } from '@angular/core';
import { AssetService } from '../asset.service';
import { AudioGraphService } from '../audio-graph/audio-graph.service';
import type { MediaVolume } from '../audio-graph/audio-graph.service';
import { AudioSettingsService } from '../audio-settings/audio-settings.service';
import { MUSIC_BASE_VOLUME, MusicService } from '../music/music.service';
import { SceneService } from '../scene/scene.service';
import { isAutoplayBlocked } from '../../boot/boot-sequence';
import { BALANCE } from '../../../shared/config/balance.config';
import { AMBIENCE_REGISTRY } from './ambience-registry';
import type { AmbienceId, AmbienceTrack } from './ambience-registry';

/**
 * A place's ambient sound: the waves at the Landing (owner R21 point 33; owner 2026-11-28 on how it sits with the
 * music, `ambience-registry.ts`).
 *
 * Who asks: `play(id)` claims a place's bed and `stop(id)` lets it go, and
 * the most recent claim still held is THE PLACE, and the one under it comes
 * back when it goes, with no caller knowing about the other. Claims are
 * idempotent: a second `play` of a held bed moves it to the top, a `stop` of
 * a bed nobody holds does nothing.
 *
 * **A claim belongs to the scene visit that made it** (owner playtest
 * 2026-11-29: leaving the Landing, the sea stayed and the square's music
 * never came). Every visit start (`SceneService.onVisitStart`, inside the
 * incoming scene's `init`) lets go of every claim, whatever the exit was: a
 * road, a door, fast travel, the dungeon gate, a party follow, a reset, the
 * main menu. Nothing has to remember to call `stop` on the way out. It has
 * to be the incoming `init` and not the outgoing shutdown: a 0 ms transition
 * creates the next scene first, so a square that asked `placeMusic()` for
 * its track before the Landing shut down was told the sea's. On that leave
 * the place's music goes too, if it is still what plays (it fades over
 * `fadeOutMs`, with the loop): the next scene plays its own, and a scene
 * that plays none is left quiet rather than at the seaside.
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
 * Behavior (decided, owner playtest 2026-11-29: "loud in the landing zone
 * and in the lake even though master volume is at 10%"): a loop is part of
 * the place's score, so the MUSIC slider owns it, as it owns the place's
 * music; there is no Ambience slider. Its gain is `MUSIC_BASE_VOLUME` ×
 * its row's `level` × master × music, on the same footing as every track,
 * so at master 10% it is a tenth of its gain at 100%, and a muted music
 * slider (or master) silences it, live. A `level` of 1 adds nothing over a
 * track: the loop then sits under the music by its own mastering.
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
    private readonly scenes = inject(SceneService);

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
    private releaseVisitHook?: () => void;

    /**
     * Arm the live level (the music and master sliders, and other music
     * starting or ending, reach a loop that is playing) and the leave (every
     * scene visit start lets go of every claim). `provideAmbience()` calls
     * it at boot; a second call is a no-op.
     */
    start(): void {
        if (this.levelEffect) return;
        this.levelEffect = effect(
            () => {
                this.settings.musicGain();
                this.music.track();
                untracked(() => this.applyLevel());
            },
            { injector: this.injector },
        );
        this.releaseVisitHook = this.scenes.onVisitStart(() => this.leavePlace());
    }

    ngOnDestroy(): void {
        this.releaseVisitHook?.();
        this.releaseGestureRetry?.();
        for (const bed of this.beds.values()) {
            if (bed.timer !== null) clearTimeout(bed.timer);
            for (const el of [bed.el, bed.spare?.el]) {
                if (!el) continue;
                if (bed.playing) this.graph.pause(el);
                el.src = '';
                this.graph.release(el);
            }
        }
        this.beds.clear();
    }

    /** Claim a place's bed: it sounds now (its music crossfading in, its loop swelling) unless a later claim is held. */
    play(id: AmbienceId): void {
        const at = this.claims.indexOf(id);
        if (at >= 0) this.claims.splice(at, 1);
        this.claims.push(id);
        this.sync('hand-back');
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
        this.sync(options.handBackMusic === false ? 'keep' : 'hand-back');
    }

    /**
     * A new scene visit has started: every claim was the last visit's. The
     * loop ebbs, and the place's music fades out if it still plays.
     */
    private leavePlace(): void {
        if (this.claims.length === 0) return;
        this.claims.length = 0;
        this.sync('leave');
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

    /** The test API's read of the place's sound (`__pmdTestApi.audioState`); changes nothing. */
    probe(): AmbienceProbe {
        return {
            claims: [...this.claims],
            placeMusic: this.placeMusic(),
            current: this.audible,
            loops: [...this.beds].map(([id, bed]) => ({
                id,
                playing: !bed.el.paused,
                routed: bed.level.routed,
                fading: bed.level.fading,
                gain: bed.level.heard,
                level: this.row(id)?.level ?? 0,
            })),
        };
    }

    /** True while `id` is claimed, whether or not it can sound yet. */
    isClaimed(id: AmbienceId): boolean {
        return this.claims.includes(id);
    }

    /**
     * What sounds now that the claims changed. `music` is what happens to
     * the place's music when the last claim goes: the displaced track comes
     * back (`hand-back`), it is left for the caller (`keep`), or the visit is
     * over and it fades out (`leave`).
     */
    private sync(music: PlaceMusicExit): void {
        const place = this.claims.at(-1) ?? null;
        if (place !== this.place) {
            const previous = this.place;
            this.place = place;
            this.moveMusic(previous, place, music);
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
    private moveMusic(previous: AmbienceId | null, next: AmbienceId | null, exit: PlaceMusicExit): void {
        const now = untracked(this.music.track);
        const previousMusic = previous ? this.row(previous)?.music : undefined;
        const nextMusic = next ? this.row(next)?.music : undefined;
        if (exit === 'leave') {
            // The visit is over. Its music goes with it, unless the next
            // scene has already started its own (then it is not ours).
            if (previousMusic && now === previousMusic) void this.music.stop(BALANCE.ambience.fadeOutMs);
            this.displaced = null;
            return;
        }
        // A theme or a cutscene's track over the place is not ours to cut.
        const placeOwnsMusic = previous === null || previousMusic === undefined || now === null || now === previousMusic;
        if (placeOwnsMusic) {
            if (previous === null) this.displaced = now;
            if (nextMusic) this.playMusic(nextMusic);
            else if (previousMusic && this.displaced && (next !== null || exit === 'hand-back')) this.playMusic(this.displaced);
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
        // In the background it is already silent, and must not sound again for the rest of a fade.
        void bed.level.fadeTo(0, this.graph.held() ? 0 : BALANCE.ambience.fadeOutMs).then(() => {
            // A swell since then owns the bed; leave it playing. A bed let go
            // at teardown (whose release cancels the fade) is not ours either.
            if (bed.generation !== generation || this.beds.get(id) !== bed) return;
            bed.playing = false;
            this.graph.pause(bed.el);
        });
    }

    /**
     * A `timeupdate` on a bed with a seam: buffer the other element when the
     * end is near, and time the crossing. A crossing that comes too late
     * finds the element wrapped by its own `loop`, and the next pass tries again.
     */
    private nearSeam(row: AmbienceTrack, bed: Bed, el: HTMLAudioElement): void {
        const seamMs = row.seamMs ?? 0;
        if (el !== bed.el || !bed.playing || el.paused) return;
        const left = (el.duration - el.currentTime) * 1000;
        const { warmMs, armMs } = BALANCE.musicLoop;
        if (!Number.isFinite(left) || el.duration * 1000 <= seamMs * 2) return;
        if (!bed.spare && left <= seamMs + warmMs) bed.spare = this.pass(row, bed);
        if (bed.timer === null && left <= seamMs + armMs) {
            bed.timer = setTimeout(() => this.crossSeam(row, bed), Math.max(0, left - seamMs));
        }
    }

    /** The next pass comes up from the top as this one goes down; the two elements take turns. */
    private crossSeam(row: AmbienceTrack, bed: Bed): void {
        bed.timer = null;
        const next = bed.spare;
        const old = { el: bed.el, level: bed.level };
        const seamMs = row.seamMs ?? 0;
        const left = (old.el.duration - old.el.currentTime) * 1000;
        if (!next || !bed.playing || this.audible !== row.id || old.el.paused || left > seamMs + BALANCE.musicLoop.armMs) return;
        if (next.el.currentTime > 0) next.el.currentTime = 0;
        next.level.set(0);
        this.graph.play(next.el).then(
            () => {
                // Let go, or held in the background, while it was starting: this pass goes on.
                if (bed.el !== old.el || !bed.playing || this.audible !== row.id) return this.graph.pause(next.el);
                bed.el = next.el;
                bed.level = next.level;
                bed.spare = old;
                const over = Math.max(1, Math.min(seamMs, (old.el.duration - old.el.currentTime) * 1000));
                this.retarget(row.id, over);
                old.level.cancel();
                void old.level.fadeTo(0, over).then(() => {
                    if (bed.el !== old.el) this.graph.pause(old.el);
                });
            },
            () => undefined, // Refused or not buffered: the element's own loop carries it round.
        );
    }

    private startElement(bed: Bed): void {
        const refused = (error: unknown) => {
            // A loop's file that fails (offline, a decode error) is silence,
            // never a crash, and is marked stopped so its next swell tries
            // again. A refusal before the first gesture is retried on the
            // next one, if the loop is still wanted then.
            if (isAutoplayBlocked(error)) this.retryOnGesture();
            else bed.playing = false;
        };
        // The same answer when it is refused on the way back from the background.
        this.graph.play(bed.el, { refused }).catch(refused);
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
        // A fade owns the level while it runs; its own end lands on the
        // slider. A mute does not wait for it (it would land on the level
        // from before the mute).
        if (row && bed && (!bed.level.fading || this.settings.silenced())) bed.level.set(this.target(row));
    }

    /** The loop's gain: a track's base × its row's level × master × music, ducked under other music. */
    private target(row: AmbienceTrack): number {
        const duck = this.isDucked() ? BALANCE.ambience.duckLevel : 1;
        return MUSIC_BASE_VOLUME * row.level * this.settings.musicGain() * duck;
    }

    private row(id: AmbienceId): AmbienceTrack | undefined {
        return this.tracks.find(track => track.id === id);
    }

    private bedFor(row: AmbienceTrack): Bed | undefined {
        const existing = this.beds.get(row.id);
        if (existing) return existing;
        if (!row.file) return undefined;
        const bed: Bed = { ...this.element(row.file), playing: false, generation: 0, spare: null, timer: null };
        if (row.seamMs) this.watchSeam(row, bed, bed.el);
        this.beds.set(row.id, bed);
        return bed;
    }

    /** A bed's other element, for its seam. */
    private pass(row: AmbienceTrack, bed: Bed): Pass {
        const made = this.element(row.file!);
        this.watchSeam(row, bed, made.el);
        return made;
    }

    private watchSeam(row: AmbienceTrack, bed: Bed, el: HTMLAudioElement): void {
        el.addEventListener('timeupdate', () => this.nearSeam(row, bed, el));
    }

    private element(file: string): Pass {
        const el = new Audio();
        // Before `src`: a tainted element outputs silence through the graph.
        el.crossOrigin = 'anonymous';
        el.loop = true;
        el.preload = 'auto';
        el.src = this.assets.getAssetUrl(file);
        return { el, level: this.graph.volumeFor(el) };
    }
}

/** What becomes of the place's music when its last claim goes (`sync`). */
type PlaceMusicExit = 'hand-back' | 'keep' | 'leave';

/** `AmbienceService.probe()`: what the place sounds of now, read-only. */
export interface AmbienceProbe {
    /** Held claims, oldest first; the last is the place. */
    readonly claims: readonly AmbienceId[];
    /** The place's music while a bed is claimed, or null (`placeMusic()`). */
    readonly placeMusic: string | null;
    /** The loop that sounds now, or null (`current()`). */
    readonly current: AmbienceId | null;
    /** Every loop element made this session, playing or not. */
    readonly loops: readonly AmbienceLoopProbe[];
}

export interface AmbienceLoopProbe {
    readonly id: AmbienceId;
    /** The element is playing (not paused). */
    readonly playing: boolean;
    /** Its level is on a GainNode (`MediaVolume.routed`); false means `el.volume`. */
    readonly routed: boolean;
    /** A fade owns the level right now. */
    readonly fading: boolean;
    /** The level as heard: the GainNode's value, or `el.volume` off the graph. */
    readonly gain: number;
    /** The row's own `level`, before `MUSIC_BASE_VOLUME` × master × music. */
    readonly level: number;
}

interface Pass {
    readonly el: HTMLAudioElement;
    readonly level: MediaVolume;
}

interface Bed {
    el: HTMLAudioElement;
    level: MediaVolume;
    /** The other element of a loop with a seam, once it was needed. */
    spare: Pass | null;
    /** The seam's crossing, once it is close. */
    timer: ReturnType<typeof setTimeout> | null;
    /** True from a swell until its ebb has paused it. */
    playing: boolean;
    /** Bumped by every ramp and ebb; a fade that lands to find it moved was overtaken. */
    generation: number;
}
