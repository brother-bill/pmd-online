export const RESET_LIFECYCLE_PREFIX = '[resetLifecycle] ';
export const RESET_LIFECYCLE_CAP = 64;
const FILE_CAP = 24;

interface Events {
    on(event: string, listener: (...args: any[]) => void): unknown;
    off(event: string, listener: (...args: any[]) => void): unknown;
}
interface FileState {
    key?: string;
    type?: string;
    state?: number;
    retryAttempts?: number;
    useImageElementLoad?: boolean;
    url?: unknown;
    src?: unknown;
    xhrLoader?: { readyState?: number; status?: number; timeout?: number; responseType?: string } | null;
}
interface FileSet { values(): IterableIterator<FileState>; size: number }

export interface ResetLifecycleOwner {
    scene?: { key: string; isActive?: () => boolean };
    load?: Events & {
        isLoading?: () => boolean;
        state?: number;
        imageLoadType?: string;
        maxRetries?: number;
        xhr?: { timeout?: number };
        list?: FileSet | null;
        inflight?: FileSet | null;
        queue?: FileSet | null;
    };
    events?: Events;
    player?: { debugLoadSnapshot?: () => unknown };
    cutsceneActive?: boolean;
    debugLifecycleVisit?: number;
    debugLifecycleTasks?: readonly string[];
    debugLifecycleTaskOwners?: readonly { label: string; visit: number }[];
}

/** Retain paths, never credentials, queries, headers, responses or live File/XHRs. */
function assetPath(value: unknown): string | undefined {
    if (typeof value !== 'string') return undefined;
    if (/^(?:data|blob):/i.test(value)) return undefined;
    try { return new URL(value, 'https://diagnostic.invalid/').pathname; }
    catch { return undefined; }
}
function fileSnapshot(file?: FileState) {
    if (!file) return undefined;
    return {
        key: file.key, type: file.type, state: file.state,
        retryAttempts: file.retryAttempts, useImageElementLoad: file.useImageElementLoad,
        path: assetPath(file.src ?? file.url),
        xhr: file.xhrLoader ? {
            readyState: file.xhrLoader.readyState, status: file.xhrLoader.status,
            timeout: file.xhrLoader.timeout, responseType: file.xhrLoader.responseType,
        } : undefined,
    };
}
function fileSetSnapshot(files?: FileSet | null) {
    const entries: ReturnType<typeof fileSnapshot>[] = [];
    // Phaser 4 uses native Set collections, whose entries is a method.
    // Read at most the retained bound and never retain live File references.
    for (const file of files?.values() ?? []) {
        if (entries.length === FILE_CAP) break;
        entries.push(fileSnapshot(file));
    }
    return {
        total: files?.size ?? entries.length,
        truncated: Math.max(0, (files?.size ?? entries.length) - FILE_CAP),
        files: entries,
    };
}

/** Event-driven evidence with bounded payloads; retention keeps the latest state. */
export function observeResetLifecycle(
    owners: () => readonly ResetLifecycleOwner[],
    publish: (message: string) => void,
    serviceSnapshots: (owner: ResetLifecycleOwner) => readonly unknown[] = () => [],
): { record(event: string, owner?: ResetLifecycleOwner, visit?: number): void; close(): void } {
    const attached = new Map<ResetLifecycleOwner, { pass: number; existing: boolean }>();
    const cleanup: (() => void)[] = [];
    let count = 0;
    let closed = false;
    const record = (event: string, owner?: ResetLifecycleOwner, visit?: number, file?: FileState) => {
        if (closed) return;
        const all = owners();
        for (const candidate of all) attach(candidate);
        publish(RESET_LIFECYCLE_PREFIX + JSON.stringify({
            sequence: ++count, event, trigger: owner?.scene?.key, taskVisit: visit,
            file: fileSnapshot(file),
            ownersTruncated: Math.max(0, all.length - RESET_LIFECYCLE_CAP),
            owners: all.slice(0, RESET_LIFECYCLE_CAP).map(candidate => {
                const cached = serviceSnapshots(candidate);
                return {
                    key: candidate.scene?.key, visit: candidate.debugLifecycleVisit,
                    active: candidate.scene?.isActive?.(), loading: candidate.load?.isLoading?.(),
                    cutscene: candidate.cutsceneActive === true,
                    pending: [...(candidate.debugLifecycleTasks ?? [])].slice(0, FILE_CAP),
                    pendingTruncated: Math.max(0, (candidate.debugLifecycleTasks?.length ?? 0) - FILE_CAP),
                    tasks: candidate.debugLifecycleTaskOwners?.slice(0, FILE_CAP).map(task => ({ ...task })),
                    tasksTruncated: Math.max(0, (candidate.debugLifecycleTaskOwners?.length ?? 0) - FILE_CAP),
                    player: candidate.player?.debugLoadSnapshot?.(),
                    cached: cached.slice(0, FILE_CAP), cachedTruncated: Math.max(0, cached.length - FILE_CAP),
                    loader: {
                        state: candidate.load?.state, observedPass: attached.get(candidate)?.pass,
                        imageLoadType: candidate.load?.imageLoadType,
                        maxRetries: candidate.load?.maxRetries,
                        xhrTimeout: candidate.load?.xhr?.timeout,
                        runningBeforeAttachment: attached.get(candidate)?.existing,
                        list: fileSetSnapshot(candidate.load?.list),
                        inflight: fileSetSnapshot(candidate.load?.inflight),
                        processing: fileSetSnapshot(candidate.load?.queue),
                    },
                };
            }),
        }));
    };
    const attach = (owner: ResetLifecycleOwner) => {
        if (attached.has(owner)) return;
        const passes = { pass: 0, existing: owner.load?.isLoading?.() === true };
        attached.set(owner, passes);
        const listen = (emitter: Events | undefined, event: string, listener: (...args: any[]) => void) => {
            emitter?.on(event, listener);
            cleanup.push(() => { emitter?.off(event, listener); });
        };
        listen(owner.events, 'debug-lifecycle', (change: { event: string; visit: number }) => record(change.event, owner, change.visit));
        for (const event of ['shutdown', 'destroy', 'debug-sprite-ownership']) {
            listen(owner.events, event, () => record(`scene ${event}`, owner));
        }
        for (const event of ['start', 'complete', 'loaderror', 'filecomplete', 'load', 'addfile']) {
            listen(owner.load, event, (...args: unknown[]) => {
                if (event === 'start') { passes.pass++; passes.existing = false; }
                // FILE_COMPLETE carries key/type/data, LOAD and LOAD_ERROR carry a File.
                const file = event === 'filecomplete' ? { key: args[0] as string, type: args[1] as string } :
                    event === 'addfile' ? args[3] as FileState :
                    event === 'loaderror' || event === 'load' ? args[0] as FileState : undefined;
                record(`loader ${event}`, owner, undefined, file);
            });
        }
    };
    record('settlement entry');
    return {
        record,
        close() {
            if (closed) return;
            record('settlement exit');
            closed = true;
            for (const detach of cleanup) detach();
        },
    };
}
