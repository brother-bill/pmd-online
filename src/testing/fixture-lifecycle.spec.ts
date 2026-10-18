import { ResetDiagnostics } from '../../e2e/helpers/reset-diagnostics';
import { describe, expect, it, vi } from 'vitest';
import { FixtureLifecycle, FixtureLifecycleError, resetBoot } from '../../e2e/helpers/fixture-lifecycle';

function deferred() {
    let resolve!: () => void;
    let reject!: (cause: unknown) => void;
    const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
}

function harness() {
    const calls: string[] = [];
    let next = 0;
    const closed = new Set<number>();
    const operations = {
        createContext: vi.fn(async () => { calls.push('create'); return ++next; }),
        newPage: vi.fn(async (context: number) => { calls.push(`page:${context}`); return `page${context}`; }),
        boot: vi.fn(async (page: string, options: string) => { calls.push(`boot:${page}:${options}`); }),
        reset: vi.fn(async (page: string, options: string) => { calls.push(`reset:${page}:${options}`); }),
        close: vi.fn(async (context: number) => { calls.push(`close:${context}`); closed.add(context); }),
        state: (context?: number, page?: string) => ({ context, page, closed: context ? closed.has(context) : false }),
        terminal: vi.fn((cause: unknown) => cause === 'Test ended'),
        reportRecovery: vi.fn(),
    };
    const lifecycle = new FixtureLifecycle(operations, 12);
    const finish = deferred();
    const ready = deferred();
    const run = lifecycle.run('initial', async () => { ready.resolve(); await finish.promise; });
    /** One test's fixtures, as `fixtures.ts` runs them: `warmGame`, then `game`. */
    const serve = async (options: string) => {
        await lifecycle.prepare(options);
        return lifecycle.replace(options);
    };
    /** The worker's boot, already handed to its first test. */
    const started = async () => {
        await ready.promise;
        expect(await serve('first')).toBeUndefined();
    };
    return { calls, closed, operations, lifecycle, finish, ready, run, serve, started };
}

