import { PMD_MOVE_DATA } from './pmd-move-data.generated';
import { describeMove, getPMDMove, pmdGenerations } from './pmd-move-adapter';

describe('pmd-move-data (generated EoS import)', () => {
    it('every generated id is a REAL @pkmn move (guards silent lookup misses)', () => {
        // Mirror getPMDMove's resolution: it walks gens 9→3, so a move removed
        // from gen 9 (e.g. Cut) still resolves from an earlier generation.
        const GENS = [9, 8, 7, 6, 5, 4, 3] as const;
        const bad = Object.keys(PMD_MOVE_DATA).filter(
            id => !GENS.some(g => pmdGenerations.get(g).moves.get(id)?.id === id),
        );
        expect(bad).toEqual([]);
    });

    it('every PP is a positive integer', () => {
        const bad = Object.entries(PMD_MOVE_DATA).filter(
            ([, d]) => d.pmdPp !== undefined && (!Number.isInteger(d.pmdPp) || d.pmdPp <= 0),
        );
        expect(bad).toEqual([]);
    });

    it('imported broadly (≥400 moves) with a large description set', () => {
        expect(Object.keys(PMD_MOVE_DATA).length).toBeGreaterThanOrEqual(400);
        const withDesc = Object.values(PMD_MOVE_DATA).filter(d => d.pmdDescription).length;
        expect(withDesc).toBeGreaterThanOrEqual(200);
    });

    it('carries PMD-authentic PP that diverges from mainline where expected', () => {
        expect(PMD_MOVE_DATA['tackle']?.pmdPp).toBe(30); // mainline is 35
        expect(PMD_MOVE_DATA['explosion']?.pmdPp).toBe(6);
        expect(PMD_MOVE_DATA['splash']?.pmdPp).toBe(50);
    });

    it('the adapted move reflects PMD PP', () => {
        const tackle = getPMDMove('Tackle');
        expect(tackle.pp).toBe(30);
        expect(tackle.maxPp).toBe(30);
    });

    it('marks sure-hit moves as accuracy 0 (never miss)', () => {
        expect(PMD_MOVE_DATA['aerialace']?.pmdAccuracy).toBe(0);
        expect(getPMDMove('Aerial Ace').accuracy).toBe(0);
    });

    it('describeMove prefers the PMD description over the mainline shortDesc', () => {
        expect(describeMove('Tackle')).toContain('Inflicts damage on the target.');
        // A move whose description the reference DID carry
        expect(describeMove('Explosion')).toMatch(/blow up in a huge explosion/i);
    });
});
