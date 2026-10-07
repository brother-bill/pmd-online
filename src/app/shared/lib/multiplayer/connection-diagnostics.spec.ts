import {
    UNKNOWN_LINK,
    connectTimeMs,
    durationBucket,
    linkDropCause,
    pingSpread,
    relaySocketState,
    summarizeLinkStats,
} from './connection-diagnostics';

/**
 * A Chromium-shaped stats report for one data-channel connection. The
 * addresses are there on purpose: the reducer must not copy any of them.
 */
function chromiumReport(local: string, remote: string, extra: Record<string, unknown> = {}) {
    return new Map<string, Record<string, unknown>>([
        ['T01', { id: 'T01', type: 'transport', selectedCandidatePairId: 'CP1', dtlsState: 'connected' }],
        [
            'CP1',
            {
                id: 'CP1',
                type: 'candidate-pair',
                localCandidateId: 'L1',
                remoteCandidateId: 'R1',
                state: 'succeeded',
                nominated: true,
                currentRoundTripTime: 0.0834,
                requestsSent: 40,
                responsesReceived: 38,
            },
        ],
        // A second pair that is NOT selected must be ignored.
        [
            'CP2',
            {
                id: 'CP2',
                type: 'candidate-pair',
                localCandidateId: 'L2',
                remoteCandidateId: 'R1',
                state: 'failed',
                currentRoundTripTime: 9,
            },
        ],
        [
            'L1',
            {
                id: 'L1',
                type: 'local-candidate',
                candidateType: local,
                protocol: 'udp',
                address: '203.0.113.7',
                ip: '203.0.113.7',
                port: 53211,
                url: 'turn:turn.example.net:3478',
                ...extra,
            },
        ],
        ['L2', { id: 'L2', type: 'local-candidate', candidateType: 'host', protocol: 'udp', address: '192.168.1.20' }],
        [
            'R1',
            {
                id: 'R1',
                type: 'remote-candidate',
                candidateType: remote,
                protocol: 'udp',
                address: '198.51.100.9',
                port: 61000,
                relatedAddress: '10.0.0.4',
            },
        ],
    ]);
}

describe('summarizeLinkStats', () => {
    it('reads the SELECTED pair: route, candidate types, ICE round trip and consent checks', () => {
        expect(summarizeLinkStats(chromiumReport('srflx', 'prflx'))).toEqual({
            route: 'direct-nat',
            localCandidate: 'srflx',
            remoteCandidate: 'prflx',
            protocol: 'udp',
            relayProtocol: null,
            iceRttMs: 83,
            consentChecks: { sent: 40, answered: 38 },
        });
    });

    it('names each route', () => {
        expect(summarizeLinkStats(chromiumReport('host', 'host')).route).toBe('direct-lan');
        expect(summarizeLinkStats(chromiumReport('host', 'srflx')).route).toBe('direct-nat');
        expect(summarizeLinkStats(chromiumReport('srflx', 'relay')).route).toBe('relayed');
        const viaTurn = summarizeLinkStats(chromiumReport('relay', 'srflx', { relayProtocol: 'tls' }));
        expect(viaTurn.route).toBe('relayed');
        expect(viaTurn.relayProtocol).toBe('tls');
    });

    it('never carries an address, port, TURN URL or related address out of the report', () => {
        const text = JSON.stringify(summarizeLinkStats(chromiumReport('relay', 'srflx')));
        for (const leak of ['203.0.113.7', '198.51.100.9', '10.0.0.4', '192.168.1.20', '53211', '61000', 'turn:']) {
            expect(text).not.toContain(leak);
        }
    });

    it('finds the pair Firefox flags as selected, with no transport entry', () => {
        const report = [
            { id: 'p', type: 'candidate-pair', selected: true, localCandidateId: 'l', remoteCandidateId: 'r' },
            { id: 'l', type: 'local-candidate', candidateType: 'host', protocol: 'tcp' },
            { id: 'r', type: 'remote-candidate', candidateType: 'host' },
        ];
        expect(summarizeLinkStats(report)).toMatchObject({ route: 'direct-lan', protocol: 'tcp', iceRttMs: null });
    });

    it('falls back to a nominated, succeeded pair', () => {
        const report = [
            { id: 'p', type: 'candidate-pair', nominated: true, state: 'succeeded', localCandidateId: 'l', remoteCandidateId: 'r' },
            { id: 'l', type: 'local-candidate', candidateType: 'srflx' },
            { id: 'r', type: 'remote-candidate', candidateType: 'srflx' },
        ];
        expect(summarizeLinkStats(report).route).toBe('direct-nat');
    });

    it('is unknown while ICE is still checking, or for a report it cannot read', () => {
        expect(summarizeLinkStats([{ id: 'p', type: 'candidate-pair', state: 'in-progress' }])).toEqual(UNKNOWN_LINK);
        expect(summarizeLinkStats([])).toEqual(UNKNOWN_LINK);
        expect(summarizeLinkStats([null, 7, 'x'])).toEqual(UNKNOWN_LINK);
        const bogus = [
            { id: 'p', type: 'candidate-pair', selected: true, localCandidateId: 'l', remoteCandidateId: 'r' },
            { id: 'l', type: 'local-candidate', candidateType: 'martian' },
        ];
        expect(summarizeLinkStats(bogus).route).toBe('unknown');
    });
});

