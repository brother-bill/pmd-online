import type { FloorEvent, FloorEventBody, FloorIntent } from './protocol';
import type { FloorSimState } from './floor-state';
import { currentActor, isEnemyDefeated, isItemClaimed, lockForRoom } from './floor-state';

/**
 * Host-side intent validation (design doc 10 §2): the floor host runs this
 * over incoming intents and broadcasts the produced events. Pure — the
 * transport layer owns clocks, timers, and sending.
 */
export class FloorHost {
    private nextSeq: number;

    constructor(private readonly floor: number, startSeq = 0) {
        this.nextSeq = startSeq + 1;
    }

    /** Resume issuing after host migration (doc 10 §4). */
    resumeFrom(seq: number): void {
        this.nextSeq = seq + 1;
    }

    private emit(body: FloorEventBody): FloorEvent {
        return { seq: this.nextSeq++, floor: this.floor, body };
    }

    /**
     * Validate an intent against the authoritative state.
     * Returns the ordered events to broadcast, or [] when rejected.
     */
    validate(state: FloorSimState, from: string, intent: FloorIntent): FloorEvent[] {
        switch (intent.kind) {
            case 'move': {
                // Locked-room members may only act on their turn (doc 10 §3)
                const peer = state.peers[from];
                const lock = peer ? lockForRoom(state, peer.roomIndex) : undefined;
                if (lock && lock.order.length > 0 && currentActor(lock) !== from) {
                    return [];
                }
                // Tile collision vs other peers (enemies are host-local)
                const occupied = Object.values(state.peers).some(
                    p => p.peerId !== from && p.pos.x === intent.to.x && p.pos.y === intent.to.y,
                );
                if (occupied) return [];
                const events = [this.emit({ kind: 'peerMoved', peerId: from, to: intent.to })];
                if (lock && currentActor(lock) === from) {
                    events.push(this.advanceTurn(state, lock.roomIndex, from));
                }
                return events;
            }

            case 'attack': {
                const peer = state.peers[from];
                const lock = peer ? lockForRoom(state, peer.roomIndex) : undefined;
                if (lock && lock.order.length > 0 && currentActor(lock) !== from) {
                    return [];
                }
                const events = [
                    this.emit({
                        kind: 'peerActed',
                        peerId: from,
                        direction: intent.direction,
                        moveName: intent.moveName,
                    }),
                ];
                if (lock && currentActor(lock) === from) {
                    events.push(this.advanceTurn(state, lock.roomIndex, from));
                }
                return events;
            }

            case 'claimItem':
                // First claim wins; the loser's pickup is rolled back (doc 10 §2)
                if (isItemClaimed(state, intent.at)) return [];
                return [
                    this.emit({
                        kind: 'itemClaimed',
                        peerId: from,
                        at: intent.at,
                        itemKey: intent.itemKey,
                    }),
                ];

            case 'enterRoom': {
                const lock = lockForRoom(state, intent.roomIndex);
                if (!lock) return [];
                if (lock.order.includes(from)) return [];
                // Walk-ins join the rotation at the end of the round (doc 10 §1)
                return [this.emit({ kind: 'peerJoinedRotation', roomIndex: intent.roomIndex, peerId: from })];
            }

            case 'leaveRoom': {
                const lock = lockForRoom(state, intent.roomIndex);
                if (!lock || !lock.order.includes(from)) return [];
                return [this.emit({ kind: 'peerLeftRotation', roomIndex: intent.roomIndex, peerId: from })];
            }

            case 'defeatEnemy':
                // First kill wins (doc 10 §2): the reporter already resolved
                // the KO in its local sim; the host just orders it so every
                // peer removes the same enemy exactly once.
                if (isEnemyDefeated(state, intent.enemyId)) return [];
                return [
                    this.emit({ kind: 'enemyDefeated', enemyId: intent.enemyId, byPeerId: from }),
                ];

            case 'reviveTeammate':
                // In-session co-op revive (doc 10 §5): the reviver consumed
                // their own Reviver Seed locally — inventories are
                // client-authoritative, so the host just orders the event.
                return [
                    this.emit({ kind: 'peerRevived', peerId: intent.targetPeerId, byPeerId: from }),
                ];

            case 'wait': {
                const peer = state.peers[from];
                const lock = peer ? lockForRoom(state, peer.roomIndex) : undefined;
                if (lock && currentActor(lock) === from) {
                    return [this.advanceTurn(state, lock.roomIndex, from)];
                }
                return [];
            }

            default:
                return [];
        }
    }

    /** The host's own sim detected a lock condition (enemy aggro in a room). */
    startCombat(roomIndex: number, order: string[]): FloorEvent {
        return this.emit({ kind: 'combatStarted', roomIndex, order });
    }

    endCombat(roomIndex: number): FloorEvent {
        return this.emit({ kind: 'combatEnded', roomIndex });
    }

    /** The host's sim spawned a reinforcement — every peer replicates it. */
    reinforceEnemy(
        enemyId: string,
        species: string,
        level: number,
        at: { x: number; y: number },
    ): FloorEvent {
        return this.emit({ kind: 'enemyReinforced', enemyId, species, level, at });
    }

    /** Turn timer expiry (doc 10 §3) — the host auto-advances past the actor. */
    timeoutTurn(state: FloorSimState, roomIndex: number): FloorEvent | null {
        const lock = lockForRoom(state, roomIndex);
        if (!lock || lock.order.length === 0) return null;
        return this.advanceTurn(state, roomIndex, currentActor(lock));
    }

    peerLeft(peerId: string): FloorEvent {
        return this.emit({ kind: 'peerLeftFloor', peerId });
    }

    announceHost(hostId: string): FloorEvent {
        return this.emit({ kind: 'hostChanged', hostId });
    }

    stateHashEvent(hash: number): FloorEvent {
        return this.emit({ kind: 'stateHash', hash });
    }

    private advanceTurn(state: FloorSimState, roomIndex: number, after: string): FloorEvent {
        const lock = lockForRoom(state, roomIndex);
        const order = lock?.order ?? [];
        const idx = Math.max(0, order.indexOf(after));
        const nextActor = order.length > 0 ? order[(idx + 1) % order.length] : after;
        return this.emit({ kind: 'combatTurnAdvanced', roomIndex, nextActor });
    }
}

/** Deterministic host election (doc 10 §2): lowest peer id present. */
export function electHost(peerIds: string[]): string {
    return [...peerIds].sort()[0] ?? '';
}
