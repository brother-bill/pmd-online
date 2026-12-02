import {
    AudioUnlockGate,
    playWithGestureGate,
    BootSequence,
    OneShot,
    bootDestination,
    isAutoplayBlocked,
    isMediaPlayInterrupted,
    isMediaStartRefusal,
    settleWithin,
    shouldShowTitle,
} from './boot-sequence';
import type { BootProgress, BootStep } from './boot-sequence';

/**
 * The boot chain's rules (doc 40 §5), away from Phaser and the DOM.
 *
 * What is worth pinning here is everything that only shows up on a machine
 * we do not have: the browser that refuses `play()` (every incognito first
 * load), the CDN that has no `title-intro.mp4` yet (every load until the
 * owner uploads it), and the player who presses Enter on the same frame the
 * video ends. Each of those has exactly one correct next screen and the
 * scenes cannot be made to demonstrate it cheaply — so they hold none of the
 * logic and this file holds all of it.
 */

function step(key: string, run: BootStep['run']): BootStep {
    return { key, run };
}

describe('BootSequence', () => {
    /**
     * The boot-timeout path (2026-10-28): an edge that never answered held
     * the loading screen for good. A step that hangs is left behind at its
     * limit, recorded like a step that rejected, and the boot goes on.
     */
    describe('a step that hangs', () => {
        afterEach(() => vi.useRealTimers());

        it('is left behind at the sequence limit, and the boot finishes', async () => {
            vi.useFakeTimers();
            const ran: string[] = [];
            const sequence = new BootSequence(
                [
                    step('title.boot.assets', () => new Promise<void>(() => undefined)),
                    step('title.boot.text', async () => void ran.push('text')),
                ],
                () => undefined,
                5_000,
            );
            let finished = false;
            void sequence.run().then(() => (finished = true));

            await vi.advanceTimersByTimeAsync(4_999);
            expect(finished).toBe(false);
            expect(ran).toEqual([]);
            await vi.advanceTimersByTimeAsync(1);
            expect(finished).toBe(true);
            expect(ran).toEqual(['text']);
            expect(sequence.failed).toEqual(['title.boot.assets']);
        });

        it('takes its own limit over the sequence default', async () => {
            vi.useFakeTimers();
            const sequence = new BootSequence(
                [{ key: 'a', limitMs: 100, run: () => new Promise<void>(() => undefined) }],
                () => undefined,
                60_000,
            );
            const done = sequence.run();
            await vi.advanceTimersByTimeAsync(100);
            await done;
            expect(sequence.failed).toEqual(['a']);
        });

        it('cannot walk the label back once it has been left behind', async () => {
            vi.useFakeTimers();
            let lateReport: ((fraction: number) => void) | undefined;
            const seen: BootProgress[] = [];
            const sequence = new BootSequence(
                [
                    step('first', report => {
                        lateReport = report;
                        return new Promise<void>(() => undefined);
                    }),
                    step('second', () => new Promise<void>(() => undefined)),
                ],
                state => seen.push(state),
                1_000,
            );
            void sequence.run();
            await vi.advanceTimersByTimeAsync(1_000);
            expect(sequence.state().key).toBe('second');
            lateReport?.(0.9);
            expect(sequence.state().key).toBe('second');
        });

        it('counts a step that throws before returning a promise as failed', async () => {
            const sequence = new BootSequence(
                [
                    step('broken', () => {
                        throw new Error('no loader');
                    }),
                ],
                () => undefined,
            );
            await sequence.run();
            expect(sequence.failed).toEqual(['broken']);
            expect(sequence.state().done).toBe(true);
        });
    });

    it('reports a monotonic 0..1 across steps and ends done', async () => {
        const seen: BootProgress[] = [];
        const sequence = new BootSequence(
            [
                step('a', async () => {}),
                step('b', async () => {}),
                step('c', async () => {}),
            ],
            state => seen.push(state),
        );

        await sequence.run();

        const progress = seen.map(s => s.progress);
        expect(progress[0]).toBe(0);
        expect(progress.at(-1)).toBe(1);
        for (let i = 1; i < progress.length; i++) {
            expect(progress[i]).toBeGreaterThanOrEqual(progress[i - 1]);
        }
        expect(seen.at(-1)?.done).toBe(true);
        expect(sequence.state().done).toBe(true);
    });

    it('names the step it is waiting on, so the status line can say it', async () => {
        const keys: string[] = [];
        await new BootSequence(
            [step('title.boot.font', async () => {}), step('title.boot.video', async () => {})],
            state => keys.push(state.key),
        ).run();

        expect(keys).toContain('title.boot.font');
        expect(keys).toContain('title.boot.video');
    });

    it('folds a step\'s own fraction into the bar', async () => {
        const progress: number[] = [];
        await new BootSequence(
            [
                step('a', async report => {
                    report(0.5);
                }),
                step('b', async () => {}),
            ],
            state => progress.push(state.progress),
        ).run();

        // Half of the first of two steps is a quarter of the whole bar.
        expect(progress).toContain(0.25);
    });

    it('clamps a step that reports nonsense rather than overrunning the bar', async () => {
        const progress: number[] = [];
        await new BootSequence(
            [
                step('a', async report => {
                    report(4);
                    report(-1);
                }),
                step('b', async () => {}),
            ],
            state => progress.push(state.progress),
        ).run();

        expect(Math.max(...progress)).toBe(1);
        expect(Math.min(...progress)).toBe(0);
    });

    it('records a rejecting step and keeps going — boot never stalls on one', async () => {
        const ran: string[] = [];
        const sequence = new BootSequence(
            [
                step('title.boot.video', async () => {
                    ran.push('video');
                    throw new Error('404');
                }),
                step('title.boot.art', async () => {
                    ran.push('art');
                }),
            ],
            () => {},
        );

        await sequence.run();

        expect(ran).toEqual(['video', 'art']);
        expect(sequence.failed).toEqual(['title.boot.video']);
        expect(sequence.state().done).toBe(true);
    });

    it('an empty sequence is immediately done', async () => {
        const sequence = new BootSequence([], () => {});
        expect(sequence.state().done).toBe(true);
        await sequence.run();
        expect(sequence.state().progress).toBe(1);
    });
});

