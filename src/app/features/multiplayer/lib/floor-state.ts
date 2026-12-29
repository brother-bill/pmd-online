import type { FloorEvent, GridPos, PartyLeave, ReplicatedHit, SharedFloorWeather } from './protocol';
import { chebyshev } from '../../../shared/lib/grid/grid-util';
import { localItemKey } from './floor-item-wire';
import { isFloorsOwnDrop } from './party-goods';
import type { DojoMatchState } from './dojo-match';
import { initialMatchState } from './dojo-match';
import type { DojoRuleset } from './dojo-ruleset';
import { teamsForSeats } from './dojo-ruleset';
import type { PresenceLocation } from '../../../shared/config/scene-registry';
import { trapUseLimit } from '../../../shared/config/trap-rules';
import { advanceScene, type FloorSceneState } from './scene-sync';
import {
    felledByRegularOnly,
    MIXED_DAMAGE,
    noteRegularHit,
    type RegularOnlyMark,
} from '../../../shared/lib/xp-engine/regular-only-exp';

/**
 * Shared floor state — the part of the simulation every peer must agree on.
 * Applied exclusively through applyEvent (pure), so two peers replaying the
 * same event log land on byte-identical states (doc 11 sim test).
 */
export interface FloorPeerState {
    peerId: string;
    pos: GridPos;
    /** Room the peer currently occupies (0xFF = corridor). */
    roomIndex: number;
    /** Actions spent in the current round. */
    spent: number;
    /** Actions allowed per round (1, or 2 with doubled travel speed). */
    allowance: number;
}

/** A host-announced reinforcement spawn, replicated by every peer (doc 10 §2). */
export interface EnemyReinforcement {
    enemyId: string;
    species: string;
    level: number;
    at: GridPos;
    shiny?: boolean;
    /** The coat draw that made it shiny (`EnemyEntity.coatDraw`); absent for a plain one or from an older host. */
    coatDraw?: number;
}

/**
 * One item instance the floor has agreed on — the unit of SNATCH
 * arbitration (owner ruling 2026-09-21).
 *
 * `id` is what makes this an INSTANCE rather than a tile: a tile can hold a
 * succession of items (someone takes the Oran Berry, someone drops an Apple
 * on the same square, a thrown Rock rests there), and a claim names the one
 * it won. Without it a claim in flight when the tile was re-stocked would
 * retire the new stack instead of the old one, and the ledger would have no
 * way to tell two identical Oran Berries apart.
 *
 * Runtime ids are minted by the HOST from its ordered event seq. Deterministic
 * Kecleon stock uses `shop:x,y`, seeded identically before anybody can claim
 * it, so its ownership is authoritative without an extra round trip.
 */
export interface FloorItemInstance {
    id: string;
    itemKey: string;
    /** Stack size — a 5-rock pile must materialize as five elsewhere. */
    count: number;
    /** Peer who snatched it, or undefined while it is still free. */
    by?: string;
    /** Staged find-item objective, absent for ordinary floor loot. */
    missionId?: string;
    /** Accepted-plan owners eligible for objective credit. */
    ownerPeerIds?: string[];
    /** Owner carrying the sole physical copy after a helper pickup. */
    recipientPeerId?: string;
    /** Kecleon's price while this instance is still unpaid. */
    shopPrice?: number;
    /**
     * The species that left a Treasure Box (`floor-item-wire.ts`). Not in
     * `floorStateHash`: an older build drops it, and would hash otherwise.
     */
    boxFoe?: string;
    /**
     * The peer whose bag it left (`party-goods.ts`). Like the two below it
     * is out of `floorStateHash`, for `boxFoe`'s reason.
     */
    from?: string;
    /** The peer it was thrown to and caught by. */
    caughtBy?: string;
    /** The floor made it: what a beaten foe left. */
    spawned?: true;
}

export interface MissionFloorItem {
    at: GridPos;
    itemKey: string;
    missionId: string;
    ownerPeerIds: readonly string[];
}

/**
 * Durable evidence for one claimed find-item objective.
 *
 * This is deliberately keyed by mission rather than tile: the claimed tile
 * may immediately receive an ordinary drop, and the party may advance before
 * a disconnected owner rejoins with a new transport id.
 */
export interface MissionItemClaim {
    missionId: string;
    itemKey: string;
    count: number;
    claimantPeerId: string;
    ownerPeerIds: string[];
    recipientPeerId: string;
    /** The claimant is holding the copy until an accepted owner reconnects. */
    ownerPending?: boolean;
}

export interface ShopDebtEntry {
    at: GridPos;
    instanceId: string;
    itemKey: string;
    count: number;
    price: number;
}

/**
 * What the floor has agreed about one trap tile (doc 30 §1.2).
 *
 * Only tiles the floor has HAD to agree on appear in the ledger, exactly
 * like `FloorItemInstance`: trap identity is a pure function of the floor
 * salt and the tile (authority bucket 1 — `trapIdentityAt`), so an untouched
 * trap needs no entry. An entry is minted the first time one is revealed,
 * sprung or smashed, which also makes the ledger the exact answer a late
 * joiner needs on top of the floor it generated for itself.
 *
 * Presence in the ledger IS "revealed": every outcome that mints an entry
 * reveals the tile.
 */
export interface FloorTrapState {
    trapType: string;
    /**
     * Off the floor for good: smashed (Trap Buster), or SPENT, a trap with a
     * use limit having sprung for the last time (`uses`). An ordinary sprung
     * trap never sets this — it stays armed and fires again for the next
     * thing that steps on it (2026-09-22) — so this is the one flag that
     * empties a trap tile, and the one trap fact a teammate can physically
     * walk into.
     */
    gone?: boolean;
    /**
     * Times this trap has sprung, counted only for a trap with a use limit
     * (`trapUseLimit`: the Summon Trap, `BALANCE.trapSummonUses`, owner
     * 2026-12-02). Absent on every other trap, and on a ledger written
     * before the limit existed.
     *
     * The count is the FLOOR's. Each client's engine counts its own party's
     * springs as they happen; this is where they add up in the host's order,
     * and the reducer sets `gone` on the spring that reaches the limit, so
     * every peer takes the trap off its floor at the same event and a late
     * joiner inherits a spent trap as spent.
     */
    uses?: number;
}

/**
 * Live host-authoritative enemy state, by enemy id: WHO it is as well as
 * where it stands (doc 51 §3).
 *
 * The identity half is what lets a split roster be seen at all. Without it
 * two clients holding a different Pokémon under the same `enemy-7` hashed
 * identically, and a snapshot had nothing to hand the scene but a tile.
 */
export interface EnemyLiveState {
    pos: GridPos;
    dir: string;
    /** -1 until the host has broadcast an authoritative HP for this enemy. */
    hp: number;
    /**
     * The species it spawned as. '' while unknown, which only an entry an
     * `enemyActed`/`enemyHpSet` event minted for an id this client never
     * seeded can be — the same sentinel role `hp: -1` plays. The hash tells
     * that entry from the host's, and the snapshot that follows fills it.
     */
    species: string;
    /**
     * The level it SPAWNED at (0 while unknown). Deliberately not live: a
     * Joy Seed thrown at it changes the body's level on the thrower's screen
     * without any event, so the spawn level is the part every client agrees on.
     */
    level: number;
    shiny: boolean;
    /**
     * The coat draw that made it shiny (`EnemyEntity.coatDraw`), for a body
     * built from this roster. Left out of the hash: a host on an older build
     * names none, and the two are still the same floor.
     */
    coatDraw?: number;
}

/** One enemy's latest out-of-radius attack on players (`FloorSimState.rangedThreats`). */
export interface RangedThreat {
    /** The players it aimed at from beyond the danger radius, sorted. */
    peers: string[];
    /** The round the attack was made in. */
    round: number;
}

/**
 * Rounds a ranged threat holds after the round of its shot: the shot is
 * fired in the enemy phase that opens round R, and the enemy's next one
 * opens R + 1, so a threat must still stand through R + 1 or a teammate's
 * action could close that round before the enemy has fired again.
 */
export const RANGED_THREAT_ROUNDS = 1;

/** The coat draw an enemy carries, as a field to spread: none stays absent. */
function coatDrawOf(from: { coatDraw?: number }): { coatDraw?: number } {
    return from.coatDraw === undefined ? {} : { coatDraw: from.coatDraw };
}

/** Who an enemy is, before anything has told us (see `EnemyLiveState`). */
const UNKNOWN_ENEMY = { species: '', level: 0, shiny: false } as const;

/** The identity half of an entry, carried over as an event rewrites the rest. */
function enemyIdentity(
    prev: EnemyLiveState | undefined,
): Pick<EnemyLiveState, 'species' | 'level' | 'shiny' | 'coatDraw'> {
    return prev
        ? { species: prev.species, level: prev.level, shiny: prev.shiny, ...coatDrawOf(prev) }
        : { ...UNKNOWN_ENEMY };
}

/** Shared identity and live vitals for one mission escort. */
export interface EscortLiveState {
    escortId: string;
    missionId: string;
    species: string;
    level: number;
    pos: GridPos;
    dir: string;
    hp: number;
    maxHp: number;
    defeated?: boolean;
}

