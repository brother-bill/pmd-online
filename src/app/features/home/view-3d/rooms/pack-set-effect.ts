import type { RoomAmbience } from '../../../../shared/config/room-effects.config';

/** What a finished set does to its room. The light stays the player's own choice. */
export interface PackSetEffect {
    readonly ambience?: RoomAmbience;
    /** Whoever of the team is in the room sleeps. */
    readonly sleep?: true;
}

/** What a finished set does to one room of a home. */
export interface RoomEffect extends PackSetEffect {
    readonly room: number;
}
