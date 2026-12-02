import Phaser from 'phaser';
import { SceneLoadVisit } from './scene-load-visit';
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
        await expect(done).resolves.toBeUndefined();
    });

    it('surfaces the loader start error, not the cap, over a non-iterable queue', async () => {
        const error = new Error('loader failed');
        const { scene, load } = sceneWith({ size: 1 }, () => { throw error; });
        await expect(new SceneLoadVisit(scene).start()).rejects.toBe(error);
        expect(load.listenerCount('complete')).toBe(0);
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