export interface FloorSimState {
    floor: number;
    /** Last applied event seq — gap detection triggers a resync request. */
    seq: number;
    hostId: string;
    /** Host-ordered, contiguous peer-to-host delivery watermarks. */
    intentSeen?: Record<string, number>;
    peers: Record<string, FloorPeerState>;
    /** Round lockstep (doc 10 §3): the current world round. */
    round: number;
    /**
     * Free (out-of-combat) steps taken since the round began. When nobody
     * is engaged, the world still ticks after roughly one step per player
     * so enemies wander and encounters can start. Missing on older
     * snapshots reads as 0.
     */
    freeMoves?: number;
    /**
     * Enemies attacking players from beyond `DANGER_RANGE_TILES` (Discord
     * #bugs 2026-12-10, epic #84): enemy id → the players its last such
     * attack aimed at, and the round it was made in. Sonic Boom reaches 10
     * tiles, twice the danger radius, so a sniped player was never in
     * danger: their teammate's every action closed a round on its own, and
     * the sniper fired once per player action instead of once per round.
     * A player on this list is in danger (`peersInDanger`) for the round of
     * the shot and the round after it, so the round waits for them; the
     * entry lapses at the round boundary after that unless the enemy fires
     * again. Written only by the ordered `enemyActed`, so every client holds
     * the same list. Absent is none.
     */
    rangedThreats?: Record<string, RangedThreat>;
    /**
     * THE floor-item ledger (owner ruling 2026-09-21 — "I think snatching
     * should be the way it works"). Tile key "x,y" → the instance that
     * currently owns that square, claimed or not.
     *
     * The host owns it and every pickup on the floor is a claim against it,
     * the host's own walk-overs included — that symmetry is the whole fix:
     * before this, only a PEER's pickup was arbitrated, so the host could
     * take an item peers kept, and a peer could take one the host was then
     * told had been snatched.
     *
     * Ordinary seeded loot appears only after a claim; deterministic shop
     * stock appears from floor start because its price is the authority for
     * debt. Runtime drops appear immediately. Together those entries are the
     * exact answer a late joiner needs on top of its seeded floor.
     */
    items: Record<string, FloorItemInstance>;
    /**
     * Drops this floor has made by itself and been believed (`party-goods.ts`,
     * `isFloorsOwnDrop`). Out of `floorStateHash`: an older build has none.
     */
    spawnedDrops?: number;
    /** Find-item claims survive tile replacement and carry into later floors. */
    missionItemClaims?: Record<string, MissionItemClaim>;
    /** Once true, every outstanding ware is theft and the shelf is free loot. */
    shopHostile?: boolean;
    /** Highest host-ordered checkout per peer; rejects delayed settlement. */
    shopTransactions?: Record<string, number>;
    /** Unpaid claims survive replacement of the item on their original tile. */
    shopDebts?: Record<string, ShopDebtEntry & { peerId: string }>;
    /** Mission ids the agreed run plan permits this floor to complete. */
    missionIds?: string[];
    /** Ordered completion ledger, retained by snapshots for late joiners. */
    completedMissions?: string[];
    /**
     * THE trap ledger (doc 30 §1.2), tile key "x,y" → what the floor agreed
     * about that trap. Missing on an older snapshot reads as "nobody has
     * touched a trap yet", which is exactly the behaviour before traps
     * travelled at all.
     */
    traps?: Record<string, FloorTrapState>;
    /**
     * Trap-report watermarks: peerId → the highest `reportId` from that peer
     * the floor has applied. Doc 39 §2.3's watermark, scoped to the one
     * intent kind that needs it today.
     *
     * It lives in SHARED state rather than on the host for doc 39 §2.6's
     * reason: a migrated host inherits the right dedupe table from its own
     * reduced state, with no handshake, and a `hostChanged` re-anchor that
     * truncates events regresses the watermark with them — so the sender
     * re-sends exactly the reports whose effects were lost and nothing else.
     * Pruned on `peerLeftFloor` so a peer that re-enters the same floor is
     * not muted by a watermark it can no longer reach (doc 39 §2.7).
     */
    trapReports?: Record<string, number>;
    /** Enemy lifecycle (doc 10 §2): first-kill arbitration, ordered by the host. */
    defeatedEnemies: string[];
    /**
     * Peers who are DOWN on this floor — host-ordered by `peerFainted`,
     * cleared by `peerRevived` (owner reports 2026-09-21).
     *
     * A defeated player leaves the board and leaves the round: their tile is
     * free for anyone to walk through (`peerAt` skips them, so the host stops
     * rejecting teammates' steps as 'occupied') and `engagedPeers` no longer
     * waits on an action they can never commit. They stay in `peers` — still
     * on the floor, still watching, still chatting, still revivable — which
     * is exactly the difference between leaving the ROUND and leaving the
     * SESSION. Missing on older snapshots reads as nobody down.
     */
    downed?: string[];
    /**
     * Peers parked on the STAIRS, waiting out the party's advance vote —
     * host-ordered by `peerAtStairs`, cleared by the same event's `false`
     * form (and by the floor rebuild, which starts a fresh state).
     *
     * They are done with this floor: `enterStairsWait` takes their body off
     * the combat grid so nothing can reach them, and every teammate drops
     * their mirror. This list is the SHARED half of that — without it the
     * round still waited for an action they had already stopped being able to
     * take, so the one teammate left fighting got a turn only when the host's
     * 60s AFK backstop fired, once per round (owner report 2026-09-22).
     *
     * A waiter therefore reserves no tile either (`peerAt` skips them), which
     * is what lets the SECOND player reach the stairs at all — the tile the
     * first one is standing on used to be an 'occupied' rejection, so they
     * could never join the vote they were being waited for.
     *
     * Missing on older snapshots reads as nobody waiting.
     */
    atStairs?: string[];
    /**
     * Highest stairs transition applied per peer. This is shared authority,
     * not transport bookkeeping: a migrated host and a cold joiner must both
     * reject a delayed transition that predates the current on/off state.
     */
    stairsTransitions?: Record<string, number>;
    /**
     * Peers with a move decision open on a Pit floor (doc 97 §5.3), in the
     * order they opened: Electivire's counter, or the question of which move
     * to forget. Host-ordered (`peerAtStairs.deciding`), so a joiner and a
     * new host get it with the floor. Absent is nobody.
     *
     * Not in the state hash, nor is `partyLeave`: a build from before them
     * keeps neither, and would pull a snapshot on every hash while one
     * stood. Both move only on ordered, gap-checked events, and a deciding
     * client says so again to a new host (`FloorSyncService`).
     */
    deciding?: string[];
    /** Those of `deciding` whose open choice is Kangaskhan's restock (doc 104 §6), so the wait's words fit. */
    restocking?: string[];
    /** The party's word on leaving this floor, once a vote here is over (`PartyLeave`). */
    partyLeave?: PartyLeave;
    reinforcements: EnemyReinforcement[];
    /** Enemy live sync (host-ordered) — snapshots carry it so late joiners
     *  and migrated hosts resume from replicated positions/HP. Missing on
     *  older peers' snapshots reads as empty. */
    enemies?: Record<string, EnemyLiveState>;
    /** Host-ordered escorts, kept out of `enemies` and danger calculations. */
    escorts?: Record<string, EscortLiveState>;
    /** Living escorts packed for the next floor before this one is torn down. */
    carriedEscorts?: Record<string, EscortLiveState>;
    /**
     * EXP participation, enemyId → peerIds (owner report 2026-09-21: "it
     * should be shared among party members … unless the player wasn't
     * involved in the combat at all").
     *
     * INVOLVED is the owner's own definition — "in range to trigger turn
     * based combat, even if the player didn't do anything" — which is
     * `DANGER_RANGE_TILES`, the same radius `peersInDanger` reads to decide
     * free-roam vs round-locked. Every peer moving, and every enemy step,
     * marks the pairs that are inside it; nothing ever leaves a set, so
     * walking away after the fight started still pays.
     *
     * While the enemy LIVES this ledger is advisory and client-local: enemy
     * spawns are seeded locally (`seedEnemies`), not through an event, so
     * two clients can start accumulating a tick apart. It is deliberately
     * NOT in `floorStateHash` for exactly that reason. At the kill the
     * HOST's copy is frozen into the `enemyDefeated` event and overwrites
     * every client's — that frozen roster is the authoritative one, and the
     * only one anybody is paid from.
     */
    enemyParticipants?: Record<string, string[]>;
    /**
     * Who landed each kill, enemyId → the peer the host credited it to
     * (`enemyDefeated.byPeerId`). A snapshot carries it, so a client whose
     * own knockout reaches it only that way still knows it was its own
     * (`ownDefeat`). Absent on an older host's snapshot: nobody is named.
     * Out of `floorStateHash`, like `enemyParticipants`: a build from before
     * it keeps none, and would pull a snapshot on every hash after a kill.
     */
    enemyDefeatedBy?: Record<string, string>;
    /**
     * The regular-only EXP ledger, enemyId → mark (`regular-only-exp.ts`,
     * owner 2026-12-07): the HP the latest REGULAR-ATTACK hit left the enemy
     * on while nothing else has hurt it, or `'mixed'` once a move landed on
     * it or anything else took HP off it. Kept by the reducer from the
     * host-ordered events on every client alike (`strikeResolved` names a
     * regular attack with `regular`; an `itemUsed` hit, a dropping
     * `enemyHpSet` and an enemy's hit on another enemy are mixed), so it is
     * in every snapshot and a migrated host carries on from it. At the kill
     * the host freezes its verdict onto `enemyDefeated.regularOnly`, and the
     * reducer writes that back here (0 for regular-only, `'mixed'` for
     * anything else, a missing field included), so everyone is paid off the
     * host's word. Out of `floorStateHash`, like `enemyParticipants`: the
     * part that pays rides the ordered event.
     */
    enemyRegularOnly?: Record<string, RegularOnlyMark>;
    /**
     * Sparring seats, peerId → teamId (doc 25 §4). PRESENT means this floor
     * is an arena; ABSENT means co-op, and every rule below then behaves
     * byte-for-byte as it did before sparring existed (there is a regression
     * spec pinning exactly that). Party peers with no entry are spectators:
     * they render, they never gate a round, they never fight.
     */
    teams?: Record<string, string>;
    /** The live sparring match. Only ever set alongside `teams`. */
    match?: DojoMatchState;
    /**
     * Who resolves a peer's strike on this floor (doc 55 §4.11). Every
     * co-op floor is stamped `'host'`, and never a spar. This build no
     * longer reads it: the floor host resolves every co-op strike, and the
     * legacy path an unstamped floor used to select (each attacker resolving
     * its own strikes and reporting the outcome) was deleted in #6466. It is
     * still stamped because the state hash covers it and builds from before
     * that deletion fall back to the legacy path on a floor without it.
     */
    combat?: 'host';
    /**
     * The party's story scene on this floor, as the floor host ordered it
     * (`scenePhase`, `scene-sync.ts`). ABSENT until a host orders one, which
     * is every floor without a scene and every floor an older host runs, so
     * `floorStateHash` mixes it only when present.
     */
    scene?: FloorSceneState;
    /**
     * Walls the party has broken on this floor (`wallBroken`), as tile keys
     * (`tileKey`), sorted and without repeats. The floor itself is seeded and
     * identical everywhere, so only the DIFFERENCE travels, the way the item
     * and trap ledgers work. ABSENT until the first wall breaks (and on an
     * older snapshot), which reads as none, so `floorStateHash` mixes it only
     * when present and every floor without a broken wall hashes the bytes it
     * always did. Snapshots carry it, so a late joiner and a migrated host
     * inherit it.
     */
    brokenWalls?: string[];
    /**
     * The floor's weather as the floor host last set it (`weatherSet`). The
     * host is the one screen that can resolve it: the weather abilities that
     * decide an arrival's sky belong to every team on the floor, and only the
     * host hears them all. ABSENT until the host has settled this floor's sky
     * (and on an older host's floor), so `floorStateHash` mixes it only when
     * present. Snapshots carry it, so a cold joiner and a resync take the sky
     * with the floor, and a migrated host goes on from it.
     */
    weather?: SharedFloorWeather;
}

export function initialFloorState(
    floor: number,
    hostId: string,
    missionIds: readonly string[] = [],
): FloorSimState {
    return {
        floor,
        seq: 0,
        hostId,
        intentSeen: {},
        peers: {},
        round: 0,
        freeMoves: 0,
        items: {},
        missionItemClaims: {},
        missionIds: [...new Set(missionIds)].sort(),
        completedMissions: [],
        traps: {},
        trapReports: {},
        defeatedEnemies: [],
        downed: [],
        atStairs: [],
        stairsTransitions: {},
        reinforcements: [],
        enemies: {},
        escorts: {},
        carriedEscorts: {},
        enemyParticipants: {},
    };
}

/** Register the deterministic mission escorts present on this floor. */
export function seedEscorts(
    state: FloorSimState,
    entries: readonly EscortLiveState[],
): FloorSimState {
    if (entries.length === 0) return state;
    const escorts = { ...(state.escorts ?? {}) };
    for (const entry of entries) {
        if (!(state.missionIds ?? []).includes(entry.missionId)) continue;
        if (entry.escortId !== `escort-${entry.missionId}`) continue;
        escorts[entry.escortId] = {
            ...entry,
            pos: { ...entry.pos },
            hp: Math.max(0, Math.min(entry.maxHp, entry.hp)),
        };
    }
    return { ...state, escorts };
}

/** Seed the owner-routed quest items every client placed from the run plan. */
export function seedMissionFloorItems(
    state: FloorSimState,
    entries: readonly MissionFloorItem[],
): FloorSimState {
    if (entries.length === 0) return state;
    const items = { ...state.items };
    for (const entry of entries) {
        if (!(state.missionIds ?? []).includes(entry.missionId)) continue;
        const owners = [...new Set(entry.ownerPeerIds)].sort();
        if (owners.length === 0) continue;
        items[tileKey(entry.at)] = {
            id: `mission:${entry.missionId}`,
            itemKey: entry.itemKey,
            count: 1,
            missionId: entry.missionId,
            ownerPeerIds: owners,
        };
    }
    return { ...state, items };
}

/** Is this peer out of play on this floor (defeated, awaiting a revive)? */
export function isDowned(state: FloorSimState, peerId: string): boolean {
    return state.downed?.includes(peerId) ?? false;
}

/** Peers still standing — the roster every round rule is written against. */
export function livePeers(state: FloorSimState): FloorPeerState[] {
    return Object.values(state.peers).filter(p => !isDowned(state, p.peerId));
}

/** Is this peer parked on the stairs, waiting out the party's vote? */
export function isAtStairs(state: FloorSimState, peerId: string): boolean {
    return state.atStairs?.includes(peerId) ?? false;
}

/** Does this peer have a move decision open (doc 97 §5.1)? */
export function isDeciding(state: FloorSimState, peerId: string): boolean {
    return state.deciding?.includes(peerId) ?? false;
}

/** Is that open decision Kangaskhan's restock (doc 104 §6)? */
export function isRestocking(state: FloorSimState, peerId: string): boolean {
    return isDeciding(state, peerId) && (state.restocking?.includes(peerId) ?? false);
}

/** Peers of this floor with a move decision open: whoever the party waits for. */
export function decidingPeers(state: FloorSimState): string[] {
    return (state.deciding ?? []).filter(peerId => state.peers[peerId] !== undefined);
}

/** `state` with this peer's decision open (a move, or a `restock`) or closed; no key at all when nobody has one. */
function withDeciding(state: FloorSimState, peerId: string, open: boolean, restock: boolean): FloorSimState {
    const next = { ...state };
    for (const [key, on] of [['deciding', open], ['restocking', open && restock]] as const) {
        const listed = state[key] ?? [];
        if (listed.includes(peerId) === on) continue;
        const peers = on ? [...listed, peerId] : listed.filter(id => id !== peerId);
        if (peers.length > 0) next[key] = peers;
        else delete next[key];
    }
    return next;
}

