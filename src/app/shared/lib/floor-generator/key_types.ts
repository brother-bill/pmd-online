import { FloorLayout, DungeonObjectiveType, FloorSize, HiddenStairsType } from './enums';
import { RoomFlags, TerrainFlags, SpawnFlags, MissionDestinationInfo } from './minor_types';

/**
 * A Grid Cell refers to a single enclosed tile-space of the dungeon map.
 * These are used in dungeon.ts to form a matrix of grid cells that represent the entire map.
 *
 * Each individual grid cell can hold one room or hallway anchor (or nothing if its contents are deleted later in generation).
 *
 * Grid Cells are an important level of abstraction above the tile space, though they aren't used once dungeon generation has finished.
 */
export class GridCell {
    //Defines the enclosing rectangular room space for this grid cell on the dungeon map [start_x, end_x), [start_y, end_y)
    start_x = 0;
    start_y = 0;
    end_x = 0;
    end_y = 0;

    is_invalid = false;
    has_secondary_structure = false;
    is_room = false;
    is_connected = false;
    is_kecleon_shop = false;
    unk3 = false;
    is_monster_house = false;
    unk4 = false;
    is_maze_room = false;
    has_been_merged = false;
    is_merged = false;
    connected_to_top = false;
    connected_to_bottom = false;
    connected_to_left = false;
    connected_to_right = false;
    should_connect_to_top = false;
    should_connect_to_bottom = false;
    should_connect_to_left = false;
    should_connect_to_right = false;
    unk5 = false;
    flag_imperfect = false;
    flag_secondary_structure = false;
}

/**
 * A Tile is one individual square on the actual dungeon map.
 *
 * Most of its relevant properties are contained in TerrainFlags and SpawnFlags, which specify how the
 * tile operates and what it will look like.
 */
export class Tile {
    terrain_flags: TerrainFlags = new TerrainFlags();
    spawn_or_visibility_flags: SpawnFlags = new SpawnFlags(); // Technically context-dependent, but is always SpawnFlags for dungeon gen
    texture_id = 0;
    room_index = 0xff; // 0xFF = Not a room, 0xFE = hallway anchors (set to 0xFF later). Other values are room indexes

    //TODO: Investigate relevance of flags
    //walkable_neighbor_flags: boolean[];
}

/**
 * Floor Properties defines many of the key properties for dungeon generation, such as
 * the type of layout, base number of rooms, and floor connectivity.
 *
 * It's worth noting that not all settings affecting dungeon generation are contained here, as
 * various other properties in Dungeon can also impact how the floor will generate.
 */
export class FloorProperties {
    layout: FloorLayout = FloorLayout.LAYOUT_SMALL;
    room_density = 4;
    floor_connectivity = 15;
    enemy_density = 0;
    kecleon_shop_chance = 0; //Percentage chance 0-100%
    monster_house_chance = 0; //Percentage chance 0-100%
    maze_room_chance = 0; //Percentage chance 0-100%
    allow_dead_ends = false;
    secondary_structures_budget = 0; //Maximum number of secondary structures that can be generated

    room_flags: RoomFlags = new RoomFlags();

    item_density = 0;
    trap_density = 0;
    floor_number = 0;
    fixed_room_id = 0;
    num_extra_hallways = 0;
    buried_item_density = 0; //Density of buried items (in walls)
    secondary_terrain_density = 10; // Standalone lake passes; zero also suppresses rivers
    /** Weighted river-attempt counts; omitted callers use the BALANCE midgame profile. */
    secondary_terrain_river_attempts?: readonly number[];

    itemless_monster_house_chance = 0; //Chance that a monster house will be itemless
    /**
     * PMD Online: the most traps a Monster House lays among its items
     * (`BALANCE.floorHazardsByDL`'s `houseTrapMax`, generator 21). Each pick
     * still spends its item-or-trap draw; a trap pick past the cap lays
     * nothing. Omitted, the house lays as Explorers of Sky does (no cap).
     */
    monster_house_trap_max?: number;
    hidden_stairs_type: HiddenStairsType = HiddenStairsType.HIDDEN_STAIRS_NONE;
    hidden_stairs_spawn_chance = 0;
}

