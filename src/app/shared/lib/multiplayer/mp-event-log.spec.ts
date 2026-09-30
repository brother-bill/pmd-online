import {
    MP_LOG_DETAIL_MAX_CHARS,
    MpEventLog,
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
});
