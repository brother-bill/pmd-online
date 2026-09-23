import type { KitchenLayerFactory } from '../kitchen-layers';
import { EMPTY_KITCHEN_LAYER } from '../kitchen-layers';

/**
 * The STATIONS slot (doc 45 §4.1, filled by R4): stations drawn from state,
 * held items, progress and burning, and the `ia` / `wk` input.
 *
 * Empty until R4 lands — the room's static blueprint (walls, floor, the
 * counters as flat blocks) is drawn by the scene itself, so an empty slot is
 * a kitchen with nothing on its counters, never a missing kitchen.
 */
export const createStationsLayer: KitchenLayerFactory = () => EMPTY_KITCHEN_LAYER;
