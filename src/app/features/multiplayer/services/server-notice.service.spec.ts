import { TestBed } from '@angular/core/testing';
import type { ServerNotice } from '@singularity/pmd-contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { ServerNoticeService, serverNoticeEndsAt, serverNoticeMinutes, type ServerNoticeReport } from './server-notice.service';

const { graceMs, tickMs } = BALANCE.serverNotice;
const T0 = Date.parse('2026-12-03T12:00:00.000Z');

/** A restart five minutes from T0, expected to take two. */
function notice(overrides: Partial<ServerNotice> = {}): ServerNotice {
    return {
        id: 'restart-1',
        kind: 'restart',
        startsAt: new Date(T0 + 5 * 60_000).toISOString(),
        seconds: 120,
        release: 'rel-a',
        ...overrides,
    };
}

describe('server notice timing', () => {
    it('ends at startsAt + seconds + the grace', () => {
        expect(serverNoticeEndsAt(notice())).toBe(T0 + 5 * 60_000 + 120_000 + graceMs);
        expect(graceMs).toBe(120_000);
    });

    it('says whole minutes rounded up, never below 1', () => {
        expect(serverNoticeMinutes(notice(), T0)).toBe(5);
        expect(serverNoticeMinutes(notice(), T0 + 1)).toBe(5);
        expect(serverNoticeMinutes(notice(), T0 + 4 * 60_000 + 1)).toBe(1);
        expect(serverNoticeMinutes(notice(), T0 + 10 * 60_000)).toBe(1);
    });
});

describe('ServerNoticeService', () => {
    let markDirty: ReturnType<typeof vi.fn>;
    let service: ServerNoticeService;

    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(T0);
        markDirty = vi.fn();
        TestBed.configureTestingModule({
            providers: [
                { provide: SyncService, useValue: { markDirty } },
                { provide: ServerClock, useValue: { now: () => new Date() } },
            ],
        });
        service = TestBed.inject(ServerNoticeService);
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    const hear = (report: Partial<ServerNoticeReport>) => service.heard({ notice: null, release: 'rel-a', ...report });

    it('shows a notice the heartbeat carries, counting down to it, then says it has begun', () => {
        hear({ notice: notice() });
        expect(service.notice()?.id).toBe('restart-1');
        expect(service.visible()).toBe(true);
        expect(service.started()).toBe(false);
        expect(service.minutes()).toBe(5);

        vi.advanceTimersByTime(2 * 60_000);
        expect(service.minutes()).toBe(3);
        vi.advanceTimersByTime(3 * 60_000);
        expect(service.started()).toBe(true);
        expect(markDirty).not.toHaveBeenCalled();
    });

    it('holds the notice through failed beats (nothing reported) until its end and the grace, then lets the save sync', () => {
        hear({ notice: notice() });
        vi.advanceTimersByTime(5 * 60_000 + 120_000 + graceMs - tickMs);
        expect(service.visible()).toBe(true);
        vi.advanceTimersByTime(tickMs + 1);
        // The tick after the end, not a beat, takes it down.
        vi.advanceTimersByTime(tickMs);
        expect(service.notice()).toBeNull();
        expect(markDirty).toHaveBeenCalledTimes(1);
    });

    it('ends when the answer comes back without it, and a lagging replica does not bring it back', () => {
        hear({ notice: notice() });
        vi.advanceTimersByTime(6 * 60_000);
        hear({ notice: null });
        expect(service.notice()).toBeNull();
        // It had begun: the save owes a push.
        expect(markDirty).toHaveBeenCalledTimes(1);

        hear({ notice: notice() });
        expect(service.notice()).toBeNull();
    });

    it('ends when a different release answers, syncs the save, and the old build answering again changes nothing', () => {
        hear({ notice: notice({ kind: 'update', release: 'rel-b' }) });
        // A deploy's notice names its target: the tab hears the old build all the run-up.
        expect(service.visible()).toBe(true);
        vi.advanceTimersByTime(5 * 60_000 + 30_000);

        hear({ notice: notice({ kind: 'update', release: 'rel-b' }), release: 'rel-b' });
        expect(service.notice()).toBeNull();
        expect(markDirty).toHaveBeenCalledTimes(1);

        // Mid-rollout the old build answers once more, the notice not cleared there yet.
        hear({ notice: notice({ kind: 'update', release: 'rel-b' }), release: 'rel-a' });
        expect(service.notice()).toBeNull();
    });

    it('calls markDirty on a release change even with no notice held', () => {
        hear({});
        expect(markDirty).not.toHaveBeenCalled();
        hear({ release: 'rel-b' });
        expect(markDirty).toHaveBeenCalledTimes(1);
        // An answer naming no release leaves the last one standing.
        hear({ release: null });
        hear({ release: 'rel-b' });
        expect(markDirty).toHaveBeenCalledTimes(1);
    });

    it('ending a notice that never began owes the save nothing', () => {
        hear({ notice: notice() });
        hear({ notice: null });
        expect(service.notice()).toBeNull();
        expect(markDirty).not.toHaveBeenCalled();
    });

    it('never adopts a notice already past its end', () => {
        vi.setSystemTime(T0 + 5 * 60_000 + 120_000 + graceMs + 1);
        hear({ notice: notice() });
        expect(service.notice()).toBeNull();
    });

    it('a new id replaces the old notice', () => {
        hear({ notice: notice() });
        hear({ notice: notice({ id: 'maintenance-2', kind: 'maintenance' }) });
        expect(service.notice()?.id).toBe('maintenance-2');
        // The first is done: it does not come back.
        hear({ notice: notice() });
        expect(service.notice()?.id).not.toBe('restart-1');
    });

    it('dismissal hides this notice only; a new id shows again', () => {
        hear({ notice: notice() });
        service.dismiss();
        expect(service.visible()).toBe(false);
        // Still held: the connection banner still knows the restart is on.
        expect(service.notice()?.id).toBe('restart-1');
        hear({ notice: notice() });
        expect(service.visible()).toBe(false);

        hear({ notice: notice({ id: 'restart-2' }) });
        expect(service.visible()).toBe(true);
    });

    it('stops ticking with no notice held', () => {
        expect(vi.getTimerCount()).toBe(0);
        hear({ notice: notice() });
        expect(vi.getTimerCount()).toBe(1);
        hear({ notice: null });
        expect(vi.getTimerCount()).toBe(0);
    });
});
