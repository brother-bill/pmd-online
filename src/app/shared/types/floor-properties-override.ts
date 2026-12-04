import type { FloorProperties } from '../lib/floor-generator/key_types';
import type { RoomFlags } from '../lib/floor-generator/minor_types';

/**
 * Floor settings laid over a dungeon level's profile
 * (`BALANCE.floorPropertyOverrides`): any field, and `room_flags` flag by
 * flag rather than as one object.
 *
 * Its own file, importing the generator's two leaf type files directly:
 * `balance.config.ts` reads it, and the generator's index reaches back into
 * `balance.config.ts`, so a path through the index would be an import cycle.
 */
export type FloorPropertiesOverride = Partial<Omit<FloorProperties, 'room_flags'>> & {
    readonly room_flags?: Partial<RoomFlags>;
};
