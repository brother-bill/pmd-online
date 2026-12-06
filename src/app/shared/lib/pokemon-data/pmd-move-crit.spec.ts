import { BALANCE } from '../../config/balance.config';
import { pmdGenerations } from './pmd-generations';
import { moveBaseCritRate, moveCritRule } from './pmd-move-crit';

/**
 * A move's own critical-hit ratio, read off the dex (doc 83's critical-hit
 * rows): `critRatio > 1` is a high ratio at `BALANCE.highCritRate`, and
 * `willCrit` a sure crit. The crit roll's use of it is pinned in
 * `turn-system/move-crit-ratio.spec.ts`.
 */
describe('moveCritRule / moveBaseCritRate', () => {
    it('reads the dex: the Slash family is high, Wicked Blow and Surging Strikes are sure, Tackle is neither', () => {
        for (const name of ['Slash', 'Karate Chop', 'Night Slash', 'Razor Leaf', 'Stone Edge', 'Spacial Rend']) {
            expect(moveCritRule(name), name).toBe('high');
            expect(moveBaseCritRate(name), name).toBe(BALANCE.highCritRate);
        }
        for (const name of ['Wicked Blow', 'Surging Strikes']) {
            expect(moveCritRule(name), name).toBe('sure');
            expect(moveBaseCritRate(name), name).toBe(1);
        }
        expect(moveCritRule('Tackle')).toBe('normal');
        expect(moveBaseCritRate('Tackle')).toBe(BALANCE.critRate);
        expect(moveCritRule('no such move')).toBe('normal');
    });

    it('takes Explorers of Sky\'s 30% for a high ratio (Bulbapedia, Slash: "30% in the Explorers ... series")', () => {
        expect(BALANCE.highCritRate).toBe(0.3);
        expect(BALANCE.highCritRate).toBeGreaterThan(BALANCE.critRate);
    });

    it('covers every damaging dex move with a raised or sure ratio', () => {
        const raised = [...pmdGenerations.get(9).moves]
            .filter(move => move.category !== 'Status' && (move.willCrit || (move.critRatio ?? 1) > 1));
        for (const move of raised) expect(moveCritRule(move.name), move.name).not.toBe('normal');
        expect(raised.filter(move => move.willCrit).map(move => move.name)).toEqual(expect.arrayContaining(['Surging Strikes', 'Wicked Blow']));
    });
});