/**
 * NA: 0237CFBC
 * Floor Generation Status holds many of the runtime values for dungeon generation
 *
 * Generally, most of these values are copied from other existing data, but some like has_monster_house
 * do record information as generation progresses.
 */
export class FloorGenerationStatus {
    second_spawn = false; // 0x0
    has_monster_house = false; // 0x1: This floor has a monster house
    stairs_room_index = 0; // 0x2: The index of the room containing the stairs
    has_kecleon_shop = false; // 0x3: This floor has a Kecleon Shop
    has_chasms_as_secondary_terrain = false; // 0x4: Secondary Terrain Type is SECONDARY_TERRAIN_CHASM
    is_invalid = false; // 0x5: Set when floor generation fails (except that it's never actually set..?)
    floor_size: FloorSize = FloorSize.FLOOR_SIZE_LARGE; // 0x6
    has_maze = false; // 0x7: This floor has a maze room
    no_enemy_spawn = false; // 0x8: No enemies should spawn on this floor
    kecleon_shop_chance = 100; // 0xC
    monster_house_chance = 0; // 0x10
    num_rooms = 0; // 0x14: Number of rooms this floor should have
    secondary_structures_budget = 0; // 0x18

    //Location of the hidden stairs, -1 indicates no Hidden Stairs
    hidden_stairs_spawn_x = 0; // 0x1C
    hidden_stairs_spawn_y = 0; // 0x1E

    //Location of the middle of the kecleon shop, if applicable
    kecleon_shop_middle_x = 0; // 0x20
    kecleon_shop_middle_y = 0; // 0x22

    num_tiles_reachable_from_stairs = 0; // 0x24 Number of tiles reachable from the stairs assuming normal mobility
    layout: FloorLayout = FloorLayout.LAYOUT_LARGE; // 0x28
    hidden_stairs_type: HiddenStairsType = HiddenStairsType.HIDDEN_STAIRS_NONE; // 0x2C

    // The limits of the Kecleon Shop, if applicable
    kecleon_shop_min_x = 0; // 0x30
    kecleon_shop_min_y = 0; // 0x34
    kecleon_shop_max_x = 0; // 0x38
    kecleon_shop_max_y = 0; // 0x3C
}

/**
 * Dungeon Generation Info provides additional information about dungeon generation
 * at runtime.
 */
export class DungeonGenerationInfo {
    force_create_monster_house = false; // 0x0
    monster_house_room = -1; // 0x5
    hidden_stairs_type: HiddenStairsType = HiddenStairsType.HIDDEN_STAIRS_NONE; // 0x8
    fixed_room_id = 0; // 0x16
    floor_generation_attempts = 0; //0x1A
    player_spawn_x = -1; // 0x8C1C
    player_spawn_y = -1;
    stairs_spawn_x = -1; // 0x8C20
    stairs_spawn_y = -1;
    hidden_stairs_spawn_x = -1; // 0x8C24
    hidden_stairs_spawn_y = -1;
}

/**
 * NA: 02353538
 * Dungeon - Essentially the master class for just about all properties.
 *
 * Holds various key data, as well as the dungeon map: list_tiles
 */
export class Dungeon {
    id = 1; // 0x748: Current Dungeon ID
    floor = 1; // 0x749: Current floor number
    rescue_floor = 1; // 0x751
    nonstory_flag = true; // 0x75C
    mission_destination: MissionDestinationInfo = new MissionDestinationInfo(); //0x760
    dungeon_objective: DungeonObjectiveType = DungeonObjectiveType.OBJECTIVE_NORMAL; // 0x798
    kecleon_shop_min_x = 0; // 0xCD14
    kecleon_shop_min_y = 0; // 0xCD18
    kecleon_shop_max_x = 0; // 0xCD1C
    kecleon_shop_max_y = 0; // 0xCD20
    num_items = 0; // 0x12AFA This number is generated, not a property
    guaranteed_item_id = 0; // 0x2C9E8
    n_floors_plus_one = 4; // 0x2CAF4: One more than the maximum number of floors in the current dungeon

    //field_0x12aa4: boolean = false;
    //field_0x3fc2: boolean = false;

    list_tiles: Tile[][] = []; //This is the dungeon map
    fixed_room_tiles: Tile[][] = [];
    active_traps: number[] = new Array(64);
}
