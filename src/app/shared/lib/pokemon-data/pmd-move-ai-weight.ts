import { byId } from './move-rules/move-rule';
import { PMD_MOVE_AI_WEIGHT } from './pmd-move-ai-weight.generated';

export { PMD_MOVE_AI_WEIGHT };

/**
 * Explorers of Sky's AI weight for a move (the move data's `ai_weight` byte,
 * which `ChooseAiMove` draws a wild Pokémon's move by), or `undefined` for a
 * move EoS does not have: every move after Generation IV, and nothing else
 * (`pmd-move-ai-weight.spec.ts`). Keyed by @pkmn move id; the table and its
 * source are `scripts/generate-move-ai-weights.ts`'s.
 */
export function eosMoveAiWeight(moveId: string): number | undefined {
    return byId(PMD_MOVE_AI_WEIGHT, moveId);
}
