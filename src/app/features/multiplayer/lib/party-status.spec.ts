import { BALANCE } from '../../../shared/config/balance.config';
import {
    buildPartyStatusRows,
    deriveConnection,
    parsePresenceStatuses,
    type PartyStatusPresence,
    type PeerConnectionMetric,
    type PeerConnectionView,
} from './party-status';

/**
 * The party status model on a fixed clock: every state a row can be in is
 * reached by moving `now`, never by waiting.
 */

const T0 = 1_000_000;

function presence(peerId: string, patch: Partial<PartyStatusPresence> = {}): PartyStatusPresence {
    return {
        peerId,
        name: peerId.toUpperCase(),
        species: 'Pikachu',
        badge: '',
        rankTier: 0,
        location: 'dungeon',
        floor: 3,
        hp: 20,
        maxHp: 40,
        level: 12,
        st: '',
        lastSeen: T0,
        ...patch,
    };
}

describe('deriveConnection', () => {
    const open = (patch: Partial<PeerConnectionMetric> = {}): PeerConnectionMetric => ({
        connected: true,
        connectedAt: T0,
        measuredAt: null,
        rttMs: null,
        ...patch,
    });

    it('is measuring until the first echo, then unavailable once a whole stale window passes', () => {
        expect(deriveConnection(open(), T0)).toEqual({ state: 'measuring', rttMs: null });
        expect(deriveConnection(open(), T0 + BALANCE.partyPingStaleMs - 1).state).toBe('measuring');
        expect(deriveConnection(open(), T0 + BALANCE.partyPingStaleMs)).toEqual({
            state: 'unavailable',
            rttMs: null,
        });
    });

    it('keeps a measured 0 ms apart from "no measurement"', () => {
        const zero = deriveConnection(open({ measuredAt: T0, rttMs: 0 }), T0);
        expect(zero).toEqual({ state: 'connected', rttMs: 0 });
        expect(deriveConnection(open(), T0)).not.toEqual(zero);
    });

    it('goes stale when no echo has landed for the stale window, keeping the OLD number', () => {
        const metric = open({ measuredAt: T0, rttMs: 84 });
        expect(deriveConnection(metric, T0 + BALANCE.partyPingStaleMs - 1)).toEqual({
            state: 'connected',
            rttMs: 84,
        });
        expect(deriveConnection(metric, T0 + BALANCE.partyPingStaleMs)).toEqual({
            state: 'stale',
            rttMs: 84,
        });
    });

    it('reads as poor from exactly partyPingPoorMs, and only while the answer is fresh', () => {
        const at = (rttMs: number) => deriveConnection(open({ measuredAt: T0, rttMs }), T0);
        expect(at(BALANCE.partyPingPoorMs - 1)).toEqual({
            state: 'connected',
            rttMs: BALANCE.partyPingPoorMs - 1,
        });
        expect(at(BALANCE.partyPingPoorMs)).toEqual({ state: 'poor', rttMs: BALANCE.partyPingPoorMs });
        expect(at(BALANCE.partyPingPoorMs * 4).state).toBe('poor');

        // An old slow answer is stale first: "no recent reply" is the worse news.
        const slow = open({ measuredAt: T0, rttMs: BALANCE.partyPingPoorMs + 50 });
        expect(deriveConnection(slow, T0 + BALANCE.partyPingStaleMs - 1).state).toBe('poor');
        expect(deriveConnection(slow, T0 + BALANCE.partyPingStaleMs).state).toBe('stale');
        // …and a closed link is disconnected, however slow it was.
        expect(deriveConnection({ ...slow, connected: false }, T0).state).toBe('disconnected');
        expect(deriveConnection(slow, T0, true).state).toBe('unavailable');
    });

    it('reports disconnected for a closed link or no record at all', () => {
        expect(deriveConnection(undefined, T0).state).toBe('disconnected');
        expect(deriveConnection(open({ connected: false, measuredAt: T0, rttMs: 30 }), T0)).toEqual({
            state: 'disconnected',
            rttMs: 30,
        });
    });

    it('is unavailable for every peer while signaling is down', () => {
        expect(deriveConnection(open({ measuredAt: T0, rttMs: 30 }), T0, true)).toEqual({
            state: 'unavailable',
            rttMs: null,
        });
    });
});

