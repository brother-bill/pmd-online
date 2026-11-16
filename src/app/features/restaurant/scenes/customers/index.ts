import type { KitchenLayerFactory } from '../kitchen-layers';
import { CustomerLayer } from './customer-layer';

/**
 * The CUSTOMERS slot (doc 45 §4.1, R5): customers as state-driven stage
 * actors, their bubbles, patience and plates — see `customer-layer.ts` for
 * the drawing and `customer-cues.ts` for what is drawn.
 */
export const createCustomersLayer: KitchenLayerFactory = context => new CustomerLayer(context);
