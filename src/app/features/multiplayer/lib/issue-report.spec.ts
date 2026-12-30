import type {
    JoinAttemptDiagnostics,
    ObservedConnectionDiagnostics,
    PeerDiagnostics,
} from './connection-diagnostics';
import { UNKNOWN_LINK, pingSpread } from './connection-diagnostics';
import type { IceRoute } from './connection-diagnostics';
import { MESSAGE_KINDS, type LinkHealthFacts } from './link-health';
import {
    buildIssueReportSummary,
    exportJoinAttempts,
    formatIssueReportText,
    issueReportAttachments,
    issueReportTags,
    type IssueReportConnectivity,
    type IssueReportInput,
    type IssueReportIntentDelivery,
    type IssueReportLogFacts,
} from './issue-report';
import { PeerAliases, payloadFacts, type MpLogEntry } from '../../../shared/lib/net/mp-event-log';

/**
 * The issue report's summary (doc 51 §6): anonymised by construction. A
 * teammate is an alias, never a name or a peer id, and nothing the party
 * said in chat leaves in it.
 */

const BOB = 'p-bob-Hh3Jk9Lm2Nn4';
const CY = 'p-cy-Zz8Yy7Xx6Ww5';
const SELF = 'p-me-Aa1Bb2Cc3Dd4';
const CHAT_SENTINEL = 'CHAT-SENTINEL-7f3a';
const NAME = 'Team Bolt';
const CODE = 'K7MQ2Z';

function peer(peerId: string, patch: Partial<PeerDiagnostics> = {}): PeerDiagnostics {
    return {
        ...UNKNOWN_LINK,
        peerId,
        pingRttMs: 80,
        pingSpread: pingSpread([80, 90]),
        connectedAfterJoinMs: 400,
        ...patch,
    };
}

function facts(patch: Partial<IssueReportLogFacts> = {}): IssueReportLogFacts {
    return {
        entries: 3,
        dropped: 0,
        sessionMs: 61_000,
        traffic: { party: { send: 10, recv: 12 }, world: { send: 2, recv: 3 } },
        rtt: [],
        host: null,
        hostChanges: 0,
        desyncs: 0,
        recoveries: 0,
        ...patch,
    };
}

function scene() {
    const aliases = new PeerAliases();
    aliases.self(SELF);
    const bob = aliases.alias(BOB);
    const log: MpLogEntry[] = [
        {
            t: 1,
            room: 'party',
            dir: 'recv',
            kind: 'chat',
            peer: bob,
            ...payloadFacts('chat', { k: 't', t: CHAT_SENTINEL, name: NAME }),
        },
        { t: 2, room: 'party', dir: 'sys', kind: 'join', peer: bob },
    ];
    const input: IssueReportInput = {
        build: '2026.09.30+abc1234',
        inParty: true,
        connectedPeers: 2,
        inWorld: true,
        location: 'dungeon',
        floor: 4,
        chat: { unlocked: true, ui: 'show' },
        log: facts({
            rtt: [
                { room: 'party', peer: bob, samples: 6, medianMs: 84, jitterMs: 12 },
                { room: 'world', peer: 'relay', samples: 3, medianMs: 40, jitterMs: 5 },
            ],
            host: 'me',
            hostChanges: 1,
            desyncs: 2,
            recoveries: 1,
        }),
        diagnostics: {
            peers: [
                peer(BOB, { route: 'direct-nat', localCandidate: 'srflx', remoteCandidate: 'host' }),
                peer(CY, { route: 'direct-lan' }),
            ],
        },
        alias: id => aliases.alias(id),
    };
    return { aliases, log, input };
}

const ROOM_ID = `party-${CODE}`;
const RELAY_URL = 'wss://relay.example.test/?token=RELAY-SENTINEL';
const T0 = Date.parse('2026-10-04T12:00:00.000Z');

function observed(patch: Partial<ObservedConnectionDiagnostics> = {}): ObservedConnectionDiagnostics {
    return {
        pc: 'pc1',
        pairing: false,
        measuredAt: T0 + 500,
        signalling: 'have-local-offer',
        gathering: 'complete',
        ice: 'new',
        connection: 'new',
        transitions: [{ at: T0 + 200, kind: 'gathering', state: 'complete' }],
        local: { host: 2, srflx: 1, prflx: 0, relay: 0 },
        remote: { host: 0, srflx: 0, prflx: 0, relay: 0 },
        remoteApplied: { host: 0, mdns: 0, srflx: 0, prflx: 0, relay: 0 },
        stats: 'not-requested',
        link: { ...UNKNOWN_LINK },
        ...patch,
    };
}

