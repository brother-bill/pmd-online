import type { StageActor } from '../../../../shared/lib/dungeon/cutscene/cutscene-stage';
import type { CustomerState } from '../../../../shared/lib/kitchen/kitchen-machine';

/**
 * The COSMETICS slot (doc 45 §16.7, filled by R16): what a customer wears.
 *
 * The customer layer (R5) calls `applyLooks` once per member, right after
 * the actor is spawned. R16 fills it with `customerLooks(arrival, member,
 * day)` — a pure hash of state, never an RNG draw — through the actor's
 * `driver.setAccessories(ids)`. Until then every customer comes as they are.
 */
export function applyLooks(_actor: StageActor, _group: CustomerState, _member: number): void {
    // Empty until R16 lands.
}
