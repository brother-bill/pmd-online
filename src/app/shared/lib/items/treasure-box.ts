/**
 * What is inside a Treasure Box (doc 88 §5, EX-4a), and the draw that
 * decides. The box itself is data (`config/treasure-box.config.ts`); the
 * rule is here because it reads the item registry, which builds the box's
 * row from that data. The deposit boxes are split the same way.
 */
import { BALANCE } from '../../config/balance.config';
import { EXCLUSIVE_ITEMS_TABLE } from '../../config/exclusive-items/exclusive-item-additions';
import { exclusiveItemId } from '../../config/exclusive-items/exclusive-item-id';
import type { EosExclusiveItem } from '../../config/exclusive-items/exclusive-item-source';
import { isExclusiveItem } from '../../config/item-registry';
import { prizeAt, unitRoll } from './deposit-box';
import { exclusiveItemHelps } from './exclusive-item-helps';

/** One thing a Treasure Box can hold: its bag id, and the source row that says who it helps. */
export interface TreasureBoxPrize {
    readonly itemId: string;
    readonly row: EosExclusiveItem;
}

/**
 * Everything a Treasure Box can hold: the source rows Explorers of Sky gives
 * from a Treasure Box, once they have a registry row. Read from the table,
 * never listed, and in the table's order, so a draw is an index into one
 * agreed order.
 */
export const TREASURE_BOX_PRIZES: readonly TreasureBoxPrize[] = EXCLUSIVE_ITEMS_TABLE.filter(row =>
    row.sources.some(source => source.kind === 'treasure-box'),
)
    .map(row => ({ itemId: exclusiveItemId(row.name), row }))
    .filter(prize => isExclusiveItem(prize.itemId));

/** The prizes that help at least one of these species, in the pool's order. */
export function treasureBoxPrizesFor(team: readonly string[]): readonly TreasureBoxPrize[] {
    return TREASURE_BOX_PRIZES.filter(prize => team.some(species => exclusiveItemHelps(prize.row, species)));
}

/** The two numbers in [0,1) one appraisal rolls. */
export interface TreasureBoxRolls {
    /** Under the team share, the item is one that helps the team. */
    readonly team: number;
    /** Which item of the pool that was picked. */
    readonly item: number;
}

/**
 * Open a Treasure Box: which item comes out, drawn uniformly.
 *
 * With chance `teamShare` the draw is among the items that help a species
 * on `team` (the party's species names). Otherwise, or when nothing helps
 * anybody on it, it is from the whole pool, where a helpful item can still
 * turn up.
 *
 * The rolls are the caller's, as `openDepositBox`'s is: `Math.random()`
 * from the appraisal dialog, fixed values from a spec, and never a dungeon
 * floor's seeded stream.
 */
export function openTreasureBox(
    team: readonly string[],
    rolls: TreasureBoxRolls,
    teamShare: number = BALANCE.exclusiveItems.treasureBoxTeamShare,
): string | null {
    const helpful = unitRoll(rolls.team) < teamShare ? treasureBoxPrizesFor(team) : [];
    return prizeAt(helpful.length > 0 ? helpful : TREASURE_BOX_PRIZES, rolls.item)?.itemId ?? null;
}
