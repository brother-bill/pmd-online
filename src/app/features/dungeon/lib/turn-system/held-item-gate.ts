import { getItemDef, type HeldBonuses } from '../../../../shared/config/item-registry';
import { abilityDisablesHeldItem, type AbilitySlots } from './ability-engine';

/**
 * The one door to what a held item does while it is held (#6486, Klutz).
 *
 * Every PASSIVE held-item read in the dungeon goes through here: the stat
 * bonuses counted into a body's stats, the status guards, the Joy Ribbon's
 * EXP, the Friend Bow's recruit bonus, the Pierce Band, the Specs' map and
 * zoom, the Stamina Band's belly, Natural Gift's berry and Item Master's
 * eat. A Klutz holder still HOLDS its item (it can be given, taken, stuck,
 * shown on the sprite, sold), and that item does nothing for it.
 *
 * What is not a passive effect stays on `heldItem`: what the body carries
 * (giving, taking, a Trip Trap, Sticky Hold), and Mega Evolution, which
 * reads the stone straight off the hand (`megaEligibility`), so a Klutz
 * Lopunny still Mega Evolves with its Lopunnite, as in the main series.
 *
 * A new passive read asks `heldBonuses` or `workingHeldItem` here, never
 * `getItemDef(entity.heldItem)?.held`.
 */

/** What the gate reads off a holder: its item and its two ability slots. */
export interface HeldItemHolder {
    readonly heldItem?: string | null;
    readonly stats?: Readonly<AbilitySlots> | null;
}

/** Does the holder carry an item that its ability keeps from working (Klutz)? */
export function heldItemSilenced(holder: HeldItemHolder): boolean {
    return !!holder.heldItem && abilityDisablesHeldItem(holder.stats);
}

/**
 * The held item whose passive effects work: the holder's item, or null when
 * it holds none or Klutz keeps it from working. For a reader that takes an
 * item id (`minimapRevealsFor`, `canZoomDungeon`, `heldBellyDrainSteps`).
 */
export function workingHeldItem(holder: HeldItemHolder): string | null {
    const item = holder.heldItem ?? null;
    return item && !abilityDisablesHeldItem(holder.stats) ? item : null;
}

/** The held item's passive bonuses, or undefined when there are none or Klutz silences them. */
export function heldBonuses(holder: HeldItemHolder): HeldBonuses | undefined {
    const item = workingHeldItem(holder);
    return item ? getItemDef(item)?.held : undefined;
}
