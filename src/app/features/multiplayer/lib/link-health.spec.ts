import { BALANCE } from '../../../shared/config/balance.config';
import {
    LinkHealthMonitor,
    MessageRateWindow,
    SessionPingStats,
    type LinkDegradedKind,
    type LinkHealthConfig,
} from './link-health';

/**
 * Link health (owner 2026-12-02): a session's pings in bounded memory, the
 * message rates over the last 30 s, and the monitor whose trips are the one
 * automatic report per kind per session.
 */

const CONFIG: LinkHealthConfig = { ...BALANCE.partyLinkHealth };

describe('SessionPingStats', () => {
    it('reads nothing measured as nulls, not zeros', () => {
        expect(new SessionPingStats().stats()).toEqual({ samples: 0, minMs: null, medianMs: null, maxMs: null });
    });

    it('counts every sample of the session, with the min and max exact and the median to its bucket', () => {
        const stats = new SessionPingStats();
        // An hour at one ping per 5 s, mostly 60-ish with a bad patch.
        for (let i = 0; i < 720; i++) stats.add(i % 10 === 0 ? 900 : 60 + (i % 7));
        stats.add(2_345);
        const read = stats.stats();
        expect(read.samples).toBe(721);
        expect(read.minMs).toBe(60);
        expect(read.maxMs).toBe(2_345);
        expect(Math.abs(read.medianMs! - 63)).toBeLessThanOrEqual(5);
    });

    it('keeps the median inside what was seen, and takes past 10 s at its floor', () => {
        const small = new SessionPingStats();
        small.add(3);
        expect(small.stats()).toEqual({ samples: 1, minMs: 3, medianMs: 3, maxMs: 3 });
        const huge = new SessionPingStats();
        huge.add(30_000);
        huge.add(40_000);
        huge.add(50_000);
        expect(huge.stats()).toMatchObject({ minMs: 30_000, medianMs: 30_000, maxMs: 50_000 });
    });

    it('ignores what is not a round trip', () => {
        const stats = new SessionPingStats();
        stats.add(Number.NaN);
        stats.add(-5);
        stats.add(Infinity);
        expect(stats.stats().samples).toBe(0);
    });
});

describe('MessageRateWindow', () => {
    it('gives messages per second by room, kind and direction over the window, busiest first', () => {
        const window = new MessageRateWindow(30_000);
        const t0 = 1_000_000;
        for (let s = 0; s < 30; s++) {
            window.record('party', 'send', 'presence', t0 + s * 1000);
            window.record('party', 'recv', 'presence', t0 + s * 1000);
            window.record('party', 'recv', 'presence', t0 + s * 1000 + 500);
            if (s % 5 === 0) window.record('party', 'send', 'rttProbe', t0 + s * 1000);
        }
        window.record('world', 'send', 'chat', t0 + 29_000);
        expect(window.rates(t0 + 29_999)).toEqual([
            { room: 'party', kind: 'presence', sendPerS: 1, recvPerS: 2 },
            { room: 'party', kind: 'rttProbe', sendPerS: 0.2, recvPerS: 0 },
            { room: 'world', kind: 'chat', sendPerS: 0.03, recvPerS: 0 },
        ]);
    });

    it('counts a kind it does not know as other: the list is closed', () => {
        const window = new MessageRateWindow(30_000);
        window.record('party', 'send', 'CHAT-SENTINEL-7f3a', 0);
        window.record('party', 'send', 'presence', 0);
        expect(window.rates(0).map(rate => rate.kind).sort()).toEqual(['other', 'presence']);
    });

    it('forgets what is older than the window', () => {
        const window = new MessageRateWindow(30_000);
        window.record('party', 'send', 'presence', 0);
        expect(window.rates(29_999)).toHaveLength(1);
        expect(window.rates(30_000)).toEqual([]);
        // A bucket reused a window later starts from nothing.
        window.record('party', 'send', 'intent', 30_000);
        expect(window.rates(30_000)).toEqual([{ room: 'party', kind: 'intent', sendPerS: 0.03, recvPerS: 0 }]);
    });
});

