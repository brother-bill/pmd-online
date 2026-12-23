import type { ShopKind } from '../../shared/types/records/shop-sales';
import { dialogKey } from '../services/dialog/dialog-key';

/** Which counter: Kecleon's items (the default), his brother's TMs, the mega stones, or Sudowoodo's Wares. */
export interface ShopDialogData {
    kind?: ShopKind;
    /** Open on the emotes rather than on the shelves. */
    readonly tab?: 'emotes';
}

/**
 * A shop counter (`features/town`, `KecleonShopDialogComponent`). The town's
 * own counters open it directly; the plot opens Sudowoodo's Wares by this
 * key, from his stall on the base (owner playtest 2026-11-21).
 */
export const SHOP_DIALOG = dialogKey<ShopDialogData | undefined>('shop');
