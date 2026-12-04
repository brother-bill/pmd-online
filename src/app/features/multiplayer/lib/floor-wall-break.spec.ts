import { FloorHost } from './floor-host';
import {
    applyEvent,
    brokenWallLedger,
    floorStateHash,
    initialFloorState,
    isWallBroken,
    upsertPeer,
} from './floor-state';
import type { FloorSimState } from './floor-state';
import { parseFloorEvent, parseFloorSnapshot } from './parse';
import type { FloorEvent } from './protocol';

/**
 * The host-authoritative broken wall (`breakWall` up, `wallBroken` down).
 *
 * The pure protocol half: the breaker's client already checked the terrain
 * (`canBreakWall`), so the host orders the report once per tile and every
 * client's reducer opens the same tile. What this file pins:
 *
 * - the reducer is idempotent (a repeat consumes its seq and nothing else);
 * - the hash is byte-for-byte unchanged on a floor with no broken wall, so a
 *   mixed-build party still agrees until the first one breaks;
 * - the ledger survives a snapshot, so a late joiner and a migrated host
 *   inherit it;
 * - a re-sent intent (peer→host intents have no ack) gives one event.
 */

const HOST = 'aaa-host';
const PEER = 'bbb-peer';

function seedState(): FloorSimState {
    let state = initialFloorState(3, HOST);
    state = upsertPeer(state, HOST, { x: 5, y: 5 }, 0);
    state = upsertPeer(state, PEER, { x: 6, y: 5 }, 0);
    return state;
}

function wallBroken(seq: number, x: number, y: number, by = PEER): FloorEvent {
    return { seq, floor: 3, body: { kind: 'wallBroken', at: { x, y }, by } };
}

/** A JSON round trip, the way a snapshot crosses the wire. */
function overTheWire(state: FloorSimState): unknown {
    return JSON.parse(JSON.stringify(state));
}

describe('wallBroken reducer', () => {
    it('starts absent: a new floor has no broken walls and no field', () => {
        const state = seedState();
        expect(state.brokenWalls).toBeUndefined();
        expect(brokenWallLedger(state)).toEqual([]);
        expect(isWallBroken(state, { x: 4, y: 4 })).toBe(false);
    });

    it('adds the tile key once; a repeat advances seq and changes nothing else', () => {
        let state = applyEvent(seedState(), wallBroken(1, 4, 7));
        expect(state.brokenWalls).toEqual(['4,7']);
        expect(state.seq).toBe(1);
        expect(isWallBroken(state, { x: 4, y: 7 })).toBe(true);

        const hash = floorStateHash(state);
        const repeat = applyEvent(state, wallBroken(2, 4, 7, HOST));
        expect(repeat.seq).toBe(2);
        expect(repeat.brokenWalls).toEqual(['4,7']);
        expect(repeat).toEqual({ ...state, seq: 2 });
        expect(floorStateHash(repeat)).toBe(hash);
        state = repeat;

        // A stale seq is the usual no-op, the same reference back.
        expect(applyEvent(state, wallBroken(2, 9, 9))).toBe(state);
    });

    it('keeps the ledger sorted whatever order the walls broke in', () => {
        let state = seedState();
        state = applyEvent(state, wallBroken(1, 12, 3));
        state = applyEvent(state, wallBroken(2, 2, 10));
        state = applyEvent(state, wallBroken(3, 12, 1));
        expect(state.brokenWalls).toEqual(['12,1', '12,3', '2,10']);
        expect(brokenWallLedger(state)).toEqual([
            { x: 12, y: 1 },
            { x: 12, y: 3 },
            { x: 2, y: 10 },
        ]);

        let other = seedState();
        other = applyEvent(other, wallBroken(1, 12, 1));
        other = applyEvent(other, wallBroken(2, 2, 10));
        other = applyEvent(other, wallBroken(3, 12, 3));
        expect(other.brokenWalls).toEqual(state.brokenWalls);
        expect(floorStateHash(other)).toBe(floorStateHash(state));
    });
});

