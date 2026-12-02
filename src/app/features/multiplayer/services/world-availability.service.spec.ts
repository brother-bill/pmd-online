import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { WorldDirectory } from '@singularity/pmd-contracts';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { WORLD_UNAVAILABLE_MESSAGE, WORLD_UNAVAILABLE_WHERE, type DirectoryFailureCause } from '../lib/world-availability';
import type { WorldLinkFacts } from '../lib/world-room';
import { PartySessionService, type WorldSessionState } from './party-session.service';
import { WorldAvailabilityService } from './world-availability.service';
import { WorldConfigService } from './world-config.service';
import { WorldDirectoryService, type DirectoryLoadFacts } from './world-directory.service';

/**
 * Zosma's "unavailable" said out loud (owner 2026-12-02): one breadcrumb
 * each time the row goes unavailable, one Sentry warning per cause per
 * session, and a re-check that recovers by itself for what can pass.
 */

const ZOSMA: WorldDirectory = [{ id: 'zosma', name: 'Zosma', population: 3, capacity: 50, open: true }];
const { recheckMinMs, recheckMaxMs } = BALANCE.worldAvailability;

function setup(options: { directoryAnswers?: (WorldDirectory | null)[] } = {}) {
    const answers = [...(options.directoryAnswers ?? [])];
    const session = {
        worldState: signal<WorldSessionState>({ state: 'off' }),
        worldLinkFacts: signal<WorldLinkFacts>({ attempts: 0, lastCloseCode: null }),
        worldRequested: signal('auto'),
        joinWorld: vi.fn((world: string) => {
            session.worldRequested.set(world);
            session.worldState.set({ state: 'connecting' });
            return true;
        }),
    };
    const directory = {
        worlds: signal<WorldDirectory | null>(null),
        lastLoad: signal<DirectoryLoadFacts | null>(null),
        load: vi.fn(async () => {
            const next = answers.length > 0 ? answers.shift()! : null;
            directory.worlds.set(next);
            directory.lastLoad.set({
                failure: next === null ? (directory.lastLoad()?.failure ?? 'directory-timeout') : null,
                attempts: 2,
                durationMs: 4000,
                at: Date.now(),
            });
            return next;
        }),
    };
    const crash = {
        connectivityBreadcrumb: vi.fn(),
        captureMessage: vi.fn(),
        reportRejection: vi.fn(() => (error: unknown) => { throw error; }),
    };
    TestBed.configureTestingModule({
        providers: [
            { provide: PartySessionService, useValue: session },
            { provide: WorldDirectoryService, useValue: directory },
            { provide: PmdAuthService, useValue: { isSignedIn: signal(true) } },
            { provide: WorldConfigService, useValue: { configured: () => true, ticketsWithoutSession: () => false } },
            { provide: CrashReportService, useValue: crash },
        ],
    });
    const service = TestBed.inject(WorldAvailabilityService);
    service.start();
    const flush = () => TestBed.tick();
    /** The directory's last load failed this way, with nothing recent to show. */
    const directoryFailed = (failure: DirectoryFailureCause, durationMs = 4000) => {
        directory.worlds.set(null);
        directory.lastLoad.set({ failure, attempts: 2, durationMs, at: Date.now() });
        flush();
    };
    const lose = (reason: 'lost' | 'moved' | 'unavailable', facts: WorldLinkFacts = { attempts: 6, lastCloseCode: 1006 }) => {
        session.worldLinkFacts.set(facts);
        session.worldState.set({ state: 'lost', reason });
        flush();
    };
    return { service, session, directory, crash, flush, directoryFailed, lose };
}

