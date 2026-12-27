import { Injectable, inject } from '@angular/core';
import type { OnDestroy } from '@angular/core';
import { clamp01 } from '../../../shared/lib/util/clamp';
import { AudioSettingsService } from '../audio-settings/audio-settings.service';
import { PlaybackHold } from './playback-hold';
import type { PlaybackOptions } from './playback-hold';

/**
 * The app's one WebAudio graph, and the only place a media element's LEVEL
 * is allowed to come from.
 *
 * Why it exists: **`HTMLMediaElement.volume` is read-only on iOS.** Safari
 * and every other iOS browser (they are all WebKit) accept the assignment,
 * report it back as `1`, and change nothing — the hardware volume buttons
 * are the only mixer Apple gives a page. So a music slider written as
 * `el.volume = gain` is a no-op on every iPhone and iPad, and so is every
 * fade built on it: the title theme would not duck, a crossfade would cut,
 * and the Audio settings dialog looked broken (bug report, 2026-09-22).
 *
 * WebAudio has no such restriction. Routing the SAME element through
 * `createMediaElementSource() → GainNode → destination` keeps everything
 * the element is good at — streaming a multi-MB mp3 instead of decoding it
 * whole, native looping, `currentTime` for the rhythm minigame — and moves
 * the level onto a `GainNode`, which iOS honours.
 *
 * Two things this file is careful about, both of which turn music SILENT
 * when got wrong, and neither of which announces itself:
 *
 * 1. **A suspended context swallows the sound.** An `AudioContext` created
 *    before the page has been gestured at starts `suspended`; an element
 *    routed into it plays (its `play()` even resolves) into nothing. So an
 *    element is routed only once the context is actually `running` —
 *    before that its handle stays on the `el.volume` fallback, and
 *    {@link AudioGraphService.unlock} upgrades every waiting handle the
 *    moment a gesture gets the context going.
 * 2. **A tainted element outputs silence.** `createMediaElementSource` on a
 *    cross-origin resource fetched without CORS produces a node that emits
 *    zeroes rather than throwing. Our audio is all on the R2 CDN, so every
 *    element MUST set `crossOrigin = 'anonymous'` *before* its `src` (the
 *    attribute is read when resource selection starts — setting it after
 *    assigning `src` is too late, which is how `MusicService.play` had it).
 *
 * It is also the one owner of the game's silence in the background (owner's
 * iPhone, 2026-12-27: the music started again with the screen off). While
 * `AudioSettingsService.backgroundSilenced`, every media element is paused
 * and this context and Phaser's (`onHold`) are suspended, inside the page's
 * own event; on the way back the contexts resume first, then the elements,
 * from where they stopped. So an element is started with `play()` and
 * stopped with `pause()` HERE, never on the element (`playback-hold.ts`).
 * With "Mute when the tab is in the background" off, none of it happens.
 */
@Injectable({ providedIn: 'root' })
export class AudioGraphService implements OnDestroy {
    /** null until first needed; `unsupported` once we know there is none. */
    private context: AudioContext | null = null;
    private unsupported = false;
    /** One handle per element, for the life of the element. */
    private readonly handles = new WeakMap<HTMLMediaElement, MediaVolume>();
    /** Handles still on `el.volume`, waiting for a running context. */
    private readonly waiting = new Set<MediaVolume>();
    private readonly hold = new PlaybackHold();
    private readonly holdListeners = new Set<(held: boolean) => void>();
    /** The context has run, so the browser allows it to: a return may resume it with no gesture. */
    private allowed = false;
    /** A hold suspended the context, and it has not run again since. */
    private parked = false;
    private readonly releaseSettings: () => void;

    constructor() {
        const settings = inject(AudioSettingsService);
        this.releaseSettings = settings.onBackgroundSilence(silenced => this.setHeld(silenced));
        if (settings.backgroundSilenced()) this.setHeld(true);
        this.hookGestures();
    }

    // ─── what sounds, and the background ───

