import { BALANCE } from '../../../shared/config/balance.config';
import { RHYTHM } from '../config/rhythm.config';
import { parseRhythmMessage } from '../../../shared/lib/multiplayer/parse';
import { RHYTHM_LIMITS, RHYTHM_VERSION } from '../../../shared/lib/multiplayer/rhythm-protocol';
import { parseBeatmap } from './beatmap';
import {
    anchorAt,
    appendHits,
    authorityVerdict,
    clockSample,
    countInTimeline,
    decodeHits,
    driftCorrection,
    encodeHits,
    endIsBinding,
    estimateClock,
    gameplayFingerprintInput,
    hasPlayableNotes,
    hasSeat,
    isNextSequence,
    lobbyAllReady,
    mayStartLobby,
    mustAskForSeat,
    resolveProposals,
    runIncompatibility,
    songPositionAt,
    timelineFromAnchor,
    type ClockSample,
    type RhythmHit,
} from './rhythm-sync';

/**
 * The agreement rules of a shared Stadium run, with every timestamp handed
 * in. The multi-client behaviour built on them is `rhythm-session.service.spec.ts`.
 */
describe('rhythm-sync: clock estimation', () => {
    /** One exchange between a client and a coordinator `offset` ms ahead. */
    function exchange(t0: number, offset: number, up: number, down: number, hold = 1): ClockSample {
        const t1 = t0 + up + offset;
        const t2 = t1 + hold;
        const t3 = t2 - offset + down;
        return clockSample(t0, t1, t2, t3)!;
    }

    it('recovers the offset exactly when the legs are symmetric', () => {
        const sample = exchange(1_000, 5_432, 40, 40);
        expect(sample.offsetMs).toBe(5_432);
        expect(sample.rttMs).toBe(80);
    });

    it('is off by half the asymmetry, never more', () => {
        const sample = exchange(1_000, -2_000, 10, 90);
        expect(sample.rttMs).toBe(100);
        expect(Math.abs(sample.offsetMs - -2_000)).toBe(40);
    });

    it('refuses an exchange that cannot have happened', () => {
        expect(clockSample(100, 50, 40, 200)).toBeNull();
        expect(clockSample(100, 50, 60, 90)).toBeNull();
        expect(clockSample(0, 500, 100_000, 10)).toBeNull();
        expect(clockSample(Number.NaN, 1, 2, 3)).toBeNull();
    });

    it('prefers the fastest round trips and drops the slow and the stale', () => {
        const opts = { nowMs: 50_000, maxRttMs: 800, maxAgeMs: 30_000, bestFraction: 0.5 };
        const samples: ClockSample[] = [
            { offsetMs: 1_000, rttMs: 40, receivedAtMs: 49_000 },
            { offsetMs: 1_004, rttMs: 44, receivedAtMs: 49_100 },
            { offsetMs: 1_300, rttMs: 600, receivedAtMs: 49_200 },
            { offsetMs: 1_250, rttMs: 500, receivedAtMs: 49_300 },
            // Outliers that must not vote at all.
            { offsetMs: 9_000, rttMs: 2_000, receivedAtMs: 49_400 },
            { offsetMs: -9_000, rttMs: 10, receivedAtMs: 1_000 },
        ];
        const estimate = estimateClock(samples, opts)!;
        expect(estimate.samples).toBe(4);
        expect(estimate.rttMs).toBe(40);
        expect(estimate.offsetMs).toBe(1_002);
    });

    it('has no estimate without a usable sample', () => {
        expect(
            estimateClock([{ offsetMs: 1, rttMs: 5_000, receivedAtMs: 0 }], {
                nowMs: 0,
                maxRttMs: 800,
                maxAgeMs: 1_000,
                bestFraction: 0.5,
            }),
        ).toBeNull();
    });
});

describe('rhythm-sync: the timeline', () => {
    it('projects a coordinator anchor onto a skewed local clock', () => {
        // Coordinator is 7s ahead. At ITS 20_000 the song was at 1_500.
        const timeline = timelineFromAnchor({ coordinatorTimeMs: 20_000, songPositionMs: 1_500 }, 7_000);
        // Our 13_000 is their 20_000.
        expect(songPositionAt(timeline, 13_000)).toBe(1_500);
        expect(songPositionAt(timeline, 43_000)).toBe(31_500);
    });

    it('round-trips through a coordinator-published anchor', () => {
        const own = countInTimeline(5_000, 4_000);
        expect(songPositionAt(own, 5_000)).toBe(-4_000);
        const anchor = anchorAt(own, 12_000);
        expect(anchor).toEqual({ coordinatorTimeMs: 12_000, songPositionMs: 3_000 });
        const follower = timelineFromAnchor(anchor, -250);
        expect(songPositionAt(follower, 12_250)).toBe(3_000);
    });

    it('a new count-in is long enough for the highway to fill', () => {
        expect(BALANCE.stadiumSync.countInMs).toBeGreaterThan(RHYTHM.approachMs);
        expect(BALANCE.stadiumSync.countInMs).toBeGreaterThanOrEqual(RHYTHM.leadInMs);
    });
});

