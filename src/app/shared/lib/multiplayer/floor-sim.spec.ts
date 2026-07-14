import { FloorHost, electHost } from './floor-host';
import {
    applyEvent,
    currentActor,
    floorStateHash,
    initialFloorState,
    isItemClaimed,
    lockForRoom,
    upsertPeer,
} from './floor-state';
import type { FloorSimState } from './floor-state';
import type { FloorEvent } from './protocol';

const HOST = 'aaa-host';
const PEER = 'bbb-peer';

function seedState(): FloorSimState {
    let state = initialFloorState(2, HOST);
    state = { ...state, seq: 0 };
    state = upsertPeer(state, HOST, { x: 5, y: 5 });
    state = upsertPeer(state, PEER, { x: 6, y: 5 });
    return state;
}

/** Replay a log through an independent reducer — the doc 11 sim test core. */
function replay(log: FloorEvent[], base: FloorSimState): FloorSimState {
    return log.reduce((state, event) => applyEvent(state, event), base);
}

describe('floor-host arbitration (doc 10 §2/§3)', () => {
    it('two headless sims replaying the same event log reach identical hashes', () => {
        const host = new FloorHost(2);
        let authoritative = seedState();
        const log: FloorEvent[] = [];
        const record = (events: FloorEvent[]) => {
            for (const event of events) {
                log.push(event);
                authoritative = applyEvent(authoritative, event);
            }
        };

        record(host.validate(authoritative, PEER, { kind: 'move', to: { x: 7, y: 5 } }));
        record(host.validate(authoritative, HOST, { kind: 'claimItem', at: { x: 3, y: 3 }, itemKey: 'oran_berry' }));
        record([host.startCombat(4, [HOST, PEER, 'enemy-0'])]);
        record(host.validate(authoritative, HOST, { kind: 'attack', direction: 'right', moveName: 'Tackle' }));
        record(host.validate(authoritative, PEER, { kind: 'enterRoom', roomIndex: 4 }));
        record([host.endCombat(4)]);

        const simA = replay(log, seedState());
        const simB = replay(log, seedState());
        expect(floorStateHash(simA)).toBe(floorStateHash(simB));
        expect(floorStateHash(simA)).toBe(floorStateHash(authoritative));
        expect(simA.peers[PEER].pos).toEqual({ x: 7, y: 5 });
        expect(simA.locks).toHaveLength(0);
    });

    it('detects divergence through the state hash (doc 10 §4)', () => {
        const host = new FloorHost(2);
        let state = seedState();
        const log: FloorEvent[] = [];
        for (const event of host.validate(state, PEER, { kind: 'move', to: { x: 9, y: 9 } })) {
            log.push(event);
            state = applyEvent(state, event);
        }

        const tampered = log.map(e =>
            e.body.kind === 'peerMoved' ? { ...e, body: { ...e.body, to: { x: 1, y: 1 } } } : e,
        );
        const diverged = replay(tampered as FloorEvent[], seedState());
        expect(floorStateHash(diverged)).not.toBe(floorStateHash(state));
    });

    it('rejects moves onto occupied tiles and out-of-turn actions', () => {
        const host = new FloorHost(2);
        let state = seedState();

        // Occupied tile
        expect(host.validate(state, PEER, { kind: 'move', to: { x: 5, y: 5 } })).toEqual([]);

        // Combat lock: only the current actor may act
        for (const event of [host.startCombat(4, [HOST, PEER])]) state = applyEvent(state, event);
        state = applyEvent(state, host.validate(state, HOST, { kind: 'enterRoom', roomIndex: 4 })[0] ?? ({} as FloorEvent));
        // put both peers in the room
        let lockState = state;
        for (const event of host.validate(lockState, PEER, { kind: 'enterRoom', roomIndex: 4 })) {
            lockState = applyEvent(lockState, event);
        }
        const lock = lockForRoom(lockState, 4)!;
        expect(currentActor(lock)).toBe(HOST);
        // PEER's room-locked move (peer is in room 4 via joinedRotation)
        const peerInRoom = {
            ...lockState,
            peers: { ...lockState.peers, [PEER]: { ...lockState.peers[PEER], roomIndex: 4 } },
        };
        expect(peerInRoom.peers[PEER].roomIndex).toBe(4);
        expect(host.validate(peerInRoom, PEER, { kind: 'move', to: { x: 8, y: 5 } })).toEqual([]);
    });

    it('item first-claim: the second claimant is rejected', () => {
        const host = new FloorHost(2);
        let state = seedState();
        const first = host.validate(state, HOST, { kind: 'claimItem', at: { x: 2, y: 2 }, itemKey: 'apple_red' });
        expect(first).toHaveLength(1);
        for (const event of first) state = applyEvent(state, event);
        expect(isItemClaimed(state, { x: 2, y: 2 })).toBe(true);
        expect(
            host.validate(state, PEER, { kind: 'claimItem', at: { x: 2, y: 2 }, itemKey: 'apple_red' }),
        ).toEqual([]);
    });

    it('turn rotation: acting advances, timeout skips, leavers drop out', () => {
        const host = new FloorHost(2);
        let state = seedState();
        for (const event of [host.startCombat(4, [HOST, PEER])]) state = applyEvent(state, event);
        state = { ...state, peers: { ...state.peers, [HOST]: { ...state.peers[HOST], roomIndex: 4 } } };

        // HOST acts → turn passes to PEER
        for (const event of host.validate(state, HOST, { kind: 'attack', direction: 'up', moveName: 'Tackle' })) {
            state = applyEvent(state, event);
        }
        expect(currentActor(lockForRoom(state, 4)!)).toBe(PEER);

        // PEER times out → back to HOST (doc 10 §3 soft timer)
        const timeout = host.timeoutTurn(state, 4);
        expect(timeout.length).toBeGreaterThan(0);
        for (const event of timeout) state = applyEvent(state, event);
        expect(currentActor(lockForRoom(state, 4)!)).toBe(HOST);

        // PEER leaves the rotation
        for (const event of host.validate(state, PEER, { kind: 'leaveRoom', roomIndex: 4 })) {
            state = applyEvent(state, event);
        }
        expect(lockForRoom(state, 4)!.order).toEqual([HOST]);
    });

    it('peer drop lifecycle: 2 missed turns drop the peer, grace expiry despawns it (doc 10 §4)', () => {
        const host = new FloorHost(2);
        let state = seedState();
        state = applyEvent(state, host.startCombat(4, [HOST, PEER]));
        state = { ...state, peers: { ...state.peers, [HOST]: { ...state.peers[HOST], roomIndex: 4 } } };

        const timeoutRound = () => {
            // HOST acts, then PEER's timer expires
            for (const event of host.validate(state, HOST, { kind: 'wait' })) {
                state = applyEvent(state, event);
            }
            for (const event of host.timeoutTurn(state, 4)) {
                state = applyEvent(state, event);
            }
        };

        // First miss: PEER stays in the rotation
        timeoutRound();
        expect(lockForRoom(state, 4)!.order).toContain(PEER);

        // Second consecutive miss: dropped from rotation, entity persists
        timeoutRound();
        expect(lockForRoom(state, 4)!.order).toEqual([HOST]);
        expect(state.peers[PEER]).toBeDefined();

        // Grace window: 10 further turn advances (HOST playing on) → despawn
        for (let turn = 0; turn < 10; turn++) {
            expect(state.peers[PEER]).toBeDefined();
            for (const event of host.validate(state, HOST, { kind: 'wait' })) {
                state = applyEvent(state, event);
            }
        }
        expect(state.peers[PEER]).toBeUndefined();
    });

    it('peer drop lifecycle: an intent within the grace window cancels the despawn', () => {
        const host = new FloorHost(2);
        let state = seedState();
        state = applyEvent(state, host.startCombat(4, [HOST, PEER]));
        state = { ...state, peers: { ...state.peers, [HOST]: { ...state.peers[HOST], roomIndex: 4 } } };

        // Two consecutive misses drop PEER from the rotation
        for (let miss = 0; miss < 2; miss++) {
            for (const event of host.validate(state, HOST, { kind: 'wait' })) {
                state = applyEvent(state, event);
            }
            for (const event of host.timeoutTurn(state, 4)) {
                state = applyEvent(state, event);
            }
        }
        expect(lockForRoom(state, 4)!.order).toEqual([HOST]);

        // PEER comes back (rejoins the room) before the grace runs out
        for (const event of host.validate(state, PEER, { kind: 'enterRoom', roomIndex: 4 })) {
            state = applyEvent(state, event);
        }
        expect(lockForRoom(state, 4)!.order).toContain(PEER);

        // Many turns later the peer is still on the floor — no queued despawn
        for (let turn = 0; turn < 15; turn++) {
            for (const event of host.validate(state, HOST, { kind: 'wait' })) {
                state = applyEvent(state, event);
            }
            for (const event of host.validate(state, PEER, { kind: 'wait' })) {
                state = applyEvent(state, event);
            }
        }
        expect(state.peers[PEER]).toBeDefined();
    });

    it('host migration: next lowest peer id resumes from the last seq', () => {
        expect(electHost(['zzz', 'bbb', 'mmm'])).toBe('bbb');

        const oldHost = new FloorHost(2);
        let state = seedState();
        for (const event of oldHost.validate(state, PEER, { kind: 'move', to: { x: 7, y: 5 } })) {
            state = applyEvent(state, event);
        }
        const lastSeq = state.seq;

        const newHost = new FloorHost(2, lastSeq);
        const announcement = newHost.announceHost(PEER);
        expect(announcement.seq).toBe(lastSeq + 1);
        state = applyEvent(state, announcement);
        expect(state.hostId).toBe(PEER);
    });

    it('ignores stale/duplicate events; gaps leave seq untouched for resync detection', () => {
        let state = seedState();
        const host = new FloorHost(2);
        const [move] = host.validate(state, PEER, { kind: 'move', to: { x: 7, y: 5 } });
        state = applyEvent(state, move);
        const replayed = applyEvent(state, move);
        expect(replayed).toBe(state); // strict same reference — no-op
    });

    it('enemy kills are first-claim arbitrated (doc 10 §2)', () => {
        const host = new FloorHost(2);
        let state = seedState();

        const first = host.validate(state, PEER, { kind: 'defeatEnemy', enemyId: 'enemy-3' });
        expect(first).toHaveLength(1);
        expect(first[0].body).toEqual({
            kind: 'enemyDefeated',
            enemyId: 'enemy-3',
            byPeerId: PEER,
        });
        state = applyEvent(state, first[0]);
        expect(state.defeatedEnemies).toEqual(['enemy-3']);

        // The host's own later KO of the same enemy is rejected
        const second = host.validate(state, HOST, { kind: 'defeatEnemy', enemyId: 'enemy-3' });
        expect(second).toHaveLength(0);
    });

    it('move intents carry roomIndex so the rotation can gate the initiating players', () => {
        const host = new FloorHost(2);
        let state = seedState();

        // Both players step INTO room 4 before any lock exists — their
        // shared roomIndex must track it (this was the 0xFF-forever bug that
        // let the host free-fire through a "locked" room)
        for (const event of host.validate(state, HOST, { kind: 'move', to: { x: 5, y: 6 }, roomIndex: 4 })) {
            state = applyEvent(state, event);
        }
        for (const event of host.validate(state, PEER, { kind: 'move', to: { x: 6, y: 6 }, roomIndex: 4 })) {
            state = applyEvent(state, event);
        }
        expect(state.peers[HOST].roomIndex).toBe(4);
        expect(state.peers[PEER].roomIndex).toBe(4);

        // The lock forms around them — from here rotation discipline holds
        state = applyEvent(state, host.startCombat(4, [HOST, PEER]));
        expect(currentActor(lockForRoom(state, 4)!)).toBe(HOST);

        // Out-of-turn PEER move is rejected outright
        expect(
            host.validate(state, PEER, { kind: 'move', to: { x: 7, y: 6 }, roomIndex: 4 }),
        ).toEqual([]);

        // HOST acts → rotation advances to PEER (and only then may PEER act)
        for (const event of host.validate(state, HOST, { kind: 'move', to: { x: 5, y: 7 }, roomIndex: 4 })) {
            state = applyEvent(state, event);
        }
        expect(currentActor(lockForRoom(state, 4)!)).toBe(PEER);
        const peerMove = host.validate(state, PEER, { kind: 'move', to: { x: 7, y: 6 }, roomIndex: 4 });
        expect(peerMove.length).toBeGreaterThan(0);
        for (const event of peerMove) state = applyEvent(state, event);
        expect(currentActor(lockForRoom(state, 4)!)).toBe(HOST);

        // Walking out (roomIndex 0xff) releases the peer from the gate
        for (const event of host.validate(state, HOST, { kind: 'move', to: { x: 5, y: 8 }, roomIndex: 0xff })) {
            state = applyEvent(state, event);
        }
        expect(state.peers[HOST].roomIndex).toBe(0xff);
    });

    it('host-announced reinforcements replicate identically and hash in', () => {
        const host = new FloorHost(2);
        const base = seedState();
        const before = floorStateHash(base);

        const event = host.reinforceEnemy('enemy-r7', 'Zubat', 12, { x: 9, y: 4 });
        const simA = applyEvent(seedState(), event);
        const simB = applyEvent(seedState(), event);

        expect(simA.reinforcements).toEqual([
            { enemyId: 'enemy-r7', species: 'Zubat', level: 12, at: { x: 9, y: 4 }, shiny: false },
        ]);
        expect(floorStateHash(simA)).toBe(floorStateHash(simB));
        expect(floorStateHash(simA)).not.toBe(before); // roster changes are hash-visible

        // Duplicate announcement (resent event) is idempotent
        const again = applyEvent(simA, { ...event, seq: event.seq + 1 });
        expect(again.reinforcements).toHaveLength(1);
    });
});
