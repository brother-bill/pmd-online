import type {
    PmdPitPartyMember,
    PmdRosterEntry,
    PmdRunPartyMember,
} from '../../../core/services/database/database.service';
import { plainMoves } from '../../../shared/lib/pokemon-data';
import { ownFormeVitals } from './turn-system/entity-stats-factory';
import type { PartyCarry } from './turn-system/leader-switch';

/**
 * An ally still on the run with no body on this floor: no tile was left for
 * it, or its sprite would not load (player report 2026-12-24, "disappeared
 * between floors with no explanation"). The next floor's carry is read off
 * the bodies on the board, so without this record the ally was gone for the
 * rest of the run. The scene keeps one per ally (`DungeonScene.holdBack`),
 * tries it again on every later build, and drops it once the body stands.
 */
export interface HeldBackAlly {
    /** What the log calls it. */
    name: string;
    /** Its roster entry (a partner); absent for an escort client or a story guest. */
    entry?: PmdRosterEntry;
    /** What it left the last floor with; absent when it never stood on one this run. */
    carry?: PartyCarry;
    /**
     * It is walking in now: this floor is still loading its sprite. The team
     * walks in one at a time, and a floor torn down meanwhile is read off its
     * board, so whoever was still loading was gone from the run without a
     * word (player report 2026-12-26). Never said to have fallen behind.
     */
    arriving?: true;
}

/**
 * The carry a held-back ally waits with. Never its `board` (a leader
 * switch's tile, statuses and stages): that is a place on the floor being
 * left, and the ally walks in on another.
 */
export function waitingCarry(carry: PartyCarry | undefined): PartyCarry | undefined {
    if (!carry) return undefined;
    const { board: _board, ...waiting } = carry;
    return waiting;
}

/** Its vitals in a parked run, or null when the resume should bring it back fresh. */
export function heldBackVitals(ally: HeldBackAlly): PmdRunPartyMember | null {
    if (!ally.entry || !ally.carry) return null;
    const { stats, formeSpecies, megaForme, pp } = ally.carry;
    return { rosterId: ally.entry.id, ...ownFormeVitals({ speciesName: ally.entry.species, formeSpecies, megaForme, stats }), pp: [...(pp ?? [])] };
}

/**
 * Its copy in a parked Pit or seeded run. Those resume with the parked
 * members and no others, so one left out here would never come back.
 */
export function heldBackCopy(ally: HeldBackAlly): PmdPitPartyMember | null {
    const { entry, carry } = ally;
    if (!entry) return null;
    const moveLinks = carry?.moveLinks ?? entry.moveLinks;
    return {
        rosterId: entry.id,
        species: entry.species,
        dexNo: entry.dexNo,
        level: carry?.stats.level ?? entry.level,
        xp: carry?.stats.xp ?? entry.xp,
        moves: plainMoves(entry.species, carry?.moves ?? entry.moves),
        ...(moveLinks ? { moveLinks: [...moveLinks] } : {}),
        heldItem: (carry?.held ? carry.held.item : entry.heldItem) ?? null,
    };
}
