import { dialogKey } from '../services/dialog/dialog-key';

/** The one choice of the menu that is its opener's to do: the shop is gone into as through a door. */
export type WaresMenuChoice = 'walk-in';

/**
 * What Sudowoodo asks at his stall (`features/town`,
 * `WaresMenuDialogComponent`): the quick shop, the Workshop, or the shop to
 * walk round. The first two open over the menu, by the menu; closed any other
 * way, there is nothing left to do.
 */
export const WARES_MENU_DIALOG = dialogKey<undefined, WaresMenuChoice>('wares-menu');
