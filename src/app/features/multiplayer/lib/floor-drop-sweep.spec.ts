import { BALANCE } from '../../../shared/config/balance.config';
import { FloorHost } from './floor-host';
import {
    applyEvent,
    floorItemAt,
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

    it('enters the ledger as a NEW instance, so the fresh drop is pickable again', () => {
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
        const claimed = floorItemAt(state, at)?.id;

        for (const event of host.validate(state, PEER, {
            kind: 'dropItem',
            at,
            itemKey: 'oran_berry',
        })) {
            state = applyEvent(state, event);
        }
        // Otherwise the drop lands on a permanently-claimed tile and no one
        // can ever take it. The drop is a DIFFERENT instance from the one
        // that was claimed — which is what lets the two coexist in one
        // ledger without the old verdict retiring the new stack.
        expect(isItemClaimed(state, at)).toBe(false);
        expect(floorItemAt(state, at)?.id).not.toBe(claimed);
        expect(floorItemAt(state, at)?.itemKey).toBe('oran_berry');
    });
});

/**
 * F1 (doc 19 §1, MP-1): a dropped item is a REAL item — every client
 * materialises it, picking it up puts it in the run inventory, and run end
 * writes that inventory to the save (`returnLootToBag`) and then to the
 * server. The host cannot know what a peer's bag holds (inventories are
 * client-authoritative by design, doc 10 §5), so it validates what it CAN:
 * that the dropper is in this floor's fight, and that the tile is somewhere a
 * real drop could have landed.
 */
describe('dropItem trust (doc 19 §1 MP-1)', () => {
    it('refuses a drop from a peer who is not on this floor', () => {
        const host = new FloorHost(2);
        const state = seedState();
        // A modified client that never entered the floor — there is no
        // authoritative position to check the tile against, so the only safe
        // answer is no.
        const events = host.validate(state, 'zzz-intruder', {
            kind: 'dropItem',
            at: { x: 5, y: 6 },
            itemKey: 'reviver_seed',
        });
        expect(events).toEqual([]);
    });

    it('refuses a drop planted out of reach of where the dropper stands', () => {
        const host = new FloorHost(2);
        const state = seedState(); // PEER is at (6,5)
        // Under a victim's feet, from across the floor.
        expect(
            host.validate(state, PEER, {
                kind: 'dropItem',
                at: { x: 40, y: 40 },
                itemKey: 'reviver_seed',
            }),
        ).toEqual([]);
        // The furthest honest drop is a thrown item nobody caught, which
        // backtracks along its flight — so throw range still works.
        expect(
            host
                .validate(state, PEER, {
                    kind: 'dropItem',
                    at: { x: 6 + BALANCE.throwRange, y: 5 },
                    itemKey: 'oran_berry',
                })
                .map(e => e.body.kind),
        ).toEqual(['itemDropped']);
    });

    it('takes the host\'s own drop anywhere on the floor', () => {
        // What a foe far from the host let go of: the host's simulation laid it.
        const host = new FloorHost(2);
        const state = seedState();
        const events = host.validate(state, state.hostId, { kind: 'dropItem', at: { x: 40, y: 20 }, itemKey: 'oran_berry', spawned: true });
        expect(events.map(e => e.body.kind)).toEqual(['itemDropped']);
    });

    it('takes a Long Toss\'s drop as far as the party can throw it now, and no farther', () => {
        // Doc 88 §8 EX-6f: asked as each drop arrives, since a bag changes mid-floor.
        let reach: number = BALANCE.throwRange;
        const host = new FloorHost(2, 0, () => reach);
        const state = seedState(); // PEER is at (6,5)
        const at = (x: number) =>
            host.validate(state, PEER, { kind: 'dropItem', at: { x, y: 5 }, itemKey: 'oran_berry' }).length;
        expect(at(7 + BALANCE.throwRange)).toBe(0);
        reach = 30;
        expect(at(7 + BALANCE.throwRange)).toBe(1);
        expect(at(37)).toBe(0);
    });

    it('still accepts the drops the game really makes', () => {
        const host = new FloorHost(2);
        const state = seedState();
        // Full-bag swap: the dropper's own tile.
        expect(
            host
                .validate(state, PEER, {
                    kind: 'dropItem',
                    at: { x: 6, y: 5 },
                    itemKey: 'oran_berry',
                })
                .map(e => e.body.kind),
        ).toEqual(['itemDropped']);
        // Trip-trap scatter: one step off it.
        expect(
            host
                .validate(state, PEER, {
                    kind: 'dropItem',
                    at: { x: 7, y: 6 },
                    itemKey: 'oran_berry',
                })
                .map(e => e.body.kind),
        ).toEqual(['itemDropped']);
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
