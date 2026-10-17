import { LibGamepadButton } from '@singularity/ngx-ui';

export const DungeonConfig = {
    RENDER: {
        CHUNK_SIZE: 16, // Size of each chunk
        CULLING_DISTANCE: 1, // Number of chunks to render beyond viewport
        VISIBLE_CHUNKS_BUFFER: 1,
    },
    CAMERA: {
        // WIDTH: 56, // camera tile view
        // HEIGHT: 32, // camera tile view
        MIN_ZOOM: 0.25,
        MAX_ZOOM: 4,
    },
    TILE: {
        //px
        TILE_SIZE: 24,
        EXTRUDE_AMOUNT: 1,
        PATCHED: {
            FLOOR_MAX_X: 136,
            FLOOR_MAX_Y: 78,
        },
        ORIGINAL: {
            FLOOR_MAX_X: 56,
            FLOOR_MAX_Y: 32,
        },
        TILESET: {
            SECTIONS: ['wall', 'secondary', 'floor'] as const,
            TILES_PER_SECTION: 6,
            TILESET_WIDTH: 432,
            TILESET_HEIGHT: 192,
        },
    },
} as const;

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

// Use this instead of separate config files
export const PatchDungeonGeneration = false;
export const DungeonTileConfig = PatchDungeonGeneration
    ? DungeonConfig.TILE.PATCHED
    : DungeonConfig.TILE.ORIGINAL;
