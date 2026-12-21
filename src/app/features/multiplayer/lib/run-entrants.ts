import { BALANCE } from '../../../shared/config/balance.config';
import type { PresenceLocation } from '../../../shared/config/scene-registry';

/**
 * Who is in THIS run, as opposed to who is in the party (doc 50 §7a.5).
 *
 * A member standing anywhere in town but the square is asked Follow / Stay
 * when the party sets off, so "the party" and "the run" are two different
 * sets, and the dungeon's shared numbers are about the run: the boss's HP
 * scales with the bodies it faces, the raid legendary goes to someone who
 * cleared the raid, and a spawn rank is a tile somebody will stand on.
 *
 * The set every client agrees on is PRESENCE IN A DUNGEON, on any floor —
 * the reading the boss cutscene barrier already takes for its participants.
 * A stayer's presence says the square or a district for every client alike;
 * an entrant's says `dungeon` from their first floor to their last, which is
 * what makes it stable across the staggered arrivals the old comments at
 * these sites were worried about. `peersOnFloor` is NOT it (a member still
 * on the stairs above is an entrant), and neither is floor sync's round
 * roster: that is re-seeded every floor, and its sweep drops a member one
 * floor behind as readily as one who stayed home — and only after ~12 s,
 * long after a boss has been spawned with a max HP that cannot change.
 *
 * Missing `location` reads as the dungeon, as it does in the floor sweep
 * (`presenceSweepVerdict`): an older peer counts, which is today's answer.
 */

/** The slice of a presence record this file reads. */
export interface EntrantPresence {
    peerId: string;
    location?: PresenceLocation;
}

/** Does this presence record put its member in a dungeon? */
export function inDungeon(peer: { location?: PresenceLocation }): boolean {
    return (peer.location ?? 'dungeon') === 'dungeon';
}

/** The peers in the run with us — everyone but the members still in town. */
export function entrantPeers<T extends EntrantPresence>(peers: readonly T[]): T[] {
    return peers.filter(inDungeon);
}

/**
 * The run's entrants, self included, sorted by peer id — the order spawn
 * ranks and arena slots are handed out in (`mp-spawn.ts`).
 */
export function runEntrants(selfId: string, peers: readonly EntrantPresence[]): string[] {
    return [selfId, ...entrantPeers(peers).map(peer => peer.peerId)].sort();
}

/**
 * Who takes a spawn rank on the floor being built.
 *
 * The OPENING floor of a run the party is setting off on counts the whole
 * party, because nobody can know yet who is coming: the starter builds it
 * while members in the square are still loading and members elsewhere are
 * still reading Follow / Stay, and presence says "town" for all of them. The
 * round roster is seeded from these ranks, and a follower left out of it is
 * the join race floor sync seeds against (a fast client ticking the world
 * before a slow one has the floor). A stayer's reserved tile simply stays
 * empty, and the floor sweep drops them from the roster. From the next floor
 * on, whoever is still in town has stayed, and only entrants rank.
 */
export function spawnRankIds(
    selfId: string,
    peers: readonly EntrantPresence[],
    openingFloor: boolean,
): string[] {
    if (!openingFloor) return runEntrants(selfId, peers);
    return [selfId, ...peers.map(peer => peer.peerId)].sort();
}

/**
 * The crowd a boss faces beyond the leader, the `extraMembers` of
 * `bossHpMultiplier`: the allies fielded on this screen plus the run's other
 * entrants. It is one count for both kinds of body, so a solo leader with
 * two partners (`MAX_PARTY_SLOT`, owner 2026-12-19) meets the same wall as a
 * party of three players, each bringing only their leader (doc 10 §1).
 * `peers` is null off a party session. Never a member who stayed in town,
 * and never `peersOnFloor`, which is racy at staggered arrivals and would
 * give each client a different boss max HP (`run-entrants.ts`' header).
 */
export function bossCrowd(fieldedAllies: number, peers: readonly EntrantPresence[] | null): number {
    return fieldedAllies + (peers ? entrantPeers(peers).length : 0);
}

/**
 * A boss's max-HP multiplier for the crowd it faces: `extraMembers` is every
 * body beyond the leader — fielded allies plus the run's other entrants.
 * Swarm gimmicks (Bidoof/Meltan ×4) rely on numbers, not stat walls. Raid
 * bosses use their own, much steeper curve: the per-member term is what makes
 * a full party fight a BIGGER boss rather than melting the solo one N times
 * faster.
 */
export function bossHpMultiplier(options: {
    extraMembers: number;
    isSwarm: boolean;
    isRaid: boolean;
    /** The registry dungeon of a main-quest boss: an opening boss's EoS scale (`BALANCE.openingBossHpScale`). */
    dungeonId?: string;
}): number {
    if (options.isSwarm) return 1;
    if (options.isRaid) return BALANCE.raidBossHpMultiplier + BALANCE.raidBossHpPerExtraMember * options.extraMembers;
    const scale = options.dungeonId
        ? ((BALANCE.openingBossHpScale as Readonly<Record<string, number>>)[options.dungeonId] ?? 1)
        : 1;
    return (BALANCE.bossHpMultiplier + BALANCE.bossHpPerExtraMember * options.extraMembers) * scale;
}

/** A boss body's max HP under that multiplier (boss-floor.ts builds every boss with it). */
export function scaledBossMaxHp(maxHp: number, hpScale: number): number {
    return Math.round(maxHp * hpScale);
}
