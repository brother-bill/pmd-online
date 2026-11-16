import { parseWorldClientFrame, WORLD_MAX_FRAME_BYTES, WorldPayloadSchema } from '@singularity/pmd-contracts';
import { parseRhythmMessage } from './parse';
import { RHYTHM_ACTIONS, RHYTHM_LIMITS, RHYTHM_VERSION, type RhythmMessage } from './rhythm-protocol';
import { decodeRhythmFromWorld, encodeRhythmForWorld } from './rhythm-world-codec';

const version = RHYTHM_VERSION;
const run = { runId: 'run', chartId: 'track', gameplayFingerprint: 'hash', rulesVersion: 1, durationMs: 90_000 };
const authority = { coordinatorId: 'host', generation: 0, stateSeq: 1 };
const participant = {
    version, kind: 'participant', runId: 'run', seq: 1, joinPositionMs: -3000,
    status: 'playing', score: 100, combo: 1, maxCombo: 2, judged: 3, accountable: 10, hits: '0p 1g 2o 3m',
} as const;

const messages: RhythmMessage[] = [
    { version, kind: 'hello' }, { version, kind: 'hello', runId: 'run' },
    { version, kind: 'proposal', run },
    { version, kind: 'state', run, authority, phase: 'count-in', coordinatorTimeMs: 100.5, songPositionMs: -3000 },
    {
        version, kind: 'state', run, authority, phase: 'lobby',
        coordinatorTimeMs: 0, songPositionMs: 0, timeBase: 'server', capacity: 8,
    },
    {
        version, kind: 'state', run, authority, phase: 'playing',
        coordinatorTimeMs: 1e12, songPositionMs: 40_000, timeBase: 'local', capacity: 4,
    },
    { version, kind: 'reject', runId: 'run', reason: 'full' },
    { version, kind: 'clock-request', runId: 'run', requestId: 'probe' },
    { version, kind: 'clock-reply', runId: 'run', requestId: 'probe', coordinatorReceiveMs: 10, coordinatorSendMs: 11 },
    participant,
    {
        version, kind: 'participant', runId: 'run', seq: 0, joinPositionMs: 0,
        status: 'waiting', score: 0, combo: 0, maxCombo: 0, judged: 0, accountable: 0,
    },
    { version, kind: 'leave', runId: 'run', seq: 2 },
    { version, kind: 'end', runId: 'run', authority, reason: 'coordinator-left' },
];

/** The relay's own hop: a JSON text frame each way. */
const overTheWire = (m: RhythmMessage): unknown =>
    decodeRhythmFromWorld(WorldPayloadSchema.parse(JSON.parse(JSON.stringify(encodeRhythmForWorld(m)))));

const byteLength = (text: string): number => new TextEncoder().encode(text).length;

