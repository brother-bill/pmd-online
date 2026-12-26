import { PMD_MOVE_DATA } from './pmd-move-data.generated';
import { PMD_MOVE_DESCRIPTIONS } from './pmd-move-descriptions';
import { describeMove, getPMDMove, pmdGenerations } from './pmd-move-adapter';
import { logText } from '../../../../testing/log-text';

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

    it('imported broadly (≥400 moves), and carries facts only: no description text', () => {
        expect(Object.keys(PMD_MOVE_DATA).length).toBeGreaterThanOrEqual(400);
        const withText = Object.entries(PMD_MOVE_DATA).filter(([, d]) =>
            Object.keys(d).some(k => !/^pmd(Pp|Accuracy)$/.test(k)),
        );
        expect(withText).toEqual([]);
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

    it('a move EoS never had is a sure hit exactly where the dex makes no accuracy check (doc 83 §4.6)', () => {
        const wrong: string[] = [];
        for (const move of pmdGenerations.get(9).moves) {
            if (move.id in PMD_MOVE_DATA) continue;
            const expected = move.accuracy === true ? 0 : move.accuracy;
            if (getPMDMove(move.name).accuracy !== expected) wrong.push(move.name);
        }
        expect(wrong).toEqual([]);
        expect(getPMDMove('Disarming Voice').accuracy).toBe(0);
        expect(getPMDMove('Moonblast').accuracy).toBe(100);
    });

    it('an EoS move keeps its own row: Roar and Mean Look are not marked "Always Hit", so they can miss', () => {
        expect(getPMDMove('Roar').accuracy).toBe(100);
        expect(getPMDMove('Mean Look').accuracy).toBe(100);
        expect(getPMDMove('Perish Song').accuracy).toBe(15); // an override row
    });

    it("describeMove prefers this game's own line over the mainline shortDesc", () => {
        expect(describeMove('Tackle', logText)).toMatch(/ — Hits the target\.$/);
        expect(describeMove('Explosion', logText)).toMatch(/The user explodes, even with nobody near\. Every Pokémon within two tiles of it, the user too/);
    });
});

describe('pmd-move-descriptions (hand-written)', () => {
    it('names only real moves, each one the EoS import knows', () => {
        const GENS = [9, 8, 7, 6, 5, 4, 3] as const;
        const ids = Object.keys(PMD_MOVE_DESCRIPTIONS);
        expect(ids.length).toBeGreaterThanOrEqual(460);
        expect(ids.filter(id => !GENS.some(g => pmdGenerations.get(g).moves.get(id)?.id === id))).toEqual([]);
        expect(ids.filter(id => !PMD_MOVE_DATA[id])).toEqual([]);
    });

    it('writes each line as whole sentences', () => {
        const bad = Object.entries(PMD_MOVE_DESCRIPTIONS).filter(
            ([, text]) => !/^[A-Z].*\.$/.test(text) || /\s{2}/.test(text),
        );
        expect(bad).toEqual([]);
    });

    it("keeps none of the old transcription's stock phrases (a pasted line comes back with them)", () => {
        const stock = /Inflicts damage|status condition|even at a distance|by \d levels?\b|You can't link/;
        expect(Object.entries(PMD_MOVE_DESCRIPTIONS).filter(([, text]) => stock.test(text))).toEqual([]);
    });
});
