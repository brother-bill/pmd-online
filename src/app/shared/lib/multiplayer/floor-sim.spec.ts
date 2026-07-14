import { FloorHost, electHost } from './floor-host';
import {
    applyEvent,
    floorStateHash,
    initialFloorState,
    isItemClaimed,
    roundComplete,
    roundLaggards,
    upsertPeer,
} from './floor-state';
import type { FloorSimState } from './floor-state';
import type { FloorEvent } from './protocol';

const HOST = 'aaa-host';
const PEER = 'bbb-peer';

function seedState(): FloorSimState {
    let state = initialFloorState(2, HOST);
    state = { ...state, seq: 0 };
    state = upsertPeer(state, HOST, { x: 5, y: 5 }, 0);
    state = upsertPeer(state, PEER, { x: 6, y: 5 }, 0);
    return state;
}

/** Replay a log through an independent reducer — the doc 11 sim test core. */
function replay(log: FloorEvent[], base: FloorSimState): FloorSimState {
    return log.reduce((state, event) => applyEvent(state, event), base);
}

describe('floor-host arbitration (doc 10 §2/§3, round lockstep)', () => {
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

        record(host.validate(authoritative, PEER, { kind: 'move', to: { x: 7, y: 5 }, roomIndex: 0 }));
        record(host.validate(authoritative, HOST, { kind: 'claimItem', at: { x: 3, y: 3 }, itemKey: 'oran_berry' }));
        record(host.validate(authoritative, HOST, { kind: 'attack', direction: 'right', moveName: 'Tackle' }));

        const simA = replay(log, seedState());
        const simB = replay(log, seedState());
        expect(floorStateHash(simA)).toBe(floorStateHash(simB));
        expect(floorStateHash(simA)).toBe(floorStateHash(authoritative));
        expect(simA.peers[PEER].pos).toEqual({ x: 7, y: 5 });
        // Both acted → the host appended roundAdvanced and spends reset
        expect(simA.round).toBe(1);
        expect(simA.peers[HOST].spent).toBe(0);
        expect(simA.peers[PEER].spent).toBe(0);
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

    it('round lockstep: players act in any order, second action waits for the round', () => {
        const host = new FloorHost(2);
        let state = seedState();

        // PEER acts first (order-free within the round)
        for (const event of host.validate(state, PEER, { kind: 'move', to: { x: 7, y: 5 } })) {
            state = applyEvent(state, event);
        }
        expect(state.peers[PEER].spent).toBe(1);
        expect(roundComplete(state)).toBe(false);

        // PEER's second action this round is rejected — allowance spent
        expect(host.validate(state, PEER, { kind: 'move', to: { x: 8, y: 5 } })).toEqual([]);
        expect(host.validate(state, PEER, { kind: 'attack', direction: 'up', moveName: 'Tackle' })).toEqual([]);

        // HOST completes the round → roundAdvanced resets everyone
        const events = host.validate(state, HOST, { kind: 'wait' });
        expect(events.map(e => e.body.kind)).toEqual(['peerWaited', 'roundAdvanced']);
        for (const event of events) state = applyEvent(state, event);
        expect(state.round).toBe(1);
        expect(roundLaggards(state)).toHaveLength(2);

        // New round: PEER may act again
        expect(
            host.validate(state, PEER, { kind: 'move', to: { x: 8, y: 5 } }).length,
        ).toBeGreaterThan(0);
    });

    it('doubled travel speed grants two actions per round', () => {
        const host = new FloorHost(2);
        let state = seedState();

        for (const event of host.validate(state, PEER, { kind: 'move', to: { x: 7, y: 5 }, spd: 2 })) {
            state = applyEvent(state, event);
        }
        // Second action allowed for the agile player
        const second = host.validate(state, PEER, { kind: 'move', to: { x: 8, y: 5 }, spd: 2 });
        expect(second.length).toBeGreaterThan(0);
        for (const event of second) state = applyEvent(state, event);
        expect(state.peers[PEER].spent).toBe(2);
        // Third is rejected
        expect(host.validate(state, PEER, { kind: 'move', to: { x: 9, y: 5 }, spd: 2 })).toEqual([]);
        // HOST (allowance 1) closes the round
        const events = host.validate(state, HOST, { kind: 'wait' });
        expect(events.map(e => e.body.kind)).toContain('roundAdvanced');
    });

    it('round timer: laggards are auto-waited; repeat offenders are dropped', () => {
        const host = new FloorHost(2);
        let state = seedState();

        const timeoutRound = () => {
            // HOST acts, PEER stalls, the timer fires
            for (const event of host.validate(state, HOST, { kind: 'wait' })) {
                state = applyEvent(state, event);
            }
            for (const event of host.timeoutRound(state)) {
                state = applyEvent(state, event);
            }
        };

        timeoutRound();
        expect(state.round).toBe(1);
        expect(state.peers[PEER]).toBeDefined();
        timeoutRound();
        expect(state.round).toBe(2);
        expect(state.peers[PEER]).toBeDefined();
        // Third consecutive miss → dropped from the floor
        timeoutRound();
        expect(state.peers[PEER]).toBeUndefined();
        // ...and the round no longer waits on them
        for (const event of host.validate(state, HOST, { kind: 'wait' })) {
            state = applyEvent(state, event);
        }
        expect(state.round).toBe(4);
    });

    it('an intent from a laggard resets their missed-round count', () => {
        const host = new FloorHost(2);
        let state = seedState();

        for (let round = 0; round < 4; round++) {
            for (const event of host.validate(state, HOST, { kind: 'wait' })) {
                state = applyEvent(state, event);
            }
            if (round % 2 === 0) {
                // PEER stalls this round — timer waits them
                for (const event of host.timeoutRound(state)) {
                    state = applyEvent(state, event);
                }
            } else {
                // PEER acts — miss counter resets
                for (const event of host.validate(state, PEER, { kind: 'wait' })) {
                    state = applyEvent(state, event);
                }
            }
        }
        expect(state.peers[PEER]).toBeDefined();
    });

    it('rejects moves onto occupied tiles', () => {
        const host = new FloorHost(2);
        const state = seedState();
        expect(host.validate(state, PEER, { kind: 'move', to: { x: 5, y: 5 } })).toEqual([]);
    });

    it('item first-claim: the second claimant is rejected and claims cost no action', () => {
        const host = new FloorHost(2);
        let state = seedState();
        const first = host.validate(state, HOST, { kind: 'claimItem', at: { x: 2, y: 2 }, itemKey: 'apple_red' });
        expect(first).toHaveLength(1);
        for (const event of first) state = applyEvent(state, event);
        expect(isItemClaimed(state, { x: 2, y: 2 })).toBe(true);
        expect(state.peers[HOST].spent).toBe(0);
        expect(
            host.validate(state, PEER, { kind: 'claimItem', at: { x: 2, y: 2 }, itemKey: 'apple_red' }),
        ).toEqual([]);
    });

    it('move intents carry roomIndex into shared peer state', () => {
        const host = new FloorHost(2);
        let state = seedState();
        for (const event of host.validate(state, HOST, { kind: 'move', to: { x: 5, y: 6 }, roomIndex: 4 })) {
            state = applyEvent(state, event);
        }
        expect(state.peers[HOST].roomIndex).toBe(4);
        for (const event of host.validate(state, PEER, { kind: 'move', to: { x: 6, y: 6 }, roomIndex: 0xff })) {
            state = applyEvent(state, event);
        }
        expect(state.peers[PEER].roomIndex).toBe(0xff);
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

    it('ignores stale/duplicate events; state hashes never consume a seq', () => {
        let state = seedState();
        const host = new FloorHost(2);
        const [move] = host.validate(state, PEER, { kind: 'move', to: { x: 7, y: 5 } });
        state = applyEvent(state, move);
        const replayed = applyEvent(state, move);
        expect(replayed).toBe(state); // strict same reference — no-op

        // A hash event reuses the current seq: applying later real events
        // must NOT look like a gap (this bug caused snapshot-request spam)
        const hash = host.stateHashEvent(floorStateHash(state));
        expect(hash.seq).toBe(state.seq);
        // HOST still has allowance this round — its next real event must
        // continue the seq stream with no hash-shaped hole in it
        const [next] = host.validate(state, HOST, { kind: 'attack', direction: 'up', moveName: 'Tackle' });
        expect(next.seq).toBe(state.seq + 1);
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

    it('a throw spends the action and replays for peers', () => {
        const host = new FloorHost(2);
        let state = seedState();
        const events = host.validate(state, PEER, {
            kind: 'throwItem',
            direction: 'left',
            itemKey: 'rock_brown',
        });
        expect(events.map(e => e.body.kind)).toEqual(['peerThrew', 'peerWaited']);
        for (const event of events) state = applyEvent(state, event);
        expect(state.peers[PEER].spent).toBe(1);
        expect(host.validate(state, PEER, { kind: 'wait' })).toEqual([]);
    });
});