    /**
     * Start a media element, as its own `play()` does. While the page is held
     * in the background the promise stays pending, and the element starts
     * when the player comes back.
     */
    play(el: HTMLMediaElement, options?: PlaybackOptions): Promise<void> {
        return this.hold.play(el, options);
    }

    /** Pause a media element, and see that no return from the background starts it again. */
    pause(el: HTMLMediaElement): void {
        this.hold.pause(el);
    }

    /** The game is being kept silent in the background: nothing may start. */
    held(): boolean {
        return this.hold.held;
    }

    /** True while the background keeps this element paused, to go on when the player is back. */
    holds(el: HTMLMediaElement): boolean {
        return this.hold.holds(el);
    }

    /** Resolves when nothing is held: at once in front of the player. */
    released(): Promise<void> {
        return this.hold.released();
    }

    /**
     * Hear a hold begin and end, inside the page's own event: for a sound
     * that is not a media element (Phaser's context). Returns the undo.
     */
    onHold(listener: (held: boolean) => void): () => void {
        this.holdListeners.add(listener);
        return () => this.holdListeners.delete(listener);
    }

    private setHeld(held: boolean): void {
        if (held === this.hold.held) return;
        const ctx = this.context;
        if (held) {
            this.hold.hold();
            if (ctx && (this.allowed || ctx.state === 'running')) {
                this.allowed = true;
                this.parked = true;
                this.suspend(ctx);
            }
            for (const listener of [...this.holdListeners]) listener(true);
            return;
        }
        // The contexts first: an element routed into a suspended one plays to nobody.
        if (ctx && this.parked) {
            void ctx.resume().catch(() => undefined);
            // Refused, or never answered (iOS): the next gesture tries again.
            this.hookGestures();
        }
        for (const listener of [...this.holdListeners]) listener(false);
        this.hold.release();
    }

    private suspend(ctx: AudioContext): void {
        void ctx.suspend().catch(() => undefined);
    }

    // ─── levels ───

    /**
     * The handle that owns this element's level — always the same one for
     * the same element, so callers can ask for it wherever they need it
     * instead of threading it around.
     *
     * `route: false` keeps the element off the graph for good and its level
     * on `el.volume`. One caller needs it: an element whose resource the
     * CDN would not hand over CORS-clean is TAINTED, and tapping a tainted
     * element yields silence — a level that cannot move (iOS) beats one
     * that cannot be heard (everywhere).
     */
    volumeFor(el: HTMLMediaElement, opts: { route?: boolean } = {}): MediaVolume {
        const existing = this.handles.get(el);
        if (existing) return existing;
        const handle = new MediaVolume(el);
        this.handles.set(el, handle);
        if (opts.route === false) {
            handle.keepOnElement();
            return handle;
        }
        // A context we suspended ourselves will run again, so the element is
        // routed now: left on `el.volume`, it would start at full level on an
        // iPhone in the moment before the context is back.
        const ctx = this.parked ? this.context : this.liveContext();
        if (ctx) handle.route(ctx);
        else this.wait(handle);
        return handle;
    }

    /**
     * Let go of an element's nodes. Call it when the element is finished
     * with (paused and `src` cleared) — the source and gain would otherwise
     * stay connected to the destination for the life of the page, one pair
     * per track ever played.
     *
     * A released element is NOT re-routable: `createMediaElementSource`
     * accepts one tap per element and throws on the second, so a revived
     * element falls back to `el.volume` (audible everywhere, level-locked
     * on iOS). Nothing revives one today — `MusicService` discards what it
     * silences — and this is the reason not to start.
     */
    release(el: HTMLMediaElement): void {
        const handle = this.handles.get(el);
        if (!handle) return;
        handle.release();
        this.waiting.delete(handle);
    }