describe('rhythm-sync: agreement', () => {
    const run = (runId: string) => ({
        runId,
        chartId: 'c',
        gameplayFingerprint: 'f',
        rulesVersion: 1,
        durationMs: 60_000,
    });

    it('resolves simultaneous proposals to the electHost proposer, whoever heard them', () => {
        const a = { peerId: 'peer-b', run: run('rb') };
        const b = { peerId: 'peer-a', run: run('ra') };
        const c = { peerId: 'peer-c', run: run('rc') };
        expect(resolveProposals([a, b, c])?.run.runId).toBe('ra');
        expect(resolveProposals([c, b, a])?.run.runId).toBe('ra');
        expect(resolveProposals([])).toBeNull();
    });

    it('names the first incompatibility, and accepts an identical run', () => {
        const local = { chartId: 'c', gameplayFingerprint: 'f', rulesVersion: 1, durationMs: 60_000 };
        expect(runIncompatibility(local, { ...local })).toBeNull();
        expect(runIncompatibility(local, { ...local, chartId: 'x' })).toBe('chart');
        expect(runIncompatibility(local, { ...local, rulesVersion: 2 })).toBe('rules');
        expect(runIncompatibility(local, { ...local, gameplayFingerprint: 'g' })).toBe('fingerprint');
        expect(runIncompatibility(local, { ...local, durationMs: 59_999 })).toBe('duration');
    });

    describe('authority', () => {
        const auth = (coordinatorId: string, generation: number, stateSeq: number) => ({
            coordinatorId,
            generation,
            stateSeq,
        });

        it('binds the claim to the transport sender', () => {
            expect(authorityVerdict(null, auth('a', 0, 1), 'b')).toBe('forged');
        });

        it('takes strictly increasing sequences inside a generation', () => {
            const current = auth('a', 0, 5);
            expect(authorityVerdict(current, auth('a', 0, 6), 'a')).toBe('newer');
            expect(authorityVerdict(current, auth('a', 0, 5), 'a')).toBe('stale');
            expect(authorityVerdict(current, auth('a', 0, 4), 'a')).toBe('stale');
        });

        it('takes a newer generation from a new coordinator, never an older one', () => {
            const current = auth('a', 1, 40);
            expect(authorityVerdict(current, auth('b', 2, 1), 'b')).toBe('newer');
            expect(authorityVerdict(current, auth('a', 0, 99), 'a')).toBe('stale');
        });

        it('settles a split generation the same way on both sides', () => {
            expect(authorityVerdict(auth('c', 2, 3), auth('b', 2, 1), 'b')).toBe('newer');
            expect(authorityVerdict(auth('b', 2, 1), auth('c', 2, 9), 'c')).toBe('stale');
        });

        it('binds an end only from the current or a newer authority', () => {
            const current = auth('b', 1, 7);
            expect(endIsBinding(current, auth('b', 1, 7), 'b')).toBe(true);
            expect(endIsBinding(current, auth('a', 0, 9), 'a')).toBe(false);
            expect(endIsBinding(current, auth('b', 1, 7), 'c')).toBe(false);
            expect(endIsBinding(current, auth('c', 2, 0), 'c')).toBe(true);
        });

        it('applies a sequence only when it increases', () => {
            expect(isNextSequence(undefined, 0)).toBe(true);
            expect(isNextSequence(3, 4)).toBe(true);
            expect(isNextSequence(3, 3)).toBe(false);
            expect(isNextSequence(3, 1)).toBe(false);
        });
    });
});

describe('rhythm-sync: the chart', () => {
    const raw = {
        track: 'custom/song',
        title: 'Song',
        durationSec: 10,
        notes: [
            { t: 1, lane: 'down', strength: 0.2 },
            { t: 2, lane: 'left', strength: 0.9 },
        ],
    };

    it('fingerprints gameplay only — strengths and titles do not split a room', () => {
        const a = gameplayFingerprintInput(parseBeatmap(raw, 'song'));
        const b = gameplayFingerprintInput(
            parseBeatmap({ ...raw, title: 'Renamed', notes: raw.notes.map(n => ({ ...n, strength: 1 })) }, 'song'),
        );
        expect(b).toEqual(a);
        const moved = gameplayFingerprintInput(
            parseBeatmap({ ...raw, notes: [{ t: 1.001, lane: 'down' }, raw.notes[1]] }, 'song'),
        );
        expect(moved).not.toEqual(a);
    });

    it('knows when a join has nothing left to play', () => {
        const chart = parseBeatmap(raw, 'song');
        const miss = RHYTHM.windows.miss;
        expect(hasPlayableNotes(chart, 2_000 + miss, miss)).toBe(true);
        expect(hasPlayableNotes(chart, 2_000 + miss + 1, miss)).toBe(false);
    });
});

