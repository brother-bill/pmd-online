import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type Phaser from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { observeResetLifecycle, RESET_LIFECYCLE_PREFIX } from '../../../../core/services/test-api/reset-lifecycle-diagnostics';
import type { ResetLifecycleOwner } from '../../../../core/services/test-api/reset-lifecycle-diagnostics';
import { PokemonSpriteManager } from './pokemon-sprite-manager';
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
// Config imports device/canvas probes, outside this transport harness. Read its
// scalar defaults at the minimal game-config boundary instead of booting them.
const configSource = readFileSync(join(dirname(require.resolve('phaser/package.json')), 'src/core/Config.js'), 'utf8');
const configDefault = (name: string) => {
    const match = new RegExp(`this\\.${name} = GetValue\\(config, '[^']+', (\\d+)\\)`).exec(configSource);
    if (!match) throw new Error(`Installed Config default missing: ${name}`);
    return Number(match[1]);
};
// Loading this module registers the real atlas factory with FileTypesManager.
vendor('loader/filetypes/AtlasJSONFile.js');
const states = vendor('loader/const.js') as Record<string, number>;

/** Explicit transport barriers. send() never makes a request or schedules work. */
class DeferredXHR {
    static requests: DeferredXHR[] = [];
    readyState = 0;
    status = 0;
    timeout = 0;
    responseType = '';
    responseText = '';
    response: Blob | null = null;
    onabort: (() => void) | null = null;
    aborts = 0;
    responseURL = '';
    onload: ((event: { target: DeferredXHR }) => void) | null = null;
    onerror: (() => void) | null = null;
    ontimeout: (() => void) | null = null;
    onprogress: (() => void) | null = null;
    open(_method: string, url: string) { this.readyState = 1; this.responseURL = url; }
    send() { DeferredXHR.requests.push(this); }
    abort() { this.aborts++; this.readyState = 0; this.onabort?.(); }
    succeed(text: string, status = 200) {
        this.readyState = 4;
        this.status = status;
        this.responseText = text;
        this.response = new Blob([text]);
        this.onload?.({ target: this });
    }
    fail(event: 'onerror' | 'ontimeout') {
        this.readyState = 4;
        this[event]?.();
    }
}

/** Decode is a separate, explicitly released barrier after blob download. */
class DeferredImage {
    static images: DeferredImage[] = [];
    src = '';
    crossOrigin = '';
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor() { DeferredImage.images.push(this); }
    decodeSuccess() { this.onload?.(); }
}