/** Highest host-ordered stairs transition observed for this peer. */
export function stairsTransitionWatermark(state: FloorSimState, peerId: string): number {
    return state.stairsTransitions?.[peerId] ?? 0;
}

/**
 * Peers who are actually PLAYING this floor — standing, and not parked on
 * the stairs. THE roster for anything that asks "who is on the board":
 * occupancy, the round gate, the free-roam tick quota.
 *
 * The two exclusions are the same fact said twice — a body that cannot act
 * cannot be waited on, and cannot hold a tile either. Both are shared,
 * host-ordered state (`peerFainted` / `peerAtStairs`) rather than each
 * client's own sample of presence, so every client leaves the round open
 * for exactly the same set of players.
 */
export function activePeers(state: FloorSimState): FloorPeerState[] {
    return livePeers(state).filter(p => !isAtStairs(state, p.peerId));
}

/**
 * Who is standing on this tile, if anyone. THE occupancy question for the
 * shared board — a downed player reserves nothing, so a teammate can walk
 * straight through where they fell instead of having the step rejected and
 * their sprite snapped back (owner report 2026-09-21). Neither does a
 * stairs-waiter, whose body is off every client's grid already: the tile
 * they stand on is the STAIRS, so refusing it is refusing the one square
 * their teammates have to reach to join the vote.
 */
export function peerAt(
    state: FloorSimState,
    at: GridPos,
    except?: string,
): FloorPeerState | undefined {
    return activePeers(state).find(
        p => p.peerId !== except && p.pos.x === at.x && p.pos.y === at.y,
    );
}

/**
 * Turn a fresh floor into a sparring arena (doc 25 §6). Applied locally on
 * floor build, NOT through an event — every seat already holds the same
 * `dojoStart` payload (seed, ruleset, seat order), exactly like the shared
 * run seed, so all clients derive identical teams with no round trip. Late
 * spectators pick the match up from a host snapshot instead.
 */
export function startSparringMatch(
    state: FloorSimState,
    ruleset: DojoRuleset,
    seats: readonly string[],
): FloorSimState {
    const seated = seats.filter(Boolean);
    return {
        ...state,
        teams: teamsForSeats(seated, ruleset.mode),
        match: initialMatchState(ruleset, seated, state.round),
    };
}

export function upsertPeer(
    state: FloorSimState,
    peerId: string,
    pos: GridPos,
    roomIndex?: number,
): FloorSimState {
    const prev = state.peers[peerId];
    return {
        ...state,
        peers: {
            ...state.peers,
            [peerId]: {
                peerId,
                pos,
                // Movers report their room (all clients share the same seeded
                // geometry) — 0xFF only until their first report lands
                roomIndex: roomIndex ?? prev?.roomIndex ?? 0xff,
                spent: prev?.spent ?? 0,
                allowance: prev?.allowance ?? 1,
            },
        },
    };
}

/**
 * Seed the live-enemy map from the deterministic floor spawn (doc 10 §2).
 * Every client computes the same spawn list from the shared run seed, so
 * this is applied locally on floor build — NOT via an event. It gives
 * snapshots/drift-reconciliation an authoritative position for enemies
 * that have never moved (the "Bounsweet on two different tiles" bug came
 * from exactly that gap: an enemy with no move events had no shared pos,
 * so a join-race divergence could never be repaired).
 *
 * Each client seeds its OWN roster, species included, so a client whose
 * spawn drew differently hashes differently from the host and is handed the
 * host's roster by the snapshot that follows (doc 51 §3) — which the scene
 * then applies to its bodies through `planEnemyRosterRepair`.
 */
export function seedEnemies(
    state: FloorSimState,
    entries: SeededEnemy[],
): FloorSimState {
    const enemies = { ...(state.enemies ?? {}) };
    for (const entry of entries) {
        if (state.defeatedEnemies.includes(entry.enemyId)) continue;
        const prev = enemies[entry.enemyId];
        // An already-replicated identity (snapshot) wins the seed too: a
        // re-seed after the host's roster was adopted must not write this
        // client's own draw back over it.
        const known = prev !== undefined && prev.species !== '';
        enemies[entry.enemyId] = {
            // An already-replicated position (snapshot/event) wins the seed
            pos: prev && prev.pos.x >= 0 ? prev.pos : { ...entry.pos },
            dir: prev?.dir ?? entry.dir,
            hp: prev?.hp ?? -1,
            species: known ? prev.species : entry.species,
            level: known ? prev.level : entry.level,
            shiny: known ? prev.shiny : entry.shiny,
            ...coatDrawOf(known ? prev : entry),
        };
    }
    return { ...state, enemies };
}

/** One opening-roster enemy as the scene seeds it (`seedEnemies`). */
export interface SeededEnemy {
    enemyId: string;
    pos: GridPos;
    dir: string;
    species: string;
    level: number;
    shiny: boolean;
    coatDraw?: number;
}

/**
 * Peers with an enemy inside combat range, from SHARED state only — every
 * client computes the same answer, so the HUD chip doubles as a visual
 * sync check (per user request 2026-07-14).
 */
export const DANGER_RANGE_TILES = 5;
export function peersInDanger(state: FloorSimState): Set<string> {
    const inDanger = new Set<string>();
    const enemies = Object.values(state.enemies ?? {}).filter(
        e => e.pos.x >= 0 && e.hp !== 0,
    );
    if (enemies.length === 0) return inDanger;
    // A player who is off the board is in no danger — nothing can target
    // them and they cannot act, so standing next to an enemy must not put
    // them back in the round's gate. True of a fallen body, and equally true
    // of somebody parked on the stairs: the stairs are often the tile the
    // fight is happening around, and their body is not on the grid to be
    // reached.
    for (const peer of activePeers(state)) {
        const near = enemies.some(
            e =>
                chebyshev(e.pos, peer.pos) <=
                DANGER_RANGE_TILES,
        );
        if (near) inDanger.add(peer.peerId);
    }
    // A player an enemy is shooting at from beyond the radius is in its
    // fight too (`rangedThreats`): the round waits for them, so the enemy
    // gets one turn per round rather than one per teammate's action.
    const threats = state.rangedThreats ?? {};
    const live = new Set(Object.keys(state.enemies ?? {}).filter(id => {
        const e = state.enemies![id];
        return e.pos.x >= 0 && e.hp !== 0;
    }));
    const active = new Set(activePeers(state).map(p => p.peerId));
    for (const [enemyId, threat] of Object.entries(threats)) {
        if (!live.has(enemyId)) continue;
        if (state.round - threat.round > RANGED_THREAT_ROUNDS) continue;
        for (const peerId of threat.peers) {
            if (active.has(peerId)) inDanger.add(peerId);
        }
    }
    return inDanger;
}

/**
 * `rangedThreats` after an enemy attack: the players `hits` aimed at who
 * stand beyond `DANGER_RANGE_TILES` of its tile `at`, stamped with this
 * round. A miss counts (it was still a shot), a hit on an enemy or an
 * escort does not, and an attack that reached no far player leaves the
 * enemy's earlier entry as it was.
 */
function noteRangedThreat(
    state: FloorSimState,
    enemyId: string,
    at: GridPos,
    hits: readonly ReplicatedHit[],
): FloorSimState {
    const far = new Set<string>();
    for (const hit of hits) {
        const peer = hit.targetPeerId === undefined ? undefined : state.peers[hit.targetPeerId];
        if (peer && chebyshev(at, peer.pos) > DANGER_RANGE_TILES) far.add(peer.peerId);
    }
    if (far.size === 0) return state;
    return {
        ...state,
        rangedThreats: {
            ...(state.rangedThreats ?? {}),
            [enemyId]: { peers: [...far].sort(), round: state.round },
        },
    };
}

/** `rangedThreats` without the entries that lapsed by `round`; undefined when none is left. */
function liveRangedThreats(
    threats: FloorSimState['rangedThreats'],
    round: number,
): FloorSimState['rangedThreats'] {
    if (threats === undefined) return undefined;
    const kept = Object.entries(threats).filter(([, t]) => round - t.round <= RANGED_THREAT_ROUNDS);
    return kept.length > 0 ? Object.fromEntries(kept) : undefined;
}

/** Who has been in this enemy's fight (frozen once it is defeated). */
export function participantsFor(state: FloorSimState, enemyId: string): string[] {
    return state.enemyParticipants?.[enemyId] ?? [];
}

/**
 * Was this kill landed by one of `peerIds`, and earned? The snapshot's word
 * for what the ordered `enemyDefeated` says: an empty roster is a trap, a
 * status or the weather, which nobody earned whoever reported it.
 */
export function ownDefeat(state: FloorSimState, enemyId: string, peerIds: readonly string[]): boolean {
    const by = state.enemyDefeatedBy?.[enemyId];
    return by !== undefined && peerIds.includes(by) && participantsFor(state, enemyId).includes(by);
}

/**
 * The roster a defeat pays, as the HOST sees it: everyone who was ever in
 * combat range of this enemy or supported its fight from afar
 * (`trackSupport`), plus whoever landed the kill. The killer is
 * unioned in unconditionally — a ranged finisher from outside the radius,
 * or a kill on an enemy whose live ledger this host never accumulated (a
 * mid-floor migration), still paid the one client that is certain to have
 * been in the fight.
 */
export function defeatRoster(
    state: FloorSimState,
    enemyId: string,
    killerId: string,
): string[] {
    const roster = participantsFor(state, enemyId);
    return roster.includes(killerId) ? [...roster] : [...roster, killerId];
}

/**
 * The regular-only ledger after `hits` land (`FloorSimState.enemyRegularOnly`).
 * `regular`: the hits are a REGULAR ATTACK's (`strikeResolved.regular`).
 * Read against the enemy HP in `state` from before the hits, so call it
 * before `applyHitsHp`. Returns the same record when nothing changed.
 *
 * A regular hit with damage notes its `hpAfter` (`noteRegularHit`, which
 * marks mixed when the enemy came in lower than the last mark allows); one
 * with no `hpAfter` cannot be checked and is mixed. Any other hit that
 * LANDED on an enemy (damage, a status, a stage) is mixed. Misses, and
 * hits on players and escorts, leave the ledger alone.
 */
export function regularOnlyAfterHits(
    state: FloorSimState,
    hits: readonly ReplicatedHit[],
    regular: boolean,
): Record<string, RegularOnlyMark> | undefined {
    let ledger = state.enemyRegularOnly;
    const set = (enemyId: string, mark: RegularOnlyMark) => {
        if (ledger?.[enemyId] === mark) return;
        ledger = { ...(ledger ?? {}), [enemyId]: mark };
    };
    for (const hit of hits) {
        const enemyId = hit.targetEnemyId;
        if (enemyId === undefined || hit.miss || state.defeatedEnemies.includes(enemyId)) continue;
        if (!regular) {
            if (hitLanded(hit)) set(enemyId, MIXED_DAMAGE);
            continue;
        }
        if (hit.damage <= 0) continue;
        if (hit.hpAfter === undefined) {
            set(enemyId, MIXED_DAMAGE);
            continue;
        }
        // The first regular hit checks against the shared HP: a body the
        // ledger has never heard of was hurt by nothing it was told of.
        const before = state.enemies?.[enemyId]?.hp;
        set(enemyId, noteRegularHit(ledger?.[enemyId], hit.damage, hit.hpAfter,
            before !== undefined && before >= 0 ? before : undefined));
    }
    return ledger;
}

/** Did a replicated hit land: damage, a status, or a stage that moved? */
function hitLanded(hit: ReplicatedHit): boolean {
    if (hit.miss) return false;
    if (hit.damage > 0) return true;
    if ((hit.status?.length ?? 0) > 0) return true;
    return Object.values(hit.boosts ?? {}).some(delta => delta !== 0);
}

/** `state` with the regular-only ledger after `hits` (`regularOnlyAfterHits`). */
function trackRegularOnly(
    state: FloorSimState,
    hits: readonly ReplicatedHit[],
    regular: boolean,
): FloorSimState {
    const ledger = regularOnlyAfterHits(state, hits, regular);
    return ledger === state.enemyRegularOnly ? state : { ...state, enemyRegularOnly: ledger };
}

/**
 * Was this enemy felled by regular attacks alone, by this ledger? Once its
 * `enemyDefeated` is applied, the host's frozen verdict.
 */
export function regularOnlyKill(
    ledger: Record<string, RegularOnlyMark> | undefined,
    enemyId: string,
): boolean {
    return felledByRegularOnly(ledger?.[enemyId]);
}