    /**
     * Get the graph running, and upgrade everything waiting on it.
     *
     * Safe to call at any time; a settled `false` just means
     * "not yet". On iOS, resume() can remain pending until a gesture, so
     * never await this to decide whether to show the boot prompt. Call it from INSIDE a user gesture where you can: iOS
     * grants `resume()` only under transient activation, so the further
     * this drifts from the tap, the likelier it stays suspended. The boot
     * gate (doc 40 §2) is the app's designed-for-this moment and calls it
     * on the same gesture it retries playback with; the window listener
     * below is the backstop for every load that never needs that gate.
     */
    async unlock(): Promise<boolean> {
        // A resume asked for on a hidden page starts the audio device behind
        // the player's back, or fails to.
        if (this.held()) return false;
        const ctx = this.ensureContext();
        if (!ctx) return false;
        if (ctx.state !== 'running') {
            try {
                await ctx.resume();
            } catch {
                /* refused outside a gesture — the next one tries again */
            }
        }
        // Awaited: the page may have gone away meanwhile.
        if (ctx.state !== 'running' || this.held()) return false;
        this.running(ctx);
        return true;
    }

    /**
     * How late the speakers are behind what the graph hands them, ms: the
     * context's `baseLatency + outputLatency` (doc 72 §4). 0 with no running
     * context, or where the browser does not report it (Safari reports no
     * `outputLatency`). The Stadium takes it off the song clock so notes land
     * when the sound is HEARD.
     */
    outputLatencyMs(): number {
        const ctx = this.liveContext();
        if (!ctx) return 0;
        const base = Number.isFinite(ctx.baseLatency) ? ctx.baseLatency : 0;
        const output = Number.isFinite(ctx.outputLatency) ? ctx.outputLatency : 0;
        return (base + output) * 1000;
    }

    /** The running context's own clock, ms, or null: an independent witness for the Stadium's drift log. */
    contextTimeMs(): number | null {
        const ctx = this.liveContext();
        return ctx ? ctx.currentTime * 1000 : null;
    }

    /** `'unsupported'` where there is no WebAudio at all; else the state. */
    state(): AudioContextState | 'unsupported' {
        if (this.unsupported) return 'unsupported';
        return this.context?.state ?? 'suspended';
    }

    ngOnDestroy(): void {
        this.releaseGestureHook?.();
        this.releaseGestureHook = undefined;
        this.releaseSettings();
        if (this.context) this.context.onstatechange = null;
    }

    /**
     * Hold a handle on `el.volume` until the context runs, and make sure
     * something is listening for the gesture that gets it running.
     *
     * The first gesture's hook comes off once it worked, but a context can
     * stop running again later: iOS interrupts it when the page goes to the
     * background or a call comes in. An element made in that window (the
     * Landing's sea, the pond's lake, the next track) used to wait for an
     * `unlock()` nobody would call, and played at `el.volume` for good,
     * which iOS ignores: full volume whatever the sliders said. So waiting
     * re-arms the hook, and a context that resumes by itself
     * (`statechange`) routes everything waiting at once.
     */
    private wait(handle: MediaVolume): void {
        this.waiting.add(handle);
        this.hookGestures();
    }

    /** The context runs, in front of the player. */
    private running(ctx: AudioContext): void {
        this.allowed = true;
        this.parked = false;
        this.routeWaiting(ctx);
    }

    /** Route every waiting handle into the running context. */
    private routeWaiting(ctx: AudioContext): void {
        for (const handle of [...this.waiting]) {
            handle.route(ctx);
            this.waiting.delete(handle);
        }
    }

    private liveContext(): AudioContext | null {
        return this.context?.state === 'running' ? this.context : null;
    }

    private ensureContext(): AudioContext | null {
        if (this.context) return this.context;
        if (this.unsupported || typeof window === 'undefined') return null;
        const ctor =
            (window as WebAudioWindow).AudioContext ??
            (window as WebAudioWindow).webkitAudioContext;
        if (!ctor) {
            this.unsupported = true;
            return null;
        }
        try {
            const ctx = new ctor();
            ctx.onstatechange = () => {
                if (ctx.state !== 'running') return;
                // The system resumed it, or a resume asked for in front landed late.
                if (this.held()) {
                    this.allowed = true;
                    this.parked = true;
                    this.suspend(ctx);
                } else {
                    this.running(ctx);
                }
            };
            this.context = ctx;
        } catch {
            // Safari caps how many contexts a page may hold; a refusal here
            // means the fallback is all we get.
            this.unsupported = true;
            return null;
        }
        return this.context;
    }

