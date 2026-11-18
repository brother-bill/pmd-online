import type { CraftStationId } from '../../shared/config/craft-recipes.config';
import { dialogKey } from '../services/dialog/dialog-key';

export interface CraftingDialogData {
    /** The station the player walked up to: its tab is the one selected. */
    station: CraftStationId;
    /**
     * The tabs, when the caller knows which stations stand on this plot
     * (doc 53 §4.3). Every station when absent. `station` is always one of
     * them, and the order is always `CRAFT_STATIONS`'.
     */
    stations?: readonly CraftStationId[];
}

/** The crafting dialog (`features/town`, `CraftingDialogComponent`). */
export const CRAFTING_DIALOG = dialogKey<CraftingDialogData>('crafting');