/**
 * Accumulate the EXP participation ledger for every (peer, enemy) pair now
 * inside `DANGER_RANGE_TILES`, narrowed to the one peer or the one enemy
 * that just moved. Downed peers are skipped for the same reason
 * `peersInDanger` skips them: a corpse is not in the fight. Someone who was
 * engaged BEFORE they fell keeps their place — the entry is already there
 * and nothing removes it (their own client still declines to pay a fainted
 * body; see TurnEngine.grantPartyExperience).
 *
 * Returns the same state object when nothing was added, so the reducer's
 * identity-equality no-op checks keep working.
 */
function trackParticipation(
    state: FloorSimState,
    scope: { peerId?: string; enemyId?: string },
): FloorSimState {
    const enemies = Object.entries(state.enemies ?? {}).filter(
        ([enemyId, enemy]) =>
            enemy.pos.x >= 0 &&
            enemy.hp !== 0 &&
            !state.defeatedEnemies.includes(enemyId) &&
            (scope.enemyId === undefined || enemyId === scope.enemyId),
    );
    if (enemies.length === 0) return state;
    const peers = livePeers(state).filter(
        p => scope.peerId === undefined || p.peerId === scope.peerId,
    );
    if (peers.length === 0) return state;

    let ledger = state.enemyParticipants;
    for (const [enemyId, enemy] of enemies) {
        for (const peer of peers) {
            if (chebyshev(enemy.pos, peer.pos) > DANGER_RANGE_TILES) continue;
            ledger = joinFight(ledger, enemyId, peer.peerId);
        }
    }
    if (ledger === state.enemyParticipants) return state;
    return { ...state, enemyParticipants: ledger };
}

/** `peerId` added to `enemyId`'s EXP roster; the same ledger when already in it. */
function joinFight(
    ledger: FloorSimState['enemyParticipants'],
    enemyId: string,
    peerId: string,
): FloorSimState['enemyParticipants'] {
    const prev = ledger?.[enemyId] ?? [];
    if (prev.includes(peerId)) return ledger;
    return { ...(ledger ?? {}), [enemyId]: [...prev, peerId] };
}

/** An enemy still standing whose fight can still be joined. */
function isLiveEnemy(state: FloorSimState, enemyId: string): boolean {
    const enemy = state.enemies?.[enemyId];
    return enemy !== undefined && enemy.hp !== 0 && !state.defeatedEnemies.includes(enemyId);
}

/**
 * The supporters' EXP share (owner 2026-12-06): an action whose hits HELPED
 * (`ReplicatedHit.support`) puts its actor in the EXP roster at ANY range,
 * where `trackParticipation` only adds whoever stands within
 * `DANGER_RANGE_TILES`.
 * - Lowering an enemy's stats or giving it an affliction joins THAT enemy's
 *   fight.
 * - Healing, curing or buffing another player (a move, or a supportive
 *   item thrown at them) joins the fight of every enemy that player is in
 *   range of right now. A teammate nowhere near an
 *   enemy is in no fight, so topping them up between rooms earns nothing.
 *
 * The killer still gets the kill on top (`defeatRoster`), and the award
 * stays whole for everyone on the roster (`BALANCE.multiplayerXpShare`).
 * Returns the same state object when nothing was added.
 */
function trackSupport(
    state: FloorSimState,
    actorId: string,
    hits: readonly ReplicatedHit[],
): FloorSimState {
    if (!state.peers[actorId] || !hits.some(hit => hit.support && !hit.miss)) return state;
    let ledger = state.enemyParticipants;
    for (const hit of hits) {
        if (!hit.support || hit.miss) continue;
        if (hit.targetEnemyId !== undefined) {
            if (isLiveEnemy(state, hit.targetEnemyId)) {
                ledger = joinFight(ledger, hit.targetEnemyId, actorId);
            }
            continue;
        }
        const helped = hit.targetPeerId === undefined ? undefined : state.peers[hit.targetPeerId];
        if (!helped || helped.peerId === actorId) continue;
        if (isDowned(state, helped.peerId) || isAtStairs(state, helped.peerId)) continue;
        for (const [enemyId, enemy] of Object.entries(state.enemies ?? {})) {
            if (enemy.pos.x < 0 || !isLiveEnemy(state, enemyId)) continue;
            if (chebyshev(enemy.pos, helped.pos) > DANGER_RANGE_TILES) continue;
            ledger = joinFight(ledger, enemyId, actorId);
        }
    }
    if (ledger === state.enemyParticipants) return state;
    return { ...state, enemyParticipants: ledger };
}

/**
 * Turn a peer's reported travel SPEED into an actions-per-round allowance.
 *
 * The sender reports the raw level (0.5 / 1 / 2 / 3 / 4) since 2026-09-22 —
 * it no longer pre-clamps — so this is the one place the wire value becomes
 * a round budget, and a half-speed peer is the case worth spelling out:
 * their allowance is ONE, not zero. Being slowed is decided on their own
 * client (the turn engine sits them out every other turn) and the turn they
 * sit out still arrives here as a wait intent. An allowance of 0 would be a
 * round nobody could complete — `roundComplete` waits for `spent >=
 * allowance` from every engaged peer, and a peer allowed nothing can never
 * spend anything.
 */
export function clampAllowance(spd: number | undefined, fallback: number): number {
    if (spd === undefined || !Number.isFinite(spd)) return fallback;
    return Math.max(1, Math.min(2, Math.floor(spd)));
}

/** One action spent by a peer this round (move/attack/throw/wait).
 *  Capped at the allowance: an over-allowance move is an involuntary
 *  reposition (trap/warp/knockback) — it syncs position, never turns. */
function spendAction(state: FloorSimState, peerId: string, spd?: number): FloorSimState {
    const prev = state.peers[peerId];
    if (!prev) return state;
    const allowance = clampAllowance(spd, prev.allowance);
    return {
        ...state,
        peers: {
            ...state.peers,
            [peerId]: {
                ...prev,
                spent: Math.min(prev.spent + 1, allowance),
                allowance,
            },
        },
    };
}

/** Is this floor a sparring arena (doc 25 §4) rather than a co-op run? */
export function isSparring(state: FloorSimState): boolean {
    return state.teams !== undefined;
}

/**
 * Team a peer fights for. Co-op — and any peer with no seat, i.e. a
 * spectator — reads as the shared ally team, so every "same side?" question
 * in a run with no `teams` answers exactly what it answered before.
 */
export const CO_OP_TEAM = 'allies';
export function teamOf(state: FloorSimState, peerId: string): string {
    return state.teams?.[peerId] ?? CO_OP_TEAM;
}

/** Seats that are out of the current game — KO'd or forfeited. */
function eliminated(state: FloorSimState): Set<string> {
    const match = state.match;
    if (!match) return new Set();
    return new Set([...match.fainted, ...match.forfeited]);
}

/**
 * Peers the current round is gated on.
 *
 * CO-OP (doc 10 §3, danger-scoped rounds 2026-07-15): everyone in combat
 * range of an enemy, plus anyone who has spent an action this round
 * (attacking from outside the danger radius engages you). Players who are
 * neither fight nor wait — they move freely.
 *
 * ARENA (doc 25 §4): every standing SEAT is engaged, every round, full
 * stop. No proximity test. The proximity variants were considered and
 * rejected in the doc for one reason: engagement derived from distance is
 * derived from POSITIONS, and two fighters closing on each other can sit on
 * opposite sides of the threshold for a tick — which is a round that gates
 * on one screen and not the other. A seat list cannot drift. Spectators
 * (party peers with no seat) and eliminated fighters never gate; once the
 * game has a result nobody does, so the arena goes back to free movement.
 *
 * EITHER MODE: a peer who has LEFT the fight never gates. That is a DOWNED
 * peer (owner report 2026-09-21) and a peer parked on the STAIRS (owner
 * report 2026-09-22). Neither can commit an action, so a round that waits
 * for one waits forever — that is the soft lock, and it ends the floor for
 * everybody still standing.
 *
 * The stairs case hid behind the `spent > 0` clause below: stepping ONTO the
 * stairs spends, so the waiter stayed engaged with an allowance they could
 * never finish, and the teammate still fighting got a turn only when the 60s
 * AFK backstop fired — once per round, for the rest of the floor.
 */
export function engagedPeers(state: FloorSimState): Set<string> {
    if (isSparring(state)) {
        const engaged = new Set<string>();
        if (state.match?.result !== undefined) return engaged;
        const out = eliminated(state);
        for (const peerId of Object.keys(state.peers)) {
            if (state.teams?.[peerId] === undefined) continue; // spectator
            if (out.has(peerId) || isDowned(state, peerId)) continue;
            if (isAtStairs(state, peerId)) continue;
            engaged.add(peerId);
        }
        return engaged;
    }
    const engaged = peersInDanger(state);
    for (const peer of livePeers(state)) {
        if (peer.spent > 0) engaged.add(peer.peerId);
    }
    for (const peerId of state.atStairs ?? []) engaged.delete(peerId);
    return engaged;
}

/**
 * Does a STEP by this peer cost a round action?
 *
 * Co-op: only while they start in combat range (fleeing costs turns,
 * exploring is free) — unchanged.
 * Arena: every step a seated fighter takes is their turn. Without this a
 * spar would have no enemies on the floor, so nobody would ever be "in
 * danger", so nobody's movement would ever spend — the match would run in
 * free-roam and the round would never lock.
 */
export function stepSpendsAction(state: FloorSimState, peerId: string): boolean {
    if (isSparring(state)) return engagedPeers(state).has(peerId);
    return peersInDanger(state).has(peerId);
}

/**
 * Round completion, danger-scoped (2026-07-15 — "after the last enemy in
 * range dies, movement goes back to normal"):
 * - Someone is engaged → the round waits for every engaged peer (combat
 *   lockstep). Free-roamers' steps never gate or advance it.
 * - Nobody engaged → the world ticks after roughly one free step per
 *   player, so enemies keep wandering between fights.
 * Combat mode isn't a stored flag — it's derived from shared state, so it
 * starts and ENDS identically on every client (the "stuck in turn-based
 * after the room is cleared" bug was the old everyone-always-gates rule).
 */
export function roundComplete(state: FloorSimState): boolean {
    // Peers who left the fight — downed, or parked on the stairs — neither
    // gate the round nor count toward the free-roam tick quota: a corpse
    // never takes the step the world is waiting for, and neither does
    // somebody standing on the stairs with their body off the grid. A quota
    // that still counted them is a world that stops ticking between fights.
    const peers = activePeers(state);
    if (peers.length === 0) return false;
    const engaged = engagedPeers(state);
    if (engaged.size > 0) {
        return peers
            .filter(p => engaged.has(p.peerId))
            .every(p => p.spent >= p.allowance);
    }
    return (state.freeMoves ?? 0) >= peers.length;
}

/**
 * Should an authoritative membership/enemy change close the current round?
 *
 * `roundComplete` intentionally switches to the free-roam movement quota
 * when nobody is engaged. That is correct for a floor that STARTED free, but
 * wrong for the event that just ENDED combat: the old round still has to be
 * retired once so clients clear optimistic spends and run one ordered world
 * boundary. Otherwise an enemy defeat, stairs wait, KO, or departure that
 * removes the final combatant can strand a guest waiting on a round that no
 * longer has an enemy or participant able to complete it.
 */
export function roundShouldAdvance(before: FloorSimState, after: FloorSimState): boolean {
    if (roundComplete(after)) return true;
    const dangerEnded =
        !isSparring(before) &&
        peersInDanger(before).size > 0 &&
        peersInDanger(after).size === 0;
    const obligationRosterEmptied =
        engagedPeers(before).size > 0 && engagedPeers(after).size === 0;
    return dangerEnded || obligationRosterEmptied;
}

/**
 * Who the co-op turn timeout runs for: the active players (not down, not on
 * the stairs) who are actually HERE — `present` is the local client's
 * presence view of this floor, self included. Empty unless at least two
 * are (owner, 2026-09-30: "when playing alone, we don't need this timer").
 *
 * Alone includes a party whose every other member is down, on the stairs,
 * or not on this floor yet: a teammate still reading the Follow prompt is
 * seeded into the roster (`seedExpectedPeers`) but is not standing here, and
 * a clock would only ever skip the one player who is. A roster seat that
 * never arrives is the presence sweep's to remove, not the clock's.
 */
export function turnClockPeers(state: FloorSimState, present: ReadonlySet<string>): string[] {
    const here = activePeers(state)
        .map(p => p.peerId)
        .filter(peerId => present.has(peerId));
    return here.length >= 2 ? here : [];
}

/** Peer ids the round is actually waiting on (round HUD + timeouts). */
export function roundLaggards(state: FloorSimState): string[] {
    const engaged = engagedPeers(state);
    return activePeers(state)
        .filter(p => engaged.has(p.peerId) && p.spent < p.allowance)
        .map(p => p.peerId);
}