    private releaseGestureHook?: () => void;

    /**
     * The backstop unlock: any gesture anywhere, until one works. Armed at
     * construction, and again whenever a handle has to wait (`wait`). A
     * second call while armed does nothing.
     *
     * Not `{ once: true }` — a `resume()` can be refused (a synthetic click,
     * a gesture the browser does not count) and giving up after the first
     * would leave the page on `el.volume` for good. Capture phase and
     * passive so nothing a control does with the event can hide it from us
     * and nothing we do here can block the control.
     */
    private hookGestures(): void {
        if (this.releaseGestureHook || typeof window === 'undefined') return;
        const events = ['pointerdown', 'keydown', 'touchend'] as const;
        const stop = () => {
            for (const type of events) window.removeEventListener(type, onGesture, true);
            if (this.releaseGestureHook === stop) this.releaseGestureHook = undefined;
        };
        const onGesture = () => {
            void this.unlock().then(live => {
                if (live) stop();
            });
        };
        for (const type of events) {
            window.addEventListener(type, onGesture, { capture: true, passive: true });
        }
        this.releaseGestureHook = stop;
    }
}

/**
 * One element's level, however it is currently reachable.
 *
 * The mode is not the caller's problem: `set`/`fadeTo` write a `GainNode`
 * once the element is routed and `el.volume` until then, and a handle
 * switches over mid-life when {@link route} is called. Everything is
 * clamped to 0..1 — a gain node would happily amplify past 1 and clip.
 */
export class MediaVolume {
    /** The level asked for; the destination while a fade runs. */
    private wanted = 1;
    /** Where the level actually is (the fallback's `el.volume` is a lie on iOS). */
    private reached = 1;
    private gain: GainNode | null = null;
    private source: MediaElementAudioSourceNode | null = null;
    private fade: ActiveFade | null = null;
    private released = false;
    private routable = true;

    constructor(private readonly el: HTMLMediaElement) {}

    /** True once this element's output runs through a GainNode. */
    get routed(): boolean {
        return this.gain !== null;
    }

    /** True while a fade is in flight — the settings effect defers to it. */
    get fading(): boolean {
        return this.fade !== null;
    }

    /** The level asked for, 0..1 (a fade's target while one runs). */
    get value(): number {
        return this.wanted;
    }

    /**
     * The level as it is heard right now, 0..1: the GainNode's own value
     * when routed (mid-ramp included), else `el.volume`. A read for probes
     * (`__pmdTestApi.audioState`); levels are still set through `set` and
     * `fadeTo`.
     */
    get heard(): number {
        return this.gain ? this.gain.gain.value : this.el.volume;
    }

    /** Jump to a level, abandoning any fade. */
    set(value: number): void {
        this.cancel();
        this.wanted = safeGain(value);
        this.write(this.wanted);
    }

    /**
     * Ramp to a level over `ms`, resolving when it lands there.
     *
     * Routed, that is one `setTargetAtTime` on the audio thread rather than
     * a `setInterval` writing volumes from the main thread — a fade that
     * keeps its shape while the tab is busy. `setTargetAtTime` approaches
     * its target exponentially and never quite arrives, so the time
     * constant is sized to leave ~2% of the distance at `ms` (inaudible,
     * and a fade-out is followed by a `pause()` anyway) and the level is
     * pinned exactly when the timer lands.
     *
     * Resolves early if something cancels the fade — a caller waiting to
     * stop a track must not be left hanging by the next `play()`.
     */
    fadeTo(value: number, ms: number): Promise<void> {
        const to = safeGain(value);
        const from = this.reached;
        this.cancel();
        this.wanted = to;
        if (ms <= 0 || from === to) {
            this.write(to);
            return Promise.resolve();
        }
        return new Promise<void>(resolve => {
            let stop = () => {};
            const finish = () => {
                stop();
                this.fade = null;
                this.write(to);
                resolve();
            };
            const gain = this.gain;
            if (gain) {
                const now = gain.context.currentTime;
                gain.gain.cancelScheduledValues(now);
                gain.gain.setValueAtTime(from, now);
                gain.gain.setTargetAtTime(to, now, ms / 1000 / FADE_TAU_DIVISOR);
                const timer = setTimeout(finish, ms);
                stop = () => clearTimeout(timer);
            } else {
                const steps = Math.max(1, Math.round(ms / FALLBACK_STEP_MS));
                let step = 0;
                const timer = setInterval(() => {
                    step++;
                    if (step >= steps) return finish();
                    this.write(from + (to - from) * (step / steps));
                }, FALLBACK_STEP_MS);
                stop = () => clearInterval(timer);
            }
            this.fade = { stop: () => stop(), resolve };
        });
    }

