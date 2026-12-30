import { abilityBlocksWeatherChip } from './ability-engine';
import type { DungeonEntity } from './entity-types';
import { heldBonuses } from './held-item-gate';
import { liveTypes } from './live-types';
import { weatherChipImmune } from './weather-rules';

/**
 * Weather chip passes this body by: its type, Overcoat, Magic Guard (only a
 * direct hit hurts it), or a held Weather Band (doc 06 §3.14; `heldBonuses`,
 * so Klutz turns it off). True in any weather that takes no HP. The chip and
 * the healing under it (`natural-regen.ts`) both ask here.
 */
export function chipImmune(entity: DungeonEntity, weather: string | null | undefined): boolean {
    return (
        weatherChipImmune(liveTypes(entity), weather) ||
        abilityBlocksWeatherChip(entity) ||
        heldBonuses(entity)?.weatherProof === true
    );
}