/** Ledger key for a tile. The ONE place "x,y" is spelled. */
export function tileKey(at: GridPos): string {
    return `${at.x},${at.y}`;
}

/** The downed list without this peer (revive, departure). */
function withoutDowned(state: FloorSimState, peerId: string): string[] {
    return (state.downed ?? []).filter(id => id !== peerId);
}

/** The stairs-waiter list without this peer (stepped off, departure). */
function withoutStairsWaiter(state: FloorSimState, peerId: string): string[] {
    return (state.atStairs ?? []).filter(id => id !== peerId);
}

/** The instance the ledger says owns this tile, if the floor has one. */
export function floorItemAt(
    state: FloorSimState,
    at: GridPos,
): FloorItemInstance | undefined {
    return state.items?.[tileKey(at)];
}

/** Has this tile's current instance already been snatched? */
export function isItemClaimed(state: FloorSimState, at: GridPos): boolean {
    return floorItemAt(state, at)?.by !== undefined;
}

/**
 * The ledger as a client has to act on it: every tile the shared floor has
 * an opinion about, and what that opinion is. A joiner (or a client healing
 * from a snapshot) walks this and makes its own floor match — claimed tiles
 * lose their item, dropped-and-still-free tiles gain one.
 */
export function floorItemLedger(
    state: FloorSimState,
): { at: GridPos; item: FloorItemInstance }[] {
    return Object.entries(state.items ?? {}).map(([key, item]) => {
        const [x, y] = key.split(',').map(Number);
        const itemKey = localItemKey(item.itemKey, item.boxFoe);
        return { at: { x, y }, item: itemKey === item.itemKey ? item : { ...item, itemKey } };
    });
}

/** Deterministic shop stock becomes host-visible before anybody can claim it. */
export function seedShopItems(
    state: FloorSimState,
    entries: { at: GridPos; itemKey: string; count: number; price: number }[],
): FloorSimState {
    if (entries.length === 0) return state;
    const items = { ...state.items };
    for (const entry of entries) {
        const key = tileKey(entry.at);
        if (items[key]) continue;
        items[key] = {
            id: `shop:${key}`,
            itemKey: entry.itemKey,
            count: entry.count,
            shopPrice: entry.price,
        };
    }
    return { ...state, items };
}

/** Upgrade older snapshots from their claimed shop-item entries. */
function shopDebtsOf(state: FloorSimState): NonNullable<FloorSimState['shopDebts']> {
    if (state.shopDebts !== undefined) return state.shopDebts;
    return Object.fromEntries(floorItemLedger(state)
        .filter(({ item }) => item.by !== undefined && item.shopPrice !== undefined)
        .map(({ at, item }) => [item.id, {
            at, instanceId: item.id, itemKey: item.itemKey, count: item.count,
            price: item.shopPrice!, peerId: item.by!,
        }]));
}

/** Debt follows the claimant and instance, independently of floor occupancy. */
export function shopDebtFor(state: FloorSimState, peerId: string): ShopDebtEntry[] {
    if (state.shopHostile) return [];
    return Object.values(shopDebtsOf(state))
        .filter(entry => entry.peerId === peerId)
        .map(({ peerId: _peerId, ...entry }) => entry);
}

export function shopTransactionWatermark(state: FloorSimState, peerId: string): number {
    return state.shopTransactions?.[peerId] ?? 0;
}

/** What the floor agreed about the trap on this tile, if anything. */
export function floorTrapAt(
    state: FloorSimState,
    at: GridPos,
): FloorTrapState | undefined {
    return state.traps?.[tileKey(at)];
}

/**
 * The trap ledger as a client has to act on it: every tile the shared floor
 * has an opinion about, and what that opinion is. A joiner (or a client
 * healing from a snapshot) walks this and makes its own floor match —
 * revealed tiles become visible, smashed ones lose their trap.
 *
 * The twin of `floorItemLedger`, and for the same reason: the floor itself
 * is seeded and identical everywhere, so only the DIFFERENCES travel.
 */
export function floorTrapLedger(
    state: FloorSimState,
): { at: GridPos; trap: FloorTrapState }[] {
    return Object.entries(state.traps ?? {}).map(([key, trap]) => {
        const [x, y] = key.split(',').map(Number);
        return { at: { x, y }, trap };
    });
}

/** Has the party broken the wall on this tile? */
export function isWallBroken(state: FloorSimState, at: GridPos): boolean {
    return (state.brokenWalls ?? []).includes(tileKey(at));
}

/**
 * The broken walls as tiles, in the ledger's (sorted key) order. A joiner
 * (or a client healing from a snapshot) walks this and opens each tile on
 * its own floor, the twin of `floorItemLedger` / `floorTrapLedger`.
 */
export function brokenWallLedger(state: FloorSimState): GridPos[] {
    return (state.brokenWalls ?? []).map(key => {
        const [x, y] = key.split(',').map(Number);
        return { x, y };
    });
}

/** How far this peer's trap reports have been applied (doc 39 §2.3). */
export function trapReportWatermark(state: FloorSimState, peerId: string): number {
    return state.trapReports?.[peerId] ?? 0;
}

export function isEnemyDefeated(state: FloorSimState, enemyId: string): boolean {
    return state.defeatedEnemies.includes(enemyId);
}

/**
 * Write each host-resolved hit's `hpAfter` into shared state (doc 55 §4.2):
 * the write `enemyHpSet` / `escortHpSet` make, once per hit and in order, so
 * the last hit on a target wins. A miss applies nothing, and a hit on a
 * PLAYER is its owner's to apply (owner authority, doc 10 bucket 2). A hit
 * naming an enemy the floor already ordered dead does not put it back into
 * the live map.
 */
function applyHitsHp(state: FloorSimState, hits: readonly ReplicatedHit[]): FloorSimState {
    let enemies = state.enemies;
    let escorts = state.escorts;
    for (const hit of hits) {
        if (hit.miss || hit.hpAfter === undefined) continue;
        const enemyId = hit.targetEnemyId;
        const escortId = hit.targetEscortId;
        if (enemyId !== undefined) {
            if (state.defeatedEnemies.includes(enemyId)) continue;
            const prev = enemies?.[enemyId];
            enemies = {
                ...(enemies ?? {}),
                [enemyId]: {
                    // A hit that moved its target (a thrown Warp Seed, doc 55
                    // ticket 8) moves the shared copy with it.
                    pos: hit.displacement ? { ...hit.displacement.to } : prev?.pos ?? { x: -1, y: -1 },
                    dir: prev?.dir ?? 'down',
                    hp: hit.hpAfter,
                    ...enemyIdentity(prev),
                },
            };
        } else if (escortId !== undefined) {
            const escort = escorts?.[escortId];
            if (!escort || escort.defeated) continue;
            escorts = {
                ...escorts,
                [escortId]: { ...escort, hp: Math.max(0, Math.min(escort.maxHp, hit.hpAfter)) },
            };
        }
    }
    const next = { ...state };
    if (enemies !== state.enemies) next.enemies = enemies;
    if (escorts !== state.escorts) next.escorts = escorts;
    return next;
}

/** The escort's live state with the `defeated` mark dropped (absent, not false: the hash and snapshot see one shape). */
function withoutDefeated(escort: EscortLiveState): EscortLiveState {
    const { defeated: _defeated, ...alive } = escort;
    return alive;
}

function withoutEscort(
    escorts: Record<string, EscortLiveState> | undefined,
    escortId: string,
): Record<string, EscortLiveState> {
    if (!escorts || !(escortId in escorts)) return escorts ?? {};
    const next = { ...escorts };
    delete next[escortId];
    return next;
}

/**
 * The live enemy standing on this tile, from SHARED state (doc 10 §2), or
 * undefined. `pos.x < 0` is "the host has never said" and `hp === 0` is a
 * body on its way off the board — same predicate `peersInDanger` uses.
 */
export function enemyAt(state: FloorSimState, at: GridPos): string | undefined {
    for (const [enemyId, enemy] of Object.entries(state.enemies ?? {})) {
        if (enemy.pos.x < 0 || enemy.hp === 0) continue;
        if (enemy.pos.x === at.x && enemy.pos.y === at.y) return enemyId;
    }
    return undefined;
}

/** The tiles everybody but `self` has on the shared floor: the other players, the wild Pokémon and the escorts still up. */
export function tilesOfOthers(state: FloorSimState, self: string): GridPos[] {
    return [
        ...Object.values(state.peers).filter(peer => peer.peerId !== self),
        ...Object.values(state.enemies ?? {}).filter(enemy => enemy.pos.x >= 0 && enemy.hp !== 0),
        ...Object.values(state.escorts ?? {}).filter(escort => !escort.defeated && escort.hp > 0),
    ].map(body => ({ ...body.pos }));
}

/** The living escort standing on a tile, from shared floor state. */
export function escortAt(state: FloorSimState, at: GridPos): string | undefined {
    for (const [escortId, escort] of Object.entries(state.escorts ?? {})) {
        if (escort.defeated || escort.hp <= 0) continue;
        if (escort.pos.x === at.x && escort.pos.y === at.y) return escortId;
    }
    return undefined;
}

