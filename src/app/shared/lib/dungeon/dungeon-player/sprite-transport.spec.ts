import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type Phaser from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { observeResetLifecycle, RESET_LIFECYCLE_PREFIX } from '../../../../core/services/test-api/reset-lifecycle-diagnostics';
import type { ResetLifecycleOwner } from '../../../../core/services/test-api/reset-lifecycle-diagnostics';
import { ResetDiagnostics } from '../../../../../../e2e/helpers/reset-diagnostics';

// Execute installed Phaser sources, as pmd-animation-driver.spec.ts does.
// Only the transport is controlled: no renderer, network, timers or game boot.
const require = createRequire(join(process.cwd(), 'package.json'));
const vendor = (path: string): unknown => require(join(dirname(require.resolve('phaser/package.json')), 'src', path));
const LoaderPlugin = vendor('loader/LoaderPlugin.js') as typeof Phaser.Loader.LoaderPlugin;
const ImageFile = vendor('loader/filetypes/ImageFile.js') as typeof Phaser.Loader.FileTypes.ImageFile;
const JSONFile = vendor('loader/filetypes/JSONFile.js') as typeof Phaser.Loader.FileTypes.JSONFile;
const XMLFile = vendor('loader/filetypes/XMLFile.js') as typeof Phaser.Loader.FileTypes.XMLFile;
const EventEmitter = vendor('events/EventEmitter.js') as typeof Phaser.Events.EventEmitter;
const BaseCache = vendor('cache/BaseCache.js') as typeof Phaser.Cache.BaseCache;
const states = vendor('loader/const.js') as Record<string, number>;

/** Explicit transport barriers. send() never makes a request or schedules work. */
class DeferredXHR {
    static requests: DeferredXHR[] = [];
    readyState = 0;
    status = 0;
    timeout = 0;
    responseType = '';
    responseText = '';
    responseURL = '';
    onload: ((event: { target: DeferredXHR }) => void) | null = null;
    onerror: (() => void) | null = null;
    ontimeout: (() => void) | null = null;
    onprogress: (() => void) | null = null;
    open(_method: string, url: string) { this.readyState = 1; this.responseURL = url; }
    send() { DeferredXHR.requests.push(this); }
    abort() { this.readyState = 0; }
    succeed(text: string, status = 200) {
        this.readyState = 4;
        this.status = status;
        this.responseText = text;
        this.onload?.({ target: this });
    }
    fail(event: 'onerror' | 'ontimeout') {
        this.readyState = 4;
        this[event]?.();
    }
}

