import { FloorHost } from './floor-host';
import {
    applyEvent,
    defeatRoster,
    floorStateHash,
    initialFloorState,
    participantsFor,
    seedEnemies,
    upsertPeer,
    DANGER_RANGE_TILES,
} from './floor-state';
import type { FloorSimState } from './floor-state';
import { parseFloorEvent, parseFloorSnapshot } from './parse';
import type { FloorEventBody, ReplicatedHit } from './protocol';

/**
 * EXP participation (owner report 2026-09-21: "Exp is not shared among
 * party members … it should be shared … unless the player wasn't involved
 * in the combat at all").
 *
 * This file covers the half that is shared state: WHO a defeat owes. The
 * paying half — each client's own leader and allies — is
 * `turn-system/shared-xp-award.spec.ts`, which also drives the two-client
 * scenario end to end.
 */

const HOST = 'aaa-host';
const PEER = 'bbb-peer';
/** Far enough that no enemy on this floor is ever in range of them. */
const BYSTANDER = 'ccc-far';

function seedState(): FloorSimState {
    let state = initialFloorState(2, HOST);
    state = upsertPeer(state, HOST, { x: 5, y: 5 }, 0);
    state = upsertPeer(state, PEER, { x: 30, y: 30 }, 1);
    state = upsertPeer(state, BYSTANDER, { x: 60, y: 60 }, 2);
    return seedEnemies(state, [{ enemyId: 'enemy-9', pos: { x: 7, y: 6 }, dir: 'down', species: 'Rattata', level: 5, shiny: false }]);
}

/** Feed one peer's step through the host so it is ordered like a real one. */
function step(
    host: FloorHost,
    state: FloorSimState,
    peerId: string,
    to: { x: number; y: number },
): FloorSimState {
    for (const event of host.validate(state, peerId, { kind: 'move', to })) {
        state = applyEvent(state, event);
    }
    return state;
}

