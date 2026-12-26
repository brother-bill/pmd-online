import type { GridPos } from './protocol';

/** One item a resolved strike left on the floor (`HostStrikeOutcome.drops`). */
export interface HostStrikeDrop {
    /** The tile it landed on, on the host's board. */
    at: GridPos;
    itemKey: string;
    count: number;
    /** The player who takes it as it lands (Thief's), as a thrown item's catcher does. */
    catcher?: string;
    /** It came out of a player's hands or bag, so it is not the floor's to make. */
    goods?: true;
}