    /** Stop a fade where it is. Its promise resolves rather than hanging. */
    cancel(): void {
        const fade = this.fade;
        if (!fade) return;
        this.fade = null;
        fade.stop();
        const gain = this.gain;
        if (gain) {
            // Freeze the ramp at whatever it reached, or it keeps gliding
            // toward a target nobody wants any more.
            const now = gain.context.currentTime;
            this.reached = safeGain(gain.gain.value);
            gain.gain.cancelScheduledValues(now);
            gain.gain.setValueAtTime(this.reached, now);
        }
        this.wanted = this.reached;
        fade.resolve();
    }

    /**
     * Move this element onto the graph. Called by {@link AudioGraphService}
     * when the context is running — never before, or the element would play
     * into a suspended context and be inaudible.
     */
    route(ctx: AudioContext): void {
        if (this.gain || this.released || !this.routable) return;
        const wanted = this.wanted;
        try {
            this.source = ctx.createMediaElementSource(this.el);
            this.gain = ctx.createGain();
            this.source.connect(this.gain);
            this.gain.connect(ctx.destination);
        } catch {
            // Already tapped, or the context refused: stay on el.volume.
            this.source = null;
            this.gain = null;
            return;
        }
        // A fallback fade writes `el.volume`, which the graph now ignores —
        // land it on its target instead of leaving it half-applied.
        this.cancel();
        // The graph owns the level; leave the element wide open underneath,
        // or a browser where `el.volume` DOES work applies the gain twice.
        this.el.volume = 1;
        this.wanted = wanted;
        this.write(wanted);
    }

    /** Never route this one — see `volumeFor`'s `route: false`. */
    keepOnElement(): void {
        this.routable = false;
    }

    /** Disconnect — see {@link AudioGraphService.release}. */
    release(): void {
        this.cancel();
        this.released = true;
        try {
            this.source?.disconnect();
            this.gain?.disconnect();
        } catch {
            /* already gone */
        }
        this.source = null;
        this.gain = null;
    }

    private write(value: number): void {
        const level = safeGain(value);
        this.reached = level;
        const gain = this.gain;
        if (gain) {
            gain.gain.setValueAtTime(level, gain.context.currentTime);
            return;
        }
        this.el.volume = level;
    }
}

/**
 * `setTargetAtTime`'s time constant is `ms / 1000 / this`: 4 time constants
 * cover 98.2% of the distance, so a 600ms fade-out is ~-35dB at 600ms.
 */
const FADE_TAU_DIVISOR = 4;

/** Fallback fades step `el.volume` by hand; 20fps is smooth enough for a fade. */
const FALLBACK_STEP_MS = 50;

interface ActiveFade {
    stop(): void;
    resolve(): void;
}

interface WebAudioWindow {
    AudioContext?: new () => AudioContext;
    /** iOS Safari before 14.1 — still a meaningful share of iPhones. */
    webkitAudioContext?: new () => AudioContext;
}

/** A gain in 0..1. NaN and BOTH infinities read as silence, never as full volume. */
function safeGain(value: number): number {
    return Number.isFinite(value) ? clamp01(value) : 0;
}