describe('parsePresenceStatuses', () => {
    it('keeps known statuses once each and drops unknown or malformed input', () => {
        expect(parsePresenceStatuses('burn,sleep,burn,notAStatus, poison')).toEqual([
            'burn',
            'sleep',
            'poison',
        ]);
        expect(parsePresenceStatuses('')).toEqual([]);
        expect(parsePresenceStatuses(undefined)).toEqual([]);
        expect(parsePresenceStatuses(7)).toEqual([]);
        expect(parsePresenceStatuses('toString,constructor')).toEqual([]);
    });
});

describe('buildPartyStatusRows', () => {
    const links = new Map<string, PeerConnectionView>();
    const connectionFor = (peerId: string) =>
        links.get(peerId) ?? { state: 'disconnected' as const, rttMs: null };

    beforeEach(() => links.clear());

    // Owner playtest 2026-12-10: Relic Song switched the body and the status
    // portraits kept the old forme. A row's face is the body's forme on a floor.
    it('draws each face in the forme its body is in on a floor, and the base in town', () => {
        const meloetta = { species: 'Meloetta', fm: 'Meloetta-Pirouette' };
        const rows = buildPartyStatusRows({
            self: presence('me', meloetta),
            peers: [
                presence('a', { ...meloetta, name: 'Amy' }),
                presence('b', { ...meloetta, name: 'Bo', location: 'hub' }),
                presence('c', { name: 'Cy', species: 'Meloetta', fm: '' }),
                presence('d', { name: 'Di', fm: 'Meloetta-Pirouette' }),
            ],
            departed: [],
            connectionFor,
            now: T0,
        });
        expect(rows.map(row => [row.name, row.species, row.face])).toEqual([
            ['ME', 'Meloetta', 'Meloetta-Pirouette'],
            ['Amy', 'Meloetta', 'Meloetta-Pirouette'],
            // Presence keeps the last fm after a run: in town it is the base.
            ['Bo', 'Meloetta', 'Meloetta'],
            ['Cy', 'Meloetta', 'Meloetta'],
            // A forme that is not the species' own is ignored.
            ['Di', 'Pikachu', 'Pikachu'],
        ]);
    });

    it('lists us first, then connected peers by name, then the recently departed', () => {
        links.set('b', { state: 'connected', rttMs: 40 });
        links.set('a', { state: 'measuring', rttMs: null });
        const rows = buildPartyStatusRows({
            self: presence('me', { name: 'Me' }),
            peers: [presence('b', { name: 'Zed' }), presence('a', { name: 'Amy' })],
            departed: [
                { presence: presence('old', { name: 'Old' }), leftAt: T0 - 1_000 },
                { presence: presence('new', { name: 'New' }), leftAt: T0 - 10 },
            ],
            connectionFor,
            now: T0,
        });
        expect(rows.map(row => row.name)).toEqual(['Me', 'Amy', 'Zed', 'New', 'Old']);
        expect(rows[0]).toMatchObject({ isSelf: true, connection: null, hpFreshness: 'live' });
        expect(rows[1].connection).toEqual({ state: 'measuring', rttMs: null });
        expect(rows[2].connection).toEqual({ state: 'connected', rttMs: 40 });
        expect(rows[3].connection?.state).toBe('disconnected');
    });

    it('carries replicated HP and conditions, clamped to what a bar can draw', () => {
        links.set('p', { state: 'connected', rttMs: 12 });
        const [, row] = buildPartyStatusRows({
            self: presence('me'),
            peers: [presence('p', { hp: 55, maxHp: 40, st: 'burn,paralysis' })],
            departed: [],
            connectionFor,
            now: T0,
        });
        expect(row).toMatchObject({ hp: 40, maxHp: 40, statuses: ['burn', 'paralysis'] });

        const [, fainted] = buildPartyStatusRows({
            self: presence('me'),
            peers: [presence('p', { hp: -3, maxHp: 40 })],
            departed: [],
            connectionFor,
            now: T0,
        });
        expect(fainted.hp).toBe(0);
    });

    it("carries each leader's look and spots off its presence, for the portrait", () => {
        const rows = buildPartyStatusRows({
            self: presence('me', { species: 'Bulbasaur', lk: 1 }),
            peers: [presence('p', { species: 'Spinda', sp: 77 }), presence('q', { lk: 0, sp: 0 })],
            departed: [],
            connectionFor,
            now: T0,
        });
        expect(rows.map(row => row.looks)).toEqual([{ look: 1 }, { spotSeed: 77 }, undefined]);
    });

    it('marks HP as last-known once presence goes quiet, and unknown when never sent', () => {
        links.set('p', { state: 'connected', rttMs: 12 });
        const at = (now: number, patch: Partial<PartyStatusPresence> = {}) =>
            buildPartyStatusRows({
                self: presence('me', { lastSeen: now }),
                peers: [presence('p', patch)],
                departed: [],
                connectionFor,
                now,
            });
        expect(at(T0 + BALANCE.partyPresenceStaleMs - 1)[1].hpFreshness).toBe('live');
        expect(at(T0 + BALANCE.partyPresenceStaleMs)[1].hpFreshness).toBe('stale');
        expect(at(T0, { hp: 0, maxHp: 0 })[1].hpFreshness).toBe('unknown');
        // Our own row is never "last known" — it is read, not received.
        expect(at(T0 + 999_999)[0].hpFreshness).toBe('live');
    });

    it('shows a departed peer as disconnected with last-known HP, then drops it', () => {
        const departed = [{ presence: presence('gone', { hp: 9 }), leftAt: T0 }];
        const at = (now: number) =>
            buildPartyStatusRows({ self: presence('me'), peers: [], departed, connectionFor, now });
        const [, row] = at(T0 + 1);
        expect(row).toMatchObject({ hp: 9, hpFreshness: 'stale' });
        expect(row.connection?.state).toBe('disconnected');
        expect(at(T0 + BALANCE.partyDepartedVisibleMs - 1)).toHaveLength(2);
        expect(at(T0 + BALANCE.partyDepartedVisibleMs)).toHaveLength(1);
    });

    it('flags the floor host only, on whichever row it is, and nobody off a floor', () => {
        links.set('a', { state: 'connected', rttMs: 20 });
        links.set('b', { state: 'poor', rttMs: 400 });
        const at = (floorHostId: string | null | undefined) =>
            buildPartyStatusRows({
                self: presence('me'),
                peers: [presence('a'), presence('b')],
                departed: [{ presence: presence('gone'), leftAt: T0 - 10 }],
                connectionFor,
                now: T0,
                floorHostId,
            });
        const hosts = (floorHostId: string | null | undefined) =>
            at(floorHostId)
                .filter(row => row.isHost)
                .map(row => row.peerId);
        expect(hosts('b')).toEqual(['b']);
        expect(hosts('me')).toEqual(['me']);
        // Town: no floor, no host — the party's creator is not crowned.
        expect(hosts(null)).toEqual([]);
        expect(hosts(undefined)).toEqual([]);
        // A departed row cannot referee; the floor re-elects without it.
        expect(hosts('gone')).toEqual([]);
        expect(at('b').find(row => row.peerId === 'b')?.connection).toEqual({ state: 'poor', rttMs: 400 });
    });

    it('shows a peer that came back once, as present', () => {
        links.set('p', { state: 'connected', rttMs: 20 });
        const rows = buildPartyStatusRows({
            self: presence('me'),
            peers: [presence('p')],
            departed: [{ presence: presence('p'), leftAt: T0 }],
            connectionFor,
            now: T0,
        });
        expect(rows.map(row => row.peerId)).toEqual(['me', 'p']);
        expect(rows[1].connection?.state).toBe('connected');
    });
});
