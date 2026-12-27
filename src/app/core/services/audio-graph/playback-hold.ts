/**
 * Every media element the game wants sounding, and the hold on them while
 * the page is in the background (owner's iPhone, 2026-12-27: the music came
 * back with the screen off).
 *
 * Turning the level down was not enough. An element left PLAYING on a hidden
 * page is one iOS interrupts when the phone locks and starts again by itself
 * when the interruption ends (WebKit's `PlatformMediaSession`: it restores
 * what was playing when the interruption began, and an element the page
 * paused is not that). So a hold pauses them, and it pauses them inside the
 * page's own event: a page frozen right after `visibilitychange` never runs
 * a scheduled effect.
 *
 * `play()` is therefore the one way an element starts. It behaves as the
 * element's own `play()` does, except that a hold is invisible to the
 * caller: a play asked for under one, or interrupted by one, stays pending
 * and starts at the release. `pause()` is the one way it stops, because a
 * hold has already paused the element, and only the game's own stop says it
 * must not come back.
 */
export class PlaybackHold {
    private readonly entries = new Map<HTMLMediaElement, Entry>();
    private readonly waiters: (() => void)[] = [];
    private on = false;

    get held(): boolean {
        return this.on;
    }

    /** True while a hold keeps an element quiet that the game wants sounding. */
    holds(el: HTMLMediaElement): boolean {
        return this.on && this.entries.has(el);
    }

    play(el: HTMLMediaElement, options: PlaybackOptions = {}): Promise<void> {
        const entry = this.entries.get(el) ?? this.track(el);
        entry.options = options;
        const started = new Promise<void>((resolve, reject) => entry.pending.push({ resolve, reject }));
        if (!this.on) this.start(entry);
        return started;
    }

    /** Stop an element for good: it does not come back at a release. */
    pause(el: HTMLMediaElement): void {
        const entry = this.entries.get(el);
        if (entry) this.interrupt(entry);
        el.pause();
    }

    /** Resolves once nothing is held: at once when nothing is. */
    released(): Promise<void> {
        return this.on ? new Promise(resolve => this.waiters.push(resolve)) : Promise.resolve();
    }

    /** The page went away: every element stops where it is, before this returns. */
    hold(): void {
        this.on = true;
        for (const entry of [...this.entries.values()]) {
            // The pause rejects a `play()` still pending. That is ours, not a refusal.
            entry.attempt++;
            // Whatever `paused` says: the system may have got there first,
            // and only the page's own pause tells it not to resume.
            entry.el.pause();
            if (entry.pending.length > 0 && !resumes(entry)) this.interrupt(entry);
        }
    }

    /** The page is back: what was sounding goes on from where it stopped. */
    release(): void {
        this.on = false;
        for (const entry of [...this.entries.values()]) {
            if (entry.el.ended || !resumes(entry)) this.interrupt(entry);
            else this.start(entry);
        }
        for (const resolve of this.waiters.splice(0)) resolve();
    }

    private track(el: HTMLMediaElement): Entry {
        const guard = () => {
            // Started by somebody else (the system, its media keys) under a hold.
            if (this.on) el.pause();
        };
        const ended = () => {
            // A run's end, not a seek away from it that landed first.
            if (el.ended) this.forget(entry);
        };
        const entry: Entry = {
            el,
            options: {},
            pending: [],
            attempt: 0,
            stop: () => {
                el.removeEventListener('play', guard);
                el.removeEventListener('playing', guard);
                el.removeEventListener('ended', ended);
            },
        };
        el.addEventListener('play', guard);
        el.addEventListener('playing', guard);
        el.addEventListener('ended', ended);
        this.entries.set(el, entry);
        return entry;
    }

    /** Only the latest attempt speaks for the element: an older one was held, or asked again. */
    private start(entry: Entry): void {
        const attempt = ++entry.attempt;
        const current = () => this.entries.get(entry.el) === entry && entry.attempt === attempt;
        entry.el.play().then(
            () => {
                if (!current()) return;
                for (const { resolve } of entry.pending.splice(0)) resolve();
            },
            (error: unknown) => {
                if (!current()) return;
                const pending = entry.pending.splice(0);
                this.forget(entry);
                for (const { reject } of pending) reject(error);
                // It was sounding before the hold, so its `play()` answered long ago.
                if (pending.length === 0) entry.options.refused?.(error);
            },
        );
    }

    private forget(entry: Entry): void {
        entry.stop();
        this.entries.delete(entry.el);
    }

    /** Let go of an element, and answer a `play()` still pending as the browser answers one a pause overtook. */
    private interrupt(entry: Entry): void {
        const pending = entry.pending.splice(0);
        this.forget(entry);
        for (const { reject } of pending) {
            reject(new DOMException('The play() request was interrupted by a call to pause().', 'AbortError'));
        }
    }
}

export interface PlaybackOptions {
    /**
     * Read when a hold ends: false leaves the element paused, because its
     * owner starts it itself (the Stadium seeks to where its song has got to).
     */
    resume?: () => boolean;
    /** The browser would not let the element go on after a hold. */
    refused?: (error: unknown) => void;
}

interface Entry {
    readonly el: HTMLMediaElement;
    options: PlaybackOptions;
    /** `play()` calls not answered yet. */
    readonly pending: { resolve: () => void; reject: (error: unknown) => void }[];
    /** Bumped by every start and every hold. */
    attempt: number;
    /** Takes the listeners off. */
    stop: () => void;
}

function resumes(entry: Entry): boolean {
    return entry.options.resume?.() ?? true;
}