describe('settleWithin', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('takes the real value when it lands inside the cap', async () => {
        const result = settleWithin(Promise.resolve('ready'), 8000, 'gave-up');
        await vi.advanceTimersByTimeAsync(0);
        await expect(result).resolves.toBe('ready');
    });

    it('falls back when the work is merely slow', async () => {
        const result = settleWithin(new Promise<string>(() => {}), 8000, 'gave-up');
        await vi.advanceTimersByTimeAsync(8000);
        await expect(result).resolves.toBe('gave-up');
    });

    it('treats a rejection as the same outcome as a timeout', async () => {
        const result = settleWithin(Promise.reject(new Error('boom')), 8000, 'gave-up');
        await vi.advanceTimersByTimeAsync(0);
        await expect(result).resolves.toBe('gave-up');
    });

    it('a late rejection after the fallback resolved changes nothing', async () => {
        let reject: (error: unknown) => void = () => {};
        const work = new Promise<string>((_, r) => (reject = r));
        const result = settleWithin(work, 100, 'gave-up');
        await vi.advanceTimersByTimeAsync(100);
        reject(new Error('too late'));
        await expect(result).resolves.toBe('gave-up');
    });

    it("hands the rejection itself on under rejections: 'throw', and still caps a stall", async () => {
        const refused = settleWithin(Promise.reject(new Error('refused')), 8000, 'gave-up', { rejections: 'throw' });
        const caught = refused.catch((error: Error) => error.message);
        await vi.advanceTimersByTimeAsync(0);
        await expect(caught).resolves.toBe('refused');

        const stalled = settleWithin(new Promise<string>(() => {}), 8000, 'gave-up', { rejections: 'throw' });
        await vi.advanceTimersByTimeAsync(8000);
        await expect(stalled).resolves.toBe('gave-up');
    });
});

describe('isAutoplayBlocked', () => {
    it('recognises the autoplay policy by name, on both browsers that raise it', () => {
        expect(isAutoplayBlocked({ name: 'NotAllowedError' })).toBe(true);
        expect(isAutoplayBlocked({ name: 'SecurityError' })).toBe(true);
    });

    it('does not mistake a broken file for a blocked one', () => {
        expect(isAutoplayBlocked({ name: 'NotSupportedError' })).toBe(false);
        expect(isAutoplayBlocked(new Error('network'))).toBe(false);
        expect(isAutoplayBlocked(undefined)).toBe(false);
        expect(isAutoplayBlocked(null)).toBe(false);
    });
});

