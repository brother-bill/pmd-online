import type { Loader, Scene } from 'phaser';
import { BALANCE } from '../../../../shared/config/balance.config';

/** Physical work outlives a logical owner (and may be shared by several). */
export interface SpriteResourceRequest {
    result: Promise<void>;
    drained: Promise<void>;
}

interface FileRecord {
    done: Promise<void>;
    stop: () => void;
    error?: Error;
}

const records = new WeakMap<Loader.File, FileRecord>();
const scenes = new WeakMap<object, { live: Set<FileRecord>; stop: () => void }>();

/** Instrument this admitted instance only; leave vendor queue/process transitions intact. */
function protect(scene: Scene, file: Loader.File): FileRecord {
    const existing = records.get(file);
    if (existing) return existing;
    let settle!: () => void;
    const done = new Promise<void>(resolve => { settle = resolve; });
    let timer: ReturnType<typeof setTimeout> | undefined;
    let terminal = false;
    let processed = false;
    let xhr: XMLHttpRequest | undefined;
    let scope = scenes.get(scene.load);
    if (!scope) {
        const live = new Set<FileRecord>();
        const stop = () => {
            for (const record of [...live]) record.stop();
            scenes.delete(scene.load);
        };
        scope = { live, stop };
        scenes.set(scene.load, scope);
        scene.events?.once('shutdown', stop);
        scene.events?.once('destroy', stop);
    }
    const { live, stop } = scope;
    const clearTransport = () => {
        clearTimeout(timer);
        if (xhr) {
            xhr.onload = null;
            xhr.onerror = null;
            xhr.ontimeout = null;
            xhr.onabort = null;
            xhr.onprogress = null;
        }
    };
    const finish = () => {
        if (processed) return;
        processed = true;
        terminal = true;
        clearTransport();
        live.delete(record);
        if (live.size === 0) {
            scene.events?.off('shutdown', stop);
            scene.events?.off('destroy', stop);
            scenes.delete(scene.load);
        }
        settle();
    };
    const fail = (category: string, abort = false, shutdown = false) => {
        if (terminal) return;
        terminal = true;
        record.error = new Error(`Sprite resource failed ${file.type}:${file.key} ${category}`);
        clearTransport();
        if (abort) {
            try { xhr?.abort(); } catch { /* retirement still settles if native abort throws */ }
        }
        try {
            // onError owns nextFile(false); never synthesize COMPLETE or reset the loader.
            if (!shutdown) onError.call(file, xhr!, {} as ProgressEvent);
        } finally { finish(); }
    };
    const record: FileRecord = { done, stop: () => {
        if (!terminal) fail('shutdown', true, true);
        else {
            // Transport already ended: suppress a pending decode publication too.
            file.onProcessComplete = () => {};
            file.onProcessError = () => {};
            finish();
        }
    } };
    records.set(file, record);
    live.add(record);
    file.xhrSettings.timeout = BALANCE.spriteRequestTimeoutMs;
    file.retryAttempts = BALANCE.spriteRequestMaxRetries;
    const load = file.load;
    const onLoad = file.onLoad;
    const onError = file.onError;
    const onProgress = file.onProgress;
    const onProcessComplete = file.onProcessComplete;
    const onProcessError = file.onProcessError;
    file.onProcessComplete = function () {
        if (processed) return;
        try { onProcessComplete.call(this); } finally { finish(); }
    };
    file.onProcessError = function () {
        if (processed) return;
        record.error = new Error(`Sprite resource failed ${file.type}:${file.key} processing error`);
        try { onProcessError.call(this); } finally { finish(); }
    };
    file.onLoad = function (request, event) {
        if (terminal) return;
        terminal = true;
        xhr = request;
        clearTransport();
        const local = request.responseURL && scene.load.localSchemes.some(scheme => request.responseURL.startsWith(scheme));
        if (event.target && (event.target as XMLHttpRequest).status !== 200 && !(local && request.status === 0)) {
            record.error = new Error(`Sprite resource failed ${file.type}:${file.key} HTTP error`);
        }
        onLoad.call(this, request, event);
        if (record.error) finish();
    };
    file.onProgress = event => { if (!terminal) onProgress.call(file, event); };
    file.onError = request => { xhr ??= request; fail('error'); };
    file.load = function () {
        if (terminal) return;
        // Queue admission does not spend the request budget.
        timer = setTimeout(() => fail('timeout', true), BALANCE.spriteRequestTimeoutMs);
        try {
            load.call(this);
            xhr = this.xhrLoader ?? undefined;
            if (!terminal && xhr) {
                xhr.onabort = () => fail('abort');
                xhr.ontimeout = () => fail('timeout');
            }
            if (terminal) clearTransport();
        } catch {
            fail('start error', true);
        }
    };
    return record;
}

