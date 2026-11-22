import { dialogKey } from '../services/dialog/dialog-key';

/**
 * The planting guide (`features/home`, `PlantingGuideDialogComponent`): how
 * a flower bed grows, with a time-lapse, shown the first time the player
 * owns a watering can (`PlantingGuideService.maybeShow`) and again from the
 * wiki (`PlantingGuideService.show`). No data; it closes with nothing.
 */
export const PLANTING_GUIDE_DIALOG = dialogKey('planting-guide');