describe('wallBroken in the state hash', () => {
    it('hashes a floor with no broken walls exactly as before the field existed', () => {
        const state = seedState();
        expect(floorStateHash({ ...state, brokenWalls: undefined })).toBe(floorStateHash(state));
        // An empty list (only a hand-made snapshot holds one) is still none.
        expect(floorStateHash({ ...state, brokenWalls: [] })).toBe(floorStateHash(state));
    });

    it('changes with one broken wall, and with which wall it is', () => {
        const base = seedState();
        const one = applyEvent(base, wallBroken(1, 4, 7));
        const other = applyEvent(base, wallBroken(1, 7, 4));
        // The seq is not in the hash, so the only difference is the wall.
        expect(floorStateHash(one)).not.toBe(floorStateHash(base));
        expect(floorStateHash(other)).not.toBe(floorStateHash(base));
        expect(floorStateHash(one)).not.toBe(floorStateHash(other));
    });
});

describe('wallBroken across the wire', () => {
    it('round-trips the ledger through parseFloorSnapshot, hash and all', () => {
        let state = seedState();
        state = applyEvent(state, wallBroken(1, 4, 7));
        state = applyEvent(state, wallBroken(2, 10, 2));
        const adopted = parseFloorSnapshot(overTheWire(state));
        expect(adopted).not.toBeNull();
        expect(adopted!.brokenWalls).toEqual(['10,2', '4,7']);
        expect(brokenWallLedger(adopted!)).toEqual(brokenWallLedger(state));
        expect(floorStateHash(adopted!)).toBe(floorStateHash(state));
    });

    it('leaves the field absent on a snapshot that never had it (an older host)', () => {
        const adopted = parseFloorSnapshot(overTheWire(seedState()));
        expect(adopted).not.toBeNull();
        expect(adopted!.brokenWalls).toBeUndefined();
        expect(floorStateHash(adopted!)).toBe(floorStateHash(seedState()));
    });

    it('carries the ledger to a migrated host, which answers a repeat with nothing', () => {
        const first = new FloorHost(3);
        let state = seedState();
        for (const event of first.validate(state, PEER, { kind: 'breakWall', at: { x: 4, y: 7 } })) {
            state = applyEvent(state, event);
        }
        const inherited = parseFloorSnapshot(overTheWire(state))!;
        const second = new FloorHost(3, inherited.seq);
        expect(second.validate(inherited, HOST, { kind: 'breakWall', at: { x: 4, y: 7 } })).toEqual([]);
    });

    it('parses the event a host emits', () => {
        const host = new FloorHost(3);
        const [event] = host.validate(seedState(), PEER, { kind: 'breakWall', at: { x: 4, y: 7 } });
        expect(parseFloorEvent(JSON.parse(JSON.stringify(event)))).toEqual(event);
    });
});

describe('FloorHost breakWall', () => {
    it('orders a present peer\'s report as wallBroken, by the SENDER', () => {
        const host = new FloorHost(3);
        const state = seedState();
        const events = host.validate(state, PEER, { kind: 'breakWall', at: { x: 4, y: 7 } });
        expect(events).toEqual([wallBroken(1, 4, 7, PEER)]);
        // A report, not an action: nobody's allowance moves.
        const after = applyEvent(state, events[0]!);
        expect(after.peers[PEER]!.spent).toBe(0);
        expect(after.round).toBe(state.round);
    });

    it('turns repeated intents into one event', () => {
        const host = new FloorHost(3);
        let state = seedState();
        const log: FloorEvent[] = [];
        // The breaker re-sends (no ack), and a teammate breaks the same wall.
        for (const [from, x, y] of [[PEER, 4, 7], [PEER, 4, 7], [HOST, 4, 7], [PEER, 4, 7]] as const) {
            for (const event of host.validate(state, from, { kind: 'breakWall', at: { x, y } })) {
                log.push(event);
                state = applyEvent(state, event);
            }
        }
        expect(log).toEqual([wallBroken(1, 4, 7, PEER)]);
        expect(state.brokenWalls).toEqual(['4,7']);
    });

    it('ignores a sender who is not on this floor', () => {
        const host = new FloorHost(3);
        expect(host.validate(seedState(), 'zzz-stranger', { kind: 'breakWall', at: { x: 4, y: 7 } })).toEqual([]);
    });
});
