import { LibGamepadButton } from '@singularity/ngx-ui';
import { DungeonConfig } from '../../../shared/lib/floor-generator/tile-config';

/** Tile index → world px at the tile CENTER (sprites anchor mid-tile). */
export function tileToWorld(t: number): number {
    return (t + 0.5) * DungeonConfig.TILE.TILE_SIZE;
}

/** World px → containing tile index. */
export function worldToTile(w: number): number {
    return Math.floor(w / DungeonConfig.TILE.TILE_SIZE);
}

/**
 * Hold to turn in place without spending a turn (the press also snaps to the
 * nearest enemy). `DungeonPlayer` binds every key here and the pad button;
 * the tutorial's facing lesson names the FIRST key, so Z stays first. C and R
 * are alternates for a WASD hand (Z sits under it).
 */
export const FACE_IN_PLACE_KEYS = ['Z', 'C', 'R'] as const;
export const FACE_IN_PLACE_BUTTON = LibGamepadButton.Y;
