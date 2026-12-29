import { dialogKey } from '../services/dialog/dialog-key';

/** The one choice of the menu that is its opener's to do: the shop is gone into as through a door. */
export type WaresMenuChoice = 'walk-in';

/**
 * What Sudowoodo asks at his stall (`features/town`,
 * `WaresMenuDialogComponent`): the shop to walk round, today's furniture as
 * a list, or the Workshop. The list and the Workshop open over the menu, by
 * the menu; closed any other way, there is nothing left to do.
 */
export const WARES_MENU_DIALOG = dialogKey<undefined, WaresMenuChoice>('wares-menu');