/**
 * Queue under a narrow ADD lease, or join the existing concrete Files. All
 * Pokémon producers (the manager and the hub's default-manifest preload) enter
 * here before request start. An in-flight join therefore reuses its FileRecord;
 * it must not start a fresh budget at adoption. Phaser exposes no original send
 * timestamp with which to reconstruct a deadline for an unguarded active File.
 */
export function queueSpriteResource(
    scene: Scene,
    type: 'json' | 'xml' | 'atlas',
    key: string,
    present: () => boolean,
    queue: () => void,
): SpriteResourceRequest {
    if (present()) return { result: Promise.resolve(), drained: Promise.resolve() };
    const owned = new Set<FileRecord>();
    const files = new Set<Loader.File>();
    let resolve!: () => void;
    let reject!: (error: Error) => void;
    const result = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
    let settled = false;
    const cleanup = () => {
        scene.load.off('filecomplete', published);
        scene.load.off('loaderror', failed);
        scene.events?.off('shutdown', shutdown);
        scene.events?.off('destroy', shutdown);
    };
    const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (error) reject(error); else resolve();
    };
    const published = (publishedKey: string, publishedType: string) => {
        if (publishedKey === key && publishedType === (type === 'atlas' ? 'atlasjson' : type)) {
            finish(present() ? undefined : new Error(`Sprite resource failed ${type}:${key} missing after processing`));
        }
    };
    const failed = (file: Loader.File) => {
        if (files.has(file) || (files.size === 0 && file.key === key &&
            (type === 'atlas' ? file.type === 'image' || file.type === 'json' : file.type === type))) {
            const error = records.get(file)?.error ?? new Error(`Sprite resource failed ${file.type}:${key} error`);
            finish(error);
        }
    };
    const shutdown = () => finish(new Error(`Sprite resource failed ${type}:${key} shutdown`));
    scene.load.on('filecomplete', published);
    scene.load.on('loaderror', failed);
    scene.events?.once('shutdown', shutdown);
    scene.events?.once('destroy', shutdown);
    const matches = (file: Loader.File) => file.key === key &&
        (type === 'atlas' ? (file.type === 'image' || file.type === 'json') : file.type === type);
    const join = (file: Loader.File) => {
        if (!matches(file)) return;
        files.add(file);
        owned.add(protect(scene, file));
    };
    const add = (_key: string, _type: string, _loader: Loader.LoaderPlugin, file: Loader.File) => join(file);
    scene.load.on('addfile', add);
    try {
        for (const set of [scene.load.list, scene.load.inflight, scene.load.queue]) {
            set?.forEach((file: Loader.File) => { join(file); });
        }
        if (owned.size === 0) queue();
        if (present()) finish();
    } catch (error) {
        finish(error instanceof Error ? error : new Error(String(error)));
    } finally {
        scene.load.off('addfile', add);
    }
    const drained = owned.size ? Promise.all([...owned].map(record => record.done)).then(() => {
        if (!settled) {
            const error = [...owned].find(record => record.error)?.error;
            finish(error ?? (present() ? undefined : new Error(`Sprite resource failed ${type}:${key} missing after processing`)));
        }
    }) : result.catch(() => {});
    void result.catch(() => {});
    return { result, drained };
}