describe('WorldAvailabilityService', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    it.each([
        ['directory-timeout'],
        ['directory-http-502'],
        ['directory-parse'],
        ['directory-network'],
    ] as const)('reports %s once, with the directory facts, and a breadcrumb', failure => {
        const { crash, directoryFailed } = setup();
        directoryFailed(failure, 4012);
        expect(crash.captureMessage).toHaveBeenCalledTimes(1);
        const [message, context] = crash.captureMessage.mock.calls[0] as [string, { tags: Record<string, string>; fingerprint: string[]; level: string }];
        expect(message).toBe(WORLD_UNAVAILABLE_MESSAGE);
        expect(context.level).toBe('warning');
        expect(context.fingerprint).toEqual([WORLD_UNAVAILABLE_WHERE, failure]);
        expect(context.tags).toEqual({
            where: WORLD_UNAVAILABLE_WHERE,
            cause: failure,
            reason: 'none',
            close_code: 'none',
            attempts: '2',
            directory_ms: '4012',
            online: String(navigator.onLine),
        });
        expect(crash.connectivityBreadcrumb).toHaveBeenCalledWith({
            event: 'world-unavailable',
            attempt: 2,
            facts: { cause: failure, world_reason: 'none', close_code: 'none', directory_ms: '4012', online: String(navigator.onLine) },
        });
    });

    it('reports socket-lost with the room’s close code and attempts', () => {
        const { crash, lose } = setup();
        lose('lost', { attempts: 6, lastCloseCode: 1006 });
        expect(crash.captureMessage).toHaveBeenCalledWith(WORLD_UNAVAILABLE_MESSAGE, expect.objectContaining({
            tags: expect.objectContaining({ cause: 'socket-lost', reason: 'lost', close_code: '1006', attempts: '6' }),
        }));
    });

    it('reports banned, and never re-checks a ban', async () => {
        const { crash, session, directory, flush } = setup();
        session.worldState.set({ state: 'refused', reason: 'banned' });
        flush();
        expect(crash.captureMessage).toHaveBeenCalledWith(WORLD_UNAVAILABLE_MESSAGE, expect.objectContaining({
            tags: expect.objectContaining({ cause: 'banned', reason: 'banned' }),
        }));
        await vi.advanceTimersByTimeAsync(recheckMaxMs * 4);
        expect(directory.load).not.toHaveBeenCalled();
        expect(session.joinWorld).not.toHaveBeenCalled();
    });

    it('sends each cause to Sentry once a session, and a breadcrumb every time', () => {
        const { crash, session, flush, lose } = setup();
        lose('lost');
        session.worldState.set({ state: 'connecting' });
        flush();
        lose('lost');
        expect(crash.captureMessage).toHaveBeenCalledTimes(1);
        expect(crash.connectivityBreadcrumb).toHaveBeenCalledTimes(2);
        session.worldState.set({ state: 'refused', reason: 'banned' });
        flush();
        expect(crash.captureMessage).toHaveBeenCalledTimes(2);
    });

    it('says nothing when the row does not say unavailable', () => {
        const { crash, session, directory, flush } = setup();
        session.worldState.set({ state: 'refused', reason: 'full' });
        flush();
        session.worldState.set({ state: 'in' });
        // A stale directory through a failed load is not unavailable.
        directory.worlds.set(ZOSMA);
        directory.lastLoad.set({ failure: 'directory-timeout', attempts: 2, durationMs: 4000, at: 0 });
        session.worldState.set({ state: 'off' });
        flush();
        expect(crash.captureMessage).not.toHaveBeenCalled();
        expect(crash.connectivityBreadcrumb).not.toHaveBeenCalled();
    });

    it('re-checks the directory after 15 s, backing off to 60 s, and recovers by itself', async () => {
        const { service, directory, directoryFailed } = setup({ directoryAnswers: [null, null, null, ZOSMA] });
        directoryFailed('directory-timeout');
        expect(service.cause()).toBe('directory-timeout');
        await vi.advanceTimersByTimeAsync(recheckMinMs - 1);
        expect(directory.load).toHaveBeenCalledTimes(0);
        await vi.advanceTimersByTimeAsync(1);
        expect(directory.load).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(recheckMinMs * 2);
        expect(directory.load).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(recheckMaxMs - 1);
        expect(directory.load).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(1);
        expect(directory.load).toHaveBeenCalledTimes(3);
        await vi.advanceTimersByTimeAsync(recheckMaxMs);
        expect(directory.load).toHaveBeenCalledTimes(4);
        TestBed.tick();
        expect(service.cause()).toBeNull();
        await vi.advanceTimersByTimeAsync(recheckMaxMs * 3);
        expect(directory.load).toHaveBeenCalledTimes(4);
    });

    it('opens a lost world again once the directory answers, asking for the same world', async () => {
        const { session, directory, flush, lose } = setup({ directoryAnswers: [null, ZOSMA] });
        session.worldRequested.set('chertan');
        lose('lost');
        await vi.advanceTimersByTimeAsync(recheckMinMs);
        expect(directory.load).toHaveBeenCalledTimes(1);
        expect(session.joinWorld).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(recheckMinMs * 2);
        expect(session.joinWorld).toHaveBeenCalledWith('chertan');
        flush();
        // The rejoin is lost again: the backoff goes on from where it was.
        lose('lost');
        await vi.advanceTimersByTimeAsync(recheckMaxMs - 1);
        expect(directory.load).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(1);
        expect(directory.load).toHaveBeenCalledTimes(3);
    });

    it('says nothing while the relay restarts, then reports relay-restart and rejoins when it outlasts its window', async () => {
        const { crash, session, directory, flush } = setup({ directoryAnswers: [ZOSMA] });
        session.worldState.set({ state: 'connecting', restarting: true });
        flush();
        expect(crash.captureMessage).not.toHaveBeenCalled();
        session.worldLinkFacts.set({ attempts: 49, lastCloseCode: 1006 });
        session.worldState.set({ state: 'lost', reason: 'relay-restart' });
        flush();
        expect(crash.captureMessage).toHaveBeenCalledWith(WORLD_UNAVAILABLE_MESSAGE, expect.objectContaining({
            tags: expect.objectContaining({ cause: 'relay-restart', reason: 'relay-restart', attempts: '49', close_code: '1006' }),
            fingerprint: [WORLD_UNAVAILABLE_WHERE, 'relay-restart'],
        }));
        await vi.advanceTimersByTimeAsync(recheckMinMs);
        expect(directory.load).toHaveBeenCalledTimes(1);
        expect(session.joinWorld).toHaveBeenCalledWith('auto');
    });

    it('never rejoins a seat another tab took', async () => {
        const { session, directory, lose } = setup({ directoryAnswers: [ZOSMA] });
        lose('moved');
        await vi.advanceTimersByTimeAsync(recheckMaxMs * 4);
        expect(directory.load).not.toHaveBeenCalled();
        expect(session.joinWorld).not.toHaveBeenCalled();
    });

    it('stops re-checking when the player leaves the world', async () => {
        const { session, directory, flush, lose } = setup();
        lose('lost');
        session.worldState.set({ state: 'off' });
        directory.worlds.set(ZOSMA);
        flush();
        await vi.advanceTimersByTimeAsync(recheckMaxMs * 4);
        expect(directory.load).not.toHaveBeenCalled();
    });
});
