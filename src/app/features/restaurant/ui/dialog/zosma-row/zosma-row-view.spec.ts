import type { WorldDirectory } from '@singularity/pmd-contracts';
import type { WorldSessionState } from '../../../../multiplayer/services/party-session.service';
import {
    worldUnavailableCause,
    type DirectoryFailureCause,
} from '../../../../multiplayer/lib/world-availability';
import {
    autoWorld,
    worldClosed,
    worldCountTone,
    worldFull,
    worldHasRoom,
    worldList,
    worldListHome,
    zosmaRowView,
    zosmaShown,
    type ZosmaRowInput,
} from './zosma-row-view';

/**
 * Every face of the Zosma row (doc 50 §7.3, §12), one line each. The row is
 * a pure function of the session's `worldState()`, the directory and the
 * sign-in state, so nothing here opens a socket.
 */

const ZOSMA = { id: 'zosma', name: 'Zosma', population: 23, capacity: 50, open: true };
/**
 * A full world as the relay sends it: `open` is false at the cap
 * (`WorldRegistry.directoryWith`, apps/pmd-world), which is what made a
 * full Zosma vanish from the list (owner 2026-12-09).
 */
const ZOSMA_FULL = { ...ZOSMA, population: 50, open: false };
const CHERTAN = { id: 'chertan', name: 'Chertan', population: 4, capacity: 50, open: true };

function input(overrides: Partial<ZosmaRowInput>): ZosmaRowInput {
    return {
        configured: true,
        signedIn: true,
        state: { state: 'off' },
        worldId: null,
        rosterSize: 0,
        directory: [ZOSMA],
        requested: 'auto',
        partyWorld: null,
        ...overrides,
    };
}

function view(overrides: Partial<ZosmaRowInput>) {
    return zosmaRowView(input(overrides));
}

