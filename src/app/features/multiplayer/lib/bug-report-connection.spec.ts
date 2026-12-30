import {
    BUG_REPORT_APPLIED_CANDIDATE_TYPES,
    BUG_REPORT_CANDIDATE_TYPES,
    BUG_REPORT_CONNECTION_LIMITS,
    BUG_REPORT_ICE_ROUTES,
    BUG_REPORT_LINK_DEGRADED_KINDS,
    BUG_REPORT_LOCATIONS,
    BUG_REPORT_RELAY_SOCKET_STATES,
    BugReportConnectionSchema,
    type BugReportAppliedCandidateType,
    type BugReportAttemptConnection,
    type BugReportAttemptIntent,
    type BugReportAttemptState,
    type BugReportCandidateType,
    type BugReportConnectionRole,
    type BugReportEngineState,
    type BugReportIceRoute,
    type BugReportJoinFailure,
    type BugReportLinkDegradedKind,
    type BugReportLinkDropCause,
    type BugReportLocation,
    type BugReportLogDir,
    type BugReportLogRoom,
    type BugReportRelayProtocol,
    type BugReportRelaySocketState,
    type BugReportStatsState,
    type BugReportTransitionKind,
    type BugReportTransportProtocol,
    type BugReportTurnAccount,
    type BugReportTurnOutcome,
    type BugReportWorldReason,
    type BugReportWorldState,
} from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { PRESENCE_LOCATIONS, type PresenceLocation } from '../../../shared/config/scene-registry';
import type { MpLogDir, MpLogEntry, MpLogRoom } from '../../../shared/lib/net/mp-event-log';
import type { EngineRoundDiagnostics } from '../../../shared/types/engine-round-diagnostics';
import {
    APPLIED_CANDIDATE_TYPES,
    CANDIDATE_TYPES,
    UNKNOWN_LINK,
    pingSpread,
    type AppliedCandidateType,
    type CandidateType,
    type FloorRoundDiagnostics,
    type IceRoute,
    type JoinAttemptDiagnostics,
    type LinkDropCause,
    type PeerLinkStats,
    type RecordedJoinFailure,
    type RelaySocketState,
} from './connection-diagnostics';
import {
    buildBugReportConnection,
    buildIssueReportSummary,
    hadOnlineSession,
    reportRecentEvents,
    reportRound,
    worstRoute,
    type IssueReportAttempt,
    type IssueReportAttemptConnection,
    type IssueReportInput,
    type IssueReportLogFacts,
    type IssueReportSummary,
} from './issue-report';
import type { FloorDesyncRecord } from './floor-desync';
import { LINK_DEGRADED_KINDS, type LinkDegradedKind } from './link-health';
import type { TurnAccount } from './turn-report-tags';
import type { WorldSessionState } from './world-session-state';

/**
 * Report a bug's connection section (#6942): `buildBugReportConnection`
 * turns the anonymised issue summary, the floor's round state and the newest
 * event-log entries into pmd-contracts' `BugReportConnectionSchema`. What
 * api-time refuses is a 400 for the WHOLE report, so every case here ends in
 * the contract's own parse.
 */

/** True only when A and B are the same type, each way. */
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
/** Compiles only when its argument is `true`: `tsc -p tsconfig.spec.json` is the check. */
const same = <T extends true>(): T | undefined => undefined;

/** The same words, in any order (a registry list may repeat one). */
const sameWords = (ours: readonly string[], theirs: readonly string[]) =>
    expect([...new Set(ours)].sort()).toEqual([...theirs].sort());