/** THE reducer: every peer (host included) applies events only through here. */
export function applyEvent(state: FloorSimState, event: FloorEvent): FloorSimState {
    if (event.floor !== state.floor) return state;
    // Events must apply in order; stale/duplicate events are ignored,
    // gaps are the caller's cue to request a snapshot resync (doc 10 §4)
    if (event.seq <= state.seq) return state;

    const next: FloorSimState = { ...state, seq: event.seq };
    const body = event.body;

    switch (body.kind) {
        case 'intentsSeen':
            return { ...next, intentSeen: { ...(next.intentSeen ?? {}), ...body.through } };

        case 'peerMoved': {
            // In-place reports (spawn announcement, room-index refresh, a
            // rejoining peer) are free — only an actual tile change spends
            // the round action. Without this, the floor-entry position
            // report burned everyone's first-round allowance and rounds
            // advanced before anyone had really moved.
            //
            // A collapsed walk's `via` tiles (doc 39 §2.5.1) come first, each
            // a step of its own: it seats the peer, may join a fight, and
            // counts toward the free-roam tick, as a separate event would.
            // The sender folds only steps that spend nothing, so none of them
            // is charged; the landing step is judged from the last of them.
            // The host still closes the round at most once per event.
            let walked = next;
            let at = next.peers[body.peerId]?.pos;
            for (const tile of body.via ?? []) {
                const stepped = at !== undefined && (at.x !== tile.x || at.y !== tile.y);
                walked = trackParticipation(upsertPeer(walked, body.peerId, { ...tile }), {
                    peerId: body.peerId,
                });
                if (stepped && !body.free) walked = { ...walked, freeMoves: (walked.freeMoves ?? 0) + 1 };
                at = tile;
            }
            const changed = at !== undefined && (at.x !== body.to.x || at.y !== body.to.y);
            // Danger-scoped spending (2026-07-15): a step only costs a
            // round action while its mover starts IN combat range (so
            // fleeing costs turns but exploring is free) — or always, for a
            // seated fighter in an arena. Free steps are counted so the
            // no-combat world can still tick.
            const inCombat = stepSpendsAction(walked === next ? state : walked, body.peerId);
            // Every position report — in-place ones included — is a chance
            // to join an enemy's fight (EXP participation, see the ledger).
            const moved = trackParticipation(
                upsertPeer(walked, body.peerId, body.to, body.roomIndex),
                { peerId: body.peerId },
            );
            if (!changed) return moved;
            // A host-ordered reposition (teammate swap) is not the peer's
            // own action — never charge their allowance for it
            if (body.free) return moved;
            if (inCombat) return spendAction(moved, body.peerId, body.spd);
            return { ...moved, freeMoves: (moved.freeMoves ?? 0) + 1 };
        }

        case 'peerActed':
            // combat resolution is local-deterministic; position unchanged.
            // A follow-up strike belongs to a turn already spent.
            return body.followUp ? next : spendAction(next, body.peerId, body.spd);

        case 'peerWaited':
            return spendAction(next, body.peerId, body.spd);

        // Host-resolved combat (doc 55 §4.2): the outcome's HP lands in shared
        // state, and the action is spent the way the `peerActed` /
        // `peerWaited` it replaces would have spent it — a follow-up swing
        // of a turn already spent, like `peerActed`'s, spends nothing.
        case 'strikeResolved': {
            const hits = body.strikes.flatMap(strike => strike.hits);
            // The regular-only ledger reads the HP from before these hits.
            const hit = trackSupport(
                applyHitsHp(trackRegularOnly(next, hits, body.regular === true), hits),
                body.peerId,
                hits,
            );
            return body.followUp ? hit : spendAction(hit, body.peerId, body.spd);
        }

        case 'itemUsed': {
            const hits = body.hits ?? [];
            // An item is never a regular attack: what it hurt pays in full.
            return spendAction(
                trackSupport(applyHitsHp(trackRegularOnly(next, hits, false), hits), body.peerId, hits),
                body.peerId,
                body.spd,
            );
        }

        // A supportive item thrown at a teammate (a berry, a heal seed, doc
        // 06 §3.6): only `isSupportiveEffect` items are sent this way, and
        // their owner applies the effect. For the EXP ledger it is a heal on
        // that teammate, the same as a healing move would be.
        case 'peerItemApplied':
            return trackSupport(next, body.byPeerId, [{ targetPeerId: body.targetPeerId, damage: 0, support: true }]);

        case 'scenePhase': {
            const scene = advanceScene(next.scene, {
                sceneId: body.sceneId,
                phase: body.phase,
                step: body.step,
            });
            return scene === next.scene ? next : { ...next, scene };
        }

        case 'strikeRefused':
            // Nothing was resolved, so nothing changed. The event consumes its
            // seq so the ATTACKER's gate opens on an ordered answer.
            return next;

        case 'peerCue':
            // An animation, not a fact about the floor.
            return next;

        case 'roundAdvanced': {
            const peers: Record<string, FloorPeerState> = {};
            for (const [id, p] of Object.entries(next.peers)) {
                peers[id] = { ...p, spent: 0 };
            }
            const advanced: FloorSimState = { ...next, round: body.round, peers, freeMoves: 0 };
            const rangedThreats = liveRangedThreats(next.rangedThreats, body.round);
            if (rangedThreats !== undefined) advanced.rangedThreats = rangedThreats;
            else delete advanced.rangedThreats;
            return advanced;
        }

        case 'itemClaimed': {
            const key = tileKey(body.at);
            const prev = next.items[key];
            // A quest verdict is valid only for the plan-seeded objective on
            // this exact tile. An event cannot manufacture owner routing.
            if (
                body.missionId !== undefined &&
                (prev?.missionId !== body.missionId ||
                    (!(prev.ownerPeerIds ?? []).includes(body.recipientPeerId ?? '') &&
                        body.recipientPeerId !== body.peerId))
            ) {
                return next;
            }
            // The claim names the instance it won. If the tile has moved on
            // since (a drop re-stocked it), this is a ruling about an item
            // that no longer exists — record nothing, or the fresh stack
            // would be retired by a verdict that was never about it.
            if (prev && prev.id !== body.instanceId) return next;
            // First claim wins, and every later one is told so rather than
            // overwriting it — the host re-broadcasts the standing verdict
            // to reach the loser, and that replay must be a no-op here.
            if (prev?.by !== undefined) return next;
            const price = prev?.shopPrice ?? body.shopPrice;
            const shopDebts = { ...shopDebtsOf(next) };
            if (price !== undefined && !next.shopHostile) {
                shopDebts[body.instanceId] = {
                    at: { ...body.at }, instanceId: body.instanceId,
                    itemKey: prev?.itemKey ?? body.itemKey,
                    count: prev?.count ?? body.count ?? 1,
                    price, peerId: body.peerId,
                };
            }
            const missionItemClaims = { ...(next.missionItemClaims ?? {}) };
            if (
                body.missionId !== undefined &&
                prev?.missionId === body.missionId &&
                missionItemClaims[body.missionId] === undefined
            ) {
                missionItemClaims[body.missionId] = {
                    missionId: body.missionId,
                    itemKey: prev.itemKey,
                    count: prev.count,
                    claimantPeerId: body.peerId,
                    ownerPeerIds: [...(prev.ownerPeerIds ?? [])],
                    recipientPeerId: body.recipientPeerId!,
                    ownerPending: body.ownerPending === true ? true : undefined,
                };
            }
            return {
                ...next,
                shopDebts,
                missionItemClaims,
                items: {
                    ...next.items,
                    [key]: {
                        id: body.instanceId,
                        itemKey: prev?.itemKey ?? body.itemKey,
                        count: prev?.count ?? body.count ?? 1,
                        by: body.peerId,
                        missionId: prev?.missionId ?? body.missionId,
                        ownerPeerIds: prev?.ownerPeerIds,
                        recipientPeerId: body.recipientPeerId,
                        shopPrice: prev?.shopPrice ?? body.shopPrice,
                        ...(prev?.from !== undefined ? { from: prev.from } : {}),
                        ...(prev?.caughtBy !== undefined ? { caughtBy: prev.caughtBy } : {}),
                        ...(prev?.spawned ? { spawned: true as const } : {}),
                    },
                },
            };
        }

        case 'missionItemAdopted': {
            const claim = (next.missionItemClaims ?? {})[body.missionId];
            if (
                !claim ||
                (!claim.ownerPending && next.peers[claim.recipientPeerId] !== undefined)
            ) return next;
            return {
                ...next,
                missionItemClaims: {
                    ...(next.missionItemClaims ?? {}),
                    [body.missionId]: {
                        ...claim,
                        recipientPeerId: body.recipientPeerId,
                        ownerPending: undefined,
                    },
                },
            };
        }

        case 'shopDebtSettled': {
            const seen = shopTransactionWatermark(next, body.peerId);
            if (
                (body.transactionId !== undefined && body.transactionId <= seen) ||
                (body.transactionId === undefined && seen > 0)
            ) {
                return next;
            }
            const items = { ...next.items };
            const shopDebts = { ...shopDebtsOf(next) };
            for (const settled of body.items) {
                const debt = shopDebts[settled.instanceId];
                if (!debt || debt.peerId !== body.peerId) continue;
                delete shopDebts[settled.instanceId];
                const key = tileKey(debt.at);
                const item = items[key];
                // Payment must not erase a newer, unrelated floor drop.
                if (body.action === 'returned') {
                    items[key] = {
                        id: debt.instanceId, itemKey: debt.itemKey,
                        count: debt.count, shopPrice: debt.price, by: undefined,
                    };
                } else if (item?.id === debt.instanceId && item.by === body.peerId) {
                    const { shopPrice: _shopPrice, ...owned } = item;
                    items[key] = owned;
                }
            }
            const shopTransactions = body.transactionId === undefined
                ? next.shopTransactions
                : {
                    ...(next.shopTransactions ?? {}),
                    [body.peerId]: body.transactionId,
                };
            return { ...next, items, shopTransactions, shopDebts };
        }

        case 'shopTurnedHostile': {
            const items: Record<string, FloorItemInstance> = {};
            for (const [key, item] of Object.entries(next.items)) {
                const { shopPrice, ...loot } = item;
                // A ware nobody is left to sell is the floor's loot.
                items[key] = shopPrice === undefined ? loot : { ...loot, spawned: true };
            }
            return { ...next, items, shopHostile: true, shopDebts: {} };
        }

        case 'itemDropped': {
            // A drop is a NEW instance on that tile — which is what makes it
            // snatchable in its own right, and why the claim that retired
            // whatever was there before cannot block it.
            const key = tileKey(body.at);
            const floorsOwn = isFloorsOwnDrop(next, body);
            return {
                ...next,
                shopDebts: shopDebtsOf(next),
                ...(floorsOwn ? { spawnedDrops: (next.spawnedDrops ?? 0) + 1 } : {}),
                items: {
                    ...next.items,
                    [key]: {
                        id: body.instanceId,
                        itemKey: body.itemKey,
                        count: body.count ?? 1,
                        ...(body.boxFoe !== undefined ? { boxFoe: body.boxFoe } : {}),
                        ...(floorsOwn ? { spawned: true as const } : { from: body.byPeerId }),
                        ...(body.catcherPeerId !== undefined ? { caughtBy: body.catcherPeerId } : {}),
                    },
                },
            };
        }

        case 'peerAtStairs': {
            if (body.deciding !== undefined || body.leave !== undefined) {
                // Not about the stairs (`FloorEventBody`). A departure is
                // final: nothing takes `go` back for the place it left.
                const flagged = body.deciding === undefined ? next : withDeciding(next, body.peerId, body.deciding, body.restock === true);
                return body.leave === undefined || (flagged.partyLeave?.go && flagged.partyLeave.from === body.leave.from)
                    ? flagged
                    : { ...flagged, partyLeave: { ...body.leave } };
            }
            const seen = stairsTransitionWatermark(next, body.peerId);
            // Once this peer has spoken the numbered protocol, an older or
            // duplicate transition — including an unnumbered legacy echo —
            // can advance the event seq but cannot rewrite participation.
            if (
                (body.transitionId !== undefined && body.transitionId <= seen) ||
                (body.transitionId === undefined && seen > 0)
            ) {
                return next;
            }
            const stairsTransitions = body.transitionId === undefined
                ? next.stairsTransitions
                : { ...(next.stairsTransitions ?? {}), [body.peerId]: body.transitionId };
            // A newer transition can repeat the same boolean. Keep its
            // watermark anyway: that is what rejects an older opposite flag
            // arriving later.
            if (isAtStairs(next, body.peerId) === body.waiting) {
                return { ...next, stairsTransitions };
            }
            if (!body.waiting) {
                return {
                    ...next,
                    atStairs: withoutStairsWaiter(next, body.peerId),
                    stairsTransitions,
                };
            }
            return {
                ...next,
                atStairs: [...(next.atStairs ?? []), body.peerId],
                stairsTransitions,
            };
        }

        case 'trapResolved': {
            // Dedupe first (doc 39 §2.4): a re-asserted report must not fire
            // a second time. Springing a trap is not idempotent — it stays
            // armed, so "same tile, same trap" cannot tell a retry from a
            // real second spring — and the per-sender counter is what can.
            const seen = trapReportWatermark(next, body.byPeerId);
            if (body.reportId <= seen) return next;
            const key = tileKey(body.at);
            const prev = next.traps?.[key];
            // A trap with a use limit counts this spring, and the one that
            // reaches the limit spends it (owner 2026-12-02). Counted here,
            // in the host's order, so two players who each sprang it once
            // add up to the same total on every peer. A trap already gone
            // counts nothing more: its last state is its state.
            const limit = trapUseLimit(body.trapType);
            const counts = limit !== undefined && body.outcome === 'sprung' && prev?.gone !== true;
            const uses = counts ? (prev?.uses ?? 0) + 1 : prev?.uses;
            const spent = limit !== undefined && uses !== undefined && uses >= limit;
            return {
                ...next,
                traps: {
                    ...(next.traps ?? {}),
                    [key]: {
                        trapType: body.trapType,
                        // Once smashed, always smashed: a later report about
                        // the same tile (a stale retry that jumped the
                        // watermark, a Wonder Tile's own scenery) must not
                        // put a destroyed trap back on the floor.
                        gone:
                            prev?.gone === true || body.outcome === 'smashed' || spent
                                ? true
                                : undefined,
                        ...(uses !== undefined ? { uses } : {}),
                    },
                },
                trapReports: { ...(next.trapReports ?? {}), [body.byPeerId]: body.reportId },
            };
        }

        case 'weatherSet':
            return {
                ...next,
                weather: { type: body.type, turns: body.turns, round: body.round },
            };

        case 'wallBroken': {
            // Naturally idempotent: a wall already open stays open, and the
            // repeat still consumes its seq (applied above) so the stream
            // stays gap-free.
            const key = tileKey(body.at);
            const walls = next.brokenWalls ?? [];
            if (walls.includes(key)) return next;
            return { ...next, brokenWalls: [...walls, key].sort() };
        }

        case 'peerLeftFloor': {
            const peers = { ...next.peers };
            delete peers[body.peerId];
            // The trap watermark goes with them (doc 39 §2.7): a peer that
            // re-enters this floor restarts its report counter at 1, and a
            // watermark nobody cleared would dedupe every report they make
            // for the rest of the floor — a silent, total mute.
            const trapReports = { ...(next.trapReports ?? {}) };
            delete trapReports[body.peerId];
            const stairsTransitions = { ...(next.stairsTransitions ?? {}) };
            delete stairsTransitions[body.peerId];
            const shopTransactions = { ...(next.shopTransactions ?? {}) };
            delete shopTransactions[body.peerId];
            const intentSeen = { ...(next.intentSeen ?? {}) };
            delete intentSeen[body.peerId];
            return {
                // A player who is gone holds nobody (doc 97 §5.3).
                ...withDeciding(next, body.peerId, false, false),
                peers,
                intentSeen,
                trapReports,
                downed: withoutDowned(next, body.peerId),
                atStairs: withoutStairsWaiter(next, body.peerId),
                stairsTransitions,
                shopTransactions,
            };
        }

        case 'enemyDefeated': {
            if (next.defeatedEnemies.includes(body.enemyId)) return next;
            const enemies = { ...(next.enemies ?? {}) };
            delete enemies[body.enemyId];
            // The award roster FREEZES here, on the host's list — verbatim,
            // including an EMPTY one, which is how the host says "a trap
            // killed it, nobody earned this". Only an older host that sends
            // no roster at all falls back to our own ledger plus the killer,
            // which is the best guess a build before this could make.
            const participants = body.participants
                ? [...body.participants]
                : defeatRoster(next, body.enemyId, body.byPeerId);
            const defeated: FloorSimState = {
                ...next,
                defeatedEnemies: [...next.defeatedEnemies, body.enemyId],
                enemies,
                enemyParticipants: {
                    ...(next.enemyParticipants ?? {}),
                    [body.enemyId]: participants,
                },
                enemyDefeatedBy: { ...(next.enemyDefeatedBy ?? {}), [body.enemyId]: body.byPeerId },
                // The host's verdict freezes too. A host that sends none (an
                // older build) is read as "pays in full".
                enemyRegularOnly: {
                    ...(next.enemyRegularOnly ?? {}),
                    [body.enemyId]: body.regularOnly === true ? 0 : MIXED_DAMAGE,
                },
            };
            // A fallen sniper threatens nobody: its entry goes with it.
            if (defeated.rangedThreats?.[body.enemyId] !== undefined) {
                const { [body.enemyId]: _gone, ...rest } = defeated.rangedThreats;
                if (Object.keys(rest).length > 0) defeated.rangedThreats = rest;
                else delete defeated.rangedThreats;
            }
            return defeated;
        }
        case 'missionCompleted': {
            if (!(state.missionIds ?? []).includes(body.missionId)) return next;
            if ((state.completedMissions ?? []).includes(body.missionId)) return next;
            // A bodyguard job's client is on the floor when its job completes,
            // and leaves it then: kept here, a peer's repair would stand it
            // back up and the next floor would carry it. A plain escort
            // completes on arrival and has no body to drop.
            const escortId = `escort-${body.missionId}`;
            return {
                ...next,
                completedMissions: [...(state.completedMissions ?? []), body.missionId],
                ...(next.escorts?.[escortId] ? { escorts: withoutEscort(next.escorts, escortId) } : {}),
                ...(next.carriedEscorts?.[escortId]
                    ? { carriedEscorts: withoutEscort(next.carriedEscorts, escortId) }
                    : {}),
            };
        }

        case 'enemyActed': {
            const prev = (next.enemies ?? {})[body.enemyId];
            // Moves anchor on `to`; attacks anchor on `at` (the attacker's
            // authoritative tile) so even a never-moved enemy converges
            const pos =
                body.action === 'move' && body.to
                    ? { ...body.to }
                    : body.at
                      ? { ...body.at }
                      : prev?.pos ?? { x: -1, y: -1 };
            // A step of the enemy's own can close the range — the pairs it
            // just came near join its fight (EXP participation). Its swing
            // at another enemy (confusion, a spread move) is not a regular
            // attack of the team's: whatever it hurt pays in full.
            const shot =
                body.action === 'attack' && pos.x >= 0
                    ? noteRangedThreat(next, body.enemyId, pos, body.hits ?? [])
                    : next;
            return trackParticipation(
                {
                    ...trackRegularOnly(shot, body.hits ?? [], false),
                    enemies: {
                        ...(next.enemies ?? {}),
                        [body.enemyId]: {
                            pos,
                            dir: body.direction,
                            hp: prev?.hp ?? -1,
                            ...enemyIdentity(prev),
                        },
                    },
                },
                { enemyId: body.enemyId },
            );
        }

        case 'enemyHpSet': {
            const prev = (next.enemies ?? {})[body.enemyId];
            // On a host-combat floor a strike's HP rides its own event, so an
            // `enemyHpSet` that takes HP off is damage from something else (a
            // tick, a trap, the weather, a legacy report): no longer
            // regular-only. A heal, or a first report, changes nothing.
            const hurt =
                prev !== undefined && prev.hp >= 0 && body.hp < prev.hp &&
                !next.defeatedEnemies.includes(body.enemyId);
            return {
                ...next,
                ...(hurt
                    ? {
                          enemyRegularOnly: {
                              ...(next.enemyRegularOnly ?? {}),
                              [body.enemyId]: MIXED_DAMAGE,
                          },
                      }
                    : {}),
                enemies: {
                    ...(next.enemies ?? {}),
                    [body.enemyId]: {
                        pos: prev?.pos ?? { x: -1, y: -1 },
                        dir: prev?.dir ?? 'down',
                        hp: body.hp,
                        ...enemyIdentity(prev),
                    },
                },
            };
        }

        case 'escortMoved': {
            const escort = next.escorts?.[body.escortId];
            if (!escort || escort.defeated || escort.hp <= 0) return next;
            return {
                ...next,
                escorts: {
                    ...next.escorts,
                    [body.escortId]: {
                        ...escort,
                        pos: { ...body.to },
                        dir: body.direction,
                    },
                },
            };
        }

        case 'escortHpSet': {
            const escort = next.escorts?.[body.escortId];
            if (!escort || escort.defeated) return next;
            return {
                ...next,
                escorts: {
                    ...next.escorts,
                    [body.escortId]: {
                        ...escort,
                        hp: Math.max(0, Math.min(escort.maxHp, body.hp)),
                    },
                },
            };
        }

        case 'escortDefeated': {
            const escort = next.escorts?.[body.escortId];
            if (!escort || escort.defeated) return next;
            return {
                ...next,
                escorts: {
                    ...next.escorts,
                    [body.escortId]: { ...escort, hp: 0, defeated: true },
                },
                carriedEscorts: withoutEscort(next.carriedEscorts, body.escortId),
            };
        }

        case 'escortRevived': {
            // Only a defeated escort comes back; the carry is taken at the
            // stairs (`escortsCarried`), so a revived one is in it from then on.
            const escort = next.escorts?.[body.escortId];
            if (!escort?.defeated) return next;
            return {
                ...next,
                escorts: {
                    ...next.escorts,
                    [body.escortId]: {
                        ...withoutDefeated(escort),
                        hp: Math.max(1, Math.min(escort.maxHp, body.hp)),
                    },
                },
            };
        }

        case 'escortsCarried': {
            const carriedEscorts = Object.fromEntries(
                Object.entries(next.escorts ?? {})
                    .filter(([, escort]) => !escort.defeated && escort.hp > 0)
                    .map(([escortId, escort]) => [escortId, {
                        ...escort,
                        pos: { ...escort.pos },
                    }]),
            );
            return { ...next, carriedEscorts };
        }

        case 'enemyReinforced':
            if (next.reinforcements.some(r => r.enemyId === body.enemyId)) return next;
            // Tracked the moment it lands: a wave that pours in on top of
            // the party has everyone standing in it in its first tick.
            return trackParticipation({
                ...next,
                reinforcements: [
                    ...next.reinforcements,
                    {
                        enemyId: body.enemyId,
                        species: body.species,
                        level: body.level,
                        at: { ...body.at },
                        shiny: body.shiny === true,
                        ...coatDrawOf(body),
                    },
                ],
                // Reinforcements enter the live-enemy map immediately so
                // danger/drift tracking covers them from their first turn
                enemies: {
                    ...(next.enemies ?? {}),
                    [body.enemyId]: {
                        pos: { ...body.at },
                        dir: 'down',
                        hp: -1,
                        species: body.species,
                        level: body.level,
                        shiny: body.shiny === true,
                        ...coatDrawOf(body),
                    },
                },
            }, { enemyId: body.enemyId });

        case 'peerFainted': {
            // Death leaves the BOARD and the ROUND on every floor, arena or
            // co-op — `downed` is what both of those read. The match ledger
            // below is the sparring half of the same fact.
            const downed = isDowned(next, body.peerId)
                ? next.downed ?? []
                : [...(next.downed ?? []), body.peerId];
            const match = next.match;
            if (!match || match.fainted.includes(body.peerId)) return { ...next, downed };
            return {
                ...next,
                downed,
                match: { ...match, fainted: [...match.fainted, body.peerId] },
            };
        }

        case 'peerRevived':
            // Back on their feet: back on the board and back in the round
            // roster (doc 10 §5). Their own client stands the body up and
            // reports the tile it landed on — see reviveDownedPlayer.
            if (!isDowned(next, body.peerId)) return next;
            // Back on their feet inside a fight they are standing in: back
            // in its EXP roster too, without waiting for their next step.
            return trackParticipation(
                { ...next, downed: withoutDowned(next, body.peerId) },
                { peerId: body.peerId },
            );

        case 'peerForfeited': {
            const match = next.match;
            if (!match || match.forfeited.includes(body.peerId)) return next;
            return {
                ...next,
                match: { ...match, forfeited: [...match.forfeited, body.peerId] },
            };
        }

        case 'matchEnded': {
            const match = next.match;
            // A second matchEnded for the same game is a duplicate, not a
            // second win — the series tally must not double-count it
            if (!match || match.result !== undefined || match.game !== body.game) return next;
            const wins = { ...match.wins };
            if (body.winnerTeam !== null) {
                wins[body.winnerTeam] = (wins[body.winnerTeam] ?? 0) + 1;
            }
            return {
                ...next,
                match: {
                    ...match,
                    wins,
                    result: { winnerTeam: body.winnerTeam, reason: body.reason },
                },
            };
        }

        case 'matchRestarted': {
            const match = next.match;
            // Games only ever move forward — a replayed/duplicate restart
            // must not reopen a finished game or reset the round anchor
            if (!match || body.game <= match.game) return next;
            return {
                ...next,
                // Every seat stands back up for the next game (the engine's
                // resetSparCombatant re-adds the local body to the grid)
                downed: (next.downed ?? []).filter(id => !match.seats.includes(id)),
                peers: Object.fromEntries(Object.entries(next.peers).map(([id, peer]) => [
                    id,
                    match.seats.includes(id) ? { ...peer, spent: 0, allowance: 1 } : peer,
                ])),
                match: {
                    ...match,
                    game: body.game,
                    startRound: body.round,
                    fainted: [],
                    forfeited: [],
                    result: undefined,
                },
            };
        }

        case 'hostChanged':
            return { ...next, hostId: body.hostId };

        case 'enemyEffectSet':
            // Statuses/stages live on engine entities, not in this reducer —
            // the event is ordered here (seq) and applied by the scene hook
            return next;

        case 'moveRejected':
            // Shared state never applied the move — nothing to undo here.
            // The event consumes its seq; the SENDER's scene rolls back its
            // optimistic sprite (floor-sync onMoveRejected).
            return next;

        case 'reviveRejected':
            // Nothing to undo: the refusal means the reducer never put this
            // body on (or took it off) the `downed` list for this intent.
            // The event consumes its seq so it is ordered and gap-checked,
            // and the REVIVER's scene refunds the seed it already spent
            // (floor-sync onReviveRejected).
            return next;

        case 'itemClaimRejected':
            // Same shape as moveRejected: the tile's ledger instance is
            // ALREADY marked `by` the winner, so there is nothing to
            // record — and nothing this event could record without
            // overwriting that verdict. The event consumes its seq so it is
            // ordered and gap-checked, and the losing CLAIMANT's scene
            // un-banks the item it optimistically picked up.
            return next;

        case 'stateHash':
            return next; // consumed by the desync detector, not the state

        default:
            return next;
    }
}