function harness() {
    DeferredXHR.requests = [];
    vi.stubGlobal('XMLHttpRequest', DeferredXHR);
    const events = new EventEmitter();
    const cache = { json: new BaseCache(), xml: new BaseCache() };
    const scene = {
        scene: { key: 'HubWorldScene', isActive: () => true },
        events, debugLifecycleVisit: 1, debugLifecycleTasks: ['townsfolk'],
        sys: {
            events, cache, textures: { exists: () => false },
            game: { config: {
                loaderMaxParallelDownloads: 32, loaderImageLoadType: 'XHR', loaderLocalScheme: ['file://'],
                // Phaser's default XHR timeout is zero. No runtime setting is changed.
                loaderMaxRetries: 0,
            } },
            settings: { loader: {} },
        },
    } as unknown as Phaser.Scene & ResetLifecycleOwner;
    const load = new LoaderPlugin(scene);
    Object.assign(scene, { load });
    events.emit('boot');
    events.emit('start');
    const retained = new ResetDiagnostics();
    const observer = observeResetLifecycle(() => [scene], message => retained.receive(message));
    const messages = () => retained.snapshot().map(entry => JSON.parse(entry.message) as {
        event: string; file?: { key: string }; owners: { loader: {
            state: number; observedPass: number; imageLoadType: string; xhrTimeout: number;
            inflight: { files: { key: string; state: number; xhr: { readyState: number; status: number; timeout: number; responseType: string } }[] };
        } }[];
    });
    return { scene, events, load, retained, observer, messages };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('installed Phaser sprite transport settlement', () => {
    it('keeps a silent image in flight after sibling manifest/XML transport completes', () => {
        const h = harness();
        const image = new ImageFile(h.load, 'Idle_Anim_0285_0000', '/sprites/0285/0000/Idle-Anim.png');
        const xml = new XMLFile(h.load, 'animData_0285_0000', '/sprites/0285/0000/AnimData.xml');
        const manifest = new JSONFile(h.load, 'pokemon_0285_manifest', '/sprites/0285/manifest.json');
        h.load.addFile([image, xml, manifest]);
        const complete = vi.fn();
        h.load.once('complete', complete);
        h.load.start();
        const [imageRequest, xmlRequest, manifestRequest] = DeferredXHR.requests;
        expect(imageRequest.responseType).toBe('blob');
        expect(imageRequest.timeout).toBe(0);
        xmlRequest.succeed('<AnimData/>');
        manifestRequest.succeed('{"id":"0285"}');
        // A second start is ignored by the real LoaderPlugin, without a fake
        // emitter manufacturing a completion or a second observed pass.
        h.load.start();
        h.observer.record('transport withheld', h.scene);
        expect(h.load.inflight.has(image)).toBe(true);
        expect(h.load.queue.size).toBe(0);
        expect(h.load.isLoading()).toBe(true);
        expect(complete).not.toHaveBeenCalled();
        expect(h.messages().at(-1)?.owners[0].loader).toMatchObject({
            observedPass: 1, imageLoadType: 'XHR', xhrTimeout: 0,
            inflight: { files: [{ key: image.key, state: states['FILE_LOADING'],
                xhr: { readyState: 1, status: 0, timeout: 0, responseType: 'blob' } }] },
        });
        expect(h.messages().filter(message => message.event === 'loader filecomplete').map(message => message.file?.key))
            .toEqual([xml.key, manifest.key]);
        // Node evidence remains useful without a final page evaluation.
        const before = h.retained.snapshot();
        h.events.emit('shutdown');
        expect(complete).not.toHaveBeenCalled();
        expect(before.some(entry => entry.message.includes('transport withheld'))).toBe(true);
        h.observer.close();
    });

    it.each(['onerror', 'ontimeout', 'http404'] as const)('settles an explicitly delivered %s without attributing it to a manifest', event => {
        const h = harness();
        const image = new ImageFile(h.load, 'Idle_Anim_0285_0000', '/sprites/0285/0000/Idle-Anim.png');
        h.load.addFile(image);
        const complete = vi.fn(() => { expect(h.load.state).toBe(states['LOADER_COMPLETE']); });
        h.load.once('complete', complete);
        h.load.start();
        if (event === 'http404') DeferredXHR.requests[0].succeed('', 404);
        else DeferredXHR.requests[0].fail(event);
        expect(complete).toHaveBeenCalledOnce();
        expect(DeferredXHR.requests).toHaveLength(1);
        expect(h.messages().filter(message => message.event === 'loader loaderror').map(message => message.file?.key))
            .toEqual([image.key]);
        expect(h.load.inflight.size).toBe(0);
        h.observer.close();
    });

    it('accepts files during a running pass and restarts after COMPLETE before asynchronous continuation', async () => {
        const h = harness();
        h.load.addFile(new JSONFile(h.load, 'first', '/first.json'));
        const complete = vi.fn();
        h.load.on('complete', complete);
        h.load.start();
        h.load.addFile(new XMLFile(h.load, 'joined', '/joined.xml'));
        h.load.start(); // ignored while running
        h.events.emit('update'); // the real queue pump starts the joined file
        expect(DeferredXHR.requests).toHaveLength(2);
        DeferredXHR.requests[0].succeed('{}');
        expect(complete).not.toHaveBeenCalled();
        const continuation = new Promise<void>(resolve => { h.load.once('complete', () => resolve()); }).then(() => {
            expect(h.load.state).toBe(states['LOADER_COMPLETE']);
            h.load.addFile(new JSONFile(h.load, 'next', '/next.json'));
            h.load.start();
        });
        DeferredXHR.requests[1].succeed('<AnimData/>');
        expect(complete).toHaveBeenCalledOnce();
        await continuation;
        DeferredXHR.requests[2].succeed('{}');
        expect(complete).toHaveBeenCalledTimes(2);
        expect(h.messages().filter(message => message.event === 'loader start')).toHaveLength(2);
        h.observer.close();
    });

    it('does not emit completion on shutdown or a late transport callback and retains the last in-flight evidence', () => {
        const h = harness();
        h.load.addFile(new ImageFile(h.load, 'pending', '/pending.png'));
        h.load.start();
        h.observer.record('before shutdown', h.scene);
        const latest = h.retained.snapshot().at(-1)!;
        const complete = vi.fn();
        h.load.once('complete', complete);
        h.events.emit('shutdown');
        expect(h.load.state).toBe(states['LOADER_SHUTDOWN']);
        DeferredXHR.requests[0].fail('onerror');
        expect(complete).not.toHaveBeenCalled();
        // reset() clears the sets rather than aborting this XHR. Its late
        // error reaches nextFile/fileProcessComplete and loadComplete, but
        // shutdown already removed the complete listeners.
        expect(h.load.state).toBe(states['LOADER_COMPLETE']);
        expect(JSON.parse(latest.message)).toMatchObject({ owners: [{ loader: {
            inflight: { files: [{ key: 'pending', xhr: { readyState: 1, status: 0 } }] },
        } }] });
        h.observer.close();
        const closed = h.retained.snapshot();
        h.observer.record('detached');
        expect(h.retained.snapshot()).toEqual(closed);
        expect(closed.every(entry => !entry.message.startsWith(RESET_LIFECYCLE_PREFIX))).toBe(true);
    });
});