describe('rhythm-world-codec', () => {
    it.each(messages)('round-trips $kind exactly as the party room’s JSON carries it', message => {
        const partyJson: unknown = JSON.parse(JSON.stringify(message));
        expect(decodeRhythmFromWorld(encodeRhythmForWorld(message))).toEqual(partyJson);
        expect(overTheWire(message)).toEqual(partyJson);
        expect(parseRhythmMessage(overTheWire(message))).toEqual(parseRhythmMessage(partyJson));
        expect(parseRhythmMessage(overTheWire(message))).not.toBeNull();
    });

    it.each(messages)('encodes $kind as a payload the world relay carries', message => {
        const encoded = encodeRhythmForWorld(message);
        expect(WorldPayloadSchema.safeParse(encoded).success).toBe(true);
        for (const value of Object.values(encoded)) expect(['string', 'number']).toContain(typeof value);
    });

    it('flattens nested records into dotted keys', () => {
        expect(encodeRhythmForWorld({ version, kind: 'end', runId: 'run', authority, reason: 'completed' })).toEqual({
            version, kind: 'end', runId: 'run', reason: 'completed',
            'authority.coordinatorId': 'host', 'authority.generation': 0, 'authority.stateSeq': 1,
        });
    });

    it('fits the widest message into one client msg frame', () => {
        const id = (c: string): string => c.repeat(RHYTHM_LIMITS.idChars);
        const widestRun = {
            runId: id('r'), chartId: id('c'), gameplayFingerprint: id('f'),
            rulesVersion: RHYTHM_LIMITS.rulesVersion, durationMs: RHYTHM_LIMITS.durationMs - 0.123456789,
        };
        const widestAuthority = {
            coordinatorId: id('p'), generation: RHYTHM_LIMITS.sequence, stateSeq: RHYTHM_LIMITS.sequence,
        };
        const hits = ['1000p', ...Array.from({ length: 95 }, () => 'zzzp')].join(' ');
        expect(hits.length).toBe(RHYTHM_LIMITS.hitsChars);
        const widest: RhythmMessage[] = [
            {
                version, kind: 'state', run: widestRun, authority: widestAuthority, phase: 'playing',
                coordinatorTimeMs: RHYTHM_LIMITS.timestampMs - 0.123456789,
                songPositionMs: widestRun.durationMs - 0.123456789, timeBase: 'server', capacity: RHYTHM_LIMITS.capacity,
            },
            {
                version, kind: 'participant', runId: id('r'), seq: RHYTHM_LIMITS.sequence,
                joinPositionMs: -RHYTHM_LIMITS.countInMs + 0.123456789, status: 'finished',
                score: RHYTHM_LIMITS.score, combo: RHYTHM_LIMITS.count - 1, maxCombo: RHYTHM_LIMITS.count - 1,
                judged: RHYTHM_LIMITS.count - 1, accountable: RHYTHM_LIMITS.count - 1, hits,
            },
            {
                version, kind: 'clock-reply', runId: id('r'), requestId: id('q'),
                coordinatorReceiveMs: RHYTHM_LIMITS.timestampMs - 0.5, coordinatorSendMs: RHYTHM_LIMITS.timestampMs,
            },
            { version, kind: 'end', runId: id('r'), authority: widestAuthority, reason: 'coordinator-left' },
        ];
        for (const message of widest) {
            expect(parseRhythmMessage(message), message.kind).toEqual(message);
            const frame = { t: 'msg', a: RHYTHM_ACTIONS.message, d: encodeRhythmForWorld(message), to: 'w'.repeat(32) };
            const text = JSON.stringify(frame);
            expect(byteLength(text), message.kind).toBeLessThanOrEqual(WORLD_MAX_FRAME_BYTES);
            expect(parseWorldClientFrame(text), message.kind).toEqual(frame);
            expect(parseRhythmMessage(decodeRhythmFromWorld(frame.d))).toEqual(message);
        }
    });

    it('leaves the version gate to the parser: v1 decodes and is ignored', () => {
        for (const message of messages) {
            const v1 = encodeRhythmForWorld({ ...message, version: 1 } as unknown as RhythmMessage);
            expect(v1['version']).toBe(1);
            expect(parseRhythmMessage(decodeRhythmFromWorld(v1))).toBeNull();
        }
    });

    it('rejects a participant whose hits are malformed on the world path too', () => {
        for (const hits of ['0x', '00p', '0p  1g', `${(RHYTHM_LIMITS.count + 1).toString(36)}m`, 'z'.repeat(481)]) {
            const d = { ...encodeRhythmForWorld(participant), hits };
            expect(parseRhythmMessage(decodeRhythmFromWorld(d)), hits).toBeNull();
        }
    });

    it('decodes hostile shapes into something the parser refuses, never a prototype', () => {
        const state = encodeRhythmForWorld(messages[3]);
        expect(decodeRhythmFromWorld({ ...state, run: 'flat' })).toBeNull();
        expect(parseRhythmMessage(decodeRhythmFromWorld({ ...state, 'run.runId': 5 }))).toBeNull();
        const hostile = decodeRhythmFromWorld({ ...state, '__proto__.polluted': 1, 'run.__proto__': 'x' });
        expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
        expect(Object.getPrototypeOf(hostile)).toBe(Object.prototype);
        expect(parseRhythmMessage(hostile)).toEqual(messages[3]);
    });
});
