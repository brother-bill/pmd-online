import { EventEmitter } from 'node:events';

/**
 * A forks pool whose worker is replaced once its heap passes a mark, for
 * `vitest.config.ts` and `vitest.dir.config.ts`.
 *
 * Why (ticket #3768, 2026-11-09). The builder runs vitest with
 * `isolate: false`, so a worker keeps every module it has loaded and its heap
 * only grows. The bump gate runs the suite in ONE worker: one worker
 * under `isolate: false` gets every file in a single request, and vitest's
 * own `vmMemoryLimit` recycling exists only for the `vm*` pools. Past
 * ~2 GB each full GC took 1.2-1.7 s on a loaded box, and a ~50 ms test that
 * drew one or two of them crossed the 5 s timeout (gate run 42545035233:
 * `phaser-mock-is-shared` at 5598 ms and the dojo short-screen render at
 * 5454 ms). #1361 fixed those two tests; this fixes the cause.
 *
 * How. The pool's worker stands in front of a real one (vitest's own
 * `ForksPoolWorker`, made by `createInner`). It splits a request for many
 * files into one request per file, which is what vitest sends a worker
 * anyway when there are two or more of them. It also asks the worker to
 * report its `heapUsed` after each file (vitest's `reportMemory`). When a
 * file finishes above `heapLimitBytes`, the worker is retired before the next
 * file: it gets vitest's own `stop` message (so its environment and setup
 * files tear down), then it is killed. A new one is started with the same
 * `start` message and runs on from the next file. Vitest sees one worker
 * throughout, and the next file starts on an empty heap.
 *
 * What a retirement costs: a new process, the jsdom environment and the setup
 * files again, and the next files' imports cold. Four of them cost less than
 * the full GCs they spare (the table at `WORKER_HEAP_LIMIT_BYTES`). What it
 * does not change: files still share a worker, as they do today, so a spec
 * that leans on a module singleton's state from another file
 * (`src/testing/worker-state.setup.ts`, "Specs share module singletons") is
 * exactly as wrong as before, and the order probe
 * (`vitest-order-probe.config.ts`) still replaces this config entirely.
 */

/** The pool's name, as vitest reports it; anything but a built-in pool's. */
export const RECYCLING_POOL_NAME = 'recycling-forks';

const MiB = 1024 ** 2;

/**
 * The heap a worker may finish a file at before it is retired: 1.5 GiB.
 *
 * Measured 2026-11-09 the way the gate runs (`scripts/measure-unit-gate.mjs`:
 * 1369 files, one worker, a 6 GiB heap, three CPU hogs on the development box's
 * 4-CPU, 8 GiB cgroup):
 *
 *   mark                 none        2 GiB      1.5 GiB
 *   workers retired      -           2          4
 *   wall time            453 s       383 s      383 s
 *   vitest duration      386 s       307 s      307 s
 *   tests, summed        273 s       224 s      227 s
 *   peak heapUsed        3.78 GiB    2.07 GiB   1.55 GiB
 *   worker peak PSS      4.22 GiB    2.53 GiB   1.78 GiB
 *   tests over 1 s       20          11         11
 *
 * Without the pool the heap's floor climbed all run (~1 GiB at file 140,
 * ~2.5 at 550, ~3.7 by the end), and the slowest test took 2.9 s on a box
 * twice as fast as the gate's runner. Both marks buy the same time; 1.5 GiB
 * keeps the heap below the ~2 GB where each full GC took 1.2-1.7 s.
 *
 * `VITEST_RECYCLE_HEAP_MB=<n>` sets it by hand (`0`: never retire a worker,
 * which leaves the pool only splitting requests into files).
 */
export const WORKER_HEAP_LIMIT_BYTES = 1536 * MiB;

/** `WORKER_HEAP_LIMIT_BYTES`, or what `VITEST_RECYCLE_HEAP_MB` says. */
export function workerHeapLimitBytes(text: string | undefined = process.env['VITEST_RECYCLE_HEAP_MB']): number {
    if (text === undefined || !/^\s*\d+\s*$/.test(text)) return WORKER_HEAP_LIMIT_BYTES;
    const mb = Number(text);
    return mb === 0 ? Infinity : mb * MiB;
}