describe('EXP participation ledger (doc 10 §2, owner 2026-09-21)', () => {
    it('records a peer that walks into combat range of an enemy', () => {
        const host = new FloorHost(2);
        let state = seedState();
        // HOST spawned two tiles from enemy-9, and its first position report
        // is enough — being in range is the whole test, acting is not.
        expect(participantsFor(state, 'enemy-9')).toEqual([]);
        state = step(host, state, HOST, { x: 5, y: 5 });
        expect(participantsFor(state, 'enemy-9')).toEqual([HOST]);
    });

    it('does not record a peer that never comes near it', () => {
        const host = new FloorHost(2);
        let state = seedState();
        state = step(host, state, BYSTANDER, { x: 59, y: 60 });
        state = step(host, state, BYSTANDER, { x: 58, y: 60 });
        expect(participantsFor(state, 'enemy-9')).toEqual([]);
    });

    it('records the pair on the ENEMY\'s step too, not just the peer\'s', () => {
        let state = seedState();
        // PEER stands still at (30,30); the enemy walks to the edge of its
        // range. Only the enemy moved, so only `enemyActed` can see it.
        const walkTo = { x: 30 + DANGER_RANGE_TILES, y: 30 };
        state = applyEvent(state, {
            floor: 2,
            seq: state.seq + 1,
            body: { kind: 'enemyActed', enemyId: 'enemy-9', action: 'move', direction: 'left', to: walkTo },
        });
        expect(participantsFor(state, 'enemy-9')).toContain(PEER);
    });

    it('one tile past the danger radius is not in the fight', () => {
        let state = seedState();
        state = applyEvent(state, {
            floor: 2,
            seq: state.seq + 1,
            body: {
                kind: 'enemyActed',
                enemyId: 'enemy-9',
                action: 'move',
                direction: 'left',
                to: { x: 30 + DANGER_RANGE_TILES + 1, y: 30 },
            },
        });
        expect(participantsFor(state, 'enemy-9')).not.toContain(PEER);
    });

    it('never forgets: walking back out keeps you in the roster', () => {
        const host = new FloorHost(2);
        let state = seedState();
        state = step(host, state, HOST, { x: 6, y: 6 }); // toe to toe
        expect(participantsFor(state, 'enemy-9')).toEqual([HOST]);
        state = step(host, state, HOST, { x: 40, y: 40 }); // flees the room
        expect(participantsFor(state, 'enemy-9')).toEqual([HOST]);
    });

    it('a reinforcement that lands on top of the party is in the party\'s fight', () => {
        const host = new FloorHost(2);
        let state = seedState();
        state = applyEvent(state, host.reinforceEnemy('enemy-r1', 'Zubat', 8, { x: 31, y: 31 }));
        expect(participantsFor(state, 'enemy-r1')).toEqual([PEER]);
        expect(participantsFor(state, 'enemy-r1')).not.toContain(BYSTANDER);
    });

    it('freezes the roster at the kill — a latecomer earns nothing', () => {
        const host = new FloorHost(2);
        let state = seedState();
        state = step(host, state, HOST, { x: 6, y: 6 });

        const kill = host.validate(state, HOST, { kind: 'defeatEnemy', enemyId: 'enemy-9' });
        for (const event of kill) state = applyEvent(state, event);
        expect(participantsFor(state, 'enemy-9')).toEqual([HOST]);

        // PEER sprints to where it died, well after the fact
        state = step(host, state, PEER, { x: 7, y: 6 });
        expect(participantsFor(state, 'enemy-9')).toEqual([HOST]);
    });

    it('pays the killer even when the host never saw them in range', () => {
        const host = new FloorHost(2);
        let state = seedState();
        // Nobody has reported a position near enemy-3 — it isn't even in
        // the live map (a migrated host with no ledger for it)
        const [event] = host.validate(state, PEER, { kind: 'defeatEnemy', enemyId: 'enemy-3' });
        state = applyEvent(state, event);
        expect(participantsFor(state, 'enemy-3')).toEqual([PEER]);
    });

    it('the host stamps its own roster onto the event, killer included', () => {
        const host = new FloorHost(2);
        let state = seedState();
        state = step(host, state, HOST, { x: 6, y: 6 });
        state = step(host, state, PEER, { x: 8, y: 6 });

        const [event] = host.validate(state, PEER, { kind: 'defeatEnemy', enemyId: 'enemy-9' });
        expect(event.body).toEqual({
            kind: 'enemyDefeated',
            enemyId: 'enemy-9',
            byPeerId: PEER,
            participants: [HOST, PEER],
            regularOnly: false,
        });
        expect(defeatRoster(state, 'enemy-9', PEER)).toEqual([HOST, PEER]);
    });

    it('the host\'s roster overrules a client that saw the fight differently', () => {
        // A client whose own ledger missed HOST (it applied the step late)
        // must still pay HOST, and must not invent PEER: the event body is
        // authoritative, verbatim.
        let behind = seedState();
        behind = applyEvent(behind, {
            floor: 2,
            seq: behind.seq + 1,
            body: {
                kind: 'enemyDefeated',
                enemyId: 'enemy-9',
                byPeerId: PEER,
                participants: [HOST],
            },
        });
        expect(participantsFor(behind, 'enemy-9')).toEqual([HOST]);
    });

    it('pays nobody for a kill the team did not make', () => {
        const host = new FloorHost(2);
        let state = seedState();
        state = step(host, state, HOST, { x: 6, y: 6 });
        expect(participantsFor(state, 'enemy-9')).toEqual([HOST]);

        // A trap, a Destiny Bond, an enemy's Explosion — the reporter says
        // so, and a solo player earns nothing from any of them either.
        const [event] = host.validate(state, HOST, {
            kind: 'defeatEnemy',
            enemyId: 'enemy-9',
            byPlayer: false,
        });
        expect(event.body).toEqual({
            kind: 'enemyDefeated',
            enemyId: 'enemy-9',
            byPeerId: HOST,
            participants: [],
            regularOnly: false,
        });
        state = applyEvent(state, event);
        expect(participantsFor(state, 'enemy-9')).toEqual([]);
    });

    it('survives the wire: event and snapshot both carry the roster', () => {
        const host = new FloorHost(2);
        let state = seedState();
        state = step(host, state, HOST, { x: 6, y: 6 });
        const [kill] = host.validate(state, HOST, { kind: 'defeatEnemy', enemyId: 'enemy-9' });
        state = applyEvent(state, kill);

        const parsed = parseFloorEvent(JSON.parse(JSON.stringify(kill)));
        expect(parsed?.body).toEqual(kill.body);

        const snapshot = parseFloorSnapshot(JSON.parse(JSON.stringify(state)));
        expect(participantsFor(snapshot!, 'enemy-9')).toEqual([HOST]);
    });

    it('is not part of the desync fingerprint', () => {
        // Two honest clients can hold the LIVE ledger a tick apart (enemies
        // are seeded locally, not through an event). If that hashed, an EXP
        // bookkeeping detail would order a snapshot resync.
        const bare = seedState();
        const engaged = applyEvent(bare, {
            floor: 2,
            seq: bare.seq + 1,
            body: { kind: 'enemyActed', enemyId: 'enemy-9', action: 'move', direction: 'left', to: { x: 6, y: 5 } },
        });
        const same = { ...engaged, enemyParticipants: {} };
        expect(participantsFor(engaged, 'enemy-9')).toEqual([HOST]);
        expect(floorStateHash(same)).toBe(floorStateHash(engaged));
    });

    it('an older peer\'s event (no roster) still pays its killer', () => {
        let state = seedState();
        state = applyEvent(state, {
            floor: 2,
            seq: state.seq + 1,
            body: { kind: 'enemyDefeated', enemyId: 'enemy-9', byPeerId: PEER },
        });
        expect(participantsFor(state, 'enemy-9')).toEqual([PEER]);
    });
});

