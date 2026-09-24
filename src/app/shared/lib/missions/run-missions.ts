import type { Mission } from '@singularity/pmd-contracts';

/**
 * Whose missions a party run is actually running (doc 05 §1 + doc 10 §2).
 *
 * In a party the STARTER's accepted missions become the run's shared list, so
 * every client stages identical objectives in identical order (the shared list
 * is canonical ORDER, which is what keeps the mission spawns' seeded-rng draws
 * aligned across the party). That list arrives over the wire, which makes each
 * entry exactly two different things at once:
 *
 * - a shared OBJECTIVE everyone can see and help with, and
 * - somebody's job, which only they may be paid for.
 *
 * `doc` is how the two are told apart: it is this device's own accepted
 * mission record, or `null` when the starter carried a job we never took. Doc
 * 19 §1 (MP-1) then decides what a `null` doc may do — see
 * `mayStageMissionItem`.
 *
 * Pure, so the trust rule can be tested without a Phaser scene.
 */
export interface RunMission<D = unknown> {
    /** OUR accepted-mission record, or null for a teammate's job. */
    doc: D | null;
    mission: Mission;
}

/**
 * Pair the starter's shared list with our own accepted docs, keeping only the
 * missions that target the dungeon we are entering.
 */
export function runMissionsFromShared<D extends { id: string; status: string }>(
    shared: readonly Mission[],
    accepted: readonly D[],
    dungeonId: string,
): RunMission<D>[] {
    return shared
        .filter(mission => mission.dungeonId === dungeonId)
        .map(mission => ({
            doc: accepted.find(doc => doc.id === mission.id && doc.status === 'accepted') ?? null,
            mission,
        }));
}

/** Save writes are the mission OWNER's job (doc 10 §2 owner authority). */
export function ownsRunMission(entries: readonly RunMission[], missionId: string): boolean {
    return entries.find(entry => entry.mission.id === missionId)?.doc != null;
}

/**
 * May this client place `entry`'s find-item target on the floor?
 *
 * **Only if we accepted the mission ourselves.** `runStart.missions` is a
 * peer's word about their own job board, and a `find-item` mission names the
 * item to place — so an ungated spawn is a peer choosing an arbitrary item key
 * and watching it travel floor → bag → `returnLootToBag` → RxDB → the server.
 * The reward path has always been gated (`ownsRunMission` is the rule behind
 * the scene's `ownsMission`); the SPAWN ran before that gate and did not
 * consult it, which is the MP-1 breach this closes.
 *
 * The mission is still shown in the job tracker and still completable for the
 * teammate who owns it — what a non-owner loses is a free copy of the item.
 */
export function mayStageMissionItem(entry: RunMission): boolean {
    return entry.mission.type === 'find-item' && !!entry.mission.target && entry.doc != null;
}

/**
 * The deliver jobs on this run that cannot be finished with what was
 * carried in: nothing loose of the item in the run bag, but some in
 * Kangaskhan storage (usable or locked — both withdraw into the bag).
 *
 * Storage is deliberately NOT a source the client can take from. The bag is
 * what the team carries (`carryBagIntoRun` MOVES it into the run, and the
 * run-end loot rules are written against that), so a client five floors
 * down drawing on the hub's bank would be the one item in the game that
 * reaches a dungeon without being carried there. What the player needs is
 * to be told, which is what this list is for.
 */
export function deliveryItemsLeftHome(
    missions: readonly Mission[],
    looseInBag: (itemKey: string) => number,
    storage: readonly { itemId: string; qty: number; lockedQty?: number }[],
): Mission[] {
    const stored = new Set(
        storage.filter(row => row.qty + (row.lockedQty ?? 0) > 0).map(row => row.itemId),
    );
    return missions.filter(
        mission =>
            mission.type === 'deliver-item' &&
            !!mission.target &&
            looseInBag(mission.target) <= 0 &&
            stored.has(mission.target),
    );
}
