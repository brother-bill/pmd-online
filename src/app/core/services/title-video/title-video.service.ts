import { Injectable, effect, inject, signal } from '@angular/core';
import { AssetService } from '../asset.service';
import { AudioGraphService } from '../audio-graph/audio-graph.service';
import type { MediaVolume } from '../audio-graph/audio-graph.service';
import { AudioSettingsService } from '../audio-settings/audio-settings.service';
import { titleIntroVideoPath } from '../../../shared/config/title-registry';
import { MUSIC_BASE_VOLUME } from '../music/music.service';
import { filmRect } from '../../../shared/lib/video/film-fit';
import { WHITE_FADE_CSS_EASING } from '../../../shared/lib/rendering/white-flash-curve';
import type { FilmRect } from '../../../shared/lib/video/film-fit';

/** The Skip control while it is up: what it says, and whether it is going with the picture. */
export interface IntroSkipState {
    /** The visible words ("Skip ▸"). */
    text: string;
    /** The accessible name: every way there is to skip. */
    label: string;
    /** Set by `fadeOut`: the control fades with the picture over this many ms. */
    leavingMs: number | null;
}

/**
 * The film's level under the player's sliders: exactly the music service's
 * (`MUSIC_BASE_VOLUME` × master × music). The film and the BGM files are
 * mastered to the same loudness (−16 LUFS), so this makes the intro and the
 * title theme that follows it equally loud at every slider. It used to be a
 * cap of 0.3 calibrated to the default sliders, which left the film ~12 dB
 * over the title music (0.3 against 0.35 × 0.21) — owner, 2026-10-02.
 */
export function filmGain(musicGain: number): number {
    return MUSIC_BASE_VOLUME * Math.max(0, musicGain);
}

/**
 * The intro film's DOM layer (doc 40 §3).
 *
 * A real `<video>` element above the canvas, not Phaser's video game object.
 * Three things come free that way and all three are load-bearing here:
 * `canplay` (so the loading bar can honestly wait for it), the
 * `NotAllowedError` from `play()` (which is the entire audio-unlock gate —
 * Phaser swallows it), and the browser's own decoder and audio routing.
 *
 * The picture is placed by `filmRect` (`shared/lib/video/film-fit.ts`), the
 * rule the title screen's loop uses too, so the film hands over to the loop
 * on the same rectangle at every window size (owner 2026-11-23: the loop was
 * stretched while this kept its bars). The element is sized to that
 * rectangle, not to the whole layer, so its own box IS the picture, and
 * `picture` publishes it for the Skip control (`IntroSkipComponent`), which
 * stands inside it rather than across its edge.
 *
 * It is a SERVICE rather than a component because its lifetime spans three
 * Phaser scenes: the preloader creates and buffers it, the preloader's gate
 * is what calls `play()`, and `IntroScene` is the one that reveals it and
 * listens for the end. A component under `@if` would be built and destroyed
 * across that span and lose its buffer. The LAYER is still declared in the
 * template — `PhaserGameComponent` hands it the host element — so there is
 * one place to read about what sits above the canvas.
 */
@Injectable({ providedIn: 'root' })
export class TitleVideoService {
    private readonly assets = inject(AssetService);
    private readonly graph = inject(AudioGraphService);
    private readonly settings = inject(AudioSettingsService);

    private host: HTMLElement | null = null;
    private root: HTMLDivElement | null = null;
    private video: HTMLVideoElement | null = null;
    private plate: HTMLDivElement | null = null;
    private resize: ResizeObserver | null = null;
    private skipHandlers: (() => void)[] = [];
    /** True between `play()` and `fadeOut()` — when the sliders may move the level. */
    private playing = false;

    private prepared: Promise<boolean> | null = null;
    private ready = false;
    /**
     * False once the film has been re-fetched without CORS (see `prepare`) —
     * its audio then has to stay on `video.volume`, fade and all.
     */
    private routable = true;

    /**
     * The film's picture in the layer, in CSS px from the layer's top-left
     * (the canvas box's, since the layer covers it). Null while the layer is
     * down. The Skip control is laid out inside it.
     */
    readonly picture = signal<FilmRect | null>(null);

    /** The Skip control, while it is up (`showSkip`); null otherwise. */
    readonly skip = signal<IntroSkipState | null>(null);

