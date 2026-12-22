import { MissionSchema, missionVariantOf, type Mission } from '@singularity/pmd-contracts';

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
    /** Plan owners; absent on the mixed-build starter-list bridge. */
    ownerPeerIds?: string[];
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

/** Objective entity models this first co-op slice can stage identically. */
export function isCoopCompatibleMission(mission: Mission): boolean {
    return (
        mission.type === 'rescue' ||
        mission.type === 'deliver-item' ||
        mission.type === 'defeat-outlaw' ||
        mission.type === 'find-item' ||
        mission.type === 'escort'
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
                if (!sameMissionContract(existing.mission, mission)) continue;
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

/** Schema parsing canonicalizes property order, including nested rewards.
 * Network parsing and RxDB serialization need not preserve insertion order. */
function sameMissionContract(left: unknown, right: unknown): boolean {
    const a = MissionSchema.safeParse(left);
    const b = MissionSchema.safeParse(right);
    return a.success && b.success && JSON.stringify(a.data) === JSON.stringify(b.data);
}

/** Pair a shared plan with only the accepted docs this peer truly owns. */
export function runMissionsFromPlan<
    D extends { id: string; status: string; missionJson: Record<string, unknown> },
>(
    plan: DungeonMissionPlan,
    accepted: readonly D[],
    dungeonId: string,
): RunMission<D>[] {
    if (plan.dungeonId !== dungeonId) return [];
    return plan.entries.map(({ mission, ownerPeerIds }) => ({
        // The local accepted ledger is stronger proof of ownership than a
        // transport id: Trystero assigns a new id after reconnect. This also
        // means a plan can never grant credit for a job absent from our save.
        doc:
            accepted.find(
                doc =>
                    doc.id === mission.id &&
                    doc.status === 'accepted' &&
                    sameMissionContract(doc.missionJson, mission),
            ) ?? null,
        mission,
        ownerPeerIds: [...ownerPeerIds],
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
 * A negotiated plan may stage the item on every peer because its pickup is an
 * owner-routed objective claim: the physical copy is removed from a helper
 * and transferred to one plan owner, while ledger credit still requires this
 * device's accepted doc. The mixed-build starter-list bridge has no owner
 * routing, so it retains the original local-owner-only MP-1 gate.
 */
export function mayStageMissionItem(entry: RunMission): boolean {
    return (
        entry.mission.type === 'find-item' &&
        !!entry.mission.target &&
        (entry.doc != null || (entry.ownerPeerIds?.length ?? 0) > 0)
    );
}

/** Where a deliver job's item was left when the run set out without it. */
export type DeliveryLeftAt = 'bag' | 'storage';

/** One deliver job the run cannot finish with what it carried, and where its item is. */
export interface DeliveryLeftHome {
    mission: Mission;
    at: DeliveryLeftAt;
}

/** A saved row of the home bag or of Kangaskhan storage, as far as this reads it. */
export interface HomeItemRow {
    itemId: string;
    qty: number;
    lockedQty?: number;
}

/**
 * The deliver jobs on this run that cannot be finished with what was
 * carried in: nothing loose of the item in the run bag, and where the
 * player's own copy is instead. Read AFTER the home bag was carried in
 * (`carryBagIntoRun`), so `home.bag` is what the carry left behind.
 *
 * - `bag`: a copy is still in the home bag. The carry takes every stack it
 *   has room for, so a copy left there is one the run bag had no slot for
 *   (a bag over the rank's cap from a reward grant, or a resumed run whose
 *   parked stacks filled it). Checked FIRST: the player sees that copy in
 *   their bag, and telling them it is in storage was the owner's report of
 *   2026-12-03 ("it's in storage" with Blast Seeds in the bag AND storage).
 * - `storage`: none in the bag, some in Kangaskhan storage (usable or
 *   locked — both withdraw into the bag).
 *
 * Neither is a source the client can take from. The bag is what the team
 * carries (`carryBagIntoRun` MOVES it into the run, and the run-end loot
 * rules are written against that), so a client five floors down drawing on
 * the hub's bank would be the one item in the game that reaches a dungeon
 * without being carried there. What the player needs is to be told, which
 * is what this list is for.
 */
export function deliveryItemsLeftHome(
    missions: readonly Mission[],
    looseInBag: (itemKey: string) => number,
    home: { bag: readonly HomeItemRow[]; storage: readonly HomeItemRow[] },
): DeliveryLeftHome[] {
    const held = (rows: readonly HomeItemRow[]) =>
        new Set(rows.filter(row => row.qty + (row.lockedQty ?? 0) > 0).map(row => row.itemId));
    const inBag = held(home.bag);
    const inStorage = held(home.storage);
    const left: DeliveryLeftHome[] = [];
    for (const mission of missions) {
        if (mission.type !== 'deliver-item' || !mission.target) continue;
        if (looseInBag(mission.target) > 0) continue;
        if (inBag.has(mission.target)) left.push({ mission, at: 'bag' });
        else if (inStorage.has(mission.target)) left.push({ mission, at: 'storage' });
    }
    return left;
}

/**
 * Is this run objective settled, as far as the HUD tracker and the stairs
 * are concerned? Our own job is settled once its doc leaves `accepted`; a
 * teammate's once its ordered completion reached us; a find-item once the
 * item is in hand (it still has to be carried out, but not from THIS floor).
 * For a treasure hunt, `found` says only that there is nothing left to fetch
 * here: the tracker passes none, since its box counts once off the floor.
 */
export function isRunObjectiveDone<D extends { status: string }>(
    entry: RunMission<D>,
    sharedDone: ReadonlySet<string>,
    found: ReadonlySet<string>,
): boolean {
    if (found.has(entry.mission.id)) return true;
    return entry.doc ? entry.doc.status !== 'accepted' : sharedDone.has(entry.mission.id);
}

/**
 * The objectives this floor actually staged — a client standing on it, an
 * outlaw or a bodyguard job's attacker on it, a quest item lying on it — that are not done yet. These are
 * what taking the stairs would walk away from, so they are what the "leave
 * anyway?" prompt names.
 *
 * `stagedHere` is the floor build's own record, never `targetFloor`: an
 * objective whose tile could not be found, a detour room (which shares the
 * floor number of the floor it left) and a plain escort (who leaves WITH you)
 * stage nothing, and a floor that holds nothing to come back for must not
 * ask.
 */
export function unfinishedFloorObjectives<D extends { status: string }>(
    entries: readonly RunMission<D>[],
    stagedHere: ReadonlySet<string>,
    sharedDone: ReadonlySet<string>,
    found: ReadonlySet<string>,
): Mission[] {
    return entries
        .filter(
            entry =>
                stagedHere.has(entry.mission.id) &&
                (entry.mission.type !== 'escort' || missionVariantOf(entry.mission) === 'bodyguard') &&
                !isRunObjectiveDone(entry, sharedDone, found),
        )
        .map(entry => entry.mission);
}
