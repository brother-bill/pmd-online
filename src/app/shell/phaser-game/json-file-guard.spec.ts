import { createRequire } from 'node:module';
import { join } from 'node:path';
import type Phaser from 'phaser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { guardJsonFiles } from './json-file-guard';

/**
 * A cut-off JSON file (error reports read 2026-12-23), over Phaser's own
 * loader from the installed package; only the request is a stand-in.
 */
const require = createRequire(join(process.cwd(), 'package.json'));
const vendor = (path: string): unknown => require(join(process.cwd(), 'node_modules/phaser/src', path));
const LoaderPlugin = vendor('loader/LoaderPlugin.js') as typeof Phaser.Loader.LoaderPlugin;
const JSONFile = vendor('loader/filetypes/JSONFile.js') as typeof Phaser.Loader.FileTypes.JSONFile;
const EventEmitter = vendor('events/EventEmitter.js') as typeof Phaser.Events.EventEmitter;
const BaseCache = vendor('cache/BaseCache.js') as typeof Phaser.Cache.BaseCache;

const CUT_OFF = '{"frames":{"a":1';

class FakeXhr {
    static requests: FakeXhr[] = [];
    readyState = 0;
    status = 0;
    responseText = '';
    responseURL = '';
    onload: ((event: { target: FakeXhr }) => void) | null = null;
    open(_method: string, url: string) { this.responseURL = url; }
    send() { FakeXhr.requests.push(this); }
    answer(text: string) {
        this.readyState = 4;
        this.status = 200;
        this.responseText = text;
        this.onload?.({ target: this });
    }
}

function loader(maxRetries: number) {
    const events = new EventEmitter();
    const cache = { json: new BaseCache() };
    const scene = {
        sys: {
            events, cache, textures: {}, settings: { loader: {} },
            game: { config: {
                loaderMaxParallelDownloads: 32, loaderImageLoadType: 'XHR', loaderLocalScheme: ['file://'],
                loaderMaxRetries: maxRetries, loaderTimeout: 0,
            } },
        },
    };
    const load = new LoaderPlugin(scene as unknown as Phaser.Scene);
    events.emit('boot');
    events.emit('start');
    const heard: string[] = [];
    load.on('loaderror', (file: Phaser.Loader.File) => heard.push(`loaderror ${file.key}`));
    load.on('complete', (_loader: unknown, done: number, failed: number) => heard.push(`complete ${done}/${failed}`));
    load.addFile(new JSONFile(load, 'manifest', '/manifest.json'));
    load.start();
    return { load, cache, heard };
}

describe('guardJsonFiles', () => {
    let release: () => void;

    beforeEach(() => {
        FakeXhr.requests = [];
        vi.stubGlobal('XMLHttpRequest', FakeXhr);
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        release = guardJsonFiles(JSONFile.prototype);
    });

    afterEach(() => {
        release();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('is the fault: without it the parse throws, and the batch completes with no loaderror', () => {
        release();
        const { heard } = loader(0);
        expect(() => FakeXhr.requests[0].answer(CUT_OFF)).toThrow(SyntaxError);
        expect(heard).toEqual(['complete 1/0']);
    });

    it('fails the file: loaderror first, then the batch completes, and nothing is thrown', () => {
        const { heard, cache, load } = loader(0);
        expect(() => FakeXhr.requests[0].answer(CUT_OFF)).not.toThrow();
        expect(heard).toEqual(['loaderror manifest', 'complete 0/1']);
        expect(cache.json.exists('manifest')).toBe(false);
        expect(load.isLoading()).toBe(false);
    });

    it("asks again while the loader's retries last, holding the batch, and takes a whole answer", () => {
        const { heard, cache } = loader(2);
        FakeXhr.requests[0].answer(CUT_OFF);
        expect(FakeXhr.requests).toHaveLength(2);
        expect(heard).toEqual([]);
        FakeXhr.requests[1].answer('{"frames":{}}');
        expect(heard).toEqual(['complete 1/0']);
        expect(cache.json.get('manifest')).toEqual({ frames: {} });
    });

    it('gives up once the retries are spent', () => {
        const { heard } = loader(1);
        FakeXhr.requests[0].answer(CUT_OFF);
        FakeXhr.requests[1].answer(CUT_OFF);
        expect(FakeXhr.requests).toHaveLength(2);
        expect(heard).toEqual(['loaderror manifest', 'complete 0/1']);
    });

    it("leaves a listener's own throw alone", () => {
        const { load } = loader(0);
        load.on('filecomplete', () => { throw new Error('listener'); });
        expect(() => FakeXhr.requests[0].answer('{}')).toThrow('listener');
    });

    it('puts the class back as it was, and leaves a stub with no methods alone', () => {
        const prototype = JSONFile.prototype as unknown as { onProcess: unknown };
        const guarded = prototype.onProcess;
        release();
        expect(prototype.onProcess).not.toBe(guarded);
        expect(Object.prototype.hasOwnProperty.call(prototype, 'onProcessError')).toBe(false);
        expect(() => guardJsonFiles(undefined)()).not.toThrow();
        expect(() => guardJsonFiles({})()).not.toThrow();
    });
});