    constructor() {
        // The sliders move the film live, the way they move any BGM — but
        // never during the fade-out, which owns the level while it runs,
        // unless the game was muted: that cuts the fade-out short.
        effect(() => {
            const gain = filmGain(this.settings.musicGain());
            const silenced = this.settings.silenced();
            if (!this.playing) return;
            const level = this.level();
            if (level && (!level.fading || silenced)) level.set(gain);
        });
    }

    /** Called once by PhaserGameComponent with the layer from its template. */
    attach(host: HTMLElement): void {
        this.host = host;
    }

    /**
     * Build the element and buffer it to `canplay`. Resolves `true` only if
     * there is a playable film; `false` covers every reason there is not —
     * no host, a 404 (the normal case until the owner uploads it), a codec
     * the browser refuses, or a fetch still going when the caller's cap
     * expires.
     *
     * Idempotent: a second call returns the first one's answer.
     */
    prepare(labels: { video: string }): Promise<boolean> {
        if (this.prepared) return this.prepared;
        const host = this.host;
        if (!host) return (this.prepared = Promise.resolve(false));

        const root = document.createElement('div');
        root.className = 'pmd-intro-layer';
        root.hidden = true;

        const video = document.createElement('video');
        video.className = 'pmd-intro-video';
        // Before `src`, and the reason is the SOUND, not the picture: the
        // film's audio runs through a GainNode (iOS ignores `video.volume`),
        // and a cross-origin element fetched without CORS is tainted —
        // `createMediaElementSource` on one emits silence rather than
        // throwing. `loadSource` below re-fetches without this if the CDN
        // turns out not to send the header, trading the fade for a film.
        video.crossOrigin = 'anonymous';
        video.preload = 'auto';
        video.playsInline = true;
        video.controls = false;
        video.setAttribute('aria-label', labels.video);
        // Subtitles are burned into the picture (see TITLE_INTRO_VIDEO), so
        // there is no text track to expose and nothing for a caption menu to
        // toggle. The aria-label is what a screen reader gets.
        video.disablePictureInPicture = true;
        // Never `pointer-events: auto` here: the skip gesture is a window
        // listener, and an element that swallowed pointerdown would make
        // tapping the picture — the most obvious way to skip on a phone —
        // the one place that does not.
        root.appendChild(video);
        // The white the film ends in, above the picture and below the Skip button.
        const plate = document.createElement('div');
        plate.className = 'pmd-intro-plate';
        // Inline as well as in the stylesheet: the fade reads and writes this
        // property, and a test host has no stylesheet.
        plate.style.opacity = '0';
        root.appendChild(plate);
        host.appendChild(root);

        this.root = root;
        this.video = video;
        this.plate = plate;
        // The layer follows the canvas box (a window resize, the game
        // widening to the window): re-place the picture with it. Observed
        // from the start, so the size is right on the frame it is revealed.
        if (typeof ResizeObserver !== 'undefined') {
            this.resize = new ResizeObserver(() => this.layout());
            this.resize.observe(root);
        }

        this.prepared = this.loadSource(video).then(ok => {
            if (ok) return true;
            // An `error` cannot tell a missing file from a CORS refusal, and
            // the film is a 404 until the owner uploads it — so retry once
            // without the header rather than lose the intro to a CDN policy
            // we cannot see. A film that plays and will not fade beats no
            // film; a tainted one that plays SILENT is what we are avoiding.
            video.crossOrigin = null;
            this.routable = false;
            return this.loadSource(video);
        });
        return this.prepared;
    }

    /** (Re)point the element at the film and settle on `canplay` / `error`. */
    private loadSource(video: HTMLVideoElement): Promise<boolean> {
        return new Promise<boolean>(resolve => {
            const settle = (ok: boolean) => {
                this.ready = ok;
                resolve(ok);
            };
            video.addEventListener('canplay', () => settle(true), { once: true });
            video.addEventListener('error', () => settle(false), { once: true });
            video.src = this.assets.getAssetUrl(titleIntroVideoPath());
            // HAVE_CURRENT_DATA or better: a cached file can be ready before
            // the listener above is attached.
            if (video.readyState >= 2) settle(true);
            video.load();
        });
    }

    /** The film's level — a GainNode unless the retry above gave up on CORS. */
    private level(): MediaVolume | null {
        const video = this.video;
        if (!video) return null;
        return this.graph.volumeFor(video, { route: this.routable });
    }

