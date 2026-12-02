/**
 * The boot sequence's decisions, with no Phaser and no DOM (doc 40 §5).
 *
 * Everything the loading screen → intro → title chain has to get RIGHT is in
 * this file, deliberately: which screen comes next, whether the browser let
 * us make a sound yet, and the fact that a skip and an `ended` must not both
 * fire a transition. Phaser scenes are hard to unit test and a DOM `<video>`
 * harder still, so the scenes hold only drawing and wiring, and the rules
 * live here where `boot-sequence.spec.ts` can hold them.
 *
 * The one thing to understand before changing any of it: **browsers refuse
 * `play()` with sound before the page has been gestured at** (Chrome's
 * autoplay policy — the rejection is a `NotAllowedError` DOMException). So
 * "the intro plays on load" is not something we can simply do; it is
 * something we ATTEMPT, and the attempt failing is a normal, expected state
 * that the loading screen has to have a screen for. That is `AudioUnlockGate`
 * below, and the prompt it drives is not a nicety — without it a returning
 * player gets silence and a fan project looks broken on first contact.
 */

/** How far along one step is, 0..1. Steps that cannot say need not call it. */
export type BootStepReport = (fraction: number) => void;

export interface BootStep {
    /** i18n key for the status line under the bar (`title.boot.*`). */
    readonly key: string;
    run(report: BootStepReport): Promise<void>;
    /**
     * The most this step may hold the boot, in ms; past it the sequence goes
     * on without it, as it does for a step that rejects. Defaults to the
     * sequence's `stepLimitMs`. Every step should have a bound of its own
     * well inside this: the limit is the backstop for one that does not.
     */
    readonly limitMs?: number;
}

export interface BootProgress {
    /** 0..1 across the WHOLE sequence — never decreases. */
    readonly progress: number;
    /** The step being awaited (its i18n key); the last one once done. */
    readonly key: string;
    readonly index: number;
    readonly total: number;
    readonly done: boolean;
}

/**
 * Run boot steps in order, reporting one monotonic 0..1 for the bar.
 *
 * A step that REJECTS, or outlasts its limit, is recorded and skipped, never
 * rethrown: every step here is "the next screen would be nicer with this",
 * and none of them is worth a player staring at a stalled bar. A step that must tell the caller
 * what happened (the video: ready or not) does it through its own closure,
 * not through the rejection.
 */
export class BootSequence {
    private current: BootProgress;
    /** Keys of steps that rejected — the scene logs them, nothing more. */
    readonly failed: string[] = [];

    /** The step being awaited; a report from any other is too late to show. */
    private active = -1;

    constructor(
        private readonly steps: readonly BootStep[],
        private readonly onProgress: (state: BootProgress) => void,
        /** The default per-step limit (`BALANCE.bootWatch.stepLimitMs`); none when omitted. */
        private readonly stepLimitMs = Number.POSITIVE_INFINITY,
    ) {
        this.current = {
            progress: 0,
            key: steps[0]?.key ?? '',
            index: 0,
            total: steps.length,
            done: steps.length === 0,
        };
    }

    state(): BootProgress {
        return this.current;
    }

    async run(): Promise<void> {
        const total = this.steps.length;
        if (total === 0) {
            this.publish({ progress: 1, key: '', index: 0, total: 0, done: true });
            return;
        }
        for (let index = 0; index < total; index++) {
            const step = this.steps[index];
            this.active = index;
            this.publish({
                progress: index / total,
                key: step.key,
                index,
                total,
                done: false,
            });
            const report: BootStepReport = fraction => {
                // A step the limit left behind may still be running; its
                // reports must not walk the label back to it.
                if (this.active !== index) return;
                const clamped = Math.min(1, Math.max(0, fraction));
                this.publish({
                    progress: (index + clamped) / total,
                    key: step.key,
                    index,
                    total,
                    done: false,
                });
            };
            const limit = step.limitMs ?? this.stepLimitMs;
            let work: Promise<'done' | 'failed'>;
            try {
                work = step.run(report).then(
                    () => 'done' as const,
                    () => 'failed' as const,
                );
            } catch {
                work = Promise.resolve('failed' as const);
            }
            const outcome = Number.isFinite(limit)
                ? await settleWithin(work, limit, 'timed-out' as const)
                : await work;
            if (outcome !== 'done') this.failed.push(step.key);
        }
        this.active = -1;
        this.publish({
            progress: 1,
            key: this.steps[total - 1].key,
            index: total - 1,
            total,
            done: true,
        });
    }

    private publish(next: BootProgress): void {
        // Monotonic: a step that reports 0 after the previous one finished
        // must not walk the bar backwards.
        const progress = Math.max(this.current.progress, next.progress);
        this.current = { ...next, progress };
        this.onProgress(this.current);
    }
}

