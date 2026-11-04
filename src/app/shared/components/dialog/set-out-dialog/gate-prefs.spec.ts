import { describe, expect, it } from 'vitest';
import { readGateNoticesOnly, writeGateNoticesOnly } from './gate-prefs';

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