/** One ended (failed) join and the one after it, still in progress. */
function attempts(): JoinAttemptDiagnostics[] {
    return [
        {
            ordinal: 1,
            intent: 'join',
            startedAt: T0,
            endedAt: T0 + 30_000,
            measuredAt: T0 + 30_000,
            sockets: ['open', 'closed'],
            turn: 'timeout',
            connectedPeers: 0,
            failure: 'pairing',
            observerAvailable: true,
            connections: [
                observed({ pc: 'pc1' }),
                observed({
                    pc: 'pc2',
                    pairing: true,
                    ice: 'failed',
                    connection: 'failed',
                    stats: 'unavailable',
                    transitions: [{ at: T0 + 9_000, kind: 'ice', state: 'failed' }],
                }),
            ],
        },
        {
            ordinal: 2,
            intent: 'create',
            startedAt: T0 + 60_000,
            endedAt: null,
            measuredAt: T0 + 61_000,
            sockets: null,
            turn: null,
            connectedPeers: 1,
            failure: null,
            observerAvailable: true,
            connections: [
                observed({
                    pc: 'pc3',
                    peer: 'P1',
                    pairing: true,
                    signalling: 'stable',
                    ice: 'connected',
                    connection: 'connected',
                    stats: 'available',
                    remote: { host: 1, srflx: 1, prflx: 0, relay: 0 },
                    link: { ...UNKNOWN_LINK, route: 'direct-nat', localCandidate: 'srflx', remoteCandidate: 'host', iceRttMs: 41 },
                }),
            ],
        },
    ];
}

