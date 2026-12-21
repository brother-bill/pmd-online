import { BALANCE } from '../../../../shared/config/balance.config';

/**
 * Pay Day (in-game report #7339): a foe it knocks out drops a Poké pile
 * where it fell (`pmd-move-descriptions.ts`: "A foe that faints from it
 * drops money"). `TurnEngine.defeatEntity` decides WHEN (`dropPayDayMoney`);
 * this file holds the two pure pieces it reads.
 */

/** Pay Day's dex id. */
const PAY_DAY_ID = 'payday';

/**
 * Whether the move that landed a blow was Pay Day, by dex id (lowercased,
 * letters and digits only, `@pkmn/data`'s id rule), never by the English
 * display name: "Pay Day" and "payday" are the same move.
 */
export function isPayDay(moveName: string | undefined): boolean {
    return !!moveName && moveName.toLowerCase().replace(/[^a-z0-9]/g, '') === PAY_DAY_ID;
}

/**
 * The Poké in the pile a Pay Day KO drops: one of the floor's ordinary
 * piles (`roll`, `DungeonStateManager.rollMoneyPile`), held to
 * `BALANCE.itemStackCap`. The cap is not cosmetic. In a party the drop
 * replicates as an item stack, and `multiplayer/lib/parse.ts` refuses a
 * `dropItem` / `itemDropped` count above `itemStackCap` (99), while a
 * floor's money pile passes 99 from about dungeon level 12–17
 * (`money-curve.ts`): an unclamped pile would land on the floor host's
 * screen and nowhere else.
 */
export function payDayPile(roll: () => number): number {
    return Math.min(roll(), BALANCE.itemStackCap);
}