describe('isMediaStartRefusal (PMD-ONLINE-10)', () => {
    const named = (name: string, message: string) => new DOMException(message, name);

    it("recognizes Chrome's and Firefox's refusal to start media", () => {
        expect(isMediaStartRefusal(named('NotAllowedError', 'The play method is not allowed by the user agent or the platform in the current context, possibly because the user denied permission.'))).toBe(true);
        expect(isMediaStartRefusal(named('NotAllowedError', "play() failed because the user didn't interact with the document first."))).toBe(true);
        expect(isMediaStartRefusal(named('NotAllowedError', 'play() can only be initiated by a user gesture.'))).toBe(true);
    });

    it('leaves every other NotAllowedError, and every other error, to be reported', () => {
        expect(isMediaStartRefusal(named('NotAllowedError', 'Write permission denied.'))).toBe(false);
        expect(isMediaStartRefusal(named('NotAllowedError', 'The request is not allowed by the user agent or the platform in the current context, possibly because the user denied permission.'))).toBe(false);
        expect(isMediaStartRefusal(named('SecurityError', 'play() failed'))).toBe(false);
        expect(isMediaStartRefusal(named('NotSupportedError', 'The element has no supported sources.'))).toBe(false);
        expect(isMediaStartRefusal({ name: 'NotAllowedError' })).toBe(false);
        expect(isMediaStartRefusal(null)).toBe(false);
        expect(isMediaStartRefusal(undefined)).toBe(false);
    });
});

describe('isMediaPlayInterrupted (PMD-ONLINE-1Q)', () => {
    const named = (name: string, message: string) => new DOMException(message, name);

    it("recognizes Firefox's and Chrome's words for a play() whose source was taken away", () => {
        expect(isMediaPlayInterrupted(named('AbortError', "The fetching process for the media resource was aborted by the user agent at the user's request."))).toBe(true);
        expect(isMediaPlayInterrupted(named('AbortError', 'The play() request was interrupted by a new load request. https://goo.gl/LdLk22'))).toBe(true);
        expect(isMediaPlayInterrupted(named('AbortError', 'The play() request was interrupted by a call to pause().'))).toBe(true);
    });

    it('leaves every other AbortError, and every other error, to be reported', () => {
        expect(isMediaPlayInterrupted(named('AbortError', 'The transaction was aborted, so the request cannot be fulfilled.'))).toBe(false);
        expect(isMediaPlayInterrupted(named('AbortError', 'The user aborted a request.'))).toBe(false);
        expect(isMediaPlayInterrupted(named('NotSupportedError', 'The play() request was interrupted by a new load request.'))).toBe(false);
        expect(isMediaPlayInterrupted({ name: 'AbortError' })).toBe(false);
        expect(isMediaPlayInterrupted(null)).toBe(false);
    });
});

