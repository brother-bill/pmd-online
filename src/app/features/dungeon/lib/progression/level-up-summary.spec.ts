import { createEntityStats } from '../turn-system/entity-stats-factory';
import { applyLevelUpsWithSummary, levelStatsOf, queueLevelUp, statDelta } from './level-up-summary';
import { LEVEL_UP_STAT_KEYS } from '../../../../shared/types/level-up';

const body = (id: string, species: string, level: number) => ({
    id,
    speciesName: species,
    stats: createEntityStats(species, level),
});

describe('level-up summary', () => {
    it('reports every stat before and after, from the same level-up the engine applied', () => {
        const pikachu = body('p1', 'Pikachu', 5);
        pikachu.stats.atk += 3; // a vitamin already on the body stays in both ends
        const before = levelStatsOf(pikachu.stats);

        const { result, summary } = applyLevelUpsWithSummary(pikachu, 6);

        expect(summary).not.toBeNull();
        expect(summary!.fromLevel).toBe(5);
        expect(summary!.toLevel).toBe(6);
        expect(summary!.stats.hp).toEqual({ from: before.hp, to: pikachu.stats.maxHp });
        expect(summary!.stats.atk).toEqual({ from: before.atk, to: pikachu.stats.atk });
        expect(statDelta(summary!.stats.hp)).toBe(result.hpGained);
        for (const key of LEVEL_UP_STAT_KEYS) {
            expect(summary!.stats[key].to).toBe(levelStatsOf(pikachu.stats)[key]);
            expect(statDelta(summary!.stats[key])).toBeGreaterThanOrEqual(0);
        }
    });

    it('carries who grew: its coat and its looks, for the face', () => {
        const looks = { look: 1 };
        const grown = applyLevelUpsWithSummary({ ...body('p1', 'Bulbasaur', 5), isShiny: true, looks }, 6).summary!;
        expect(grown).toMatchObject({ shiny: true, looks });
        expect(applyLevelUpsWithSummary(body('p1', 'Bulbasaur', 5), 6).summary).not.toHaveProperty('looks');
    });

    it('has nothing to show when the level does not rise', () => {
        expect(applyLevelUpsWithSummary(body('p1', 'Pikachu', 6), 6).summary).toBeNull();
    });

    it('collapses two level-ups of one body into one panel equal to the single jump', () => {
        const stepped = body('p1', 'Pikachu', 5);
        const jumped = body('p1', 'Pikachu', 5);
        const ally = body('a1', 'Bulbasaur', 5);

        let queue = queueLevelUp([], applyLevelUpsWithSummary(stepped, 6).summary!);
        queue = queueLevelUp(queue, applyLevelUpsWithSummary(ally, 6).summary!);
        queue = queueLevelUp(queue, applyLevelUpsWithSummary(stepped, 7).summary!);

        // Pikachu keeps its place at the front; Bulbasaur waits behind it.
        expect(queue.map(panel => panel.id)).toEqual(['p1', 'a1']);
        const merged = queue[0];
        const single = applyLevelUpsWithSummary(jumped, 7).summary!;
        expect(merged.fromLevel).toBe(5);
        expect(merged.toLevel).toBe(7);
        expect(merged.stats).toEqual(single.stats);
    });
});
