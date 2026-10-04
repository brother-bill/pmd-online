import type { PeerDiagnostics } from './connection-diagnostics';
import { UNKNOWN_LINK, pingSpread } from './connection-diagnostics';
import {
    buildIssueReportSummary,
    formatIssueReportText,
    issueReportAttachments,
    issueReportTags,
    type IssueReportInput,
    type IssueReportLogFacts,
} from './issue-report';
import { PeerAliases, payloadFacts, type MpLogEntry } from './mp-event-log';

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
});
