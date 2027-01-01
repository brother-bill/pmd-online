import type { WalkActorFrame, WalkKeyedActorFrame, WalkLeaderFrame } from './walk-frame';

/**
 * A body in a furnished room this frame (`walk-frame.ts`, shared with the
 * camp's `PlotFrame`). `x`/`y` are cell-space px; the point is the body's feet.
 */
export type Home3dActorFrame = WalkActorFrame;

/**
 * Who is in a furnished room RIGHT NOW (doc 58 §1.2), read by its renderer
 * (`Home3dScene`) once per animation frame.
 *
 *  - `leader`: our walker. `running` is the sprint, only while moving.
 *  - `ghosts`: the party-mates in THIS room, each in its town coat.
 *  - `residents`: who lives here, where they have wandered to.
 *  - `roomId`: the room's id.
 *
 * A body's `anim` (`WalkActorFrame`) is what it plays beyond its walk and
 * rest: Sleep on a bed.
 */
export interface Home3dRoomFrame {
    readonly roomId: string;
    readonly leader: WalkLeaderFrame;
    readonly ghosts: readonly WalkKeyedActorFrame[];
    readonly residents: readonly WalkKeyedActorFrame[];
}
