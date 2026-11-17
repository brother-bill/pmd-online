import type {
    JoinAttemptDiagnostics,
    ObservedConnectionDiagnostics,
    PeerDiagnostics,
} from './connection-diagnostics';
import { UNKNOWN_LINK, pingSpread } from './connection-diagnostics';
import type { IceRoute } from './connection-diagnostics';
import {
    buildIssueReportSummary,
    exportJoinAttempts,
    formatAttemptExport,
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
            party: { active: true, size: 3 },
            inWorld: true,
            location: 'dungeon',
            floor: 4,
            isHost: true,
            links: [
                { room: 'party', peer: 'P1', samples: 6, medianMs: 84, jitterMs: 12, route: 'direct-nat' },
                { room: 'world', peer: 'relay', samples: 3, medianMs: 40, jitterMs: 5, route: null },
                // Routed, but no ping answered yet: the route still reports.
                { room: 'party', peer: 'P2', samples: null, medianMs: null, jitterMs: null, route: 'direct-lan' },
            ],
            hostChanges: 1,
            desyncs: 2,
            recoveries: 1,
            // Nothing known: the log was handed no connectivity line.
            connectivity: { routes: [], localCandidates: [], turn: null, rejoin: null },
            // On a floor, but no delivery counts handed over.
            intentDelivery: null,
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

    it('the attachment, the copy fallback and Party Status\'s copy carry the same attempts — and no room id', () => {
        const { input, log } = scene();
        const summary = buildIssueReportSummary({ ...input, attempts: attempts() });
        const [file] = issueReportAttachments(summary, log);
        const fromFile = JSON.parse(file.data).attempts;
        const fromText = JSON.parse(formatIssueReportText('', summary, log)).summary.attempts;
        const fromDiagnostics = JSON.parse(formatAttemptExport(exportJoinAttempts(attempts()))).attempts;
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
});