describe("pmd-online's unions are the contract's word lists", () => {
    it('each union equals its contract type (a word added on one side is a compile error here)', () => {
        same<Equal<IceRoute, BugReportIceRoute>>();
        same<Equal<CandidateType, BugReportCandidateType>>();
        same<Equal<AppliedCandidateType, BugReportAppliedCandidateType>>();
        same<Equal<RelaySocketState, BugReportRelaySocketState>>();
        same<Equal<NonNullable<PeerLinkStats['relayProtocol']>, BugReportRelayProtocol>>();
        same<Equal<NonNullable<PeerLinkStats['protocol']>, BugReportTransportProtocol>>();
        same<Equal<MpLogRoom, BugReportLogRoom>>();
        same<Equal<MpLogDir, BugReportLogDir>>();
        same<Equal<TurnAccount, BugReportTurnAccount>>();
        // `banned` is reported as `error` (`reportAttempt`): an api-time
        // without the word would refuse the whole report.
        same<Equal<Exclude<NonNullable<JoinAttemptDiagnostics['turn']>, 'banned'>, BugReportTurnOutcome>>();
        same<Equal<RecordedJoinFailure, BugReportJoinFailure>>();
        same<Equal<NonNullable<JoinAttemptDiagnostics['intent']>, BugReportAttemptIntent>>();
        same<Equal<IssueReportAttempt['state'], BugReportAttemptState>>();
        same<Equal<IssueReportAttemptConnection['role'], BugReportConnectionRole>>();
        same<Equal<IssueReportAttemptConnection['stats'], BugReportStatsState>>();
        same<Equal<IssueReportAttemptConnection['transitions'][number]['kind'], BugReportTransitionKind>>();
        same<Equal<LinkDropCause, BugReportLinkDropCause>>();
        same<Equal<LinkDegradedKind, BugReportLinkDegradedKind>>();
        same<Equal<WorldSessionState['state'], BugReportWorldState>>();
        same<Equal<Extract<WorldSessionState, { reason: unknown }>['reason'] | 'restarting', BugReportWorldReason>>();
        same<Equal<PresenceLocation | 'unknown', BugReportLocation>>();
        same<Equal<EngineRoundDiagnostics['state'], BugReportEngineState>>();
        // What the mapper builds is the contract's shape (`selected` included).
        same<Equal<keyof IssueReportAttemptConnection, keyof BugReportAttemptConnection>>();
        expect(true).toBe(true);
    });

    it('each runtime list holds the contract list\'s words', () => {
        sameWords(CANDIDATE_TYPES, BUG_REPORT_CANDIDATE_TYPES);
        sameWords(APPLIED_CANDIDATE_TYPES, BUG_REPORT_APPLIED_CANDIDATE_TYPES);
        sameWords(LINK_DEGRADED_KINDS, BUG_REPORT_LINK_DEGRADED_KINDS);
        sameWords([...PRESENCE_LOCATIONS, 'unknown'], BUG_REPORT_LOCATIONS);
        const routes: Record<IceRoute, true> = { 'direct-lan': true, 'direct-nat': true, relayed: true, unknown: true };
        sameWords(Object.keys(routes), BUG_REPORT_ICE_ROUTES);
        const sockets: Record<RelaySocketState, true> = { connecting: true, open: true, closing: true, closed: true };
        sameWords(Object.keys(sockets), BUG_REPORT_RELAY_SOCKET_STATES);
    });

    it('the caps pmd-online keeps are the contract\'s', () => {
        const L = BUG_REPORT_CONNECTION_LIMITS;
        expect(BALANCE.mpDiagnosticAttemptExportCap).toBe(L.attemptsMax);
        expect(BALANCE.mpDiagnosticTransitionCap).toBe(L.transitionsMax);
        expect(BALANCE.mpDiagnosticConnectionCap).toBe(L.connectionsMax);
        expect(BALANCE.partyLinkHealth.rejoinHistoryCap).toBe(L.rejoinHistoryMax);
        expect(BALANCE.worldAvailability.transitionCap).toBe(L.worldTransitionsMax);
    });
});

// ── Fixtures ────────────────────────────────────────────────────────────────

const T0 = Date.parse('2026-12-17T12:00:00.000Z');
const BOB = 'p-bob-Hh3Jk9Lm2Nn4';

function facts(patch: Partial<IssueReportLogFacts> = {}): IssueReportLogFacts {
    return {
        entries: 0,
        dropped: 0,
        sessionMs: 1_000,
        traffic: { party: { send: 0, recv: 0 }, world: { send: 0, recv: 0 } },
        rtt: [],
        host: null,
        hostChanges: 0,
        desyncs: 0,
        recoveries: 0,
        ...patch,
    };
}

