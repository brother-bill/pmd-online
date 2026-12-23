/**
 * The type Dust a top-rank daily notice can carry (doc 88 §5, the "???"
 * reward row): some 5-star jobs also pay one of the 18 type Dusts, the 1★
 * item of a type family that Explorers of Sky gave only as a job reward.
 *
 * Built like `boardTreasure`: it is the client's extra, not part of the
 * notice's own reward (`rollBoardReward`, which api-time re-runs to check a
 * claim), and the notice alone decides it. Every player sees the same notice
 * carry the same Dust, the board shows it before the job is taken, and a
 * second turn-in press cannot roll again (its grant id is fixed,
 * `mission:<id>:exclusive`).
 *
 * Decided:
 * - **Which Dusts, and how many stars.** The rows of `EXCLUSIVE_ITEMS_TABLE`
 *   with a `job-reward` source; that source's `minDifficulty` is the star
 *   rule. Nothing here lists a Dust or a star count.
 * - **Which notices.** Daily ones whose client's species has no 1★ species
 *   item, as in EoS. Of the board's 16 clients that leaves 11: Wooper,
 *   Shroomish, Whismur, Budew, Buneary, Petilil, Sunkern, Sentret, Hoothoot,
 *   Poochyena and Spearow.
 * - **Which Dust.** Uniform over all of them, by the notice's id. It is not
 *   matched to the client's type: those 11 clients cover only 7 types, and
 *   the other 11 families could never be finished.
 * - **How often.** `BALANCE.exclusiveItems.boardDustChance` of the notices
 *   that could carry one. Doc 88 gives no rate, so it is ours to tune.
 * - **One surprise a notice.** None on a notice that already carries an Egg
 *   (`boardEgg`), a treasure (`boardTreasure`) or a rescued Pokémon who asks
 *   to join (`boardRecruit`). The hash salts are this file's own, so those
 *   three are what they were before Dusts existed.
 */
import { boardEgg, hashString, type Mission } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../shared/config/balance.config';
import { EXCLUSIVE_ITEMS_TABLE } from '../../../../shared/config/exclusive-items/exclusive-item-additions';
import { exclusiveItemId } from '../../../../shared/config/exclusive-items/exclusive-item-id';
import { boardTreasure } from '../../../../shared/lib/items/board-treasure';
import { exclusiveItemHelps } from '../../../../shared/lib/items/exclusive-item-helps';
import { hash32, unitHash } from '../../../../shared/lib/util/rng';
import { boardRecruit } from './board-recruit';

/** The fields of a notice that decide its Dust. */
export type DustNotice = Pick<Mission, 'id' | 'kind' | 'type' | 'target' | 'client' | 'difficulty'>;

/** Every item a job pays, with the fewest stars that pay it. */
const JOB_REWARDS: readonly { itemId: string; minDifficulty: number }[] = EXCLUSIVE_ITEMS_TABLE.flatMap(row =>
    row.sources.flatMap(source =>
        source.kind === 'job-reward' ? [{ itemId: exclusiveItemId(row.name), minDifficulty: source.minDifficulty }] : [],
    ),
);

/** The 1★ items of single species: a client one of these helps offers no Dust. */
const ONE_STAR_SPECIES_ITEMS = EXCLUSIVE_ITEMS_TABLE.filter(row => row.group === 'species' && row.stars === 1);

/** The item id of the Dust this notice pays on top of its reward, or null. */
export function boardDust(notice: DustNotice): string | null {
    if (notice.kind !== 'daily') return null;
    const pool = JOB_REWARDS.filter(reward => notice.difficulty >= reward.minDifficulty);
    if (pool.length === 0) return null;
    const seed = hashString(`board-dust:${notice.id}`);
    if (unitHash(seed, 0x51d7a3c9) >= BALANCE.exclusiveItems.boardDustChance) return null;
    if (boardEgg(notice) || boardTreasure(notice) || boardRecruit(notice)) return null;
    if (ONE_STAR_SPECIES_ITEMS.some(row => exclusiveItemHelps(row, notice.client))) return null;
    return pool[hash32(seed ^ 0x3b9e60f5) % pool.length].itemId;
}
