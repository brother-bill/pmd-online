import { describeMove, getPMDMove, moveDetails, pmdGenerations } from './index';
import { PMD_MOVE_DESCRIPTIONS } from './pmd-move-descriptions';
import { PMD_MOVE_OVERRIDES } from './pmd-move-overrides';
import { moveRangeShortKey } from './move-range-tiles';
import { logText } from '../../../../testing/log-text';

/**
 * `describeMove` as it stood before `moveDetails` existed, copied verbatim:
 * the reference its rebuilt line is held byte-identical to, but for the
 * range, which printed the raw slug ("range: front-10") until the card's
 * own words replaced it (`rangeNow`).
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

/** The old line's range part as it reads now: the card's word, through en.json. */
function rangeNow(moveName: string): [before: string, now: string] {
    const range = getPMDMove(moveName).range;
    return [
        ` · range: ${range}`,
        ` · ${logText('story.moveDetails.rangeLine', { range: logText(moveRangeShortKey(range)) })}`,
    ];
}

describe('describeMove, rebuilt on moveDetails', () => {
    it('is byte-identical for every gen 9 move and the unknown-move fallback, but for the range words', () => {
        const names = [...[...pmdGenerations.get(9).moves].map(m => m.name), 'Cut', 'Not A Move'];
        expect(names.length).toBeGreaterThan(600);
        const differs = names.filter(name => {
            const [before, now] = rangeNow(name);
            return describeMove(name, logText) !== describeMoveBefore(name).replace(before, now);
        });
        expect(differs).toEqual([]);
    });

    it('reads as one line, its range in the move card’s words with the tile count', () => {
        expect(describeMove('Sleep Powder', logText)).toBe(
            'Grass · Status · Range: Around user — Puts every foe next to the user to sleep.',
        );
        expect(describeMove('Flamethrower', logText)).toMatch(
            /^Fire · Special · 90 power · 100% accuracy · Range: Line 10 tiles — Hits a target from range/,
        );
        expect(describeMove('Not A Move', logText)).toBe('Normal · Physical · 40 power · 100% accuracy · Range: Front');
    });

    it('never prints a range slug, in any language the caller translates to', () => {
        const keys: string[] = [];
        const t = (key: string, params?: Record<string, string>) => {
            keys.push(key);
            return params?.['range'] ? `<${params['range']}>` : `[${key}]`;
        };
        expect(describeMove('Surf', t)).toContain(' · <[dungeon.hud.moves.range.room]> — ');
        expect(keys).toEqual(['dungeon.hud.moves.range.room', 'story.moveDetails.rangeLine']);
    });
});