/** Nothing online: no party, no world, no traffic, no attempt. */
function offline(patch: Partial<IssueReportInput> = {}): IssueReportInput {
    return {
        build: '2026.12.17+abc1234',
        inParty: false,
        connectedPeers: 0,
        inWorld: false,
        location: 'hub',
        floor: 0,
        chat: { unlocked: true, ui: 'show' },
        log: facts(),
        diagnostics: null,
        alias: () => 'P1',
        attempts: [],
        ...patch,
    };
}

/** A party on B4F, relayed to one teammate, after a failed join. */
function partyOnFloor(): IssueReportInput {
    return offline({
        inParty: true,
        connectedPeers: 1,
        inWorld: true,
        location: 'dungeon',
        floor: 4,
        chat: { unlocked: true, ui: 'show' },
        log: facts({
            entries: 40,
            traffic: { party: { send: 10, recv: 12 }, world: { send: 2, recv: 3 } },
            rtt: [
                { room: 'party', peer: 'P1', samples: 6, medianMs: 84, jitterMs: 12 },
                { room: 'world', peer: 'relay', samples: 3, medianMs: 40, jitterMs: 5 },
            ],
            host: 'me',
            connectivity: {
                routes: [{ peer: 'P1', route: 'relayed' }],
                relayProtocols: [{ peer: 'P1', protocol: 'tcp' }],
                localCandidates: ['host', 'srflx', 'relay'],
                turn: true,
                account: 'signed-in',
                rejoin: 'follow blocked:no-run',
            },
            health: {
                reportTag: '0a1b2c3d',
                pings: [{ room: 'party', peer: 'P1', samples: 20, minMs: 60, medianMs: 84, maxMs: 300 }],
                rates: [{ room: 'party', kind: 'intent', sendPerS: 1.25, recvPerS: 0.5 }],
                buffered: [{ peer: 'P1', currentBytes: 120, maxBytes: 4_096 }],
                drops: { stalled: 1 },
                rejoins: { rejoining: 1, rejoined: 1 },
                rejoinHistory: [{ t: 500, state: 'rejoining' }, { t: 900, state: 'rejoined' }, { t: 950, state: 'idle' }],
                degraded: { tripped: ['ping'], active: [] },
            },
        }),
        diagnostics: { peers: [{ ...UNKNOWN_LINK, route: 'relayed', relayProtocol: 'tcp', peerId: BOB, pingRttMs: 84, pingSpread: pingSpread([84]), connectedAfterJoinMs: 400 }] },
        alias: id => (id === BOB ? 'P1' : '[peer]'),
        intentDelivery: { pending: 1, oldestAgeMs: 300, maxTries: 2, resends: 3, giveUps: 0, buffered: 0 },
        turnClock: { round: 12, waitingOn: 1, waitedMs: 800 },
        world: {
            state: { state: 'lost', reason: 'lost' },
            transitions: [{ at: T0, state: 'in', reason: null }, { at: T0 + 5_000, state: 'lost', reason: 'lost' }],
            unavailable: 'socket-lost',
        },
        attempts: [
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
                    {
                        pc: 'pc2',
                        pairing: true,
                        pairingStartedAt: T0 + 2_000,
                        measuredAt: T0 + 30_000,
                        signalling: 'stable',
                        gathering: 'complete',
                        ice: 'failed',
                        connection: 'failed',
                        transitions: [
                            { at: T0 + 2_000, kind: 'signalling', state: 'have-remote-offer' },
                            { at: T0 + 9_000, kind: 'ice', state: 'failed' },
                        ],
                        local: { host: 2, srflx: 1, prflx: 0, relay: 1 },
                        remote: { host: 0, srflx: 0, prflx: 0, relay: 0 },
                        remoteApplied: { host: 0, mdns: 1, srflx: 1, prflx: 0, relay: 0 },
                        stats: 'available',
                        link: { ...UNKNOWN_LINK, route: 'relayed', localCandidate: 'relay', remoteCandidate: 'srflx', protocol: 'udp', relayProtocol: 'tcp', iceRttMs: 140 },
                    },
                ],
            },
        ],
    });
}

