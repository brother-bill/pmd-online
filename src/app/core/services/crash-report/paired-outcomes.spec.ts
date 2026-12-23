import {
    PAIRED_ACCOUNTS,
    PAIRED_ROUTES,
    REGIONS,
    RTT_BUCKETS,
    deviceRegion,
    isPairedOutcome,
    medianMs,
    pairedOutcomeKey,
    parsePairedOutcomeKey,
    rttBucket,
    timeZoneRegion,
} from './paired-outcomes';

describe('paired outcomes (doc 49 §7.6.4 (b))', () => {
    describe('rttBucket', () => {
        it.each([
            [0, '<50ms'], [49.9, '<50ms'],
            [50, '50-100ms'], [99, '50-100ms'],
            [100, '100-200ms'], [199.4, '100-200ms'],
            // The NA-box bar is a median of 200 ms or more: 200 is on its side.
            [200, '200-300ms'], [299, '200-300ms'],
            // `BALANCE.partyPingPoorMs`, where a link reads poor.
            [300, '300-500ms'], [499, '300-500ms'],
            [500, '>500ms'], [12_000, '>500ms'],
        ])('%s ms is %s', (ms, bucket) => {
            expect(rttBucket(ms)).toBe(bucket);
        });

        it('none measured, or a value that is no time, is none', () => {
            for (const ms of [null, Number.NaN, Number.POSITIVE_INFINITY, -1]) expect(rttBucket(ms)).toBe('none');
        });
    });

    describe('timeZoneRegion: the continent only', () => {
        it.each([
            ['America/New_York', 'na'], ['America/Los_Angeles', 'na'], ['America/Toronto', 'na'],
            ['America/Mexico_City', 'na'], ['America/Puerto_Rico', 'na'], ['America/Guatemala', 'na'],
            ['America/Indiana/Indianapolis', 'na'], ['America/Kentucky/Louisville', 'na'], ['America/Nuuk', 'na'],
            ['US/Eastern', 'na'], ['Canada/Pacific', 'na'], ['Atlantic/Bermuda', 'na'], ['America/Panama', 'na'],
            ['America/Sao_Paulo', 'sa'], ['America/Argentina/Buenos_Aires', 'sa'], ['America/Buenos_Aires', 'sa'],
            ['America/Bogota', 'sa'], ['America/Lima', 'sa'], ['America/Santiago', 'sa'], ['America/Caracas', 'sa'],
            ['America/Montevideo', 'sa'], ['Brazil/East', 'sa'], ['Atlantic/Stanley', 'sa'],
            ['Europe/London', 'eu'], ['Europe/Berlin', 'eu'], ['Atlantic/Reykjavik', 'eu'], ['Atlantic/Canary', 'eu'],
            ['Arctic/Longyearbyen', 'eu'],
            ['Africa/Lagos', 'af'], ['Atlantic/Cape_Verde', 'af'],
            ['Asia/Tokyo', 'as'], ['Asia/Kolkata', 'as'],
            ['Australia/Sydney', 'oc'], ['Pacific/Auckland', 'oc'], ['Pacific/Honolulu', 'oc'],
            ['Indian/Maldives', 'other'], ['Antarctica/McMurdo', 'other'], ['Atlantic/South_Georgia', 'other'],
            ['UTC', 'unknown'], ['Etc/GMT+5', 'unknown'], ['Etc/UTC', 'unknown'], ['', 'unknown'], ['Nowhere/Else', 'unknown'],
        ])('%s is %s', (zone, region) => {
            expect(timeZoneRegion(zone)).toBe(region);
        });

        it('no zone is unknown', () => {
            expect(timeZoneRegion(undefined)).toBe('unknown');
            expect(timeZoneRegion(null)).toBe('unknown');
        });

        it('reads the browser\'s resolved zone, and an Intl that throws is unknown', () => {
            const resolved = vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions')
                .mockReturnValue({ timeZone: 'Asia/Seoul' } as Intl.ResolvedDateTimeFormatOptions);
            expect(deviceRegion()).toBe('as');
            resolved.mockImplementation(() => {
                throw new RangeError('no Intl');
            });
            expect(deviceRegion()).toBe('unknown');
            vi.restoreAllMocks();
        });
    });

    describe('the key', () => {
        it('is route|account|rtt|region, and reads back', () => {
            const outcome = { route: 'relayed', account: 'signed-out', rtt: '200-300ms', region: 'na' } as const;
            expect(pairedOutcomeKey(outcome)).toBe('relayed|signed-out|200-300ms|na');
            expect(parsePairedOutcomeKey('relayed|signed-out|200-300ms|na')).toEqual(outcome);
        });

        it('every combination of the enums is a key that reads back', () => {
            for (const route of PAIRED_ROUTES) for (const account of PAIRED_ACCOUNTS) for (const rtt of RTT_BUCKETS) for (const region of REGIONS) {
                const outcome = { route, account, rtt, region };
                expect(parsePairedOutcomeKey(pairedOutcomeKey(outcome))).toEqual(outcome);
            }
        });

        it('anything off the enums is no outcome', () => {
            for (const key of ['relayed|signed-in|<50ms', 'relayed|signed-in|<50ms|na|x', '203.0.113.7|signed-in|<50ms|na',
                'relayed|someone@example.com|<50ms|na', 'relayed|signed-in|42ms|na', 'relayed|signed-in|<50ms|America/Chicago']) {
                expect(parsePairedOutcomeKey(key)).toBeNull();
            }
            expect(isPairedOutcome({ route: 'relayed', account: 'signed-in', rtt: '<50ms', region: 'mars' as never })).toBe(false);
        });
    });

    it('medianMs: the middle sample, the mean of the middle two, null with none', () => {
        expect(medianMs([])).toBeNull();
        expect(medianMs([300, 40, 90])).toBe(90);
        expect(medianMs([10, 30, 20, 400])).toBe(25);
        expect(medianMs([Number.NaN, 70])).toBe(70);
    });
});