/**
 * Settle `work` within `ms`, or give up and use `fallback`.
 *
 * The cap is the whole point of the video step: a CDN that is merely SLOW
 * must cost the player a bounded wait and then the title screen, never an
 * indefinite loading bar. A rejection is the same outcome as a timeout here
 * — both mean "we do not have it" — unless `rejections: 'throw'` asks for
 * the rejection itself (the audio gate, which must tell a refusal from a
 * stall).
 */
export function settleWithin<T>(
    work: Promise<T>,
    ms: number,
    fallback: T,
    opts: { rejections?: 'fallback' | 'throw' } = {},
): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            resolve(fallback);
        }, ms);
        const finish = (value: T) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(value);
        };
        work.then(finish, (error: unknown) => {
            if (opts.rejections !== 'throw') return finish(fallback);
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            reject(error);
        });
    });
}

export type AudioGateState = 'idle' | 'playing' | 'blocked' | 'failed';

/**
 * `NotAllowedError` is the autoplay policy talking; anything else is a
 * broken file, a 404, or a codec the browser will not take.
 *
 * The distinction decides which screen the player sees: `blocked` keeps the
 * loading screen up with a "press anything" prompt (a gesture WILL fix it),
 * `failed` moves on without the thing we tried to play (a gesture will not).
 * Safari has historically raised the same refusal as a `SecurityError`, so
 * it counts too — treating it as a hard failure would silently drop the
 * intro for every Safari visitor on their first load.
 */
export function isAutoplayBlocked(error: unknown): boolean {
    const name = (error as { name?: unknown } | null | undefined)?.name;
    return name === 'NotAllowedError' || name === 'SecurityError';
}

/**
 * The browser refusing to start media for want of a gesture, recognized
 * from the error alone, wherever it surfaced: the crash reporter's test for
 * a refusal that must not be sent as a fault (PMD-ONLINE-10).
 *
 * Narrower than `isAutoplayBlocked` on purpose. That one classifies the
 * rejection of a `play()` the caller made, so any `NotAllowedError` there
 * IS the autoplay policy. A report can come from anywhere, and the same
 * name is what a clipboard write, a passkey prompt or a wake lock rejects
 * with, which are worth hearing about. So it also takes the message, which
 * names the play method in Chrome (`play() failed because the user didn't
 * interact with the document first`, `play() can only be initiated by a
 * user gesture`) and in Firefox (`The play method is not allowed by the
 * user agent or the platform in the current context`; Firefox also rejects
 * a Web Audio start it blocks with that same error). Safari's refusal is the
 * generic "The request is not allowed by the user agent", shared with
 * every other permission refusal, so Safari's is not recognized here. That
 * is why every `play()` in the app is still caught where it is made.
 */
export function isMediaStartRefusal(error: unknown): boolean {
    const refusal = error as { name?: unknown; message?: unknown } | null | undefined;
    if (refusal?.name !== 'NotAllowedError') return false;
    const message = refusal.message;
    return typeof message === 'string' && /\bplay\b/i.test(message);
}

/**
 * A `play()` the page itself overtook: the element's source was taken off
 * or swapped (`abortMediaFetch`, a teardown, a new track) while the play was
 * still pending, so the browser rejected it with an `AbortError`
 * (PMD-ONLINE-1Q, launch day 2026-12-02, Firefox: "The fetching process for
 * the media resource was aborted by the user agent at the user's request").
 * Nothing failed: whoever swapped the source no longer wanted that play.
 * Firefox words it that way; Chrome says `The play() request was
 * interrupted by a new load request` (or `by a call to pause()`, or that
 * the media was removed from the document). The message is part of the
 * test because a bare `AbortError` is also what a fetch, an IndexedDB
 * transaction or a Web Lock rejects with, which are worth hearing about.
 */
export function isMediaPlayInterrupted(error: unknown): boolean {
    const abort = error as { name?: unknown; message?: unknown } | null | undefined;
    if (abort?.name !== 'AbortError') return false;
    const message = abort.message;
    return (
        typeof message === 'string' &&
        /fetching process for the media resource was aborted|play\(\) request was interrupted/i.test(message)
    );
}

/**
 * One attempt to start audible playback, and the state it left us in.
 *
 * Kept separate from whatever it is playing (the intro video, or the title
 * BGM when there is no video) because the gate is the same either way: try,
 * classify the refusal, and if it was the autoplay policy, try again from
 * inside a real user gesture. `retry()` is deliberately callable straight
 * from a DOM event handler — browsers grant *transient* activation, so the
 * further the retry drifts from the gesture the likelier it is refused again.
 *
 * `limitMs` bounds the attempt (iPhone audit F6). A `play()` on a stream that
 * has stalled can stay pending for good, neither resolving nor rejecting, and
 * a gate that awaited it with no limit left the player on the loading screen
 * forever. Past the limit the attempt is `failed`: a gesture cannot fix a
 * stream that does not arrive, so the caller goes on without the sound or the
 * film. The play it gave up on is not cancelled here; the caller decides
 * whether a late start may still be heard.
 */
