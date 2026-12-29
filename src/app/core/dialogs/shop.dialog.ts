import type { ShopKind } from '../../shared/types/records/shop-sales';
import { dialogKey } from '../services/dialog/dialog-key';

/** Which counter: Kecleon's items (the default), his brother's TMs, the mega stones, or Sudowoodo's Wares. */
export interface ShopDialogData {
    kind?: ShopKind;
    /**
     * These shelves only, in a panel beside whatever shows it and not a
     * window of its own: the walk-in shop's (`WaresShopDialogComponent`).
     */
    readonly beside?: readonly BesideShelf[];
    /** These shelves only, in a window of their own: the Workshop from Sudowoodo's menu (`WaresMenuDialogComponent`). */
    readonly only?: readonly BesideShelf[];
}

/** The shelves of Sudowoodo's counter that are no furniture. */
export type BesideShelf = 'emotes' | 'wardrobe' | 'plants' | 'workshop' | 'ground' | 'sell' | 'buyback';

/**
 * A shop counter (`features/town`, `KecleonShopDialogComponent`). The town's
 * own counters open it directly; the plot opens Sudowoodo's Wares by this
 * key, from his stall on the base (owner playtest 2026-11-21).
 */
export const SHOP_DIALOG = dialogKey<ShopDialogData | undefined>('shop');