/**
 * The supporters' EXP share (owner 2026-12-06, dec7 review): lowering an
 * enemy's stats or afflicting it, or healing / buffing a teammate who is in
 * its fight, puts the supporter on that enemy's roster at ANY range. Which
 * hit counts as support is the resolver's call (`isSupportHit`, in the
 * dungeon's `replicated-hits.ts`); this half is what the ledger does with
 * the `support` flag once it is ordered.
 */
describe('EXP participation: supporters from any range (owner 2026-12-06)', () => {
    function apply(state: FloorSimState, body: FloorEventBody): FloorSimState {
        return applyEvent(state, { floor: 2, seq: state.seq + 1, body });
    }

    function strike(peerId: string, hits: ReplicatedHit[]): FloorEventBody {
        return {
            kind: 'strikeResolved',
            peerId,
            seq: 1,
            moveName: 'Growl',
            direction: 'left',
            at: { x: 30, y: 30 },
            strikes: [{ vfx: [], hits }],
            log: [],
        };
    }

    /**
     * HOST toe to toe with enemy-9; PEER and BYSTANDER far from it. One
     * floor host per test: a second one would number its events from 1
     * again, and the reducer drops those as stale.
     */
    let host: FloorHost;
    function engaged(): FloorSimState {
        host = new FloorHost(2);
        let state = seedState();
        state = step(host, state, HOST, { x: 6, y: 6 });
        expect(participantsFor(state, 'enemy-9')).toEqual([HOST]);
        return state;
    }

    it('a debuff on the enemy joins its fight from across the floor', () => {
        const state = apply(engaged(), strike(PEER, [
            { targetEnemyId: 'enemy-9', damage: 0, boosts: { atk: -1 }, hpAfter: 20, support: true },
        ]));
        expect(participantsFor(state, 'enemy-9')).toEqual([HOST, PEER]);
    });

    it('a hit that did not help does not: plain damage, or a miss', () => {
        let state = engaged();
        state = apply(state, strike(PEER, [{ targetEnemyId: 'enemy-9', damage: 12, hpAfter: 8 }]));
        state = apply(state, strike(PEER, [
            { targetEnemyId: 'enemy-9', damage: 0, miss: true, status: ['sleep'], support: true },
        ]));
        expect(participantsFor(state, 'enemy-9')).toEqual([HOST]);
    });

    it('healing a teammate who is in the fight joins it', () => {
        const state = apply(engaged(), strike(PEER, [
            { targetPeerId: HOST, damage: 0, heal: 15, support: true },
        ]));
        expect(participantsFor(state, 'enemy-9')).toEqual([HOST, PEER]);
    });

    it('buffing a teammate nowhere near an enemy joins nothing', () => {
        const state = apply(engaged(), strike(PEER, [
            { targetPeerId: BYSTANDER, damage: 0, boosts: { atk: 2 }, support: true },
        ]));
        expect(participantsFor(state, 'enemy-9')).toEqual([HOST]);
    });

    it('the teammate\'s fight is where they stand NOW, not a fight they once passed', () => {
        let state = engaged();
        state = upsertPeer(state, HOST, { x: 40, y: 40 }, 3); // fled the room
        expect(participantsFor(state, 'enemy-9')).toEqual([HOST]);
        state = apply(state, strike(PEER, [{ targetPeerId: HOST, damage: 0, heal: 15, support: true }]));
        expect(participantsFor(state, 'enemy-9')).toEqual([HOST]);
    });

    it('a room-wide orb that puts the enemy to sleep counts too (itemUsed)', () => {
        const state = apply(engaged(), {
            kind: 'itemUsed',
            peerId: PEER,
            seq: 1,
            itemKey: 'sleep-orb',
            hits: [{ targetEnemyId: 'enemy-9', damage: 0, status: ['sleep'], hpAfter: 20, support: true }],
            log: [],
        });
        expect(participantsFor(state, 'enemy-9')).toEqual([HOST, PEER]);
    });

    it('a healing item thrown at a teammate in the fight counts too (peerItemApplied)', () => {
        let state = engaged();
        state = apply(state, { kind: 'peerItemApplied', targetPeerId: BYSTANDER, byPeerId: PEER, itemKey: 'oran_berry' });
        expect(participantsFor(state, 'enemy-9')).toEqual([HOST]);
        state = apply(state, { kind: 'peerItemApplied', targetPeerId: HOST, byPeerId: PEER, itemKey: 'oran_berry' });
        expect(participantsFor(state, 'enemy-9')).toEqual([HOST, PEER]);
    });

    it('a defeated enemy\'s roster stays frozen', () => {
        let state = engaged();
        for (const event of host.validate(state, HOST, { kind: 'defeatEnemy', enemyId: 'enemy-9' })) {
            state = applyEvent(state, event);
        }
        state = apply(state, strike(PEER, [
            { targetEnemyId: 'enemy-9', damage: 0, boosts: { def: -1 }, support: true },
        ]));
        expect(participantsFor(state, 'enemy-9')).toEqual([HOST]);
    });

    it('end to end: the flag survives the wire and the host pays the supporter at the kill', () => {
        let state = engaged();
        const events = host.resolvedStrike(state, PEER, 1, {
            moveName: 'Screech',
            direction: 'left',
            at: { x: 30, y: 30 },
            strikes: [{ vfx: [], hits: [
                { targetEnemyId: 'enemy-9', damage: 0, boosts: { def: -2 }, hpAfter: 20, support: true },
            ] }],
            log: [],
            defeats: [],
        });
        for (const event of events) {
            const parsed = parseFloorEvent(JSON.parse(JSON.stringify(event)));
            expect(parsed).toEqual(event);
            state = applyEvent(state, parsed!);
        }
        const [kill] = host.validate(state, HOST, { kind: 'defeatEnemy', enemyId: 'enemy-9' });
        expect(kill.body).toMatchObject({ kind: 'enemyDefeated', participants: [HOST, PEER] });
        expect(participantsFor(state, 'enemy-9')).not.toContain(BYSTANDER);
    });

    it('the parse keeps only `support: true`, and only on an actor\'s own logged event', () => {
        const wire = (body: FloorEventBody) => parseFloorEvent(JSON.parse(JSON.stringify({ seq: 5, floor: 2, body })));
        const odd = wire(strike(PEER, [{ targetEnemyId: 'enemy-9', damage: 0, support: 'yes' } as unknown as ReplicatedHit]));
        expect(odd?.body.kind === 'strikeResolved' && odd.body.strikes[0].hits[0]).toEqual({ targetEnemyId: 'enemy-9', damage: 0 });
        const enemyTurn = wire({
            kind: 'enemyActed',
            enemyId: 'enemy-9',
            action: 'attack',
            direction: 'left',
            hits: [{ targetPeerId: HOST, damage: 0, heal: 4, support: true }],
        });
        expect(enemyTurn?.body.kind === 'enemyActed' && enemyTurn.body.hits?.[0].support).toBeUndefined();
    });
});
