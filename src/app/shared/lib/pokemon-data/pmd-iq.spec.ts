import { IQ_SKILLS, LAST_IQ_SKILL_ROWS, OWN_IQ_SKILL_ROWS, iqGroupFor, unlockedIqSkills, hasIqSkill } from './pmd-iq';
import { IQ_GROUPS, IQ_SKILL_ROWS } from './pmd-iq-data.generated';
import { IQ_SKILL_EFFECTS } from './pmd-iq-effects';

describe('pmd-iq — groups + skill unlocking', () => {
    it('imported all 62 skills with valid group bitmaps and reqs', () => {
        expect(IQ_SKILL_ROWS.length).toBe(62);
        expect(IQ_SKILLS.length).toBe(62 + OWN_IQ_SKILL_ROWS.length + LAST_IQ_SKILL_ROWS.length);
        for (const s of IQ_SKILLS) {
            expect(s.iqvReq).toBeGreaterThanOrEqual(0);
            expect(s.groups).toMatch(/^[A-J]+$/);
        }
    });

    it('gives every skill exactly one hand-written effect line, and no stray ones', () => {
        const names = [...OWN_IQ_SKILL_ROWS, ...IQ_SKILL_ROWS, ...LAST_IQ_SKILL_ROWS].map(row => row.name);
        expect(new Set(names).size).toBe(names.length);
        expect(Object.keys(IQ_SKILL_EFFECTS).sort()).toEqual([...names].sort());
        for (const skill of IQ_SKILLS) {
            expect(skill.effect, skill.name).toBe(IQ_SKILL_EFFECTS[skill.name]);
            expect(skill.effect, skill.name).toMatch(/^[A-Z].*\.$/);
        }
    });

    it('gen 1-4 groups come from the authored table', () => {
        expect(iqGroupFor(1)).toBe(IQ_GROUPS[1]); // Bulbasaur
        expect(iqGroupFor(483)).toBe('I'); // Dialga — bespoke legendary group
        expect(iqGroupFor(491)).toBe('I'); // Darkrai
    });

    it('gen 5+ mons derive a group deterministically from egg group', () => {
        // #494+ not in the table → egg-group mapping
        expect(iqGroupFor(500, ['Field'])).toBe('D'); // Speedster
        expect(iqGroupFor(700, ['Fairy'])).toBe('H'); // Cleric
        expect(iqGroupFor(650, ['Monster', 'Dragon'])).toBe('C'); // Aggressor
        // unmapped/empty → Utilitarian fallback, never the bespoke I/J
        const g = iqGroupFor(999, []);
        expect(g).toBe('F');
        expect(['I', 'J']).not.toContain(g);
    });

    it('the same gen-5+ mon always derives the same group (peer-deterministic)', () => {
        expect(iqGroupFor(700, ['Fairy'])).toBe(iqGroupFor(700, ['Fairy']));
    });

    it('unlockedIqSkills respects both IQ requirement and group membership', () => {
        // Status Checker: iqvReq 25, all groups → unlocked at 25 for group C
        expect(unlockedIqSkills(25, 'C').some(s => s.name === 'Status Checker')).toBe(true);
        expect(unlockedIqSkills(24, 'C').some(s => s.name === 'Status Checker')).toBe(false);
        // Brick Tough: groups CEH — group A never gets it even at max IQ
        expect(unlockedIqSkills(999, 'A').some(s => s.name === 'Brick Tough')).toBe(false);
        expect(unlockedIqSkills(100, 'C').some(s => s.name === 'Brick Tough')).toBe(true);
    });

    it('gives every group Item Gatherer from IQ 0, and lets it be switched off', () => {
        for (const group of 'ABCDEFGHIJ') {
            expect(hasIqSkill(0, group, 'Item Gatherer'), group).toBe(true);
            expect(hasIqSkill(0, group, 'Item Gatherer', ['Item Gatherer']), group).toBe(false);
        }
    });

    it('hasIqSkill is the per-skill gate for effect hooks', () => {
        expect(hasIqSkill(100, 'C', 'Brick Tough')).toBe(true);
        expect(hasIqSkill(99, 'C', 'Brick Tough')).toBe(false);
        expect(hasIqSkill(999, 'A', 'Brick Tough')).toBe(false); // wrong group
        expect(hasIqSkill(999, 'C', 'No Such Skill')).toBe(false);
    });
});
