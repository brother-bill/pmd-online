import type { CraftStationId } from '../../shared/config/craft-recipes.config';
import { dialogKey } from '../services/dialog/dialog-key';

export interface CraftingDialogData {
    /** The trade whose tab is selected first. Every trade is a tab. */
    station: CraftStationId;
}

/** The crafting dialog (`features/town`, `CraftingDialogComponent`). */
export const CRAFTING_DIALOG = dialogKey<CraftingDialogData>('crafting');
