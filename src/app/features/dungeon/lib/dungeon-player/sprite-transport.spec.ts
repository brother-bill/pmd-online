import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type Phaser from 'phaser';
import { TestBed } from '@angular/core/testing';
import { PokemonLoaderService } from '../../../../shared/lib/pokemon-sprite/pokemon-loader.service';
import { HubWorldScene } from '../../../town/scenes/hub-world/hub-world.scene';
import { SQUARE_LAYOUT } from '../../../town/scenes/hub-world/square-layout';
import { fakePhaserScene } from '../../../../../testing/phaser-scene.fake';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { observeResetLifecycle, RESET_LIFECYCLE_PREFIX } from '../../../../shell/test-api/reset-lifecycle-diagnostics';
import type { ResetLifecycleOwner } from '../../../../shell/test-api/reset-lifecycle-diagnostics';
import { PokemonSpriteManager } from '../../../../shared/lib/pokemon-sprite/pokemon-sprite-manager';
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
        getFrame: (key: string, name: string) => textures.has(key) ? { name } : undefined,
        get: (key: string) => ({
            has: (name: string) => name in ((textures.get(key) as { data?: { frames?: object } } | undefined)?.data?.frames ?? {}),
        }),
        addAtlas: vi.fn((key: string, image: unknown, data: unknown) => { textures.set(key, { image, data }); }),
        addImage: vi.fn((key: string, image: unknown) => { textures.set(key, image); }),
        remove: (key: string) => textures.delete(key),
    };
    const animationCache = new Map<string, unknown>();
    const anims = {
        exists: (key: string) => animationCache.has(key),
        get: (key: string) => animationCache.get(key),
        generateFrameNames: (key: string) => [{ key, frame: 'Idle-Anim_000_000.png' }],
        create: vi.fn((config: { key: string; frames: unknown[] }) => {
            animationCache.set(config.key, { frames: config.frames.map(() => ({ frame: { data: {}, source: {} } })) });
        }), remove: vi.fn((key: string) => animationCache.delete(key)),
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
    TestBed.resetTestingModule();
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

/** Deliver only explicit events, including the image decode barrier. */
function finishManagerFiles(fails: (url: string) => boolean = () => false): void {
    const firstImage = DeferredImage.images.length;
    for (const request of DeferredXHR.requests.filter(request => request.readyState === 1)) {
        if (fails(request.responseURL)) request.succeed('', 404);
        else request.succeed(request.responseURL.endsWith('.xml') ? animXML :
            request.responseURL.endsWith('.json') ? atlasJSON : 'controlled PNG bytes');
    }
    for (const image of DeferredImage.images.slice(firstImage)) image.decodeSuccess();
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
        expect(manager.debugLoadSnapshot()).toMatchObject({ species: '0285', visit: 1, phase: 'manager passes' });
        const variantStarted = new Promise<void>(resolve => { h.load.once('start', () => resolve()); });
        DeferredXHR.requests[0].succeed(JSON.stringify(manifest0285));
        await variantStarted;
        const imageFile = [...h.load.inflight].find(file => file.type === 'image')!;
        const imageRequest = finishCompanions();
        expect(manager.debugLoadSnapshot()).toMatchObject({ manager: 1, destroyed: false,
            outstanding: [{ id: 2, phase: 'variant', variant: '0000' }] });
        expect(imageRequest).toMatchObject({ readyState: 1, status: 0, timeout: 20_000, responseType: 'blob' });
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

    it.each(['AnimData.xml', 'Idle-Anim.json', 'Idle-Anim.png'])(
        'rejects owned %s failure exactly once and permits an explicit new initialize', async suffix => {
            const h = harness();
            h.scene.cache.json.add('pokemon_0285_manifest', manifest0285);
            const manager = new PokemonSpriteManager(h.scene, '0285', { animations: ['Idle'] });
            const changed = vi.fn();
            const settled = vi.fn();
            manager.onVariantChange(changed);
            const baseline = h.load.listenerCount('loaderror');
            const shutdown = h.events.listenerCount('shutdown');
            const pending = manager.initialize().then(() => settled('resolved'), error => { settled('rejected'); throw error; });
            const rejected = expect(pending).rejects.toThrow('Sprite resource failed');
            finishManagerFiles(url => url.endsWith(suffix));
            await rejected;
            expect(settled).toHaveBeenCalledExactlyOnceWith('rejected');
            expect(manager.isReady()).toBe(false);
            expect(changed).not.toHaveBeenCalled();
            expect(h.anims.create).not.toHaveBeenCalled();
            expect(h.load.listenerCount('loaderror')).toBe(baseline);
            expect(h.events.listenerCount('shutdown')).toBe(shutdown);
            expect(manager.debugLoadSnapshot().outstanding).toEqual([]);
            const retry = manager.initialize(); // existing explicit caller policy
            finishManagerFiles();
            await retry;
            expect(manager.isReady()).toBe(true);
            expect(changed).toHaveBeenCalledOnce();
            h.load.emit('complete');
            expect(changed).toHaveBeenCalledOnce();
            manager.destroy();
        });

    it('shares a failed atlas dependency across two managers without rejecting an unrelated healthy owner', async () => {
        const h = harness();
        h.scene.cache.json.add('pokemon_0285_manifest', manifest0285);
        h.scene.cache.json.add('pokemon_0352_manifest', manifest0285);
        const first = new PokemonSpriteManager(h.scene, '0285', { animations: ['Idle'] });
        const second = new PokemonSpriteManager(h.scene, '0285', { animations: ['Idle'] });
        const healthy = new PokemonSpriteManager(h.scene, '0352', { animations: ['Idle'] });
        const one = expect(first.initialize()).rejects.toThrow('image:Idle_Anim_0285_0000');
        const two = expect(second.initialize()).rejects.toThrow('image:Idle_Anim_0285_0000');
        const good = healthy.initialize();
        h.events.emit('update'); // real loader admits additions while already running
        finishManagerFiles(url => url.includes('/0285/') && url.endsWith('.png'));
        await Promise.all([one, two, good]);
        expect(first.isReady()).toBe(false);
        expect(second.isReady()).toBe(false);
        expect(healthy.isReady()).toBe(true);
        expect(healthy.hasAnimationLoaded('Idle')).toBe(true);
        first.destroy(); second.destroy(); healthy.destroy();
    });

    it('retains a healthy variant during failed replacement and widening, then permits explicit retries', async () => {
        const h = harness();
        const manifest = structuredClone(manifest0285);
        const variants: Record<string, typeof manifest.variants['0000']> = manifest.variants;
        variants['0001'] = structuredClone(variants['0000']);
        variants['0001'].metadata.path = '0001';
        const animations: Record<string, typeof variants['0000']['animations']['Idle']> = variants['0000'].animations;
        animations['Walk'] = { ...structuredClone(animations['Idle']), files: {
            Anim: { image: 'Walk-Anim.png', json: 'Walk-Anim.json' },
        } };
        h.scene.cache.json.add('pokemon_0285_manifest', manifest);
        const manager = new PokemonSpriteManager(h.scene, '0285', { animations: ['Idle'] });
        const changed = vi.fn();
        manager.onVariantChange(changed);
        const init = manager.initialize(); finishManagerFiles(); await init;
        const created = h.anims.create.mock.calls.length;
        const replacement = expect(manager.loadVariant('0001')).rejects.toThrow('Sprite resource failed');
        finishManagerFiles(url => url.includes('/0001/') && url.endsWith('.png'));
        await replacement;
        expect(manager.getCurrentVariantId()).toBe('0000');
        expect(manager.isReady()).toBe(true);
        expect(manager.hasAnimationLoaded('Idle')).toBe(true);
        expect(changed).toHaveBeenCalledOnce();
        const widening = expect(manager.loadAnimations(['Walk'])).rejects.toThrow('Sprite resource failed');
        finishManagerFiles(url => url.endsWith('Walk-Anim.json'));
        await widening;
        expect(manager.isReady()).toBe(true);
        expect(manager.hasAnimationLoaded('Walk')).toBe(false);
        expect(h.anims.create).toHaveBeenCalledTimes(created);
        const retry = manager.loadAnimations(['Walk']); finishManagerFiles(); await retry;
        expect(manager.hasAnimationLoaded('Walk')).toBe(true);
        const replaceRetry = manager.loadVariant('0001'); finishManagerFiles(); await replaceRetry;
        expect(manager.getCurrentVariantId()).toBe('0001');
        expect(changed).toHaveBeenCalledTimes(2);
        manager.destroy();
    });

    it('ignores another file with a shared cached atlas key and a different type', async () => {
        const h = harness();
        h.scene.cache.json.add('pokemon_0285_manifest', manifest0285);
        const first = new PokemonSpriteManager(h.scene, '0285', { animations: ['Idle'] });
        const init = first.initialize(); finishManagerFiles(); await init;
        const second = new PokemonSpriteManager(h.scene, '0285', { animations: ['Idle'] });
        h.load.addFile(new JSONFile(h.load, 'Idle_Anim_0285_0000', '/unrelated.json'));
        const pending = second.initialize();
        finishManagerFiles(url => url.endsWith('/unrelated.json'));
        await pending;
        expect(second.isReady()).toBe(true);
        expect(second.hasAnimationLoaded('Idle')).toBe(true);
        first.destroy(); second.destroy();
    });

    it.each(['shutdown', 'destroy', 'manager-destroy-then-shutdown'])(
        'cleans owned failure listeners on %s and ignores late transport/decode completion', async event => {
            const h = harness();
            h.scene.cache.json.add('pokemon_0285_manifest', manifest0285);
            const manager = new PokemonSpriteManager(h.scene, '0285', { animations: ['Idle'] });
            const changed = vi.fn();
            const settled = vi.fn();
            manager.onVariantChange(changed);
            const pending = manager.initialize().then(() => settled('resolved'), () => settled('rejected'));
            const image = finishCompanions();
            image.succeed('bytes');
            const lateDecode = DeferredImage.images[0].onload;
            if (event === 'manager-destroy-then-shutdown') manager.destroy();
            h.events.emit(event === 'manager-destroy-then-shutdown' ? 'shutdown' : event);
            await pending;
            expect(settled).toHaveBeenCalledExactlyOnceWith(event === 'manager-destroy-then-shutdown' ? 'resolved' : 'rejected');
            expect(h.load.listenerCount('loaderror')).toBe(0);
            lateDecode?.();
            h.load.emit('complete');
            expect(settled).toHaveBeenCalledOnce();
            expect(changed).not.toHaveBeenCalled();
            expect(manager.isReady()).toBe(false);
            expect(manager.debugLoadSnapshot().outstanding).toEqual([]);
            manager.destroy();
        });

    it('settles a variant pass on scene destroy without shutdown, before any request settles', async () => {
        const h = harness();
        h.scene.cache.json.add('pokemon_0285_manifest', manifest0285);
        const manager = new PokemonSpriteManager(h.scene, '0285', { animations: ['Idle'] });
        const changed = vi.fn();
        const settled = vi.fn();
        manager.onVariantChange(changed);
        const pending = manager.initialize().then(() => settled('resolved'), (error: Error) => {
            settled('rejected'); throw error;
        });
        // The pass's own interruption, not a request's: Phaser destroys a removed
        // scene without SHUTDOWN, and its loader drops completion listeners there.
        const rejected = expect(pending).rejects.toThrow(`Sprite load interrupted for 0285`);
        const image = finishCompanions();
        h.events.emit('destroy');
        await rejected;
        image.succeed('bytes');
        for (const decoded of DeferredImage.images) decoded.decodeSuccess();
        h.load.emit('complete');
        expect(settled).toHaveBeenCalledExactlyOnceWith('rejected');
        expect(changed).not.toHaveBeenCalled();
        expect(manager.isReady()).toBe(false);
        expect(manager.debugLoadSnapshot().outstanding).toEqual([]);
        manager.destroy();
    });

    it('removes both scene teardown listeners when a pass completes', async () => {
        const h = harness();
        h.scene.cache.json.add('pokemon_0285_manifest', manifest0285);
        const manager = new PokemonSpriteManager(h.scene, '0285', { animations: ['Idle'] });
        const shutdown = h.events.listenerCount('shutdown');
        const destroy = h.events.listenerCount('destroy');
        const ready = manager.initialize();
        expect(h.events.listenerCount('destroy')).toBeGreaterThan(destroy);
        finishManagerFiles();
        await ready;
        expect(manager.isReady()).toBe(true);
        expect(h.events.listenerCount('shutdown')).toBe(shutdown);
        expect(h.events.listenerCount('destroy')).toBe(destroy);
        manager.destroy();
    });

    it('rejects owned HTTP failure before scene-wide completion can publish readiness without an atlas', async () => {
        const h = harness();
        h.scene.cache.json.add('pokemon_0285_manifest', manifest0285);
        const manager = new PokemonSpriteManager(h.scene, '0285', { animations: ['Idle'] });
        const settled = vi.fn();
        const ready = manager.initialize().then(settled);
        const rejected = expect(ready).rejects.toThrow('Sprite resource failed');
        const failed = vi.fn();
        h.load.on('loaderror', failed);
        finishCompanions().succeed('', 404);
        await rejected;
        expect(failed).toHaveBeenCalledOnce();
        expect(settled).not.toHaveBeenCalled();
        expect(h.textureManager.addAtlas).not.toHaveBeenCalled();
        expect(manager.hasAnimationLoaded('Idle')).toBe(false);
        expect(manager.isReady()).toBe(false);
        expect(h.anims.create).not.toHaveBeenCalled();
        expect(manager.debugLoadSnapshot().outstanding).toEqual([]);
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

// Application policy: unlike the vendor characterization above these requests
// are queued by the actual manager and carry a finite, per-File budget.
describe('bounded owned sprite transport policy', () => {
    afterEach(() => vi.useRealTimers());

    function preloadHub(h: ReturnType<typeof harness>) {
        Object.assign(h.scene, {
            assetService: { getAssetUrl: (path: string) => `/assets/${path}` },
            particleLoader: { preloadManifest: vi.fn() },
            sheetLoader: { preloadManifests: vi.fn() },
        });
        const preload = (HubWorldScene.prototype as unknown as {
            onDistrictPreload(this: Phaser.Scene): void;
        }).onDistrictPreload;
        preload.call(h.scene);
    }

    it('guards the real hub preload before start and keeps its original deadline when a manager joins in flight', async () => {
        vi.useFakeTimers();
        const h = harness();
        preloadHub(h);
        const file = [...h.load.list].find(file => file.key === 'pokemon_0000_manifest')!;
        expect(file.xhrSettings.timeout).toBe(20_000);
        expect(file.retryAttempts).toBe(0);
        // Preload admission itself consumes none of the transport budget.
        await vi.advanceTimersByTimeAsync(40_000);
        expect(DeferredXHR.requests).toHaveLength(0);
        h.load.start();
        const request = DeferredXHR.requests.find(request => request.responseURL.endsWith('sprites/0000/manifest.json'))!;
        expect(request.timeout).toBe(20_000);
        const lateLoad = request.onload, lateError = request.onerror;
        await vi.advanceTimersByTimeAsync(19_000);
        const manager = new PokemonSpriteManager(h.scene, '0000', { animations: ['Idle'] });
        const rejected = expect(manager.loadManifest()).rejects.toThrow('json:pokemon_0000_manifest timeout');
        expect(DeferredXHR.requests.filter(request => request.responseURL.endsWith('sprites/0000/manifest.json'))).toHaveLength(1);
        await vi.advanceTimersByTimeAsync(999);
        expect(request.aborts).toBe(0);
        await vi.advanceTimersByTimeAsync(1);
        await rejected;
        expect(request.aborts).toBe(1);
        expect(h.load.totalFailed).toBe(1);
        expect(h.load.inflight.has(file)).toBe(false);
        // Non-sprite preload requests remain owned by Phaser, untouched.
        expect(h.load.inflight.size).toBe(2);
        expect(DeferredXHR.requests.filter(other => other !== request).every(other => other.aborts === 0)).toBe(true);
        lateLoad?.({ target: request }); lateError?.();
        expect(h.load.totalFailed).toBe(1);
        expect(h.scene.cache.json.exists('pokemon_0000_manifest')).toBe(false);
        expect(manager.isReady()).toBe(false);
        expect(manager.debugLoadSnapshot().outstanding).toEqual([]);
        expect(vi.getTimerCount()).toBe(0);
        manager.destroy();
    });

    it('lets a manager use the real hub manifest preload after publication without another request', async () => {
        vi.useFakeTimers();
        const h = harness();
        preloadHub(h);
        h.load.start();
        const request = DeferredXHR.requests.find(request => request.responseURL.endsWith('sprites/0000/manifest.json'))!;
        request.succeed(JSON.stringify({ ...manifest0285, id: '0000' }));
        const manager = new PokemonSpriteManager(h.scene, '0000', { animations: ['Idle'] });
        await manager.loadManifest();
        await vi.advanceTimersByTimeAsync(40_000);
        expect(DeferredXHR.requests.filter(request => request.responseURL.endsWith('sprites/0000/manifest.json'))).toHaveLength(1);
        expect(request.aborts).toBe(0);
        expect(h.load.totalFailed).toBe(0);
        expect(h.scene.cache.json.exists('pokemon_0000_manifest')).toBe(true);
        expect(vi.getTimerCount()).toBe(0);
        manager.destroy();
    });

    it.each(['manifest.json', 'AnimData.xml', 'Idle-Anim.json', 'Idle-Anim.png', 'Idle-Shadow.json', 'Idle-Shadow.png'])(
        'bounds a silent required %s and leaves intended readiness false', async suffix => {
            vi.useFakeTimers();
            const h = harness();
            const manifest = structuredClone(manifest0285);
            Object.assign(manifest.variants['0000'].animations['Idle'].files, {
                Shadow: { image: 'Idle-Shadow.png', json: 'Idle-Shadow.json' },
            });
            const manager = new PokemonSpriteManager(h.scene, '0285', { animations: ['Idle'] });
            let pending: Promise<void>;
            if (suffix === 'manifest.json') pending = manager.loadManifest();
            else {
                h.scene.cache.json.add('pokemon_0285_manifest', manifest);
                pending = manager.initialize();
            }
            const rejected = expect(pending).rejects.toThrow(new RegExp(`(image|json|xml):.*timeout`));
            const withheld = DeferredXHR.requests.find(request => request.responseURL.endsWith(suffix))!;
            const lateLoad = withheld.onload;
            const lateError = withheld.onerror;
            for (const request of DeferredXHR.requests) {
                expect(request.timeout).toBe(20_000);
                if (request !== withheld) request.succeed(request.responseURL.endsWith('.xml') ? animXML : atlasJSON);
            }
            for (const image of DeferredImage.images) image.decodeSuccess();
            for (const file of [...h.load.inflight, ...h.load.queue]) {
                expect(file.retryAttempts).toBe(0);
                expect(file.xhrSettings.timeout).toBe(20_000);
            }
            expect(manager.isReady()).toBe(false);
            await vi.advanceTimersByTimeAsync(20_000);
            await rejected;
            expect(withheld.aborts).toBe(1);
            expect(manager.isReady()).toBe(false);
            expect(h.load.inflight.size).toBe(0);
            expect(h.load.queue.size).toBe(0);
            expect(h.load.totalFailed).toBe(1);
            lateLoad?.({ target: withheld }); lateError?.();
            expect(h.load.totalFailed).toBe(1);
            expect(h.textureManager.addAtlas.mock.calls.some(([key]) => key === 'Idle_Anim_0285_0000'))
                .toBe(suffix.includes('Shadow') || suffix === 'AnimData.xml');
            expect(manager.debugLoadSnapshot().outstanding).toEqual([]);
            manager.destroy();
        },
    );

    it('does not spend the transport budget while queued and bounds optional offsets without delaying readiness', async () => {
        vi.useFakeTimers();
        const h = harness();
        const manifest = structuredClone(manifest0285);
        Object.assign(manifest.variants['0000'].animations['Idle'].files, { offset_data: 'Idle-Offsets.json' });
        h.scene.cache.json.add('pokemon_0285_manifest', manifest);
        const manager = new PokemonSpriteManager(h.scene, '0285', { animations: ['Idle'] });
        const start = vi.spyOn(h.load, 'start').mockImplementation(() => h.load);
        const pending = manager.initialize();
        await vi.advanceTimersByTimeAsync(40_000);
        expect(DeferredXHR.requests).toHaveLength(0);
        for (const file of h.load.list) {
            expect(file.xhrSettings.timeout).toBe(20_000);
            expect(file.retryAttempts).toBe(0);
        }
        start.mockRestore(); h.load.start();
        const offset = DeferredXHR.requests.find(request => request.responseURL.endsWith('Offsets.json'))!;
        for (const request of DeferredXHR.requests) {
            if (request !== offset) request.succeed(request.responseURL.endsWith('.xml') ? animXML : atlasJSON);
        }
        DeferredImage.images.forEach(image => image.decodeSuccess());
        await pending;
        expect(manager.isReady()).toBe(true);
        expect(h.load.inflight.size).toBe(1);
        await vi.advanceTimersByTimeAsync(20_000);
        expect(offset.aborts).toBe(1);
        expect(manager.isReady()).toBe(true);
        manager.destroy();
        await Promise.resolve();
        expect(h.textures.size).toBe(0);
        expect(h.load.listenerCount('filecomplete')).toBe(1); // diagnostic observer only
    });

    it.each(['abort', 'error', 'http', 'timeout'] as const)('settles native %s once despite retained callback races', async category => {
        vi.useFakeTimers();
        const h = harness();
        const manager = new PokemonSpriteManager(h.scene, '0285', { animations: ['Idle'] });
        const rejected = expect(manager.loadManifest()).rejects.toThrow(category === 'http' ? 'HTTP error' : category);
        const request = DeferredXHR.requests[0];
        const load = request.onload, error = request.onerror, timeout = request.ontimeout, abort = request.onabort, progress = request.onprogress;
        if (category === 'abort') request.abort();
        else if (category === 'http') request.succeed('', 503);
        else request.fail(category === 'error' ? 'onerror' : 'ontimeout');
        error?.(); timeout?.(); abort?.(); load?.({ target: request }); progress?.();
        await vi.advanceTimersByTimeAsync(40_000);
        await rejected;
        expect(h.load.totalFailed).toBe(1);
        expect(h.load.inflight.size).toBe(0);
        expect(DeferredXHR.requests).toHaveLength(1);
        const retry = manager.loadManifest();
        expect(manager.loadManifest()).toBe(retry);
        DeferredXHR.requests.at(-1)!.succeed(JSON.stringify(manifest0285));
        await retry;
        expect(DeferredXHR.requests).toHaveLength(2);
        expect(vi.getTimerCount()).toBe(0);
        manager.destroy();
    });

    it.each(['open', 'send'] as const)('settles synchronous XHR %s failure through vendor bookkeeping', async method => {
        const h = harness();
        const throwing = vi.spyOn(DeferredXHR.prototype, method).mockImplementation(() => { throw new Error('controlled start failure'); });
        const manager = new PokemonSpriteManager(h.scene, '0285', { animations: ['Idle'] });
        await expect(manager.loadManifest()).rejects.toThrow('start error');
        expect(h.load.totalFailed).toBe(1);
        expect(h.load.inflight.size).toBe(0);
        expect(manager.debugLoadSnapshot().outstanding).toEqual([]);
        throwing.mockRestore();
        const replacement = new PokemonSpriteManager(h.scene, '0285', { animations: ['Idle'] });
        const retry = replacement.loadManifest();
        DeferredXHR.requests.at(-1)!.succeed(JSON.stringify(manifest0285));
        await retry;
        manager.destroy(); replacement.destroy();
    });

    it('ends the transport timer on blob arrival while real decode and publication remain withheld', async () => {
        vi.useFakeTimers();
        const h = harness();
        h.scene.cache.json.add('pokemon_0285_manifest', manifest0285);
        const manager = new PokemonSpriteManager(h.scene, '0285', { animations: ['Idle'] });
        const settled = vi.fn();
        const pending = manager.initialize().then(settled);
        for (const request of DeferredXHR.requests) request.succeed(request.responseURL.endsWith('.xml') ? animXML : atlasJSON);
        await vi.advanceTimersByTimeAsync(40_000);
        expect(settled).not.toHaveBeenCalled();
        expect(manager.isReady()).toBe(false);
        expect(h.load.totalFailed).toBe(0);
        expect(DeferredXHR.requests.every(request => request.aborts === 0)).toBe(true);
        DeferredImage.images[0].decodeSuccess();
        await pending;
        expect(manager.isReady()).toBe(true);
        expect(h.textures.has('Idle_Anim_0285_0000')).toBe(true);
        manager.destroy();
    });

    it('joins guarded Files during image processing without starting another transport deadline', async () => {
        vi.useFakeTimers();
        const h = harness();
        h.scene.cache.json.add('pokemon_0285_manifest', manifest0285);
        const first = new PokemonSpriteManager(h.scene, '0285', { animations: ['Idle'] });
        const one = first.initialize();
        for (const request of DeferredXHR.requests) request.succeed(request.responseURL.endsWith('.xml') ? animXML : atlasJSON);
        const second = new PokemonSpriteManager(h.scene, '0285', { animations: ['Idle'] });
        const two = second.initialize();
        const settled = vi.fn();
        void Promise.all([one, two]).then(settled);
        expect(vi.getTimerCount()).toBe(0);
        await vi.advanceTimersByTimeAsync(40_000);
        expect(settled).not.toHaveBeenCalled();
        expect(h.load.totalFailed).toBe(0);
        expect(DeferredXHR.requests).toHaveLength(3); // XML and the atlas children
        expect(DeferredXHR.requests.every(request => request.aborts === 0)).toBe(true);
        expect(first.isReady()).toBe(false);
        expect(second.isReady()).toBe(false);
        DeferredImage.images[0].decodeSuccess();
        await Promise.all([one, two]);
        expect(first.isReady()).toBe(true);
        expect(second.isReady()).toBe(true);
        expect(h.textures.has('Idle_Anim_0285_0000')).toBe(true);
        first.destroy(); second.destroy();
    });

    it('shares the physical atlas across managers, keeps it alive after one owner cancels, and ignores unrelated silent work', async () => {
        vi.useFakeTimers();
        const h = harness();
        h.scene.cache.json.add('pokemon_0285_manifest', manifest0285);
        const first = new PokemonSpriteManager(h.scene, '0285', { animations: ['Idle'] });
        const second = new PokemonSpriteManager(h.scene, '0285', { animations: ['Idle'] });
        const one = first.initialize();
        const two = second.initialize();
        h.load.addFile(new JSONFile(h.load, 'unrelated', '/unrelated.json'));
        h.events.emit('update');
        expect(DeferredXHR.requests.filter(request => request.responseURL.endsWith('Idle-Anim.png'))).toHaveLength(1);
        first.destroy(); await one;
        expect(first.isReady()).toBe(false);
        for (const request of DeferredXHR.requests) {
            if (!request.responseURL.endsWith('unrelated.json')) request.succeed(request.responseURL.endsWith('.xml') ? animXML : atlasJSON);
        }
        DeferredImage.images[0].decodeSuccess();
        await two;
        expect(second.isReady()).toBe(true);
        expect(h.load.inflight.size).toBe(1);
        expect(DeferredXHR.requests.every(request => request.aborts === 0)).toBe(true);
        second.destroy();
    });
    it('settles real service callers undefined at the withheld Idle image deadline, then permits an explicit retry', async () => {
        vi.useFakeTimers();
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const h = harness();
        h.scene.cache.json.add('pokemon_0285_manifest', manifest0285);
        const service = TestBed.inject(PokemonLoaderService);
        const pending = service.loadPokemon(h.scene, '0285', 'Shroomish');
        await vi.advanceTimersByTimeAsync(0);
        const image = finishCompanions();
        const manager = service.getLoadedPokemon('0285')!.manager!;
        expect(manager.isReady()).toBe(false);
        expect(h.textures.size).toBe(0);
        await vi.advanceTimersByTimeAsync(20_000);
        expect(await pending).toBeUndefined();
        expect(image.aborts).toBe(1);
        expect(manager.isReady()).toBe(false);
        expect(h.textures.size).toBe(0);
        const retry = service.loadPokemon(h.scene, '0285', 'Shroomish');
        DeferredXHR.requests.at(-1)!.succeed(JSON.stringify(manifest0285));
        await vi.advanceTimersByTimeAsync(0);
        finishManagerFiles();
        expect((await retry)?.isReady()).toBe(true);
        expect(h.textures.has('Idle_Anim_0285_0000')).toBe(true);
        service.unloadPokemon('0285');
    });

    it('runs the actual townsfolk row loop through a bounded absent neighbour and settles its tracked lifecycle', async () => {
        vi.useFakeTimers();
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const h = harness();
        h.scene.cache.json.add('pokemon_0285_manifest', manifest0285);
        h.scene.cache.json.add('pokemon_0352_manifest', manifest0285);
        const rendering = fakePhaserScene(manifest0285);
        const service = TestBed.inject(PokemonLoaderService);
        const addInteractable = vi.fn();
        const methods = HubWorldScene.prototype as unknown as Record<string, (...args: any[]) => any>;
        Object.assign(h.scene, {
            add: rendering.scene.add, pokemonLoader: service, hubVisitId: 1, layout: SQUARE_LAYOUT,
            townsfolkRows: [
                { id: 'absent', species: 'Shroomish', dexNo: 285, x: 1, y: 1, facing: 'down', response: { kind: 'talk', sets: [{ lines: ['test'] }] } },
                { id: 'present', species: 'Kecleon', dexNo: 352, x: 2, y: 2, facing: 'down', response: { kind: 'talk', sets: [{ lines: ['test'] }] } },
            ],
            chatterService: { conditions: async () => ({ beats: new Set(), choices: {}, standing: {}, partySpecies: new Set() }) },
            townsfolkLooks: new Map(), addInteractable, watchTownsfolkLines: () => {},
            reportDebugLifecycle: (...args: unknown[]) => methods['reportDebugLifecycle'].apply(h.scene, args),
            createTownsfolkOne: (...args: unknown[]) => methods['createTownsfolkOne'].apply(h.scene, args),
        });
        const loop = methods['createTownsfolk'].call(h.scene) as Promise<void>;
        const tracked = methods['trackDebugLifecycle'].call(h.scene, loop, false, 'townsfolk') as Promise<void>;
        await vi.advanceTimersByTimeAsync(0);
        const image = finishCompanions();
        await vi.advanceTimersByTimeAsync(20_000);
        expect(image.aborts).toBe(1);
        expect(addInteractable).not.toHaveBeenCalled();
        expect(service.debugLoadSnapshots(h.scene).some(entry => entry.cacheKey.startsWith('0352'))).toBe(true);
        finishManagerFiles();
        await tracked;
        expect(service.debugLoadSnapshots(h.scene).find(entry => entry.cacheKey.startsWith('0352'))?.state).toBe('loaded');
        expect(addInteractable).toHaveBeenCalledOnce();
        expect(addInteractable.mock.calls[0][0].key).toContain('present');
        expect((h.scene as unknown as { debugLifecycleWork: Map<unknown, unknown> }).debugLifecycleWork.size).toBe(0);
        service.unloadAllExcept([]);
    });

    it('replaces a cancelled service owner while retaining its shared physical request', async () => {
        vi.useFakeTimers();
        const h = harness();
        h.scene.cache.json.add('pokemon_0285_manifest', manifest0285);
        const service = TestBed.inject(PokemonLoaderService);
        const old = service.loadPokemon(h.scene, '0285', 'Shroomish');
        await vi.advanceTimersByTimeAsync(0);
        const stale = service.getLoadedPokemon('0285')!.manager!;
        service.unloadPokemon('0285');
        expect(await old).toBeUndefined();
        const replacement = service.loadPokemon(h.scene, '0285', 'Shroomish');
        await vi.advanceTimersByTimeAsync(0);
        expect(DeferredXHR.requests.filter(request => request.responseURL.endsWith('Idle-Anim.png'))).toHaveLength(1);
        expect(DeferredXHR.requests.every(request => request.aborts === 0)).toBe(true);
        finishManagerFiles();
        const live = await replacement;
        expect(live?.isReady()).toBe(true);
        expect(live).not.toBe(stale);
        expect(service.getLoadedPokemon('0285')?.manager).toBe(live);
        expect(stale.isReady()).toBe(false);
        expect(stale.debugLoadSnapshot().outstanding).toEqual([]);
        expect(vi.getTimerCount()).toBe(0);
        service.unloadPokemon('0285');
    });

    it.each(['transport', 'decode'] as const)('retires %s on shutdown without aborting unrelated work or publishing into the next visit', async barrier => {
        vi.useFakeTimers();
        const h = harness();
        h.scene.cache.json.add('pokemon_0285_manifest', manifest0285);
        const manager = new PokemonSpriteManager(h.scene, '0285', { animations: ['Idle'] });
        const ready = manager.initialize();
        const rejected = expect(ready).rejects.toThrow('interrupted');
        h.load.addFile(new JSONFile(h.load, 'unrelated', '/unrelated.json'));
        h.events.emit('update');
        const image = finishCompanions();
        const late = image.onload;
        if (barrier === 'decode') image.succeed('controlled bytes');
        const unrelated = DeferredXHR.requests.find(request => request.responseURL.endsWith('/unrelated.json'))!;
        h.events.emit('shutdown');
        await rejected;
        manager.destroy();
        late?.({ target: image });
        for (const decoded of DeferredImage.images) decoded.decodeSuccess();
        await vi.advanceTimersByTimeAsync(40_000);
        expect(h.textures.size).toBe(0);
        expect(manager.isReady()).toBe(false);
        expect(unrelated.aborts).toBe(0);
        expect(image.aborts).toBe(barrier === 'transport' ? 1 : 0);
        expect(vi.getTimerCount()).toBe(0);
        expect(manager.debugLoadSnapshot().outstanding).toEqual([]);
    });

});