/** The part of vitest's `PoolWorker` this pool drives an inner worker through. */
export interface InnerWorker {
    on(event: string, callback: (arg: unknown) => void): void;
    off(event: string, callback: (arg: unknown) => void): void;
    send(message: unknown): void;
    start(): Promise<void>;
    stop(): Promise<void>;
}

export interface RecyclingOptions<O> {
    /** Retire the worker before the next file once a file finishes with `heapUsed` at or above this. */
    heapLimitBytes: number;
    /** One real worker; vitest's own `ForksPoolWorker` in the configs. */
    createInner: (options: O) => InnerWorker;
    /** Where the one line per retirement goes (stderr by default). */
    log?: (line: string) => void;
}

/** A pool for vitest's `test.pool`: `{ name, createPoolWorker }`. */
export function recyclingForks<O>(settings: RecyclingOptions<O>) {
    return {
        name: RECYCLING_POOL_NAME,
        createPoolWorker: (options: O) =>
            new RecyclingWorker({
                heapLimitBytes: settings.heapLimitBytes,
                createInner: () => settings.createInner(options),
                log: settings.log ?? (line => console.error(line)),
            }),
    };
}

interface WorkerMessage {
    type?: string;
    error?: unknown;
    usedMemory?: number;
    context?: { files?: unknown[]; invalidates?: unknown };
    __vitest_worker_request__?: boolean;
    __vitest_worker_response__?: boolean;
}

function asMessage(value: unknown): WorkerMessage | null {
    return typeof value === 'object' && value !== null ? (value as WorkerMessage) : null;
}

/** `1.5 GiB`: one decimal, for the printed line. */
function gib(bytes: number): string {
    return `${Math.round((bytes / 1024 ** 3) * 10) / 10} GiB`;
}

export class RecyclingWorker {
    readonly name = RECYCLING_POOL_NAME;
    /** Makes vitest's worker runtime put `heapUsed` on every `testfileFinished`. */
    readonly reportMemory = true;
    /** As `ForksPoolWorker`: the main process may cache file reads for it. */
    readonly cacheFs = true;

    private readonly events = new EventEmitter();
    private readonly heapLimitBytes: number;
    private readonly createInner: () => InnerWorker;
    private readonly log: (line: string) => void;

    private inner: InnerWorker | null = null;
    /** The worker being retired: its `exit` is expected and not forwarded. */
    private retiring: InnerWorker | null = null;
    private startMessage: WorkerMessage | null = null;
    /** One request per file, still to send. */
    private queue: WorkerMessage[] = [];
    /** The request vitest sent, while its files run one at a time. */
    private batch: { remaining: number; error: unknown } | null = null;
    private filesOnInner = 0;
    private lastHeap = 0;
    private recycleDue = false;
    /** Set while a worker is being replaced; anything sent meanwhile waits for it. */
    private recycling: Promise<void> | null = null;
    /** A control reply (`started`, `stopped`) the replacement is waiting for. */
    private awaiting: { type: string; resolve: (message: WorkerMessage) => void } | null = null;

    constructor(options: { heapLimitBytes: number; createInner: () => InnerWorker; log: (line: string) => void }) {
        this.heapLimitBytes = options.heapLimitBytes;
        this.createInner = options.createInner;
        this.log = options.log;
    }

    on(event: string, callback: (arg: unknown) => void): void {
        this.events.on(event, callback);
    }

    off(event: string, callback: (arg: unknown) => void): void {
        this.events.off(event, callback);
    }

    deserialize(data: unknown): unknown {
        return data;
    }

    async start(): Promise<void> {
        if (this.inner) return;
        this.inner = await this.startInner();
    }

    async stop(): Promise<void> {
        this.queue = [];
        await this.recycling;
        const inner = this.inner;
        this.inner = null;
        this.retiring = inner;
        await inner?.stop();
        this.retiring = null;
    }

    send(raw: unknown): void {
        const message = asMessage(raw);
        if (message?.__vitest_worker_request__ && message.type === 'start') {
            this.startMessage = message;
        } else if (
            message?.__vitest_worker_request__ &&
            (message.type === 'run' || message.type === 'collect') &&
            Array.isArray(message.context?.files)
        ) {
            this.enqueue(message);
            return;
        } else if (message?.__vitest_worker_request__ && message.type === 'stop') {
            this.queue = [];
        }
        this.forward(raw);
    }

