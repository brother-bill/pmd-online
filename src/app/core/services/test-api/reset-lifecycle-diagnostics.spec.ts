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
        expect(entry.owners).toContainEqual({
            key: 'HubWorldScene', visit: 2, active: false, loading: false, cutscene: false, pending: ['ambient props'],
        });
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

    it('caps browser emission and Node retention, marks truncation, and clears evidence between resets', () => {
        const hub = owner('HubWorldScene', false, ['river']);
        const retained = new ResetDiagnostics();
        const publish = vi.fn((message: string) => retained.receive(message));
        const observer = observeResetLifecycle(() => [hub], publish);
        for (let i = 0; i < 200; i++) observer.record('transition', hub);
        observer.close();
        expect(publish).toHaveBeenCalledTimes(RESET_LIFECYCLE_CAP);
        const evidence = retained.snapshot();
        expect(JSON.parse(evidence.at(-1)!.message)).toMatchObject({ event: 'diagnostic cap reached' });
        retained.receive(RESET_LIFECYCLE_PREFIX + '{}');
        retained.receive('[resetGame] wipe');
        expect(retained.snapshot()).toHaveLength(RESET_LIFECYCLE_CAP);
        retained.clear();
        expect(retained.snapshot()).toEqual([]);
        retained.receive(RESET_LIFECYCLE_PREFIX + '{}');
        expect(retained.snapshot()).toHaveLength(1);
    });
});
