import type {
    FloorRoundDiagnostics,
    PartyConnectionDiagnostics,
} from '../../../lib/connection-diagnostics';
import type { MpLogEntry } from '../../../../../shared/lib/net/mp-event-log';
import { REPORT_RECENT_EVENTS, formatConnectionReport } from './party-connection-report';
import { enText } from '../../../../../../testing/en-pack';

function t(key: string, params: Record<string, unknown> = {}): string {
    return enText(key).replace(/\{\{(\w+)\}\}/g, (_match, name: string) => String(params[name] ?? ''));
}

function diagnostics(patch: Partial<PartyConnectionDiagnostics> = {}): PartyConnectionDiagnostics {
    return {
        measuredAt: '2026-09-25T12:34:56.000Z',
        joinedBy: 'join',
        firstPeerAfterJoinMs: 430,
        relays: [
            {
                url: 'wss://relay.example.test/socket?turn=TURN_SECRET',
                state: 'open',
            },
        ],
        peers: [
            {
                peerId: 'TRANSPORT_PEER_ID_SECRET',
                route: 'direct-nat',
                localCandidate: 'host',
                remoteCandidate: 'srflx',
                protocol: 'udp',
                relayProtocol: null,
                iceRttMs: 27,
                consentChecks: { sent: 14, answered: 13 },
                pingRttMs: 64,
                pingSpread: { samples: 4, medianMs: 60, jitterMs: 5 },
                connectedAfterJoinMs: 430,
            },
        ],
        ...patch,
    };
}

