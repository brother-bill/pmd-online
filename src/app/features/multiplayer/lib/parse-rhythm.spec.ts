import { parseRhythmMessage } from './parse';
import { RHYTHM_HIT_CODES, RHYTHM_LIMITS, type RhythmMessage } from './rhythm-protocol';

const run = { runId: 'run', chartId: 'track', gameplayFingerprint: 'hash', rulesVersion: 1, durationMs: 90_000 };
const authority = { coordinatorId: 'host', generation: 0, stateSeq: 1 };
const participant = {
    version: 2, kind: 'participant', runId: 'run', seq: 1, joinPositionMs: -3000,
    status: 'playing', score: 100, combo: 1, maxCombo: 2, judged: 3, accountable: 10,
} as const;
const state = {
    version: 2, kind: 'state', run, authority, phase: 'count-in', coordinatorTimeMs: 100, songPositionMs: -3000,
} as const;
const reply = {
    version: 2, kind: 'clock-reply', runId: 'run', requestId: 'probe', coordinatorReceiveMs: 10, coordinatorSendMs: 11,
} as const;
const lobby = {
    ...state, phase: 'lobby', coordinatorTimeMs: 0, songPositionMs: 0, timeBase: 'server', capacity: 8,
} as const;
const messages: RhythmMessage[] = [
    { version: 2, kind: 'hello' }, { version: 2, kind: 'hello', runId: 'run' },
    { version: 2, kind: 'proposal', run }, state,
    { ...state, phase: 'playing', songPositionMs: 0 }, lobby,
    { ...state, timeBase: 'local', capacity: 1 },
    { ...participant, status: 'waiting', hits: '0p 1g z2o lflsm' },
    { version: 2, kind: 'reject', runId: 'run', reason: 'fingerprint' },
    { version: 2, kind: 'clock-request', runId: 'run', requestId: 'probe' }, reply,
    participant, { version: 2, kind: 'leave', runId: 'run', seq: 2 },
    { version: 2, kind: 'end', runId: 'run', authority, reason: 'completed' },
];