describe('worker fixture ownership', () => {
    it('serves the worker boot to the first test as it stands, without a second reset', async () => {
        const h = harness();
        await h.ready.promise;
        expect(await h.serve('first')).toBeUndefined();
        expect(h.operations.reset).not.toHaveBeenCalled();
        expect(h.calls).toEqual(['create', 'page:1', 'boot:page1:initial']);
        h.finish.resolve();
        await h.run;
    });

    it("resets a fresh boot again for a test with reset options of its own, and counts it once", async () => {
        const h = harness();
        await h.ready.promise;
        await h.lifecycle.prepare('own', false);
        expect(await h.lifecycle.replace('own')).toBeUndefined();
        expect(h.calls).toEqual(['create', 'page:1', 'boot:page1:initial', 'reset:page1:own']);
        // Still one boot's worth of tests: eleven more before the recycle.
        for (let i = 0; i < 11; i++) expect(await h.serve('warm')).toBeUndefined();
        expect(await h.serve('recycle')).toBe('recycle');
        h.finish.resolve();
        await h.run;
    });

    it('recycles after twelve served tests, in replace and never in prepare', async () => {
        const h = harness();
        await h.started();
        const original = h.lifecycle.current;
        // The boot served test one; eleven warm resets serve the rest of twelve.
        for (let i = 0; i < 11; i++) expect(await h.serve('warm')).toBeUndefined();
        expect(h.lifecycle.current).toBe(original);
        expect(h.operations.reset).toHaveBeenCalledTimes(11);
        expect(h.operations.createContext).toHaveBeenCalledTimes(1);
        // Test thirteen: the warm step finds the recycle due and leaves it.
        await h.lifecycle.prepare('recycle');
        expect(h.operations.reset).toHaveBeenCalledTimes(11);
        expect(h.operations.close).not.toHaveBeenCalled();
        expect(h.lifecycle.current).toBe(original);
        expect(await h.lifecycle.replace('recycle')).toBe('recycle');
        expect(h.lifecycle.current).toEqual({ context: 2, page: 'page2' });
        expect(h.calls.slice(-4)).toEqual(['close:1', 'create', 'page:2', 'boot:page2:recycle']);
        expect(h.operations.reportRecovery).not.toHaveBeenCalled();
        // Replacement serves the recycling test, leaving eleven warm resets.
        for (let i = 0; i < 11; i++) expect(await h.serve('warm')).toBeUndefined();
        expect(h.operations.createContext).toHaveBeenCalledTimes(2);
        expect(await h.serve('recycle')).toBe('recycle');
        expect(h.lifecycle.current.context).toBe(3);
        h.finish.resolve();
        await h.run;
        expect([...h.closed]).toEqual([1, 2, 3]);
        expect(() => h.lifecycle.current).toThrow('no successfully booted page');
    });

    it('leaves a failed warm reset to replace, which recovers it and restarts the count', async () => {
        const h = harness();
        await h.started();
        const original = h.lifecycle.current;
        const cause = new Error('reset scene did not settle');
        h.operations.reset.mockRejectedValueOnce(cause);
        // On the test's clock: the reset fails, and nothing boots.
        await h.lifecycle.prepare('second');
        expect(h.lifecycle.current).toBe(original);
        expect(h.operations.createContext).toHaveBeenCalledTimes(1);
        expect(h.operations.close).not.toHaveBeenCalled();
        expect(h.operations.reportRecovery).not.toHaveBeenCalled();
        // On the boot's clock.
        expect(await h.lifecycle.replace('second')).toBe('recovery');
        expect(h.calls.slice(-4)).toEqual(['close:1', 'create', 'page:2', 'boot:page2:second']);
        expect(h.operations.reportRecovery).toHaveBeenCalledTimes(1);
        const report = h.operations.reportRecovery.mock.calls[0][0] as FixtureLifecycleError;
        expect(report.cause).toBe(cause);
        expect(report.message).toContain('reset recovered');
        expect(report.message).toContain('page1');
        // The recovery boot served that test; a recycle follows eleven more.
        for (let i = 0; i < 11; i++) expect(await h.serve('warm')).toBeUndefined();
        expect(await h.serve('recycle')).toBe('recycle');
        expect(h.operations.createContext).toHaveBeenCalledTimes(3);
        h.finish.resolve();
        await h.run;
    });

    it('awaits reset before replacing, and publishes both resources only after boot', async () => {
        const h = harness();
        await h.started();
        const original = h.lifecycle.current;
        const reset = deferred();
        const boot = deferred();
        const bootStarted = deferred();
        h.operations.reset.mockImplementationOnce(() => reset.promise);
        h.operations.boot.mockImplementationOnce(async () => { bootStarted.resolve(); await boot.promise; });
        const replacement = h.serve('second');
        expect(h.lifecycle.current).toBe(original);
        expect(h.operations.close).not.toHaveBeenCalled();
        const cause = new Error('reset scene did not settle');
        reset.reject(cause);
        await bootStarted.promise;
        expect(h.closed.has(1)).toBe(true);
        expect(() => h.lifecycle.current).toThrow('no successfully booted page');
        expect(h.closed.has(2)).toBe(false);
        boot.resolve();
        expect(await replacement).toBe('recovery');
        expect(h.lifecycle.current).toEqual({ context: 2, page: 'page2' });
        expect(h.operations.boot).toHaveBeenLastCalledWith('page2', 'second');
        expect(h.operations.reportRecovery.mock.calls[0][0].cause).toBe(cause);
        h.finish.resolve();
        await h.run;
        expect(h.calls.at(-1)).toBe('close:2');
    });

    for (const stage of ['createContext', 'newPage', 'boot'] as const) {
        it(`preserves reset failure when replacement ${stage} fails and closes partial resources`, async () => {
            const h = harness();
            await h.started();
            const cause = new Error('initial reset failed');
            const secondary = new Error(`${stage} failed`);
            h.operations.reset.mockRejectedValueOnce(cause);
            h.operations[stage].mockRejectedValueOnce(secondary);
            const result = await h.serve('replacement').catch((error: unknown) => error);
            expect(result).toBeInstanceOf(FixtureLifecycleError);
            const error = result as FixtureLifecycleError;
            expect(error.cause).toBe(cause);
            expect(error.message).toContain('reset replacement');
            expect(error.message).toContain('page1');
            expect((error.secondary[0] as FixtureLifecycleError).cause).toBe(secondary);
            expect(h.calls).toEqual([
                'create', 'page:1', 'boot:page1:initial', 'close:1',
                ...(stage === 'createContext' ? [] : ['create']),
                ...(stage === 'boot' ? ['page:2'] : []),
                ...(stage === 'createContext' ? [] : ['close:2']),
            ]);
            expect(() => h.lifecycle.current).toThrow('no successfully booted page');
            expect(h.operations.reportRecovery).not.toHaveBeenCalled();
            h.finish.resolve();
            await h.run;
        });
    }

    it('awaits partial replacement cleanup and retains both boot and cleanup failures under the reset cause', async () => {
        const h = harness();
        await h.started();
        const resetCause = new Error('reset cause');
        const bootCause = new Error('boot cause');
        const cleanupCause = new Error('cleanup cause');
        const cleanup = deferred();
        const cleanupStarted = deferred();
        h.operations.reset.mockRejectedValueOnce(resetCause);
        h.operations.boot.mockRejectedValueOnce(bootCause);
        h.operations.close.mockImplementationOnce(async context => { h.closed.add(context); });
        h.operations.close.mockImplementationOnce(async () => { cleanupStarted.resolve(); await cleanup.promise; });
        let settled = false;
        const result = h.serve('replacement').catch((error: unknown) => { settled = true; return error; });
        await cleanupStarted.promise;
        expect(settled).toBe(false);
        expect(() => h.lifecycle.current).toThrow('no successfully booted page');
        cleanup.reject(cleanupCause);
        const error = await result as FixtureLifecycleError;
        expect(error.cause).toBe(resetCause);
        const replacement = error.secondary[0] as FixtureLifecycleError;
        expect(replacement.cause).toBe(bootCause);
        expect(replacement.secondary).toEqual([cleanupCause]);
        expect(error.message).toContain('cleanup cause');
        h.finish.resolve();
        await h.run;
    });

    it('retains old ownership on failed close and tears it down after use rejects', async () => {
        const h = harness();
        // Attach before rejecting use, so no unhandled rejection escapes the test.
        const result = h.run.catch((error: unknown) => error);
        await h.started();
        const original = h.lifecycle.current;
        const resetCause = new Error('reset failed');
        const closeCause = new Error('close failed');
        h.operations.reset.mockRejectedValueOnce(resetCause);
        h.operations.close.mockRejectedValueOnce(closeCause);
        const replacement = await h.serve('replacement').catch((error: unknown) => error) as FixtureLifecycleError;
        expect(replacement.cause).toBe(resetCause);
        expect(replacement.secondary).toEqual([closeCause]);
        expect(h.lifecycle.current).toBe(original);
        expect(h.operations.createContext).toHaveBeenCalledTimes(1);
        h.finish.reject(replacement);
        expect(await result).toBe(replacement);
        expect(h.operations.close).toHaveBeenCalledTimes(2);
        expect(h.closed.has(1)).toBe(true);
    });

    it('closes initial partial boots without calling use', async () => {
        const h = harness();
        // Initial creation is deferred through its first await.
        h.operations.newPage.mockRejectedValueOnce(new Error('initial page failed'));
        const result = await h.run.catch((error: unknown) => error) as FixtureLifecycleError;
        expect(result.cause).toEqual(new Error('initial page failed'));
        expect(h.calls).toEqual(['create', 'close:1']);
        expect(() => h.lifecycle.current).toThrow('no successfully booted page');
    });

    it('keeps use rejection as the cause if teardown also fails', async () => {
        const h = harness();
        const result = h.run.catch((error: unknown) => error);
        await h.ready.promise;
        const cause = new Error('use failed');
        const cleanup = new Error('teardown failed');
        h.operations.close.mockRejectedValueOnce(cleanup);
        h.finish.reject(cause);
        const error = await result as FixtureLifecycleError;
        expect(error.cause).toBe(cause);
        expect(error.secondary).toEqual([cleanup]);
        expect(error.message).toContain('teardown');
    });

    it('awaits context and page creation without exposing partial ownership', async () => {
        const h = harness();
        await h.started();
        const context = deferred();
        const page = deferred();
        const contextStarted = deferred();
        const pageStarted = deferred();
        h.operations.reset.mockRejectedValueOnce(new Error('unusable page'));
        h.operations.createContext.mockImplementationOnce(async () => {
            contextStarted.resolve();
            await context.promise;
            return 2;
        });
        h.operations.newPage.mockImplementationOnce(async () => {
            pageStarted.resolve();
            await page.promise;
            return 'page2';
        });
        const replacement = h.serve('replacement');
        await contextStarted.promise;
        expect(() => h.lifecycle.current).toThrow('no successfully booted page');
        expect(h.operations.newPage).toHaveBeenCalledTimes(1);
        context.resolve();
        await pageStarted.promise;
        expect(() => h.lifecycle.current).toThrow('no successfully booted page');
        expect(h.operations.boot).toHaveBeenCalledTimes(1);
        page.resolve();
        await replacement;
        expect(h.lifecycle.current).toEqual({ context: 2, page: 'page2' });
        h.finish.resolve();
        await h.run;
        expect([...h.closed]).toEqual([1, 2]);
    });

    it('stops replacement when browser cancellation arrives during context creation', async () => {
        const h = harness();
        await h.started();
        const cause = new Error('reset failure before browser cancellation');
        h.operations.reset.mockRejectedValueOnce(cause);
        h.operations.createContext.mockImplementationOnce(async () => {
            h.operations.terminal.mockReturnValue(true);
            return 2;
        });
        await expect(h.serve('replacement')).rejects.toMatchObject({ cause });
        expect(h.operations.newPage).toHaveBeenCalledTimes(1);
        expect(h.operations.boot).toHaveBeenCalledTimes(1);
        expect([...h.closed]).toEqual([1, 2]);
        h.finish.resolve();
        await h.run;
    });

    it('refuses scheduled recycling after the browser is cancelled', async () => {
        const h = harness();
        await h.started();
        for (let i = 0; i < 11; i++) await h.serve('warm');
        h.operations.terminal.mockReturnValue(true);
        await expect(h.serve('recycle')).rejects.toThrow('recycle');
        expect(h.operations.createContext).toHaveBeenCalledTimes(1);
        expect(h.operations.close).not.toHaveBeenCalled();
        h.finish.resolve();
        await h.run;
    });

    it('boots nothing for a recovery when the test is cancelled between prepare and replace', async () => {
        const h = harness();
        await h.started();
        const cause = new Error('reset failed');
        h.operations.reset.mockRejectedValueOnce(cause);
        await h.lifecycle.prepare('replacement');
        // The test timed out, or the browser went, before `game` ran.
        h.operations.terminal.mockReturnValue(true);
        await expect(h.lifecycle.replace('replacement')).rejects.toMatchObject({ cause });
        expect(h.operations.createContext).toHaveBeenCalledTimes(1);
        expect(h.operations.close).not.toHaveBeenCalled();
        expect(h.operations.reportRecovery).not.toHaveBeenCalled();
        expect(h.lifecycle.current.context).toBe(1);
        h.finish.resolve();
        await h.run;
    });

    it('does not attempt recovery after terminal test cancellation', async () => {
        const h = harness();
        await h.started();
        h.operations.reset.mockRejectedValueOnce('Test ended');
        await expect(h.lifecycle.prepare('cancelled')).rejects.toMatchObject({ cause: 'Test ended' });
        // Nothing was left due, so `game` would boot nothing either.
        expect(await h.lifecycle.replace('cancelled')).toBeUndefined();
        expect(h.operations.createContext).toHaveBeenCalledTimes(1);
        expect(h.operations.close).not.toHaveBeenCalled();
        expect(h.lifecycle.current.context).toBe(1);
        h.finish.resolve();
        await h.run;
        expect(h.calls.at(-1)).toBe('close:1');
    });

    it('recovers a mid-test reset on the spot, but leaves a recycle due to the next test', async () => {
        const h = harness();
        await h.started();
        for (let i = 0; i < 11; i++) await h.serve('warm');
        // Twelve served: a reset the twelfth test asks for is still warm.
        await h.lifecycle.reset('mid');
        expect(h.calls.at(-1)).toBe('reset:page1:mid');
        expect(h.operations.createContext).toHaveBeenCalledTimes(1);
        expect(await h.serve('next')).toBe('recycle');
        // …and a mid-test reset that fails is recovered inside that call.
        const cause = new Error('mid-test reset failed');
        h.operations.reset.mockRejectedValueOnce(cause);
        await h.lifecycle.reset('again');
        expect(h.lifecycle.current).toEqual({ context: 3, page: 'page3' });
        expect(h.calls.slice(-4)).toEqual(['close:2', 'create', 'page:3', 'boot:page3:again']);
        expect(h.operations.reportRecovery.mock.calls[0][0].cause).toBe(cause);
        h.finish.resolve();
        await h.run;
    });
});


