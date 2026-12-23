import type { SpriteVariant } from '../../../../shared/lib/sprites/sprite-variant';
import type { Direction8 } from '../../../../shared/types/grid';

/**
 * A furnished room with others in it: what its stage tells of whoever plays
 * here, and what it is told of the rest of the party. `RoomSyncService`
 * stands between this and the party. Free of three.js.
 */

/** Where someone is, in the room's own meters from its middle. */
export interface RoomPose {
    readonly x: number;
    readonly z: number;
    readonly dir: Direction8;
    readonly moving: boolean;
    /** The piece they sit or lie on, by its id. */
    readonly seat: string | null;
    readonly lying: boolean;
}

/** Someone else in the room. */
export interface RoomGuest extends RoomPose {
    readonly id: string;
    readonly name: string;
    readonly species: string;
    readonly variant: SpriteVariant;
}

export interface RoomShareHooks {
    /** Another room is on show, by its set's id. */
    room(id: string): void;
    /** A door, a drawer or a lamp was used here. */
    switched(key: string, on: boolean): void;
    /** A piece on show was turned here, to this many whole degrees. */
    turned(id: string, turn: number): void;
}

export interface SharedRoomStage {
    /** Tell these what is done here, from the room on show on; or nobody. */
    share(hooks: RoomShareHooks | null): void;
    pose(): RoomPose | null;
    /** Open and shut, light and put out what someone else did. Nothing the room does not have. */
    takeSwitches(states: ReadonlyMap<string, boolean>): void;
    /** Turn what someone else turned, where furniture is only looked at: never in a room being decorated. */
    takeTurns(turns: ReadonlyMap<string, number>): void;
    showGuests(guests: readonly RoomGuest[]): void;
}
