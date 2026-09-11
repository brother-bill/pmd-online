import type { FloorEvent, GridPos } from './protocol';
import { chebyshev } from '../dungeon/grid-util';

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
}

/** Live host-authoritative enemy state (position/facing/hp), by enemy id. */
export interface EnemyLiveState {
    pos: GridPos;
    dir: string;
    /** -1 until the host has broadcast an authoritative HP for this enemy. */
    hp: number;
}

export interface FloorSimState {
    floor: number;
    /** Last applied event seq — gap detection triggers a resync request. */
    seq: number;
    hostId: string;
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
    /** First-claim item arbitration: "x,y" keys already claimed. */
    claimedItems: string[];
    /** Enemy lifecycle (doc 10 §2): first-kill arbitration, ordered by the host. */
    defeatedEnemies: string[];
    reinforcements: EnemyReinforcement[];
    /** Enemy live sync (host-ordered) — snapshots carry it so late joiners
     *  and migrated hosts resume from replicated positions/HP. Missing on
     *  older peers' snapshots reads as empty. */
    enemies?: Record<string, EnemyLiveState>;
}

export function initialFloorState(floor: number, hostId: string): FloorSimState {
    return {
        floor,
        seq: 0,
        hostId,
        peers: {},
        round: 0,
        freeMoves: 0,
        claimedItems: [],
        defeatedEnemies: [],
        reinforcements: [],
        enemies: {},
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
 */
export function seedEnemies(
    state: FloorSimState,
    entries: { enemyId: string; pos: GridPos; dir: string }[],
): FloorSimState {
    const enemies = { ...(state.enemies ?? {}) };
    for (const entry of entries) {
        if (state.defeatedEnemies.includes(entry.enemyId)) continue;
        const prev = enemies[entry.enemyId];
        enemies[entry.enemyId] = {
            // An already-replicated position (snapshot/event) wins the seed
            pos: prev && prev.pos.x >= 0 ? prev.pos : { ...entry.pos },
            dir: prev?.dir ?? entry.dir,
            hp: prev?.hp ?? -1,
        };
    }
    return { ...state, enemies };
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
    for (const peer of Object.values(state.peers)) {
        const near = enemies.some(
            e =>
                chebyshev(e.pos, peer.pos) <=
                DANGER_RANGE_TILES,
        );
        if (near) inDanger.add(peer.peerId);
    }
    return inDanger;
}

/** Clamp a reported actions-per-round allowance to something sane. */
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

/**
 * Peers the current round is gated on (doc 10 §3, danger-scoped rounds
 * 2026-07-15): everyone in combat range of an enemy, plus anyone who has
 * spent an action this round (attacking from outside the danger radius
 * engages you). Players who are neither fight nor wait — they move freely.
 */
export function engagedPeers(state: FloorSimState): Set<string> {
    const engaged = peersInDanger(state);
    for (const peer of Object.values(state.peers)) {
        if (peer.spent > 0) engaged.add(peer.peerId);
    }
    return engaged;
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
    const peers = Object.values(state.peers);
    if (peers.length === 0) return false;
    const engaged = engagedPeers(state);
    if (engaged.size > 0) {
        return peers
            .filter(p => engaged.has(p.peerId))
            .every(p => p.spent >= p.allowance);
    }
    return (state.freeMoves ?? 0) >= peers.length;
}

/** Peer ids the round is actually waiting on (round HUD + timeouts). */
export function roundLaggards(state: FloorSimState): string[] {
    const engaged = engagedPeers(state);
    return Object.values(state.peers)
        .filter(p => engaged.has(p.peerId) && p.spent < p.allowance)
        .map(p => p.peerId);
}

function itemKeyAt(at: GridPos): string {
    return `${at.x},${at.y}`;
}

export function isItemClaimed(state: FloorSimState, at: GridPos): boolean {
    return state.claimedItems.includes(itemKeyAt(at));
}

export function isEnemyDefeated(state: FloorSimState, enemyId: string): boolean {
    return state.defeatedEnemies.includes(enemyId);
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
        case 'peerMoved': {
            // In-place reports (spawn announcement, room-index refresh, a
            // rejoining peer) are free — only an actual tile change spends
            // the round action. Without this, the floor-entry position
            // report burned everyone's first-round allowance and rounds
            // advanced before anyone had really moved.
            const prev = next.peers[body.peerId];
            const changed =
                prev !== undefined &&
                (prev.pos.x !== body.to.x || prev.pos.y !== body.to.y);
            // Danger-scoped spending (2026-07-15): a step only costs a
            // round action while its mover starts IN combat range (so
            // fleeing costs turns but exploring is free). Free steps are
            // counted so the no-combat world can still tick.
            const inCombat = peersInDanger(state).has(body.peerId);
            const moved = upsertPeer(next, body.peerId, body.to, body.roomIndex);
            if (!changed) return moved;
            // A host-ordered reposition (teammate swap) is not the peer's
            // own action — never charge their allowance for it
            if (body.free) return moved;
            if (inCombat) return spendAction(moved, body.peerId, body.spd);
            return { ...moved, freeMoves: (moved.freeMoves ?? 0) + 1 };
        }

        case 'peerActed':
            // combat resolution is local-deterministic; position unchanged
            return spendAction(next, body.peerId, body.spd);

        case 'peerWaited':
            return spendAction(next, body.peerId, body.spd);

        case 'roundAdvanced': {
            const peers: Record<string, FloorPeerState> = {};
            for (const [id, p] of Object.entries(next.peers)) {
                peers[id] = { ...p, spent: 0 };
            }
            return { ...next, round: body.round, peers, freeMoves: 0 };
        }

        case 'itemClaimed': {
            const key = itemKeyAt(body.at);
            if (next.claimedItems.includes(key)) return next;
            return { ...next, claimedItems: [...next.claimedItems, key] };
        }

        case 'itemDropped': {
            // A fresh drop makes the tile pickable again — the claim that
            // retired the PREVIOUS item there must not block it.
            const key = itemKeyAt(body.at);
            if (!next.claimedItems.includes(key)) return next;
            return { ...next, claimedItems: next.claimedItems.filter(k => k !== key) };
        }

        case 'peerLeftFloor': {
            const peers = { ...next.peers };
            delete peers[body.peerId];
            return { ...next, peers };
        }

        case 'enemyDefeated': {
            if (next.defeatedEnemies.includes(body.enemyId)) return next;
            const enemies = { ...(next.enemies ?? {}) };
            delete enemies[body.enemyId];
            return {
                ...next,
                defeatedEnemies: [...next.defeatedEnemies, body.enemyId],
                enemies,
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
            return {
                ...next,
                enemies: {
                    ...(next.enemies ?? {}),
                    [body.enemyId]: {
                        pos,
                        dir: body.direction,
                        hp: prev?.hp ?? -1,
                    },
                },
            };
        }

        case 'enemyHpSet': {
            const prev = (next.enemies ?? {})[body.enemyId];
            return {
                ...next,
                enemies: {
                    ...(next.enemies ?? {}),
                    [body.enemyId]: {
                        pos: prev?.pos ?? { x: -1, y: -1 },
                        dir: prev?.dir ?? 'down',
                        hp: body.hp,
                    },
                },
            };
        }

        case 'enemyReinforced':
            if (next.reinforcements.some(r => r.enemyId === body.enemyId)) return next;
            return {
                ...next,
                reinforcements: [
                    ...next.reinforcements,
                    {
                        enemyId: body.enemyId,
                        species: body.species,
                        level: body.level,
                        at: { ...body.at },
                        shiny: body.shiny === true,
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
                    },
                },
            };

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
export function floorStateHash(state: FloorSimState): number {
    let h = 2166136261;
    const mix = (n: number) => {
        h = Math.imul(h ^ n, 16777619);
    };
    mix(state.floor);
    mix(state.round);
    mix(state.freeMoves ?? 0);
    for (const peerId of Object.keys(state.peers).sort()) {
        const peer = state.peers[peerId];
        for (let i = 0; i < peerId.length; i++) mix(peerId.charCodeAt(i));
        mix(peer.pos.x);
        mix(peer.pos.y);
        mix(peer.roomIndex);
        mix(peer.spent);
        mix(peer.allowance);
    }
    for (const key of [...state.claimedItems].sort()) {
        for (let i = 0; i < key.length; i++) mix(key.charCodeAt(i));
    }
    for (const id of [...state.defeatedEnemies].sort()) {
        for (let i = 0; i < id.length; i++) mix(id.charCodeAt(i));
    }
    for (const r of [...state.reinforcements].sort((a, b) =>
        a.enemyId < b.enemyId ? -1 : a.enemyId > b.enemyId ? 1 : 0,
    )) {
        for (let i = 0; i < r.enemyId.length; i++) mix(r.enemyId.charCodeAt(i));
        mix(r.level);
        mix(r.at.x);
        mix(r.at.y);
    }
    for (const id of Object.keys(state.enemies ?? {}).sort()) {
        const enemy = state.enemies![id];
        for (let i = 0; i < id.length; i++) mix(id.charCodeAt(i));
        mix(enemy.pos.x);
        mix(enemy.pos.y);
        mix(enemy.hp);
        for (let i = 0; i < enemy.dir.length; i++) mix(enemy.dir.charCodeAt(i));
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
    presence: { location?: 'hub' | 'dungeon' | 'plot'; floor: number } | undefined,
    stateFloor: number,
): 'present' | 'gone' | 'in-hub' | 'other-floor' {
    if (!presence) return 'gone';
    // Any non-dungeon location (square, west-road plot) carries a stale
    // floor number — those peers are never part of this floor's fight.
    if (presence.location !== undefined && presence.location !== 'dungeon') return 'in-hub';
    if (presence.floor !== stateFloor) return 'other-floor';
    return 'present';
}