describe('parseRhythmMessage', () => {
    it.each(messages)('round-trips $kind and strips asserted sender/payout fields', message => {
        expect(parseRhythmMessage({ ...message, playerId: 'forged', payout: 100 })).toEqual(message);
    });

    it('rejects malformed roots, discriminants and unknown versions safely', () => {
        for (const raw of [null, undefined, [], '', 1, true, {}, { version: 2, kind: 'payout', runId: 'run' }]) {
            expect(parseRhythmMessage(raw)).toBeNull();
        }
        for (const message of messages) {
            for (const version of [undefined, null, 0, 1, 3, '2', NaN, Infinity]) {
                expect(parseRhythmMessage({ ...message, version })).toBeNull();
            }
            expect(parseRhythmMessage({ ...message, kind: 'unknown' })).toBeNull();
        }
    });

    it('requires every field, including nested fields, and rejects present malformed optional fields', () => {
        const optionalFields: Partial<Record<RhythmMessage['kind'], string[]>> = {
            hello: ['runId'], state: ['timeBase', 'capacity'], participant: ['hits'],
        };
        for (const message of messages) {
            for (const field of Object.keys(message)) {
                const raw = { ...message } as Record<string, unknown>;
                delete raw[field];
                const absentOk = optionalFields[message.kind]?.includes(field) &&
                    !(message === lobby && field === 'capacity');
                if (absentOk) {
                    expect(parseRhythmMessage(raw), `${message.kind}.${field}`).toEqual(raw);
                } else {
                    expect(parseRhythmMessage(raw), `${message.kind}.${field}`).toBeNull();
                }
            }
        }
        for (const runId of [undefined, null, '', 5, [], 'x'.repeat(65)]) {
            expect(parseRhythmMessage({ version: 2, kind: 'hello', runId })).toBeNull();
        }
        for (const field of Object.keys(run)) {
            expect(parseRhythmMessage({ ...state, run: { ...run, [field]: undefined } })).toBeNull();
        }
        for (const field of Object.keys(authority)) {
            expect(parseRhythmMessage({ ...state, authority: { ...authority, [field]: undefined } })).toBeNull();
        }
    });

    it('bounds every numeric and identifier field, including nested records', () => {
        // Walk all leaf fields so adding a field to a fixture adds hostile coverage.
        // An optional field may be absent, so `undefined` is only hostile where it is required.
        const optional = new Set(['timeBase', 'capacity', 'hits']);
        function check(raw: Record<string, unknown>, replace: (value: Record<string, unknown>) => unknown): void {
            for (const [key, value] of Object.entries(raw)) {
                if (typeof value === 'number') {
                    for (const invalid of [NaN, Infinity, -Infinity, Number.MAX_VALUE, '1', null, -1_000_000_000]) {
                        expect(parseRhythmMessage(replace({ ...raw, [key]: invalid })), key).toBeNull();
                    }
                    if (!optional.has(key) || raw['phase'] === 'lobby') {
                        expect(parseRhythmMessage(replace({ ...raw, [key]: undefined })), key).toBeNull();
                    }
                } else if (typeof value === 'string') {
                    for (const invalid of ['', 'x'.repeat(65), 1, null, []]) {
                        expect(parseRhythmMessage(replace({ ...raw, [key]: invalid })), key).toBeNull();
                    }
                } else if (value && typeof value === 'object') {
                    check(value as Record<string, unknown>, nested => replace({ ...raw, [key]: nested }));
                }
            }
        }
        for (const message of messages) check({ ...message }, value => value);
    });

    it('rejects fractional counters and inconsistent score/timeline/clock data', () => {
        for (const field of ['seq', 'score', 'combo', 'maxCombo', 'judged', 'accountable']) {
            expect(parseRhythmMessage({ ...participant, [field]: 0.5 })).toBeNull();
            expect(parseRhythmMessage({ ...participant, [field]: -1 })).toBeNull();
        }
        for (const patch of [{ combo: 3 }, { maxCombo: 4 }, { judged: 11 }, { status: 'winner' }]) {
            expect(parseRhythmMessage({ ...participant, ...patch })).toBeNull();
        }
        for (const patch of [
            { songPositionMs: 0 }, { phase: 'playing' }, { phase: 'ended' },
            { phase: 'playing', songPositionMs: run.durationMs + 1 },
            { songPositionMs: -RHYTHM_LIMITS.countInMs - 1 },
            { authority: { ...authority, generation: 0.5 } },
            { authority: { ...authority, stateSeq: -1 } },
            { run: { ...run, durationMs: 0 } }, { run: { ...run, rulesVersion: 0.5 } },
        ]) expect(parseRhythmMessage({ ...state, ...patch })).toBeNull();
        expect(parseRhythmMessage({ ...reply, coordinatorSendMs: 9 })).toBeNull();
    });

    it('holds a lobby to zero anchors and a stated capacity', () => {
        for (const patch of [
            { coordinatorTimeMs: 1 }, { songPositionMs: -1 }, { songPositionMs: 1 }, { capacity: undefined },
            { capacity: 0 }, { capacity: 1.5 }, { capacity: RHYTHM_LIMITS.capacity + 1 },
            { timeBase: 'host' }, { timeBase: 0 }, { phase: 'Lobby' },
        ]) expect(parseRhythmMessage({ ...lobby, ...patch }), JSON.stringify(patch)).toBeNull();
        expect(parseRhythmMessage({ ...lobby, capacity: RHYTHM_LIMITS.capacity })).not.toBeNull();
        expect(parseRhythmMessage({ ...lobby, timeBase: undefined })).not.toHaveProperty('timeBase');
    });

    it('rejects the whole update when its hits are malformed', () => {
        const top = RHYTHM_LIMITS.count.toString(36);
        const longest = ['1000p', ...Array.from({ length: 95 }, () => 'zzzp')].join(' ');
        for (const hits of ['0p', '0p 1g 2o 3m', `${top}m`, '0p 0p']) {
            expect(parseRhythmMessage({ ...participant, hits }), hits).toEqual({ ...participant, hits });
        }
        expect(longest.length).toBe(RHYTHM_LIMITS.hitsChars);
        expect(parseRhythmMessage({ ...participant, hits: longest })).toEqual({ ...participant, hits: longest });
        expect(parseRhythmMessage({ ...participant, hits: `${longest} 0p` })).toBeNull();
        for (const hits of [
            '', ' ', '0', 'p', '0x', '0P', 'A0p', '00p', '01g', '-1p', '1.5p', '0p ', ' 0p', '0p  1g', '0p,1g',
            '0p\t1g', '0pg', `${(RHYTHM_LIMITS.count + 1).toString(36)}p`, '0p '.repeat(160) + '1m',
            5, null, [], ['0p'],
        ]) {
            expect(parseRhythmMessage({ ...participant, hits }), JSON.stringify(hits)).toBeNull();
        }
        expect(Object.values(RHYTHM_HIT_CODES).sort()).toEqual(['g', 'm', 'o', 'p']);
    });

    it('accepts inclusive wire bounds and fractional monotonic timestamps', () => {
        const boundedRun = {
            runId: 'r'.repeat(64), chartId: 'c'.repeat(64), gameplayFingerprint: 'f'.repeat(64),
            durationMs: RHYTHM_LIMITS.durationMs, rulesVersion: RHYTHM_LIMITS.rulesVersion,
        };
        const bounded = {
            ...state, run: boundedRun, coordinatorTimeMs: RHYTHM_LIMITS.timestampMs,
            songPositionMs: -RHYTHM_LIMITS.countInMs,
            authority: { coordinatorId: 'p'.repeat(64), generation: RHYTHM_LIMITS.sequence, stateSeq: RHYTHM_LIMITS.sequence },
        };
        expect(parseRhythmMessage(bounded)).toEqual(bounded);
        expect(parseRhythmMessage({ ...bounded, phase: 'playing', songPositionMs: RHYTHM_LIMITS.durationMs })).not.toBeNull();
        const score = {
            ...participant, seq: RHYTHM_LIMITS.sequence, joinPositionMs: RHYTHM_LIMITS.durationMs,
            score: RHYTHM_LIMITS.score, combo: RHYTHM_LIMITS.count, maxCombo: RHYTHM_LIMITS.count,
            judged: RHYTHM_LIMITS.count, accountable: RHYTHM_LIMITS.count,
        };
        expect(parseRhythmMessage(score)).toEqual(score);
        expect(parseRhythmMessage({ ...reply, coordinatorReceiveMs: 0.25, coordinatorSendMs: 0.5 })).not.toBeNull();
        for (const status of ['waiting', 'ready', 'playing', 'finished', 'failed']) {
            expect(parseRhythmMessage({ ...participant, status })).not.toBeNull();
        }
        for (const reason of ['chart', 'fingerprint', 'rules', 'duration', 'full']) {
            expect(parseRhythmMessage({ version: 2, kind: 'reject', runId: 'run', reason })).not.toBeNull();
        }
        for (const reason of ['completed', 'cancelled', 'coordinator-left']) {
            expect(parseRhythmMessage({ version: 2, kind: 'end', runId: 'run', authority, reason })).not.toBeNull();
        }
    });
});