/** The list of worlds for the same input as `view`. */
function list(overrides: Partial<ZosmaRowInput>) {
    const row = input(overrides);
    return worldList(row, zosmaRowView(row));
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

    it('says full, not hidden, when every world is full before a join (each arrives as open: false)', () => {
        expect(view({ directory: [ZOSMA_FULL, { ...CHERTAN, population: 50, open: false }] })).toEqual({
            kind: 'full',
            name: 'Zosma',
            next: null,
        });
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
        // A world the directory does not list is named from its id.
        expect(view({ directory, state: { state: 'refused', reason: 'version' }, requested: 'regulus' })).toEqual({
            kind: 'update',
            name: 'Regulus',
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

describe('the list of worlds (owner 2026-12-09: every world, one Join each)', () => {
    const DENEBOLA = { id: 'denebola', name: 'Denebola', population: 0, capacity: 50, open: true };
    const CLOSED = { ...CHERTAN, open: false };

    it('tells full from closed: full is the cap, whatever open says', () => {
        expect(worldFull(ZOSMA_FULL)).toBe(true);
        expect(worldClosed(ZOSMA_FULL)).toBe(false);
        expect(worldFull({ ...ZOSMA_FULL, open: true })).toBe(true);
        expect(worldClosed(CLOSED)).toBe(true);
        expect(worldFull(CLOSED)).toBe(false);
        expect(worldClosed(ZOSMA)).toBe(false);
    });

    it('is empty (null) with no directory, a failed one, or none listed', () => {
        expect(list({ directory: undefined })).toBeNull();
        expect(list({ directory: null })).toBeNull();
        expect(list({ directory: [] })).toBeNull();
        expect(view({ directory: [] })).toEqual({ kind: 'hidden' });
    });

    it('lists one world on its own, recommended, so its entry is its one Join', () => {
        expect(list({ directory: [ZOSMA] })).toEqual([
            { id: 'zosma', name: 'Zosma', population: 23, capacity: 50, state: 'join', recommended: true, party: 0 },
        ]);
        expect(list({ directory: [ZOSMA], state: { state: 'in' }, worldId: 'zosma', rosterSize: 23 })).toEqual([
            { id: 'zosma', name: 'Zosma', population: 23, capacity: 50, state: 'here', recommended: false, party: 0 },
        ]);
    });

    it('keeps a full Zosma beside Chertan (the relay sends it open: false), marked Full', () => {
        expect(list({ directory: [ZOSMA_FULL, CHERTAN] })).toEqual([
            { id: 'zosma', name: 'Zosma', population: 50, capacity: 50, state: 'full', recommended: false, party: 0 },
            { id: 'chertan', name: 'Chertan', population: 4, capacity: 50, state: 'join', recommended: true, party: 0 },
        ]);
    });

    it('keeps a closed world, marked Closed and never recommended', () => {
        expect(list({ directory: [ZOSMA, CLOSED] })).toEqual([
            { id: 'zosma', name: 'Zosma', population: 23, capacity: 50, state: 'join', recommended: true, party: 0 },
            { id: 'chertan', name: 'Chertan', population: 4, capacity: 50, state: 'closed', recommended: false, party: 0 },
        ]);
    });

    it('lists every world in the directory’s order, the fullest with room recommended, once', () => {
        const entries = list({ directory: [ZOSMA_FULL, CHERTAN, DENEBOLA, { ...DENEBOLA, id: 'algieba', name: 'Algieba', open: false }] })!;
        expect(entries.map(entry => [entry.id, entry.state])).toEqual([
            ['zosma', 'full'],
            ['chertan', 'join'],
            ['denebola', 'join'],
            ['algieba', 'closed'],
        ]);
        expect(entries.filter(entry => entry.recommended).map(entry => entry.id)).toEqual(['chertan']);
        // Recommended is the world a plain Join would land in.
        expect(view({ directory: [ZOSMA_FULL, CHERTAN, DENEBOLA] })).toMatchObject({ kind: 'join', worldId: 'chertan' });
    });

    it('lists every world as Full when none has room, none recommended', () => {
        const entries = list({ directory: [ZOSMA_FULL, { ...CHERTAN, population: 50, open: false }] })!;
        expect(entries.map(entry => entry.state)).toEqual(['full', 'full']);
        expect(entries.some(entry => entry.recommended)).toBe(false);
    });

    it('marks the world the player is in by its roster count, offers Switch to the others, recommends none', () => {
        expect(
            list({ directory: [ZOSMA, CHERTAN], state: { state: 'in' }, worldId: 'chertan', rosterSize: 6 }),
        ).toEqual([
            { id: 'zosma', name: 'Zosma', population: 23, capacity: 50, state: 'switch', recommended: false, party: 0 },
            { id: 'chertan', name: 'Chertan', population: 6, capacity: 50, state: 'here', recommended: false, party: 0 },
        ]);
        expect(
            list({ directory: [ZOSMA_FULL, CHERTAN], state: { state: 'in' }, worldId: 'chertan', rosterSize: 4 })?.[0]
                .state,
        ).toBe('full');
    });

    it('adds a world joined by name that the directory does not list', () => {
        expect(
            list({ directory: [ZOSMA], state: { state: 'in' }, worldId: 'regulus', rosterSize: 2 }),
        ).toEqual([
            { id: 'zosma', name: 'Zosma', population: 23, capacity: 50, state: 'switch', recommended: false, party: 0 },
            // Not listed, so named from its id, as the head line names it.
            { id: 'regulus', name: 'Regulus', population: 2, capacity: 50, state: 'here', recommended: false, party: 0 },
        ]);
    });

    it('recommends the next world with room when a join is refused as full', () => {
        const entries = list({ directory: [ZOSMA_FULL, CHERTAN], state: { state: 'refused', reason: 'full' }, requested: 'zosma' });
        expect(entries?.map(entry => [entry.state, entry.recommended])).toEqual([
            ['full', false],
            ['join', true],
        ]);
    });

    it('is not there while connecting, signed out or unavailable', () => {
        const directory: WorldDirectory = [ZOSMA, CHERTAN];
        expect(list({ directory, state: { state: 'connecting' } })).toBeNull();
        expect(list({ directory, signedIn: false })).toBeNull();
        expect(list({ directory, state: { state: 'lost', reason: 'lost' } })).toBeNull();
        expect(list({ directory, state: { state: 'refused', reason: 'version' } })).toBeNull();
    });

    it('rests its cursor on the recommended world, else the one the player is in, else the first', () => {
        expect(worldListHome(list({ directory: [ZOSMA_FULL, CHERTAN] })!)).toBe(1);
        expect(worldListHome(list({ directory: [ZOSMA, CHERTAN], state: { state: 'in' }, worldId: 'chertan', rosterSize: 4 })!)).toBe(1);
        expect(worldListHome(list({ directory: [ZOSMA_FULL, { ...CHERTAN, population: 50, open: false }] })!)).toBe(0);
    });
});

describe('the party’s world (doc 50 §7a.2, #6464)', () => {
    const CLOSED = { ...CHERTAN, open: false };
    const CHERTAN_FULL = { ...CHERTAN, population: 50, open: false };
    const inZosma = { state: { state: 'in' } as const, worldId: 'zosma', rosterSize: 23 };
    const partyIn = (worldId: string, members = 2) => ({ worldId, members });

    it('recommends the party’s world outside a world when it has room, and a plain Join lands there', () => {
        const row = { directory: [ZOSMA, CHERTAN], partyWorld: partyIn('chertan') };
        expect(view(row)).toEqual({ kind: 'join', worldId: 'chertan', name: 'Chertan', population: 4, capacity: 50 });
        expect(list(row)!.filter(entry => entry.recommended).map(entry => entry.id)).toEqual(['chertan']);
    });

    it('recommends auto’s pick (the fullest with room) when the party has no world', () => {
        expect(view({ directory: [ZOSMA, CHERTAN] })).toMatchObject({ kind: 'join', worldId: 'zosma' });
        expect(list({ directory: [ZOSMA, CHERTAN] })!.filter(entry => entry.recommended).map(entry => entry.id)).toEqual([
            'zosma',
        ]);
    });

    it('falls back to auto’s pick when the party’s world is full, closed or not listed', () => {
        for (const directory of [[ZOSMA, CHERTAN_FULL], [ZOSMA, CLOSED], [ZOSMA]]) {
            expect(view({ directory, partyWorld: partyIn('chertan') })).toMatchObject({ kind: 'join', worldId: 'zosma' });
        }
    });

    it('asks for the party’s world by id before the directory answers', () => {
        expect(view({ directory: undefined, partyWorld: partyIn('chertan') })).toEqual({
            kind: 'join',
            worldId: 'chertan',
            name: 'Chertan',
            population: null,
            capacity: 50,
        });
        expect(view({ directory: undefined })).toMatchObject({ worldId: null, name: 'Zosma' });
    });

    it('offers the party’s world as the next after a refused join, when it has room', () => {
        const denebola = { id: 'denebola', name: 'Denebola', population: 1, capacity: 50, open: true };
        expect(
            view({
                directory: [ZOSMA_FULL, CHERTAN, denebola],
                state: { state: 'refused', reason: 'full' },
                requested: 'zosma',
                partyWorld: partyIn('denebola'),
            }),
        ).toMatchObject({ kind: 'full', next: { id: 'denebola' } });
    });

    it('offers the move from another world when the party’s world has room', () => {
        expect(view({ ...inZosma, directory: [ZOSMA, CHERTAN], partyWorld: partyIn('chertan') })).toEqual({
            kind: 'in',
            name: 'Zosma',
            population: 23,
            capacity: 50,
            party: { worldId: 'chertan', name: 'Chertan', state: 'move' },
        });
        // A move is offered from inside a world only, never as a recommendation.
        expect(list({ ...inZosma, directory: [ZOSMA, CHERTAN], partyWorld: partyIn('chertan') })!.some(e => e.recommended)).toBe(
            false,
        );
    });

    it('offers no move when the party’s world is ours, closed or unlisted, and only says so when it is full', () => {
        expect(view({ ...inZosma, directory: [ZOSMA, CHERTAN], partyWorld: partyIn('zosma', 3) })).not.toHaveProperty('party');
        expect(view({ ...inZosma, directory: [ZOSMA, CLOSED], partyWorld: partyIn('chertan') })).not.toHaveProperty('party');
        expect(view({ ...inZosma, directory: [ZOSMA], partyWorld: partyIn('chertan') })).not.toHaveProperty('party');
        expect(view({ ...inZosma, directory: undefined, partyWorld: partyIn('chertan') })).not.toHaveProperty('party');
        expect(view({ ...inZosma, directory: [ZOSMA, CHERTAN_FULL], partyWorld: partyIn('chertan') })).toMatchObject({
            party: { worldId: 'chertan', name: 'Chertan', state: 'full' },
        });
        expect(view({ ...inZosma, directory: [ZOSMA, CHERTAN] })).not.toHaveProperty('party');
    });

    it('carries a move under way in place of the offer, and a refused one beside it', () => {
        const row = { ...inZosma, directory: [ZOSMA, CHERTAN], partyWorld: partyIn('chertan') };
        const moving = view({ ...row, move: { to: 'chertan', state: 'moving' } });
        expect(moving).toMatchObject({ move: { name: 'Chertan', state: 'moving' } });
        expect(moving).not.toHaveProperty('party');
        expect(view({ ...row, move: { to: 'chertan', state: 'full' } })).toMatchObject({
            party: { state: 'move' },
            move: { name: 'Chertan', state: 'full' },
        });
        expect(view({ ...row, move: { to: 'chertan', state: 'failed' } })).toMatchObject({ move: { state: 'failed' } });
    });

    it('counts the party on its world’s entry only, ourselves included when we are there', () => {
        const parties = (overrides: Partial<ZosmaRowInput>) =>
            list({ directory: [ZOSMA, CHERTAN], ...overrides })!.map(entry => [entry.id, entry.party]);
        expect(parties({ partyWorld: partyIn('chertan') })).toEqual([['zosma', 0], ['chertan', 2]]);
        expect(parties({ ...inZosma, partyWorld: partyIn('zosma', 3) })).toEqual([['zosma', 3], ['chertan', 0]]);
        expect(parties({})).toEqual([['zosma', 0], ['chertan', 0]]);
        // A world joined by name, unlisted, still carries the party there.
        expect(
            list({ directory: [ZOSMA], state: { state: 'in' }, worldId: 'regulus', rosterSize: 2, partyWorld: partyIn('regulus') })!
                .map(entry => [entry.id, entry.party]),
        ).toEqual([['zosma', 0], ['regulus', 2]]);
    });

    it('has room below the cap and not closed', () => {
        expect(worldHasRoom(CHERTAN)).toBe(true);
        expect(worldHasRoom(CHERTAN_FULL)).toBe(false);
        expect(worldHasRoom(CLOSED)).toBe(false);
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
