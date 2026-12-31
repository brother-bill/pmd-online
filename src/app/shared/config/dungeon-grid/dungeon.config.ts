import { LibGamepadButton } from '@singularity/ngx-ui';
import { DungeonConfig } from '../../lib/floor-generator/tile-config';

/** Tile index → world px at the tile CENTER (sprites anchor mid-tile). */
export function tileToWorld(t: number): number {
    return (t + 0.5) * DungeonConfig.TILE.TILE_SIZE;
}

/** World px → containing tile index. */
export function worldToTile(w: number): number {
    return Math.floor(w / DungeonConfig.TILE.TILE_SIZE);
}

export { FACE_IN_PLACE_KEYS } from './face-in-place-keys';

/** The pad's half of `FACE_IN_PLACE_KEYS`. */
export const FACE_IN_PLACE_BUTTON = LibGamepadButton.Y;
