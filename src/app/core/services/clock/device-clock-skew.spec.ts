import { describe, expect, it } from 'vitest';
import { DAILY } from '../../../shared/config/balance.config';
import { deviceClockSkew } from './device-clock-skew';

describe('deviceClockSkew (doc 52 §8)', () => {
    it('says nothing before the server has answered', () => {
        expect(deviceClockSkew(null)).toBeNull();
        expect(deviceClockSkew(Number.NaN)).toBeNull();
    });

    it('says nothing under the notice threshold, either way', () => {
        expect(deviceClockSkew(0)).toBeNull();
        expect(deviceClockSkew(DAILY.deviceClockSkewNoticeMs - 1)).toBeNull();
        expect(deviceClockSkew(-(DAILY.deviceClockSkewNoticeMs - 1))).toBeNull();
    });

    it('calls a device behind the server slow, in whole minutes (the 2026-12-04 report)', () => {
        expect(deviceClockSkew(47 * 60_000 + 20_000)).toEqual({ direction: 'slow', minutes: 47 });
    });

    it('calls a device ahead of the server fast', () => {
        expect(deviceClockSkew(-DAILY.deviceClockSkewNoticeMs)).toEqual({ direction: 'fast', minutes: 2 });
    });

    it('takes another threshold', () => {
        expect(deviceClockSkew(30_000, 10_000)).toEqual({ direction: 'slow', minutes: 1 });
    });
});
