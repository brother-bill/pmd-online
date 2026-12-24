import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import {
    addPlaytime,
    emptyPlaytimeRecord,
    mergePlaytime,
    playtimeRecordOf,
    raisePlaytime,
    samePlaytime,
    totalPlaytimeSeconds,
    type PmdPlaytimeRecord,
} from './playtime-records';

const MAX = BALANCE.playtime.maxDevices;

function record(devices: Record<string, number>): PmdPlaytimeRecord {
    return playtimeRecordOf({ devices });
}

/** `count` devices `dev-00`, `dev-01`, … holding `secondsOf(i)` each. */
function many(count: number, secondsOf: (i: number) => number, prefix = 'dev'): PmdPlaytimeRecord {
    return record(Object.fromEntries(
        Array.from({ length: count }, (_, i) => [`${prefix}-${String(i).padStart(2, '0')}`, secondsOf(i)]),
    ));
}

/** A small, deterministic spread of records, including full and overflowing ones. */
const SAMPLES: PmdPlaytimeRecord[] = [
    emptyPlaytimeRecord(),
    record({ phone: 60 }),
    record({ phone: 120, laptop: 30 }),
    record({ laptop: 900, tablet: 5 }),
    many(MAX, i => 100 + i),
    many(MAX, i => 50 + 3 * i, 'other'),
    many(MAX, i => 10 + (i % 4)),
];

