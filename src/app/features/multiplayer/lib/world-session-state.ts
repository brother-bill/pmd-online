import type { WorldRefuseReason } from '@singularity/pmd-contracts';
import type { WorldCloseReason } from './world-room';

/**
 * Where the world side of the session stands (doc 50 §7.1 `worldState`).
 *
 * `connecting` covers the first hello, a reconnect after `bye{restart}` and a
 * socket parked while away in a dungeon: the seat is being kept or regained,
 * and nothing about it is worth a toast. `refused` and `lost` are terminal
 * for that room and stay readable (the Zosma row says why) until the next
 * `joinWorld` or `leaveWorld`; `lost.reason` is `unavailable` when no room
 * could be opened at all.
 */
export type WorldSessionState =
    | { state: 'off' }
    /**
     * `restarting` (present only when true): the relay said it is restarting
     * (a 1012 close, or `bye{restart}`) and the room is retrying every 2 s
     * for up to 2 minutes; the Zosma row reads "Zosma is restarting…".
     */
    | { state: 'connecting'; restarting?: true }
    | { state: 'in' }
    | { state: 'refused'; reason: WorldRefuseReason }
    | {
          state: 'lost';
          reason: Exclude<WorldCloseReason, WorldRefuseReason | 'left' | 'declined'> | 'unavailable';
      };
