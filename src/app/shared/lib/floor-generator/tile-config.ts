export const DungeonConfig = {
    TILE: {
        //px
        TILE_SIZE: 24,
        PATCHED: {
            FLOOR_MAX_X: 136,
            FLOOR_MAX_Y: 78,
        },
        ORIGINAL: {
            FLOOR_MAX_X: 56,
            FLOOR_MAX_Y: 32,
        },
    },
} as const;

export const PatchDungeonGeneration = false;

export const DungeonTileConfig = PatchDungeonGeneration
    ? DungeonConfig.TILE.PATCHED
    : DungeonConfig.TILE.ORIGINAL;
