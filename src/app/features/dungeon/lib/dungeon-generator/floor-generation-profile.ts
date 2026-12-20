import { FloorLayout, HiddenStairsType } from '../../../../shared/lib/floor-generator/enums';
import type { FloorProperties } from '../../../../shared/lib/floor-generator/key_types';
import type { FloorPropertiesOverride } from '../../../../shared/types/floor-properties-override';
import {
    BALANCE,
    getFloorItemDensity,
    getFloorTrapDensity,
    getMonsterHouseChance,
    getMonsterHouseTrapMax,
    getSecondaryTerrainDensity,
    getSecondaryTerrainRiverAttempts,
} from '../../../../shared/config/balance.config';
import { buriedItemDensityFor, dungeonLevel } from '../../../../shared/config/dungeon-registry';
import type { DungeonDef } from '../../../../shared/config/dungeon-registry';

/** What a floor's profile reads from its dungeon: only how much it buries. */
export type FloorProfileDungeon = Pick<DungeonDef, 'buriedItemDensity'>;

/**
 * Floor footprint by dungeon level (doc 02): early dungeons use the small
 * grid (4×2-3 cells) with fewer rooms so first runs aren't a hike; the map
 * grows with DL. LAYOUT_SMALL/MEDIUM also clamp the usable floor size
 * inside the generator, so this shrinks the whole walkable area — not just
 * the room count.
 *
 * Only the part that changes with DL. `floorGenerationProfile` lays it over
 * the defaults, and that complete profile is what the generator runs on.
 *
 * `dungeon` sets how many items the floor buries in its walls
 * (`buriedItemDensityFor`: its own `buriedItemDensity`, else
 * `BALANCE.buriedItemDensity`). The density moves no layout: PIGO spends the
 * same draws on buried items whatever the count (one `RandRange`, a shuffle
 * of the wall list, one `RandInt`), and only flags wall tiles.
 */
export function floorGenerationProps(
    dl: number,
    dungeon?: FloorProfileDungeon | null,
): Partial<FloorProperties> {
    // Loot density ramps with DL on every layout — early dungeons used to
    // pour out the same 4–7 items per floor as the endgame (see
    // BALANCE.floorItemDensityByDL).
    const item_density = getFloorItemDensity(dl);
    // Lake density and river frequency both scale with dungeon level.
    const secondary_terrain_density = getSecondaryTerrainDensity(dl);
    const secondary_terrain_river_attempts = getSecondaryTerrainRiverAttempts(dl);
    const buried_item_density = buriedItemDensityFor(dungeon);
    // Traps and Monster Houses start at none in the first dungeons and reach
    // the old flat values by DL 15 (BALANCE.floorHazardsByDL).
    const trap_density = getFloorTrapDensity(dl);
    const monster_house_chance = getMonsterHouseChance(dl);
    // A house's own traps, capped by band (generator 21, player report 2026-12-19).
    const monster_house_trap_max = getMonsterHouseTrapMax(dl);
    const byDl = {
        item_density,
        buried_item_density,
        trap_density,
        monster_house_chance,
        monster_house_trap_max,
        secondary_terrain_density,
        secondary_terrain_river_attempts,
    };
    if (dl <= 5) {
        return {
            layout: FloorLayout.LAYOUT_SMALL,
            room_density: 4,
            floor_connectivity: 10,
            num_extra_hallways: 4,
            ...byDl,
        };
    }
    if (dl <= 14) {
        return {
            layout: FloorLayout.LAYOUT_MEDIUM,
            room_density: 5,
            num_extra_hallways: 6,
            ...byDl,
        };
    }
    // otherwise full-size LAYOUT_LARGE defaults
    return byDl;
}

/**
 * A dungeon's or mode's own settings (`BALANCE.floorPropertyOverrides`)
 * laid over a profile: the row's fields win, `room_flags` flag by flag.
 * No id, or an id with no row, leaves the profile as it is.
 */
function withOverride(floor: FloorProperties, profileId: string | undefined): FloorProperties {
    const override: FloorPropertiesOverride | undefined =
        profileId === undefined ? undefined : BALANCE.floorPropertyOverrides[profileId];
    if (!override) return floor;
    const { room_flags, ...fields } = override;
    return { ...floor, ...fields, room_flags: { ...floor.room_flags, ...room_flags } };
}

/**
 * The settings every floor starts from: dungeon-mystery's Explorers of Sky
 * fields as this game sets them. Trap density and the Monster House chance
 * here are the free-roam figures; a dungeon level replaces both
 * (`BALANCE.floorHazardsByDL`). A floor with no dungeon level (free roam,
 * the dev generator) runs on exactly these.
 */
