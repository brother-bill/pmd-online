import type { WorldDirectory } from '@singularity/pmd-contracts';
import type { WorldSessionState } from '../../../../multiplayer/services/party-session.service';
import {
    worldUnavailableCause,
    type DirectoryFailureCause,
} from '../../../../multiplayer/lib/world-availability';
import { autoWorld, worldCountTone, zosmaRowView, zosmaShown, type ZosmaRowInput } from './zosma-row-view';

/**
 * Every face of the Zosma row (doc 50 §7.3, §12), one line each. The row is
 * a pure function of the session's `worldState()`, the directory and the
 * sign-in state, so nothing here opens a socket.
 */

const ZOSMA = { id: 'zosma', name: 'Zosma', population: 23, capacity: 50, open: true };
const ZOSMA_FULL = { ...ZOSMA, population: 50 };
const CHERTAN = { id: 'chertan', name: 'Chertan', population: 4, capacity: 50, open: true };

function view(overrides: Partial<ZosmaRowInput>) {
    return zosmaRowView({
        configured: true,
        signedIn: true,
        state: { state: 'off' },
        worldId: null,
        rosterSize: 0,
        directory: [ZOSMA],
        requested: 'auto',
        ...overrides,
    });
}

describe('the Zosma row', () => {
    it('does not exist without a configured world', () => {
        expect(view({ configured: false })).toEqual({ kind: 'hidden' });
        expect(view({ configured: false, state: { state: 'in' } })).toEqual({ kind: 'hidden' });
    });

    it('offers "Zosma 23/50" and Join to a signed-in player', () => {
        expect(view({})).toEqual({ kind: 'join', worldId: 'zosma', name: 'Zosma', population: 23, capacity: 50 });
    });

    it('still offers Join before the directory answers, without a count', () => {
        expect(view({ directory: undefined })).toMatchObject({ kind: 'join', name: 'Zosma', population: null });
    });

    it('asks a guest to sign in, before and after a join', () => {
        expect(view({ signedIn: false })).toEqual({ kind: 'sign-in', name: 'Zosma' });
        expect(view({ state: { state: 'refused', reason: 'auth' } })).toEqual({ kind: 'sign-in', name: 'Zosma' });
    });

    it('is hidden when the world is closed to this player (the beta gate, or WORLD_OPEN=false)', () => {
        expect(view({ state: { state: 'refused', reason: 'closed' } })).toEqual({ kind: 'hidden' });
        expect(view({ directory: [{ ...ZOSMA, open: false }] })).toEqual({ kind: 'hidden' });
    });

    it('says full, and offers the next world with room', () => {
        const directory: WorldDirectory = [ZOSMA_FULL, CHERTAN];
        expect(view({ directory, state: { state: 'refused', reason: 'full' }, requested: 'zosma' })).toEqual({
            kind: 'full',
            name: 'Zosma',
            next: CHERTAN,
        });
        // Not yet joined, and the directory already says so.
        expect(view({ directory: [ZOSMA_FULL] })).toEqual({ kind: 'full', name: 'Zosma', next: null });
    });

    it('says every world is full when none has room', () => {
        expect(
            view({ directory: [ZOSMA_FULL, { ...CHERTAN, population: 50 }], state: { state: 'refused', reason: 'full' } }),
        ).toEqual({ kind: 'full', name: 'Zosma', next: null });
    });

    it('says unavailable when the relay is down, unreachable, lost or refuses the account', () => {
        expect(view({ directory: null })).toEqual({ kind: 'unavailable', name: 'Zosma' });
        expect(view({ state: { state: 'lost', reason: 'lost' } })).toEqual({ kind: 'unavailable', name: 'Zosma' });
        expect(view({ state: { state: 'lost', reason: 'unavailable' } })).toMatchObject({ kind: 'unavailable' });
        expect(view({ state: { state: 'refused', reason: 'banned' } })).toMatchObject({ kind: 'unavailable' });
    });

    it('asks an old client to update', () => {
        expect(view({ state: { state: 'refused', reason: 'version' } })).toEqual({ kind: 'update', name: 'Zosma' });
    });

    it('names the world a refusal was about', () => {
        const directory: WorldDirectory = [ZOSMA_FULL, CHERTAN];
        expect(view({ directory, state: { state: 'lost', reason: 'lost' }, requested: 'chertan' })).toEqual({
            kind: 'unavailable',
            name: 'Chertan',
        });
    });

    it('counts the roster, not the directory, once in', () => {
        expect(view({ state: { state: 'in' }, worldId: 'zosma', rosterSize: 24 })).toEqual({
            kind: 'in',
            name: 'Zosma',
            population: 24,
            capacity: 50,
        });
        expect(view({ state: { state: 'connecting' } })).toEqual({ kind: 'connecting', name: 'Zosma' });
    });
});