    /** Splits a request into one per file; only the first carries `invalidates`. */
    private enqueue(message: WorkerMessage): void {
        const files = message.context!.files!;
        this.batch = { remaining: files.length, error: undefined };
        this.queue.push(
            ...files.map((file, i) => ({
                ...message,
                context: { ...message.context, files: [file], ...(i > 0 ? { invalidates: undefined } : {}) },
            })),
        );
        if (files.length === 0) this.finishBatch({ type: message.type });
        else this.sendNext();
    }

    private sendNext(): void {
        const request = this.queue.shift();
        if (!request) return;
        if (!this.recycleDue) {
            this.forward(request);
            return;
        }
        this.recycleDue = false;
        this.recycling = this.recycle().then(
            () => {
                this.recycling = null;
                this.inner!.send(request);
            },
            (error: unknown) => {
                this.recycling = null;
                this.events.emit('error', error instanceof Error ? error : new Error(String(error)));
            },
        );
    }

    /**
     * To the worker there is; between one being killed and the next started,
     * after the next has started. A retiring worker is still `inner` until it
     * has stopped, so an answer to anything it asks during its teardown goes
     * back to it.
     */
    private forward(message: unknown): void {
        if (this.inner) this.inner.send(message);
        else if (this.recycling) void this.recycling.then(() => this.inner?.send(message));
    }

    private async recycle(): Promise<void> {
        const old = this.inner!;
        this.retiring = old;
        const stopped = this.awaitReply('stopped');
        old.send({ __vitest_worker_request__: true, type: 'stop' });
        const { error } = await stopped;
        this.inner = null;
        await old.stop();
        this.retiring = null;
        this.log(
            `[recycling-forks] worker retired after ${this.filesOnInner} file(s) at ${gib(this.lastHeap)} heap ` +
                `(limit ${gib(this.heapLimitBytes)}); starting a fresh one`,
        );
        if (error) this.log(`[recycling-forks] the retired worker's teardown failed: ${JSON.stringify(error)}`);
        this.filesOnInner = 0;
        this.inner = await this.startInner();
        const started = this.awaitReply('started');
        this.inner.send(this.startMessage);
        const reply = await started;
        if (reply.error) throw reply.error;
    }

    private async startInner(): Promise<InnerWorker> {
        const inner = this.createInner();
        await inner.start();
        inner.on('message', raw => this.onInnerMessage(raw));
        inner.on('error', error => {
            if (inner !== this.retiring) this.events.emit('error', error);
        });
        inner.on('exit', code => {
            if (inner !== this.retiring) this.events.emit('exit', code);
        });
        return inner;
    }

    private awaitReply(type: string): Promise<WorkerMessage> {
        return new Promise(resolve => {
            this.awaiting = { type, resolve };
        });
    }

    private onInnerMessage(raw: unknown): void {
        const message = asMessage(raw);
        const awaiting = this.awaiting;
        if (awaiting && message?.__vitest_worker_response__ && message.type === awaiting.type) {
            this.awaiting = null;
            awaiting.resolve(message);
            return;
        }
        if (message?.__vitest_worker_response__ && message.type === 'testfileFinished' && this.batch) {
            this.onFileFinished(message);
            return;
        }
        this.events.emit('message', raw);
    }

    private onFileFinished(message: WorkerMessage): void {
        const batch = this.batch!;
        batch.remaining--;
        batch.error ??= message.error;
        this.filesOnInner++;
        if (typeof message.usedMemory === 'number' && message.usedMemory >= this.heapLimitBytes) {
            this.lastHeap = message.usedMemory;
            this.recycleDue = true;
        }
        if (batch.remaining > 0) this.sendNext();
        else this.finishBatch(message);
    }

    private finishBatch(last: WorkerMessage): void {
        const error = this.batch?.error;
        this.batch = null;
        this.events.emit('message', {
            ...last,
            __vitest_worker_response__: true,
            type: 'testfileFinished',
            error,
        });
    }
}
