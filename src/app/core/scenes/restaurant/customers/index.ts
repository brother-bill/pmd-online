import type { KitchenLayerFactory } from '../kitchen-layers';
import { EMPTY_KITCHEN_LAYER } from '../kitchen-layers';

/**
 * The CUSTOMERS slot (doc 45 §4.1, filled by R5): customers as state-driven
 * stage actors, their bubbles, patience and plates.
 *
 * Empty until R5 lands. The machine still simulates every customer — they
 * arrive, sit, wait and leave in `KitchenState.customers` — they are just
 * not drawn yet.
 */
export const createCustomersLayer: KitchenLayerFactory = () => EMPTY_KITCHEN_LAYER;
