import { BALANCE } from '../../../config/balance.config';
import { getPMDMove } from '../pmd-move-adapter';
import { ohkoAccuracy, ohkoRefusal } from './ohko';

describe('move rules: one-hit KOs (doc 83 §3.3, §4.5)', () => {
    const body = (level: number, boss = false) => ({ level, boss });

    it('has no effect on a boss, or on a target above the user\'s level', () => {
        expect(ohkoRefusal(body(50), body(10, true))).toBe('boss');
        expect(ohkoRefusal(body(20), body(21))).toBe('higher-level');
        expect(ohkoRefusal(body(20), body(20))).toBeNull();
        expect(ohkoRefusal(body(20), body(5))).toBeNull();
    });

    it("rolls EoS's own 20 at an equal level, a point more per level above, never past the cap", () => {
        const eos = getPMDMove('Fissure').accuracy;
        expect(eos).toBe(20);
        expect(ohkoAccuracy(eos, 20, 20)).toBe(20);
        expect(ohkoAccuracy(eos, 30, 20)).toBe(20 + 10 * BALANCE.ohkoAccuracyPerLevel);
        expect(ohkoAccuracy(eos, 100, 1)).toBe(BALANCE.ohkoAccuracyMax);
        expect(BALANCE.ohkoAccuracyMax).toBe(50);
        // A lower user never gets here (refused), and the gap never subtracts.
        expect(ohkoAccuracy(eos, 10, 20)).toBe(20);
    });
});
