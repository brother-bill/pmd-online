import { pmdGenerations, pmdMovesLearnedAt } from '../../pokemon-data';
import { filterImplementedMoves } from '../turn-system/move-support';

/**
 * Level-up moves a species learns at exactly the given level (doc 03 §5).
 * TM/egg/tutor moves never appear — same source filter as spawn movesets.
 */
export async function movesLearnedAtLevel(
    speciesName: string,
    level: number,
    genNum = 9,
): Promise<string[]> {
    // PMD-authentic learnset (gen 1-4) wins; null → fall back to @pkmn (gen 5+).
    // Unimplemented moves are never offered for learning (no-mislabel rule).
    const eos = pmdMovesLearnedAt(speciesName, level);
    if (eos !== null) return filterImplementedMoves(eos, genNum);

    const gen = pmdGenerations.get(genNum);

    try {
        const learnset = await gen.learnsets.get(speciesName);
        if (!learnset?.learnset) return [];

        const learned: string[] = [];
        for (const [moveId, sources] of Object.entries(learnset.learnset)) {
            for (const source of sources) {
                const match = source.match(/^\d+L(\d+)$/);
                if (match && parseInt(match[1], 10) === level) {
                    const moveData = gen.moves.get(moveId);
                    if (moveData) learned.push(moveData.name);
                    break;
                }
            }
        }
        return filterImplementedMoves(learned, genNum);
    } catch {
        return [];
    }
}
