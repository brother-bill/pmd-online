import { EnvironmentInjector, Injectable, effect, inject, untracked } from '@angular/core';
import type { EffectRef, OnDestroy } from '@angular/core';
import { AssetService } from '../asset.service';
import { AudioGraphService } from '../audio-graph/audio-graph.service';
import type { MediaVolume } from '../audio-graph/audio-graph.service';
import { AudioSettingsService } from '../audio-settings/audio-settings.service';
import { isAutoplayBlocked } from '../../boot/boot-sequence';
import { BALANCE } from '../../../shared/config/balance.config';
import { AMBIENCE_REGISTRY } from './ambience-registry';
import type { AmbienceId, AmbienceTrack } from './ambience-registry';

/**
 * The ambient bed under the music: the sea at the Landing, the lake while
 * Whiscash Pond is up (owner R21 point 33).
 *
 * Built like `MusicService`, for the same reason: a Phaser loop would die in
 * `BaseScene.cleanupScene`'s `sound.stopAll()` on every transition. So each
 * bed is one looping `HTMLAudioElement` owned by this root service, and its
 * level goes through `AudioGraphService` (a GainNode; `el.volume` is
 * read-only on iOS) and nowhere else.
 *
 * Behavior (decided): a bed's level is its row's `level` × master × SFX. It
 * is a sound of the world, not a song, so the SFX slider owns it and there
 * is no new slider; muting SFX mutes it, live.
 *
 * Who asks: `play(id)` claims a bed and `stop(id)` lets it go, and the most
 * recent claim that is still held and shipped is the ONE bed that sounds.
 * The pond's lake therefore replaces the Landing's sea while the pond is up
 * and gives it back when the pond closes, with no caller knowing about the
 * other. Claims are idempotent: a second `play` of a held bed moves it to
 * the top, a `stop` of a bed nobody holds does nothing.
 *
 * Elements are made on a bed's first play and kept for the session: a bed
 * that ebbs out is paused, not released, because a released element can
 * never be routed through the graph again (`AudioGraphService.release`).
 */
@Injectable({ providedIn: 'root' })
export class AmbienceService implements OnDestroy {
    private readonly assets = inject(AssetService);
    private readonly settings = inject(AudioSettingsService);
    private readonly graph = inject(AudioGraphService);
    private readonly injector = inject(EnvironmentInjector);
    private readonly tracks = inject(AMBIENCE_REGISTRY);

    /** Held claims, oldest first. */
    private readonly claims: AmbienceId[] = [];
    private readonly beds = new Map<AmbienceId, Bed>();
    /** The bed that sounds (or is swelling in), if any. */
    private audible: AmbienceId | null = null;
    private levelEffect?: EffectRef;
    private releaseGestureRetry?: () => void;

    /**
     * Arm the live level: the SFX and master sliders reach a bed that is
     * playing. `provideAmbience()` calls it at boot; a second call is a no-op.
     */
    start(): void {
        if (this.levelEffect) return;
        this.levelEffect = effect(
            () => {
                const gain = this.settings.sfxGain();
                untracked(() => this.applyLevel(gain));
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

    /** Claim a bed: it sounds now (swelling in) unless a later claim is held. */
    play(id: AmbienceId): void {
        const at = this.claims.indexOf(id);
        if (at >= 0) this.claims.splice(at, 1);
        this.claims.push(id);
        this.sync();
    }

    /** Let a bed go: it ebbs out, and the claim under it (if any) swells back. */
    stop(id: AmbienceId): void {
        const at = this.claims.indexOf(id);
        if (at < 0) return;
        this.claims.splice(at, 1);
        this.sync();
    }

    /** The bed that sounds now, or null (nothing claimed, or nothing claimed is shipped yet). */
    current(): AmbienceId | null {
        return this.audible;
    }

    /** True while `id` is claimed, whether or not it can sound yet. */
    isClaimed(id: AmbienceId): boolean {
        return this.claims.includes(id);
    }

    private sync(): void {
        let next: AmbienceId | null = null;
        for (let i = this.claims.length - 1; i >= 0; i--) {
            if (this.row(this.claims[i])?.shipped) {
                next = this.claims[i];
                break;
            }
        }
        if (next === this.audible) return;
        const previous = this.audible;
        this.audible = next;
        if (previous) this.ebb(previous);
        if (next) this.swell(next);
    }

    private swell(id: AmbienceId): void {
        const row = this.row(id);
        if (!row) return;
        const bed = this.bedFor(row);
        const generation = ++bed.generation;
        if (!bed.playing) {
            bed.level.set(0);
            bed.playing = true;
            this.startElement(bed);
        }
        void bed.level.fadeTo(this.target(row), BALANCE.ambience.fadeInMs).then(() => {
            // The slider may have moved during the swell, which the effect
            // leaves alone while a fade owns the level: land on today's value.
            if (bed.generation === generation && this.audible === id) bed.level.set(this.target(row));
        });
    }

    private ebb(id: AmbienceId): void {
        const bed = this.beds.get(id);
        if (!bed?.playing) return;
        const generation = ++bed.generation;
        void bed.level.fadeTo(0, BALANCE.ambience.fadeOutMs).then(() => {
            // A swell since then owns the bed; leave it playing.
            if (bed.generation !== generation) return;
            bed.playing = false;
            bed.el.pause();
        });
    }

    private startElement(bed: Bed): void {
        bed.el.play().catch((error: unknown) => {
            // A bed's file that fails (offline, a decode error) is silence,
            // never a crash, and is marked stopped so its next swell tries
            // again. A refusal before the first gesture is retried on the
            // next one, if the bed is still wanted then.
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

    private applyLevel(gain: number): void {
        const id = this.audible;
        const row = id ? this.row(id) : undefined;
        const bed = id ? this.beds.get(id) : undefined;
        // A fade owns the level while it runs; its own end lands on the slider.
        if (row && bed && !bed.level.fading) bed.level.set(row.level * gain);
    }

    private target(row: AmbienceTrack): number {
        return row.level * this.settings.sfxGain();
    }

    private row(id: AmbienceId): AmbienceTrack | undefined {
        return this.tracks.find(track => track.id === id);
    }

    private bedFor(row: AmbienceTrack): Bed {
        const existing = this.beds.get(row.id);
        if (existing) return existing;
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
    /** Bumped by every swell and ebb; a fade that lands to find it moved was overtaken. */
    generation: number;
}
