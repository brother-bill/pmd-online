import { FloorHost } from './floor-host';
import {
    applyEvent,
    floorStateHash,
    initialFloorState,
    isItemClaimed,
    presenceSweepVerdict,
    upsertPeer,
} from './floor-state';
import type { FloorSimState } from './floor-state';
import type { FloorEvent } from './protocol';
import { SWEEP_STRIKES_GONE, SWEEP_STRIKES_HUB, SWEEP_STRIKES_OTHER_FLOOR } from './protocol';

const HOST = 'aaa-host';
const PEER = 'bbb-peer';

function seedState(): FloorSimState {
    let state = initialFloorState(2, HOST);
    state = upsertPeer(state, HOST, { x: 5, y: 5 }, 0);
    state = upsertPeer(state, PEER, { x: 6, y: 5 }, 0);
    return state;
}

function replay(log: FloorEvent[], base: FloorSimState): FloorSimState {
    return log.reduce((state, event) => applyEvent(state, event), base);
}

/**
 * Bag → floor scatter (Trip trap, full-bag swap). Before 2026-07-27 the drop
 * existed only on the dropper's client: teammates saw an empty tile and could
 * never pick the stack up.
 */
describe('dropItem replication (doc 10 §2)', () => {
    it('orders a drop for the party and stays hash-identical on replay', () => {
        const host = new FloorHost(2);
        let state = seedState();
        const log: FloorEvent[] = [];
        for (const event of host.validate(state, PEER, {
            kind: 'dropItem',
            at: { x: 9, y: 4 },
            itemKey: 'oran_berry',
        })) {
            log.push(event);
            state = applyEvent(state, event);
        }

        expect(log.map(e => e.body.kind)).toEqual(['itemDropped']);
        expect(floorStateHash(replay(log, seedState()))).toBe(floorStateHash(state));
    });

    it('costs the dropper no round action — the step that caused it already paid', () => {
        const host = new FloorHost(2);
        let state = seedState();
        for (const event of host.validate(state, PEER, {
            kind: 'dropItem',
            at: { x: 9, y: 4 },
            itemKey: 'oran_berry',
        })) {
            state = applyEvent(state, event);
        }
        expect(state.peers[PEER].spent).toBe(0);
        expect(state.round).toBe(0);
    });

    it('clears a stale claim so the fresh drop is pickable again', () => {
        const host = new FloorHost(2);
        let state = seedState();
        const at = { x: 9, y: 4 };

        // Someone already looted this tile earlier in the run
        for (const event of host.validate(state, HOST, {
            kind: 'claimItem',
            at,
            itemKey: 'apple',
        })) {
            state = applyEvent(state, event);
        }
        expect(isItemClaimed(state, at)).toBe(true);

        for (const event of host.validate(state, PEER, {
            kind: 'dropItem',
            at,
            itemKey: 'oran_berry',
        })) {
            state = applyEvent(state, event);
        }
        // Otherwise the drop lands on a permanently-claimed tile and no one
        // can ever take it
        expect(isItemClaimed(state, at)).toBe(false);
    });
});

/**
 * How long a round is held open for someone who isn't here. An 'other-floor'
 * verdict is positive evidence (their presence names a different floor), so
 * it must not sit through the hub grace window — that stalled every round for
 * SWEEP_STRIKES_HUB × 3s after a teammate took the stairs.
 */
describe('presence sweep windows (doc 10 §3)', () => {
    it('classifies each absence correctly', () => {
        expect(presenceSweepVerdict(undefined, 2)).toBe('gone');
        expect(presenceSweepVerdict({ location: 'hub', floor: 2 }, 2)).toBe('in-hub');
        expect(presenceSweepVerdict({ location: 'dungeon', floor: 3 }, 2)).toBe('other-floor');
        expect(presenceSweepVerdict({ location: 'dungeon', floor: 2 }, 2)).toBe('present');
    });

    it('retires an other-floor peer faster than the hub grace window', () => {
        expect(SWEEP_STRIKES_OTHER_FLOOR).toBeLessThan(SWEEP_STRIKES_HUB);
        // …but never faster than a hard disconnect, which is the most certain
        // signal of all
        expect(SWEEP_STRIKES_OTHER_FLOOR).toBeGreaterThanOrEqual(SWEEP_STRIKES_GONE);
    });
});
