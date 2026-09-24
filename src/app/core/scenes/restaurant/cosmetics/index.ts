import { BALANCE } from '../../../../shared/config/balance.config';
import type { StageActor } from '../../../../shared/lib/dungeon/cutscene/cutscene-stage';
import type { CustomerState, KitchenState } from '../../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenLayer, KitchenLayerContext } from '../kitchen-layers';
import { CosmeticsLayer, type CosmeticsDeps } from './cosmetics-layer';
import { customerLooks } from './customer-looks';

/**
 * The COSMETICS slot (doc 45 §16.7, R16): what everybody in the café wears.
 *
 * - Customers: the customer layer (R5) calls `applyLooks` once per member,
 *   right after the actor is spawned — `customerLooks`, a pure hash of state,
 *   never an RNG draw — through the actor's own `driver.setAccessories`.
 * - Chefs: `createCosmeticsLayer` — the toque at the countdown, the wardrobe
 *   back at `ended`, and the reward hats a closed day earns.
 *
 * Both rooms' bodies are y-sorted, so both pass the sorted depth offset, as
 * the districts do.
 */
export function applyLooks(actor: StageActor, group: CustomerState, member: number, state: KitchenState): void {
    actor.driver.setAccessoryDepthOffset(BALANCE.accessoryDepthOffsetSorted);
    actor.driver.setAccessories(customerLooks(group, member, state));
}

export function createCosmeticsLayer(_context: KitchenLayerContext, deps: CosmeticsDeps): KitchenLayer {
    return new CosmeticsLayer(deps);
}

export type { CosmeticsDeps } from './cosmetics-layer';