    /** True once `prepare()` has said there is a playable film. */
    isReady(): boolean {
        return this.ready;
    }

    /**
     * Attempt UNMUTED playback. The rejection is the caller's to classify
     * (`AudioUnlockGate`) — muting to dodge it is not an option here: the
     * film's whole soundtrack is the intro song, and a silent intro is worse
     * than no intro.
     */
    play(): Promise<void> {
        const video = this.video;
        if (!video) return Promise.reject(new Error('intro video not prepared'));
        video.muted = false;
        this.level()?.set(filmGain(this.settings.musicGain()));
        this.playing = true;
        return this.graph.play(video);
    }

    /** Bring the film in front of the canvas. */
    reveal(): void {
        if (!this.root) return;
        this.root.hidden = false;
        this.root.style.opacity = '1';
        this.layout();
    }

    /**
     * Size the element to the film's picture in the layer (`filmRect`) and
     * publish it. A hidden layer measures 0×0 and publishes nothing.
     */
    private layout(): void {
        const root = this.root;
        const video = this.video;
        if (!root || !video) return;
        const rect = filmRect(root.clientWidth, root.clientHeight);
        video.style.left = `${rect.x}px`;
        video.style.top = `${rect.y}px`;
        video.style.width = `${rect.width}px`;
        video.style.height = `${rect.height}px`;
        const shown = rect.width > 0 && rect.height > 0 ? rect : null;
        const was = this.picture();
        if (
            shown === was ||
            (shown && was && shown.x === was.x && shown.y === was.y && shown.width === was.width && shown.height === was.height)
        ) {
            return;
        }
        this.picture.set(shown);
    }

    onEnded(fn: () => void): void {
        this.video?.addEventListener('ended', fn, { once: true });
    }

    onError(fn: () => void): void {
        this.video?.addEventListener('error', fn, { once: true });
    }

    /**
     * The "Skip ▸" button, a beat into the film, in the picture's bottom
     * corner (`IntroSkipComponent` draws it from `skip` and `picture`).
     */
    showSkip(text: string, label: string): void {
        if (!this.root || this.skip()) return;
        this.skip.set({ text, label, leavingMs: null });
    }

    /** Called when the Skip button is pressed (a click, a tap, Enter or Space on it). */
    onSkip(fn: () => void): void {
        this.skipHandlers.push(fn);
    }

    /** The Skip button's press: whoever listens (`IntroScene`) ends the film. */
    requestSkip(): void {
        for (const fn of this.skipHandlers) fn();
    }

    /**
     * Fade the picture to WHITE and the sound out together, then resolve,
     * on the game's one white-fade curve (`white-flash-curve.ts`, owner R9).
     * The camera's own fade cannot be used for this — the canvas is BEHIND
     * this layer, so a Phaser fade would wash out something nobody can see.
     * The plate stays up when this resolves; the caller paints the canvas
     * white before taking the layer down, and the title fades in from it.
     */
    fadeOut(ms: number): Promise<void> {
        const root = this.root;
        const plate = this.plate;
        if (!root) return Promise.resolve();
        this.playing = false;
        if (plate) {
            plate.style.transition = `opacity ${ms}ms ${WHITE_FADE_CSS_EASING}`;
            plate.style.opacity = '1';
        }
        // The Skip button goes with the picture, not with the plate.
        const skip = this.skip();
        if (skip) this.skip.set({ ...skip, leavingMs: Math.min(ms, 250) });
        // The sound rides the same window. `MediaVolume` fades the GainNode
        // where it can and steps `video.volume` where it cannot — on iOS the
        // latter is a no-op, which is the whole point of routing the film.
        void this.level()?.fadeTo(0, ms);
        // Resolves on the PICTURE's window, not the sound's: the caller is
        // waiting to take the layer down.
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    /**
     * Stop and take the whole layer down — the intro happens once per load.
     * A later `prepare()` builds it afresh (only the test API asks).
     */
    teardown(): void {
        const video = this.video;
        if (video) {
            this.graph.pause(video);
            this.graph.release(video);
            video.removeAttribute('src');
            video.load();
        }
        this.resize?.disconnect();
        this.resize = null;
        this.root?.remove();
        this.root = null;
        this.video = null;
        this.plate = null;
        this.skipHandlers = [];
        this.skip.set(null);
        this.picture.set(null);
        this.prepared = null;
        this.ready = false;
        this.playing = false;
    }
}
