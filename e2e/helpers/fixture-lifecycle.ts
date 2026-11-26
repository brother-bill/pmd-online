/** Cold boots use the same preparation as warm resets before pressing Play. */
export function resetBoot<Page, Options>(
    open: (page: Page) => Promise<void>,
    reset: (page: Page, options: Options) => Promise<void>,
    active: () => boolean,
): (page: Page, options: Options) => Promise<void> {
    return async (page, options) => {
        const check = () => {
            if (!active()) throw new Error('browser unavailable or fixture cancelled');
        };
        check();
        await open(page);
        check();
        await reset(page, options);
        check();
    };
}

/** Browser-neutral ownership; no runner, timers or browser waits live here. */
export interface FixtureOperations<Context, Page, Options> {
    createContext(): Promise<Context>;
    newPage(context: Context): Promise<Page>;
    boot(page: Page, options: Options): Promise<void>;
    reset(page: Page, options: Options): Promise<void>;
    close(context: Context): Promise<void>;
    /** Only synchronous, already-known state belongs in a failure report. */
    state(context?: Context, page?: Page): Record<string, unknown>;
    terminal(cause: unknown): boolean;
    reportRecovery(error: FixtureLifecycleError): void;
}

export class FixtureLifecycleError extends Error {
    constructor(
        phase: string,
        state: Record<string, unknown>,
        override readonly cause: unknown,
        readonly secondary: readonly unknown[] = [],
    ) {
        super(`[fixtures] ${phase}: ${String(cause)}; state=${JSON.stringify(state)}` +
            (secondary.length ? `; secondary=${secondary.map(String).join('; ')}` : ''));
        this.name = 'FixtureLifecycleError';
    }
}

/** Why a pair was thrown away and booted again. */
export type Replacement = 'recycle' | 'recovery';

/**
 * Owns the worker's one context and page, and decides when they are replaced.
 *
 * A test is served in two steps, because they are charged to different
 * clocks (see `fixtures.ts`): `prepare` is the warm reset, on the test's own
 * budget, and never boots; `replace` does the boot `prepare` found due, a
 * recycle or a recovery, inside a fixture with its own timeout.
 */
export class FixtureLifecycle<Context, Page, Options> {
    private owned?: { context: Context; page: Page };
    private served = 0;
    /** Booted and not yet served: the boot already ran the reset a test needs. */
    private fresh = false;
    private due?:
        | { reason: 'recycle'; state: Record<string, unknown> }
        | { reason: 'recovery'; state: Record<string, unknown>; cause: unknown };

    constructor(
        private readonly operations: FixtureOperations<Context, Page, Options>,
        private readonly recycleAfter: number,
    ) {}

    get current(): { context: Context; page: Page } {
        if (!this.owned) throw new Error('[fixtures] no successfully booted page is owned');
        return this.owned;
    }

    private async boot(options: Options): Promise<void> {
        let context: Context | undefined;
        let page: Page | undefined;
        let phase = 'create context';
        try {
            this.checkActive();
            context = await this.operations.createContext();
            phase = 'new page';
            this.checkActive();
            page = await this.operations.newPage(context);
            phase = 'boot';
            this.checkActive();
            await this.operations.boot(page, options);
            this.checkActive();
            // Publish the pair only after boot. Until then this method owns it.
            this.owned = { context, page };
            this.fresh = true;
        } catch (cause) {
            const state = this.operations.state(context, page);
            const secondary: unknown[] = [];
            if (context !== undefined) {
                try { await this.operations.close(context); }
                catch (cleanup) { secondary.push(cleanup); }
            }
            throw new FixtureLifecycleError(phase, state, cause, secondary);
        }
    }

    private checkActive(): void {
        if (this.operations.terminal(undefined)) throw new Error('browser unavailable or fixture cancelled');
    }

    private async close(): Promise<void> {
        if (!this.owned) return;
        // Retain ownership if close fails, so worker teardown can still close it.
        await this.operations.close(this.owned.context);
        this.owned = undefined;
        this.fresh = false;
    }

    /** One warm reset; a failure that recovery can fix is left in `due`. */
    private async warmReset(options: Options): Promise<void> {
        const pair = this.current;
        this.served++;
        try {
            this.checkActive();
            await this.operations.reset(pair.page, options);
        } catch (cause) {
            const state = this.operations.state(pair.context, pair.page);
            if (this.operations.terminal(cause)) throw new FixtureLifecycleError('reset', state, cause);
            this.due = { reason: 'recovery', state, cause };
        }
    }

    /**
     * Ready the page for the next test without booting: a page fresh from a
     * boot is served as it stands, a page that has served `recycleAfter`
     * tests is marked for `replace`, and any other gets a warm reset. A
     * reset that fails, short of cancellation, is marked for `replace` too.
     *
     * `servesFresh: false` is a test that asked for reset options of its
     * own: the boot reset with the worker's, so it is reset again.
     */
    async prepare(options: Options, servesFresh = true): Promise<void> {
        const pair = this.current;
        if (this.due) return;
        if (this.fresh) {
            this.fresh = false;
            this.served = 1;
            if (servesFresh) return;
            this.served = 0;
            await this.warmReset(options);
            return;
        }
        if (this.served >= this.recycleAfter) {
            this.due = { reason: 'recycle', state: this.operations.state(pair.context, pair.page) };
            return;
        }
        await this.warmReset(options);
    }

    /** Do the boot `prepare` marked due, if any, and say which it was. */
    async replace(options: Options): Promise<Replacement | undefined> {
        const due = this.due;
        if (!due) return undefined;
        this.due = undefined;
        const phase = due.reason === 'recycle' ? 'recycle' : 'reset';
        const resetFailure = due.reason === 'recovery' ? { cause: due.cause } : undefined;
        // Replacing must not start browser work after cancellation either.
        if (this.operations.terminal(resetFailure?.cause)) {
            throw new FixtureLifecycleError(phase, due.state, resetFailure ? resetFailure.cause : new Error('browser unavailable'));
        }
        try {
            await this.close();
            await this.boot(options);
        } catch (replacement) {
            throw new FixtureLifecycleError(`${phase} replacement`, due.state,
                resetFailure ? resetFailure.cause : replacement,
                resetFailure ? [replacement] : []);
        }
        // The boot ran this test's reset, so it is the replacement's first.
        this.fresh = false;
        this.served = 1;
        if (resetFailure) {
            this.operations.reportRecovery(new FixtureLifecycleError(`${phase} recovered`, due.state, resetFailure.cause));
        }
        return due.reason;
    }

    /**
     * A reset the test asked for mid-test. It counts toward the recycle, but
     * a recycle due now waits for the next test's `prepare`; a recovery runs
     * here, on the clock of the test that asked.
     */
    async reset(options: Options): Promise<void> {
        this.fresh = false;
        await this.warmReset(options);
        await this.replace(options);
    }

    /** Teardown includes failures in asset probing and in the worker's use. */
    async run(options: Options, use: () => Promise<void>): Promise<void> {
        let failure: { cause: unknown } | undefined;
        try {
            await this.boot(options);
            await use();
        } catch (cause) {
            failure = { cause };
        } finally {
            try { await this.close(); }
            catch (cleanup) {
                const pair = this.owned;
                failure = { cause: new FixtureLifecycleError('teardown', this.operations.state(pair?.context, pair?.page),
                    failure ? failure.cause : cleanup, failure ? [cleanup] : []) };
            }
        }
        if (failure) throw failure.cause;
    }
}
