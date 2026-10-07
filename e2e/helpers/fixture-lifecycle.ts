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
        readonly cause: unknown,
        readonly secondary: readonly unknown[] = [],
    ) {
        super(`[fixtures] ${phase}: ${String(cause)}; state=${JSON.stringify(state)}` +
            (secondary.length ? `; secondary=${secondary.map(String).join('; ')}` : ''));
        this.name = 'FixtureLifecycleError';
    }
}

export class FixtureLifecycle<Context, Page, Options> {
    private owned?: { context: Context; page: Page };
    private served = 0;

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
    }

    async reset(options: Options): Promise<void> {
        const pair = this.current;
        const phase = this.served < this.recycleAfter ? 'reset' : 'recycle';
        let resetFailure: { cause: unknown } | undefined;
        if (phase === 'reset') {
            this.served++;
            try {
                this.checkActive();
                await this.operations.reset(pair.page, options);
                return;
            } catch (cause) {
                if (this.operations.terminal(cause)) {
                    throw new FixtureLifecycleError(phase, this.operations.state(pair.context, pair.page), cause);
                }
                resetFailure = { cause };
            }
        }
        const state = this.operations.state(pair.context, pair.page);
        // Recycling must not start browser work after cancellation either.
        if (this.operations.terminal(resetFailure?.cause)) {
            throw new FixtureLifecycleError(phase, state, resetFailure?.cause ?? new Error('browser unavailable'));
        }
        try {
            await this.close();
            await this.boot(options);
            this.served = 1;
        } catch (replacement) {
            throw new FixtureLifecycleError(`${phase} replacement`, state,
                resetFailure ? resetFailure.cause : replacement,
                resetFailure ? [replacement] : []);
        }
        if (resetFailure) {
            this.operations.reportRecovery(new FixtureLifecycleError(`${phase} recovered`, state, resetFailure.cause));
        }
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