function round(patch: Partial<FloorRoundDiagnostics> = {}): FloorRoundDiagnostics {
    return {
        floor: 4,
        hostId: 'me',
        hosting: true,
        seq: 88,
        round: 12,
        engine: { state: 'running', lastProcessedRound: 11, activeRound: 12, pendingRounds: [13], roundGap: null },
        desync: null,
        lastDesync: 'hash mismatch at round 9',
        lastUnstuck: null,
        resyncing: false,
        recovering: false,
        handover: false,
        turn: {
            open: false,
            engaged: true,
            spent: 1,
            allowance: 1,
            pendingSpends: 0,
            catchingUp: false,
            pendingEffects: 0,
            pendingWork: 0,
            waitingOn: ['P1'],
        },
        ...patch,
    };
}

const entry = (t: number, patch: Partial<MpLogEntry> = {}): MpLogEntry => ({ t, room: 'party', dir: 'send', kind: 'intent', ...patch });

const parses = (value: unknown) => {
    const parsed = BugReportConnectionSchema.safeParse(value);
    if (!parsed.success) throw new Error(JSON.stringify(parsed.error.issues.slice(0, 5)));
    return parsed.data;
};

// ── The section ─────────────────────────────────────────────────────────────

describe('buildBugReportConnection (#6942)', () => {
    it('is null when the session had no party, no Zosma and no recorded join attempt', () => {
        const summary = buildIssueReportSummary(offline());
        expect(hadOnlineSession(summary)).toBe(false);
        expect(buildBugReportConnection({ summary, round: null, events: [] })).toBeNull();
    });

    it.each<[string, Partial<IssueReportInput>]>([
        ['a party now', { inParty: true, connectedPeers: 1 }],
        ['Zosma now', { inWorld: true }],
        ['a party that ended (its report tag kept)', { log: facts({ health: { reportTag: 'deadbeef', pings: [], rates: [], buffered: [], drops: {}, rejoins: {}, rejoinHistory: [], degraded: { tripped: [], active: [] } } }) }],
        ['party traffic', { log: facts({ traffic: { party: { send: 1, recv: 0 }, world: { send: 0, recv: 0 } } }) }],
        ['Zosma that dropped', { world: { state: { state: 'off' }, transitions: [{ at: T0, state: 'lost', reason: 'lost' }], unavailable: null } }],
        ['a recorded join attempt', { attempts: partyOnFloor().attempts }],
    ])('is a section after %s', (_, patch) => {
        const summary = buildIssueReportSummary(offline(patch));
        const section = buildBugReportConnection({ summary, round: null, events: [] });
        expect(section).not.toBeNull();
        parses(section);
    });

    it('carries the summary, the round and the newest entries, and the contract takes it', () => {
        const summary = buildIssueReportSummary(partyOnFloor());
        const section = parses(buildBugReportConnection({ summary, round: round(), events: [entry(1), entry(2, { dir: 'recv', peer: 'P1' })] }));
        expect(section).toMatchObject({
            reportTag: '0a1b2c3d',
            party: { active: true, size: 2 },
            inWorld: true,
            location: 'dungeon',
            floor: 4,
            isHost: true,
            connectivity: { routes: [{ peer: 'P1', route: 'relayed' }], account: 'signed-in', rejoin: 'follow blocked:no-run' },
            intentDelivery: { pending: 1, resends: 3 },
            turnClock: { round: 12, waitingOn: 1, waitedMs: 800 },
            world: { state: 'lost', reason: 'lost', unavailable: 'socket-lost' },
            round: { floor: 4, hostId: 'me', round: 12, lastDesync: 'hash mismatch at round 9', turn: { waitingOn: ['P1'] } },
            recentEvents: [{ t: 1, kind: 'intent' }, { t: 2, dir: 'recv', peer: 'P1' }],
        });
        expect(section.attempts).toHaveLength(1);
        expect(section.attempts[0].connections[0]).toMatchObject({
            label: 'pc2',
            role: 'attempt',
            ice: 'failed',
            transitions: [
                { afterMs: 2_000, kind: 'signalling', state: 'have-remote-offer' },
                { afterMs: 9_000, kind: 'ice', state: 'failed' },
            ],
            selected: { route: 'relayed', relayProtocol: 'tcp', iceRttMs: 140 },
        });
        expect(section.health.rejoinHistory.map(step => step.state)).toEqual(['rejoining', 'rejoined', 'idle']);
        // The report has its own build; the section does not repeat it.
        expect(JSON.stringify(section)).not.toContain('2026.12.17+abc1234');
        expect(worstRoute(section)).toBe('relayed');
    });

    it.each([
        ['consent-required', 'consent-required'],
        ['banned', 'error'],
    ] as const)('reports TURN refused as %s as %s, a word every api-time takes', (turn, reported) => {
        const input = partyOnFloor();
        const attempts = (input.attempts ?? []).map(attempt => ({ ...attempt, turn }));
        const summary = buildIssueReportSummary({ ...input, attempts });
        const section = parses(buildBugReportConnection({ summary, round: null, events: [] }));
        expect(section.attempts.map(attempt => attempt.turn)).toEqual([reported]);
    });

    it('names no peer id, in the links, the round or the events', () => {
        const summary = buildIssueReportSummary(partyOnFloor());
        const section = parses(buildBugReportConnection({
            summary,
            round: round({ hostId: BOB, turn: { ...round().turn, waitingOn: [BOB, 'P1'] } }),
            events: [entry(1, { peer: BOB })],
        }));
        expect(JSON.stringify(section)).not.toContain(BOB);
        expect(section.round?.hostId).toBe('[peer]');
        expect(section.round?.turn.waitingOn).toEqual(['[peer]', 'P1']);
        expect(section.recentEvents[0].peer).toBe('[peer]');
    });

    it('scrubs the free text: round reasons and event details', () => {
        const summary = buildIssueReportSummary(partyOnFloor());
        const section = parses(buildBugReportConnection({
            summary,
            round: round({ desync: 'mismatch for me@example.com', lastUnstuck: 'stuck '.repeat(100) }),
            events: [entry(1, { dir: 'sys', kind: 'mplog', detail: 'GET /pmd/turn?token=SENTINEL failed' })],
        }));
        expect(section.round?.desync).toBe('mismatch for [email]');
        expect(section.round?.lastUnstuck).toHaveLength(BUG_REPORT_CONNECTION_LIMITS.roundTextMaxChars);
        expect(section.recentEvents[0].detail).not.toContain('SENTINEL');
    });

    it('keeps the newest 30 event-log entries, oldest first', () => {
        const events = Array.from({ length: 45 }, (_, i) => entry(i));
        const kept = reportRecentEvents(events);
        expect(kept).toHaveLength(BUG_REPORT_CONNECTION_LIMITS.recentEventsMax);
        expect(kept[0].t).toBe(15);
        expect(kept.at(-1)?.t).toBe(44);
    });

    it('always carries what the relays did for the last room, however much has happened since (doc 49 §6)', () => {
        const signaling = entry(2, { dir: 'sys', kind: 'signaling', detail: 'none delivered (open 1,3,6, refused 4)' });
        const events = [entry(0), entry(1, { dir: 'sys', kind: 'signaling', detail: 'relay 2 delivered after <1s' }), signaling,
            ...Array.from({ length: 45 }, (_, i) => entry(i + 3))];
        const kept = reportRecentEvents(events);
        expect(kept).toHaveLength(BUG_REPORT_CONNECTION_LIMITS.recentEventsMax);
        expect(kept[0]).toMatchObject({ t: 2, kind: 'signaling', detail: 'none delivered (open 1,3,6, refused 4)' });
        expect(kept[1].t).toBe(19);
        expect(kept.filter(({ kind }) => kind === 'signaling')).toHaveLength(1);
        // Still inside the window: nothing is moved.
        expect(reportRecentEvents([entry(0), signaling]).map(({ t }) => t)).toEqual([0, 2]);
    });

    it('names the last few desyncs, earlier floors\' included, ahead of this floor\'s reason', () => {
        const history: FloorDesyncRecord[] = [
            { cause: 'round-gap', floor: 3, round: 12, stopped: true, resync: { outcome: 'yes', ms: 240 } },
            { cause: 'history-gone', floor: 4, round: 9, stopped: false, resync: null },
        ];
        const line = 'F3 r12 round-gap, resync yes 240ms; F4 r9 history-gone (play went on)';
        expect(reportRound(round(), history)?.lastDesync).toBe(`${line} | hash mismatch at round 9`);
        expect(reportRound(round({ lastDesync: null }), history)?.lastDesync).toBe(line);
        expect(reportRound(round({ lastDesync: null }))?.lastDesync).toBeNull();
        // Through the summary and the contract, a word that is not a cause left out.
        const input = partyOnFloor();
        const summary = buildIssueReportSummary({
            ...input,
            log: { ...input.log, recentDesyncs: [...history, { ...history[0], cause: 'aliceAAAAAAAAAAAAAAA' as never }] },
        });
        expect(summary.recentDesyncs).toEqual(history);
        expect(parses(buildBugReportConnection({ summary, round: round(), events: [] })).round?.lastDesync)
            .toBe(`${line} | hash mismatch at round 9`);
    });

    it('is null off a floor for the round', () => {
        expect(reportRound(null)).toBeNull();
    });

    it('holds anything out of range to the contract: long lists, odd words, huge numbers, far-off times', () => {
        const base = buildIssueReportSummary(partyOnFloor());
        const huge = Number.MAX_SAFE_INTEGER * 4;
        const link = base.links[0];
        const attempt = base.attempts[0];
        const connection = attempt.connections[0];
        const summary: IssueReportSummary = {
            ...base,
            party: { active: true, size: 5_000 },
            floor: 12_345,
            links: Array.from({ length: 100 }, () => ({ ...link, medianMs: huge })),
            hostChanges: huge,
            connectivity: { ...base.connectivity, routes: Array.from({ length: 100 }, () => ({ peer: 'P1', route: 'relayed' as const })) },
            health: {
                ...base.health,
                rates: Array.from({ length: 100 }, () => ({ room: 'party' as const, kind: 'not a kind!', sendPerS: 5e9, recvPerS: 1 })),
                rejoinHistory: Array.from({ length: 100 }, (_, t) => ({ t, state: 'rejoined' })),
            },
            world: {
                state: 'sideways',
                reason: 'because',
                unavailable: 'directory-http-5000',
                transitions: Array.from({ length: 20 }, () => ({ at: '+275760-09-13T00:00:00.000Z', state: 'in', reason: null })),
            },
            attempts: Array.from({ length: 10 }, (_, i) => ({
                ...attempt,
                ordinal: i + 1,
                startedAt: '+020000-01-01T00:00:00.000Z',
                connections: Array.from({ length: 100 }, () => ({
                    ...connection,
                    signalling: 'weird',
                    transitions: Array.from({ length: 50 }, () => ({ afterMs: huge, kind: 'ice' as const, state: 'sideways' })),
                })),
            })),
        };
        const events = Array.from({ length: 100 }, (_, i) => entry(i, { kind: 'has spaces in it', detail: 'detail '.repeat(100), bytes: huge }));
        const section = parses(buildBugReportConnection({
            summary,
            round: round({ floor: 5_000, engine: { ...round().engine!, pendingRounds: Array.from({ length: 100 }, (_, i) => i) } }),
            events,
        }));
        const L = BUG_REPORT_CONNECTION_LIMITS;
        expect(section.party.size).toBe(999);
        expect(section.floor).toBe(999);
        expect(section.links).toHaveLength(L.linksMax);
        expect(section.hostChanges).toBe(Number.MAX_SAFE_INTEGER);
        expect(section.health.rates).toHaveLength(L.rateKindsMax);
        expect(section.health.rates[0].kind).toBe('other');
        expect(section.world).toMatchObject({ state: 'off', reason: null, unavailable: null });
        expect(section.world.transitions[0].at).toBeNull();
        expect(section.attempts).toHaveLength(L.attemptsMax);
        expect(section.attempts[0].startedAt).toBeNull();
        expect(section.attempts[0].connections[0].signalling).toBe('unknown');
        expect(section.attempts[0].connections[0].transitions[0].state).toBe('unknown');
        expect(section.round?.engine?.pendingRounds).toHaveLength(L.pendingRoundsMax);
        expect(section.recentEvents[0].kind).toBe('other');
        expect(section.recentEvents[0].detail).toHaveLength(L.eventDetailMaxChars);
    });
});