function defaultFloorProperties(): FloorProperties {
    return {
        layout: FloorLayout.LAYOUT_LARGE,
        room_density: 6,
        item_density: 5,
        // Items hidden in walls (PIGO adds the spread). A registry run's
        // profile sets its dungeon's own figure (floorGenerationProps).
        buried_item_density: BALANCE.buriedItemDensity,
        enemy_density: 4,
        trap_density: 5,
        floor_connectivity: 15,
        num_extra_hallways: 10,
        kecleon_shop_chance: 20,
        monster_house_chance: 20,
        // The deepest band's cap, the band whose trap density (5) this is.
        monster_house_trap_max: BALANCE.floorHazardsByDL[BALANCE.floorHazardsByDL.length - 1].houseTrapMax,
        itemless_monster_house_chance: 0,
        maze_room_chance: 0,
        allow_dead_ends: false,
        secondary_structures_budget: 2,
        room_flags: {
            f_room_imperfections: true,
            // Rivers and lakes ON (doc 30 §1.3). The pass only converts
            // WALL tiles (`SetSecondaryTerrainOnWall`) and is reverted
            // on stairs / shop / Monster House tiles, so it can never
            // flood a room, a corridor or the way out — it opens
            // shortcuts through the rock for whoever can cross them.
            f_secondary_terrain_generation: true,
        },
        // An ordinary floor has no detour. The generator swaps in the
        // secret room on a floor whose seed rolled one (`floorHasHiddenStairs`).
        hidden_stairs_type: HiddenStairsType.HIDDEN_STAIRS_NONE,
        floor_number: 0,
        // 0 is "no fixed room": an ordinary floor. dungeon-mystery's
        // `GetFloorType` reads 1 to 0x6E as a fixed floor, and
        // `GenerateMonsterHouse` returns at once on a floor that is not
        // normal, so the 1 this carried until generator 18 built no
        // Monster House on any floor, whatever `monster_house_chance` said
        // (Discord 2026-12-11; `floor-generation-profile.spec.ts`).
        fixed_room_id: 0,
        // Free-roam/debug default: the mid-game full-size figure. A
        // registry run's profile overrides it per DL (floorGenerationProps).
        secondary_terrain_density: getSecondaryTerrainDensity(BALANCE.secondaryTerrainDefaultDL),
        secondary_terrain_river_attempts: getSecondaryTerrainRiverAttempts(
            BALANCE.secondaryTerrainDefaultDL,
        ),
        hidden_stairs_spawn_chance: 100,
    };
}

/** Everything that decides what a floor holds, for one dungeon level. */
export interface FloorGenerationProfile {
    /** The dungeon level it was built for; `undefined` is free roam. */
    readonly dl: number | undefined;
    /**
     * The `BALANCE.floorPropertyOverrides` row it carries, by floor profile
     * id (`DungeonRunService.floorProfileId`); `undefined` is the curve alone.
     */
    readonly profileId: string | undefined;
    /**
     * Every field the generator reads, exactly as `generateDungeonSync`
     * hands it to dungeon-mystery for an ordinary floor (no hidden stairs)
     * before a caller's own overrides (the tutorial's).
     */
    readonly floor: FloorProperties;
    /**
     * Share of floors whose seed rolls the hidden staircase
     * (`floorHasHiddenStairs`). Never the floor before a boss, never the
     * tutorial: the dungeon scene skips the roll there.
     */
    readonly hiddenStairsChance: number;
    /**
     * Share of floors whose seed rolls one extra Wonder Tile on top of the
     * trap pool's (`layBonusWonderTile`, `BALANCE.wonderTileFloorChance`).
     * Never on the tutorial, a boss floor, a dojo mat or a detour floor.
     */
    readonly bonusWonderTileChance: number;
}

/**
 * The complete effective floor settings for a dungeon level: the defaults,
 * that level's own values laid over them, and then the dungeon's or mode's
 * own row of `BALANCE.floorPropertyOverrides` (`profileId`) over both. The
 * generator runs on this object (`DungeonGenerator.generateDungeonSync`,
 * given `dungeonLevel` and `floorProfileId`), and the wiki prints it, so the
 * two cannot disagree.
 *
 * `dungeon` is read for one field, the buried-item density (the two Buried
 * Relics bury more), laid in with the level's values and so under the
 * override row; without it a level's profile buries the balance default,
 * which is what the wiki prints per band.
 *
 * A fresh object every call: the generator is handed it to keep.
 */
export function floorGenerationProfile(
    dl?: number,
    profileId?: string,
    dungeon?: FloorProfileDungeon | null,
): FloorGenerationProfile {
    const base = {
        ...defaultFloorProperties(),
        ...(dl === undefined ? {} : floorGenerationProps(dl, dungeon)),
    };
    return {
        dl,
        profileId,
        floor: withOverride(base, profileId),
        hiddenStairsChance: BALANCE.hiddenStairsChance,
        bonusWonderTileChance: BALANCE.wonderTileFloorChance,
    };
}

/**
 * Whether a registry dungeon's floors can hold a Monster House: the chance
 * its own floor profile hands the generator (`BALANCE.floorHazardsByDL`,
 * then the dungeon's `floorPropertyOverrides` row). The Set Out chip and the
 * wiki's "from <dungeon>" both read it, so neither can promise a house the
 * generator will not build (Discord 2026-12-11).
 */
export function buildsMonsterHouses(def: DungeonDef): boolean {
    return floorGenerationProfile(dungeonLevel(def.index), def.id, def).floor.monster_house_chance > 0;
}
