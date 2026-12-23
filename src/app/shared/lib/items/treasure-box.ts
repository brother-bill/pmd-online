/**
 * What is inside a Treasure Box (doc 88 §5, EX-4a), and the draw that
 * decides. The box itself is data (`config/treasure-box.config.ts`); the
 * rule is here because it reads the item registry, which builds the box's
 * row from that data. The deposit boxes are split the same way.
 */
import { BOARD_REWARD_POOLS, BOARD_REWARD_TUNING } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import { EXCLUSIVE_ITEMS_TABLE } from '../../config/exclusive-items/exclusive-item-additions';
import { exclusiveItemId } from '../../config/exclusive-items/exclusive-item-id';
import type { EosExclusiveItem } from '../../config/exclusive-items/exclusive-item-source';
import { isExclusiveItem } from '../../config/item-registry';
import { TREASURE_BOX, treasureBoxFoe, treasureBoxIdFrom } from '../../config/treasure-box.config';
import { pmdGenerations } from '../pokemon-data/pmd-generations';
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
 * Open a Treasure Box from before boxes remembered their foe (the plain
 * `treasure_box` id): which item comes out, drawn uniformly. A box that
 * does remember is `openFoeTreasureBox`'s.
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

/** The id of the box a fallen foe of `species` leaves; the plain box for a species the dex does not know. */
export function treasureBoxLeftBy(species: string): string {
    const dex = pmdGenerations.get(9).species;
    const found = dex.get(species);
    // The base species, as `exclusiveItemHelps` compares: a forme's box is its species' box.
    const base = found && (dex.get(found.baseSpecies) ?? found);
    return base ? treasureBoxIdFrom(base.id) : TREASURE_BOX.id;
}

/** The species that left a box, by name; null for a plain box, another item, or a species this build does not know. */
export function treasureBoxFoeSpecies(itemId: string): string | null {
    const foe = treasureBoxFoe(itemId);
    return foe === null ? null : (pmdGenerations.get(9).species.get(foe)?.name ?? null);
}

/** The three numbers in [0,1) one appraisal of a box that remembers its foe rolls. */
export interface FoeTreasureBoxRolls {
    /** Under the ordinary share, the box is a letdown. */
    readonly ordinary: number;
    /** Under the foe share, the item is one that helps the foe. In a letdown, which price band pays. */
    readonly foe: number;
    /** Which item of the pool that was picked. */
    readonly item: number;
}

/** The two shares of `BALANCE.exclusiveItems` a box that remembers its foe is opened by. */
export interface FoeTreasureBoxShares {
    readonly ordinary: number;
    readonly foe: number;
}

/** The price bands a letdown draws from, one entry a share: those of a board notice's item. */
const ORDINARY_BANDS = BOARD_REWARD_TUNING.itemBands[BALANCE.exclusiveItems.treasureBoxOrdinaryStars];

/** Every ordinary item a Treasure Box can hold: what a board notice of `treasureBoxOrdinaryStars` stars can pay. */
export const TREASURE_BOX_ORDINARY_ITEMS: readonly string[] = [...new Set(ORDINARY_BANDS)].flatMap(
    band => BOARD_REWARD_POOLS[band],
);

/**
 * Open a Treasure Box that remembers the foe that left it (owner,
 * 2026-12-22; doc 88 §8 EX-4d). Three steps:
 *
 * 1. With the ordinary share's chance it is a letdown: an item a board
 *    notice pays, by the notice's own bands.
 * 2. Else, with the foe share's chance, an item that helps `species`.
 * 3. Else, or when no item helps that species (Explorers of Sky made none
 *    for a Pokémon of generation 5 or later), any item of the whole pool.
 *
 * Who is in the party does not count. The rolls are the caller's, as
 * `openTreasureBox`'s are.
 */
export function openFoeTreasureBox(
    species: string | null,
    rolls: FoeTreasureBoxRolls,
    shares: FoeTreasureBoxShares = {
        ordinary: BALANCE.exclusiveItems.treasureBoxOrdinaryShare,
        foe: BALANCE.exclusiveItems.treasureBoxFoeShare,
    },
): string | null {
    if (unitRoll(rolls.ordinary) < shares.ordinary) {
        const band = prizeAt(ORDINARY_BANDS, rolls.foe);
        return band && prizeAt(BOARD_REWARD_POOLS[band], rolls.item);
    }
    const fits = species !== null && unitRoll(rolls.foe) < shares.foe ? treasureBoxPrizesFor([species]) : [];
    return prizeAt(fits.length > 0 ? fits : TREASURE_BOX_PRIZES, rolls.item)?.itemId ?? null;
}
