import { afterEach, describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { dropSeededLog, keepSeededLog, keptSeededLog } from './seeded-log-store';

/**
 * Where a recorded seeded attempt's input log waits on the device (doc 87
 * §5.3, SR-6). `localStorage` is reset per test by `worker-state.setup.ts`.
 */

const A = 'attempt-a';
const B = 'attempt-b';
const LOG = { v: 1, names: ['Ember'], stream: '#1a2.0', truncated: false };

afterEach(() => vi.restoreAllMocks());

describe('seeded log store', () => {
    it('keeps a log per attempt, hands it back as kept, and drops it', () => {
        keepSeededLog(A, LOG);
        keepSeededLog(B, { ...LOG, stream: '#1' });
        expect(keptSeededLog(A)).toEqual(LOG);
        expect(keptSeededLog(B)).toEqual({ ...LOG, stream: '#1' });
        dropSeededLog(A);
        expect(keptSeededLog(A)).toBeNull();
        expect(keptSeededLog(B)).not.toBeNull();
    });

    it('ages out another attempt\'s log, never the one being kept', () => {
        const now = 1_000_000_000_000;
        keepSeededLog(A, LOG, now);
        keepSeededLog(B, LOG, now + BALANCE.seededInputLogKeepMs - 1);
        expect(keptSeededLog(A), 'not yet stale').toEqual(LOG);
        keepSeededLog(B, LOG, now + BALANCE.seededInputLogKeepMs);
        expect(keptSeededLog(A)).toBeNull();
        expect(keptSeededLog(B)).toEqual(LOG);
    });

    it('reads nothing from a value it did not write, and ages it out', () => {
        localStorage.setItem(`pmd.seeded.log.${A}`, 'not json');
        expect(keptSeededLog(A)).toBeNull();
        keepSeededLog(B, LOG);
        expect(localStorage.getItem(`pmd.seeded.log.${A}`)).toBeNull();
        expect(localStorage.getItem('unrelated')).toBeNull();
    });

    it('leaves other keys alone', () => {
        localStorage.setItem('pmd.party.rejoin', 'x');
        keepSeededLog(A, LOG);
        expect(localStorage.getItem('pmd.party.rejoin')).toBe('x');
    });

    it('costs only the log when storage refuses', () => {
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new DOMException('full', 'QuotaExceededError');
        });
        expect(() => keepSeededLog(A, LOG)).not.toThrow();
        expect(keptSeededLog(A)).toBeNull();
    });
});
