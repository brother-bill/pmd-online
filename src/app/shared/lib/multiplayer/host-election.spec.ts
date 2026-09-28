import { electHost } from './host-election';

/**
 * The one election every channel uses (audit 2026-09-11 F7). The floor and
 * the tables used to carry a copy each; these cases are what both copies
 * answered, so a caller that moved onto this function kept its result.
 */
describe('electHost', () => {
    it('elects nobody from an empty list', () => {
        expect(electHost([])).toBe('');
    });

    it('elects the only id present', () => {
        expect(electHost(['peer-q'])).toBe('peer-q');
    });

    it('elects the lowest id whatever order the ids arrive in', () => {
        const ids = ['mmm', 'zzz', 'bbb', 'ccc'];
        expect(electHost(ids)).toBe('bbb');
        expect(electHost([...ids].reverse())).toBe('bbb');
        expect(electHost(['bbb', 'zzz'])).toBe('bbb');
        // Every member answers from its own view (itself appended last); the
        // answer must not depend on who asks.
        const answers = ids.map(me => electHost([...ids.filter(id => id !== me), me]));
        expect(new Set(answers)).toEqual(new Set(['bbb']));
    });

    it('compares ids as strings, not numbers — the rule Trystero ids were always elected by', () => {
        expect(electHost(['10', '9', '2'])).toBe('10');
    });

    it('does not reorder the caller’s list', () => {
        const ids = ['zzz', 'aaa'];
        electHost(ids);
        expect(ids).toEqual(['zzz', 'aaa']);
    });
});
