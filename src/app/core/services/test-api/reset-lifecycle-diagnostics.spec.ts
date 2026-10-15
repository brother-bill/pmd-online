import { describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);
import Phaser from 'phaser';
import { observeResetLifecycle, RESET_LIFECYCLE_CAP, RESET_LIFECYCLE_PREFIX } from './reset-lifecycle-diagnostics';
import type { ResetLifecycleOwner } from './reset-lifecycle-diagnostics';
import { ResetDiagnostics } from '../../../../../e2e/helpers/reset-diagnostics';

function owner(key: string, active: boolean, pending: string[]): ResetLifecycleOwner {
    return {
        scene: { key, isActive: () => active },
        load: Object.assign(new Phaser.Events.EventEmitter(), { isLoading: () => false }),
        events: new Phaser.Events.EventEmitter(),
        debugLifecycleTasks: pending,
        debugLifecycleVisit: 2,
    };
}

describe('reset lifecycle retained diagnostics', () => {
    it('captures inactive outstanding owners before awaiting and retains transitions after page teardown', () => {
        const hub = owner('HubWorldScene', false, ['ambient props']);
        const room = owner('HomeRoomScene', true, ['create']);
        const owners = [hub, room];
        const retained = new ResetDiagnostics();
        const messages: string[] = [];
        const observer = observeResetLifecycle(() => owners, message => { messages.push(message); retained.receive(message); });
        const entry = JSON.parse(messages[0].slice(RESET_LIFECYCLE_PREFIX.length)) as { owners: unknown[] };
        expect(entry.owners).toContainEqual(expect.objectContaining({
            key: 'HubWorldScene', visit: 2, active: false, loading: false, cutscene: false, pending: ['ambient props'],
        }));
        // New owners are discovered at a real ownership event, with no timer.
        const incoming = owner('PlotScene', true, ['pre-create']);
        owners.push(incoming);
        (room.events as Phaser.Events.EventEmitter).emit('debug-lifecycle', { event: 'shutdown', visit: 2 });
        (incoming.load as Phaser.Events.EventEmitter).emit('start');
        hub.debugLifecycleTasks = [];
        (hub.events as Phaser.Events.EventEmitter).emit('debug-lifecycle', { event: 'resolved: ambient props', visit: 1 });
        observer.close();
        const before = retained.snapshot();
        expect(before.map(entry => JSON.parse(entry.message) as { event: string }).map(entry => entry.event))
            .toEqual(['settlement entry', 'shutdown', 'loader start', 'resolved: ambient props', 'settlement exit']);
        expect(JSON.parse(before[3].message)).toMatchObject({ trigger: 'HubWorldScene', taskVisit: 1 });
        // Detached listeners cannot emit after settlement. Node owns the evidence.
        (incoming.load as Phaser.Events.EventEmitter).emit('complete');
        owners.length = 0;
        expect(retained.snapshot()).toEqual(before);
        expect(entry.owners).toContainEqual(expect.objectContaining({ pending: ['ambient props'] }));
    });

    it('bounds Node history while retaining entry and final ownership after a noisy stream', () => {
        const hub = owner('HubWorldScene', false, ['river']);
        const retained = new ResetDiagnostics();
        const publish = vi.fn((message: string) => retained.receive(message));
        const observer = observeResetLifecycle(() => [hub], publish);
        for (let i = 0; i < 200; i++) observer.record('transition', hub);
        observer.close();
        expect(publish).toHaveBeenCalledTimes(202);
        const evidence = retained.snapshot();
        expect(JSON.parse(evidence.at(-1)!.message)).toMatchObject({ event: 'settlement exit' });
        expect(evidence[0].discarded).toBe(202 - RESET_LIFECYCLE_CAP);
        expect(JSON.parse(evidence[0].message)).toMatchObject({ event: 'settlement entry' });
        retained.receive('[resetGame] wipe');
        expect(retained.snapshot()).toHaveLength(RESET_LIFECYCLE_CAP);
        retained.clear();
        expect(retained.snapshot()).toEqual([]);
        retained.receive(RESET_LIFECYCLE_PREFIX + '{}');
        expect(retained.snapshot()).toHaveLength(1);
    });
});


