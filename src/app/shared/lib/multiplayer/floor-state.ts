import type { FloorEvent, GridPos } from './protocol';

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
}

export interface CombatLock {
    roomIndex: number;
    /** Turn rotation: players by join order, then enemies (doc 10 §3). */
    order: string[];
    turnIndex: number;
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
    /** First-claim item arbitration: "x,y" keys already claimed. */
    claimedItems: string[];
    locks: CombatLock[];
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
        claimedItems: [],
        locks: [],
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
    return {
        ...state,
        peers: {
            ...state.peers,
            [peerId]: {
                peerId,
                pos,
                // Movers report their room (all clients share the same seeded
                // geometry) — without it the rotation gate reads 0xFF forever
                roomIndex: roomIndex ?? state.peers[peerId]?.roomIndex ?? 0xff,
            },
        },
    };
}

function itemKeyAt(at: GridPos): string {
    return `${at.x},${at.y}`;
}

export function isItemClaimed(state: FloorSimState, at: GridPos): boolean {
    return state.claimedItems.includes(itemKeyAt(at));
}

export function lockForRoom(state: FloorSimState, roomIndex: number): CombatLock | undefined {
    return state.locks.find(l => l.roomIndex === roomIndex);
}

export function isEnemyDefeated(state: FloorSimState, enemyId: string): boolean {
    return state.defeatedEnemies.includes(enemyId);
}

export function currentActor(lock: CombatLock): string {
    return lock.order[lock.turnIndex % lock.order.length];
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
        case 'peerMoved':
            return upsertPeer(next, body.peerId, body.to, body.roomIndex);

        case 'peerActed':
            return next; // combat resolution is local-deterministic; position unchanged

        case 'itemClaimed': {
            const key = itemKeyAt(body.at);
            if (next.claimedItems.includes(key)) return next;
            return { ...next, claimedItems: [...next.claimedItems, key] };
        }

        case 'combatStarted':
            if (lockForRoom(next, body.roomIndex)) return next;
            return {
                ...next,
                locks: [...next.locks, { roomIndex: body.roomIndex, order: [...body.order], turnIndex: 0 }],
            };

        case 'combatTurnAdvanced':
            return {
                ...next,
                locks: next.locks.map(lock =>
                    lock.roomIndex === body.roomIndex
                        ? {
                              ...lock,
                              turnIndex:
                                  (lock.order.indexOf(body.nextActor) + lock.order.length) %
                                  lock.order.length,
                          }
                        : lock,
                ),
            };

        case 'peerJoinedRotation':
            return {
                ...next,
                locks: next.locks.map(lock =>
                    lock.roomIndex === body.roomIndex && !lock.order.includes(body.peerId)
                        ? { ...lock, order: [...lock.order, body.peerId] }
                        : lock,
                ),
                peers: next.peers[body.peerId]
                    ? {
                          ...next.peers,
                          [body.peerId]: { ...next.peers[body.peerId], roomIndex: body.roomIndex },
                      }
                    : next.peers,
            };

        case 'peerLeftRotation':
            return {
                ...next,
                locks: next.locks.map(lock =>
                    lock.roomIndex === body.roomIndex
                        ? {
                              ...lock,
                              order: lock.order.filter(id => id !== body.peerId),
                              turnIndex: lock.turnIndex % Math.max(1, lock.order.length - 1),
                          }
                        : lock,
                ),
            };

        case 'combatEnded':
            return { ...next, locks: next.locks.filter(l => l.roomIndex !== body.roomIndex) };

        case 'peerLeftFloor': {
            const peers = { ...next.peers };
            delete peers[body.peerId];
            return {
                ...next,
                peers,
                locks: next.locks.map(lock => ({
                    ...lock,
                    order: lock.order.filter(id => id !== body.peerId),
                })),
            };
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
            return {
                ...next,
                enemies: {
                    ...(next.enemies ?? {}),
                    [body.enemyId]: {
                        pos: body.action === 'move' && body.to ? { ...body.to } : prev?.pos ?? { x: -1, y: -1 },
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
            };

        case 'hostChanged':
            return { ...next, hostId: body.hostId };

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
    for (const peerId of Object.keys(state.peers).sort()) {
        const peer = state.peers[peerId];
        for (let i = 0; i < peerId.length; i++) mix(peerId.charCodeAt(i));
        mix(peer.pos.x);
        mix(peer.pos.y);
        mix(peer.roomIndex);
    }
    for (const key of [...state.claimedItems].sort()) {
        for (let i = 0; i < key.length; i++) mix(key.charCodeAt(i));
    }
    for (const lock of [...state.locks].sort((a, b) => a.roomIndex - b.roomIndex)) {
        mix(lock.roomIndex);
        mix(lock.turnIndex);
        for (const id of lock.order) for (let i = 0; i < id.length; i++) mix(id.charCodeAt(i));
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