describe('a relay restart (owner 2026-12-02)', () => {
    it('says the world is restarting, not unavailable, while the room retries', () => {
        expect(view({ state: { state: 'connecting', restarting: true }, requested: 'zosma' })).toEqual({
            kind: 'restarting', name: 'Zosma',
        });
        expect(view({ state: { state: 'connecting' } })).toEqual({ kind: 'connecting', name: 'Zosma' });
    });

    it('falls back to unavailable once the restart outlasts its window', () => {
        expect(view({ state: { state: 'lost', reason: 'relay-restart' } })).toEqual({ kind: 'unavailable', name: 'Zosma' });
    });
});

describe('the row and the "Town world unavailable" report agree', () => {
    it('marks a count kept through a failed load as stale, and only then', () => {
        expect(view({ stale: true })).toEqual({
            kind: 'join', worldId: 'zosma', name: 'Zosma', population: 23, capacity: 50, stale: true,
        });
        expect(view({ stale: false })).not.toHaveProperty('stale');
    });

    it('reports a cause exactly when the row says unavailable, over every state', () => {
        const states: WorldSessionState[] = [
            { state: 'off' },
            { state: 'connecting' },
            { state: 'connecting', restarting: true },
            { state: 'in' },
            ...(['auth', 'full', 'closed', 'version', 'banned'] as const).map(reason => ({ state: 'refused' as const, reason })),
            ...(['moved', 'abuse', 'idle', 'lost', 'unavailable', 'relay-restart'] as const).map(reason => ({ state: 'lost' as const, reason })),
        ];
        // The row's directory, and what the service holds for it.
        const directories: { row: ZosmaRowInput['directory']; worlds: WorldDirectory | null; failure: DirectoryFailureCause | null }[] = [
            { row: undefined, worlds: null, failure: null },
            { row: null, worlds: null, failure: 'directory-timeout' },
            { row: [ZOSMA], worlds: [ZOSMA], failure: null },
            { row: [ZOSMA], worlds: [ZOSMA], failure: 'directory-http-503' },
        ];
        for (const configured of [true, false]) {
            for (const signedIn of [true, false]) {
                for (const state of states) {
                    for (const directory of directories) {
                        const shown = view({ configured, signedIn, state, directory: directory.row }).kind;
                        const cause = worldUnavailableCause({
                            configured, signedIn, state, directory: directory.worlds, directoryFailure: directory.failure,
                        });
                        expect({ configured, signedIn, state, directory, unavailable: cause !== null })
                            .toEqual({ configured, signedIn, state, directory, unavailable: shown === 'unavailable' });
                    }
                }
            }
        }
    });
});

describe('autoWorld', () => {
    it('is the fullest open world that still has room, like hello.world = auto', () => {
        expect(autoWorld([CHERTAN, ZOSMA])).toBe(ZOSMA);
        expect(autoWorld([ZOSMA_FULL, CHERTAN])).toBe(CHERTAN);
        expect(autoWorld([{ ...ZOSMA, open: false }])).toBeNull();
    });
});

describe('zosmaShown (the Tab menu row)', () => {
    it('is off with no world, and off once the beta gate refuses', () => {
        expect(zosmaShown(false, { state: 'off' })).toBe(false);
        expect(zosmaShown(true, { state: 'off' })).toBe(true);
        expect(zosmaShown(true, { state: 'refused', reason: 'full' })).toBe(true);
        expect(zosmaShown(true, { state: 'refused', reason: 'closed' })).toBe(false);
    });
});

describe('worldCountTone (how the head count is colored)', () => {
    it('is muted at 0, the accent with room, and full at or past the cap', () => {
        expect(worldCountTone(0, 50)).toBe('empty');
        expect(worldCountTone(1, 50)).toBe('open');
        expect(worldCountTone(49, 50)).toBe('open');
        expect(worldCountTone(50, 50)).toBe('full');
        expect(worldCountTone(51, 50)).toBe('full');
    });
});
