import Phaser from 'phaser';
import { SceneLoadCancelled, SceneLoadVisit } from './scene-load-visit';
import { queuedTimedFiles } from '../../boot/boot-file-retry';
import { BALANCE } from '../../../shared/config/balance.config';

/** A scene whose loader holds `list` as its queue, of whatever shape. */
function sceneWith(list: unknown, start: () => void = () => {}) {
    const load = Object.assign(new Phaser.Events.EventEmitter(), { state: 0, list, start: vi.fn(start) });
    const scene = { events: new Phaser.Events.EventEmitter(), load } as unknown as Phaser.Scene;
    return { scene, load };
}

describe('SceneLoadVisit.start: the queue cap', () => {
    const bound = BALANCE.sceneLoading.fileTimeoutMs;

    it('bounds every file of a native Set queue and keeps a bound already given', async () => {
        const open = { xhrSettings: { timeout: 0 } };
        const given = { xhrSettings: { timeout: 1234 } };
        const { scene, load } = sceneWith(new Set([open, given]));
        const visit = new SceneLoadVisit(scene);
        const done = visit.start();
        load.emit('complete');
        await done;
        expect(open.xhrSettings.timeout).toBe(bound);
        expect(given.xhrSettings.timeout).toBe(1234);
    });

    it('bounds the files of a Structs.Set-shaped queue (an entries array)', async () => {
        const open = { xhrSettings: {} as { timeout?: number } };
        const { scene, load } = sceneWith({ entries: [open], size: 1 });
        const done = new SceneLoadVisit(scene).start();
        load.emit('complete');
        await done;
        expect(open.xhrSettings.timeout).toBe(bound);
    });

    it.each([
        ['a size-only stand-in', { size: 1 }],
        ['no list at all', undefined],
        ['null', null],
    ])('starts the loader over %s instead of throwing', async (_label, list) => {
        const { scene, load } = sceneWith(list);
        const done = new SceneLoadVisit(scene).start();
        expect(load.start).toHaveBeenCalledTimes(1);
        load.emit('complete');
        await expect(done).resolves.toBe('settled');
    });

    it('surfaces the loader start error, not the cap, over a non-iterable queue', async () => {
        const error = new Error('loader failed');
        const { scene, load } = sceneWith({ size: 1 }, () => { throw error; });
        await expect(new SceneLoadVisit(scene).start()).rejects.toBe(error);
        expect(load.listenerCount('complete')).toBe(0);
    });
});

describe('SceneLoadVisit.start: the quiet limit', () => {
    const LIMIT = 10_000;

    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    /** A file on its way, and a loader that completes once none is left, as Phaser's does. */
    function batch(states: number[]) {
        const files = states.map(state => ({
            state,
            xhrSettings: {},
            retryAttempts: 2,
            xhrLoader: { abort: vi.fn() },
            onProgress: vi.fn(),
            onError: vi.fn(function (this: { state: number }) { this.state = Phaser.Loader.FILE_ERRORED; finish(); }),
        }));
        const list = new Set(files);
        const { scene, load } = sceneWith(list);
        const finish = () => {
            if (files.every(file => !list.has(file) || file.state > Phaser.Loader.FILE_LOADING)) load.emit('complete');
        };
        const arrive = (file: (typeof files)[number]) => { file.state = Phaser.Loader.FILE_COMPLETE; load.emit('load', file); finish(); };
        return { scene, load, files, list, arrive };
    }

    it('silence for the whole limit drops the batch, with no retry and the request ended', async () => {
        const { scene, files: [painting] } = batch([Phaser.Loader.FILE_LOADING]);
        const done = new SceneLoadVisit(scene).start(LIMIT);
        await vi.advanceTimersByTimeAsync(LIMIT - 1);
        expect(painting.onError).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        await expect(done).resolves.toBe('quiet');
        expect(painting.retryAttempts).toBe(0);
        expect(painting.xhrLoader.abort).toHaveBeenCalledOnce();
        expect(vi.getTimerCount()).toBe(0);
    });

    it('a download that is slow and still delivering is never dropped, however long it takes', async () => {
        const { scene, files: [painting], arrive } = batch([Phaser.Loader.FILE_LOADING]);
        const heard = painting.onProgress;
        const done = new SceneLoadVisit(scene).start(LIMIT);
        for (let i = 0; i < 6; i++) {
            await vi.advanceTimersByTimeAsync(LIMIT * 0.8);
            painting.onProgress({} as ProgressEvent);
        }
        expect(heard).toHaveBeenCalledTimes(6);
        arrive(painting);
        await expect(done).resolves.toBe('settled');
        expect(painting.onError).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(0);
    });

    it('carries no request bound, which would end a file that is still delivering', () => {
        const { scene, files: [painting, beside] } = batch([Phaser.Loader.FILE_LOADING, Phaser.Loader.FILE_PENDING]);
        void new SceneLoadVisit(scene).start(LIMIT);
        expect(painting.xhrSettings).toEqual({});
        expect(beside.xhrSettings).toEqual({});
    });

    it('another file of the batch arriving counts as being heard from', async () => {
        const { scene, files: [painting, beside], arrive } = batch([Phaser.Loader.FILE_LOADING, Phaser.Loader.FILE_LOADING]);
        void new SceneLoadVisit(scene).start(LIMIT);
        await vi.advanceTimersByTimeAsync(LIMIT * 0.9);
        arrive(beside);
        await vi.advanceTimersByTimeAsync(LIMIT * 0.9);
        expect(painting.onError).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(LIMIT * 0.1);
        expect(painting.onError).toHaveBeenCalledOnce();
    });

    it('files still waiting their turn are dropped with the silent ones', async () => {
        const { scene, files: [, queued], list } = batch([Phaser.Loader.FILE_LOADING, Phaser.Loader.FILE_PENDING]);
        const done = new SceneLoadVisit(scene).start(LIMIT);
        await vi.advanceTimersByTimeAsync(LIMIT);
        await expect(done).resolves.toBe('quiet');
        expect(list.has(queued)).toBe(false);
        expect(queued.onError).not.toHaveBeenCalled();
    });

    it('a file that has arrived and is being decoded is not silence', async () => {
        const { scene, files: [painting] } = batch([Phaser.Loader.FILE_PROCESSING]);
        void new SceneLoadVisit(scene).start(LIMIT);
        await vi.advanceTimersByTimeAsync(LIMIT * 3);
        expect(painting.onError).not.toHaveBeenCalled();
    });

    it('with no limit given there is no clock, and a cancelled visit leaves none behind', async () => {
        const plain = batch([Phaser.Loader.FILE_LOADING]);
        void new SceneLoadVisit(plain.scene).start();
        expect(vi.getTimerCount()).toBe(0);

        const left = batch([Phaser.Loader.FILE_LOADING]);
        const done = new SceneLoadVisit(left.scene).start(LIMIT);
        left.scene.events.emit('shutdown');
        await expect(done).rejects.toBeInstanceOf(SceneLoadCancelled);
        expect(vi.getTimerCount()).toBe(0);
    });
});

describe('queuedTimedFiles', () => {
    it('skips entries with no request settings', () => {
        const file = { xhrSettings: {} };
        expect(queuedTimedFiles(new Set([file, {}, null, 7, { xhrSettings: null }]))).toEqual([file]);
    });

    it('reads a non-object as an empty queue', () => {
        expect(queuedTimedFiles('files')).toEqual([]);
        expect(queuedTimedFiles(3)).toEqual([]);
        expect(queuedTimedFiles({ entries: 'nope' })).toEqual([]);
    });
});
