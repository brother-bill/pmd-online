import { BALANCE } from '../../../shared/config/balance.config';
import {
    LEVELS_CHECK_COMMAND,
    currentLevels,
    levelsCheckProblem,
    levelsCheckedLine,
} from '../../../../testing/colosseum/levels-checked';

/**
 * The opponent bank was rebuilt at least six times after the 2026-10-31
 * tuning and nothing said the difficulty had moved (doc 64 polish, finding
 * 5). The check itself plays thousands of runs, so this only asks whether
 * it was run on the opponents that ship.
 */
describe('the opponent levels were checked on the shipped opponents', () => {
    const checked = BALANCE.colosseum.opponentLevelGapCheckedOn;

    it('is not out of date: rebuilding the bank means running the level check again', () => {
        const problem = levelsCheckProblem(checked, currentLevels());
        if (problem) throw new Error(problem);
    });

    it('names the command and the line when the sim moved, or only the bank file did', () => {
        for (const now of [{ ...checked, simVersion: 'ffffffff' }, { ...checked, bank: 'ffffffff' }]) {
            const problem = levelsCheckProblem(checked, now);
            expect(problem).toContain('ffffffff');
            expect(problem).toContain(LEVELS_CHECK_COMMAND);
            expect(problem).toContain('opponentLevelGapCheckedOn');
            expect(problem).toContain('balance.config.ts');
        }
    });

    it('says to rebuild the bank first when none ships for the sim', () => {
        const problem = levelsCheckProblem(checked, { simVersion: 'ffffffff', bank: null });
        expect(problem).toContain('pnpm sim:colosseum bank');
        expect(problem).toContain(LEVELS_CHECK_COMMAND);
        expect(levelsCheckProblem(checked, checked)).toBeNull();
    });

    it('prints the line as balance.config.ts writes it', () => {
        expect(levelsCheckedLine({ simVersion: 'aaaaaaaa', bank: 'bbbbbbbb' })).toBe(
            "opponentLevelGapCheckedOn: { simVersion: 'aaaaaaaa', bank: 'bbbbbbbb' },",
        );
    });
});
