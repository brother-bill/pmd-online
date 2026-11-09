import { EventEmitter } from 'node:events';
import {
    type InnerWorker,
    recyclingForks,
    RecyclingWorker,
    WORKER_HEAP_LIMIT_BYTES,
    workerHeapLimitBytes,
} from '../../vitest-recycling-pool';

/**
 * The unit suite's recycling pool (`vitest-recycling-pool.ts`), against fake
 * inner workers that record what they were sent and answer as vitest's
 * worker runtime does.
 */

const GiB = 1024 ** 3;

class FakeInner implements InnerWorker {
    readonly sent: Record<string, unknown>[] = [];
    readonly events = new EventEmitter();
    started = false;
    stopped = false;

    on(event: string, callback: (arg: unknown) => void): void {
        this.events.on(event, callback);
    }
    off(event: string, callback: (arg: unknown) => void): void {
        this.events.off(event, callback);
    }
    send(message: unknown): void {
        this.sent.push(message as Record<string, unknown>);
    }
    async start(): Promise<void> {
        this.started = true;
    }
    async stop(): Promise<void> {
        this.stopped = true;
        this.events.emit('exit', null);
    }

    reply(message: Record<string, unknown>): void {
        this.events.emit('message', { __vitest_worker_response__: true, ...message });
    }
    finishFile(usedMemory: number, error?: unknown): void {
        this.reply({ type: 'testfileFinished', usedMemory, error });
    }
    get types(): unknown[] {
        return this.sent.map(m => m['type']);
    }
    get runFiles(): unknown[] {
        return this.sent
            .filter(m => m['type'] === 'run')
            .map(m => (m['context'] as { files: unknown[] }).files);
    }
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

const START = { __vitest_worker_request__: true, type: 'start', poolId: 1, workerId: 1, context: { pool: 'recycling-forks' } };
const run = (files: string[], invalidates?: string[]) => ({
    __vitest_worker_request__: true,
    type: 'run',
    context: { files: files.map(filepath => ({ filepath })), invalidates, workerId: 1 },
});

function setup(heapLimitBytes = 2 * GiB) {
    const inners: FakeInner[] = [];
    const lines: string[] = [];
    const worker = new RecyclingWorker({
        heapLimitBytes,
        createInner: () => {
            const inner = new FakeInner();
            inners.push(inner);
            return inner;
        },
        log: line => lines.push(line),
    });
    const messages: Record<string, unknown>[] = [];
    const exits: unknown[] = [];
    worker.on('message', m => messages.push(m as Record<string, unknown>));
    worker.on('exit', code => exits.push(code));
    return { worker, inners, lines, messages, exits };
}

async function started(heapLimitBytes?: number) {
    const s = setup(heapLimitBytes);
    await s.worker.start();
    s.worker.send(START);
    return s;
}

describe('recycling forks pool', () => {
    it('retires at 1.5 GiB unless VITEST_RECYCLE_HEAP_MB says otherwise, and 0 never retires', () => {
        expect(WORKER_HEAP_LIMIT_BYTES).toBe(1.5 * GiB);
        expect(workerHeapLimitBytes(undefined)).toBe(1.5 * GiB);
        expect(workerHeapLimitBytes('2048')).toBe(2 * GiB);
        expect(workerHeapLimitBytes('0')).toBe(Infinity);
        expect(workerHeapLimitBytes('lots')).toBe(1.5 * GiB);
    });

    it('is a vitest pool: a name no built-in pool has, and a worker that asks for heap reports', () => {
        const pool = recyclingForks({ heapLimitBytes: GiB, createInner: () => new FakeInner() });
        expect(pool.name).toBe('recycling-forks');
        const worker = pool.createPoolWorker({});
        expect(worker.name).toBe('recycling-forks');
        expect(worker.reportMemory).toBe(true);
    });

    it('runs a request for many files one file at a time and answers it once, after the last', async () => {
        const { worker, inners, messages } = await started();
        worker.send(run(['a', 'b', 'c']));
        const [inner] = inners;
        expect(inner!.runFiles).toEqual([[{ filepath: 'a' }]]);

        inner!.finishFile(GiB);
        inner!.finishFile(GiB);
        expect(inner!.runFiles).toEqual([[{ filepath: 'a' }], [{ filepath: 'b' }], [{ filepath: 'c' }]]);
        expect(messages).toEqual([]);

        inner!.finishFile(GiB);
        expect(messages).toEqual([expect.objectContaining({ type: 'testfileFinished', __vitest_worker_response__: true })]);
        expect(inners).toHaveLength(1);
    });

    it('sends `invalidates` with the first file only', async () => {
        const { worker, inners } = await started();
        worker.send(run(['a', 'b'], ['changed.ts']));
        inners[0]!.finishFile(GiB);
        const contexts = inners[0]!.sent.filter(m => m['type'] === 'run').map(m => m['context'] as Record<string, unknown>);
        expect(contexts[0]!['invalidates']).toEqual(['changed.ts']);
        expect(contexts[1]!['invalidates']).toBeUndefined();
    });

    it('keeps the first run error of a split request for the answer', async () => {
        const { worker, inners, messages } = await started();
        worker.send(run(['a', 'b', 'c']));
        inners[0]!.finishFile(GiB);
        inners[0]!.finishFile(GiB, { message: 'first' });
        inners[0]!.finishFile(GiB, { message: 'second' });
        expect(messages).toEqual([expect.objectContaining({ error: { message: 'first' } })]);
    });

    it('retires a worker whose heap passed the mark before the next file, and starts a fresh one the same way', async () => {
        const { worker, inners, lines, messages, exits } = await started(2 * GiB);
        worker.send(run(['a', 'b', 'c']));
        const old = inners[0]!;
        old.finishFile(2.5 * GiB);

        // vitest's own stop, so the environment and setup files tear down
        expect(old.types).toEqual(['start', 'run', 'stop']);
        expect(old.stopped).toBe(false);
        old.reply({ type: 'stopped' });
        await flush();
        expect(old.stopped).toBe(true);
        expect(exits).toEqual([]);

        const fresh = inners[1]!;
        expect(fresh.started).toBe(true);
        expect(fresh.sent).toEqual([START]);
        fresh.reply({ type: 'started' });
        await flush();
        expect(fresh.runFiles).toEqual([[{ filepath: 'b' }]]);
        expect(lines).toEqual([
            '[recycling-forks] worker retired after 1 file(s) at 2.5 GiB heap (limit 2 GiB); starting a fresh one',
        ]);
        // vitest saw neither control reply: they were the pool's own
        expect(messages).toEqual([]);

        fresh.finishFile(GiB);
        fresh.finishFile(GiB);
        expect(inners).toHaveLength(2);
        expect(messages).toEqual([expect.objectContaining({ type: 'testfileFinished' })]);
    });

    it('carries a due retirement over to the next request (two or more workers send one file at a time)', async () => {
        const { worker, inners, messages } = await started(2 * GiB);
        worker.send(run(['a']));
        inners[0]!.finishFile(3 * GiB);
        expect(messages).toHaveLength(1);
        expect(inners[0]!.types).toEqual(['start', 'run']);

        worker.send(run(['b']));
        expect(inners[0]!.types).toEqual(['start', 'run', 'stop']);
        inners[0]!.reply({ type: 'stopped' });
        await flush();
        inners[1]!.reply({ type: 'started' });
        await flush();
        expect(inners[1]!.runFiles).toEqual([[{ filepath: 'b' }]]);
    });

    it('does not retire a worker after the last file: vitest stops it itself', async () => {
        const { worker, inners, messages } = await started(2 * GiB);
        worker.send(run(['a']));
        inners[0]!.finishFile(3 * GiB);
        worker.send({ __vitest_worker_request__: true, type: 'stop' });
        inners[0]!.reply({ type: 'stopped' });
        expect(messages.map(m => m['type'])).toEqual(['testfileFinished', 'stopped']);
        await worker.stop();
        expect(inners).toHaveLength(1);
        expect(inners[0]!.stopped).toBe(true);
    });

    it('passes rpc both ways: to the worker running, and from any worker to vitest', async () => {
        const { worker, inners, messages } = await started(2 * GiB);
        worker.send(run(['a', 'b']));
        const rpc = { m: 'onCancel', a: [] };
        worker.send(rpc);
        expect(inners[0]!.sent.at(-1)).toBe(rpc);
        inners[0]!.events.emit('message', { t: 'q', m: 'fetch' });
        expect(messages).toEqual([{ t: 'q', m: 'fetch' }]);

        // a retiring worker still gets the answers to what it asks while it tears down
        inners[0]!.finishFile(3 * GiB);
        const answer = { t: 's', i: 1 };
        worker.send(answer);
        expect(inners[0]!.sent.at(-1)).toBe(answer);
    });

    it('reports an unexpected exit of the worker running', async () => {
        const { worker, inners, exits } = await started();
        worker.send(run(['a', 'b']));
        inners[0]!.events.emit('exit', 134);
        expect(exits).toEqual([134]);
    });

    it('reports a fresh worker that fails to start as a worker error', async () => {
        const { worker, inners } = await started(2 * GiB);
        const errors: unknown[] = [];
        worker.on('error', e => errors.push(e));
        worker.send(run(['a', 'b']));
        inners[0]!.finishFile(3 * GiB);
        inners[0]!.reply({ type: 'stopped' });
        await flush();
        inners[1]!.reply({ type: 'started', error: new Error('setup file threw') });
        await flush();
        expect(errors).toEqual([new Error('setup file threw')]);
    });
});