describe('fixture cold-boot reset adapter', () => {
    it('opens before applying the exact requested reset options', async () => {
        const calls: string[] = [];
        const open = deferred();
        const options = { starter: { nature: 'Quiet', species: 'Articuno' }, beats: ['custom'], control: false, rebuild: true };
        const reset = vi.fn(async (_page: string, _options: typeof options) => { calls.push('reset'); });
        const boot = resetBoot(async () => { calls.push('open'); await open.promise; }, reset, () => true);
        const result = boot('page', options);
        expect(reset).not.toHaveBeenCalled();
        open.resolve();
        await result;
        expect(calls).toEqual(['open', 'reset']);
        expect(reset).toHaveBeenCalledWith('page', options);
        expect(reset.mock.calls[0][1]).toBe(options);
    });

    it('does not reset after cancellation during open, and ownership closes the unpublished context', async () => {
        let active = true;
        const reset = vi.fn(async () => {});
        const close = vi.fn(async () => {});
        const lifecycle = new FixtureLifecycle({
            createContext: async () => 'context', newPage: async () => 'page',
            boot: resetBoot(async () => { active = false; }, reset, () => active),
            reset, close, state: () => ({}), terminal: () => !active, reportRecovery: vi.fn(),
        }, 12);
        await expect(lifecycle.run({}, async () => {})).rejects.toThrow('fixture cancelled');
        expect(reset).not.toHaveBeenCalled();
        expect(close).toHaveBeenCalledWith('context');
        expect(() => lifecycle.current).toThrow('no successfully booted page');
    });
});