const cleanups: (() => void)[] = [];
function harness(options: { maxRetries?: number; imageLoadType?: string; timeout?: number } = {}) {
    DeferredXHR.requests = [];
    vi.stubGlobal('XMLHttpRequest', DeferredXHR);
    DeferredImage.images = [];
    vi.stubGlobal('Image', DeferredImage);
    // Only object URL allocation is faked; File.createObjectURL/onProcess remain real.
    const NativeURL = URL;
    class TransportURL extends NativeURL {
        static override createObjectURL() { return 'blob:controlled-image'; }
        static override revokeObjectURL() { /* no native allocation */ }
    }
    vi.stubGlobal('URL', TransportURL);
    const events = new EventEmitter();
    const cache = { json: new BaseCache(), xml: new BaseCache() };
    const textures = new Map<string, unknown>();
    const textureManager = {
        exists: (key: string) => textures.has(key),
        addAtlas: vi.fn((key: string, image: unknown, data: unknown) => { textures.set(key, { image, data }); }),
        addImage: vi.fn((key: string, image: unknown) => { textures.set(key, image); }),
        remove: (key: string) => textures.delete(key),
    };
    const anims = {
        exists: () => false,
        generateFrameNames: (key: string) => [{ key, frame: 'Idle-Anim_000_000.png' }],
        create: vi.fn(), remove: vi.fn(),
    };
    const defaults = { loaderMaxRetries: configDefault('loaderMaxRetries'), loaderTimeout: configDefault('loaderTimeout') };
    const scene = {
        scene: { key: 'HubWorldScene', isActive: () => true },
        cache, textures: textureManager, anims,
        events, debugLifecycleVisit: 1, debugLifecycleTasks: ['townsfolk'],
        sys: {
            events, cache, textures: textureManager,
            game: { config: {
                ...defaults, loaderMaxParallelDownloads: 32, loaderImageLoadType: options.imageLoadType ?? 'XHR', loaderLocalScheme: ['file://'],
                loaderTimeout: options.timeout ?? defaults.loaderTimeout,
                // Phaser's default XHR timeout is zero. No runtime setting is changed.
                loaderMaxRetries: options.maxRetries ?? defaults.loaderMaxRetries,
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
    cleanups.push(() => { observer.close(); events.emit('shutdown'); events.emit('destroy'); });
    const messages = () => retained.snapshot().map(entry => JSON.parse(entry.message) as {
        event: string; file?: { key: string }; owners: { loader: {
            state: number; observedPass: number; imageLoadType: string; xhrTimeout: number;
            inflight: { files: { key: string; state: number; xhr: { readyState: number; status: number; timeout: number; responseType: string } }[] };
        } }[];
    });
    return { scene, events, load, retained, observer, messages, textures, textureManager, anims, defaults };
}

afterEach(() => {
    for (const cleanup of cleanups.splice(0).reverse()) cleanup();
    vi.unstubAllGlobals();
});

describe('installed Phaser sprite transport settlement', () => {
    it('keeps a silent image in flight after sibling manifest/XML transport completes', () => {
        const h = harness({ maxRetries: 0 });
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
        const h = harness({ maxRetries: 0 });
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
        const h = harness({ maxRetries: 0 });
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
        const h = harness({ maxRetries: 0 });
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

// The only cache boundary is a texture/animation registry: the vendor atlas
// MultiFile must receive BOTH JSON and decoded image before it can publish.
const manifest0285 = {
    id: '0285', name: 'Shroomish', default_variant: '0000',
    variants: { '0000': {
        metadata: { id: '0000', name: '0000', path: '0000' },
        animations: { Idle: {
            frame_width: 24, frame_height: 24, frame_count: 1, durations: [8],
            available_directions: ['down'],
            files: { Anim: { image: 'Idle-Anim.png', json: 'Idle-Anim.json' } },
        } },
    } },
};
const animXML = '<AnimData><Anims><Anim><Name>Idle</Name><FrameWidth>24</FrameWidth><FrameHeight>24</FrameHeight><Durations><Duration>8</Duration></Durations></Anim></Anims></AnimData>';
const atlasJSON = '{"frames":{"Idle-Anim_000_000.png":{"frame":{"x":0,"y":0,"w":24,"h":24}}}}';

function finishCompanions() {
    const xml = DeferredXHR.requests.find(request => request.responseURL.endsWith('AnimData.xml'))!;
    const json = DeferredXHR.requests.find(request => request.responseURL.endsWith('Idle-Anim.json'))!;
    xml.succeed(animXML);
    json.succeed(atlasJSON);
    return DeferredXHR.requests.find(request => request.responseURL.endsWith('Idle-Anim.png'))!;
}

describe('actual manager with installed Phaser transport and atlas ownership', () => {
    it('awaits late image transport AND decoding, then initializes resources and settles exactly once', async () => {
        const h = harness();
        const manager = new PokemonSpriteManager(h.scene, '0285', { animations: ['Idle'] });
        const changed = vi.fn();
        manager.onVariantChange(changed);
        const complete = vi.fn(() => expect(h.load.state).toBe(states['LOADER_COMPLETE']));
        h.load.on('complete', complete);
        const settled = vi.fn();
        // Real public chain: manifest preload -> complete -> initialize -> runLoad.
        const ready = manager.loadStandalone().then(settled);
        expect(manager.debugLoadSnapshot()).toMatchObject({ species: '0285', visit: 1, phase: 'manifest wait' });
        const variantStarted = new Promise<void>(resolve => { h.load.once('start', () => resolve()); });
        DeferredXHR.requests[0].succeed(JSON.stringify(manifest0285));
        await variantStarted;
        const imageFile = [...h.load.inflight].find(file => file.type === 'image')!;
        const imageRequest = finishCompanions();
        expect(manager.debugLoadSnapshot()).toMatchObject({ manager: 1, destroyed: false,
            outstanding: [{ id: 1, phase: 'variant', variant: '0000' }] });
        expect(imageRequest).toMatchObject({ readyState: 1, status: 0, timeout: 0, responseType: 'blob' });
        expect(h.load.inflight.has(imageFile)).toBe(true);
        expect(manager.isReady()).toBe(false);
        expect(settled).not.toHaveBeenCalled();
        expect(complete).toHaveBeenCalledOnce(); // manifest pass only
        expect(h.textureManager.addAtlas).not.toHaveBeenCalled();
        expect(h.anims.create).not.toHaveBeenCalled();
        // Download completion alone moves the File to processing, not readiness.
        imageRequest.succeed('controlled PNG bytes');
        expect(imageFile.state).toBe(states['FILE_PROCESSING']);
        expect(h.load.inflight.has(imageFile)).toBe(false);
        expect(h.load.queue.has(imageFile)).toBe(true);
        expect(DeferredImage.images).toHaveLength(1);
        expect(DeferredImage.images[0].src).toBe('blob:controlled-image');
        expect(manager.isReady()).toBe(false);
        expect(settled).not.toHaveBeenCalled();
        expect(complete).toHaveBeenCalledOnce();
        DeferredImage.images[0].decodeSuccess();
        await ready;
        expect(complete).toHaveBeenCalledTimes(2);
        expect(settled).toHaveBeenCalledOnce();
        expect(changed).toHaveBeenCalledOnce();
        expect(h.textureManager.addAtlas).toHaveBeenCalledExactlyOnceWith(
            'Idle_Anim_0285_0000', DeferredImage.images[0], JSON.parse(atlasJSON), null);
        expect(h.scene.cache.xml.exists('animData_0285_0000')).toBe(true);
        expect(h.anims.create).toHaveBeenCalledOnce();
        expect(h.anims.create).toHaveBeenCalledWith(expect.objectContaining({
            key: '0285_0000_Idle_down', frames: [{ key: 'Idle_Anim_0285_0000', frame: 'Idle-Anim_000_000.png', duration: 8 * (1000 / 60) }],
        }));
        expect(manager.hasAnimationLoaded('Idle')).toBe(true);
        expect(manager.isReady()).toBe(true);
        expect(manager.debugLoadSnapshot().outstanding).toEqual([]);
        // Further queue pumps/ignored start during the pass did not duplicate work.
        h.events.emit('update');
        expect(complete).toHaveBeenCalledTimes(2);
        expect(settled).toHaveBeenCalledOnce();
        manager.destroy();
    });

    it('records that scene-wide completion after an owned HTTP failure can publish readiness without an atlas', async () => {
        const h = harness();
        h.scene.cache.json.add('pokemon_0285_manifest', manifest0285);
        const manager = new PokemonSpriteManager(h.scene, '0285', { animations: ['Idle'] });
        const settled = vi.fn();
        const ready = manager.initialize().then(settled);
        const failed = vi.fn();
        h.load.on('loaderror', failed);
        finishCompanions().succeed('', 404);
        await ready;
        expect(failed).toHaveBeenCalledOnce();
        expect(settled).toHaveBeenCalledOnce();
        expect(h.textureManager.addAtlas).not.toHaveBeenCalled();
        expect(manager.hasAnimationLoaded('Idle')).toBe(false);
        // Characterization, not a proposed production policy: runLoad listens
        // to scene-wide COMPLETE, which includes failed files.
        expect(manager.isReady()).toBe(true);
        manager.destroy();
    });
});

describe('installed request policy (no application policy changes)', () => {
    it.each(['onerror', 'ontimeout', 'http404', 'http503'] as const)(
        'characterizes default retry settlement for %s', event => {
            const h = harness();
            expect(h.defaults.loaderMaxRetries).toBe(2);
            expect(h.defaults.loaderTimeout).toBe(0);
            const file = new ImageFile(h.load, 'policy', '/policy.png');
            const onError = vi.spyOn(file, 'onError');
            const onLoad = vi.spyOn(file, 'onLoad');
            const failures = vi.fn();
            const complete = vi.fn();
            h.load.on('loaderror', failures);
            h.load.on('complete', complete);
            h.load.addFile(file);
            h.load.start();
            expect(file.retryAttempts).toBe(2);
            if (event === 'onerror' || event === 'ontimeout') {
                for (let attempt = 0; attempt < 3; attempt++) {
                    expect(DeferredXHR.requests).toHaveLength(attempt + 1);
                    DeferredXHR.requests[attempt].fail(event);
                    if (attempt < 2) {
                        expect(file.retryAttempts).toBe(1 - attempt);
                        expect(failures).not.toHaveBeenCalled();
                        expect(complete).not.toHaveBeenCalled();
                        expect(h.load.inflight.has(file)).toBe(true);
                    }
                }
                expect(onError).toHaveBeenCalledTimes(3);
                expect(onLoad).not.toHaveBeenCalled();
            } else {
                DeferredXHR.requests[0].succeed('', event === 'http404' ? 404 : 503);
                expect(DeferredXHR.requests).toHaveLength(1);
                expect(file.retryAttempts).toBe(2);
                expect(onLoad).toHaveBeenCalledOnce();
                expect(onError).not.toHaveBeenCalled();
            }
            expect(failures).toHaveBeenCalledExactlyOnceWith(file);
            expect(complete).toHaveBeenCalledOnce();
            expect(h.load.totalFailed).toBe(1);
            expect(h.load.inflight.size).toBe(0);
            const error = h.messages().find(message => message.event === 'loader loaderror');
            expect(error).toMatchObject({ file: { key: 'policy' } });
        });

    it.each([
        { global: 0, local: undefined, effective: 0 },
        { global: 900, local: undefined, effective: 0 },
        { global: 900, local: 37, effective: 37 },
        { global: 900, local: 0, effective: 0 },
    ])('merges global $global and file $local into actual XHR deadline $effective', policy => {
        const h = harness({ timeout: policy.global, maxRetries: 0 });
        const file = new ImageFile(h.load, 'deadline', '/deadline.png', { responseType: 'blob', timeout: policy.local });
        h.load.addFile(file);
        h.load.start();
        expect(h.load.xhr.timeout).toBe(policy.global);
        // File constructs its own XHRSettings with timeout 0 even when omitted;
        // XHRLoader merges that defined value over the global deadline.
        expect(file.xhrSettings.timeout).toBe(policy.local ?? 0);
        expect(DeferredXHR.requests[0].timeout).toBe(policy.effective);
        // Explicit timeout delivery exercises the configured file, without a clock.
        DeferredXHR.requests[0].fail('ontimeout');
        expect(h.load.totalFailed).toBe(1);
        expect(h.load.state).toBe(states['LOADER_COMPLETE']);
    });

    it('does not wire AbortController or XHR abort to settlement, and shutdown does not abort the transport', () => {
        const h = harness();
        const file = new ImageFile(h.load, 'aborted', '/aborted.png');
        const complete = vi.fn();
        const failed = vi.fn();
        h.load.on('complete', complete);
        h.load.on('loaderror', failed);
        h.load.addFile(file);
        h.load.start();
        const request = DeferredXHR.requests[0];
        const controller = new AbortController();
        controller.abort();
        expect(request.aborts).toBe(0); // no signal contract in File/XHRLoader
        expect(request.onabort).toBeNull(); // real XHRLoader installs no abort listener
        request.abort(); // deliver the native abort event through the transport boundary
        expect(request.aborts).toBe(1);
        expect(request.readyState).toBe(0);
        expect(file.state).toBe(states['FILE_LOADING']);
        expect(h.load.inflight.has(file)).toBe(true);
        expect(file.retryAttempts).toBe(2);
        expect(failed).not.toHaveBeenCalled();
        expect(complete).not.toHaveBeenCalled();
        const second = new ImageFile(h.load, 'still-open', '/still-open.png');
        h.load.addFile(second);
        h.events.emit('update');
        const openRequest = DeferredXHR.requests[1];
        h.events.emit('shutdown');
        expect(openRequest.aborts).toBe(0);
        expect(openRequest.readyState).toBe(1);
        expect(complete).not.toHaveBeenCalled();
        expect(h.load.state).toBe(states['LOADER_SHUTDOWN']);
    });

    it.each(['XHR', 'HTMLImageElement'])('loads %s through its actual ImageFile path', mode => {
        const h = harness({ imageLoadType: mode, maxRetries: 2 });
        const file = new ImageFile(h.load, 'mode', '/mode.png');
        const complete = vi.fn();
        h.load.on('complete', complete);
        h.load.addFile(file);
        h.load.start();
        // Installed JS exposes this scalar; Phaser's ImageFile declaration omits it.
        expect((file as Phaser.Loader.FileTypes.ImageFile & { useImageElementLoad: boolean }).useImageElementLoad)
            .toBe(mode === 'HTMLImageElement');
        if (mode === 'XHR') {
            expect(DeferredXHR.requests).toHaveLength(1);
            expect(DeferredXHR.requests[0].responseType).toBe('blob');
            expect(DeferredImage.images).toHaveLength(0);
            DeferredXHR.requests[0].succeed('image bytes');
            expect(file.state).toBe(states['FILE_PROCESSING']);
        } else {
            expect(DeferredXHR.requests).toHaveLength(0);
            expect(file.xhrLoader).toBeNull();
            expect(file.state).toBe(states['FILE_LOADING']);
            expect(DeferredImage.images[0].src).toBe('/mode.png');
        }
        expect(complete).not.toHaveBeenCalled();
        expect(h.textureManager.addImage).not.toHaveBeenCalled();
        DeferredImage.images[0].decodeSuccess();
        expect(h.textureManager.addImage).toHaveBeenCalledExactlyOnceWith('mode', DeferredImage.images[0]);
        expect(complete).toHaveBeenCalledOnce();
    });
});