describe('AudioUnlockGate', () => {
    it('is playing when the browser allowed it (a returning, trusted visitor)', async () => {
        const gate = new AudioUnlockGate(async () => {});
        await expect(gate.attemptPlayback()).resolves.toBe('playing');
        expect(gate.state()).toBe('playing');
    });

    it('is blocked — not failed — when the autoplay policy refuses', async () => {
        const gate = new AudioUnlockGate(() =>
            Promise.reject(Object.assign(new Error('gesture'), { name: 'NotAllowedError' })),
        );
        await expect(gate.attemptPlayback()).resolves.toBe('blocked');
    });

    it('is failed when the media itself is the problem — a gesture will not fix a 404', async () => {
        const gate = new AudioUnlockGate(() =>
            Promise.reject(Object.assign(new Error('no source'), { name: 'NotSupportedError' })),
        );
        await expect(gate.attemptPlayback()).resolves.toBe('failed');
    });

    it('retries from the gesture and can succeed the second time', async () => {
        let allowed = false;
        const gate = new AudioUnlockGate(() =>
            allowed
                ? Promise.resolve()
                : Promise.reject(Object.assign(new Error('gesture'), { name: 'NotAllowedError' })),
        );

        expect(await gate.attemptPlayback()).toBe('blocked');
        allowed = true;
        expect(await gate.attemptPlayback()).toBe('playing');
    });

    describe('with a time limit (iPhone audit F6)', () => {
        beforeEach(() => vi.useFakeTimers());
        afterEach(() => vi.useRealTimers());

        it('is failed, not stuck, when play() never settles: a stalled stream', async () => {
            const gate = new AudioUnlockGate(() => new Promise<void>(() => {}), 5000);
            let state: string | undefined;
            void gate.attemptPlayback().then(s => (state = s));

            await vi.advanceTimersByTimeAsync(4999);
            expect(state).toBeUndefined();
            await vi.advanceTimersByTimeAsync(1);
            expect(state).toBe('failed');
            expect(gate.state()).toBe('failed');
        });

        it('still tells a refusal from a stall inside the limit', async () => {
            const gate = new AudioUnlockGate(
                () => Promise.reject(Object.assign(new Error('gesture'), { name: 'NotAllowedError' })),
                5000,
            );
            const state = gate.attemptPlayback();
            await vi.advanceTimersByTimeAsync(0);
            await expect(state).resolves.toBe('blocked');
        });

        it('is playing when the start lands inside the limit', async () => {
            let start: () => void = () => {};
            const gate = new AudioUnlockGate(() => new Promise<void>(resolve => (start = resolve)), 5000);
            const state = gate.attemptPlayback();
            await vi.advanceTimersByTimeAsync(3000);
            start();
            await expect(state).resolves.toBe('playing');
        });
    });
});

describe('OneShot', () => {
    it('runs once however many ways the intro ends at the same moment', () => {
        const reasons: string[] = [];
        const finish = new OneShot<string>(reason => reasons.push(reason));

        expect(finish.fire('skip')).toBe(true);
        expect(finish.fire('ended')).toBe(false);
        expect(finish.fire('error')).toBe(false);

        expect(reasons).toEqual(['skip']);
        expect(finish.fired).toBe(true);
    });
});

describe('shouldShowTitle', () => {
    it('shows the title on an ordinary load', () => {
        expect(shouldShowTitle('')).toBe(true);
        expect(shouldShowTitle('?lang=es')).toBe(true);
    });

    it('?debug alone must NOT skip it — a capture script needs the hooks here', () => {
        expect(shouldShowTitle('?debug')).toBe(true);
        expect(shouldShowTitle('?debug=1')).toBe(true);
    });

    it('title=0 is the bypass the e2e suite and the probes pass', () => {
        expect(shouldShowTitle('?title=0')).toBe(false);
        expect(shouldShowTitle('?debug=1&title=0')).toBe(false);
        expect(shouldShowTitle('?title=false')).toBe(false);
        expect(shouldShowTitle('?title=OFF')).toBe(false);
        expect(shouldShowTitle('?title=no')).toBe(false);
    });

    it('a bare ?title means the default, which is on', () => {
        expect(shouldShowTitle('?title')).toBe(true);
        expect(shouldShowTitle('?title=')).toBe(true);
        expect(shouldShowTitle('?title=1')).toBe(true);
    });
});

describe('bootDestination', () => {
    it('goes to the intro only when the video is actually rolling', () => {
        expect(bootDestination({ showTitle: true, videoPlaying: true })).toBe('intro');
    });

    it('falls back to the title when there is no video — the normal case today', () => {
        expect(bootDestination({ showTitle: true, videoPlaying: false })).toBe('title');
    });

    it('bypasses both when ?title=0, whatever the video did', () => {
        expect(bootDestination({ showTitle: false, videoPlaying: true })).toBe('menu');
        expect(bootDestination({ showTitle: false, videoPlaying: false })).toBe('menu');
    });
});

