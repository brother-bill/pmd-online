import { describeMove, getPMDMove, moveDetails, pmdGenerations } from './index';
import { PMD_MOVE_DESCRIPTIONS } from './pmd-move-descriptions';
import { PMD_MOVE_OVERRIDES } from './pmd-move-overrides';

/**
 * `describeMove` as it stood before `moveDetails` existed, copied verbatim:
 * the reference its rebuilt line is held byte-identical to.
 */
function describeMoveBefore(moveName: string, genNum = 9): string {
    const m = getPMDMove(moveName, genNum);
    const stats =
        m.category === 'Status'
            ? `${m.type} · Status`
            : `${m.type} · ${m.category} · ${m.basePower} power · ${m.accuracy}% accuracy`;
    const pmdDesc = PMD_MOVE_OVERRIDES[m.id]?.pmdDescription ?? PMD_MOVE_DESCRIPTIONS[m.id];
    const desc = pmdDesc ?? pmdGenerations.get(genNum).moves.get(moveName)?.shortDesc;
    return [`${stats} · range: ${m.range}`, desc].filter(Boolean).join(' — ');
}

describe('moveDetails', () => {
    it('gives a damaging move its PMD numbers, range and description', () => {
        expect(moveDetails('Flamethrower')).toEqual({
            name: 'Flamethrower',
            type: 'Fire',
            category: 'Special',
            basePower: 90,
            accuracy: 100,
            maxPp: 12,
            range: 'front-10',
            target: 'enemy',
            description: 'Hits a target from range. Sometimes burns it. A frozen Pokémon it hits is thawed.',
        });
    });

    it('gives a status move its PMD numbers, range and description', () => {
        expect(moveDetails('Sleep Powder')).toEqual({
            name: 'Sleep Powder',
            type: 'Grass',
            category: 'Status',
            basePower: 0,
            accuracy: 80, // EoS's (status-chance.ts), not mainline's 75
            maxPp: 13,
            range: 'around-1',
            target: 'enemy',
            description: 'Puts every foe next to the user to sleep.',
        });
        expect(moveDetails('Swords Dance')).toMatchObject({ range: 'self', target: 'self', accuracy: 0 });
    });

    it('falls back to the mainline shortDesc where PMD had no line', () => {
        const gen9Only = [...pmdGenerations.get(9).moves].find(
            m => !PMD_MOVE_DESCRIPTIONS[m.id] && !PMD_MOVE_OVERRIDES[m.id]?.pmdDescription && m.shortDesc,
        )!;
        expect(moveDetails(gen9Only.name).description).toBe(gen9Only.shortDesc);
    });

    it('leaves the description out for a move nobody knows (the Tackle stand-in)', () => {
        expect(moveDetails('Not A Move')).toMatchObject({ name: 'Not A Move', basePower: 40, description: undefined });
    });
});

describe('describeMove, rebuilt on moveDetails', () => {
    it('is byte-identical for every gen 9 move and the unknown-move fallback', () => {
        const names = [...[...pmdGenerations.get(9).moves].map(m => m.name), 'Cut', 'Not A Move'];
        expect(names.length).toBeGreaterThan(600);
        expect(names.filter(name => describeMove(name) !== describeMoveBefore(name))).toEqual([]);
    });

    it('still reads as one English line', () => {
        expect(describeMove('Sleep Powder')).toBe(
            'Grass · Status · range: around-1 — Puts every foe next to the user to sleep.',
        );
        expect(describeMove('Flamethrower')).toMatch(
            /^Fire · Special · 90 power · 100% accuracy · range: front-10 — Hits a target from range/,
        );
        expect(describeMove('Not A Move')).toBe('Normal · Physical · 40 power · 100% accuracy · range: front-1');
    });
});
