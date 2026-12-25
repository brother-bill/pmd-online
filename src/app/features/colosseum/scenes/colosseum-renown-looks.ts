import type { ArmyMember } from '../lib/colosseum-army';
import { RENOWN_FLAG_TINTS, type RenownFlagColor } from '../lib/colosseum-renown';
import type { CrowdSheetNeed } from './colosseum-crowd-plan';
import { AISLE_EVERY, PIT_WALL, TILE, type ArenaLayout, type PropPlacement } from './colosseum-layout';

/**
 * What the two arena looks of Renown (doc 64 §17.3) change in the picture.
 * Pure: the scene hands in the choices `ColosseumRenownService` holds, which
 * say "as painted" and "no fans" while a look is closed or the switch is off.
 */

/**
 * A prop's tint under the chosen flag color. Only the koi flags take it: the
 * gate banners say which side is Red and which is Blue, so they keep their
 * own.
 */
export function renownPropTint(prop: Pick<PropPlacement, 'role' | 'tint'>, flags: RenownFlagColor): number | undefined {
    return prop.role === 'flag' ? (RENOWN_FLAG_TINTS[flags] ?? prop.tint) : prop.tint;
}

/**
 * More of the rim's koi flags, on the pit's north wall: the camera leaves the
 * rim out of the picture, and the wall is in it (owner 2026-12-25). None until
 * the flag look is open, so nobody else's arena changes. One stands at the
 * foot of each aisle beside the gong, where there is no seat to hide, and one
 * on each end of the wall.
 */
export function renownWallFlags(open: boolean, { pit }: Pick<ArenaLayout, 'pit'>): PropPlacement[] {
    if (!open) return [];
    const gong = pit.x + Math.floor(pit.w / 2);
    const ty = pit.y - PIT_WALL;
    return [pit.x - PIT_WALL, gong - AISLE_EVERY / 2, gong + AISLE_EVERY / 2, pit.x + pit.w - 1 + PIT_WALL].map(tx => ({
        key: 'Festival_Koi_Flag.None',
        role: 'flag',
        x: tx * TILE + TILE / 2,
        y: ty * TILE + TILE - 2,
        tiles: { x0: tx, y0: ty, x1: tx, y1: ty },
    }));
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