describe('rhythm-sync: drift correction', () => {
    const cfg = { deadbandMs: 30, rateGainPerMs: 0.0004, maxRateDelta: 0.05, seekThresholdMs: 750 };

    it('leaves audio inside the deadband exactly alone', () => {
        expect(driftCorrection(29, cfg)).toEqual({ kind: 'rate', rate: 1 });
        expect(driftCorrection(-30, cfg)).toEqual({ kind: 'rate', rate: 1 });
    });

    it('slows audio that is ahead and speeds audio that is behind, bounded', () => {
        const ahead = driftCorrection(80, cfg);
        const behind = driftCorrection(-80, cfg);
        expect(ahead.kind === 'rate' && ahead.rate).toBeCloseTo(0.98, 5);
        expect(behind.kind === 'rate' && behind.rate).toBeCloseTo(1.02, 5);
        const far = driftCorrection(-700, cfg);
        expect(far.kind === 'rate' && far.rate).toBe(1.05);
    });

    it('re-seeks rather than nudging past the threshold', () => {
        expect(driftCorrection(751, cfg)).toEqual({ kind: 'seek' });
        expect(driftCorrection(-2_000, cfg)).toEqual({ kind: 'seek' });
    });
});

describe('rhythm-sync: the lobby', () => {
    it('only the coordinator may start it', () => {
        const authority = { coordinatorId: 'peer-b', generation: 2, stateSeq: 9 };
        expect(mayStartLobby('peer-b', authority)).toBe(true);
        expect(mayStartLobby('peer-a', authority)).toBe(false);
    });

    it('starts on its own only with company, and only with nobody waiting', () => {
        expect(lobbyAllReady([])).toBe(false);
        expect(lobbyAllReady([{ ready: true }])).toBe(false);
        expect(lobbyAllReady([{ ready: true }, { ready: true }])).toBe(true);
        expect(lobbyAllReady([{ ready: true }, { ready: false }, { ready: true }])).toBe(false);
    });

    it('seats up to capacity, the coordinator counted', () => {
        const cap = BALANCE.stadiumSync.maxDancers;
        expect(hasSeat(cap - 1, cap)).toBe(true);
        expect(hasSeat(cap, cap)).toBe(false);
    });

    it('asks for a seat only when the room could already fill the run', () => {
        const cap = BALANCE.stadiumSync.maxDancers;
        expect(mustAskForSeat(cap - 1, cap)).toBe(false);
        expect(mustAskForSeat(cap, cap)).toBe(true);
        expect(mustAskForSeat(49, cap)).toBe(true);
    });

    it('caps a run within what the wire can carry', () => {
        expect(BALANCE.stadiumSync.maxDancers).toBeLessThanOrEqual(RHYTHM_LIMITS.capacity);
        // The coordinator re-advertises a lobby well before anybody forgets it.
        expect(BALANCE.stadiumSync.lobbyHeartbeatMs * 2).toBeLessThan(BALANCE.stadiumSync.runStaleMs);
    });
});

describe('rhythm-sync: per-note hits', () => {
    const hits: RhythmHit[] = [
        { note: 0, judgement: 'perfect' },
        { note: 1, judgement: 'great' },
        { note: 35, judgement: 'miss' },
        { note: 2_000, judgement: 'good' },
    ];

    it('round-trips through the wire format, and the parser accepts it', () => {
        const encoded = encodeHits(hits, RHYTHM_LIMITS.hitsChars)!;
        expect(encoded).toBe('0p 1g zm 1jko');
        expect(decodeHits(encoded)).toEqual(hits);
        const parsed = parseRhythmMessage({
            version: RHYTHM_VERSION, kind: 'participant', runId: 'r', seq: 1, joinPositionMs: 0, status: 'playing',
            score: 0, combo: 0, maxCombo: 0, judged: 0, accountable: 0, hits: encoded,
        });
        expect(parsed?.kind === 'participant' && parsed.hits).toBe(encoded);
    });

    it('nothing to send is undefined, and nothing received is empty', () => {
        expect(encodeHits([], RHYTHM_LIMITS.hitsChars)).toBeUndefined();
        expect(decodeHits(undefined)).toEqual([]);
    });

    it('keeps the newest hits when a batch would not fit, and drops notes off the wire’s range', () => {
        expect(encodeHits(hits, 6)).toBe('1jko');
        expect(encodeHits(hits, 7)).toBe('zm 1jko');
        expect(encodeHits([{ note: -1, judgement: 'perfect' }, { note: 1.5, judgement: 'good' }, { note: 3, judgement: 'great' }], 100)).toBe(
            '3g',
        );
        const many = Array.from({ length: 400 }, (_, note): RhythmHit => ({ note: 100_000 + note, judgement: 'perfect' }));
        const encoded = encodeHits(many, RHYTHM_LIMITS.hitsChars)!;
        expect(encoded.length).toBeLessThanOrEqual(RHYTHM_LIMITS.hitsChars);
        expect(decodeHits(encoded).at(-1)?.note).toBe(100_399);
    });

    it('a ring keeps the last N', () => {
        const ring = appendHits(hits.slice(0, 3), hits.slice(3), 2);
        expect(ring).toEqual([hits[2], hits[3]]);
    });
});
