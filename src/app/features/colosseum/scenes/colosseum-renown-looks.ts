import type { ArmyMember } from '../lib/colosseum-army';
import { RENOWN_FLAG_TINTS, type RenownFlagColor } from '../lib/colosseum-renown';
import type { CrowdSheetNeed } from './colosseum-crowd-plan';
import type { PropPlacement } from './colosseum-layout';

/**
 * What the two arena looks of Renown (doc 64 §17.3) change in the picture.
 * Pure: the scene hands in the choices `ColosseumRenownService` holds, which
 * say "as painted" and "no fans" while a look is closed or the switch is off.
 */

/**
 * A prop's tint under the chosen flag color. Only the koi flags along the
 * north rim take it: the gate banners say which side is Red and which is
 * Blue, so they keep their own.
 */
export function renownPropTint(prop: Pick<PropPlacement, 'role' | 'tint'>, flags: RenownFlagColor): number | undefined {
    return prop.role === 'flag' ? (RENOWN_FLAG_TINTS[flags] ?? prop.tint) : prop.tint;
}

/**
 * Who the starter's fans are: the species, in the coat, of the first Pokémon
 * in the live run's army. None with the look off, and none before the
 * starter is picked (`army` is empty, as it is with no run).
 */
export function renownFans(on: boolean, army: readonly Pick<ArmyMember, 'species' | 'shiny'>[]): CrowdSheetNeed | null {
    const starter = army[0];
    return on && starter ? { species: starter.species, shiny: !!starter.shiny } : null;
}
