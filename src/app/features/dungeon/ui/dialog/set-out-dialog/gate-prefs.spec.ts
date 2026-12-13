import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { REGIONS } from '../../../../../shared/config/regions/regions.config';
import {
    gateRegionDefault,
    readGateNoticesOnly,
    readGateRegion,
    writeGateRegion,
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

describe('the picked region (owner 2026-12-12, #6365 item 3)', () => {
    function memory() {
        const store = new Map<string, string>();
        return {
            store,
            getItem: (k: string) => store.get(k) ?? null,
            setItem: (k: string, v: string) => void store.set(k, v),
        };
    }
    const [home, coast, spine] = REGIONS;
    const arrived = (ids: string[]) => (id: string) => ids.includes(id);

    it('round-trips the pick under its own key, leaving the other prefs alone', () => {
        const storage = memory();
        expect(readGateRegion(storage)).toBeNull();
        writeGateNoticesOnly(true, storage);
        writeGateRegion(coast.id, storage);
        expect(readGateRegion(storage)).toBe(coast.id);
        expect(readGateNoticesOnly(storage)).toBe(true);
        expect(readMoneyWarnSnoozedUntil(storage)).toBe(0);
        expect([...storage.store.keys()].sort()).toEqual(['pmd:gate-notices-only', 'pmd:gate-region']);
    });

    it('blocked or missing storage reads no pick and never throws', () => {
        const blocked = {
            getItem: () => {
                throw new Error('blocked');
            },
            setItem: () => {
                throw new Error('blocked');
            },
        };
        expect(readGateRegion(blocked)).toBeNull();
        expect(() => writeGateRegion(home.id, blocked)).not.toThrow();
        expect(readGateRegion(null)).toBeNull();
        expect(readGateRegion({ getItem: () => '' })).toBeNull();
    });

    it('opens on the remembered region while it is one the player has reached', () => {
        expect(gateRegionDefault(home.id, REGIONS, arrived([home.id, coast.id]))).toBe(home.id);
    });

    it('with nothing remembered: the most recently reached region', () => {
        expect(gateRegionDefault(null, REGIONS, arrived([home.id, coast.id]))).toBe(coast.id);
        expect(gateRegionDefault(null, REGIONS, arrived([home.id]))).toBe(home.id);
    });

    it('an unknown or removed id, or a shut region, read back falls back to that default', () => {
        expect(gateRegionDefault('the-renamed-region', REGIONS, arrived([home.id, coast.id]))).toBe(coast.id);
        expect(gateRegionDefault(spine.id, REGIONS, arrived([home.id]))).toBe(home.id);
    });

    it('no region reached at all: the first, never null while there are regions', () => {
        expect(gateRegionDefault(spine.id, REGIONS, () => false)).toBe(home.id);
        expect(gateRegionDefault(null, [], () => true)).toBeNull();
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