/**
 * Desync fingerprint (doc 10 §4): stable hash over the agreed-on state.
 * Piggybacked on events periodically; a mismatch triggers a host resync.
 */
export function floorStateHash(
    state: FloorSimState,
    /**
     * Mix the story scene's record (`scene`). False while any party member
     * runs a build from before the ordered scene (presence `ssv`): its
     * snapshot parse drops the field, so a hash over it could never agree
     * and would pull a snapshot every sweep. Every client reads the same
     * presence, so both ends of a comparison make the same call.
     */
    opts: { scene?: boolean } = {},
): number {
    let h = 2166136261;
    const mix = (n: number) => {
        h = Math.imul(h ^ n, 16777619);
    };
    const mixText = (text: string) => {
        for (let i = 0; i < text.length; i++) mix(text.charCodeAt(i));
    };
    mix(state.floor);
    mix(state.round);
    mix(state.freeMoves ?? 0);
    // The story scene's phase has to agree: a client in another phase than
    // the host is a split (owner report 2026-11-28), and this is what makes
    // it pull the host's snapshot. Mixed only once a host has ordered one,
    // so every floor without a scene hashes the bytes it always did.
    if (state.scene && opts.scene !== false) {
        mixText(state.scene.sceneId);
        mixText(state.scene.phase);
        mix(state.scene.step);
    }
    // The broken walls have to agree: a hole on one screen and a wall on the
    // other is a floor one player walks through and the other cannot. Mixed
    // only when present (the `scene` rule above), so a floor nobody has
    // broken a wall on hashes the bytes it always did (an empty list too,
    // which only a hand-made snapshot can hold). A tag first, so the keys
    // cannot be read as some other field's characters.
    if (state.brokenWalls !== undefined && state.brokenWalls.length > 0) {
        mix(0x77616c6c ^ state.brokenWalls.length);
        for (const key of [...state.brokenWalls].sort()) mixText(key);
    }
    // Who an enemy is sniping has to agree: it decides whose action the
    // round waits for. Mixed only when present (the `brokenWalls` rule), so
    // a floor where nobody was shot from beyond the radius hashes the bytes
    // it always did. A tag first, as above.
    if (state.rangedThreats !== undefined) {
        const ids = Object.keys(state.rangedThreats).sort();
        if (ids.length > 0) {
            mix(0x72616e67 ^ ids.length);
            for (const id of ids) {
                const threat = state.rangedThreats[id];
                mixText(id);
                mix(threat.round);
                mix(threat.peers.length);
                for (const peerId of threat.peers) mixText(peerId);
            }
        }
    }
    // The sky has to agree: rain on one screen and sun on the other is a
    // floor whose every Fire and Water hit lands differently. Mixed only once
    // the host has set it (the `scene` rule), so an older host's floor hashes
    // the bytes it always did. A tag first, as above.
    if (state.weather !== undefined) {
        mix(0x77747872);
        mixText(state.weather.type ?? 'clear');
        mix(state.weather.turns);
        mix(state.weather.round);
    }
    for (const peerId of Object.keys(state.intentSeen ?? {}).sort()) {
        for (let i = 0; i < peerId.length; i++) mix(peerId.charCodeAt(i));
        mix(state.intentSeen![peerId]);
    }
    for (const peerId of Object.keys(state.peers).sort()) {
        const peer = state.peers[peerId];
        for (let i = 0; i < peerId.length; i++) mix(peerId.charCodeAt(i));
        mix(peer.pos.x);
        mix(peer.pos.y);
        mix(peer.roomIndex);
        mix(peer.spent);
        mix(peer.allowance);
    }
    // The item ledger has to agree, and it is the ONLY evidence a lost
    // claim leaves: a peer walking off with an item the host never heard
    // about is invisible to every other field here. Mixing the instance id
    // and the winner (not just the tile) is what makes a divergent client
    // fail the fingerprint and pull a healing snapshot.
    for (const key of Object.keys(state.items ?? {}).sort()) {
        const item = state.items[key];
        for (let i = 0; i < key.length; i++) mix(key.charCodeAt(i));
        for (let i = 0; i < item.id.length; i++) mix(item.id.charCodeAt(i));
        mix(item.count);
        mix(item.shopPrice ?? 0);
        const by = item.by ?? '';
        for (let i = 0; i < by.length; i++) mix(by.charCodeAt(i));
        if (item.missionId !== undefined) {
            for (let i = 0; i < item.missionId.length; i++) mix(item.missionId.charCodeAt(i));
            for (const owner of item.ownerPeerIds ?? []) {
                for (let i = 0; i < owner.length; i++) mix(owner.charCodeAt(i));
            }
            const recipient = item.recipientPeerId ?? '';
            for (let i = 0; i < recipient.length; i++) mix(recipient.charCodeAt(i));
        }
    }
    // Quest evidence is independent of the tile ledger: a full-bag swap can
    // replace the claimed tile before its disconnected owner rejoins.
    for (const missionId of Object.keys(state.missionItemClaims ?? {}).sort()) {
        const claim = state.missionItemClaims![missionId];
        for (const text of [
            missionId,
            claim.itemKey,
            claim.claimantPeerId,
            claim.recipientPeerId,
            ...claim.ownerPeerIds,
        ]) {
            for (let i = 0; i < text.length; i++) mix(text.charCodeAt(i));
        }
        mix(claim.count);
        mix(claim.ownerPending === true ? 1 : 0);
    }
    mix(state.shopHostile === true ? 1 : 0);
    // The trap ledger, mixed only when SOMETHING has touched a trap — the
    // same conditional trick `downed` and the sparring block use, so a floor
    // whose traps nobody has met hashes exactly the bytes it always did and
    // a party on a mixed build still agrees until the first trap.
    //
    // It has to be in here: a lost `trapSprung` leaves one client with a
    // visible (or destroyed) trap and another with an invisible armed one,
    // and no other field in this fingerprint can tell those apart. The
    // watermark rides along for doc 39 §8.4's reason — a client that tampers
    // with its own dedupe table to replay a report diverges visibly instead
    // of silently.
    const trapKeys = Object.keys(state.traps ?? {}).sort();
    if (trapKeys.length > 0) {
        for (const key of trapKeys) {
            const trap = state.traps![key];
            for (let i = 0; i < key.length; i++) mix(key.charCodeAt(i));
            for (let i = 0; i < trap.trapType.length; i++) mix(trap.trapType.charCodeAt(i));
            mix(trap.gone === true ? 1 : 0);
            // The use count, mixed only when a trap HAS one (the same
            // conditional trick as the ledger itself), so a floor with no
            // sprung Summon Trap hashes the bytes it always did. Two clients
            // that disagree on how many uses are left would otherwise look
            // identical until one of them walked onto a trap the other had
            // already spent.
            if (trap.uses !== undefined) mix(0x75736573 ^ trap.uses);
        }
    }
    const reporters = Object.keys(state.trapReports ?? {}).sort();
    if (reporters.length > 0) {
        for (const peerId of reporters) {
            for (let i = 0; i < peerId.length; i++) mix(peerId.charCodeAt(i));
            mix(state.trapReports![peerId]);
        }
    }
    for (const key of Object.keys(shopDebtsOf(state)).sort()) {
        const debt = shopDebtsOf(state)[key];
        for (const text of [key, debt.peerId, debt.itemKey]) {
            for (let i = 0; i < text.length; i++) mix(text.charCodeAt(i));
        }
        mix(debt.at.x); mix(debt.at.y); mix(debt.count); mix(debt.price);
    }
    for (const peerId of Object.keys(state.shopTransactions ?? {}).sort()) {
        for (let i = 0; i < peerId.length; i++) mix(peerId.charCodeAt(i));
        mix(state.shopTransactions![peerId]);
    }
    for (const id of [...state.defeatedEnemies].sort()) {
        for (let i = 0; i < id.length; i++) mix(id.charCodeAt(i));
    }
    for (const id of [...(state.completedMissions ?? [])].sort()) {
        for (let i = 0; i < id.length; i++) mix(id.charCodeAt(i));
    }
    // Who is down has to agree — it decides both occupancy and the round
    // gate. Mixed only when SOMEBODY is down, for the same reason the
    // sparring block below is conditional: a floor where nobody has fallen
    // hashes exactly the bytes it always did, so a party on a mixed build
    // still agrees right up until the first death.
    for (const id of [...(state.downed ?? [])].sort()) {
        for (let i = 0; i < id.length; i++) mix(id.charCodeAt(i));
    }
    // Who is parked on the stairs has to agree for exactly the same two
    // reasons the line above does — it decides occupancy AND the round gate.
    // Mixed only when somebody IS waiting, so a floor nobody has reached the
    // stairs on hashes the bytes it always did (mixed-build parties agree
    // until the first vote opens).
    for (const id of [...(state.atStairs ?? [])].sort()) {
        for (let i = 0; i < id.length; i++) mix(id.charCodeAt(i));
    }
    // The transition watermark decides whether a later packet may change
    // round membership, so two hosts that disagree on it are already
    // divergent even when today's atStairs boolean happens to match.
    for (const id of Object.keys(state.stairsTransitions ?? {}).sort()) {
        for (let i = 0; i < id.length; i++) mix(id.charCodeAt(i));
        mix(state.stairsTransitions![id]);
    }
    // Who resolves strikes has to agree: two screens that disagree on it run
    // two combat models. Mixed only when SET, the conditional trick the trap
    // and downed blocks use, so a legacy floor (and every floor a mixed-build
    // party runs under an older host) hashes the bytes it always did.
    if (state.combat !== undefined) mixText(state.combat);
    for (const r of [...state.reinforcements].sort((a, b) =>
        a.enemyId < b.enemyId ? -1 : a.enemyId > b.enemyId ? 1 : 0,
    )) {
        for (let i = 0; i < r.enemyId.length; i++) mix(r.enemyId.charCodeAt(i));
        mix(r.level);
        mix(r.at.x);
        mix(r.at.y);
    }
    // `enemyRegularOnly` is left out for the same reason, and its paying
    // half (the frozen verdict) rides `enemyDefeated.regularOnly`.
    // `enemyDefeatedBy` too: it rides `enemyDefeated.byPeerId`.
    // `enemyParticipants` is deliberately absent: the live half of that
    // ledger is accumulated against locally-seeded enemy positions, so two
    // honest clients can hold it a tick apart and a mismatch here would
    // order a snapshot resync over an EXP bookkeeping detail. The half that
    // MATTERS — the roster frozen at the kill — rides the `enemyDefeated`
    // event, so it is identical everywhere by construction.
    for (const id of Object.keys(state.enemies ?? {}).sort()) {
        const enemy = state.enemies![id];
        for (let i = 0; i < id.length; i++) mix(id.charCodeAt(i));
        mix(enemy.pos.x);
        mix(enemy.pos.y);
        mix(enemy.hp);
        for (let i = 0; i < enemy.dir.length; i++) mix(enemy.dir.charCodeAt(i));
        // WHO it is (doc 51 §3): two rosters that differ only in species
        // are two different floors, and used to hash as one.
        mixText(enemy.species);
        mix(enemy.level);
        mix(enemy.shiny ? 1 : 0);
    }
    for (const id of Object.keys(state.escorts ?? {}).sort()) {
        const escort = state.escorts![id];
        for (const text of [id, escort.missionId, escort.species, escort.dir]) mixText(text);
        mix(escort.level);
        mix(escort.pos.x);
        mix(escort.pos.y);
        mix(escort.hp);
        mix(escort.maxHp);
        mix(escort.defeated === true ? 1 : 0);
    }
    for (const id of Object.keys(state.carriedEscorts ?? {}).sort()) {
        const escort = state.carriedEscorts![id];
        for (const text of [id, escort.missionId, escort.species, escort.dir]) mixText(text);
        mix(escort.level);
        mix(escort.hp);
        mix(escort.maxHp);
    }
    // Sparring state is mixed in ONLY when a match exists. A co-op floor
    // hashes exactly the bytes it always did, so a mixed party (one peer
    // on an older build) still agrees on every co-op run — and the desync
    // detector below covers the match too, since seats, KOs, forfeits and
    // the verdict all have to agree for a result to mean anything.
    if (state.teams !== undefined) {
        for (const peerId of Object.keys(state.teams).sort()) {
            mixText(peerId);
            mixText(state.teams[peerId]);
        }
        const match = state.match;
        if (match) {
            mix(match.game);
            mix(match.startRound);
            for (const peerId of match.seats) mixText(peerId);
            for (const peerId of [...match.fainted].sort()) mixText(peerId);
            for (const peerId of [...match.forfeited].sort()) mixText(peerId);
            for (const team of Object.keys(match.wins).sort()) {
                mixText(team);
                mix(match.wins[team]);
            }
            if (match.result) {
                mixText(match.result.winnerTeam ?? 'draw');
                mixText(match.result.reason);
            }
        }
    }
    return h >>> 0;
}

/**
 * Presence verdict for the round-roster sweep: is this peer really part of
 * THIS floor's fight? 'other-floor' peers are phantoms — they never send
 * intents here, and rounds would stall on them until the AFK backstop
 * (the resume-desync soft-lock).
 */
export function presenceSweepVerdict(
    presence: { location?: PresenceLocation; floor: number } | undefined,
    stateFloor: number,
): 'present' | 'gone' | 'in-hub' | 'other-floor' {
    if (!presence) return 'gone';
    // Any non-dungeon location (the square, the west road, a district)
    // carries a stale floor number — those peers are never part of this
    // floor's fight. Typed on the scene registry's union (doc 32 §6) so a
    // new outdoor map lands in the 'in-hub' branch by construction.
    if (presence.location !== undefined && presence.location !== 'dungeon') return 'in-hub';
    if (presence.floor !== stateFloor) return 'other-floor';
    return 'present';
}