it('captures an existing pass, sanitized files, unrelated errors and subsequent observed passes, then detaches', () => {
    const hub = owner('HubWorldScene', true, ['create']);
    const emitter = hub.load as Phaser.Events.EventEmitter;
    const file = { key: 'unrelated-atlas', type: 'image', state: 12,
        src: 'https://user:secret@assets.test/sprites/0025/manifest.json?token=secret#x',
        xhrLoader: { readyState: 2, status: 0 } };
    Object.assign(hub.load!, { isLoading: () => true, state: 1,
        inflight: new Set([file]), queue: new Set([file]),
        list: new Set(Array.from({ length: 30 }, (_, index) => ({ ...file, key: `queued-${index}` }))) });
    const retained = new ResetDiagnostics();
    const observer = observeResetLifecycle(() => [hub], message => retained.receive(message),
        () => [{ consumer: 'service cache entry', cacheKey: '0025' }]);
    const first = JSON.parse(retained.snapshot()[0].message);
    expect(first.owners[0].loader).toMatchObject({ observedPass: 0, runningBeforeAttachment: true,
        inflight: { files: [{ key: 'unrelated-atlas', path: '/sprites/0025/manifest.json', xhr: { readyState: 2, status: 0 } }] },
        list: { total: 30, truncated: 6 },
        processing: { total: 1, truncated: 0, files: [{ key: 'unrelated-atlas' }] } });
    emitter.emit('loaderror', file);
    emitter.emit('complete');
    emitter.emit('start');
    (hub.events as Phaser.Events.EventEmitter).emit('destroy');
    const before = retained.snapshot();
    expect(JSON.parse(before[1].message).file.key).toBe('unrelated-atlas');
    expect(JSON.parse(before[3].message).owners[0].loader).toMatchObject({ observedPass: 1, runningBeforeAttachment: false });
    expect(JSON.stringify(before)).not.toContain('secret');
    expect(first.owners[0].loader).not.toHaveProperty('maxRetries');
    expect(first.owners[0].loader.inflight.files[0]).not.toHaveProperty('retryAttempts');
    expect(first.owners[0].loader.inflight.files[0]).not.toHaveProperty('useImageElementLoad');
    observer.close();
    const closed = retained.snapshot();
    emitter.emit('filecomplete', 'late', 'json', { privateResponse: true });
    observer.record('late');
    expect(retained.snapshot()).toEqual(closed);
});

it('copies transport mode and actual XHR scalars without reading bodies or settings credentials', () => {
    const hub = owner('HubWorldScene', true, ['townsfolk']);
    const xhr = {
        readyState: 1, status: 0, timeout: 0, responseType: 'blob',
        get response() { throw new Error('must not read body'); },
        get responseText() { throw new Error('must not read text'); },
    };
    const settings = {
        timeout: 0,
        get headers() { throw new Error('must not read headers'); },
        get password() { throw new Error('must not read credentials'); },
    };
    const file = { key: 'Idle_Anim_0285_0000', type: 'image', state: 11,
        retryAttempts: 2, useImageElementLoad: false,
        src: 'https://user:secret@assets.test/sprites/0285/0000/Idle-Anim.png?token=secret', xhrLoader: xhr };
    Object.assign(hub.load!, { imageLoadType: 'XHR', maxRetries: 2, xhr: settings,
        inflight: new Set([file]),
    });
    const retained = new ResetDiagnostics();
    const observer = observeResetLifecycle(() => [hub], message => retained.receive(message));
    const first = retained.snapshot()[0];
    expect(JSON.parse(first.message)).toMatchObject({ owners: [{ loader: {
        imageLoadType: 'XHR', maxRetries: 2, xhrTimeout: 0,
        inflight: { files: [{ key: 'Idle_Anim_0285_0000', path: '/sprites/0285/0000/Idle-Anim.png',
            retryAttempts: 2, useImageElementLoad: false,
            xhr: { readyState: 1, status: 0, timeout: 0, responseType: 'blob' } }] },
    } }] });
    xhr.readyState = 4;
    xhr.status = 200;
    xhr.timeout = 123;
    xhr.responseType = 'text';
    settings.timeout = 456;
    file.retryAttempts = 0;
    file.useImageElementLoad = true;
    hub.load!.maxRetries = 0;
    expect(retained.snapshot()[0]).toEqual(first);
    expect(first.message).not.toContain('secret');
    observer.record('policy changed');
    expect(JSON.parse(retained.snapshot().at(-1)!.message)).toMatchObject({ owners: [{ loader: {
        maxRetries: 0, inflight: { files: [{ retryAttempts: 0, useImageElementLoad: true }] },
    } }] });
    observer.close();
});
