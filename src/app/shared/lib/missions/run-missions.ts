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

/** One objective in the authoritative co-op run plan. */
export interface DungeonMissionPlanEntry {
    mission: Mission;
    /** Transport identities whose accepted ledgers own this objective. */
    ownerPeerIds: string[];
}

/**
 * The complete mission contract agreed before a party enters a dungeon.
 * It travels with the run seed and is retained for late join/reconnect.
 */
export interface DungeonMissionPlan {
    dungeonId: string;
    entries: DungeonMissionPlanEntry[];
}

export interface DungeonMissionOffer {
    peerId: string;
    missions: readonly Mission[];
}

/**
 * The one story contract selected for a shared expedition, if any.
 *
 * The selected id is part of a blocking cutscene's script identity: two
 * owners may carry different story saves, but the physical mission scene is
 * the one the starter put in this authoritative plan. Credit still follows
 * each device's own accepted document (`runMissionsFromPlan`).
 */
export function selectedStoryMissionId(plan: DungeonMissionPlan | null): string | null {
    return plan?.entries.find(entry => entry.mission.kind === 'story')?.mission.id ?? null;
}

/** Objective entity models this first co-op slice can stage identically. */
export function isCoopCompatibleMission(mission: Mission): boolean {
    return (
        mission.type === 'rescue' ||
        mission.type === 'deliver-item' ||
        mission.type === 'defeat-outlaw'
    );
}

/** Distinct story objectives cannot both advance in one expedition. */
export function conflictingStoryMissions(offers: readonly DungeonMissionOffer[]): Mission[] {
    const byId = new Map<string, Mission>();
    for (const offer of offers) {
        for (const mission of offer.missions) {
            if (mission.kind === 'story' && isCoopCompatibleMission(mission)) {
                byId.set(mission.id, mission);
            }
        }
    }
    return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Union every member's accepted missions for this dungeon. Equal mission ids
 * become one physical objective with several owners, so a daily accepted by
 * two players does not spawn two clients and pays both ledgers exactly once.
 *
 * When story missions conflict the caller must pass the accessible choice's
 * selected mission id. Other story saves are omitted rather than silently
 * progressed; ordinary jobs remain compatible and stay in the plan.
 */
export function buildDungeonMissionPlan(
    dungeonId: string,
    offers: readonly DungeonMissionOffer[],
    selectedStoryMissionId?: string,
): DungeonMissionPlan {
    const entries = new Map<string, DungeonMissionPlanEntry>();
    const orderedOffers = [...offers].sort((a, b) => a.peerId.localeCompare(b.peerId));
    for (const offer of orderedOffers) {
        for (const mission of offer.missions) {
            if (mission.dungeonId !== dungeonId) continue;
            if (!isCoopCompatibleMission(mission)) continue;
            if (
                mission.kind === 'story' &&
                selectedStoryMissionId !== undefined &&
                mission.id !== selectedStoryMissionId
            ) {
                continue;
            }
            const existing = entries.get(mission.id);
            if (existing) {
                // A mission id names one contract. A modified peer cannot use
                // the same id to replace the objective another owner accepted.
                if (JSON.stringify(existing.mission) !== JSON.stringify(mission)) continue;
                if (!existing.ownerPeerIds.includes(offer.peerId)) {
                    existing.ownerPeerIds.push(offer.peerId);
                    existing.ownerPeerIds.sort();
                }
            } else {
                entries.set(mission.id, { mission, ownerPeerIds: [offer.peerId] });
            }
        }
    }
    return {
        dungeonId,
        entries: [...entries.values()].sort((a, b) => {
            const floor = a.mission.targetFloor - b.mission.targetFloor;
            return floor || a.mission.id.localeCompare(b.mission.id);
        }),
    };
}

/** Pair a shared plan with only the accepted docs this peer truly owns. */
export function runMissionsFromPlan<D extends { id: string; status: string }>(
    plan: DungeonMissionPlan,
    accepted: readonly D[],
    dungeonId: string,
): RunMission<D>[] {
    if (plan.dungeonId !== dungeonId) return [];
    return plan.entries.map(({ mission }) => ({
        // The local accepted ledger is stronger proof of ownership than a
        // transport id: Trystero assigns a new id after reconnect. This also
        // means a plan can never grant credit for a job absent from our save.
        doc: accepted.find(doc => doc.id === mission.id && doc.status === 'accepted') ?? null,
        mission,
    }));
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
