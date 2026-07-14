import type { Direction8 } from '../dungeon-player/pmd-animation-driver';
import type {
    DungeonEntity,
    EntityAction,
    EntityStats,
    EntityStatus,
    GridPosition,
} from './entity-types';
import { createEntityStats } from './entity-stats-factory';

/**
 * Sprite-less grid marker mirroring a remote teammate (doc 10 §2): it makes
 * peers *exist* in the local simulation — enemy AI can see, chase, and swing
 * at them, and local pathing treats their tile as occupied — while the
 * translucent ghost sprite stays the only visual. Real damage and faints
 * resolve on the owning client (the engine skips remote peers everywhere it
 * would grant XP, take a turn, or remove on hp<=0); local hits against the
 * mirror are cosmetic and presence re-clamps its HP every tick.
 */
export class RemotePeerEntity implements DungeonEntity {
    readonly isRemotePeer = true;
    readonly isPlayer = false;
    readonly isAlly = true;
    readonly pokemonId = '0000';
    readonly id: string;
    direction: Direction8 = 'down';
    stats: EntityStats;
    moves: string[] = [];
    /** Owner-reported statuses (presence `st`) — host combat reads these. */
    statuses: EntityStatus[] = [];

    constructor(
        readonly peerId: string,
        readonly speciesName: string,
        level: number,
        public position: GridPosition,
    ) {
        this.id = `peer-${peerId}`;
        this.stats = createEntityStats(speciesName, Math.max(1, level));
    }

    async waitForAction(): Promise<EntityAction> {
        return { type: 'wait' };
    }

    async executeAction(): Promise<void> {
        /* the ghost sprite renders the peer; the mirror never animates */
    }

    destroy(): void {
        /* no sprite resources */
    }
}