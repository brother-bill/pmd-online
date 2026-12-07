import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../../shared/config/balance.config';
import {
    readGateNoticesOnly,
    readMoneyWarnSnoozedUntil,
    shouldWarnCarriedMoney,
    snoozeMoneyWarn,
    writeGateNoticesOnly,
} from './gate-prefs';

describe('gate prefs (doc 69 §4 [N])', () => {
    it('round-trips the filter through storage', () => {
        const store = new Map<string, string>();
        const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
        expect(readGateNoticesOnly(storage)).toBe(false);
        writeGateNoticesOnly(true, storage);
        expect(readGateNoticesOnly(storage)).toBe(true);
        writeGateNoticesOnly(false, storage);
        expect(readGateNoticesOnly(storage)).toBe(false);
    });

    it('blocked or missing storage starts with the filter off and never throws', () => {
        const blocked = {
            getItem: () => {
                throw new Error('blocked');
            },
            setItem: () => {
                throw new Error('blocked');
            },
        };
        expect(readGateNoticesOnly(blocked)).toBe(false);
        expect(() => writeGateNoticesOnly(true, blocked)).not.toThrow();
        expect(readGateNoticesOnly(null)).toBe(false);
    });
});

describe('the carried-Poké warning (owner 2026-12-06)', () => {
    const DAY = 24 * 60 * 60 * 1000;
    const T = 1_800_000_000_000;

    function memory() {
        const store = new Map<string, string>();
        return { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    }

    it('starts at 1,000 Poké and snoozes for 24 hours', () => {
        expect(BALANCE.dungeonMoneyWarnThreshold).toBe(1000);
        expect(BALANCE.dungeonMoneyWarnSnoozeMs).toBe(DAY);
    });

    it('warns only ABOVE the threshold', () => {
        expect(shouldWarnCarriedMoney(1000, T, 0)).toBe(false);
        expect(shouldWarnCarriedMoney(1001, T, 0)).toBe(true);
        expect(shouldWarnCarriedMoney(0, T, 0)).toBe(false);
    });

    it('"Don\'t show again for 24 hours" hides it for exactly that long on this device', () => {
        const storage = memory();
        expect(readMoneyWarnSnoozedUntil(storage)).toBe(0);
        snoozeMoneyWarn(T, storage);
        const until = readMoneyWarnSnoozedUntil(storage);
        expect(until).toBe(T + DAY);
        expect(shouldWarnCarriedMoney(5000, T + 1, until)).toBe(false);
        expect(shouldWarnCarriedMoney(5000, T + DAY - 1, until)).toBe(false);
        expect(shouldWarnCarriedMoney(5000, T + DAY, until)).toBe(true);
    });

    it('a snooze stamped further off than its own length (a clock set back) does not hide it for good', () => {
        expect(shouldWarnCarriedMoney(5000, T, T + 3 * DAY)).toBe(true);
    });

    it('blocked storage never throws and never snoozes', () => {
        const blocked = {
            getItem: () => {
                throw new Error('blocked');
            },
            setItem: () => {
                throw new Error('blocked');
            },
        };
        expect(() => snoozeMoneyWarn(T, blocked)).not.toThrow();
        expect(readMoneyWarnSnoozedUntil(blocked)).toBe(0);
        expect(readMoneyWarnSnoozedUntil({ getItem: () => 'nonsense' })).toBe(0);
    });
});