export class AudioUnlockGate {
    private current: AudioGateState = 'idle';

    constructor(
        private readonly attempt: () => Promise<unknown>,
        /** No limit when omitted; the boot gate always passes one. */
        private readonly limitMs?: number,
    ) {}

    state(): AudioGateState {
        return this.current;
    }

    async attemptPlayback(): Promise<AudioGateState> {
        try {
            const started = this.attempt().then(() => true);
            const settled =
                this.limitMs === undefined
                    ? await started
                    : // A rejection is classified below, not folded into the timeout.
                      await settleWithin(started, this.limitMs, false, { rejections: 'throw' });
            this.current = settled ? 'playing' : 'failed';
        } catch (error) {
            this.current = isAutoplayBlocked(error) ? 'blocked' : 'failed';
        }
        return this.current;
    }
}

/**
 * Keep a visible way forward while either browser media promise is pending.
 * resume() may never settle before a gesture on iOS, and play() may wait for
 * data. Neither is evidence of a broken file. A newer gesture supersedes an
 * older attempt so a late autoplay result cannot move the scene twice.
 *
 * Each attempt has `limitMs` to start (`AudioUnlockGate`): one still pending
 * then resolves the gate `failed`, unless a newer gesture has already taken
 * over, whose attempt runs on a limit of its own.
 */
export function playWithGestureGate(options: {
    unlock: () => Promise<boolean>;
    attempt: () => Promise<unknown>;
    showPrompt: (retry: () => void) => void;
    limitMs: number;
}): Promise<'playing' | 'failed'> {
    return new Promise(resolve => {
        let generation = 0;
        let finished = false;
        const attempt = () => {
            if (finished) return;
            const current = ++generation;
            // Both calls run inside the gesture, without an await between them.
            void options.unlock();
            void new AudioUnlockGate(options.attempt, options.limitMs).attemptPlayback().then(state => {
                if (finished || current !== generation || state === 'blocked' || state === 'idle') return;
                finished = true;
                resolve(state);
            });
        };
        options.showPrompt(attempt);
        attempt();
    });
}

/**
 * A latch: the first caller wins and every later one is a no-op.
 *
 * The intro can end three ways at once — the video fires `ended` while the
 * player is pressing Enter and a stray `error` lands behind both — and each
 * of them wants to start the same scene transition. Phaser will happily run
 * two, and the second one shuts down a scene the first already left.
 */
export class OneShot<T> {
    private spent = false;

    constructor(private readonly fn: (value: T) => void) {}

    /** True only for the call that actually ran the function. */
    fire(value: T): boolean {
        if (this.spent) return false;
        this.spent = true;
        this.fn(value);
        return true;
    }

    get fired(): boolean {
        return this.spent;
    }
}

/**
 * Does this page load get the intro + title screens?
 *
 * `?title=0` is the bypass every e2e spec and probe script passes (doc 40
 * §6): the suite's job is the game, not the front door, and 55 specs each
 * sitting through a 19-second video is not a trade anyone would make. Note
 * what it is NOT keyed on — `?debug` alone must still show the title, because
 * capturing the title screen is exactly the kind of thing the debug hooks
 * exist for.
 *
 * A bare `?title` (or `?title=`) means the default, which is ON: somebody
 * typing the flag by hand without a value is asking for the title screen,
 * and the only way to turn it off is to say so.
 */
export function shouldShowTitle(search: string): boolean {
    const value = new URLSearchParams(search).get('title');
    if (value === null) return true;
    const normalized = value.trim().toLowerCase();
    if (normalized === '') return true;
    return !['0', 'false', 'off', 'no'].includes(normalized);
}

export type BootDestination = 'intro' | 'title' | 'menu';

/**
 * The one place that answers "what comes after the loading screen".
 *
 * The video not being there is an ordinary outcome, not an error: it does
 * not exist on the CDN until the owner uploads it, and a load on a slow
 * connection can miss its readiness cap. Both land on the title screen,
 * which is why the title screen — not the intro — is what the chain is
 * really built around.
 */
export function bootDestination(opts: {
    showTitle: boolean;
    videoPlaying: boolean;
}): BootDestination {
    if (!opts.showTitle) return 'menu';
    return opts.videoPlaying ? 'intro' : 'title';
}
