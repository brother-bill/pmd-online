import { BALANCE } from '../../../shared/config/balance.config';
import {
    WORLD_UNAVAILABLE_WHERE,
    isIdleDrop,
    recheckDelayMs,
    recoversOnItsOwn,
    reportsIdleDrop,
    worldUnavailableCause,
    worldUnavailableTags,
    type WorldAvailabilityInput,
} from './world-availability';

/** Why Zosma reads "unavailable", one cause a line (owner 2026-12-02). */
const ZOSMA = [{ id: 'zosma', name: 'Zosma', population: 3, capacity: 50, open: true }];

const cause = (overrides: Partial<WorldAvailabilityInput>) =>
    worldUnavailableCause({
        configured: true,
        signedIn: true,
        state: { state: 'off' },
        directory: ZOSMA,
        directoryFailure: null,
        ...overrides,
    });

describe('worldUnavailableCause', () => {
    it('is socket-lost for any lost world, and banned for a ban', () => {
        expect(cause({ state: { state: 'lost', reason: 'lost' } })).toBe('socket-lost');
        expect(cause({ state: { state: 'lost', reason: 'moved' } })).toBe('socket-lost');
        expect(cause({ state: { state: 'lost', reason: 'unavailable' } })).toBe('socket-lost');
        expect(cause({ state: { state: 'refused', reason: 'banned' } })).toBe('banned');
    });

    it('is relay-restart once a restart outlasts its window, and nothing while it is restarting', () => {
        expect(cause({ state: { state: 'lost', reason: 'relay-restart' } })).toBe('relay-restart');
        expect(cause({ state: { state: 'connecting', restarting: true } })).toBeNull();
        expect(cause({ state: { state: 'connecting', restarting: true }, directory: null, directoryFailure: 'directory-http-502' })).toBeNull();
    });

    it.each(['directory-timeout', 'directory-http-503', 'directory-parse', 'directory-network'] as const)(
        'is %s when the directory failed with nothing recent to show, outside a world',
        failure => {
            expect(cause({ directory: null, directoryFailure: failure })).toBe(failure);
        },
    );

    it('is nothing for a stale directory, a directory never asked, a guest, a world in use or no world', () => {
        expect(cause({ directory: ZOSMA, directoryFailure: 'directory-timeout' })).toBeNull();
        expect(cause({ directory: null, directoryFailure: null })).toBeNull();
        expect(cause({ directory: null, directoryFailure: 'directory-timeout', signedIn: false })).toBeNull();
        expect(cause({ directory: null, directoryFailure: 'directory-timeout', state: { state: 'in' } })).toBeNull();
        expect(cause({ directory: null, directoryFailure: 'directory-timeout', state: { state: 'connecting' } })).toBeNull();
        expect(cause({ state: { state: 'refused', reason: 'full' } })).toBeNull();
        expect(cause({ configured: false, state: { state: 'lost', reason: 'lost' } })).toBeNull();
    });
});

describe('recoversOnItsOwn', () => {
    it('re-checks the directory and a socket the room gave up on', () => {
        expect(recoversOnItsOwn('directory-timeout', { state: 'off' })).toBe(true);
        expect(recoversOnItsOwn('socket-lost', { state: 'lost', reason: 'lost' })).toBe(true);
        expect(recoversOnItsOwn('socket-lost', { state: 'lost', reason: 'unavailable' })).toBe(true);
        expect(recoversOnItsOwn('relay-restart', { state: 'lost', reason: 'relay-restart' })).toBe(true);
    });

    it('never fights a ban, another tab or a kick', () => {
        expect(recoversOnItsOwn('banned', { state: 'refused', reason: 'banned' })).toBe(false);
        expect(recoversOnItsOwn('socket-lost', { state: 'lost', reason: 'moved' })).toBe(false);
        expect(recoversOnItsOwn('socket-lost', { state: 'lost', reason: 'abuse' })).toBe(false);
        expect(recoversOnItsOwn('socket-lost', { state: 'lost', reason: 'idle' })).toBe(false);
    });
});

describe('recheckDelayMs', () => {
    it('waits 15 s, then doubles to a 60 s cap', () => {
        expect(BALANCE.worldAvailability.recheckMinMs).toBe(15_000);
        expect([0, 1, 2, 3, 10, 100].map(recheckDelayMs)).toEqual([15_000, 30_000, 60_000, 60_000, 60_000, 60_000]);
    });
});

describe('worldUnavailableTags', () => {
    it('carries the cause and the moment as closed words and numbers', () => {
        expect(
            worldUnavailableTags('socket-lost', {
                reason: 'lost', lastCloseCode: 1006, attempts: 6, directoryMs: 812.4, online: true, idleDrops: 1,
            }),
        ).toEqual({
            where: WORLD_UNAVAILABLE_WHERE,
            cause: 'socket-lost',
            reason: 'lost',
            close_code: '1006',
            attempts: '6',
            directory_ms: '812',
            online: 'true',
            idle_drops: '1',
        });
    });

    it('tags a restart that outlasted its window relay-restart', () => {
        expect(
            worldUnavailableTags('relay-restart', {
                reason: 'relay-restart', lastCloseCode: 1006, attempts: 49, directoryMs: null, online: true, idleDrops: 0,
            }),
        ).toMatchObject({ cause: 'relay-restart', reason: 'relay-restart', close_code: '1006', attempts: '49' });
    });

    it('says none or unknown for what was never measured, and never passes free text', () => {
        expect(
            worldUnavailableTags('directory-http-503', {
                reason: 'Team Bolt', lastCloseCode: null, attempts: 2, directoryMs: null, online: null, idleDrops: 0,
            }),
        ).toMatchObject({ cause: 'directory-http-503', reason: 'none', close_code: 'none', directory_ms: 'none', online: 'unknown' });
    });
});

describe('isIdleDrop and reportsIdleDrop (Sentry PMD-ONLINE-52/5Q, 2026-12-14)', () => {
    it('is an idle drop only for a world the relay ended idle', () => {
        expect(isIdleDrop('socket-lost', { state: 'lost', reason: 'idle' })).toBe(true);
        expect(isIdleDrop('socket-lost', { state: 'lost', reason: 'lost' })).toBe(false);
        expect(isIdleDrop('socket-lost', { state: 'lost', reason: 'unavailable' })).toBe(false);
        expect(isIdleDrop('socket-lost', { state: 'lost', reason: 'moved' })).toBe(false);
        expect(isIdleDrop('relay-restart', { state: 'lost', reason: 'relay-restart' })).toBe(false);
        expect(isIdleDrop('directory-timeout', { state: 'off' })).toBe(false);
    });

    it('reports an idle drop only from the session\'s idleDropsBeforeReport-th on', () => {
        const n = BALANCE.worldAvailability.idleDropsBeforeReport;
        expect(n).toBeGreaterThan(1);
        expect(reportsIdleDrop(1)).toBe(false);
        expect(reportsIdleDrop(n - 1)).toBe(false);
        expect(reportsIdleDrop(n)).toBe(true);
        expect(reportsIdleDrop(n + 1)).toBe(true);
    });
});
