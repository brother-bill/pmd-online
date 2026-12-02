import {
    HeartbeatFolder,
    MP_LOG_DETAIL_MAX_CHARS,
    MpEventLog,
    type MpLogEntry,
    PeerAliases,
    mplogDetail,
    payloadFacts,
    rttStats,
    scrubMpDetail,
} from './mp-event-log';

/** The multiplayer event log's pure parts (doc 51 §5): the ring, the aliases, what a payload leaves behind. */
describe('mp-event-log', () => {
    describe('MpEventLog (the ring)', () => {
        it('never holds more than its capacity', () => {
            const log = new MpEventLog<number>(4);
            for (let i = 0; i < 100; i++) log.push(i);
            expect(log.size).toBe(4);
            expect(log.toArray()).toHaveLength(4);
            expect(log.dropped).toBe(96);
        });

        it('evicts the oldest first and reads oldest first, across many wraps', () => {
            const log = new MpEventLog<number>(3);
            log.push(1);
            log.push(2);
            expect(log.toArray()).toEqual([1, 2]);
            log.push(3);
            log.push(4);
            expect(log.toArray()).toEqual([2, 3, 4]);
            for (let i = 5; i <= 11; i++) log.push(i);
            expect(log.toArray()).toEqual([9, 10, 11]);
        });

        it('hands out a copy', () => {
            const log = new MpEventLog<number>(2);
            log.push(1);
            log.toArray().push(99);
            expect(log.toArray()).toEqual([1]);
        });

        it('refuses a capacity it could not honour', () => {
            expect(() => new MpEventLog(0)).toThrow(RangeError);
            expect(() => new MpEventLog(1.5)).toThrow(RangeError);
        });
    });

    describe('PeerAliases', () => {
        it('names peers P1, P2, … in order of first sight, and keeps the name', () => {
            const aliases = new PeerAliases();
            expect(aliases.alias('peer-bob-0123456789')).toBe('P1');
            expect(aliases.alias('peer-eve-0123456789')).toBe('P2');
            expect(aliases.alias('peer-bob-0123456789')).toBe('P1');
            expect(aliases.alias('w-stranger')).toBe('P3');
        });

        it('logs our own ids as me', () => {
            const aliases = new PeerAliases();
            aliases.alias('abcdefghij');
            aliases.self('abcdefghij');
            aliases.self('w-me-12345');
            expect(aliases.alias('abcdefghij')).toBe('me');
            expect(aliases.alias('w-me-12345')).toBe('me');
            expect(aliases.alias('someone-else')).toBe('P2');
        });

        it('rewrites full ids and their sid() prefixes, longest first', () => {
            const aliases = new PeerAliases();
            aliases.alias('Xq7tLm2Pz9RkW4bN8cVd');
            aliases.alias('Hh3Jk9Lm2Nn4Pp5Qq6Rr');
            expect(aliases.rewrite('adopted Xq7tLm\'s floor; host Hh3Jk9Lm2Nn4Pp5Qq6Rr')).toBe(
                "adopted P1's floor; host P2",
            );
        });
    });

    describe('scrubbing a line', () => {
        it('blanks a share code and an id nobody aliased', () => {
            const aliases = new PeerAliases();
            expect(scrubMpDetail('rejoining party K7MQ2Z… via Ab12Cd34Ef56Gh78Ij90', aliases)).toBe(
                'rejoining party [code]… via [id]',
            );
        });

        it('bounds the length', () => {
            const detail = scrubMpDetail('x '.repeat(500), new PeerAliases());
            expect(detail.length).toBe(MP_LOG_DETAIL_MAX_CHARS);
            expect(detail.endsWith('…')).toBe(true);
        });

        it('keeps an mplog line\'s strings and numbers and drops its objects', () => {
            const aliases = new PeerAliases();
            aliases.alias('Xq7tLm2Pz9RkW4bN8cVd');
            const detail = mplogDetail(
                ['#12', 'attack', { kind: 'attack', secret: 'SENTINEL' }, 'from Xq7tLm', 3, null],
                aliases,
            );
            expect(detail).toBe('#12 attack from P1 3');
        });
    });

    describe('payloadFacts', () => {
        it('reads seq only from the known seq\'d envelopes', () => {
            expect(payloadFacts('event', { seq: 7, floor: 1, body: {} }).seq).toBe(7);
            expect(payloadFacts('intent', { seq: 3, from: 'x' }).seq).toBe(3);
            expect(payloadFacts('tblSnap', { tableId: 't', state: { seq: 9 } }).seq).toBe(9);
            expect(payloadFacts('floorHist', { throughSeq: 40 }).seq).toBe(40);
            // A chat line has a seq too: it is not an envelope the log reads.
            expect(payloadFacts('chat', { k: 'q', p: 'x', t: '', ts: 1, seq: 5 }).seq).toBeUndefined();
            expect(payloadFacts('event', { seq: -1 }).seq).toBeUndefined();
            expect(payloadFacts('event', { seq: '7' }).seq).toBeUndefined();
        });

        it('measures the JSON length and keeps no payload', () => {
            const payload = { name: 'Team Bolt', x: 1 };
            const facts = payloadFacts('presence', payload);
            expect(facts).toEqual({ bytes: JSON.stringify(payload).length });
            expect(payloadFacts('bin', new Uint8Array(12)).bytes).toBe(12);
        });

        it('keeps a chat line\'s kind and nothing it says', () => {
            const facts = payloadFacts('chat', { k: 't', p: 'SENTINEL-P', t: 'SENTINEL-T', ts: 1, seq: 1 });
            expect(facts.detail).toBe('k=t');
            expect(JSON.stringify(facts)).not.toContain('SENTINEL');
            expect(payloadFacts('chat', { k: 'SENTINEL' }).detail).toBeUndefined();
        });
    });

    describe('rttStats', () => {
        it('reports the median and the mean step between samples', () => {
            expect(rttStats([])).toBeNull();
            expect(rttStats([80])).toEqual({ samples: 1, medianMs: 80, jitterMs: 0 });
            expect(rttStats([100, 120, 90, 110])).toEqual({ samples: 4, medianMs: 105, jitterMs: 23 });
        });
    });
    describe('HeartbeatFolder (owner 2026-12-02)', () => {
        const GAP = 10_000;
        const SPAN = 60_000;
        /** A ring fed through a folder, as `MpEventLogService.push` does. */
        function ring(capacity = 512) {
            const log = new MpEventLog<MpLogEntry>(capacity);
            const folder = new HeartbeatFolder(GAP, SPAN);
            const push = (entry: MpLogEntry): void => {
                if (!folder.fold(entry)) log.push(entry);
            };
            return { log, folder, push };
        }
        const presence = (t: number, peer = 'P1', bytes = 120): MpLogEntry =>
            ({ t, room: 'party', dir: 'recv', kind: 'presence', peer, bytes });

        it('keeps one line per burst, with its count and span, and the largest payload', () => {
            const { log, push } = ring();
            push(presence(1_000, 'P1', 100));
            push(presence(1_050, 'P1', 180));
            push(presence(1_100, 'P1', 140));
            expect(log.toArray()).toEqual([
                { t: 1_000, room: 'party', dir: 'recv', kind: 'presence', peer: 'P1', bytes: 180, count: 3, spanMs: 100 },
            ]);
        });

        it('leaves a lone heartbeat as it was: no count, no span', () => {
            const { log, push } = ring();
            push(presence(1_000));
            expect(log.toArray()).toEqual([presence(1_000)]);
        });

        it('keeps each room, direction, kind and peer a burst of its own', () => {
            const { log, push } = ring();
            for (let t = 0; t < 1_000; t += 100) {
                push(presence(t, 'P1'));
                push(presence(t, 'P2'));
                push({ t, room: 'party', dir: 'send', kind: 'presence' });
                push({ t, room: 'world', dir: 'recv', kind: 'presence', peer: 'P1' });
                push({ t, room: 'party', dir: 'send', kind: 'rttProbe', peer: 'P1' });
            }
            expect(log.size).toBe(5);
            expect(log.toArray().every(entry => entry.count === 10)).toBe(true);
        });

        it('opens a new line after a gap (a missed heartbeat shows) or past the span', () => {
            const { log, push } = ring();
            push(presence(0));
            push(presence(3_000));
            push(presence(3_000 + GAP + 1));
            for (let t = 30_000; t <= 30_000 + SPAN + 3_000; t += 3_000) push(presence(t));
            const lines = log.toArray();
            expect(lines.map(line => [line.t, line.count ?? 1])).toEqual([
                [0, 2],
                [3_000 + GAP + 1, 1],
                [30_000, 21],
                [30_000 + SPAN + 3_000, 1],
            ]);
            expect(lines[2].spanMs).toBe(SPAN);
        });

        it('never folds a real event, and real events do not break a burst', () => {
            const { log, push } = ring();
            push(presence(0));
            push({ t: 10, room: 'party', dir: 'sys', kind: 'desync', detail: 'hash' });
            push({ t: 20, room: 'party', dir: 'recv', kind: 'event', seq: 4, peer: 'P1' });
            push({ t: 30, room: 'party', dir: 'recv', kind: 'event', seq: 5, peer: 'P1' });
            push(presence(40));
            push({ t: 50, room: 'party', dir: 'sys', kind: 'presence' });
            expect(log.toArray().map(entry => [entry.kind, entry.count ?? 1])).toEqual([
                ['presence', 2], ['desync', 1], ['event', 1], ['event', 1], ['presence', 1],
            ]);
        });

        it('lets 512 lines hold minutes of a 20 Hz walk beside the events, where it held 25 seconds', () => {
            const { log, push } = ring(512);
            let events = 0;
            // Ten minutes: two teammates' presence at 20 Hz both ways, a ping
            // each way every 5 s, and a real event every 2 s.
            for (let t = 0; t < 600_000; t += 50) {
                push(presence(t, 'P1'));
                push(presence(t, 'P2'));
                push({ t, room: 'party', dir: 'send', kind: 'presence' });
                if (t % 5_000 === 0) {
                    push({ t, room: 'party', dir: 'send', kind: 'rttProbe', peer: 'P1' });
                    push({ t, room: 'party', dir: 'recv', kind: 'rttReply', peer: 'P1' });
                }
                if (t % 2_000 === 0) {
                    push({ t, room: 'party', dir: 'recv', kind: 'event', seq: events++, peer: 'P1' });
                }
            }
            expect(log.dropped).toBe(0);
            expect(log.toArray().filter(entry => entry.kind === 'event')).toHaveLength(events);
        });

        it('starts every burst afresh after a reset', () => {
            const { log, folder, push } = ring();
            push(presence(0));
            folder.reset();
            push(presence(100));
            expect(log.size).toBe(2);
        });
    });
});