it('retains final ownership through page closure, original boot failure and secondary cleanup failure without a page read', async () => {
    const retained = new ResetDiagnostics();
    const original = new Error('cold worker boot failed');
    const cleanup = new Error('context close failed');
    const lifecycle = new FixtureLifecycle({
        createContext: async () => 'context', newPage: async () => 'page',
        boot: async () => {
            for (let i = 0; i < 200; i++) retained.receive('[resetLifecycle] ' + JSON.stringify({ sequence: i, owners: [{ player: { phase: 'manifest wait' } }] }));
            retained.receive('[resetLifecycle] ' + JSON.stringify({ sequence: 200, owners: [{ player: { phase: 'variant wait' }, loader: { inflight: ['actual-manifest-key'] } }] }));
            throw original;
        },
        reset: async () => {},
        close: async () => { retained.pageClosed(); throw cleanup; },
        state: () => ({ evidence: retained.snapshot() }),
        terminal: () => false, reportRecovery: () => {},
    }, 12);
    const error = await lifecycle.run({}, async () => {}).catch(cause => cause as FixtureLifecycleError);
    expect(error).toBeInstanceOf(FixtureLifecycleError);
    if (!(error instanceof FixtureLifecycleError)) throw new Error('expected retained boot failure');
    expect(error.cause).toBe(original);
    expect(error.secondary).toEqual([cleanup]);
    expect(error.message).toContain('actual-manifest-key');
    expect(retained.snapshot()).toHaveLength(64);
    expect(retained.snapshot().at(-1)).toMatchObject({ pageClosed: true, discarded: 137 });
    expect(JSON.parse(retained.snapshot().at(-1)!.message).owners[0].player.phase).toBe('variant wait');
});
