import { Injectable, inject } from '@angular/core';
import { AssetService } from '../asset.service';
import { AudioGraphService } from '../audio-graph/audio-graph.service';
import type { MediaVolume } from '../audio-graph/audio-graph.service';
import { TITLE_INTRO_VIDEO } from '../../../shared/config/title-registry';

/**
 * The intro film's DOM layer (doc 40 §3).
 *
 * A real `<video>` element above the canvas, not Phaser's video game object.
 * Three things come free that way and all three are load-bearing here:
 * `canplay` (so the loading bar can honestly wait for it), the
 * `NotAllowedError` from `play()` (which is the entire audio-unlock gate —
 * Phaser swallows it), and `object-fit: contain` letterboxing at any
 * viewport without a line of scaling maths.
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

    private host: HTMLElement | null = null;
    private root: HTMLDivElement | null = null;
    private video: HTMLVideoElement | null = null;
    private hint: HTMLParagraphElement | null = null;
    private prepared: Promise<boolean> | null = null;
    private ready = false;
    /**
     * False once the film has been re-fetched without CORS (see `prepare`) —
     * its audio then has to stay on `video.volume`, fade and all.
     */
    private routable = true;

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
        host.appendChild(root);

        this.root = root;
        this.video = video;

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
            video.src = this.assets.getAssetUrl(TITLE_INTRO_VIDEO);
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
        this.level()?.set(1);
        return video.play();
    }

    /** Bring the film in front of the canvas. */
    reveal(): void {
        if (!this.root) return;
        this.root.hidden = false;
        this.root.style.opacity = '1';
    }

    onEnded(fn: () => void): void {
        this.video?.addEventListener('ended', fn, { once: true });
    }

    onError(fn: () => void): void {
        this.video?.addEventListener('error', fn, { once: true });
    }

    /** The corner "Skip ▸" hint, shown a beat into the film. */
    showHint(text: string, label: string): void {
        if (!this.root || this.hint) return;
        const hint = document.createElement('p');
        hint.className = 'pmd-intro-skip';
        hint.textContent = text;
        hint.setAttribute('aria-label', label);
        this.root.appendChild(hint);
        this.hint = hint;
    }

    /**
     * Fade picture and sound out together, then resolve. The camera's own
     * fade cannot be used for this — the canvas is BEHIND this layer, so a
     * Phaser fade would black out something nobody can see.
     */
    fadeOut(ms: number): Promise<void> {
        const root = this.root;
        if (!root) return Promise.resolve();
        root.style.transition = `opacity ${ms}ms linear`;
        root.style.opacity = '0';
        // The sound rides the same window. `MediaVolume` fades the GainNode
        // where it can and steps `video.volume` where it cannot — on iOS the
        // latter is a no-op, which is the whole point of routing the film.
        void this.level()?.fadeTo(0, ms);
        // Resolves on the PICTURE's window, not the sound's: the caller is
        // waiting to take the layer down.
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    /** Stop and take the whole layer down — the intro happens once per load. */
    teardown(): void {
        const video = this.video;
        if (video) {
            video.pause();
            this.graph.release(video);
            video.removeAttribute('src');
            video.load();
        }
        this.root?.remove();
        this.root = null;
        this.video = null;
        this.hint = null;
        this.ready = false;
    }
}