describe('issue report', () => {
    it('summarises the session by alias: party, place, host, and each link with its route', () => {
        const { input } = scene();
        const summary = buildIssueReportSummary(input);
        expect(summary).toEqual({
            build: '2026.09.30+abc1234',
            // No health facts handed over: this device never held a tag.
            reportTag: null,
            party: { active: true, size: 3 },
            inWorld: true,
            location: 'dungeon',
            floor: 4,
            isHost: true,
            chat: { unlocked: true, ui: 'show' },
            links: [
                { room: 'party', peer: 'P1', samples: 6, medianMs: 84, jitterMs: 12, route: 'direct-nat', relayProtocol: null, session: null },
                { room: 'world', peer: 'relay', samples: 3, medianMs: 40, jitterMs: 5, route: null, relayProtocol: null, session: null },
                // Routed, but no ping answered yet: the route still reports.
                { room: 'party', peer: 'P2', samples: null, medianMs: null, jitterMs: null, route: 'direct-lan', relayProtocol: null, session: null },
            ],
            hostChanges: 1,
            desyncs: 2,
            recentDesyncs: [],
            recoveries: 1,
            // Nothing known: the log was handed no connectivity line.
            connectivity: { routes: [], relayProtocols: [], localCandidates: [], turn: null, rejoin: null },
            // On a floor, but no delivery counts handed over.
            intentDelivery: null,
            // …nor a turn clock.
            turnClock: null,
            // No health facts: every count a real zero, every list empty.
            health: {
                rates: [],
                buffered: [],
                drops: { graceful: 0, 'ice-disconnected': 0, 'ice-failed': 0, unbound: 0, stalled: 0 },
                rejoins: { rejoining: 0, rejoined: 0, empty: 0, offline: 0, full: 0 },
                rejoinHistory: [],
                degraded: { tripped: [], active: [] },
            },
            // No world handed over: off, with no history.
            world: { state: 'off', reason: null, unavailable: null, transitions: [] },
            // No attempts handed over: an empty list, not a guess.
            attempts: [],
            log: {
                entries: 3,
                dropped: 0,
                sessionMs: 61_000,
                traffic: { party: { send: 10, recv: 12 }, world: { send: 2, recv: 3 } },
            },
        });
    });

    it('carries no name, peer id, share code or chat text — in the summary, the tags or the files', () => {
        const { input, log } = scene();
        const summary = buildIssueReportSummary(input);
        const everything = JSON.stringify([
            summary,
            issueReportTags(summary),
            issueReportAttachments(summary, log),
        ]);
        for (const secret of [BOB, CY, SELF, CHAT_SENTINEL, NAME, CODE]) {
            expect(everything).not.toContain(secret);
        }
        // The chat line is still in the log, as its kind alone.
        expect(everything).toContain('k=t');
    });

    it('writes down no peer name it was not handed as an alias', () => {
        const { input } = scene();
        const summary = buildIssueReportSummary({
            ...input,
            alias: id => id, // a broken alias source: the raw id comes back
            log: facts({ rtt: [{ room: 'party', peer: NAME, samples: 1, medianMs: 1, jitterMs: 0 }] }),
        });
        expect(summary.links.length).toBeGreaterThan(0);
        expect(summary.links.every(link => link.peer === '[peer]')).toBe(true);
        expect(JSON.stringify(summary)).not.toContain(BOB);
        expect(JSON.stringify(summary)).not.toContain(NAME);
    });

    it('carries the connectivity line: route per alias, local types, TURN, last rejoin (doc 52 §4)', () => {
        const { input } = scene();
        const summary = buildIssueReportSummary({
            ...input,
            log: facts({
                connectivity: {
                    routes: [
                        { peer: 'P1', route: 'relayed' },
                        { peer: 'pc3', route: 'direct-nat' },
                    ],
                    localCandidates: ['relay', 'host'],
                    turn: true,
                    rejoin: 'follow blocked:raid-week',
                },
            }),
        });
        expect(summary.connectivity).toEqual({
            routes: [
                { peer: 'P1', route: 'relayed' },
                { peer: 'pc3', route: 'direct-nat' },
            ],
            relayProtocols: [],
            localCandidates: ['host', 'relay'],
            turn: true,
            rejoin: 'follow blocked:raid-week',
        });
    });

    it('writes down nothing in the connectivity line that is not an alias or an enum', () => {
        const { input } = scene();
        const summary = buildIssueReportSummary({
            ...input,
            log: facts({
                connectivity: {
                    routes: [{ peer: BOB, route: '203.0.113.77' as never }],
                    localCandidates: ['host', '203.0.113.77' as never],
                    turn: 'turn:turn.example' as never,
                    rejoin: `rejoined ${CODE}`,
                },
            }),
        });
        expect(summary.connectivity).toEqual({
            routes: [{ peer: '[peer]', route: 'unknown' }],
            relayProtocols: [],
            localCandidates: ['host'],
            turn: null,
            rejoin: null,
        });
    });

    it('outside a party and off a floor, reads solo with no host and no floor', () => {
        const { input } = scene();
        const summary = buildIssueReportSummary({
            ...input,
            inParty: false,
            connectedPeers: 0,
            inWorld: false,
            location: 'hub',
            floor: 0,
            diagnostics: null,
            log: facts({ host: 'P1' }),
        });
        expect(summary.party).toEqual({ active: false, size: 1 });
        expect(summary.floor).toBeNull();
        expect(summary.isHost).toBeNull();
        expect(summary.links).toEqual([]);
    });

    it('says whether chat is unlocked, and whether the chat and the log are shown (report 8108)', () => {
        const { input } = scene();
        const summary = buildIssueReportSummary({ ...input, chat: { unlocked: false, ui: 'hide' } });
        expect(summary.chat).toEqual({ unlocked: false, ui: 'hide' });
        expect(issueReportTags(summary)).toMatchObject({ 'chat.unlocked': 'false', 'chat.ui': 'hide' });
        expect(issueReportTags(buildIssueReportSummary(input))).toMatchObject({ 'chat.unlocked': 'true', 'chat.ui': 'show' });
    });

    it('on a floor a teammate referees, says so', () => {
        const { input } = scene();
        const summary = buildIssueReportSummary({ ...input, log: facts({ host: 'P1' }) });
        expect(summary.isHost).toBe(false);
        expect(issueReportTags(summary)['floor.host']).toBe('teammate');
    });

    it('tags are strings, and the log rides as JSON beside the summary', () => {
        const { input, log } = scene();
        const summary = buildIssueReportSummary(input);
        const tags = issueReportTags(summary);
        expect(Object.values(tags).every(value => typeof value === 'string')).toBe(true);
        expect(tags).toMatchObject({ build: '2026.09.30+abc1234', 'party.size': '3', in_world: 'true' });

        const files = issueReportAttachments(summary, log);
        expect(files.map(file => file.filename)).toEqual(['issue-summary.json', 'mp-event-log.json']);
        expect(JSON.parse(files[0].data)).toEqual(summary);
        expect(JSON.parse(files[1].data)).toEqual(log);
    });

    it('carries the world state, why Zosma reads unavailable, and its last five changes (owner 2026-12-02)', () => {
        const { input } = scene();
        const T = Date.UTC(2026, 11, 2, 18, 40);
        const transitions = [
            { at: T, state: 'connecting', reason: null },
            { at: T + 1_000, state: 'in', reason: null },
            { at: T + 60_000, state: 'connecting', reason: null },
            { at: T + 70_000, state: 'lost', reason: 'lost' },
            { at: T + 90_000, state: 'connecting', reason: null },
            { at: T + 99_000, state: 'lost', reason: 'lost' },
        ];
        const summary = buildIssueReportSummary({
            ...input,
            world: { state: { state: 'lost', reason: 'lost' }, transitions, unavailable: 'socket-lost' },
        });
        expect(summary.world).toEqual({
            state: 'lost',
            reason: 'lost',
            unavailable: 'socket-lost',
            transitions: transitions.slice(-5).map(t => ({ at: new Date(t.at).toISOString(), state: t.state, reason: t.reason })),
        });
        expect(issueReportTags(summary)).toMatchObject({ 'world.state': 'lost:lost', 'world.unavailable': 'socket-lost' });
    });

    it('writes down nothing about the world that is not one of its words, and reads off with none handed over', () => {
        const { input } = scene();
        const summary = buildIssueReportSummary({
            ...input,
            world: {
                state: { state: 'refused', reason: 'Team Bolt' },
                transitions: [{ at: -1, state: 'wss://world.test', reason: 'p-bob' }],
                unavailable: 'Brave Charizard',
            },
        });
        expect(summary.world).toEqual({
            state: 'refused',
            reason: null,
            unavailable: null,
            transitions: [{ at: null, state: 'off', reason: null }],
        });
        expect(buildIssueReportSummary(input).world).toEqual({ state: 'off', reason: null, unavailable: null, transitions: [] });
        expect(issueReportTags(buildIssueReportSummary(input))).toMatchObject({ 'world.state': 'off', 'world.unavailable': 'none' });
    });

    it('the copy fallback holds the message, the summary and the log', () => {
        const { input, log } = scene();
        const summary = buildIssueReportSummary(input);
        const text = formatIssueReportText('It froze on B4F', summary, log);
        expect(JSON.parse(text)).toEqual({ message: 'It froze on B4F', summary, log });
    });

    it('carries every attempt it is handed, out of a party too', () => {
        const { input } = scene();
        const summary = buildIssueReportSummary({
            ...input,
            inParty: false,
            connectedPeers: 0,
            diagnostics: null,
            attempts: attempts(),
        });
        expect(summary.attempts.map(a => [a.ordinal, a.intent, a.state, a.failure])).toEqual([
            [1, 'join', 'ended', 'pairing'],
            [2, 'create', 'current', null],
        ]);
        expect(summary.attempts[0]).toMatchObject({
            startedAt: '2026-10-04T12:00:00.000Z',
            endedAt: '2026-10-04T12:00:30.000Z',
            sockets: ['open', 'closed'],
            turn: 'timeout',
            connectedPeers: 0,
        });
        expect(summary.attempts[1]).toMatchObject({ endedAt: null, sockets: null, turn: null });
    });

    it('tags the four facts every party report shares, from the newest attempt (turnReportTags)', () => {
        const { input } = scene();
        const summary = buildIssueReportSummary({ ...input, attempts: attempts() });
        const tags = issueReportTags(summary);
        // The newest attempt is the create, before any TURN fetch.
        expect(tags).toMatchObject({ party_role: 'host', account: 'unknown' });
        // Offered is the room's TURN (the `turn` tag); used is the worst route.
        expect(tags['turn_offered']).toBe(tags['turn']);
        expect(tags['turn_used']).toBe(tags['route.worst'] === 'relayed' ? 'yes' : tags['route.worst'] === 'none' ? 'none' : 'no');

        const joinedSummary = buildIssueReportSummary({ ...input, attempts: attempts().slice(0, 1) });
        const joined = issueReportTags({ ...joinedSummary, connectivity: { ...joinedSummary.connectivity, account: 'signed-out' } });
        // A guest on a guest TURN set (owner 2026-12-06): signed out, TURN in the room all the same.
        expect(joined).toMatchObject({ party_role: 'guest', account: 'signed-out' });
        const none = issueReportTags(buildIssueReportSummary({ ...input, attempts: [] }));
        expect(none).toMatchObject({ party_role: 'unknown', account: 'unknown' });
    });

    it('keeps members, anonymous attempts and pooled offers apart', () => {
        const [ended, current] = exportJoinAttempts(attempts());
        expect(ended.connections.map(c => [c.label, c.role, c.peer])).toEqual([
            ['pc1', 'pooled', null],
            ['pc2', 'attempt', null],
        ]);
        expect(current.connections.map(c => [c.label, c.role, c.peer])).toEqual([['pc3', 'member', 'P1']]);
        expect(ended.connections[1].transitions).toEqual([{ afterMs: 9_000, kind: 'ice', state: 'failed' }]);
    });

    it('never passes unread statistics off as zero or as a selected pair', () => {
        const [ended, current] = exportJoinAttempts(attempts());
        for (const connection of ended.connections) {
            // Stats never read: unknown, not "no remote candidates".
            expect(connection.remoteCandidates).toBeNull();
            expect(connection.selected).toBeNull();
        }
        // Local candidates are counted from our own events, so they stay.
        expect(ended.connections[0].localCandidates).toEqual({ host: 2, srflx: 1, prflx: 0, relay: 0 });
        expect(current.connections[0].remoteCandidates).toEqual({ host: 1, srflx: 1, prflx: 0, relay: 0 });
        expect(current.connections[0].selected).toEqual({
            route: 'direct-nat',
            local: 'srflx',
            remote: 'host',
            protocol: null,
            relayProtocol: null,
            iceRttMs: 41,
        });
    });

    it('writes down nothing from an attempt that is not a counter, an alias, an enum or a time', () => {
        const hostile = attempts();
        const [first] = hostile;
        Object.assign(first, { roomId: ROOM_ID, relay: RELAY_URL, intent: CODE, turn: RELAY_URL });
        Object.assign(first.connections[0], {
            pc: ROOM_ID,
            peer: BOB,
            signalling: RELAY_URL,
            ice: `${CODE} failed`,
            transitions: [{ at: T0, kind: 'ice', state: CHAT_SENTINEL }, { at: T0, kind: RELAY_URL, state: 'new' }],
            local: { host: NAME },
            name: NAME,
        });
        (first.sockets as unknown[]).push(RELAY_URL);
        const exported = exportJoinAttempts(hostile);
        const text = JSON.stringify(exported);
        for (const secret of [ROOM_ID, CODE, RELAY_URL, 'RELAY-SENTINEL', BOB, NAME, CHAT_SENTINEL]) {
            expect(text).not.toContain(secret);
        }
        expect(exported[0]).toMatchObject({ intent: null, turn: null, sockets: ['open', 'closed'] });
        expect(exported[0].connections[0]).toMatchObject({
            label: '[pc]',
            peer: null,
            signalling: 'unknown',
            ice: 'unknown',
            transitions: [{ afterMs: 0, kind: 'ice', state: 'unknown' }],
            localCandidates: { host: 0, srflx: 0, prflx: 0, relay: 0 },
        });
    });

    it('the attachment, the copy fallback and the export read the same attempts — and no room id', () => {
        const { input, log } = scene();
        const summary = buildIssueReportSummary({ ...input, attempts: attempts() });
        const [file] = issueReportAttachments(summary, log);
        const fromFile = JSON.parse(file.data).attempts;
        const fromText = JSON.parse(formatIssueReportText('', summary, log)).summary.attempts;
        // The export on its own, as Report a bug takes it (`bugReportConnection`):
        // the Connection screen's diagnostics view, its other reader, went in #6979.
        const fromDiagnostics = exportJoinAttempts(attempts());
        expect(fromFile).toEqual(summary.attempts);
        expect(fromText).toEqual(fromFile);
        expect(fromDiagnostics).toEqual(fromFile);
        for (const out of [file.data, formatIssueReportText('', summary, log), JSON.stringify(issueReportTags(summary))]) {
            expect(out).not.toContain(ROOM_ID);
            expect(out).not.toContain(CODE);
        }
    });

    describe('upstream intent delivery and the connectivity tags', () => {
        const DELIVERY: IssueReportIntentDelivery = {
            pending: 2,
            oldestAgeMs: 1_840,
            maxTries: 3,
            resends: 7,
            giveUps: 1,
            buffered: 4,
        };

        /** The scene's dungeon floor, with no live links unless a test adds them. */
        function onFloor(patch: Partial<IssueReportInput> = {}, line?: IssueReportConnectivity) {
            const { input } = scene();
            return buildIssueReportSummary({
                ...input,
                diagnostics: null,
                log: facts({ host: 'me', connectivity: line }),
                ...patch,
            });
        }

        const line = (patch: Partial<IssueReportConnectivity> = {}): IssueReportConnectivity => ({
            routes: [],
            localCandidates: [],
            turn: null,
            rejoin: null,
            ...patch,
        });

        it('carries the delivery counts on a floor', () => {
            expect(onFloor({ intentDelivery: DELIVERY }).intentDelivery).toEqual(DELIVERY);
        });

        it('carries no delivery counts off a floor, even when handed some', () => {
            for (const where of [
                { location: 'hub' as const, floor: 0 },
                { location: 'dungeon' as const, floor: 0 },
            ]) {
                const summary = onFloor({ ...where, intentDelivery: DELIVERY });
                expect(summary.intentDelivery).toBeNull();
                expect(issueReportTags(summary)['intent.giveups']).toBe('none');
            }
        });

        it('copies the delivery counts as whole non-negative numbers and nothing else', () => {
            const summary = onFloor({
                intentDelivery: {
                    ...DELIVERY,
                    pending: -1,
                    oldestAgeMs: 12.6,
                    resends: Number.NaN,
                    giveUps: 'lots' as never,
                    roomId: ROOM_ID,
                } as IssueReportIntentDelivery,
            });
            expect(summary.intentDelivery).toEqual({
                pending: 0,
                oldestAgeMs: 13,
                maxTries: 3,
                resends: 0,
                giveUps: 0,
                buffered: 4,
            });
            expect(JSON.stringify(summary)).not.toContain(ROOM_ID);
        });

        it('buckets the give-ups: 0, 1-2, 3+', () => {
            const bucket = (giveUps: number) =>
                issueReportTags(onFloor({ intentDelivery: { ...DELIVERY, giveUps } }))['intent.giveups'];
            expect([0, 1, 2, 3, 40].map(bucket)).toEqual(['0', '1-2', '1-2', '3+', '3+']);
        });

        it('names the worst route: relayed, then unknown, then direct-nat, then direct-lan', () => {
            const worst = (routes: IceRoute[]) =>
                issueReportTags(onFloor({}, line({ routes: routes.map((route, i) => ({ peer: `P${i + 1}`, route })) })))[
                    'route.worst'
                ];
            expect(worst(['direct-lan', 'relayed', 'direct-nat', 'unknown'])).toBe('relayed');
            expect(worst(['direct-lan', 'unknown', 'direct-nat'])).toBe('unknown');
            expect(worst(['direct-lan', 'direct-nat'])).toBe('direct-nat');
            expect(worst(['direct-lan'])).toBe('direct-lan');
            expect(worst([])).toBe('none');
        });

        it('reads the worst route from the live links as well as the connectivity line', () => {
            const { input } = scene();
            const summary = buildIssueReportSummary({
                ...input,
                diagnostics: { peers: [peer(BOB, { route: 'relayed' })] },
                log: facts({ connectivity: line({ routes: [{ peer: 'P1', route: 'direct-lan' }] }) }),
            });
            expect(issueReportTags(summary)['route.worst']).toBe('relayed');
            // The Zosma relay's link has no route; it is not a peer link.
            const world = buildIssueReportSummary({
                ...input,
                diagnostics: null,
                log: facts({ rtt: [{ room: 'world', peer: 'relay', samples: 1, medianMs: 30, jitterMs: 1 }] }),
            });
            expect(issueReportTags(world)['route.worst']).toBe('none');
        });

        it('says whether TURN credentials were present: yes, no or unknown', () => {
            const turn = (value: boolean | null) => issueReportTags(onFloor({}, line({ turn: value })))['turn'];
            expect([true, false, null].map(turn)).toEqual(['yes', 'no', 'unknown']);
        });

        it('says whether a relay candidate was gathered, and unknown when nothing was', () => {
            const gathered = (localCandidates: IssueReportConnectivity['localCandidates']) =>
                issueReportTags(onFloor({}, line({ localCandidates })))['relay_gathered'];
            expect(gathered(['host', 'srflx', 'relay'])).toBe('yes');
            expect(gathered(['host', 'srflx'])).toBe('no');
            expect(gathered([])).toBe('unknown');
        });

        it('every tag is a string from a closed set, out of a hostile input too', () => {
            const summary = onFloor(
                { intentDelivery: { ...DELIVERY, giveUps: 9 } },
                {
                    routes: [{ peer: BOB, route: RELAY_URL as never }],
                    localCandidates: [RELAY_URL as never],
                    turn: RELAY_URL as never,
                    rejoin: CODE,
                },
            );
            const tags = issueReportTags(summary);
            expect(tags).toMatchObject({
                'route.worst': 'unknown',
                turn: 'unknown',
                relay_gathered: 'unknown',
                'intent.giveups': '3+',
            });
            const text = JSON.stringify(tags);
            for (const secret of [BOB, RELAY_URL, CODE]) expect(text).not.toContain(secret);
        });
    });

    describe('link health and the report tag (owner 2026-12-02)', () => {
        const HOSTILE = [BOB, CY, SELF, CHAT_SENTINEL, NAME, CODE, ROOM_ID, RELAY_URL, '203.0.113.77'];

        /** Every key a hostile input fills with something that is not a number, a closed word or an alias. */
        function hostileHealth(): LinkHealthFacts {
            return {
                reportTag: CODE,
                pings: [
                    { room: 'party', peer: BOB, samples: 5, minMs: 1, medianMs: 2, maxMs: 3 },
                    { room: RELAY_URL as never, peer: 'P1', samples: 5, minMs: 1, medianMs: 2, maxMs: 3 },
                    { room: 'party', peer: 'P1', samples: CHAT_SENTINEL as never, minMs: NAME as never, medianMs: -4, maxMs: Infinity },
                ],
                rates: [
                    { room: 'party', kind: CHAT_SENTINEL, sendPerS: 1, recvPerS: 1 },
                    { room: 'party', kind: `presence ${CODE}`, sendPerS: 1, recvPerS: 1 },
                    { room: 'party', kind: RELAY_URL, sendPerS: 1, recvPerS: 1 },
                    { room: 'party', kind: 'presence', sendPerS: NAME as never, recvPerS: 0.6666 },
                    { room: CODE as never, kind: 'chat', sendPerS: 1, recvPerS: 1 },
                ],
                buffered: [{ peer: SELF, currentBytes: NAME as never, maxBytes: 90_000 }],
                drops: { graceful: 1, [CODE]: 4, stalled: NAME as never } as never,
                rejoins: { rejoining: 2, [ROOM_ID]: 9 },
                rejoinHistory: [
                    { t: 10, state: 'rejoining' },
                    { t: 20, state: `rejoined ${CODE}` },
                    { t: 30, state: RELAY_URL },
                    { t: 40, state: 'follow blocked:raid-week' },
                ],
                degraded: { tripped: ['ping', CODE as never], active: [NAME as never] },
            };
        }

        /** Every string anywhere in `value`, with the path it sits at. */
        function strings(value: unknown, path = '$'): [string, string][] {
            if (typeof value === 'string') return [[path, value]];
            if (Array.isArray(value)) return value.flatMap((item, i) => strings(item, `${path}[${i}]`));
            if (value && typeof value === 'object') {
                // A key is the builder's own field name (`reportTag`, `ice-failed`);
                // the hostile input's keys are checked by the text test below.
                return Object.entries(value).flatMap(([key, item]) => strings(item, `${path}.${key}`));
            }
            return [];
        }

        /** What a string in the summary may be: an alias, a closed word, a time, the build, a channel name or the tag. */
        const ALLOWED = new RegExp([
            '^(?:P\\d{1,4}|me|relay|\\[peer\\]|\\[pc\\]|pc\\d{1,5})$',
            '^[0-9a-f]{8}$',
            '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$',
            '^2026\\.09\\.30\\+abc1234$',
            // Closed words: every enum the summary has, and every object key.
            '^[a-z][a-z0-9.-]{0,31}(?: [a-z-]{1,8}(?::[a-z-]{1,32})?)?$',
        ].join('|'));
        /** …or one of the game's own channel names (`rttProbe`, `tblIntent`), a closed list. */
        const allowed = (value: string): boolean => ALLOWED.test(value) || MESSAGE_KINDS.includes(value);

        it('copies the health facts out of an allow-list: no string beyond aliases, closed words and the tag', () => {
            const { input } = scene();
            const summary = buildIssueReportSummary({
                ...input,
                log: facts({ ...input.log, health: hostileHealth() }),
                turnClock: { round: CODE as never, waitingOn: 2, waitedMs: -1 },
            });
            const found = strings(summary);
            for (const [path, value] of found) expect(allowed(value), `${path}: ${value}`).toBe(true);
            const text = JSON.stringify([summary, issueReportTags(summary)]);
            for (const secret of HOSTILE) expect(text).not.toContain(secret);

            expect(summary.reportTag).toBeNull();
            expect(summary.health.rates).toEqual([{ room: 'party', kind: 'presence', sendPerS: 0, recvPerS: 0.67 }]);
            expect(summary.health.buffered).toEqual([{ peer: '[peer]', currentBytes: null, maxBytes: 90_000 }]);
            expect(summary.health.drops).toEqual({ graceful: 1, 'ice-disconnected': 0, 'ice-failed': 0, unbound: 0, stalled: 0 });
            expect(summary.health.rejoins).toEqual({ rejoining: 2, rejoined: 0, empty: 0, offline: 0, full: 0 });
            expect(summary.health.rejoinHistory).toEqual([
                { t: 10, state: 'rejoining' },
                { t: 40, state: 'follow blocked:raid-week' },
            ]);
            expect(summary.health.degraded).toEqual({ tripped: ['ping'], active: [] });
            expect(summary.turnClock).toEqual({ round: 0, waitingOn: 2, waitedMs: 0 });
        });

        it('keeps a rejoin window\'s extend step, as the bare word, and nothing written after it (#5342)', () => {
            const { input } = scene();
            const summary = buildIssueReportSummary({
                ...input,
                log: facts({
                    ...input.log,
                    health: {
                        ...hostileHealth(),
                        rejoinHistory: [
                            { t: 10, state: 'rejoining' },
                            { t: 45_010, state: 'extend 15s (pairing in progress, open 45s)' },
                            { t: 52_000, state: `extend ${CODE} ${RELAY_URL}` },
                            { t: 52_500, state: `extended-${CODE}` },
                            { t: 53_000, state: 'rejoined' },
                        ],
                    },
                }),
            });
            expect(summary.health.rejoinHistory).toEqual([
                { t: 10, state: 'rejoining' },
                { t: 45_010, state: 'extend' },
                { t: 52_000, state: 'extend' },
                { t: 53_000, state: 'rejoined' },
            ]);
            const text = JSON.stringify(summary.health);
            for (const secret of [CODE, RELAY_URL]) expect(text).not.toContain(secret);
        });

        it('carries the tag, each link\'s session ping and TURN transport, and the time in signaling', () => {
            const { input } = scene();
            const summary = buildIssueReportSummary({
                ...input,
                diagnostics: {
                    peers: [peer(BOB, { route: 'relayed', localCandidate: 'relay', remoteCandidate: 'srflx', relayProtocol: 'tcp' })],
                },
                log: facts({
                    ...input.log,
                    health: {
                        ...hostileHealth(),
                        reportTag: '3fa9c2e1',
                        pings: [{ room: 'party', peer: 'P1', samples: 118, minMs: 40, medianMs: 405, maxMs: 1_210 }],
                    },
                }),
                attempts: attempts(),
                turnClock: { round: 41, waitingOn: 1, waitedMs: 7_000 },
            });
            expect(summary.reportTag).toBe('3fa9c2e1');
            expect(summary.links[0]).toMatchObject({
                peer: 'P1', route: 'relayed', relayProtocol: 'tcp',
                session: { samples: 118, minMs: 40, medianMs: 405, maxMs: 1_210 },
            });
            expect(summary.turnClock).toEqual({ round: 41, waitingOn: 1, waitedMs: 7_000 });
            expect(summary.attempts.map(attempt => attempt.signalingMs)).toEqual(
                attempts().map(attempt => {
                    const starts = attempt.connections.flatMap(c => (c.pairingStartedAt === undefined ? [] : [c.pairingStartedAt]));
                    return starts.length === 0 ? null : Math.min(...starts) - attempt.startedAt;
                }),
            );
            const tags = issueReportTags(summary);
            expect(tags).toMatchObject({ party_tag: '3fa9c2e1', relay_protocol: 'tcp', degraded: 'ping' });
        });

        it('reads the time in signaling from the first connection that began pairing, or none', () => {
            const [ended] = attempts();
            const paired = (startedAfter: (number | undefined)[]) => exportJoinAttempts([{
                ...ended,
                connections: startedAfter.map((after, i) => observed({
                    pc: `pc${i + 1}`,
                    ...(after === undefined ? {} : { pairingStartedAt: ended.startedAt + after }),
                })),
            }])[0].signalingMs;
            expect(paired([undefined, 2_400, 900])).toBe(900);
            expect(paired([undefined])).toBeNull();
            expect(paired([])).toBeNull();
        });

        it('tags a missing tag, relay and trip as none', () => {
            const { input } = scene();
            const tags = issueReportTags(buildIssueReportSummary(input));
            expect(tags).toMatchObject({ party_tag: 'none', relay_protocol: 'none', degraded: 'none' });
        });

        it('a whole report with a long session stays a few kilobytes', () => {
            const { input } = scene();
            const health = hostileHealth();
            const summary = buildIssueReportSummary({
                ...input,
                log: facts({
                    ...input.log,
                    health: {
                        ...health,
                        reportTag: '3fa9c2e1',
                        pings: [
                            { room: 'party', peer: 'P1', samples: 720, minMs: 40, medianMs: 65, maxMs: 1_210 },
                            { room: 'party', peer: 'P2', samples: 720, minMs: 40, medianMs: 65, maxMs: 1_210 },
                            { room: 'world', peer: 'relay', samples: 720, minMs: 20, medianMs: 35, maxMs: 300 },
                        ],
                        rates: MESSAGE_KINDS.map(kind => ({ room: 'party' as const, kind, sendPerS: 12.25, recvPerS: 24.5 })),
                        rejoinHistory: Array.from({ length: 16 }, (_, i) => ({ t: 1_000_000 + i, state: 'rejoining' })),
                    },
                }),
                turnClock: { round: 41, waitingOn: 1, waitedMs: 7_000 },
            });
            const added = JSON.stringify({
                reportTag: summary.reportTag,
                health: summary.health,
                turnClock: summary.turnClock,
                sessions: summary.links.map(link => [link.session, link.relayProtocol]),
            });
            expect(added.length).toBeLessThan(4_096);
        });
    });
});