describe('LinkHealthMonitor', () => {
    function monitor(config: Partial<LinkHealthConfig> = {}, random = () => 0) {
        const trips: [LinkDegradedKind, boolean][] = [];
        const health = new LinkHealthMonitor({ ...CONFIG, ...config }, random);
        health.onTrip = (kind, send) => trips.push([kind, send]);
        return { health, trips };
    }

    describe('ping', () => {
        it('trips once the median has stayed above the bound for the whole window', () => {
            const { health, trips } = monitor();
            const step = BALANCE.partyPingProbeMs;
            let t = 0;
            for (; t < CONFIG.pingWindowMs; t += step) health.rtt('P1', CONFIG.pingMedianMs + 100, t);
            expect(trips).toEqual([]);
            expect(health.active(t - step)).toEqual([]);
            health.rtt('P1', CONFIG.pingMedianMs + 100, t);
            expect(trips).toEqual([['ping', true]]);
            expect(health.active(t)).toEqual(['ping']);
        });

        it('does not trip on a spike: the median is what counts', () => {
            const { health, trips } = monitor();
            for (let t = 0; t <= 60_000; t += 5_000) health.rtt('P1', t % 20_000 === 0 ? 2_000 : 80, t);
            expect(trips).toEqual([]);
        });

        it('needs enough samples in the window', () => {
            const { health, trips } = monitor({ pingMinSamples: 4 });
            // A sample every 15 s: the link is old enough, the window too thin.
            for (let t = 0; t <= 60_000; t += 15_000) health.rtt('P1', 900, t);
            expect(trips).toEqual([]);
        });

        it('stops being active when the link recovers, and a forgotten link starts afresh', () => {
            const { health } = monitor();
            for (let t = 0; t <= 30_000; t += 5_000) health.rtt('P1', 900, t);
            expect(health.active(30_000)).toEqual(['ping']);
            for (let t = 35_000; t <= 65_000; t += 5_000) health.rtt('P1', 50, t);
            expect(health.active(65_000)).toEqual([]);
            health.forget('P1');
            health.rtt('P1', 900, 70_000);
            expect(health.active(70_000)).toEqual([]);
        });
    });

    describe('buffer', () => {
        it('trips when a channel stays over the bound for the whole span, and resets when it drains', () => {
            const { health, trips } = monitor();
            const over = CONFIG.bufferedBytes + 1;
            health.buffered('P1', over, 0);
            health.buffered('P1', 0, 5_000);
            health.buffered('P1', over, 6_000);
            health.buffered('P1', over, 6_000 + CONFIG.bufferedForMs - 1);
            expect(trips).toEqual([]);
            health.buffered('P1', over, 6_000 + CONFIG.bufferedForMs);
            expect(trips).toEqual([['buffer', true]]);
            expect(health.active(6_000 + CONFIG.bufferedForMs)).toEqual(['buffer']);
        });
    });

    describe('rejoins', () => {
        it(`trips at ${CONFIG.rejoinCount} rejoins inside the window, not spread past it`, () => {
            const spread = monitor();
            for (let i = 0; i < CONFIG.rejoinCount; i++) spread.health.rejoin(i * CONFIG.rejoinWindowMs);
            expect(spread.trips).toEqual([]);

            const { health, trips } = monitor();
            for (let i = 0; i < CONFIG.rejoinCount; i++) health.rejoin(i * 60_000);
            expect(trips).toEqual([['rejoins', true]]);
            expect(health.active(CONFIG.rejoinWindowMs - 1)).toEqual(['rejoins']);
            expect(health.active((CONFIG.rejoinCount - 1) * 60_000 + CONFIG.rejoinWindowMs)).toEqual([]);
        });
    });

    describe('hash', () => {
        it('trips on the first mismatch and stays active for the hint\'s span', () => {
            const { health, trips } = monitor();
            health.hashMismatch(1_000);
            expect(trips).toEqual([['hash', true]]);
            expect(health.active(1_000 + CONFIG.hashHintMs - 1)).toEqual(['hash']);
            expect(health.active(1_000 + CONFIG.hashHintMs)).toEqual([]);
        });
    });

    describe('once per session', () => {
        it('trips each kind at most once, however often its condition holds again', () => {
            const { health, trips } = monitor();
            for (let i = 0; i < 5; i++) health.hashMismatch(i * 100_000);
            for (let i = 0; i < 9; i++) health.rejoin(i * 1_000);
            for (let t = 0; t <= 120_000; t += 1_000) health.buffered('P1', CONFIG.bufferedBytes * 2, t);
            for (let t = 0; t <= 120_000; t += 5_000) health.rtt('P1', 2_000, t);
            for (let t = 0; t <= 120_000; t += 5_000) health.rtt('P2', 2_000, t);
            expect(trips).toEqual([['hash', true], ['rejoins', true], ['buffer', true], ['ping', true]]);
            expect(health.tripped()).toEqual(['ping', 'buffer', 'rejoins', 'hash']);
        });

        it('a trip the sample leaves out is recorded, never sent, and never retried', () => {
            const rolls = [0.9, 0.1];
            const { health, trips } = monitor({ reportSampleRate: 0.5 }, () => rolls.shift() ?? 0);
            health.hashMismatch(0);
            health.hashMismatch(1);
            expect(trips).toEqual([['hash', false]]);
            expect(health.tripped()).toEqual(['hash']);
            // The next kind takes the next roll.
            health.buffered('P1', CONFIG.bufferedBytes * 2, 0);
            health.buffered('P1', CONFIG.bufferedBytes * 2, CONFIG.bufferedForMs);
            expect(trips).toEqual([['hash', false], ['buffer', true]]);
        });

        it('a sample rate of 0 sends nothing', () => {
            const { health, trips } = monitor({ reportSampleRate: 0 }, () => 0);
            health.hashMismatch(0);
            expect(trips).toEqual([['hash', false]]);
        });
    });
});