describe('pingSpread', () => {
    it('has no numbers before the first sample, and no jitter from one', () => {
        expect(pingSpread([])).toEqual({ samples: 0, medianMs: null, jitterMs: null });
        expect(pingSpread([42])).toEqual({ samples: 1, medianMs: 42, jitterMs: null });
    });

    it('takes the median and the mean change between consecutive samples', () => {
        // Deltas 20, 40, 20: mean 26.67 → 27
        expect(pingSpread([80, 100, 60, 80])).toEqual({ samples: 4, medianMs: 80, jitterMs: 27 });
        expect(pingSpread([50, 50, 50])).toEqual({ samples: 3, medianMs: 50, jitterMs: 0 });
    });
});

describe('relaySocketState', () => {
    it('names WebSocket ready states and treats anything else as closed', () => {
        expect([0, 1, 2, 3].map(relaySocketState)).toEqual(['connecting', 'open', 'closing', 'closed']);
        expect(relaySocketState(undefined)).toBe('closed');
        expect(relaySocketState(9)).toBe('closed');
    });
});

describe('connectTimeMs', () => {
    it('measures a later arrival from its own pairing start, not from our join (owner playtest 2026-10-06)', () => {
        // We joined an empty room; the teammate arrived nine minutes later
        // and paired in 5.7 s. The report used to print 541901 ms.
        const joinedAt = 1_000_000;
        const pairingStartedAt = joinedAt + 536_201;
        expect(connectTimeMs(pairingStartedAt + 5_700, joinedAt, pairingStartedAt)).toBe(5_700);
    });

    it('measures from our join for a peer already pairing when we joined', () => {
        expect(connectTimeMs(1_430, 1_000, 900)).toBe(430);
    });

    it('falls back to our join without a pairing start, and never goes negative', () => {
        expect(connectTimeMs(1_430, 1_000, null)).toBe(430);
        expect(connectTimeMs(900, 1_000, null)).toBe(0);
    });
});

describe('durationBucket', () => {
    it.each([
        [0, '<1s'], [999, '<1s'],
        [1_000, '1-3s'], [2_999, '1-3s'],
        [3_000, '3-10s'], [9_999, '3-10s'],
        [10_000, '10-30s'], [29_999, '10-30s'],
        [30_000, '>30s'], [Number.MAX_SAFE_INTEGER, '>30s'],
    ] as const)('%i ms is %s', (ms, bucket) => {
        expect(durationBucket(ms)).toBe(bucket);
    });
});

describe('linkDropCause', () => {
    const at = 0;
    const link = (...steps: [kind: 'ice' | 'connection' | 'signalling' | 'gathering', state: string][]) =>
        ({ transitions: steps.map(([kind, state]) => ({ at, kind, state })) });

    it('reads no observed connection as unknown', () => {
        expect(linkDropCause(undefined)).toBe('unknown');
    });

    it('reads a link still connected, or connected then closed, as graceful', () => {
        expect(linkDropCause(link(['ice', 'checking'], ['ice', 'connected'], ['connection', 'connected']))).toBe('graceful');
        expect(linkDropCause(link(['ice', 'connected'], ['ice', 'closed'], ['connection', 'closed']))).toBe('graceful');
        expect(linkDropCause(link())).toBe('graceful');
    });

    it('reads a failure since the last connect as ice-failed, over a disconnect', () => {
        expect(linkDropCause(link(['ice', 'connected'], ['ice', 'disconnected'], ['ice', 'failed']))).toBe('ice-failed');
        expect(linkDropCause(link(['ice', 'connected'], ['connection', 'failed']))).toBe('ice-failed');
    });

    it('reads a disconnect that never came back as ice-disconnected', () => {
        expect(linkDropCause(link(['ice', 'connected'], ['ice', 'disconnected'], ['signalling', 'closed']))).toBe('ice-disconnected');
    });

    it('forgets what came before the link last connected', () => {
        expect(linkDropCause(link(['ice', 'failed'], ['ice', 'checking'], ['ice', 'completed']))).toBe('graceful');
        expect(linkDropCause(link(['ice', 'disconnected'], ['ice', 'connected'], ['gathering', 'complete']))).toBe('graceful');
    });
});