describe('playtime records (#5150)', () => {
    describe('playtimeRecordOf', () => {
        it('reads anything that is not a record with a devices record as empty', () => {
            for (const raw of [undefined, null, 7, 'devices', [], {}, { devices: null }, { devices: [] }, { devices: 'x' }]) {
                expect(playtimeRecordOf(raw)).toEqual(emptyPlaytimeRecord());
            }
        });

        it('drops non-finite, negative and non-number entries, and floors the rest to whole seconds', () => {
            expect(playtimeRecordOf({
                devices: {
                    phone: 61.9,
                    laptop: 30,
                    nan: Number.NaN,
                    inf: Number.POSITIVE_INFINITY,
                    neg: -5,
                    text: '40',
                    obj: { seconds: 3 },
                    zero: 0,
                    tiny: 0.4,
                },
            })).toEqual({ devices: { laptop: 30, phone: 61 } });
        });

        it('drops empty device ids and ids over 64 characters, and keeps one of exactly 64', () => {
            const at64 = 'a'.repeat(64);
            expect(playtimeRecordOf({ devices: { '': 5, [at64]: 7, ['b'.repeat(65)]: 9 } }))
                .toEqual({ devices: { [at64]: 7 } });
        });

        it('keeps device ids this device did not write (other devices\' play)', () => {
            expect(playtimeRecordOf({ devices: { 'from-a-newer-build': 12 } }).devices['from-a-newer-build']).toBe(12);
        });

        it('folds an oversized stored record to maxDevices, dropping the smallest', () => {
            const read = many(MAX + 3, i => i + 1);
            expect(Object.keys(read.devices)).toHaveLength(MAX);
            for (const dropped of ['dev-00', 'dev-01', 'dev-02']) expect(read.devices).not.toHaveProperty(dropped);
        });

        it('reads its own output back unchanged', () => {
            for (const sample of SAMPLES) expect(playtimeRecordOf(JSON.parse(JSON.stringify(sample)))).toEqual(sample);
        });
    });

    describe('addPlaytime', () => {
        it('raises only that device\'s entry and keeps every other device\'s', () => {
            const before = record({ phone: 60, laptop: 30 });
            expect(addPlaytime(before, 'phone', 15)).toEqual({ devices: { laptop: 30, phone: 75 } });
            expect(addPlaytime(before, 'tablet', 15)).toEqual({ devices: { laptop: 30, phone: 60, tablet: 15 } });
            expect(before).toEqual({ devices: { laptop: 30, phone: 60 } });
        });

        it('floors the seconds added', () => {
            expect(addPlaytime(emptyPlaytimeRecord(), 'phone', 2.9)).toEqual({ devices: { phone: 2 } });
        });

        it('is the same object when there is nothing to add', () => {
            const before = record({ phone: 60 });
            for (const seconds of [0, 0.5, -10, Number.NaN, Number.POSITIVE_INFINITY]) {
                expect(addPlaytime(before, 'phone', seconds)).toBe(before);
            }
            expect(addPlaytime(before, '', 5)).toBe(before);
            expect(addPlaytime(before, 'x'.repeat(65), 5)).toBe(before);
        });

        it('on a full record keeps the counting device and drops the smallest other entry', () => {
            const full = many(MAX, i => 100 + i);
            const next = addPlaytime(full, 'new-device', 1);
            expect(Object.keys(next.devices)).toHaveLength(MAX);
            expect(next.devices['new-device']).toBe(1);
            expect(next.devices).not.toHaveProperty('dev-00');
        });
    });

    describe('mergePlaytime', () => {
        it('takes each device at the larger of its two entries', () => {
            expect(mergePlaytime(record({ phone: 120, laptop: 30 }), record({ phone: 60, laptop: 900 })))
                .toEqual({ devices: { laptop: 900, phone: 120 } });
        });

        it('keeps devices only one side has', () => {
            expect(mergePlaytime(record({ phone: 60 }), record({ 'from-elsewhere': 7 })))
                .toEqual({ devices: { 'from-elsewhere': 7, phone: 60 } });
        });

        it('never lowers an entry either side had, below the cap', () => {
            for (const a of SAMPLES.slice(0, 4)) {
                for (const b of SAMPLES.slice(0, 4)) {
                    const merged = mergePlaytime(a, b);
                    for (const side of [a, b]) {
                        for (const [id, seconds] of Object.entries(side.devices)) {
                            expect(merged.devices[id]).toBeGreaterThanOrEqual(seconds);
                        }
                    }
                }
            }
        });

        it('is idempotent', () => {
            for (const a of SAMPLES) expect(mergePlaytime(a, a)).toEqual(a);
            for (const a of SAMPLES) {
                for (const b of SAMPLES) {
                    const once = mergePlaytime(a, b);
                    expect(mergePlaytime(once, b)).toEqual(once);
                    expect(mergePlaytime(once, a)).toEqual(once);
                }
            }
        });

        it('is commutative', () => {
            for (const a of SAMPLES) {
                for (const b of SAMPLES) expect(mergePlaytime(a, b)).toEqual(mergePlaytime(b, a));
            }
        });

        it('is associative, including across the device cap', () => {
            for (const a of SAMPLES) {
                for (const b of SAMPLES) {
                    for (const c of SAMPLES) {
                        expect(mergePlaytime(mergePlaytime(a, b), c)).toEqual(mergePlaytime(a, mergePlaytime(b, c)));
                    }
                }
            }
        });

        it('treats the empty record as its identity', () => {
            for (const a of SAMPLES) expect(mergePlaytime(a, emptyPlaytimeRecord())).toEqual(a);
        });

        it('folds past maxDevices by dropping the smallest entries (ties: the later id), never into a bucket', () => {
            const a = many(MAX, () => 100);
            const b = record({ 'zz-late': 100, 'aa-early': 100, small: 1 });
            const merged = mergePlaytime(a, b);
            expect(Object.keys(merged.devices)).toHaveLength(MAX);
            expect(merged.devices['aa-early']).toBe(100);
            expect(merged.devices).not.toHaveProperty('small');
            expect(merged.devices).not.toHaveProperty('zz-late');
            // The fold only ever drops: no kept entry grows past what some copy said.
            for (const [id, seconds] of Object.entries(merged.devices)) {
                expect(seconds).toBe(Math.max(a.devices[id] ?? 0, b.devices[id] ?? 0));
            }
        });

        it('can under-count past the cap but never double-counts under a repeated merge', () => {
            // Two devices' copies that have each seen a different crowd of
            // other devices, synced back and forth many times.
            const truth = new Map<string, number>();
            let phone = emptyPlaytimeRecord();
            let laptop = emptyPlaytimeRecord();
            for (let i = 0; i < MAX + 10; i++) {
                const id = `seen-${String(i).padStart(2, '0')}`;
                const seconds = 10 + ((i * 7) % 13);
                truth.set(id, seconds);
                if (i % 2 === 0) phone = mergePlaytime(phone, record({ [id]: seconds }));
                else laptop = mergePlaytime(laptop, record({ [id]: seconds }));
            }
            phone = addPlaytime(phone, 'phone', 600);
            laptop = addPlaytime(laptop, 'laptop', 400);
            truth.set('phone', 600).set('laptop', 400);
            const sumOfTruth = [...truth.values()].reduce((sum, s) => sum + s, 0);

            const once = totalPlaytimeSeconds(mergePlaytime(phone, laptop));
            for (let round = 0; round < 5; round++) {
                const toLaptop = mergePlaytime(laptop, phone);
                const toPhone = mergePlaytime(phone, toLaptop);
                laptop = toLaptop;
                phone = toPhone;
            }
            expect(totalPlaytimeSeconds(phone)).toBe(once);
            expect(totalPlaytimeSeconds(laptop)).toBe(once);
            expect(once).toBeLessThanOrEqual(sumOfTruth);
            for (const [id, seconds] of Object.entries(phone.devices)) expect(seconds).toBe(truth.get(id));
        });
    });

    describe('raisePlaytime', () => {
        it('raises an entry from its base once, and finishes one that is part of the way', () => {
            const once = raisePlaytime(record({ phone: 60, laptop: 5 }), 'phone', 60, 30);
            expect(once).toEqual(record({ phone: 90, laptop: 5 }));
            expect(raisePlaytime(once, 'phone', 60, 30)).toBe(once);
            expect(raisePlaytime(record({ phone: 70 }), 'phone', 60, 30)).toEqual(record({ phone: 90 }));
            expect(raisePlaytime(emptyPlaytimeRecord(), 'phone', 0, 30)).toEqual(record({ phone: 30 }));
        });

        it('leaves an entry below its base alone: the save was replaced since', () => {
            const replaced = record({ phone: 20 });
            expect(raisePlaytime(replaced, 'phone', 60, 30)).toBe(replaced);
        });
    });

    describe('samePlaytime', () => {
        it('is true for the same entries in any key order, and false on any device or second apart', () => {
            expect(samePlaytime({ devices: { phone: 60, laptop: 30 } }, { devices: { laptop: 30, phone: 60 } })).toBe(true);
            expect(samePlaytime(emptyPlaytimeRecord(), emptyPlaytimeRecord())).toBe(true);
            expect(samePlaytime(record({ phone: 60 }), record({ phone: 61 }))).toBe(false);
            expect(samePlaytime(record({ phone: 60 }), record({ phone: 60, laptop: 1 }))).toBe(false);
            expect(samePlaytime(record({ phone: 60, laptop: 1 }), record({ phone: 60 }))).toBe(false);
            expect(samePlaytime(record({ phone: 60 }), record({ tablet: 60 }))).toBe(false);
        });

        it('tells whether a merge raised anything', () => {
            for (const a of SAMPLES) {
                for (const b of SAMPLES) {
                    const merged = mergePlaytime(a, b);
                    expect(samePlaytime(merged, a)).toBe(JSON.stringify(merged) === JSON.stringify(a));
                }
            }
        });
    });

    describe('totalPlaytimeSeconds', () => {
        it('sums the entries, and is zero for an empty record', () => {
            expect(totalPlaytimeSeconds(emptyPlaytimeRecord())).toBe(0);
            expect(totalPlaytimeSeconds(record({ phone: 60, laptop: 30, tablet: 5 }))).toBe(95);
        });
    });
});
