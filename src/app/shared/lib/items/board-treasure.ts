/**
 * The treasure a top-rank daily notice can carry (owner ruling 2026-12-04):
 * now and then a 5-star job also pays a treasure-band evolution item (Sun
 * Ribbon, Lunar Ribbon or Beauty Scarf), the way Explorers of Sky paid them
 * on its 5-star-and-up jobs and sold them nowhere.
 *
 * Why it is not part of the notice's own reward: that reward is rolled in
 * `@singularity/pmd-contracts`' `rollBoardReward`, which api-time re-runs to
 * check a claim, and its pools leave every evolution item out on purpose
 * (they are progression items, and the Post Vault does not carry them). This
 * extra is the client's, like a deposit box's contents, and is decided by the
 * notice's id alone: every player sees the same notice carry the same
 * treasure, the board shows it before the job is taken, and a second turn-in
 * press cannot roll again (its grant id is fixed, `mission:<id>:treasure`).
 */
import { hashString } from '@singularity/pmd-contracts';
import type { Mission } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import { evolutionItemsInBand } from './evolution-bands';
import { hash32, unitHash } from '../util/rng';

/**
 * The treasure-band item this notice pays on top of its reward, or null.
 * Only a daily board notice of `boardTreasureMinDifficulty` stars or more
 * can carry one, and then only `boardTreasureChance` of them.
 */
export function boardTreasure(mission: Pick<Mission, 'id' | 'kind' | 'difficulty'>): string | null {
    const { boardTreasureChance, boardTreasureMinDifficulty } = BALANCE.evolutionItems;
    if (mission.kind !== 'daily' || mission.difficulty < boardTreasureMinDifficulty) return null;
    const seed = hashString(`board-treasure:${mission.id}`);
    if (unitHash(seed, 0x7e45a2b3) >= boardTreasureChance) return null;
    const pool = evolutionItemsInBand('treasure');
    if (pool.length === 0) return null;
    return pool[hash32(seed ^ 0x2c1b3a4d) % pool.length];
}