describe('party connection report formatting', () => {
    it('includes join, relay, route, RTT and clearly labelled proxy measurements for present peers', () => {
        const report = formatConnectionReport(
            diagnostics(),
            [{ peerId: 'TRANSPORT_PEER_ID_SECRET', name: 'Ash', species: 'Eevee' }],
            t,
        );

        expect(report).toContain('Joined an existing party.');
        expect(report).toContain('First peer connected 430 ms after pairing began');
        expect(report).toContain('Connected 430 ms after pairing began');
        expect(report).toContain('Signaling relay 1: open');
        expect(report).toContain('Current teammate: Ash (Eevee)');
        expect(report).toContain('ICE route: direct through NAT (host → server-reflexive)');
        expect(report).toContain('ICE round trip: 27 ms');
        expect(report).toContain('Game ping round trip: 64 ms');
        expect(report).toContain('Jitter proxy (game-ping variation): 5 ms across 4 samples');
        expect(report).toContain('Loss proxy (ICE consent checks): 13 of 14 replies received; this is not packet loss.');
    });

    it('puts the queued ping beside the probe’s game ping, and only when the probe gave it (ticket 5337 follow-up)', () => {
        const members = [{ peerId: 'TRANSPORT_PEER_ID_SECRET', name: 'Ash', species: 'Eevee' }];
        const probed = formatConnectionReport(
            diagnostics({ peers: [{ ...diagnostics().peers[0], pingRttMs: 44, queuedPingRttMs: 385, pingPath: 'probe' }] }),
            members,
            t,
        );
        expect(probed).toContain('Game ping round trip: 44 ms');
        expect(probed).toContain('Game ping behind queued game traffic: 385 ms');
        const queuedOnly = formatConnectionReport(
            diagnostics({ peers: [{ ...diagnostics().peers[0], queuedPingRttMs: 64, pingPath: 'channel' }] }),
            members,
            t,
        );
        expect(queuedOnly).not.toContain('behind queued game traffic');
    });

    it('omits relay URLs, transport IDs, absent or departed peers, and flattens control characters in names', () => {
        const report = formatConnectionReport(
            diagnostics({
                peers: [
                    ...diagnostics().peers,
                    { ...diagnostics().peers[0], peerId: 'DEPARTED_PEER_ID_SECRET' },
                ],
            }),
            [{ peerId: 'TRANSPORT_PEER_ID_SECRET', name: 'Ash\nInjected row', species: 'Eevee' }],
            t,
        );

        expect(report).toContain('Current teammate: Ash Injected row (Eevee)');
        expect(report).not.toContain('\nInjected row');
        expect(report).not.toContain('DEPARTED_PEER_ID_SECRET');
        expect(report).not.toContain('TRANSPORT_PEER_ID_SECRET');
        expect(report).not.toContain('relay.example.test');
        expect(report).not.toContain('TURN_SECRET');
    });

    it('explains missing timing, RTT, route, relay and proxy measurements', () => {
        const report = formatConnectionReport(
            diagnostics({
                joinedBy: null,
                firstPeerAfterJoinMs: null,
                relays: [],
                peers: [
                    {
                        peerId: 'current-peer',
                        route: 'unknown',
                        localCandidate: null,
                        remoteCandidate: null,
                        protocol: null,
                        relayProtocol: null,
                        iceRttMs: null,
                        consentChecks: null,
                        pingRttMs: null,
                        pingSpread: { samples: 0, medianMs: null, jitterMs: null },
                        connectedAfterJoinMs: null,
                    },
                ],
            }),
            [{ peerId: 'current-peer', name: 'Mina', species: 'Pikachu' }],
            t,
        );

        expect(report).toContain('How this party was joined is unavailable.');
        expect(report).toContain('First-peer timing unavailable');
        expect(report).toContain('No signaling relay state is available.');
        expect(report).toContain('ICE route unavailable');
        expect(report).toContain('ICE RTT unavailable');
        expect(report).toContain('Game ping RTT unavailable');
        expect(report).toContain('Jitter proxy unavailable');
        expect(report).toContain('Loss proxy unavailable');
        expect(report).toContain('Data-channel stats do not expose direct jitter or packet loss.');
    });

    describe('the floor game state (owner playtest 2026-10-06)', () => {
        function game(patch: Partial<FloorRoundDiagnostics> = {}): FloorRoundDiagnostics {
            return {
                floor: 3,
                hostId: 'p1',
                hosting: false,
                seq: 41,
                round: 12,
                engine: { state: 'running', lastProcessedRound: 11, activeRound: 12, pendingRounds: [], roundGap: null },
                desync: null,
                lastDesync: null,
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
                    catchingUp: true,
                    pendingEffects: 1,
                    pendingWork: 2,
                    waitingOn: ['p1'],
                },
                ...patch,
            };
        }

        it('prints the host, both round ledgers, the desync and the turn gate', () => {
            const report = formatConnectionReport(
                diagnostics({
                    game: game({
                        desync: 'Scene replay failed:\nWorld round gap: expected 12, received 13',
                        engine: {
                            state: 'running', lastProcessedRound: 11, activeRound: null,
                            pendingRounds: [], roundGap: 'World round gap: expected 12, received 13',
                        },
                    }),
                }),
                [],
                t,
            );
            expect(report).toContain('Floor game state');
            expect(report).toContain('Floor 3, round 12, event seq 41');
            expect(report).toContain('Floor host: p1');
            expect(report).toContain('Desync: Scene replay failed: World round gap: expected 12, received 13');
            expect(report).toContain('Turn engine: running; last processed round 11; playing round none; queued rounds none');
            expect(report).toContain('Turn engine out of round step: World round gap: expected 12, received 13');
            expect(report).toContain(
                'My turn gate: closed; engaged: yes; actions 1 of 1; unacknowledged actions 0; '
                + 'scene effects pending 1; queued events 2; waiting on p1',
            );
        });

        it('says what the last Unstuck found, so a report shows why somebody needed it', () => {
            const detail = 'buf=attack:Tackle prompt=closed engine=running last=4 active=- queued=0 '
                + 'round=4 gate=closed spent=1/1 wire=0 fx=0 work=0 waiting=1 -> waiting (cleared buffer)';
            const report = formatConnectionReport(diagnostics({ game: game({ lastUnstuck: detail }) }), [], t);
            expect(report).toContain(`Last Unstuck on this floor: ${detail}`);
            expect(formatConnectionReport(diagnostics({ game: game() }), [], t)).not.toContain('Last Unstuck');
        });

        it('keeps a healed desync, and says when the device is not on a floor', () => {
            const healed = formatConnectionReport(
                diagnostics({ game: game({ lastDesync: 'Intent buffer lost p2 #4' }) }),
                [],
                t,
            );
            expect(healed).toContain('Desync: none');
            expect(healed).toContain('Last desync on this floor (resynced since): Intent buffer lost p2 #4');

            expect(formatConnectionReport(diagnostics({ game: null }), [], t)).toContain('Not on a co-op floor.');
            expect(formatConnectionReport(diagnostics(), [], t)).not.toContain('Floor game state');
        });

        it('carries the newest event-log entries, oldest first, capped', () => {
            const events: MpLogEntry[] = Array.from({ length: REPORT_RECENT_EVENTS + 5 }, (_, i) => ({
                t: i * 100,
                room: 'party',
                dir: 'recv',
                kind: 'floorEvent',
                seq: i,
                peer: 'p1',
                detail: i === REPORT_RECENT_EVENTS + 4 ? 'roundAdvanced\n13' : undefined,
            }));
            const report = formatConnectionReport(diagnostics({ recentEvents: events }), [], t);
            expect(report).toContain(`Recent multiplayer events (last ${REPORT_RECENT_EVENTS})`);
            expect(report).not.toContain('#4 p1');
            expect(report).toContain('+0.5s party recv floorEvent #5 p1');
            expect(report).toContain('+3.4s party recv floorEvent #34 p1 — roundAdvanced 13');
            expect(formatConnectionReport(diagnostics({ recentEvents: [] }), [], t))
                .toContain('No multiplayer events recorded.');
        });
    });
});