describe('playWithGestureGate', () => {
    const LIMIT = 5000;

    afterEach(() => {
        vi.useRealTimers();
    });

    it('continues automatic desktop playback without a gesture', async () => {
        const attempt = vi.fn().mockResolvedValue(undefined);
        await expect(playWithGestureGate({
            unlock: async () => true,
            attempt,
            showPrompt: () => {},
            limitMs: LIMIT,
        })).resolves.toBe('playing');
        expect(attempt).toHaveBeenCalledOnce();
    });

    it('allows a tap while play is pending and ignores its stale failure', async () => {
        let reject: (error: unknown) => void = () => {};
        const pending = new Promise<void>((_, fail) => { reject = fail; });
        const attempt = vi.fn().mockReturnValueOnce(pending).mockResolvedValue(undefined);
        let tap: (() => void) | undefined;
        const result = playWithGestureGate({
            unlock: async () => true,
            attempt,
            showPrompt: retry => { tap = retry; },
            limitMs: LIMIT,
        });
        tap?.();
        reject(new Error('late failure'));
        await expect(result).resolves.toBe('playing');
        tap?.();
        expect(attempt).toHaveBeenCalledTimes(2);
    });

    it('keeps a refused retry available and falls back on a broken file', async () => {
        const attempt = vi.fn().mockRejectedValueOnce({ name: 'SecurityError' })
            .mockRejectedValueOnce({ name: 'NotAllowedError' })
            .mockRejectedValueOnce({ name: 'NotSupportedError' });
        let tap: (() => void) | undefined;
        const result = playWithGestureGate({
            unlock: async () => false,
            attempt,
            showPrompt: retry => { tap = retry; },
            limitMs: LIMIT,
        });
        await Promise.resolve();
        tap?.();
        await Promise.resolve();
        tap?.();
        await expect(result).resolves.toBe('failed');
    });

    describe('a play() that never settles (iPhone audit F6)', () => {
        const stalled = () => new Promise<void>(() => {});

        it('goes on without the sound at the limit when nobody taps', async () => {
            vi.useFakeTimers();
            const attempt = vi.fn(stalled);
            let outcome: string | undefined;
            void playWithGestureGate({
                unlock: async () => true,
                attempt,
                showPrompt: () => {},
                limitMs: LIMIT,
            }).then(state => (outcome = state));

            await vi.advanceTimersByTimeAsync(LIMIT - 1);
            expect(outcome).toBeUndefined();
            await vi.advanceTimersByTimeAsync(1);
            expect(outcome).toBe('failed');
        });

        it('gives a tap\'s retry a limit of its own, and goes on when that one stalls too', async () => {
            vi.useFakeTimers();
            const attempt = vi.fn()
                .mockRejectedValueOnce({ name: 'NotAllowedError' })
                .mockImplementation(stalled);
            let tap: (() => void) | undefined;
            let outcome: string | undefined;
            void playWithGestureGate({
                unlock: async () => false,
                attempt,
                showPrompt: retry => { tap = retry; },
                limitMs: LIMIT,
            }).then(state => (outcome = state));

            // Refused: the prompt waits for the player, however long that takes.
            await vi.advanceTimersByTimeAsync(LIMIT * 3);
            expect(outcome).toBeUndefined();

            tap?.();
            expect(attempt).toHaveBeenCalledTimes(2);
            await vi.advanceTimersByTimeAsync(LIMIT - 1);
            expect(outcome).toBeUndefined();
            await vi.advanceTimersByTimeAsync(1);
            expect(outcome).toBe('failed');
        });

        it('a tap during a stalled attempt supersedes it: the old attempt\'s limit moves nothing', async () => {
            vi.useFakeTimers();
            let start: () => void = () => {};
            const attempt = vi.fn()
                .mockImplementationOnce(stalled)
                .mockImplementationOnce(() => new Promise<void>(resolve => (start = resolve)));
            let tap: (() => void) | undefined;
            let outcome: string | undefined;
            void playWithGestureGate({
                unlock: async () => true,
                attempt,
                showPrompt: retry => { tap = retry; },
                limitMs: LIMIT,
            }).then(state => (outcome = state));

            await vi.advanceTimersByTimeAsync(LIMIT - 1000);
            tap?.();
            // The first attempt's limit passes while the tap's is still running.
            await vi.advanceTimersByTimeAsync(2000);
            expect(outcome).toBeUndefined();
            start();
            await vi.advanceTimersByTimeAsync(0);
            expect(outcome).toBe('playing');
        });
    });
});
