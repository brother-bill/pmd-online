import { vi } from 'vitest';

// The area-move case resolves a real strike, and the resolver's EventBus
// wraps a Phaser emitter: the package comes from the one shared factory
// (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { FloorHost } from './floor-host';
import type { HostStrikeOutcome } from './floor-host';
import { electHost } from './host-election';
import {
    applyEvent,
    defeatRoster,
    engagedPeers,
    floorStateHash,
    initialFloorState,
    ownDefeat,
    floorItemAt,
    floorTrapAt,
    floorTrapLedger,
    isItemClaimed,
    isSparring,
    peersInDanger,
    roundComplete,
    roundLaggards,
    seedEnemies,
    seedEscorts,
    startSparringMatch,
    stepSpendsAction,
    stairsTransitionWatermark,
    teamOf,
    trapReportWatermark,
    turnClockPeers,
    upsertPeer,
    CO_OP_TEAM,
} from './floor-state';
import type { EscortLiveState, FloorSimState, SeededEnemy } from './floor-state';
import type { FloorEvent, FloorEventBody, ReplicatedHit } from './protocol';
import { planEnemyRosterRepair } from './enemy-roster';
import type { LocalEnemy } from './enemy-roster';
import { fitStrikeOutcome, parseFloorEvent, parseFloorSnapshot } from './parse';
import { DOJO_DEFAULT_RULESET, normalizeRuleset } from './dojo-ruleset';
import type { DojoRuleset } from './dojo-ruleset';
import { BALANCE } from '../../../shared/config/balance.config';
import { KECLEON_SHOPKEEPER_ID } from '../../../shared/config/shops/kecleon-shop.config';
import { POKE_MONEY_ITEM_ID } from '../../../shared/config/item-registry';
import { resolvePartyStrike } from '../../dungeon/lib/turn-system/party-strike-resolver';
import { hitLogGroups } from '../../dungeon/lib/turn-system/replicated-hits';
import { FLOOR_SEED, SHEET, makeEnemy, partyStrikeWorld } from '../../../../testing/party-strike.harness';

const HOST = 'aaa-host';
const PEER = 'bbb-peer';

function seedState(): FloorSimState {
    let state = initialFloorState(2, HOST);
    state = { ...state, seq: 0 };
    state = upsertPeer(state, HOST, { x: 5, y: 5 }, 0);
    state = upsertPeer(state, PEER, { x: 6, y: 5 }, 0);
    return state;
}

/** An enemy in combat range of both peers → danger-scoped lockstep is ON. */
function seedCombat(state: FloorSimState): FloorSimState {
    return seedEnemies(state, [
        { enemyId: 'enemy-9', pos: { x: 7, y: 6 }, dir: 'down', species: 'Rattata', level: 5, shiny: false },
    ]);
}

/** Replay a log through an independent reducer — the doc 11 sim test core. */
function replay(log: FloorEvent[], base: FloorSimState): FloorSimState {
    return log.reduce((state, event) => applyEvent(state, event), base);
}

describe('floor-host arbitration (doc 10 §2/§3, round lockstep)', () => {
    it('orders a guest-owned mission once and retains it for reconnect snapshots', () => {
        const host = new FloorHost(2);
        let state = initialFloorState(2, HOST, ['guest-delivery']);
        state = upsertPeer(state, HOST, { x: 5, y: 5 }, 0);
        state = upsertPeer(state, PEER, { x: 6, y: 5 }, 0);

        const events = host.validate(state, PEER, {
            kind: 'completeMission',
            missionId: 'guest-delivery',
        });
        expect(events).toEqual([
            {
                floor: 2,
                seq: 1,
                body: {
                    kind: 'missionCompleted',
                    missionId: 'guest-delivery',
                    byPeerId: PEER,
                },
            },
        ]);
        state = replay(events, state);
        expect(state.completedMissions).toEqual(['guest-delivery']);
        expect(host.validate(state, HOST, {
            kind: 'completeMission',
            missionId: 'guest-delivery',
        })).toEqual([]);
        expect(host.validate(state, PEER, {
            kind: 'completeMission',
            missionId: 'not-accepted-by-party',
        })).toEqual([]);

        // The completion ledger is state, not an ephemeral scene callback:
        // a late joiner adopts this snapshot and removes the recipient too.
        expect(JSON.parse(JSON.stringify(state)).completedMissions).toEqual(['guest-delivery']);
    });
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
        let state = seedCombat(seedState());

        // PEER acts first (order-free within the round)
        for (const event of host.validate(state, PEER, { kind: 'move', to: { x: 7, y: 5 } })) {
            state = applyEvent(state, event);
        }
        expect(state.peers[PEER].spent).toBe(1);
        expect(roundComplete(state)).toBe(false);

        // A spent peer can still be REPOSITIONED (trap/warp/knockback):
        // the move is accepted for position honesty but spends nothing
        // beyond the allowance and does not complete the round early
        const reposition = host.validate(state, PEER, { kind: 'move', to: { x: 8, y: 5 } });
        expect(reposition.map(e => e.body.kind)).toEqual(['peerMoved']);
        for (const event of reposition) state = applyEvent(state, event);
        expect(state.peers[PEER].pos).toEqual({ x: 8, y: 5 });
        expect(state.peers[PEER].spent).toBe(1);
        // Attacks from a spent peer stay hard-rejected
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

    it('fans out a follow-up strike without charging it (doc 51 §1)', () => {
        const host = new FloorHost(2);
        let state = seedCombat(seedState());
        const attack = { kind: 'attack', direction: 'up', moveName: 'Double Kick' } as const;
        for (const event of host.validate(state, PEER, attack)) state = applyEvent(state, event);
        expect(state.peers[PEER].spent).toBe(1);

        // The same turn's second hit, from a peer whose allowance it spent.
        const second = host.validate(state, PEER, { ...attack, followUp: true });
        expect(second.map(event => event.body)).toEqual([
            { kind: 'peerActed', peerId: PEER, direction: 'up', moveName: 'Double Kick', followUp: true },
        ]);
        for (const event of second) state = applyEvent(state, event);
        expect(state.peers[PEER].spent).toBe(1);
        expect(state.round).toBe(0);
        // A first strike is still a turn, and this peer has none left.
        expect(host.validate(state, PEER, attack)).toEqual([]);
    });

    it("hands every observer the strike's timeline and sounds (doc 51 §2)", () => {
        const host = new FloorHost(2);
        const state = seedCombat(seedState());
        const timing = { hitDelayMs: 283, animMs: 667, sfx: { outcome: 'hit' as const, eff: 1.4 } };
        const events = host.validate(state, PEER, {
            kind: 'attack', direction: 'up', moveName: 'Ember', ...timing,
        });
        expect(events[0].body).toEqual({
            kind: 'peerActed', peerId: PEER, direction: 'up', moveName: 'Ember', ...timing,
        });
        // …and the HP a strike left names whose strike it was
        expect(host.setEnemyHp('e1', 4, PEER).body).toEqual({ kind: 'enemyHpSet', enemyId: 'e1', hp: 4, byPeerId: PEER });
        expect(host.setEnemyHp('e1', 4).body).toEqual({ kind: 'enemyHpSet', enemyId: 'e1', hp: 4 });
    });

    it('doubled travel speed grants two actions per round', () => {
        const host = new FloorHost(2);
        let state = seedCombat(seedState());

        for (const event of host.validate(state, PEER, { kind: 'move', to: { x: 7, y: 5 }, spd: 2 })) {
            state = applyEvent(state, event);
        }
        // Second action allowed for the agile player
        const second = host.validate(state, PEER, { kind: 'move', to: { x: 8, y: 5 }, spd: 2 });
        expect(second.length).toBeGreaterThan(0);
        for (const event of second) state = applyEvent(state, event);
        expect(state.peers[PEER].spent).toBe(2);
        // A third move is a reposition — accepted, spend stays capped
        const third = host.validate(state, PEER, { kind: 'move', to: { x: 9, y: 5 }, spd: 2 });
        expect(third.map(e => e.body.kind)).toEqual(['peerMoved']);
        for (const event of third) state = applyEvent(state, event);
        expect(state.peers[PEER].spent).toBe(2);
        // ...but a third attack is rejected
        expect(
            host.validate(state, PEER, { kind: 'attack', direction: 'up', moveName: 'Tackle', spd: 2 }),
        ).toEqual([]);
        // HOST (allowance 1) closes the round
        const events = host.validate(state, HOST, { kind: 'wait' });
        expect(events.map(e => e.body.kind)).toContain('roundAdvanced');
    });

    it('round timer: laggards are auto-waited but NEVER dropped', () => {
        const host = new FloorHost(2);
        let state = seedCombat(seedState());

        const timeoutRound = () => {
            // HOST acts, PEER stalls, the backstop timer fires
            for (const event of host.validate(state, HOST, { kind: 'wait' })) {
                state = applyEvent(state, event);
            }
            for (const event of host.timeoutRound(state, [PEER])) {
                state = applyEvent(state, event);
            }
        };

        // However many rounds the peer stalls, they stay on the floor —
        // presence (not the timer) decides floor membership
        for (let i = 1; i <= 5; i++) {
            timeoutRound();
            expect(state.round).toBe(i);
            expect(state.peers[PEER]).toBeDefined();
        }
    });

    it('round timer: cutscene watchers are exempt — the round waits for them', () => {
        const host = new FloorHost(2);
        let state = seedCombat(seedState());

        // HOST acts; PEER is watching the boss cinematic
        for (const event of host.validate(state, HOST, { kind: 'wait' })) {
            state = applyEvent(state, event);
        }
        const events = host.timeoutRound(state, [PEER], new Set([PEER]));
        expect(events).toEqual([]); // nobody auto-waited, round stays open
        expect(roundComplete(state)).toBe(false);

        // The moment the cutscene ends, their action completes the round
        for (const event of host.validate(state, PEER, { kind: 'wait' })) {
            state = applyEvent(state, event);
        }
        expect(state.round).toBe(1);
    });

    it('turn timeout: only the players whose clock ran out are skipped (owner, 2026-09-30)', () => {
        const host = new FloorHost(2);
        let state = seedCombat(seedState());
        // Nobody has acted: both are laggards, but only PEER's clock expired
        const events = host.timeoutRound(state, [PEER]);
        expect(events.map(e => e.body)).toEqual([
            { kind: 'peerWaited', peerId: PEER, timedOut: true },
        ]);
        state = replay(events, state);
        expect(state.peers[PEER].spent).toBe(1);
        expect(state.peers[HOST].spent).toBe(0);
        expect(roundLaggards(state)).toEqual([HOST]);
        // A clock for somebody who already acted is a no-op, not a second skip
        expect(host.timeoutRound(state, [PEER])).toEqual([]);
    });

    it('turn timeout: a two-action turn is waited out whole, so the round can close', () => {
        const host = new FloorHost(2);
        let state = seedCombat(seedState());
        state = replay(host.validate(state, HOST, { kind: 'wait' }), state);
        // PEER is fast (allowance 2) and has spent one of its two actions
        state = replay(
            host.validate(state, PEER, { kind: 'attack', direction: 'up', moveName: 'Tackle', spd: 2 }),
            state,
        );
        expect(state.peers[PEER]).toMatchObject({ spent: 1, allowance: 2 });
        const events = host.timeoutRound(state, [PEER]);
        expect(events.map(e => e.body.kind)).toEqual(['peerWaited', 'roundAdvanced']);
        expect(events[0].body).toMatchObject({ peerId: PEER, timedOut: true });
        state = replay(events, state);
        expect(state.round).toBe(1);
    });

    it('a presence departure can complete the round for everyone who acted', () => {
        const host = new FloorHost(2);
        let state = seedCombat(seedState());
        for (const event of host.validate(state, HOST, { kind: 'wait' })) {
            state = applyEvent(state, event);
        }
        // PEER disconnects — the sweep emits peerLeftFloor + roundAdvanced
        state = applyEvent(state, host.peerLeft(PEER));
        expect(roundLaggards(state)).toEqual([]);
        state = applyEvent(state, host.advanceRound(state.round + 1));
        expect(state.round).toBe(1);
        expect(state.peers[PEER]).toBeUndefined();
    });

    it('in-place position reports are free — only real steps spend the action', () => {
        const host = new FloorHost(2);
        let state = seedCombat(seedState());

        // Floor-entry spawn announcement: PEER reports the tile it was
        // seeded on — event flows (roomIndex refresh) but nothing is spent
        const report = host.validate(state, PEER, { kind: 'move', to: { x: 6, y: 5 }, roomIndex: 3 });
        expect(report.map(e => e.body.kind)).toEqual(['peerMoved']);
        for (const event of report) state = applyEvent(state, event);
        expect(state.peers[PEER].spent).toBe(0);
        expect(state.peers[PEER].roomIndex).toBe(3);
        expect(state.round).toBe(0);

        // A real step spends
        for (const event of host.validate(state, PEER, { kind: 'move', to: { x: 7, y: 5 } })) {
            state = applyEvent(state, event);
        }
        expect(state.peers[PEER].spent).toBe(1);

        // Spent peers may still send in-place reports (warp re-report)
        const late = host.validate(state, PEER, { kind: 'move', to: { x: 7, y: 5 }, roomIndex: 1 });
        expect(late.map(e => e.body.kind)).toEqual(['peerMoved']);
    });

    it('free roam: out-of-combat steps neither spend nor wait; the world still ticks', () => {
        const host = new FloorHost(2);
        let state = seedState(); // no enemies anywhere near

        // PEER walks — free: no spend, nothing gates on anyone
        for (const event of host.validate(state, PEER, { kind: 'move', to: { x: 7, y: 5 } })) {
            state = applyEvent(state, event);
        }
        expect(state.peers[PEER].spent).toBe(0);
        expect(roundLaggards(state)).toEqual([]);
        expect(state.round).toBe(0);

        // After ~one step per player the world ticks (enemies wander)
        for (const event of host.validate(state, HOST, { kind: 'move', to: { x: 5, y: 6 } })) {
            state = applyEvent(state, event);
        }
        expect(state.round).toBe(1);
        expect(state.freeMoves).toBe(0); // reset by roundAdvanced
    });

    it('combat is danger-scoped: engaged players gate, free-roamers do not', () => {
        const host = new FloorHost(2);
        // Enemy at (11,5): 5 tiles from PEER (6,5) — in range; 6 from HOST — out
        let state = seedEnemies(seedState(), [
            { enemyId: 'enemy-9', pos: { x: 11, y: 5 }, dir: 'down', species: 'Rattata', level: 5, shiny: false },
        ]);

        // PEER (in danger) steps — spends and the round waits on nobody else
        for (const event of host.validate(state, PEER, { kind: 'move', to: { x: 6, y: 6 } })) {
            state = applyEvent(state, event);
        }
        // HOST is out of range: not engaged, so PEER's action completed the
        // round on its own — combat pace never locks the free-roamer
        expect(state.round).toBe(1);

        // ...and HOST kept full freedom of movement throughout
        const free = host.validate(state, HOST, { kind: 'move', to: { x: 4, y: 5 } });
        for (const event of free) state = applyEvent(state, event);
        expect(state.peers[HOST].spent).toBe(0);
    });

    it('attacking from outside danger range still engages you for the round', () => {
        const host = new FloorHost(2);
        let state = seedState(); // no enemies — a whiffed swing, or 10-range move
        const events = host.validate(state, HOST, {
            kind: 'attack',
            direction: 'up',
            moveName: 'Water Gun',
        });
        // The attack spends and (being the only engaged player) completes
        // the round immediately — one enemy-AI tick per attack, no spam
        expect(events.map(e => e.body.kind)).toEqual(['peerActed', 'roundAdvanced']);
        for (const event of events) state = applyEvent(state, event);
        expect(state.round).toBe(1);
        expect(state.peers[PEER].spent).toBe(0); // PEER never gated
    });

    it('combat ENDS when the last in-range enemy dies — the round flushes', () => {
        const host = new FloorHost(2);
        let state = seedCombat(seedState());

        // PEER acts in combat; HOST still owes its combat turn
        for (const event of host.validate(state, PEER, { kind: 'wait' })) {
            state = applyEvent(state, event);
        }
        expect(state.round).toBe(0);
        expect(roundLaggards(state)).toEqual([HOST]);

        // HOST's kill removes the only enemy in range → danger clears and
        // the round flushes in the same batch (nobody is left to wait for)
        const kill = host.validate(state, HOST, { kind: 'defeatEnemy', enemyId: 'enemy-9' });
        expect(kill.map(e => e.body.kind)).toEqual(['enemyDefeated', 'roundAdvanced']);
        for (const event of kill) state = applyEvent(state, event);

        // Back to free movement for BOTH players
        for (const event of host.validate(state, PEER, { kind: 'move', to: { x: 7, y: 5 } })) {
            state = applyEvent(state, event);
        }
        expect(state.peers[PEER].spent).toBe(0);
        expect(roundLaggards(state)).toEqual([]);
    });

    it('same-tile race: the loser gets an explicit rollback event, state is untouched', () => {
        const host = new FloorHost(2);
        let state = seedState();
        // PEER tries to step onto HOST's tile (5,5)
        const events = host.validate(state, PEER, { kind: 'move', to: { x: 5, y: 5 } });
        expect(events).toHaveLength(1);
        expect(events[0].body).toEqual({
            kind: 'moveRejected',
            peerId: PEER,
            at: { x: 6, y: 5 }, // the authoritative tile to roll back to
            reason: 'occupied',
        });
        // The rejection consumes a seq but changes nothing — every sim
        // that applies it stays hash-identical to one that started clean
        const before = floorStateHash(state);
        state = applyEvent(state, events[0]);
        expect(floorStateHash(state)).toBe(before);
        expect(state.peers[PEER].pos).toEqual({ x: 6, y: 5 });
        expect(state.peers[PEER].spent).toBe(0);
        expect(state.seq).toBe(events[0].seq); // no gap for later events
    });

    it('refuses to seat a player on a tile the host’s own enemy holds', () => {
        const host = new FloorHost(2);
        let state = seedCombat(seedState()); // enemy-9 at (7,6)

        const events = host.validate(state, PEER, { kind: 'move', to: { x: 7, y: 6 } });
        expect(events).toHaveLength(1);
        expect(events[0].body).toEqual({
            kind: 'moveRejected',
            peerId: PEER,
            at: { x: 6, y: 5 },
            reason: 'occupied',
        });
        state = applyEvent(state, events[0]);
        expect(state.peers[PEER].pos).toEqual({ x: 6, y: 5 });
        expect(state.peers[PEER].spent).toBe(0);

        // Accepting it was the split: the host's own EntityGrid then refused
        // to put that player's mirror on the enemy's square, so the shared
        // state and the host's board disagreed with nothing able to notice.
        const free = host.validate(state, PEER, { kind: 'move', to: { x: 7, y: 5 } });
        expect(free.map(e => e.body.kind)).toContain('peerMoved');
    });

    it('a defeated enemy stops reserving its tile', () => {
        const host = new FloorHost(2);
        let state = seedCombat(seedState());
        for (const event of host.validate(state, HOST, {
            kind: 'defeatEnemy',
            enemyId: 'enemy-9',
        })) {
            state = applyEvent(state, event);
        }
        const events = host.validate(state, PEER, { kind: 'move', to: { x: 7, y: 6 } });
        expect(events.map(e => e.body.kind)).toContain('peerMoved');
    });

    it('item first-claim: the second claimant is rejected and claims cost no action', () => {
        const host = new FloorHost(2);
        let state = seedState();
        const at = { x: 2, y: 2 };
        const first = host.validate(state, HOST, { kind: 'claimItem', at, itemKey: 'apple_red' });
        expect(first).toHaveLength(1);
        for (const event of first) state = applyEvent(state, event);
        expect(isItemClaimed(state, at)).toBe(true);
        expect(state.peers[HOST].spent).toBe(0);
        // Refused OUT LOUD — the loser has to hear it to roll back. A
        // rejected claim used to return [], which reached nobody, so the
        // loser kept the item and every bystander kept rendering it.
        const second = host.validate(state, PEER, { kind: 'claimItem', at, itemKey: 'apple_red' });
        expect(second).toHaveLength(1);
        expect(second[0].body).toEqual({
            kind: 'itemClaimRejected',
            peerId: PEER,
            at: { x: 2, y: 2 },
            itemKey: 'apple_red',
        });

        // …and it settles nothing in the ledger: the item stays the winner's.
        const before = floorStateHash(state);
        state = applyEvent(state, second[0]);
        expect(floorItemAt(state, at)?.by).toBe(HOST);
        expect(floorStateHash(state)).toBe(before);

        expect(state.peers[PEER].spent).toBe(0);
    });

    it('answers the WINNER re-sending its own claim with a confirmation, not a rejection', () => {
        // Peer→host intents have no ack, so an unconfirmed claim is re-sent
        // (the generic intent outbox). If the host answered that repeat
        // the way it answers a loser, the winner would roll back an item it
        // rightfully won and had already banked — the re-assert back-stop
        // would itself become the duplication bug's mirror image.
        const host = new FloorHost(2);
        let state = seedState();
        const at = { x: 2, y: 2 };
        for (const event of host.validate(state, PEER, { kind: 'claimItem', at, itemKey: 'apple_red' })) {
            state = applyEvent(state, event);
        }
        expect(floorItemAt(state, at)?.by).toBe(PEER);

        const again = host.validate(state, PEER, { kind: 'claimItem', at, itemKey: 'apple_red' });
        expect(again).toHaveLength(1);
        expect(again[0].body).toMatchObject({ kind: 'itemClaimed', peerId: PEER, at });

        // Replaying it changes nothing: the ledger does not change hands.
        const before = floorStateHash(state);
        state = applyEvent(state, again[0]);
        expect(floorItemAt(state, at)?.by).toBe(PEER);
        expect(floorStateHash(state)).toBe(before);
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
            // Nobody was ever tracked in range of enemy-3 (it isn't even in
            // the live map) — the killer is the whole EXP roster. See
            // xp-participants.spec.ts for the roster in a real fight.
            participants: [PEER],
            // Nothing regular-only on the ledger (regular-only-exp.ts).
            regularOnly: false,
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

    it('a shiny keeps its coat draw from the spawn or the announcement on, whatever happens to it (owner 2026-12-23)', () => {
        const host = new FloorHost(2);
        let sim = seedEnemies(seedState(), [
            { enemyId: 'enemy-0', pos: { x: 21, y: 7 }, dir: 'up', species: 'Rattata', level: 5, shiny: true, coatDraw: 0 },
        ]);
        sim = applyEvent(sim, host.reinforceEnemy('enemy-r1', 'Caterpie', 6, { x: 3, y: 3 }, true, 9));
        sim = applyEvent(sim, host.reinforceEnemy('enemy-r2', 'Caterpie', 6, { x: 5, y: 3 }));
        sim = applyEvent(sim, host.enemyActed('enemy-0', 'move', 'left', { x: 20, y: 7 }));
        sim = applyEvent(sim, host.setEnemyHp('enemy-r1', 2));
        expect(sim.enemies!['enemy-0'].coatDraw).toBe(0);
        expect(sim.enemies!['enemy-r1'].coatDraw).toBe(9);
        expect(sim.enemies!['enemy-r2']).not.toHaveProperty('coatDraw');
        expect(sim.reinforcements.map(r => r.coatDraw)).toEqual([9, undefined]);
    });

    it('seeded enemy spawns give every enemy an authoritative position', () => {
        const seeded = seedEnemies(seedState(), [
            { enemyId: 'enemy-0', pos: { x: 21, y: 7 }, dir: 'up', species: 'Rattata', level: 5, shiny: false },
            { enemyId: 'enemy-1', pos: { x: 9, y: 3 }, dir: 'down', species: 'Rattata', level: 5, shiny: false },
        ]);
        expect(seeded.enemies!['enemy-0']).toEqual({
            pos: { x: 21, y: 7 }, dir: 'up', hp: -1, species: 'Rattata', level: 5, shiny: false,
        });
        // Two clients seeding the same deterministic spawn agree byte-for-byte
        const again = seedEnemies(seedState(), [
            { enemyId: 'enemy-0', pos: { x: 21, y: 7 }, dir: 'up', species: 'Rattata', level: 5, shiny: false },
            { enemyId: 'enemy-1', pos: { x: 9, y: 3 }, dir: 'down', species: 'Rattata', level: 5, shiny: false },
        ]);
        expect(floorStateHash(seeded)).toBe(floorStateHash(again));
        // A replicated position always beats a (re-)seed
        const host = new FloorHost(2);
        const moved = applyEvent(
            seeded,
            host.enemyActed('enemy-0', 'move', 'left', { x: 20, y: 7 }),
        );
        const reseeded = seedEnemies(moved, [{ enemyId: 'enemy-0', pos: { x: 21, y: 7 }, dir: 'up', species: 'Rattata', level: 5, shiny: false }]);
        expect(reseeded.enemies!['enemy-0'].pos).toEqual({ x: 20, y: 7 });
    });

    it('an enemy attack re-anchors the attacker tile via `at`', () => {
        const host = new FloorHost(2);
        let state = seedState();
        state = applyEvent(
            state,
            host.enemyActed('enemy-3', 'attack', 'up', undefined, 'Tackle', { x: 21, y: 7 }, [
                { targetPeerId: PEER, damage: 3, crit: false, eff: 1 },
            ]),
        );
        expect(state.enemies!['enemy-3'].pos).toEqual({ x: 21, y: 7 });
        expect(state.enemies!['enemy-3'].dir).toBe('up');
    });

    it('reinforcements enter the live-enemy map at their spawn tile', () => {
        const host = new FloorHost(2);
        const state = applyEvent(seedState(), host.reinforceEnemy('enemy-r1', 'Zubat', 3, { x: 4, y: 8 }));
        expect(state.enemies!['enemy-r1'].pos).toEqual({ x: 4, y: 8 });
    });

    it('peersInDanger flags players within combat range from shared state only', () => {
        let state = seedState(); // HOST at (5,5), PEER at (6,5)
        state = seedEnemies(state, [{ enemyId: 'enemy-0', pos: { x: 9, y: 5 }, dir: 'left', species: 'Rattata', level: 5, shiny: false }]);
        // Enemy at distance 3 from PEER (in range), 4 from HOST (in range: ≤5)
        expect(peersInDanger(state)).toEqual(new Set([HOST, PEER]));
        // Far-away enemy endangers nobody
        let far = seedEnemies(seedState(), [{ enemyId: 'enemy-1', pos: { x: 30, y: 20 }, dir: 'down', species: 'Rattata', level: 5, shiny: false }]);
        expect(peersInDanger(far)).toEqual(new Set());
        // Unknown positions (never seeded/moved) don't count
        far = {
            ...far,
            enemies: {
                'enemy-2': { pos: { x: -1, y: -1 }, dir: 'down', hp: -1, species: '', level: 0, shiny: false },
            },
        };
        expect(peersInDanger(far)).toEqual(new Set());
    });

    it('player-inflicted enemy effects are ordered, free, and state-neutral', () => {
        const host = new FloorHost(2);
        let state = seedState();
        const events = host.validate(state, PEER, {
            kind: 'enemyEffect',
            enemyId: 'enemy-1',
            boosts: { def: -2 },
        });
        expect(events).toHaveLength(1);
        expect(events[0].body).toEqual({
            kind: 'enemyEffectSet',
            enemyId: 'enemy-1',
            byPeerId: PEER,
            status: undefined,
            boosts: { def: -2 },
        });
        // Costs no action and doesn't touch the hashed shared state
        const before = floorStateHash(state);
        state = applyEvent(state, events[0]);
        expect(floorStateHash(state)).toBe(before);
        expect(state.peers[PEER].spent).toBe(0);
        // Effects on already-defeated enemies are dropped
        state = applyEvent(state, host.validate(state, HOST, { kind: 'defeatEnemy', enemyId: 'enemy-1' })[0]);
        expect(
            host.validate(state, PEER, { kind: 'enemyEffect', enemyId: 'enemy-1', status: ['sleep'] }),
        ).toEqual([]);
    });

    it('a throw spends the action and replays for peers', () => {
        const host = new FloorHost(2);
        let state = seedCombat(seedState());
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

    it("a throw's flight and whirl reach its peers, so they replay it in the thrower's order", () => {
        const flight = { from: { x: 5, y: 5 }, to: { x: 1, y: 5 }, pierce: false, impactMs: 144 };
        const [threw] = new FloorHost(2).validate(seedCombat(seedState()), PEER, {
            kind: 'throwItem', direction: 'left', itemKey: 'rock_brown', flight, hitDelayMs: 180, animMs: 180,
        });
        expect(threw.body).toEqual({
            kind: 'peerThrew', peerId: PEER, direction: 'left', itemKey: 'rock_brown', flight, hitDelayMs: 180, animMs: 180,
        });
    });
});

/** One opening-roster enemy, as the scene seeds it. */
function seeded(enemyId: string, species: string, x: number, over: Partial<SeededEnemy> = {}): SeededEnemy {
    return { enemyId, pos: { x, y: 3 }, dir: 'down', species, level: 5, shiny: false, ...over };
}

/**
 * The scene's half of a repair, as plain data: what the bodies on screen
 * would be once `DungeonScene.repairEnemyRoster` has applied a plan.
 */
function applyRepair(local: LocalEnemy[], shared: FloorSimState): LocalEnemy[] {
    const plan = planEnemyRosterRepair(local, {
        hosting: false,
        enemies: shared.enemies ?? {},
        defeated: shared.defeatedEnemies,
    });
    const byId = new Map(local.map(enemy => [enemy.id, enemy]));
    for (const id of plan.remove) byId.delete(id);
    for (const live of [...plan.spawn, ...plan.respecies]) {
        byId.set(live.enemyId, { id: live.enemyId, species: live.species, shiny: live.shiny });
    }
    return [...byId.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
}

describe('enemy identity in shared state (doc 51 §3)', () => {
    it('two rosters that differ only in species hash differently', () => {
        const host = seedEnemies(seedState(), [seeded('enemy-0', 'Rattata', 9), seeded('enemy-1', 'Pidgey', 12)]);
        const guest = seedEnemies(seedState(), [seeded('enemy-0', 'Rattata', 9), seeded('enemy-1', 'Zubat', 12)]);
        expect(floorStateHash(guest)).not.toBe(floorStateHash(host));
        // …and in level or shininess alone, the other two draws a split shifts.
        const levelled = seedEnemies(seedState(), [
            seeded('enemy-0', 'Rattata', 9), seeded('enemy-1', 'Pidgey', 12, { level: 6 }),
        ]);
        const shiny = seedEnemies(seedState(), [
            seeded('enemy-0', 'Rattata', 9), seeded('enemy-1', 'Pidgey', 12, { shiny: true }),
        ]);
        expect(floorStateHash(levelled)).not.toBe(floorStateHash(host));
        expect(floorStateHash(shiny)).not.toBe(floorStateHash(host));
        // The same roster still agrees byte for byte.
        const again = seedEnemies(seedState(), [seeded('enemy-0', 'Rattata', 9), seeded('enemy-1', 'Pidgey', 12)]);
        expect(floorStateHash(again)).toBe(floorStateHash(host));
    });

    it('events keep who an enemy is; a reinforcement arrives with it', () => {
        const floorHost = new FloorHost(2);
        let state = seedEnemies(seedState(), [seeded('enemy-0', 'Rattata', 9, { shiny: true })]);
        state = applyEvent(state, floorHost.enemyActed('enemy-0', 'move', 'left', { x: 8, y: 3 }));
        state = applyEvent(state, floorHost.setEnemyHp('enemy-0', 4));
        expect(state.enemies!['enemy-0']).toEqual({
            pos: { x: 8, y: 3 }, dir: 'left', hp: 4, species: 'Rattata', level: 5, shiny: true,
        });
        state = applyEvent(state, floorHost.reinforceEnemy('enemy-r1', 'Zubat', 7, { x: 4, y: 8 }, true));
        expect(state.enemies!['enemy-r1']).toMatchObject({ species: 'Zubat', level: 7, shiny: true });
        // An event for an id nobody seeded here names nobody yet.
        state = applyEvent(state, floorHost.setEnemyHp('enemy-5', 9));
        expect(state.enemies!['enemy-5']).toMatchObject({ species: '', level: 0, shiny: false });
    });

    it('a re-seed never writes this client\'s own draw over an adopted identity', () => {
        const adopted = seedEnemies(seedState(), [seeded('enemy-1', 'Pidgey', 12)]);
        const reseeded = seedEnemies(adopted, [seeded('enemy-1', 'Zubat', 12, { level: 9, shiny: true })]);
        expect(reseeded.enemies!['enemy-1']).toMatchObject({ species: 'Pidgey', level: 5, shiny: false });
    });

    it('after adopting the host\'s snapshot, the planned repair makes the scene roster the shared one', () => {
        // The host drew enemy-1 as Pidgey and enemy-2 as a shiny Caterpie; the
        // guest's split stream drew a Zubat, a plain Caterpie and an enemy-3
        // the host never had — and never saw the host's reinforcement.
        const floorHost = new FloorHost(2);
        let host = seedEnemies(seedState(), [
            seeded('enemy-0', 'Rattata', 9),
            seeded('enemy-1', 'Pidgey', 12),
            seeded('enemy-2', 'Caterpie', 15, { shiny: true }),
        ]);
        host = applyEvent(host, floorHost.reinforceEnemy('enemy-r1', 'Geodude', 6, { x: 20, y: 3 }));
        const guestRoster = [
            seeded('enemy-0', 'Rattata', 9),
            seeded('enemy-1', 'Zubat', 12),
            seeded('enemy-2', 'Caterpie', 15),
            seeded('enemy-3', 'Oddish', 18),
        ];
        const guest = { ...seedEnemies(seedState(), guestRoster), seq: host.seq };
        const scene: LocalEnemy[] = guestRoster.map(e => ({ id: e.enemyId, species: e.species, shiny: e.shiny }));
        // The hash sees the split…
        expect(floorStateHash(guest)).not.toBe(floorStateHash(host));
        // …the guest adopts the snapshot, through the wire's own gate…
        const adopted = parseFloorSnapshot(JSON.parse(JSON.stringify(host)))!;
        expect(floorStateHash(adopted)).toBe(floorStateHash(host));
        // …and the repair carries it to the bodies.
        const repaired = applyRepair(scene, adopted);
        const shared = Object.entries(adopted.enemies!)
            .map(([id, e]) => ({ id, species: e.species, shiny: e.shiny }))
            .sort((a, b) => (a.id < b.id ? -1 : 1));
        expect(repaired).toEqual(shared);
        // A second pass has nothing left to do.
        expect(applyRepair(repaired, adopted)).toEqual(repaired);
    });
});

describe('thrown supportive items at teammates (doc 06 §3.6 owner authority)', () => {
    it('a valid itemHitPeer intent orders a peerItemApplied event', () => {
        const host = new FloorHost(2);
        const state = seedState();
        const events = host.validate(state, HOST, {
            kind: 'itemHitPeer',
            targetPeerId: PEER,
            itemKey: 'rawst_berry',
        });
        expect(events).toHaveLength(1);
        expect(events[0].body).toMatchObject({
            kind: 'peerItemApplied',
            targetPeerId: PEER,
            byPeerId: HOST,
            itemKey: 'rawst_berry',
        });
    });

    it('a target missing from the floor roster is rejected', () => {
        const host = new FloorHost(2);
        const state = seedState();
        const events = host.validate(state, HOST, {
            kind: 'itemHitPeer',
            targetPeerId: 'zzz-not-here',
            itemKey: 'rawst_berry',
        });
        expect(events).toHaveLength(0);
    });
});

describe('teammate friendly fire (confusion / room-wide moves)', () => {
    it('a valid attackHitPeer intent orders a peerAttackApplied event', () => {
        const host = new FloorHost(2);
        const state = seedState();
        const events = host.validate(state, HOST, {
            kind: 'attackHitPeer',
            targetPeerId: PEER,
            damage: 17,
            moveName: 'Surf',
            status: ['confusion'],
            crit: true,
            eff: 2,
        });
        expect(events).toHaveLength(1);
        // The numbers ride through untouched — the attacker resolved them,
        // the target's own client applies them (owner authority).
        expect(events[0].body).toMatchObject({
            kind: 'peerAttackApplied',
            targetPeerId: PEER,
            byPeerId: HOST,
            damage: 17,
            moveName: 'Surf',
            status: ['confusion'],
            crit: true,
            eff: 2,
        });
    });

    it('a target missing from the floor roster is rejected', () => {
        const host = new FloorHost(2);
        const state = seedState();
        expect(
            host.validate(state, HOST, {
                kind: 'attackHitPeer',
                targetPeerId: 'zzz-not-here',
                damage: 9,
            }),
        ).toHaveLength(0);
    });

    it('reporting a hit never spends the reporter’s action (the swing already did)', () => {
        const host = new FloorHost(2);
        let state = seedCombat(seedState());
        const events = host.validate(state, PEER, {
            kind: 'attackHitPeer',
            targetPeerId: HOST,
            damage: 5,
        });
        for (const event of events) state = applyEvent(state, event);
        expect(state.peers[PEER].spent).toBe(0);
    });
});

describe('teammate swap is mutual (doc 10 §3.1, owner 2026-11-06)', () => {
    // HOST stands at 5,5 and PEER at 6,5 — neighbours.
    const hostIntoPeer = { kind: 'move', to: { x: 6, y: 5 }, roomIndex: 0, swapOffer: true } as const;
    const peerIntoHost = { kind: 'move', to: { x: 5, y: 5 }, roomIndex: 0, swapOffer: true } as const;

    function run(host: FloorHost, state: FloorSimState, from: string, intent: Parameters<FloorHost['validate']>[2]) {
        const events = host.validate(state, from, intent);
        return { events, state: events.reduce(applyEvent, state) };
    }

    it('a one-sided walk into a teammate is a bump: no event, no step, no turn spent', () => {
        const host = new FloorHost(2);
        const before = seedCombat(seedState());
        const { events, state } = run(host, before, HOST, hostIntoPeer);
        expect(events).toEqual([]);
        expect(state.peers[HOST]).toEqual(before.peers[HOST]);
        expect(state.peers[PEER]).toEqual(before.peers[PEER]);
        expect(roundLaggards(state)).toEqual([HOST, PEER]);
    });

    it('both walking into each other in one round is the swap, and it spends BOTH turns', () => {
        const host = new FloorHost(2);
        let state = seedCombat(seedState());
        state = run(host, state, HOST, hostIntoPeer).state;
        const { events, state: after } = run(host, state, PEER, peerIntoHost);

        const moves = events.filter(e => e.body.kind === 'peerMoved').map(e => e.body);
        expect(moves).toEqual([
            expect.objectContaining({ peerId: PEER, to: { x: 5, y: 5 }, swap: true }),
            expect.objectContaining({ peerId: HOST, to: { x: 6, y: 5 }, swap: true }),
        ]);
        expect(moves.some(body => 'free' in body && body.free)).toBe(false);
        expect(after.peers[HOST].pos).toEqual({ x: 6, y: 5 });
        expect(after.peers[PEER].pos).toEqual({ x: 5, y: 5 });
        // Both were the round's last laggards: the swap closes it
        expect(events.at(-1)!.body).toEqual({ kind: 'roundAdvanced', round: 1 });
        expect(after.round).toBe(1);
    });

    it('the swap spends each turn even when a third player still owes theirs', () => {
        const host = new FloorHost(2);
        let state = upsertPeer(seedCombat(seedState()), 'ccc-third', { x: 7, y: 5 }, 0);
        state = run(host, state, HOST, hostIntoPeer).state;
        state = run(host, state, PEER, peerIntoHost).state;
        expect(state.round).toBe(0);
        expect(state.peers[HOST].spent).toBe(1);
        expect(state.peers[PEER].spent).toBe(1);
        expect(roundLaggards(state)).toEqual(['ccc-third']);
        // …so neither can act again this round: an attack is refused
        expect(host.validate(state, HOST, { kind: 'wait' })).toEqual([]);
    });

    it('a mutual swap out of combat is two free steps, the same as two walks', () => {
        const host = new FloorHost(2);
        let state = seedState();
        state = run(host, state, HOST, hostIntoPeer).state;
        state = run(host, state, PEER, peerIntoHost).state;
        expect(state.peers[HOST].pos).toEqual({ x: 6, y: 5 });
        expect(state.peers[PEER].pos).toEqual({ x: 5, y: 5 });
        expect(state.peers[HOST].spent).toBe(0);
        expect(state.peers[PEER].spent).toBe(0);
    });

    it('a swap against a player who already locked an action is blocked, and keeps no offer', () => {
        const host = new FloorHost(2);
        let state = upsertPeer(seedCombat(seedState()), 'ccc-third', { x: 7, y: 5 }, 0);
        // PEER locks a wait first
        state = run(host, state, PEER, { kind: 'wait' }).state;
        const { events, state: after } = run(host, state, HOST, hostIntoPeer);
        expect(events).toEqual([]);
        expect(after.peers[HOST]).toEqual(state.peers[HOST]);
        expect(after.peers[PEER].pos).toEqual({ x: 6, y: 5 });
    });

    it('an offer the offerer has since answered with another action is withdrawn', () => {
        const host = new FloorHost(2);
        let state = seedState();
        state = run(host, state, HOST, hostIntoPeer).state;
        // HOST changes their mind and steps away (a free step out of combat)
        state = run(host, state, HOST, { kind: 'move', to: { x: 4, y: 5 }, roomIndex: 0 }).state;
        state = run(host, state, HOST, { kind: 'move', to: { x: 5, y: 5 }, roomIndex: 0 }).state;
        // Back on the old tile, but the offer went with the first step
        const { events } = run(host, state, PEER, peerIntoHost);
        expect(events).toEqual([]);
    });

    it('an offer lasts one round: the walk back after the round turned over is a new bump', () => {
        const host = new FloorHost(2);
        let state = seedState();
        state = run(host, state, HOST, hostIntoPeer).state;
        // HOST stands still; PEER's two free steps (away and back) are the
        // free-roam quota of a round, so the world turns over
        state = run(host, state, PEER, { kind: 'move', to: { x: 7, y: 5 }, roomIndex: 0 }).state;
        state = run(host, state, PEER, { kind: 'move', to: { x: 6, y: 5 }, roomIndex: 0 }).state;
        expect(state.round).toBe(1);
        // Same tiles as the offer, but a round later: a new bump, not a swap
        expect(run(host, state, PEER, peerIntoHost).events).toEqual([]);
    });

    it('a step into a teammate is never a shove, whatever the intent claims', () => {
        const host = new FloorHost(2);
        const state = seedState();
        // An older client that traded locally sends swap:true; a plain step
        // is a same-tile race. Both roll the mover back.
        for (const intent of [
            { kind: 'move', to: { x: 6, y: 5 }, roomIndex: 0, swap: true },
            { kind: 'move', to: { x: 6, y: 5 }, roomIndex: 0 },
        ] as const) {
            expect(host.validate(state, HOST, intent).map(e => e.body)).toEqual([
                { kind: 'moveRejected', peerId: HOST, at: { x: 5, y: 5 }, reason: 'occupied' },
            ]);
        }
    });

    it('offers only stand between neighbours on one team', () => {
        const host = new FloorHost(2);
        // Not a neighbour: PEER two tiles off
        let far = upsertPeer(seedState(), PEER, { x: 7, y: 5 }, 0);
        far = run(host, far, HOST, { ...hostIntoPeer, to: { x: 7, y: 5 } }).state;
        expect(run(host, far, PEER, { ...peerIntoHost }).events).toEqual([]);
        // Nobody standing there
        expect(run(new FloorHost(2), seedState(), HOST, { ...hostIntoPeer, to: { x: 5, y: 6 } }).events).toEqual([]);
    });

    it('swap events replay to identical hashes on independent sims', () => {
        const host = new FloorHost(2);
        let authoritative = seedCombat(seedState());
        const log: FloorEvent[] = [];
        for (const [from, intent] of [[HOST, hostIntoPeer], [PEER, peerIntoHost]] as const) {
            for (const event of host.validate(authoritative, from, intent)) {
                log.push(event);
                authoritative = applyEvent(authoritative, event);
            }
        }
        expect(log.length).toBeGreaterThan(0);
        expect(floorStateHash(replay(log, seedCombat(seedState())))).toBe(floorStateHash(authoritative));
        // …and the wire form survives the parse every client runs
        expect(log.map(event => parseFloorEvent(event))).toEqual(log);
    });

    it('an unseeded mover still gets no events (no-origin edge)', () => {
        const host = new FloorHost(2);
        let state = initialFloorState(2, HOST);
        state = upsertPeer(state, PEER, { x: 6, y: 5 }, 0);
        const events = host.validate(state, 'ghost-unknown', hostIntoPeer);
        expect(events).toHaveLength(0);
    });
});

/**
 * Walking past the calm Kecleon shopkeeper (owner 2026-10-05). The mover's
 * own engine traded places locally and sent `swap: true`; the host orders his
 * half as an ordinary enemy step, ahead of the mover's, so shared state — the
 * thing every client's drift check compares against — agrees with the swap.
 * A hostile shopkeeper is any other enemy: the step is 'occupied'.
 */
describe('walking past the Kecleon shopkeeper (owner 2026-10-05)', () => {
    /** HOST at 5,5 — PEER at 6,5 — shopkeeper at 5,6, below the host. */
    function withKeeper(state: FloorSimState): FloorSimState {
        return seedEnemies(state, [
            {
                enemyId: KECLEON_SHOPKEEPER_ID,
                pos: { x: 5, y: 6 },
                dir: 'down',
                species: 'Kecleon',
                level: 50,
                shiny: false,
            },
        ]);
    }
    const intoKeeper = { kind: 'move', to: { x: 5, y: 6 }, roomIndex: 0, swap: true } as const;

    it('a deliberate step into a calm shopkeeper orders his step, then the mover’s', () => {
        const host = new FloorHost(2);
        let state = withKeeper(seedState());
        const events = host.validate(state, HOST, intoKeeper);

        expect(events.map(e => e.body.kind)).not.toContain('moveRejected');
        expect(events[0].body).toEqual({
            kind: 'enemyActed',
            enemyId: KECLEON_SHOPKEEPER_ID,
            action: 'move',
            direction: 'up',
            to: { x: 5, y: 5 },
            swap: true,
        });
        expect(events[1].body).toMatchObject({ kind: 'peerMoved', peerId: HOST, to: { x: 5, y: 6 } });

        for (const event of events) state = applyEvent(state, event);
        expect(state.peers[HOST].pos).toEqual({ x: 5, y: 6 });
        expect(state.enemies?.[KECLEON_SHOPKEEPER_ID]?.pos).toEqual({ x: 5, y: 5 });
    });

    it('replays to identical hashes on an independent sim', () => {
        const host = new FloorHost(2);
        let authoritative = withKeeper(seedState());
        const log: FloorEvent[] = [];
        for (const event of host.validate(authoritative, HOST, intoKeeper)) {
            log.push(event);
            authoritative = applyEvent(authoritative, event);
        }
        expect(floorStateHash(replay(log, withKeeper(seedState())))).toBe(
            floorStateHash(authoritative),
        );
    });

    it('a hostile shopkeeper is an enemy like any other — the step is occupied', () => {
        const host = new FloorHost(2);
        const state = { ...withKeeper(seedState()), shopHostile: true };
        const events = host.validate(state, HOST, intoKeeper);
        expect(events).toHaveLength(1);
        expect(events[0].body).toMatchObject({ kind: 'moveRejected', peerId: HOST, reason: 'occupied' });
    });

    it('no swap flag (the mover thought the tile was empty) is still a rejection', () => {
        const host = new FloorHost(2);
        const events = host.validate(withKeeper(seedState()), HOST, { ...intoKeeper, swap: undefined });
        expect(events.map(e => e.body.kind)).toEqual(['moveRejected']);
    });

    it('a mover the host does not see beside him is rejected, never a teleport', () => {
        const host = new FloorHost(2);
        // The host's shared tile is two rows above him: a stale view of the board
        let state = withKeeper(seedState());
        state = upsertPeer(state, HOST, { x: 5, y: 3 }, 0);
        const events = host.validate(state, HOST, intoKeeper);
        expect(events.map(e => e.body.kind)).toEqual(['moveRejected']);
        expect(state.enemies?.[KECLEON_SHOPKEEPER_ID]?.pos).toEqual({ x: 5, y: 6 });
    });

    it('an ally’s trade: the host orders his half as a swap step every client replays', () => {
        const host = new FloorHost(2);
        let state = withKeeper(seedState());
        // PEER's own ally (not in shared state) walked from 6,6 into him at 5,6
        const events = host.validate(state, PEER, {
            kind: 'shopkeeperSwap',
            from: { x: 5, y: 6 },
            to: { x: 6, y: 6 },
        });
        expect(events.map(e => e.body)).toEqual([
            {
                kind: 'enemyActed',
                enemyId: KECLEON_SHOPKEEPER_ID,
                action: 'move',
                direction: 'right',
                to: { x: 6, y: 6 },
                swap: true,
            },
        ]);
        const spentBefore = state.peers[PEER].spent;
        for (const event of events) state = applyEvent(state, event);
        expect(state.enemies?.[KECLEON_SHOPKEEPER_ID]?.pos).toEqual({ x: 6, y: 6 });
        // The ally's step was the round's, not the player's
        expect(state.peers[PEER].spent).toBe(spentBefore);
    });

    it('an ally’s trade the host cannot accept re-asserts his real tile', () => {
        const refused = (state: FloorSimState, intent: { from: { x: number; y: number }; to: { x: number; y: number } }) => {
            const events = new FloorHost(2).validate(state, PEER, { kind: 'shopkeeperSwap', ...intent });
            expect(events.map(e => e.body)).toEqual([
                expect.objectContaining({
                    kind: 'enemyActed',
                    enemyId: KECLEON_SHOPKEEPER_ID,
                    to: { x: 5, y: 6 },
                    swap: true,
                }),
            ]);
        };
        const calm = withKeeper(seedState());
        // Turned hostile while the report was in flight
        refused({ ...calm, shopHostile: true }, { from: { x: 5, y: 6 }, to: { x: 6, y: 6 } });
        // Not where the sender thought he was
        refused(calm, { from: { x: 4, y: 6 }, to: { x: 4, y: 7 } });
        // Onto a player — HOST stands on 5,5
        refused(calm, { from: { x: 5, y: 6 }, to: { x: 5, y: 5 } });
        // More than one step: that would be a teleport
        refused(calm, { from: { x: 5, y: 6 }, to: { x: 5, y: 8 } });
    });

    it('only the shopkeeper trades places — any other enemy is still occupied', () => {
        const host = new FloorHost(2);
        const state = seedEnemies(seedState(), [
            { enemyId: 'kecleon-thief-hunter-0', pos: { x: 5, y: 6 }, dir: 'down', species: 'Kecleon', level: 50, shiny: false },
        ]);
        const events = host.validate(state, HOST, intoKeeper);
        expect(events.map(e => e.body.kind)).toEqual(['moveRejected']);
    });
});

/**
 * Death leaves the board AND the round (owner report 2026-09-21).
 *
 * Two reports, one defect: a defeated player stayed a participant. Their
 * roster entry kept reserving its tile, so a teammate walking through the
 * corridor got an 'occupied' rejection and the rollback snapped them back
 * ("my dead body was blocking a corridor… players get teleported back"), and
 * the same entry kept gating the round lockstep on an action they could never
 * commit — the soft lock that ends the floor for everybody still standing.
 */
describe('a defeated player leaves the board and leaves the round', () => {
    /** Down PEER through the host, with the host seeing hp 0 for itself. */
    function downPeer(host: FloorHost, state: FloorSimState, peerId = PEER): FloorSimState {
        const events = host.faintPeer(state, peerId, HOST, 0);
        expect(events.length).toBeGreaterThan(0);
        return events.reduce(applyEvent, state);
    }

    it('frees the tile they fell on — the walker is not rejected and not rolled back', () => {
        const host = new FloorHost(2);
        let state = downPeer(host, seedCombat(seedState()));
        expect(state.downed).toEqual([PEER]);

        // HOST walks onto the corridor tile PEER is lying on
        const events = host.validate(state, HOST, { kind: 'move', to: { x: 6, y: 5 } });
        expect(events.map(e => e.body.kind)).not.toContain('moveRejected');
        state = events.reduce(applyEvent, state);
        expect(state.peers[HOST].pos).toEqual({ x: 6, y: 5 });
        // Both players are on the same tile in shared state, which is fine:
        // only one of them is standing on it.
        expect(state.peers[PEER].pos).toEqual({ x: 6, y: 5 });
    });

    it('a live teammate on the tile is still a rejection — the rule only sheds the DEAD', () => {
        const host = new FloorHost(2);
        const state = seedCombat(seedState());
        expect(
            host.validate(state, HOST, { kind: 'move', to: { x: 6, y: 5 } }).map(e => e.body.kind),
        ).toEqual(['moveRejected']);
    });

    it('a dead peer cannot hold the round open — it closes the moment they go down', () => {
        const host = new FloorHost(2);
        let state = seedCombat(seedState());

        // HOST commits; the round is now waiting on PEER alone
        state = host.validate(state, HOST, { kind: 'wait' }).reduce(applyEvent, state);
        expect(state.round).toBe(0);
        expect(roundLaggards(state)).toEqual([PEER]);
        expect(roundComplete(state)).toBe(false);

        // PEER goes down without ever committing one. Before the fix this
        // state was terminal: the round waited for an action that could
        // never arrive, and the whole floor stalled behind it.
        const events = host.faintPeer(state, PEER, HOST, 0);
        expect(events.map(e => e.body.kind)).toEqual(['peerFainted', 'roundAdvanced']);
        state = events.reduce(applyEvent, state);
        expect(state.round).toBe(1);
        expect(roundLaggards(state)).toEqual([HOST]);

        // …and rounds keep turning over for the survivor, one per action
        for (let i = 0; i < 3; i++) {
            const turn = host.validate(state, HOST, { kind: 'wait' });
            expect(turn.map(e => e.body.kind)).toEqual(['peerWaited', 'roundAdvanced']);
            state = turn.reduce(applyEvent, state);
        }
        expect(state.round).toBe(4);
    });

    it('a dead peer is not "in danger" and never gates, however close the enemy stands', () => {
        const host = new FloorHost(2);
        const state = downPeer(host, seedCombat(seedState()));
        expect(peersInDanger(state).has(PEER)).toBe(false);
        expect(engagedPeers(state).has(PEER)).toBe(false);
        expect(stepSpendsAction(state, PEER)).toBe(false);
    });

    it('a dead peer does not count toward the free-roam world tick either', () => {
        const host = new FloorHost(2);
        // No enemies: nobody is engaged, so the world ticks after roughly
        // one free step per LIVING player — a corpse owes no step.
        let state = downPeer(host, seedState());
        const step = host.validate(state, HOST, { kind: 'move', to: { x: 5, y: 6 } });
        expect(step.map(e => e.body.kind)).toEqual(['peerMoved', 'roundAdvanced']);
        state = step.reduce(applyEvent, state);
        expect(state.round).toBe(1);
    });

    it('drops a downed peer’s action intents outright — never a rollback event', () => {
        const host = new FloorHost(2);
        const state = downPeer(host, seedCombat(seedState()));
        for (const intent of [
            { kind: 'move', to: { x: 5, y: 6 } },
            { kind: 'attack', direction: 'up', moveName: 'Tackle' },
            { kind: 'wait' },
            { kind: 'throwItem', direction: 'up', itemKey: 'gravelrock' },
        ] as const) {
            expect(host.validate(state, PEER, intent)).toEqual([]);
        }
    });

    it('is host-ordered and idempotent: no evidence, no faint; twice down, one event', () => {
        const host = new FloorHost(2);
        let state = seedCombat(seedState());
        // The host only orders a KO it can see in its OWN presence view
        expect(host.faintPeer(state, PEER, HOST, 12)).toEqual([]);
        expect(host.faintPeer(state, PEER, HOST, undefined)).toEqual([]);
        // …and only for somebody actually in this floor's roster
        expect(host.faintPeer(state, 'zzz-stranger', HOST, 0)).toEqual([]);

        state = downPeer(host, state);
        // The reporter's back-stop replays the intent until the echo lands;
        // every repeat past the first has to be a no-op
        expect(host.faintPeer(state, PEER, HOST, 0)).toEqual([]);
        expect(state.downed).toEqual([PEER]);
    });

    it('a revive puts them back on the board and back in the round roster', () => {
        const host = new FloorHost(2);
        let state = downPeer(host, seedCombat(seedState()));

        const revive = host.validate(state, HOST, { kind: 'reviveTeammate', targetPeerId: PEER });
        expect(revive.map(e => e.body.kind)).toEqual(['peerRevived']);
        state = revive.reduce(applyEvent, state);

        expect(state.downed).toEqual([]);
        expect(engagedPeers(state).has(PEER)).toBe(true);
        expect(roundLaggards(state)).toContain(PEER);
        // Their tile is solid again — and they can take turns again
        expect(
            host.validate(state, HOST, { kind: 'move', to: { x: 6, y: 5 } }).map(e => e.body.kind),
        ).toEqual(['moveRejected']);
        expect(
            host.validate(state, PEER, { kind: 'wait' }).map(e => e.body.kind),
        ).toContain('peerWaited');
        // Reviving somebody who is already standing is refused, so two
        // teammates racing to the same body don't both order one — and the
        // refusal is an EVENT, because the loser has already spent a seed
        expect(
            host
                .validate(state, HOST, { kind: 'reviveTeammate', targetPeerId: PEER })
                .map(e => e.body.kind),
        ).toEqual(['reviveRejected']);
    });

    it('refuses a revive out loud so the reviver can refund the seed', () => {
        const host = new FloorHost(2);
        const state = downPeer(host, seedCombat(seedState()));

        // Nobody down under that id: a stranger, and a teammate who is up
        for (const target of ['zzz-stranger', HOST]) {
            const refusal = host.validate(state, PEER === target ? HOST : PEER, {
                kind: 'reviveTeammate',
                targetPeerId: target,
            });
            expect(refusal.map(e => e.body.kind)).toEqual(['reviveRejected']);
            expect(refusal[0].body).toMatchObject({ peerId: target });
        }

        // A BODY cannot hand out seeds either — the downed peer aiming at
        // itself (or at anyone) is refused rather than silently dropped
        const fromBody = host.validate(state, PEER, {
            kind: 'reviveTeammate',
            targetPeerId: PEER,
        });
        expect(fromBody.map(e => e.body.kind)).toEqual(['reviveRejected']);
        expect(fromBody[0].body).toMatchObject({ byPeerId: PEER });

        // The refusal is ordered but changes nothing: it consumes a seq and
        // leaves the floor byte-identical, so it can never desync a party
        const before = floorStateHash(state);
        const after = fromBody.reduce(applyEvent, state);
        expect(floorStateHash(after)).toBe(before);
        expect(after.downed).toEqual([PEER]);
    });

    it('a downed peer who leaves the floor leaves the downed list with it', () => {
        const host = new FloorHost(2);
        let state = downPeer(host, seedCombat(seedState()));
        state = applyEvent(state, host.peerLeft(PEER));
        expect(state.downed).toEqual([]);
        expect(state.peers[PEER]).toBeUndefined();
    });

    it('replays to identical hashes on independent sims', () => {
        const host = new FloorHost(2);
        let authoritative = seedCombat(seedState());
        const log: FloorEvent[] = [];
        const record = (events: FloorEvent[]) => {
            for (const event of events) {
                log.push(event);
                authoritative = applyEvent(authoritative, event);
            }
        };
        record(host.faintPeer(authoritative, PEER, HOST, 0));
        record(host.validate(authoritative, HOST, { kind: 'move', to: { x: 6, y: 5 } }));
        record(host.validate(authoritative, HOST, { kind: 'reviveTeammate', targetPeerId: PEER }));

        const simA = replay(log, seedCombat(seedState()));
        const simB = replay(log, seedCombat(seedState()));
        expect(floorStateHash(simA)).toBe(floorStateHash(simB));
        expect(floorStateHash(simA)).toBe(floorStateHash(authoritative));
        // A floor where nobody has fallen still hashes the bytes it always
        // did, so a party on a mixed build agrees until the first death
        const untouched = seedCombat(seedState());
        expect(floorStateHash(untouched)).toBe(
            floorStateHash({ ...untouched, downed: undefined }),
        );
    });
});

/**
 * A player waiting on the stairs leaves the round too (owner report
 * 2026-09-22: "players get stuck waiting when one of us is standing on the
 * stairs and the other is fighting").
 *
 * Same defect as the fallen body above, reached by the other door: stepping
 * ONTO the stairs spends an action, so `spent > 0` kept the waiter in
 * `engagedPeers` — and the vote window they are standing in was 30s long (10s since 2026-09-30), so
 * the teammate mid-fight got one turn per 60s AFK backstop for the whole of
 * it. The waiter cannot act: `enterStairsWait` has already taken their body
 * off the combat grid.
 */
describe('a player waiting on the stairs leaves the round', () => {
    it('uses the canonical 10-second party wait (owner, 2026-09-30)', () => {
        expect(BALANCE.stairsVoteMs).toBe(10_000);
    });

    /** PEER steps onto the stairs at (7,5) and parks there. */
    function parkAtStairs(
        host: FloorHost,
        state: FloorSimState,
        spd?: number,
    ): FloorSimState {
        const step = host.validate(state, PEER, { kind: 'move', to: { x: 7, y: 5 }, spd });
        let next = step.reduce(applyEvent, state);
        const park = host.validate(next, PEER, { kind: 'stairsWait', waiting: true });
        next = park.reduce(applyEvent, next);
        expect(next.atStairs).toEqual([PEER]);
        return next;
    }

    it('the fighting teammate keeps getting turns — one round per action, alone', () => {
        const host = new FloorHost(2);
        // PEER travels at doubled speed, so their step onto the stairs
        // leaves HALF an allowance owed. That is the stall in its purest
        // form: engaged, one action short, and never able to take it.
        let state = parkAtStairs(host, seedCombat(seedState()), 2);
        expect(state.peers[PEER].spent).toBe(1);
        expect(state.peers[PEER].allowance).toBe(2);

        // Nothing waits on them any more…
        expect(engagedPeers(state).has(PEER)).toBe(false);
        expect(roundLaggards(state)).toEqual([HOST]);

        // …so HOST fights on, and every single action turns the round over.
        // Before the fix each of these sat until the host's 60s backstop.
        for (let i = 0; i < 4; i++) {
            const turn = host.validate(state, HOST, {
                kind: 'attack',
                direction: 'right',
                moveName: 'Tackle',
            });
            expect(turn.map(e => e.body.kind)).toEqual(['peerActed', 'roundAdvanced']);
            state = turn.reduce(applyEvent, state);
        }
        expect(state.round).toBe(4);
        // The waiter never spent another thing and never had to
        expect(state.peers[PEER].spent).toBe(0);
    });

    it('closes the round the moment they park, for everyone who already acted', () => {
        const host = new FloorHost(2);
        let state = seedCombat(seedState());

        // HOST commits; the round is now waiting on PEER alone
        state = host.validate(state, HOST, { kind: 'wait' }).reduce(applyEvent, state);
        expect(roundLaggards(state)).toEqual([PEER]);

        // PEER reaches the stairs at doubled speed — still one action owed
        const step = host.validate(state, PEER, { kind: 'move', to: { x: 7, y: 5 }, spd: 2 });
        expect(step.map(e => e.body.kind)).toEqual(['peerMoved']);
        state = step.reduce(applyEvent, state);
        expect(roundComplete(state)).toBe(false);

        // Parking is what finishes it — ordered in the same batch, not left
        // for the fighting teammate's next action to discover
        const park = host.validate(state, PEER, { kind: 'stairsWait', waiting: true });
        expect(park.map(e => e.body.kind)).toEqual(['peerAtStairs', 'roundAdvanced']);
        state = park.reduce(applyEvent, state);
        expect(state.round).toBe(1);
    });

    it('is not "in danger" and never gates, however close the fight is', () => {
        const host = new FloorHost(2);
        // (7,5) is one tile from enemy-9 at (7,6) — well inside DANGER_RANGE,
        // and the stairs often ARE the tile a fight is happening around
        const state = parkAtStairs(host, seedCombat(seedState()));
        expect(peersInDanger(state).has(PEER)).toBe(false);
        expect(engagedPeers(state).has(PEER)).toBe(false);
        expect(roundLaggards(state)).not.toContain(PEER);
        expect(stepSpendsAction(state, PEER)).toBe(false);
        // …while the teammate still fighting beside them is unaffected
        expect(peersInDanger(state).has(HOST)).toBe(true);
        expect(engagedPeers(state).has(HOST)).toBe(true);
    });

    it('does not count toward the free-roam world tick either', () => {
        const host = new FloorHost(2);
        // No enemies: nobody is engaged, so the world ticks after roughly
        // one free step per player who is still PLAYING the floor. Parking
        // itself already settled the quota PEER's own step left owing, hence
        // reading the round rather than assuming it is still 0.
        let state = parkAtStairs(host, seedState());
        const before = state.round;
        const step = host.validate(state, HOST, { kind: 'move', to: { x: 5, y: 6 } });
        expect(step.map(e => e.body.kind)).toEqual(['peerMoved', 'roundAdvanced']);
        state = step.reduce(applyEvent, state);
        expect(state.round).toBe(before + 1);
    });

    it('frees the stairs tile, so the next teammate can reach the vote', () => {
        const host = new FloorHost(2);
        const state = parkAtStairs(host, seedCombat(seedState()));
        // HOST walks onto the stairs to join the vote. The waiter's body is
        // off every client's grid already, so refusing this tile refused the
        // one square the party has to gather on.
        const events = host.validate(state, HOST, { kind: 'move', to: { x: 7, y: 5 } });
        expect(events.map(e => e.body.kind)).not.toContain('moveRejected');
        expect(events.reduce(applyEvent, state).peers[HOST].pos).toEqual({ x: 7, y: 5 });

        // A teammate who is still FIGHTING keeps their tile, as ever
        expect(
            host
                .validate(state, PEER, { kind: 'move', to: { x: 5, y: 5 } })
                .map(e => e.body.kind),
        ).toEqual(['moveRejected']);
    });

    it('is idempotent, reversible, and refused for anyone outside the roster', () => {
        const host = new FloorHost(2);
        let state = parkAtStairs(host, seedCombat(seedState()), 2);
        // The intent is re-asserted until its echo lands, so a repeat must
        // change nothing at all
        expect(host.validate(state, PEER, { kind: 'stairsWait', waiting: true })).toEqual([]);
        expect(host.validate(state, 'zzz-stranger', { kind: 'stairsWait', waiting: true }))
            .toEqual([]);

        // Stepping back off the stairs puts them back in the fight
        const off = host.validate(state, PEER, { kind: 'stairsWait', waiting: false });
        expect(off.map(e => e.body.kind)).toEqual(['peerAtStairs']);
        state = off.reduce(applyEvent, state);
        expect(state.atStairs).toEqual([]);
        expect(engagedPeers(state).has(PEER)).toBe(true);
        expect(roundLaggards(state)).toContain(PEER);
        expect(host.validate(state, PEER, { kind: 'stairsWait', waiting: false })).toEqual([]);
    });

    it('a waiter who leaves the floor leaves the stairs list with it', () => {
        const host = new FloorHost(2);
        let state = seedCombat(seedState());
        state = host.validate(state, PEER, {
            kind: 'stairsWait', waiting: true, transitionId: 7,
        }).reduce(applyEvent, state);
        state = applyEvent(state, host.peerLeft(PEER));
        expect(state.atStairs).toEqual([]);
        expect(stairsTransitionWatermark(state, PEER)).toBe(0);
        expect(state.peers[PEER]).toBeUndefined();

        // A rejoin is a fresh floor membership. Its first transition starts
        // at 1 and must not be muted by the departed incarnation's watermark.
        state = upsertPeer(state, PEER, { x: 6, y: 5 }, 0);
        const rejoin = host.validate(state, PEER, {
            kind: 'stairsWait', waiting: true, transitionId: 1,
        });
        expect(rejoin.map(event => event.body.kind)).toContain('peerAtStairs');
    });

    it.each([
        { waiter: HOST, fighter: PEER, stairs: { x: 5, y: 6 } },
        { waiter: PEER, fighter: HOST, stairs: { x: 7, y: 5 } },
    ])('keeps host and guest sims moving when $waiter is parked', ({ waiter, fighter, stairs }) => {
        const authority = new FloorHost(2);
        let hostState = seedCombat(seedState());
        let guestState = seedCombat(seedState());
        const deliver = (events: FloorEvent[]) => {
            hostState = events.reduce(applyEvent, hostState);
            guestState = events.reduce(applyEvent, guestState);
            expect(floorStateHash(guestState)).toBe(floorStateHash(hostState));
        };

        deliver(authority.validate(hostState, waiter, { kind: 'move', to: stairs, spd: 2 }));
        deliver(authority.validate(hostState, waiter, {
            kind: 'stairsWait', waiting: true, transitionId: 1,
        }));
        expect(roundLaggards(hostState)).toEqual([fighter]);

        for (let turn = 0; turn < 3; turn++) {
            const events = authority.validate(hostState, fighter, {
                kind: 'attack', direction: 'down', moveName: 'Tackle',
            });
            expect(events.map(event => event.body.kind)).toEqual([
                'peerActed', 'roundAdvanced',
            ]);
            deliver(events);
        }
        expect(hostState.round).toBe(3);
        expect(engagedPeers(hostState).has(waiter)).toBe(false);
    });

    it('closes empty combat despite a guest partial allowance', () => {
        const authority = new FloorHost(2);
        let hostState = seedCombat(seedState());
        let guestState = seedCombat(seedState());
        const deliver = (events: FloorEvent[]) => {
            hostState = events.reduce(applyEvent, hostState);
            guestState = events.reduce(applyEvent, guestState);
        };

        // Guest has spent only half its doubled-speed allowance. Even after
        // the enemy goes, `spent > 0` alone would otherwise keep it engaged.
        deliver(authority.validate(hostState, PEER, {
            kind: 'move', to: { x: 6, y: 4 }, spd: 2,
        }));
        deliver(authority.validate(hostState, HOST, {
            kind: 'stairsWait', waiting: true, transitionId: 1,
        }));
        expect(hostState.round).toBe(0);
        expect(engagedPeers(hostState)).toEqual(new Set([PEER]));

        // A defeat report can overtake the action callback that produced it.
        // Removing the final enemy is itself the combat boundary; waiting for
        // free-roam movement here left the guest's optimistic turn closed.
        const cleared = authority.validate(hostState, PEER, {
            kind: 'defeatEnemy', enemyId: 'enemy-9',
        });
        expect(cleared.map(event => event.body.kind)).toEqual([
            'enemyDefeated', 'roundAdvanced',
        ]);
        deliver(cleared);
        expect(engagedPeers(hostState).size).toBe(0);
        expect(roundLaggards(hostState)).toEqual([]);
        expect(hostState.round).toBe(1);
        expect(floorStateHash(guestState)).toBe(floorStateHash(hostState));
    });

    it('ignores delayed and duplicate stairs transitions after a cancellation', () => {
        const authority = new FloorHost(2);
        let state = seedCombat(seedState());

        // Network delay reverses the two messages: cancel #2 reaches the
        // host before enter #1. It still has to record #2 even though the
        // current boolean is already false, or #1 can resurrect the wait.
        const cancel = authority.validate(state, PEER, {
            kind: 'stairsWait', waiting: false, transitionId: 2,
        });
        expect(cancel.map(event => event.body.kind)).toEqual(['peerAtStairs']);
        state = cancel.reduce(applyEvent, state);
        expect(stairsTransitionWatermark(state, PEER)).toBe(2);
        expect(state.atStairs).toEqual([]);

        expect(authority.validate(state, PEER, {
            kind: 'stairsWait', waiting: true, transitionId: 1,
        })).toEqual([]);
        expect(authority.validate(state, PEER, {
            kind: 'stairsWait', waiting: false, transitionId: 2,
        })).toEqual([]);
        expect(state.atStairs).toEqual([]);

        const reenter = authority.validate(state, PEER, {
            kind: 'stairsWait', waiting: true, transitionId: 3,
        });
        state = reenter.reduce(applyEvent, state);
        expect(state.atStairs).toEqual([PEER]);
        expect(stairsTransitionWatermark(state, PEER)).toBe(3);
    });

    it('refuses a delayed stairs transition from the previous floor', () => {
        const authority = new FloorHost(2);
        const state = seedCombat(seedState());
        expect(authority.validate(state, PEER, {
            kind: 'stairsWait', waiting: true, floor: 1, transitionId: 9,
        })).toEqual([]);
    });

    it('replays to identical hashes on independent sims', () => {
        const host = new FloorHost(2);
        let authoritative = seedCombat(seedState());
        const log: FloorEvent[] = [];
        const record = (events: FloorEvent[]) => {
            for (const event of events) {
                log.push(event);
                authoritative = applyEvent(authoritative, event);
            }
        };
        record(host.validate(authoritative, PEER, { kind: 'move', to: { x: 7, y: 5 }, spd: 2 }));
        record(host.validate(authoritative, PEER, { kind: 'stairsWait', waiting: true }));
        record(host.validate(authoritative, HOST, { kind: 'wait' }));
        record(host.validate(authoritative, PEER, { kind: 'stairsWait', waiting: false }));

        const simA = replay(log, seedCombat(seedState()));
        const simB = replay(log, seedCombat(seedState()));
        expect(floorStateHash(simA)).toBe(floorStateHash(simB));
        expect(floorStateHash(simA)).toBe(floorStateHash(authoritative));
        // A floor nobody has reached the stairs on hashes the bytes it
        // always did — mixed-build parties agree until the first vote
        const untouched = seedCombat(seedState());
        expect(floorStateHash(untouched)).toBe(
            floorStateHash({ ...untouched, atStairs: undefined }),
        );
        // …and a floor where somebody IS parked does not
        const parked = applyEvent(untouched, {
            seq: untouched.seq + 1,
            floor: untouched.floor,
            body: { kind: 'peerAtStairs', peerId: PEER, waiting: true },
        });
        expect(floorStateHash(parked)).not.toBe(floorStateHash(untouched));
    });
});

// ─── sparring (doc 25 §9) ───

const SEAT_C = 'ccc-third';
const SEAT_D = 'ddd-fourth';

/** A 1v1 arena: HOST on team 'a', PEER on team 'b'. */
function seedSpar(
    ruleset: Partial<DojoRuleset> = {},
    seats: string[] = [HOST, PEER],
): FloorSimState {
    let state = initialFloorState(2, HOST);
    for (const [index, peerId] of seats.entries()) {
        state = upsertPeer(state, peerId, { x: 5 + index, y: 5 }, 0);
    }
    return startSparringMatch(state, normalizeRuleset({ ...DOJO_DEFAULT_RULESET, ...ruleset }), seats);
}

/** Both fighters swing at each other, so the round is owed by nobody. */
function bothWait(host: FloorHost, state: FloorSimState, seats: string[]): FloorSimState {
    let next = state;
    for (const seat of seats) {
        for (const event of host.validate(next, seat, { kind: 'wait' })) {
            next = applyEvent(next, event);
        }
    }
    return next;
}

describe('sparring: teams on the floor-sync spine (doc 25 §4)', () => {
    it('teams make the floor an arena; a run without them is untouched', () => {
        expect(isSparring(seedSpar())).toBe(true);
        expect(isSparring(seedState())).toBe(false);
        expect(teamOf(seedSpar(), HOST)).toBe('a');
        expect(teamOf(seedSpar(), PEER)).toBe('b');
        // A spectator (party peer with no seat) reads as the ally team
        expect(teamOf(seedSpar(), SEAT_C)).toBe(CO_OP_TEAM);
    });

    it('2v2 pairs adjacent seats; ffa gives every seat its own side', () => {
        const pairs = seedSpar({ mode: '2v2' }, [HOST, PEER, SEAT_C, SEAT_D]);
        expect(pairs.teams).toEqual({ [HOST]: 'a', [PEER]: 'a', [SEAT_C]: 'b', [SEAT_D]: 'b' });
        const ffa = seedSpar({ mode: 'ffa' }, [HOST, PEER, SEAT_C]);
        expect(ffa.teams).toEqual({ [HOST]: 'a', [PEER]: 'b', [SEAT_C]: 'c' });
    });

    it('arena mode engages every standing seat, with no proximity test', () => {
        // No enemies anywhere: in co-op this floor would be pure free-roam
        const state = seedSpar();
        expect(peersInDanger(state).size).toBe(0);
        expect([...engagedPeers(state)].sort()).toEqual([HOST, PEER]);
        // …so every step is a turn, which free-roam movement never is
        expect(stepSpendsAction(state, HOST)).toBe(true);
    });

    it('spectators never gate a round and eliminated fighters stop gating', () => {
        let state = seedSpar();
        state = upsertPeer(state, SEAT_C, { x: 9, y: 9 }, 0); // watching, unseated
        expect(engagedPeers(state).has(SEAT_C)).toBe(false);

        const host = new FloorHost(2);
        for (const event of host.faintPeer(state, PEER, HOST, 0)) {
            state = applyEvent(state, event);
        }
        expect(engagedPeers(state).has(PEER)).toBe(false);
    });

    it('two headless sims replaying a match log reach identical hashes', () => {
        const host = new FloorHost(2);
        let authoritative = seedSpar();
        const log: FloorEvent[] = [];
        const record = (events: FloorEvent[]) => {
            for (const event of events) {
                log.push(event);
                authoritative = applyEvent(authoritative, event);
            }
        };

        record(host.validate(authoritative, PEER, { kind: 'move', to: { x: 6, y: 6 }, roomIndex: 0 }));
        record(
            host.validate(authoritative, HOST, {
                kind: 'attackHitPeer',
                targetPeerId: PEER,
                damage: 12,
                moveName: 'Tackle',
                speed: 40,
            }),
        );
        record(host.validate(authoritative, HOST, { kind: 'wait' }));
        record(host.faintPeer(authoritative, PEER, HOST, 0));

        const simA = log.reduce((s, e) => applyEvent(s, e), seedSpar());
        const simB = log.reduce((s, e) => applyEvent(s, e), seedSpar());
        expect(floorStateHash(simA)).toBe(floorStateHash(simB));
        expect(floorStateHash(simA)).toBe(floorStateHash(authoritative));
        expect(simA.match?.result).toEqual({ winnerTeam: 'a', reason: 'ko' });
    });
});

describe('sparring: a 1v1 ends on KO, on the turn limit, and on forfeit (doc 25 §9)', () => {
    it('KO — the last team standing wins, reason ko', () => {
        const host = new FloorHost(2);
        let state = seedSpar();
        const events = host.faintPeer(state, PEER, HOST, 0);
        expect(events.map(e => e.body.kind)).toContain('peerFainted');
        expect(events.map(e => e.body.kind)).toContain('matchEnded');
        for (const event of events) state = applyEvent(state, event);
        expect(state.match?.result).toEqual({ winnerTeam: 'a', reason: 'ko' });
        expect(state.match?.wins).toEqual({ a: 1 });
    });

    it('a faint is refused unless the HOST can see hp <= 0 itself', () => {
        const state = seedSpar();
        const host = new FloorHost(2);
        // Reported down, but presence says they are on 30 HP — refused
        expect(host.faintPeer(state, PEER, HOST, 30)).toEqual([]);
        // No presence at all is not evidence of a KO either
        expect(host.faintPeer(state, PEER, HOST, undefined)).toEqual([]);
        // A spectator cannot be KO'd out of a match they are not in
        expect(host.faintPeer(state, SEAT_C, HOST, 0)).toEqual([]);
    });

    it('turn limit — team HP% decides it, and an exact tie is a draw', () => {
        const host = new FloorHost(2);
        // dojoTurnLimitMin is the floor a ruleset can ask for (normalizeRuleset)
        const LIMIT = BALANCE.dojoTurnLimitMin;
        let state = seedSpar({ turnLimit: LIMIT });
        expect(state.match?.ruleset.turnLimit).toBe(LIMIT);
        for (let round = 0; round < LIMIT; round++) {
            state = bothWait(host, state, [HOST, PEER]);
        }
        expect(state.round).toBe(LIMIT);

        const wounded = host.checkTurnLimit(state, {
            [HOST]: { hp: 40, maxHp: 50 },
            [PEER]: { hp: 5, maxHp: 50 },
        });
        expect(wounded).toHaveLength(1);
        expect(wounded[0].body).toMatchObject({
            kind: 'matchEnded',
            winnerTeam: 'a',
            reason: 'turnLimit',
        });

        const tied = host.checkTurnLimit(state, {
            [HOST]: { hp: 25, maxHp: 50 },
            [PEER]: { hp: 25, maxHp: 50 },
        });
        expect(tied[0].body).toMatchObject({ winnerTeam: null, reason: 'turnLimit' });
    });

    it('the turn limit does not fire early, and turnLimit 0 never fires', () => {
        const host = new FloorHost(2);
        let state = seedSpar({ turnLimit: BALANCE.dojoTurnLimitMin });
        state = bothWait(host, state, [HOST, PEER]);
        expect(host.checkTurnLimit(state, { [HOST]: { hp: 1, maxHp: 50 } })).toEqual([]);

        // 0 survives the clamp on purpose — it means "no limit"
        let endless = seedSpar({ turnLimit: 0 });
        expect(endless.match?.ruleset.turnLimit).toBe(0);
        const endlessHost = new FloorHost(2);
        for (let round = 0; round < BALANCE.dojoTurnLimitMin + 2; round++) {
            endless = bothWait(endlessHost, endless, [HOST, PEER]);
        }
        expect(endlessHost.checkTurnLimit(endless, { [HOST]: { hp: 1, maxHp: 50 } })).toEqual([]);
    });

    it('forfeit — giving up hands the game to whoever is left, reason forfeit', () => {
        const host = new FloorHost(2);
        let state = seedSpar();
        const events = host.validate(state, PEER, { kind: 'forfeit' });
        expect(events.map(e => e.body.kind)).toEqual(['peerForfeited', 'matchEnded']);
        for (const event of events) state = applyEvent(state, event);
        expect(state.match?.result).toEqual({ winnerTeam: 'a', reason: 'forfeit' });
    });

    it('a disconnect sweep forfeits the missing seat the same way', () => {
        const host = new FloorHost(2);
        let state = seedSpar();
        const events = host.forfeitPeer(state, PEER, 'disconnect');
        expect(events[0].body).toMatchObject({ kind: 'peerForfeited', reason: 'disconnect' });
        for (const event of events) state = applyEvent(state, event);
        expect(state.match?.result?.reason).toBe('forfeit');
    });

    it('a decided game takes no further hits, faints or forfeits', () => {
        const host = new FloorHost(2);
        let state = seedSpar();
        for (const event of host.validate(state, PEER, { kind: 'forfeit' })) {
            state = applyEvent(state, event);
        }
        expect(
            host.validate(state, HOST, { kind: 'attackHitPeer', targetPeerId: PEER, damage: 9 }),
        ).toEqual([]);
        expect(host.flushPeerHits()).toEqual([]);
        expect(host.faintPeer(state, PEER, HOST, 0)).toEqual([]);
        expect(host.forfeitPeer(state, HOST, 'quit')).toEqual([]);
    });

    it('a mutual KO in one round is an honest draw, not a coin flip', () => {
        const host = new FloorHost(2);
        let state = seedSpar();
        for (const event of host.faintPeer(state, PEER, HOST, 0)) {
            state = applyEvent(state, event);
        }
        // The first faint already decided it; the state records exactly one
        // winner and one game, and team 'b' never scores
        expect(state.match?.wins).toEqual({ a: 1 });

        // Same round, both down: build it from a 2-seat state where neither
        // faint has been ordered yet
        let both = seedSpar();
        const fresh = new FloorHost(2);
        const first = fresh.faintPeer(both, HOST, PEER, 0);
        for (const event of first) both = applyEvent(both, event);
        expect(both.match?.result).toEqual({ winnerTeam: 'b', reason: 'ko' });
    });
});

describe('sparring: same-round hits resolve in speed order (doc 25 §6)', () => {
    it('hits buffer during the round and flush fastest-first', () => {
        const host = new FloorHost(2);
        let state = seedSpar();

        // PEER reports first but is SLOWER — arrival order must not win
        expect(
            host.validate(state, PEER, {
                kind: 'attackHitPeer',
                targetPeerId: HOST,
                damage: 7,
                speed: 20,
            }),
        ).toEqual([]);
        expect(
            host.validate(state, HOST, {
                kind: 'attackHitPeer',
                targetPeerId: PEER,
                damage: 9,
                speed: 55,
            }),
        ).toEqual([]);

        // The round closing is what flushes them
        let events: FloorEvent[] = [];
        for (const seat of [HOST, PEER]) {
            const batch = host.validate(state, seat, { kind: 'wait' });
            events = [...events, ...batch];
            for (const event of batch) state = applyEvent(state, event);
        }
        const applied = events.filter(e => e.body.kind === 'peerAttackApplied');
        expect(applied).toHaveLength(2);
        expect(applied[0].body).toMatchObject({ byPeerId: HOST, damage: 9 });
        expect(applied[1].body).toMatchObject({ byPeerId: PEER, damage: 7 });
        // …and they land BEFORE the round turns over
        const kinds = events.map(e => e.body.kind);
        expect(kinds.indexOf('peerAttackApplied')).toBeLessThan(kinds.indexOf('roundAdvanced'));
    });

    it('a buffered hit keeps everything it did, its heal and its stages included', () => {
        const host = new FloorHost(2);
        let state = seedSpar();
        const effects = { damage: 0, heal: 25, cured: ['poison'], boosts: { atk: 1 }, status: ['luckyChant'] };
        host.validate(state, HOST, { kind: 'attackHitPeer', targetPeerId: PEER, moveName: 'Life Dew', speed: 55, ...effects });
        const events: FloorEvent[] = [];
        for (const seat of [HOST, PEER]) {
            for (const event of host.validate(state, seat, { kind: 'wait' })) {
                events.push(event);
                state = applyEvent(state, event);
            }
        }
        expect(events.filter(e => e.body.kind === 'peerAttackApplied').map(e => e.body)).toEqual([
            { kind: 'peerAttackApplied', targetPeerId: PEER, byPeerId: HOST, moveName: 'Life Dew', ...effects },
        ]);
    });

    it('equal speed falls back to peer id, never to packet order', () => {
        const hostA = new FloorHost(2);
        const hostB = new FloorHost(2);
        const state = seedSpar();
        const hit = (target: string) =>
            ({ kind: 'attackHitPeer', targetPeerId: target, damage: 5, speed: 30 }) as const;

        hostA.validate(state, HOST, hit(PEER));
        hostA.validate(state, PEER, hit(HOST));
        hostB.validate(state, PEER, hit(HOST)); // reversed arrival
        hostB.validate(state, HOST, hit(PEER));

        const byIdA = hostA.flushPeerHits().map(e => (e.body as { byPeerId: string }).byPeerId);
        const byIdB = hostB.flushPeerHits().map(e => (e.body as { byPeerId: string }).byPeerId);
        expect(byIdA).toEqual([HOST, PEER]);
        expect(byIdB).toEqual(byIdA);
    });

    it('carries the attacker VFX through, like peerActed does', () => {
        const host = new FloorHost(2);
        const state = seedSpar();
        host.validate(state, HOST, {
            kind: 'attackHitPeer',
            targetPeerId: PEER,
            damage: 4,
            vfx: [{ particleKey: 'ember', attacker: { x: 5, y: 5 }, target: { x: 6, y: 5 } }],
        });
        expect(host.flushPeerHits()[0].body).toMatchObject({
            vfx: [{ particleKey: 'ember' }],
        });
    });
});

describe('sparring: best-of series (doc 25 §6)', () => {
    it('a rematch clears the game and keeps the tally', () => {
        const host = new FloorHost(2);
        let state = seedSpar({ bestOf: 3 });
        for (const event of host.faintPeer(state, PEER, HOST, 0)) {
            state = applyEvent(state, event);
        }
        expect(state.match?.wins).toEqual({ a: 1 });

        for (const event of host.restartMatch(state)) state = applyEvent(state, event);
        expect(state.match?.game).toBe(2);
        expect(state.match?.result).toBeUndefined();
        expect(state.match?.fainted).toEqual([]);
        expect(state.match?.wins).toEqual({ a: 1 });

        // Game 2 to the other side — now 1-1, series still live
        for (const event of host.faintPeer(state, HOST, PEER, 0)) {
            state = applyEvent(state, event);
        }
        expect(state.match?.wins).toEqual({ a: 1, b: 1 });
    });

    it('gives every seat a fresh action budget after a partial final round', () => {
        const host = new FloorHost(2);
        let state = seedSpar({ bestOf: 3 });
        state = {
            ...state,
            peers: {
                ...state.peers,
                [HOST]: { ...state.peers[HOST], spent: 3, allowance: 3 },
                [PEER]: { ...state.peers[PEER], spent: 1, allowance: 1 },
            },
        };
        for (const event of host.faintPeer(state, PEER, HOST, 0)) state = applyEvent(state, event);
        for (const event of host.restartMatch(state)) state = applyEvent(state, event);
        expect(state.peers[HOST]).toMatchObject({ spent: 0, allowance: 1 });
        expect(state.peers[PEER]).toMatchObject({ spent: 0, allowance: 1 });
    });

    it('a duplicate matchEnded never double-counts a win', () => {
        const host = new FloorHost(2);
        let state = seedSpar();
        const events = host.faintPeer(state, PEER, HOST, 0);
        for (const event of events) state = applyEvent(state, event);
        const ended = events.find(e => e.body.kind === 'matchEnded')!;
        state = applyEvent(state, { ...ended, seq: ended.seq + 50 });
        expect(state.match?.wins).toEqual({ a: 1 });
    });

    it('a restart cannot reopen a game or rewind the round anchor', () => {
        const host = new FloorHost(2);
        let state = seedSpar();
        for (const event of host.faintPeer(state, PEER, HOST, 0)) {
            state = applyEvent(state, event);
        }
        const restart = host.restartMatch(state);
        for (const event of restart) state = applyEvent(state, event);
        const anchor = state.match?.startRound;
        // Replaying the same restart at a later seq changes nothing
        state = applyEvent(state, { ...restart[0], seq: restart[0].seq + 90 });
        expect(state.match?.game).toBe(2);
        expect(state.match?.startRound).toBe(anchor);
    });
});

describe('CO-OP REGRESSION: a floor with no teams behaves exactly as before', () => {
    it('engagedPeers is still danger-scoped, not everyone-every-round', () => {
        // Out of combat: nobody is engaged — the arena rule would say "both"
        const roaming = seedState();
        expect(engagedPeers(roaming).size).toBe(0);
        expect(stepSpendsAction(roaming, HOST)).toBe(false);

        // An enemy in range engages both, exactly as it always did
        const fighting = seedCombat(seedState());
        expect([...engagedPeers(fighting)].sort()).toEqual([HOST, PEER]);
        expect(stepSpendsAction(fighting, HOST)).toBe(true);
    });

    it('acting still engages you from outside the danger radius', () => {
        const host = new FloorHost(2);
        let state = seedState(); // no enemies at all
        const events = host.validate(state, PEER, {
            kind: 'attack',
            direction: 'up',
            moveName: 'Ember',
        });
        // Only the ACTION — the trailing roundAdvanced would reset spends,
        // which is what the old "attacking engages you" rule leans on
        state = applyEvent(state, events[0]);
        expect(engagedPeers(state).has(PEER)).toBe(true);
        expect(engagedPeers(state).has(HOST)).toBe(false);
    });

    it('friendly fire still lands immediately — it is never buffered', () => {
        const host = new FloorHost(2);
        const state = seedState();
        const events = host.validate(state, HOST, {
            kind: 'attackHitPeer',
            targetPeerId: PEER,
            damage: 6,
            moveName: 'Surf',
        });
        expect(events.map(e => e.body.kind)).toEqual(['peerAttackApplied']);
        expect(host.flushPeerHits()).toEqual([]);
    });

    it('MATCH verdicts are no-ops without a match — but a faint is not', () => {
        const host = new FloorHost(2);
        const state = seedState();
        expect(host.forfeitPeer(state, PEER, 'quit')).toEqual([]);
        expect(host.restartMatch(state)).toEqual([]);
        expect(host.checkTurnLimit(state, { [PEER]: { hp: 0, maxHp: 10 } })).toEqual([]);
        expect(host.validate(state, PEER, { kind: 'forfeit' })).toEqual([]);
        // A KO, though, is a co-op fact too since 2026-09-21: it takes the
        // fallen player off the board and out of the round on EVERY floor.
        // It just carries no verdict here, because there is no match to win.
        const faint = host.faintPeer(state, PEER, HOST, 0);
        expect(faint.map(e => e.body.kind)).toEqual(['peerFainted']);
        expect(applyEvent(state, faint[0]).match).toBeUndefined();
    });

    it('the co-op state hash is unchanged by the sparring fields', () => {
        // Sparring data only ever enters the hash when `teams` exists, so a
        // peer on an older build still agrees with us on every co-op floor
        const plain = seedCombat(seedState());
        expect(plain.teams).toBeUndefined();
        expect(plain.match).toBeUndefined();
        const withEmptyExtras: FloorSimState = { ...plain, teams: undefined, match: undefined };
        expect(floorStateHash(withEmptyExtras)).toBe(floorStateHash(plain));
        // …and a real match DOES move the hash, so the desync detector sees it
        expect(floorStateHash(seedSpar())).not.toBe(
            floorStateHash({ ...seedSpar(), teams: { [HOST]: 'a', [PEER]: 'a' } }),
        );
    });
});

/**
 * Item duplication (owner report 2026-09-21): "I threw an item at the wall
 * for a friend to pick up. They picked up the item, but then I was also able
 * to pick up the item for myself."
 *
 * A thrown item is not a floor spawn. A spawn exists on every client from
 * generation; a thrown one is CREATED at runtime by the thrower, who
 * materialises it on its own floor and tells everyone else through
 * `dropItem`. From that moment two clients hold a copy of one object, and
 * bags are client-authoritative — so the single thing standing between one
 * item and two is that its tile is claimed exactly once, at the host.
 *
 * The rule under test is therefore not "the first claim wins" (it always
 * did) but "every later claim is REFUSED, out loud". The host used to refuse
 * by returning no events, which is indistinguishable from silence on the
 * wire: only a host refusing its own claim ever learned of it, because it
 * sees its own intents synchronously. A non-host kept the item.
 */
describe('a floor item is claimed exactly once (doc 10 §2, thrown-gift dupe)', () => {
    const TILE = { x: 9, y: 4 };

    /** Host + reducer in one, so a test reads as a sequence of intents. */
    function arena() {
        const host = new FloorHost(2);
        let state = seedState();
        return {
            get state() {
                return state;
            },
            /** Submit an intent; return the event KINDS the host produced. */
            send(from: string, intent: Parameters<FloorHost['validate']>[2]): string[] {
                const events = host.validate(state, from, intent);
                for (const event of events) state = applyEvent(state, event);
                return events.map(e => e.body.kind);
            },
            /**
             * A real client always names the item it actually walked onto
             * (`tileState.hasItem.itemKey`), so the key is a parameter: the
             * host uses it to tell a fresh stack from a stale claim about
             * the one a drop replaced.
             */
            claim(from: string, at = TILE, itemKey = 'apple_red'): string[] {
                return this.send(from, { kind: 'claimItem', at, itemKey });
            },
        };
    }

    it('A throws, B picks it up, A cannot — the thrower loses the race it started', () => {
        const world = arena();
        // HOST throws: the item leaves its bag and lands on TILE, which the
        // thrower reports so everyone else materialises it there
        // (the throw is the round's only action, so it also closes the round)
        expect(world.send(HOST, { kind: 'throwItem', direction: 'right', itemKey: 'apple_red' }))
            .toEqual(['peerThrew', 'peerWaited', 'roundAdvanced']);
        expect(world.send(HOST, { kind: 'dropItem', at: TILE, itemKey: 'apple_red' }))
            .toEqual(['itemDropped']);
        // PEER walks onto it first
        expect(world.claim(PEER)).toEqual(['itemClaimed']);
        expect(isItemClaimed(world.state, TILE)).toBe(true);
        // …and now the thrower's own copy is refused, by name
        expect(world.claim(HOST)).toEqual(['itemClaimRejected']);
        expect(world.claim(HOST)).toEqual(['itemClaimRejected']);
    });

    it('and the reverse: A throws, A picks it back up, B cannot', () => {
        const world = arena();
        world.send(HOST, { kind: 'throwItem', direction: 'right', itemKey: 'apple_red' });
        world.send(HOST, { kind: 'dropItem', at: TILE, itemKey: 'apple_red' });
        expect(world.claim(HOST)).toEqual(['itemClaimed']);
        expect(world.claim(PEER)).toEqual(['itemClaimRejected']);
    });

    it('the refusal names the LOSER, so only they roll their pickup back', () => {
        const world = arena();
        world.claim(PEER);
        const host = new FloorHost(2);
        const [rejection] = host.validate(world.state, HOST, {
            kind: 'claimItem',
            at: TILE,
            itemKey: 'apple_red',
        });
        expect(rejection.body).toEqual({
            kind: 'itemClaimRejected',
            peerId: HOST, // the claimant, never the winner
            at: TILE,
            itemKey: 'apple_red',
        });
    });

    it('a refusal is ordered but changes nothing — both sims stay in step', () => {
        const world = arena();
        world.send(HOST, { kind: 'dropItem', at: TILE, itemKey: 'apple_red' });
        world.claim(PEER);
        const settled = world.state;
        // The rejection consumes a seq (so the gap detector stays happy) and
        // leaves every other byte of shared state alone
        const host = new FloorHost(2, settled.seq);
        const [rejection] = host.validate(settled, HOST, {
            kind: 'claimItem',
            at: TILE,
            itemKey: 'apple_red',
        });
        const after = applyEvent(settled, rejection);
        expect(after.seq).toBe(settled.seq + 1);
        expect(floorStateHash(after)).toBe(floorStateHash(settled));
        expect(after.items).toEqual(settled.items);
        // An independent peer replaying the same log lands in the same place
        expect(floorStateHash(replay([rejection], settled))).toBe(floorStateHash(after));
    });

    it('a FRESH throw onto a spent tile is claimable again (drops un-claim)', () => {
        const world = arena();
        world.claim(PEER);
        expect(world.claim(HOST)).toEqual(['itemClaimRejected']);
        // PEER throws something new onto the same tile: a new object, so the
        // retired claim must not outlive the item it retired
        expect(world.send(PEER, { kind: 'dropItem', at: TILE, itemKey: 'oran_berry' }))
            .toEqual(['itemDropped']);
        expect(isItemClaimed(world.state, TILE)).toBe(false);
        // Claimed by NAME: the berry is what is on the tile now.
        expect(world.claim(HOST, TILE, 'oran_berry')).toEqual(['itemClaimed']);
        expect(world.claim(PEER, TILE, 'oran_berry')).toEqual(['itemClaimRejected']);
    });

    it('claims never spend an action, refused or granted', () => {
        const world = arena();
        world.claim(PEER);
        world.claim(HOST);
        world.claim(HOST);
        expect(world.state.peers[HOST].spent).toBe(0);
        expect(world.state.peers[PEER].spent).toBe(0);
    });
});

/**
 * A thrown item a teammate CATCHES (doc 06 §3.6, owner 2026-09-25). The
 * thrower lays it at the catcher's feet with a `dropItem` naming them; the
 * catcher's client then claims it like any pickup. So the rule under test is
 * the one above — one ordered drop, one winning claim — with a name riding
 * along, and a name the host cannot vouch for is dropped rather than the item.
 */
describe('a caught throw is one drop and one claim (host, guest, guest)', () => {
    const THIRD = 'ccc-third';
    const AT_PEER = { x: 6, y: 5 };

    function arena() {
        const host = new FloorHost(2);
        let state = upsertPeer(seedState(), THIRD, { x: 8, y: 5 }, 0);
        return {
            get state() {
                return state;
            },
            send(from: string, intent: Parameters<FloorHost['validate']>[2]): FloorEvent[] {
                const events = host.validate(state, from, intent);
                for (const event of events) state = applyEvent(state, event);
                return events;
            },
        };
    }

    it.each([
        ['host → guest', HOST, PEER],
        ['guest → host', PEER, HOST],
        ['guest → guest', PEER, THIRD],
    ])('%s: the drop names the catcher, whose claim wins and whose rival is refused', (_label, thrower, catcher) => {
        const world = arena();
        const [drop, ...rest] = world.send(thrower, {
            kind: 'dropItem', at: AT_PEER, itemKey: 'apple_red', catcher,
        });
        expect(rest).toEqual([]);
        expect(world.state.items['6,5']).toMatchObject({ itemKey: 'apple_red' });
        expect(drop.body).toMatchObject({
            kind: 'itemDropped', byPeerId: thrower, catcherPeerId: catcher, itemKey: 'apple_red', count: 1,
        });
        // The catcher's pickup is an ordinary claim, and it wins…
        expect(world.send(catcher, { kind: 'claimItem', at: AT_PEER, itemKey: 'apple_red' })
            .map(e => e.body.kind)).toEqual(['itemClaimed']);
        // …so the thrower's stale copy is refused by name…
        expect(world.send(thrower, { kind: 'claimItem', at: AT_PEER, itemKey: 'apple_red' })
            .map(e => e.body.kind)).toEqual(['itemClaimRejected']);
        // …and a delayed duplicate of the catch only re-asserts the standing
        // verdict: the ledger does not move, so it is not a second Apple
        const settled = floorStateHash(world.state);
        expect(world.send(catcher, { kind: 'claimItem', at: AT_PEER, itemKey: 'apple_red' })
            .map(e => e.body.kind)).toEqual(['itemClaimed']);
        expect(floorStateHash(world.state)).toBe(settled);
    });

    it('a catcher who is not on the floor, or IS the thrower, is dropped — the item still lands', () => {
        const world = arena();
        for (const catcher of ['zzz-gone', PEER]) {
            const [drop] = world.send(PEER, {
                kind: 'dropItem', at: AT_PEER, itemKey: 'apple_red', catcher,
            });
            expect(drop.body.kind).toBe('itemDropped');
            expect(drop.body).not.toHaveProperty('catcherPeerId');
        }
    });

    it('the catcher is presentation only: shared state hashes the same with or without it', () => {
        const named = arena();
        const plain = arena();
        named.send(HOST, { kind: 'dropItem', at: AT_PEER, itemKey: 'apple_red', catcher: PEER });
        plain.send(HOST, { kind: 'dropItem', at: AT_PEER, itemKey: 'apple_red' });
        expect(floorStateHash(named.state)).toBe(floorStateHash(plain.state));
    });
});

/**
 * Traps on a shared floor (doc 30 §1.2 + doc 10 §2).
 *
 * `TurnEngine.resolveTrap` used to be local-only — its own comment said so.
 * A trap revealed, sprang or was smashed on exactly ONE screen: half a party
 * routed around a trap the other half could not see, and a Trap Buster's
 * smash left an armed trap on every floor but the smasher's, which is the
 * half a teammate walks into.
 *
 * The rule under test is the pair the protocol now carries. Every outcome
 * travels, the fail-to-trigger ones included (`revealed`, `smashed`), and a
 * report is applied EXACTLY once — which needs a dedupe key rather than a
 * natural one, because a sprung trap stays armed (2026-09-22) and "same
 * tile, same trap" therefore cannot tell a re-assert from a real second
 * spring.
 */
describe('a trap resolves once and reveals everywhere (doc 30 §1.2)', () => {
    const TILE = { x: 11, y: 7 };
    const OTHER = { x: 12, y: 7 };

    /** Host + reducer in one, keeping a log for the independent replay. */
    function arena(start = seedState()) {
        const host = new FloorHost(2, start.seq);
        let state = start;
        const log: FloorEvent[] = [];
        return {
            get state() {
                return state;
            },
            get log() {
                return log;
            },
            send(from: string, intent: Parameters<FloorHost['validate']>[2]): string[] {
                const events = host.validate(state, from, intent);
                for (const event of events) {
                    log.push(event);
                    state = applyEvent(state, event);
                }
                return events.map(e => e.body.kind);
            },
            trap(
                from: string,
                reportId: number,
                outcome: 'sprung' | 'revealed' | 'smashed',
                extra: Partial<Parameters<FloorHost['validate']>[2] & object> = {},
            ): string[] {
                return this.send(from, {
                    kind: 'trapSprung',
                    reportId,
                    at: TILE,
                    trapType: 'Slow',
                    outcome,
                    ...extra,
                } as Parameters<FloorHost['validate']>[2]);
            },
        };
    }

    it('every outcome travels, and two independent sims land on the same floor', () => {
        const world = arena();
        expect(world.trap(PEER, 1, 'sprung')).toEqual(['trapResolved']);
        expect(world.send(HOST, {
            kind: 'trapSprung',
            reportId: 1,
            at: OTHER,
            trapType: 'Mud',
            outcome: 'revealed',
        })).toEqual(['trapResolved']);

        // Presence in the ledger IS "revealed" — an untouched trap needs no
        // entry, because identity is a pure function of the seed and the tile
        expect(floorTrapAt(world.state, TILE)).toEqual({ trapType: 'Slow', gone: undefined });
        expect(floorTrapAt(world.state, OTHER)).toEqual({ trapType: 'Mud', gone: undefined });
        expect(floorTrapAt(world.state, { x: 1, y: 1 })).toBeUndefined();

        const simA = replay(world.log, seedState());
        const simB = replay(world.log, seedState());
        expect(floorStateHash(simA)).toBe(floorStateHash(simB));
        expect(floorStateHash(simA)).toBe(floorStateHash(world.state));
        expect(floorTrapLedger(simA)).toEqual([
            { at: TILE, trap: { trapType: 'Slow', gone: undefined } },
            { at: OTHER, trap: { trapType: 'Mud', gone: undefined } },
        ]);
    });

    it('a re-asserted report is applied exactly once (the retry back-stop)', () => {
        const world = arena();
        expect(world.trap(PEER, 1, 'sprung')).toEqual(['trapResolved']);
        const settled = world.state;

        // The host answers a repeat with NOTHING: the original already
        // advanced the watermark, and the downstream channel is ordered and
        // gap-repaired, so the sender is merely behind on an event that is
        // already coming. There is no losing claimant here to be told.
        expect(world.trap(PEER, 1, 'sprung')).toEqual([]);
        expect(world.state).toBe(settled);
        expect(trapReportWatermark(world.state, PEER)).toBe(1);

        // …and even if a duplicate somehow reached the reducer (a replayed
        // history page), it is a no-op there too — which is what stops a
        // re-assert springing the trap a second time on every screen.
        const duplicate = world.log[world.log.length - 1];
        const replayed = applyEvent(settled, { ...duplicate, seq: settled.seq + 1 });
        expect(replayed.traps).toEqual(settled.traps);
        expect(trapReportWatermark(replayed, PEER)).toBe(1);
    });

    it('a SECOND spring of the same trap is not a duplicate — traps stay armed', () => {
        const world = arena();
        world.trap(PEER, 1, 'sprung');
        // Same tile, same trap, same reporter: only the report counter tells
        // this apart from the retry above, which is the whole reason it exists
        expect(world.trap(PEER, 2, 'sprung')).toEqual(['trapResolved']);
        expect(trapReportWatermark(world.state, PEER)).toBe(2);
        expect(floorTrapAt(world.state, TILE)?.gone).toBeUndefined();
    });

    it('a smashed trap leaves the floor, and nothing puts it back', () => {
        const world = arena();
        world.trap(PEER, 1, 'smashed');
        expect(floorTrapAt(world.state, TILE)).toEqual({ trapType: 'Slow', gone: true });
        // A stale report about the tile must not re-arm a destroyed trap
        world.trap(HOST, 1, 'sprung');
        expect(floorTrapAt(world.state, TILE)?.gone).toBe(true);
    });

    it('the state hash sees a client that missed a smash', () => {
        const world = arena();
        world.trap(PEER, 1, 'smashed');
        const behind = replay(world.log.slice(0, -1), seedState());
        expect(floorStateHash(behind)).not.toBe(floorStateHash(world.state));
        // …and a floor nobody has touched a trap on hashes exactly what it
        // always did, so a party on a mixed build still agrees until then
        expect(floorStateHash(seedState())).toBe(
            floorStateHash({ ...seedState(), traps: {}, trapReports: {} }),
        );
    });

    it('the resolved effect on a SHARED enemy rides the event verbatim', () => {
        const world = arena();
        world.trap(HOST, 1, 'sprung', {
            targetEnemyId: 'enemy-9',
            status: ['sleep'],
            boosts: { speed: -1 },
        });
        const event = world.log[world.log.length - 1];
        expect(event.body).toEqual({
            kind: 'trapResolved',
            byPeerId: HOST,
            reportId: 1,
            at: TILE,
            trapType: 'Slow',
            outcome: 'sprung',
            targetPeerId: undefined,
            targetEnemyId: 'enemy-9',
            status: ['sleep'],
            boosts: { speed: -1 },
        });
    });

    it('a report costs no action and never advances the round', () => {
        const world = arena(seedCombat(seedState()));
        world.trap(PEER, 1, 'sprung');
        world.trap(PEER, 2, 'smashed');
        expect(world.state.peers[PEER].spent).toBe(0);
        expect(world.state.round).toBe(0);
        expect(world.log.every(e => e.body.kind === 'trapResolved')).toBe(true);
    });

    it('a peer outside this floor roster cannot reveal or destroy its traps', () => {
        const world = arena();
        expect(world.send('ccc-stranger', {
            kind: 'trapSprung',
            reportId: 1,
            at: TILE,
            trapType: 'Slow',
            outcome: 'smashed',
        })).toEqual([]);
        expect(world.state.traps).toEqual({});
    });

    it('leaving the floor prunes the watermark, so a rejoin is not muted', () => {
        const world = arena();
        world.trap(PEER, 1, 'sprung');
        world.trap(PEER, 2, 'sprung');
        expect(trapReportWatermark(world.state, PEER)).toBe(2);

        const departed = applyEvent(world.state, {
            seq: world.state.seq + 1,
            floor: 2,
            body: { kind: 'peerLeftFloor', peerId: PEER },
        });
        // Without the prune, the returning peer's report #1 would sit under
        // a watermark of 2 and be deduped into silence for the whole floor
        expect(trapReportWatermark(departed, PEER)).toBe(0);
        const back = upsertPeer(departed, PEER, { x: 6, y: 5 }, 0);
        const rejoined = arena(back);
        expect(rejoined.trap(PEER, 1, 'sprung')).toEqual(['trapResolved']);
    });

    it('a migrated host inherits the dedupe table from its own reduced state', () => {
        const world = arena();
        world.trap(PEER, 1, 'sprung');
        // The new host builds from `state.seq` and knows nothing but the
        // state it reduced — which is exactly where the watermark lives
        // (doc 39 §2.6), so no handshake is needed to refuse the retry.
        const migrated = new FloorHost(2, world.state.seq);
        expect(migrated.validate(world.state, PEER, {
            kind: 'trapSprung',
            reportId: 1,
            at: TILE,
            trapType: 'Slow',
            outcome: 'sprung',
        })).toEqual([]);
        expect(migrated.validate(world.state, PEER, {
            kind: 'trapSprung',
            reportId: 2,
            at: TILE,
            trapType: 'Slow',
            outcome: 'sprung',
        }).map(e => e.body.kind)).toEqual(['trapResolved']);
    });
});

/**
 * The Summon Trap is spent after `BALANCE.trapSummonUses` springs (owner
 * 2026-12-02), and the count is the FLOOR's: each client's engine counts its
 * own party's springs, the host orders them, and this reducer adds them up
 * and takes the trap off the floor on the one that reaches the limit. So two
 * players who each sprang it once agree it is gone, and so does a replay of
 * the log and a player who joins afterwards.
 */
describe('a Summon Trap is spent on the floor after its uses (owner 2026-12-02)', () => {
    const TILE = { x: 11, y: 7 };
    const USES = BALANCE.trapSummonUses;

    function arena(start = seedState()) {
        const host = new FloorHost(2, start.seq);
        let state = start;
        const log: FloorEvent[] = [];
        const counters: Record<string, number> = {};
        return {
            get state() {
                return state;
            },
            get log() {
                return log;
            },
            /** One trap report from `from`, with that peer's next report id. */
            trap(
                from: string,
                outcome: 'sprung' | 'revealed' | 'smashed',
                trapType = 'Summon',
            ): string[] {
                counters[from] = (counters[from] ?? 0) + 1;
                const events = host.validate(state, from, {
                    kind: 'trapSprung',
                    reportId: counters[from],
                    at: TILE,
                    trapType,
                    outcome,
                });
                for (const event of events) {
                    log.push(event);
                    state = applyEvent(state, event);
                }
                return events.map(e => e.body.kind);
            },
        };
    }

    it('ships with a limit of two', () => {
        expect(USES).toBe(2);
    });

    it('counts each spring, and the last one takes the trap off the floor', () => {
        const world = arena();
        for (let spring = 1; spring < USES; spring++) {
            world.trap(spring % 2 === 1 ? PEER : HOST, 'sprung');
            expect(floorTrapAt(world.state, TILE)).toEqual({
                trapType: 'Summon',
                gone: undefined,
                uses: spring,
            });
        }
        // Two different players, one spring each: the floor adds them up
        world.trap(USES % 2 === 1 ? PEER : HOST, 'sprung');
        expect(floorTrapAt(world.state, TILE)).toEqual({
            trapType: 'Summon',
            gone: true,
            uses: USES,
        });
    });

    it('a spent trap counts nothing more and never comes back', () => {
        const world = arena();
        for (let spring = 0; spring < USES; spring++) world.trap(PEER, 'sprung');
        const spent = floorTrapAt(world.state, TILE);
        // A third player who had not heard yet springs their own copy
        world.trap(HOST, 'sprung');
        world.trap(HOST, 'revealed');
        expect(floorTrapAt(world.state, TILE)).toEqual(spent);
    });

    it('seeing it without springing it uses nothing', () => {
        const world = arena();
        world.trap(PEER, 'revealed');
        expect(floorTrapAt(world.state, TILE)).toEqual({ trapType: 'Summon', gone: undefined });
        world.trap(PEER, 'sprung');
        expect(floorTrapAt(world.state, TILE)?.uses).toBe(1);
    });

    it('every other trap stays armed however often it springs', () => {
        const world = arena();
        for (let spring = 0; spring < USES + 3; spring++) world.trap(PEER, 'sprung', 'Slow');
        expect(floorTrapAt(world.state, TILE)).toEqual({ trapType: 'Slow', gone: undefined });
    });

    it('replays to the same floor on every peer, and the hash sees a missed spring', () => {
        const world = arena();
        world.trap(PEER, 'sprung');
        const once = world.state;
        world.trap(HOST, 'sprung');

        const simA = replay(world.log, seedState());
        const simB = replay(world.log, seedState());
        expect(simA.traps).toEqual(world.state.traps);
        expect(floorStateHash(simA)).toBe(floorStateHash(simB));
        expect(floorStateHash(simA)).toBe(floorStateHash(world.state));
        // One use left and no uses left are different floors…
        expect(floorStateHash(once)).not.toBe(floorStateHash(world.state));
        // …and so are one use gone and none, which `gone` alone cannot tell
        const unsprung = { ...once, traps: { [`${TILE.x},${TILE.y}`]: { trapType: 'Summon' } } };
        expect(floorStateHash(unsprung)).not.toBe(floorStateHash(once));
    });

    it('a late joiner inherits the count and the spent trap from the snapshot', () => {
        const world = arena();
        world.trap(PEER, 'sprung');
        const joinedEarly = parseFloorSnapshot(JSON.parse(JSON.stringify(world.state)));
        expect(joinedEarly && floorTrapAt(joinedEarly, TILE)).toEqual({
            trapType: 'Summon',
            gone: undefined,
            uses: 1,
        });

        for (let spring = 1; spring < USES; spring++) world.trap(PEER, 'sprung');
        const joinedLate = parseFloorSnapshot(JSON.parse(JSON.stringify(world.state)));
        expect(joinedLate && floorTrapAt(joinedLate, TILE)).toEqual({
            trapType: 'Summon',
            gone: true,
            uses: USES,
        });
        expect(joinedLate && floorStateHash(joinedLate)).toBe(floorStateHash(world.state));
    });

    it('a snapshot cannot claim a nonsense count', () => {
        const world = arena();
        world.trap(PEER, 'sprung');
        const raw = JSON.parse(JSON.stringify(world.state)) as {
            traps: Record<string, { uses: unknown }>;
        };
        raw.traps[`${TILE.x},${TILE.y}`].uses = -4;
        expect(parseFloorSnapshot(raw)).toBeNull();
    });
});

/**
 * The co-op turn timeout runs only with somebody else to wait on (owner,
 * 2026-09-30: "when playing alone, we don't need this timer").
 */
describe('turnClockPeers', () => {
    const everyone = new Set([HOST, PEER]);

    it('is both players when both stand on the floor', () => {
        expect(turnClockPeers(seedCombat(seedState()), everyone)).toEqual([HOST, PEER]);
    });

    it('is nobody alone: a one-player floor, or a partner down, on the stairs, or not here yet', () => {
        let alone = initialFloorState(2, HOST);
        alone = upsertPeer(alone, HOST, { x: 5, y: 5 }, 0);
        expect(turnClockPeers(alone, everyone)).toEqual([]);

        // Seeded into the roster, but still reading the Follow prompt in town
        expect(turnClockPeers(seedCombat(seedState()), new Set([HOST]))).toEqual([]);

        const host = new FloorHost(2);
        let state = seedCombat(seedState());
        state = replay(host.validate(state, PEER, { kind: 'stairsWait', waiting: true }), state);
        expect(state.atStairs).toEqual([PEER]);
        expect(turnClockPeers(state, everyone)).toEqual([]);

        state = { ...seedCombat(seedState()), downed: [PEER] };
        expect(turnClockPeers(state, everyone)).toEqual([]);
    });
});

/**
 * Host-authoritative combat in the reducer (doc 55 §4.2, ticket 3). The host
 * broadcasts ONE outcome per action, and each hit's `hpAfter` is what lands
 * in shared state, so the 5s hash still covers enemy HP with no separate
 * `enemyHpSet`. Nothing sends these yet; this pins what they will do.
 */
describe('host-resolved strikes and item uses in shared state (doc 55 §4.2)', () => {
    const ESCORT: EscortLiveState = {
        escortId: 'escort-daily-escort',
        missionId: 'daily-escort',
        species: 'Bidoof',
        level: 8,
        pos: { x: 3, y: 4 },
        dir: 'down',
        hp: 16,
        maxHp: 20,
    };

    function floor(): FloorSimState {
        // An escort exists only on a floor whose plan carries its mission.
        return seedEscorts({ ...seedCombat(seedState()), missionIds: [ESCORT.missionId] }, [ESCORT]);
    }

    const at = (seq: number, body: FloorEventBody): FloorEvent => ({ seq, floor: 2, body });

    function strike(hits: ReplicatedHit[][], over: Partial<FloorEventBody> = {}): FloorEventBody {
        return {
            kind: 'strikeResolved',
            peerId: PEER,
            seq: 1,
            moveName: 'Ember',
            direction: 'right',
            at: { x: 6, y: 5 },
            strikes: hits.map(swing => ({ vfx: [], hits: swing })),
            log: [{ key: 'dungeon.log.attack.used' }],
            ...over,
        } as FloorEventBody;
    }

    it("writes each hit's hpAfter into the enemy, the last hit winning, and spends the attacker's action", () => {
        const before = floor();
        const after = applyEvent(before, at(1, strike([
            [{ targetEnemyId: 'enemy-9', damage: 6, hpAfter: 14 }],
            [{ targetEnemyId: 'enemy-9', damage: 5, hpAfter: 9 }],
        ])));
        expect(after.enemies?.['enemy-9']).toEqual({ ...before.enemies?.['enemy-9'], hp: 9 });
        expect(after.peers[PEER].spent).toBe(before.peers[PEER].spent + 1);
        expect(after.peers[HOST]).toEqual(before.peers[HOST]);
        expect(floorStateHash(after)).not.toBe(floorStateHash(before));
    });

    it('lands the same HP as the enemyHpSet it replaces', () => {
        const viaHpSet = applyEvent(floor(), at(1, { kind: 'enemyHpSet', enemyId: 'enemy-9', hp: 3 }));
        const viaStrike = applyEvent(floor(), at(1, strike([[{ targetEnemyId: 'enemy-9', damage: 1, hpAfter: 3 }]])));
        expect(viaStrike.enemies).toEqual(viaHpSet.enemies);
    });

    it("leaves a miss, a hit with no hpAfter and a hit on a player's body alone", () => {
        const before = floor();
        expect(before.escorts?.[ESCORT.escortId]).toBeDefined();
        const after = applyEvent(before, at(1, strike([[
            { targetEscortId: ESCORT.escortId, damage: 0, miss: true, hpAfter: 1 },
            { targetEnemyId: 'enemy-9', damage: 0, miss: true, hpAfter: 1 },
            { targetEnemyId: 'enemy-9', damage: 4 },
            { targetPeerId: HOST, damage: 7, hpAfter: 2 },
        ]])));
        expect(after.enemies).toEqual(before.enemies);
        expect(after.escorts).toEqual(before.escorts);
    });

    it('does not put an enemy the floor already ordered dead back into the live map', () => {
        const dead = applyEvent(floor(), at(1, { kind: 'enemyDefeated', enemyId: 'enemy-9', byPeerId: PEER }));
        const after = applyEvent(dead, at(2, strike([[{ targetEnemyId: 'enemy-9', damage: 3, hpAfter: 0, fainted: true }]])));
        expect(after.enemies?.['enemy-9']).toBeUndefined();
    });

    it('keeps who landed a kill, out of the hash: ours only when we earned it', () => {
        const kill = (body: { participants?: string[] }) =>
            applyEvent(floor(), at(1, { kind: 'enemyDefeated', enemyId: 'enemy-9', byPeerId: PEER, ...body }));
        const earned = kill({ participants: [HOST, PEER] });
        expect(earned.enemyDefeatedBy).toEqual({ 'enemy-9': PEER });
        expect(ownDefeat(earned, 'enemy-9', [PEER])).toBe(true);
        expect(ownDefeat(earned, 'enemy-9', ['ddd-reloaded', PEER])).toBe(true);
        expect(ownDefeat(earned, 'enemy-9', [HOST])).toBe(false);
        expect(ownDefeat(earned, 'enemy-8', [PEER])).toBe(false);
        expect(ownDefeat(kill({ participants: [] }), 'enemy-9', [PEER])).toBe(false);
        // A build from before the field keeps none, and has to agree
        const { enemyDefeatedBy: _by, ...older } = earned;
        expect(floorStateHash(older)).toBe(floorStateHash(earned));
        expect(ownDefeat(older, 'enemy-9', [PEER])).toBe(false);
    });

    it("writes an itemUsed hit's hpAfter into the escort, clamped to its max, and spends the user's action", () => {
        const before = floor();
        const after = applyEvent(before, at(1, {
            kind: 'itemUsed',
            peerId: PEER,
            seq: 4,
            itemKey: 'oran_berry',
            hits: [{ targetEscortId: ESCORT.escortId, damage: 0, heal: 10, hpAfter: 99 }],
            log: [],
        }));
        expect(after.escorts?.[ESCORT.escortId]).toEqual({ ...ESCORT, hp: ESCORT.maxHp });
        expect(after.peers[PEER].spent).toBe(before.peers[PEER].spent + 1);

        const noHits = applyEvent(before, at(1, { kind: 'itemUsed', peerId: PEER, seq: 4, itemKey: 'oran_berry', log: [] }));
        expect(noHits.escorts).toEqual(before.escorts);
        expect(noHits.peers[PEER].spent).toBe(before.peers[PEER].spent + 1);
    });

    it('treats strikeRefused and peerCue as no-ops beyond consuming their seq', () => {
        const before = floor();
        for (const body of [
            { kind: 'strikeRefused', peerId: PEER, seq: 1, reason: 'allowance' },
            { kind: 'peerCue', peerId: PEER, cue: 'levelUp', level: 9 },
        ] satisfies FloorEventBody[]) {
            const after = applyEvent(before, at(1, body));
            expect(after).toEqual({ ...before, seq: 1 });
            expect(floorStateHash(after)).toBe(floorStateHash(before));
        }
    });

    it('a replay of the same log lands every reducer on the same state', () => {
        const log = [
            at(1, strike([[{ targetEnemyId: 'enemy-9', damage: 6, hpAfter: 14 }]])),
            at(2, { kind: 'strikeRefused', peerId: HOST, seq: 9, reason: 'downed' }),
            at(3, { kind: 'itemUsed', peerId: HOST, seq: 10, itemKey: 'oran_berry', log: [],
                hits: [{ targetEscortId: ESCORT.escortId, damage: 4, hpAfter: 12 }] }),
        ];
        const a = replay(log, floor());
        const b = replay(log, floor());
        expect(a).toEqual(b);
        expect(floorStateHash(a)).toBe(floorStateHash(b));
    });
});

describe('FloorSimState.combat and the state hash (doc 55 §4.11)', () => {
    it('hashes a floor without it to the exact bytes an older build computes', () => {
        // Computed with the pre-ticket-3 floor-state.ts on this same state. A
        // mixed-build party agrees on every legacy floor only while this holds.
        const state = seedCombat(seedState());
        expect('combat' in state).toBe(false);
        expect(floorStateHash(state)).toBe(3729486277);
    });

    it("moves the hash once a floor says combat: 'host', and survives a snapshot", () => {
        const legacy = seedCombat(seedState());
        const host: FloorSimState = { ...legacy, combat: 'host' };
        expect(floorStateHash(host)).not.toBe(floorStateHash(legacy));
        const resynced = parseFloorSnapshot(JSON.parse(JSON.stringify(host)));
        expect(resynced?.combat).toBe('host');
        expect(floorStateHash(resynced!)).toBe(floorStateHash(host));
    });

    it('is not set by a fresh floor (ticket 6 turns it on)', () => {
        expect('combat' in initialFloorState(2, HOST)).toBe(false);
    });
});

/**
 * The floor host ordering a strike (doc 55 §4.3, ticket 6). `FloorHost`
 * never resolves anything — the scene's engine does — so a stub outcome
 * stands in for it here. What is pinned: when a strike is refused and why,
 * the order of what a resolved one sets off, and that every event it emits
 * survives the receivers' parse (a dropped ordered event is a seq gap).
 */
describe('FloorHost: host-resolved strikes (doc 55 ticket 6)', () => {
    const at = (seq: number, body: FloorEventBody): FloorEvent => ({ seq, floor: 2, body });
    const STRIKE = { kind: 'strike', direction: 'right', moveName: 'Ember', sheet: {} } as const;

    function outcome(over: Partial<HostStrikeOutcome> = {}): HostStrikeOutcome {
        return {
            moveName: 'Ember',
            direction: 'right',
            at: { x: 6, y: 5 },
            strikes: [{ vfx: [], hits: [{ targetEnemyId: 'enemy-9', damage: 30, hpAfter: 0, fainted: true }] }],
            log: [{ key: 'dungeon.log.combat.fainted', params: { name: 'Rattata' } }],
            defeats: ['enemy-9'],
            hitDelayMs: 300,
            animMs: 700,
            ...over,
        };
    }

    function roundTrips(events: FloorEvent[]): void {
        for (const event of events) {
            expect(parseFloorEvent(JSON.parse(JSON.stringify(event)))).toEqual(event);
        }
    }

    it('resolves an admitted strike into strikeResolved, then enemyDefeated with the frozen roster', () => {
        const host = new FloorHost(2);
        const state = seedCombat(seedState());
        const resolve = vi.fn(() => outcome());
        const events = host.validate(state, PEER, STRIKE, { seq: 7, resolve });
        expect(resolve).toHaveBeenCalledOnce();
        expect(events.map(event => event.body.kind)).toEqual(['strikeResolved', 'enemyDefeated', 'roundAdvanced']);
        expect(events.map(event => event.seq)).toEqual([1, 2, 3]);
        expect(events[0].body).toMatchObject({
            kind: 'strikeResolved', peerId: PEER, seq: 7, moveName: 'Ember', direction: 'right',
            at: { x: 6, y: 5 }, hitDelayMs: 300, animMs: 700,
        });
        expect(events[1].body).toEqual({
            kind: 'enemyDefeated', enemyId: 'enemy-9', byPeerId: PEER,
            participants: defeatRoster(state, 'enemy-9', PEER),
            // An Ember, not the regular attack: the award is whole.
            regularOnly: false,
        });
        roundTrips(events);
        const after = replay(events, state);
        expect(after.defeatedEnemies).toContain('enemy-9');
    });

    it('carries the moves that hurt a foe to the attacker, which earns its own rank points from them (doc 87 §6)', () => {
        const host = new FloorHost(2);
        const state = seedCombat(seedState());
        const events = host.validate(state, PEER, STRIKE, { seq: 7, resolve: () => outcome({ foeHurtBy: ['Ember'] }) });
        expect(events[0].body).toMatchObject({ kind: 'strikeResolved', foeHurtBy: ['Ember'] });
        roundTrips(events);
        // No move hurt a foe: no list, as an older host sends.
        const quiet = new FloorHost(2).validate(seedCombat(seedState()), PEER, STRIKE, { seq: 7, resolve: () => outcome({ foeHurtBy: [] }) });
        expect(quiet[0].body).not.toHaveProperty('foeHurtBy');
        // Nothing in the shared state reads it.
        expect(replay(events, state)).toEqual(replay(new FloorHost(2).validate(state, PEER, STRIKE, { seq: 7, resolve: () => outcome() }), state));
    });

    it.each([
        ['downed', (state: FloorSimState) => applyEvent(state, at(1, { kind: 'peerFainted', peerId: PEER }))],
        ['atStairs', (state: FloorSimState) => applyEvent(state, at(1, { kind: 'peerAtStairs', peerId: PEER, waiting: true }))],
        ['allowance', (state: FloorSimState) => applyEvent(state, at(1, {
            kind: 'peerActed', peerId: PEER, direction: 'right', moveName: 'Tackle',
        }))],
    ] as const)('refuses a strike for %s, answered and never resolved', (reason, make) => {
        const host = new FloorHost(2, 1);
        const state = make(seedCombat(seedState()));
        const resolve = vi.fn(() => outcome());
        const events = host.validate(state, PEER, STRIKE, { seq: 4, resolve });
        expect(resolve).not.toHaveBeenCalled();
        expect(events).toEqual([at(2, { kind: 'strikeRefused', peerId: PEER, seq: 4, reason })]);
        roundTrips(events);
        expect(replay(events, state)).toEqual({ ...state, seq: 2 });
    });

    it("refuses the sheet the scene could not fold, and a sender with no body on the floor", () => {
        const host = new FloorHost(2);
        const state = seedCombat(seedState());
        expect(host.validate(state, PEER, STRIKE, { seq: 2, resolve: () => 'sheet' }).map(event => event.body))
            .toEqual([{ kind: 'strikeRefused', peerId: PEER, seq: 2, reason: 'sheet' }]);
        const resolve = vi.fn(() => outcome());
        expect(host.validate(state, 'zzz-stranger', STRIKE, { seq: 1, resolve }).map(event => event.body))
            .toEqual([{ kind: 'strikeRefused', peerId: 'zzz-stranger', seq: 1, reason: 'sheet' }]);
        expect(resolve).not.toHaveBeenCalled();
    });

    it('has nothing to answer for a strike validated without its seq', () => {
        expect(new FloorHost(2).validate(seedCombat(seedState()), PEER, STRIKE)).toEqual([]);
    });

    it("orders the host's own strike unrefused, and a follow-up swing spends nothing", () => {
        const host = new FloorHost(2);
        let state = seedCombat(seedState());
        const first = host.resolvedStrike(state, HOST, 3, outcome({
            defeats: [],
            strikes: [{ vfx: [], hits: [{ targetEnemyId: 'enemy-9', damage: 4, hpAfter: 14 }] }],
        }));
        expect(first.map(event => event.body.kind)).toEqual(['strikeResolved']);
        state = replay(first, state);
        expect(state.peers[HOST].spent).toBe(1);
        expect(state.enemies?.['enemy-9']?.hp).toBe(14);
        const followUp = host.resolvedStrike(state, HOST, 4, outcome({
            followUp: true,
            defeats: [],
            strikes: [{ vfx: [], hits: [{ targetEnemyId: 'enemy-9', damage: 4, hpAfter: 10 }] }],
        }));
        expect(followUp[0].body).toMatchObject({ kind: 'strikeResolved', followUp: true });
        roundTrips(followUp);
        state = replay(followUp, state);
        expect(state.peers[HOST].spent).toBe(1);
        expect(state.enemies?.['enemy-9']?.hp).toBe(10);
    });

    it('orders every KO once, and none the floor already ordered', () => {
        const host = new FloorHost(2);
        const state = applyEvent(
            seedEnemies(seedCombat(seedState()), [
                { enemyId: 'enemy-8', pos: { x: 8, y: 6 }, dir: 'down', species: 'Pidgey', level: 5, shiny: false },
            ]),
            at(1, { kind: 'enemyDefeated', enemyId: 'enemy-8', byPeerId: HOST }),
        );
        const events = host.resolvedStrike(state, PEER, 1, outcome({ defeats: ['enemy-9', 'enemy-8', 'enemy-9'] }));
        expect(events.filter(event => event.body.kind === 'enemyDefeated').map(event => event.body))
            .toEqual([expect.objectContaining({ enemyId: 'enemy-9' })]);
    });

    it('rolls the KO side effects the attacker used to report: the outlaw, the escort, the shop', () => {
        const host = new FloorHost(2);
        const escort: EscortLiveState = {
            escortId: 'escort-m2', missionId: 'm2', species: 'Bidoof', level: 8,
            pos: { x: 3, y: 4 }, dir: 'down', hp: 3, maxHp: 20,
        };
        let state = seedEscorts({ ...seedCombat(seedState()), missionIds: ['m1', 'm2'] }, [escort]);
        state = seedEnemies(state, [
            { enemyId: 'outlaw-m1', pos: { x: 7, y: 5 }, dir: 'left', species: 'Zubat', level: 6, shiny: false },
            { enemyId: KECLEON_SHOPKEEPER_ID, pos: { x: 9, y: 9 }, dir: 'down', species: 'Kecleon', level: 30, shiny: false },
        ]);
        const events = host.resolvedStrike(state, PEER, 5, outcome({
            strikes: [{
                vfx: [],
                hits: [
                    { targetEnemyId: 'outlaw-m1', damage: 9, hpAfter: 0, fainted: true },
                    { targetEscortId: escort.escortId, damage: 3, hpAfter: 0, fainted: true },
                    { targetEnemyId: KECLEON_SHOPKEEPER_ID, damage: 2, hpAfter: 98 },
                ],
            }],
            log: [],
            defeats: ['outlaw-m1'],
        }));
        expect(events.map(event => event.body.kind)).toEqual([
            'strikeResolved', 'enemyDefeated', 'escortDefeated', 'missionCompleted', 'shopTurnedHostile',
        ]);
        expect(events[0].body).toMatchObject({
            log: [{ key: 'dungeon.log.mission.outlaw-defeated' }, { key: 'dungeon.log.shop.thief' }],
        });
        expect(events[3].body).toEqual({ kind: 'missionCompleted', missionId: 'm1', byPeerId: PEER });
        expect(events[4].body).toEqual({ kind: 'shopTurnedHostile', byPeerId: PEER, value: 0 });
        roundTrips(events);
        const after = replay(events, state);
        expect(after.completedMissions).toEqual(['m1']);
        expect(after.shopHostile).toBe(true);
        expect(after.escorts?.[escort.escortId]?.defeated).toBe(true);

        // A miss on the shopkeeper, or a shop already hostile, turns nothing.
        const missed = host.resolvedStrike(state, PEER, 6, outcome({
            strikes: [{ vfx: [], hits: [{ targetEnemyId: KECLEON_SHOPKEEPER_ID, damage: 0, miss: true }] }],
            log: [],
            defeats: [],
        }));
        expect(missed.map(event => event.body.kind)).toEqual(['strikeResolved']);
    });

    it('trims an outcome to what every receiver parses, rather than lose the event', () => {
        const host = new FloorHost(2);
        const state = seedCombat(seedState());
        const swing = {
            vfx: Array.from({ length: 40 }, () => ({ particleKey: 'ember' })),
            hits: Array.from({ length: 40 }, () => ({ targetEnemyId: 'enemy-9', damage: 1, hpAfter: 9 })),
        };
        const events = host.resolvedStrike(state, PEER, 1, outcome({
            strikes: Array.from({ length: 20 }, () => swing),
            log: [
                { key: 'dungeon.log.combat.fainted', params: { name: 'Rattata' } },
                { key: 'not.a.log.key' },
                ...Array.from({ length: 70 }, () => ({ key: 'dungeon.log.attack.used' })),
            ],
            defeats: [],
            hitDelayMs: 9000.4,
            animMs: -3,
        }));
        roundTrips(events);
        const body = events[0].body as Extract<FloorEventBody, { kind: 'strikeResolved' }>;
        expect(body.strikes).toHaveLength(16);
        expect(body.strikes[0].vfx).toHaveLength(32);
        expect(body.strikes[0].hits).toHaveLength(32);
        expect(body.log).toHaveLength(64);
        expect(body.log.some(line => line.key === 'not.a.log.key')).toBe(false);
        expect(body.hitDelayMs).toBe(5000);
        expect(body.animMs).toBe(0);
        expect(fitStrikeOutcome({ log: body.log, strikes: body.strikes })).toEqual({ log: body.log, strikes: body.strikes });
    });

    it("orders a teammate's Pay Day piles as the host's own itemDropped, behind the KOs", () => {
        const host = new FloorHost(2);
        const state = seedCombat(seedState());
        const events = host.resolvedStrike(state, PEER, 1, outcome({
            moveName: 'Pay Day',
            drops: [
                { at: { x: 7, y: 6 }, itemKey: POKE_MONEY_ITEM_ID, count: 42 },
                // A pile past the cap is held to it: `parse.ts` refuses more.
                { at: { x: 8, y: 6 }, itemKey: POKE_MONEY_ITEM_ID, count: 500 },
            ],
        }));
        roundTrips(events);
        const kinds = events.map(event => event.body.kind);
        expect(kinds.slice(0, 4)).toEqual(['strikeResolved', 'enemyDefeated', 'itemDropped', 'itemDropped']);
        const drops = events.filter(event => event.body.kind === 'itemDropped');
        // The HOST is the dropper, so every other screen, the killer's
        // included, shows it, and the host skips the copy it already laid.
        expect(drops.map(event => event.body)).toEqual([
            {
                kind: 'itemDropped', byPeerId: HOST, at: { x: 7, y: 6 }, itemKey: POKE_MONEY_ITEM_ID,
                count: 42, instanceId: `i2:${drops[0].seq}`, spawned: true,
            },
            {
                kind: 'itemDropped', byPeerId: HOST, at: { x: 8, y: 6 }, itemKey: POKE_MONEY_ITEM_ID,
                count: BALANCE.itemStackCap, instanceId: `i2:${drops[1].seq}`, spawned: true,
            },
        ]);
        // The reduced floor holds each pile as its own claimable instance.
        const items = Object.values(replay(events, state).items ?? {});
        expect(items).toContainEqual({ id: `i2:${drops[0].seq}`, itemKey: POKE_MONEY_ITEM_ID, count: 42, spawned: true });
        expect(items).toContainEqual({ id: `i2:${drops[1].seq}`, itemKey: POKE_MONEY_ITEM_ID, count: BALANCE.itemStackCap, spawned: true });
    });

    it("orders what a teammate's Thief took as one drop it catches, and its Bug Bite's meal as its own to eat", () => {
        const host = new FloorHost(2);
        const state = seedCombat(seedState());
        const events = host.resolvedStrike(state, PEER, 1, outcome({
            moveName: 'Thief',
            defeats: [],
            drops: [
                { at: { x: 6, y: 5 }, itemKey: 'oran_berry', count: 1, catcher: PEER },
                { at: { x: 7, y: 5 }, itemKey: 'sitrus_berry', count: 1, catcher: 'nobody-here', goods: true },
            ],
            fed: ['pecha_berry'],
        }));
        roundTrips(events);
        const [caught, goods] = events.flatMap(event => (event.body.kind === 'itemDropped' ? [event.body] : []));
        expect(caught).toMatchObject({ byPeerId: HOST, itemKey: 'oran_berry', count: 1, catcherPeerId: PEER, spawned: true });
        // A catcher who is not on the floor catches nothing, and what came
        // out of a player's hands is not the floor's own.
        expect(goods).not.toHaveProperty('catcherPeerId');
        expect(goods).not.toHaveProperty('spawned');
        expect(events.filter(event => event.body.kind === 'peerItemApplied').map(event => event.body)).toEqual([
            { kind: 'peerItemApplied', targetPeerId: PEER, byPeerId: PEER, itemKey: 'pecha_berry' },
        ]);
        expect(events[0].body.kind).toBe('strikeResolved');
    });

    it('orders no item for a strike with no drops', () => {
        const events = new FloorHost(2).resolvedStrike(seedCombat(seedState()), PEER, 1, outcome());
        expect(events.some(event => event.body.kind === 'itemDropped')).toBe(false);
    });
});

describe("FloorHost: Volt Switch's trade between two players", () => {
    // PEER at 6,5 strikes right, so the tile behind it is HOST's 5,5.
    function voltSwitch(over: Partial<HostStrikeOutcome> = {}): HostStrikeOutcome {
        return {
            moveName: 'Volt Switch',
            direction: 'right',
            at: { x: 6, y: 5 },
            strikes: [{ vfx: [], hits: [{ targetEnemyId: 'enemy-9', damage: 3, hpAfter: 9 }] }],
            log: [{ key: 'dungeon.log.combat.switched-places', params: { name: 'Pikachu', target: 'Eevee' } }],
            defeats: [],
            swapWith: HOST,
            ...over,
        };
    }

    it('orders both steps right behind the strike, free, and every screen replays them', () => {
        const host = new FloorHost(2);
        const state = seedCombat(seedState());
        const events = host.resolvedStrike(state, PEER, 1, voltSwitch());
        expect(events.map(event => event.body)).toEqual([
            expect.objectContaining({ kind: 'strikeResolved', peerId: PEER, moveName: 'Volt Switch' }),
            { kind: 'peerMoved', peerId: PEER, to: { x: 5, y: 5 }, roomIndex: 0, free: true },
            { kind: 'peerMoved', peerId: HOST, to: { x: 6, y: 5 }, roomIndex: 0, free: true },
        ]);
        expect(events.map(event => event.seq)).toEqual([1, 2, 3]);
        // What every peer receives parses back to itself, and the reducer
        // every screen runs lands both bodies on the traded tiles.
        for (const event of events) expect(parseFloorEvent(JSON.parse(JSON.stringify(event)))).toEqual(event);
        const after = replay(events, state);
        expect(after.peers[PEER].pos).toEqual({ x: 5, y: 5 });
        expect(after.peers[HOST].pos).toEqual({ x: 6, y: 5 });
        // The strike spent the attacker's turn once; the teammate did nothing.
        expect(after.peers[PEER].spent).toBe(1);
        expect(after.peers[HOST].spent).toBe(0);
    });

    it('trades nothing when the pair no longer stands that way, or the partner is not a teammate here', () => {
        const host = new FloorHost(2);
        const state = seedCombat(seedState());
        const moves = (over: Partial<HostStrikeOutcome>) =>
            host.resolvedStrike(state, PEER, 1, voltSwitch(over)).filter(event => event.body.kind === 'peerMoved');
        // HOST is in front of a strike to the left, not behind it.
        expect(moves({ direction: 'left' })).toEqual([]);
        // The attacker struck from a tile the board does not have it on (a
        // second swing after the first trade landed).
        expect(moves({ at: { x: 5, y: 5 } })).toEqual([]);
        expect(moves({ swapWith: 'zzz-stranger' })).toEqual([]);
        expect(moves({ swapWith: PEER })).toEqual([]);
        expect(moves({ direction: 'toString' })).toEqual([]);
        expect(moves({ swapWith: undefined })).toEqual([]);
        const parked = applyEvent(state, { seq: 1, floor: 2, body: { kind: 'peerAtStairs', peerId: HOST, waiting: true } });
        expect(host.resolvedStrike(parked, PEER, 1, voltSwitch()).filter(event => event.body.kind === 'peerMoved'))
            .toEqual([]);
    });
});

/**
 * #3268: an area move the floor host resolved, on the host and on a peer.
 * The host resolves the targets one at a time and puts each hit's own lines
 * on the wire (`logTo`); the peer staggers what it draws and prints, and
 * that is ALL it delays — the reducer takes every hit on arrival, so the
 * floor hash cannot drift between them.
 */
describe('a host-resolved area move on host and peer (#3268)', () => {
    const SEQ = 3;

    /**
     * The host's engine: the teammate's mirror at (2,2) facing right, at
     * 1 HP, with a Bulldoze (around-1) on three foes: a Rough Skin Rattata
     * on its right, first in the order (ties go clockwise from the facing),
     * then a Geodude below and a Zubat above. The Pidgey two tiles out is
     * out of range.
     */
    function resolveOnHost() {
        const world = partyStrikeWorld({ ...SHEET, hp: 1 });
        world.enemies[0]!.stats.ability = 'Rough Skin';
        world.enemies.push(makeEnemy('enemy-2', 'Geodude', { x: 2, y: 3 }), makeEnemy('enemy-3', 'Zubat', { x: 2, y: 1 }));
        const resolution = resolvePartyStrike(
            world.ctx,
            world.mirror,
            { moveName: 'Bulldoze', direction: 'right' },
            { floorSeed: FLOOR_SEED, seq: SEQ },
        );
        const outcome: HostStrikeOutcome = {
            moveName: 'Bulldoze',
            direction: resolution.direction,
            at: { x: 2, y: 2 },
            strikes: resolution.strikes,
            self: resolution.self,
            log: resolution.log,
            defeats: resolution.defeats,
            hitDelayMs: 300,
            animMs: 700,
        };
        return { world, resolution, outcome };
    }

    function floor(): FloorSimState {
        return seedEnemies(seedState(), [
            { enemyId: 'enemy-0', pos: { x: 3, y: 2 }, dir: 'left', species: 'Rattata', level: 10, shiny: false },
            { enemyId: 'enemy-1', pos: { x: 4, y: 2 }, dir: 'left', species: 'Pidgey', level: 10, shiny: false },
            { enemyId: 'enemy-2', pos: { x: 2, y: 3 }, dir: 'left', species: 'Geodude', level: 10, shiny: false },
            { enemyId: 'enemy-3', pos: { x: 2, y: 1 }, dir: 'left', species: 'Zubat', level: 10, shiny: false },
        ]);
    }

    const hitsOf = (event: FloorEvent) =>
        event.body.kind === 'strikeResolved' ? event.body.strikes.flatMap(strike => strike.hits) : [];
    const logOf = (event: FloorEvent) => (event.body.kind === 'strikeResolved' ? event.body.log : []);

    it('Rough Skin knocking out the attacker after target 1: equal hashes, the same hit order and skips on both', () => {
        const { world, resolution, outcome } = resolveOnHost();
        // Target 1 was hit, and its Rough Skin knocked the attacker out, so
        // the move stopped there: targets 2 and 3 were never touched.
        expect(world.mirror.stats.hp).toBe(0);
        expect(resolution.self.damage).toBe(1);
        expect(resolution.strikes).toHaveLength(1);
        expect(resolution.strikes[0]!.hits.map(hit => hit.targetEnemyId)).toEqual(['enemy-0']);
        expect(resolution.strikes[0]!.hits[0]!.miss).toBe(false);
        for (const id of ['enemy-2', 'enemy-3']) {
            const body = world.enemies.find(enemy => enemy.id === id)!;
            expect(body.stats.hp, id).toBe(body.stats.maxHp);
        }
        expect(resolution.log.filter(line => line.key === 'dungeon.log.combat.used-move-on')).toHaveLength(1);

        // The host orders it; the peer receives it over the wire and parses it.
        const base = floor();
        const events = new FloorHost(2).resolvedStrike(base, PEER, SEQ, outcome);
        const received = events.map(event => parseFloorEvent(JSON.parse(JSON.stringify(event))));
        expect(received.every(event => event !== null)).toBe(true);
        const host = replay(events, base);
        const peer = replay(received as FloorEvent[], base);
        expect(floorStateHash(peer)).toBe(floorStateHash(host));
        expect(peer).toEqual(host);
        expect(floorStateHash(host)).not.toBe(floorStateHash(base));

        // The hit order, and who was skipped, are identical on both: one hit,
        // on the Rough Skin Rattata, at the HP the host's engine left it.
        const [sent] = events;
        const [got] = received as FloorEvent[];
        expect(hitsOf(got!)).toEqual(hitsOf(sent!));
        expect(hitsOf(got!).map(hit => hit.targetEnemyId)).toEqual(['enemy-0']);
        expect(host.enemies?.['enemy-0']?.hp).toBe(world.enemies[0]!.stats.hp);
        for (const id of ['enemy-1', 'enemy-2', 'enemy-3']) {
            expect(host.enemies?.[id], id).toEqual(base.enemies?.[id]);
            expect(peer.enemies?.[id], id).toEqual(base.enemies?.[id]);
        }

        // Each hit's lines are the same lines on both, and the Rough Skin
        // line is target 1's own: it prints with that hit, not after it.
        const sentGroups = hitLogGroups(hitsOf(sent!), logOf(sent!));
        expect(sentGroups).not.toBeNull();
        expect(hitLogGroups(hitsOf(got!), logOf(got!))).toEqual(sentGroups);
        expect(sentGroups!.perHit[0]).toContainEqual(
            expect.objectContaining({ key: 'dungeon.log.ability.hurt', params: expect.objectContaining({ ability: 'Rough Skin' }) }),
        );
    });
});

describe('broken walls replay identically (wallBroken)', () => {
    it('two peers replaying one log agree on the broken walls and the item ledger', () => {
        // A wall with an item buried in it: once the wall breaks, the item is
        // ordinary floor loot under the SAME tile key, so the existing snatch
        // arbitration settles it with no new kind. The host's own pickup and a
        // guest's late claim on that tile both go through it.
        const host = new FloorHost(2);
        let authoritative = seedState();
        const log: FloorEvent[] = [];
        const record = (events: FloorEvent[]) => {
            for (const event of events) {
                log.push(event);
                authoritative = applyEvent(authoritative, event);
            }
        };
        const buried = { x: 9, y: 4 };

        record(host.validate(authoritative, PEER, { kind: 'breakWall', at: buried }));
        record(host.validate(authoritative, PEER, { kind: 'breakWall', at: buried }));
        record(host.validate(authoritative, HOST, { kind: 'breakWall', at: { x: 3, y: 11 } }));
        record(host.validate(authoritative, HOST, { kind: 'claimItem', at: buried, itemKey: 'oran_berry' }));
        record(host.validate(authoritative, PEER, { kind: 'claimItem', at: buried, itemKey: 'oran_berry' }));

        expect(log.map(event => event.body.kind)).toEqual([
            'wallBroken', 'wallBroken', 'itemClaimed', 'itemClaimRejected',
        ]);

        // Each peer receives the log over the wire and reduces it alone.
        const received = log.map(event => parseFloorEvent(JSON.parse(JSON.stringify(event))));
        expect(received.every(event => event !== null)).toBe(true);
        const simA = replay(received as FloorEvent[], seedState());
        const simB = replay(log, seedState());

        expect(simA.brokenWalls).toEqual(['3,11', '9,4']);
        expect(simB.brokenWalls).toEqual(simA.brokenWalls);
        expect(simA.items).toEqual(simB.items);
        expect(floorItemAt(simA, buried)?.by).toBe(HOST);
        expect(floorStateHash(simA)).toBe(floorStateHash(simB));
        expect(floorStateHash(simA)).toBe(floorStateHash(authoritative));

        // A late joiner adopts the snapshot and lands on the same floor.
        const joined = parseFloorSnapshot(JSON.parse(JSON.stringify(authoritative)))!;
        expect(joined.brokenWalls).toEqual(simA.brokenWalls);
        expect(joined.items).toEqual(simA.items);
        expect(floorStateHash(joined)).toBe(floorStateHash(simA));
    });
});

describe('a collapsed walk is one move that still names every tile (doc 39 §2.5.1)', () => {
    /** Four players, so three free steps stay under the world's tick quota. */
    function fourPlayers(): FloorSimState {
        let state = seedState();
        state = upsertPeer(state, 'ccc-third', { x: 5, y: 8 }, 0);
        return upsertPeer(state, 'ddd-fourth', { x: 5, y: 9 }, 0);
    }
    const walk = [{ x: 7, y: 5 }, { x: 8, y: 5 }, { x: 9, y: 6 }];

    it('orders one peerMoved carrying the path, spending nothing, with the hash of three steps', () => {
        const base = fourPlayers();

        const separate = new FloorHost(2);
        let stepped = base;
        for (const to of walk) {
            for (const event of separate.validate(stepped, PEER, { kind: 'move', to, roomIndex: 0 })) {
                stepped = applyEvent(stepped, event);
            }
        }

        const collapsed = new FloorHost(2);
        const events = collapsed.validate(base, PEER, {
            kind: 'move', to: walk[2], roomIndex: 0, via: [walk[0], walk[1]],
        });
        expect(events.map(event => event.body)).toEqual([
            { kind: 'peerMoved', peerId: PEER, to: walk[2], roomIndex: 0, spd: undefined, via: [walk[0], walk[1]] },
        ]);
        const folded = replay(events, base);

        expect(folded.peers[PEER]).toEqual(stepped.peers[PEER]);
        expect(folded.peers[PEER].spent).toBe(0);
        expect(folded.freeMoves).toBe(3);
        expect(folded.round).toBe(stepped.round);
        // Same position, same free-roam count; only the event seq differs.
        expect(floorStateHash({ ...folded, seq: stepped.seq })).toBe(floorStateHash(stepped));
        // The wire carries it, and a second reducer agrees.
        const wire = parseFloorEvent(JSON.parse(JSON.stringify(events[0])));
        expect(wire).toEqual(events[0]);
        expect(floorStateHash(replay([wire!], base))).toBe(floorStateHash(folded));
    });

    it('lets a tile on the path join a fight the landing tile is out of range of', () => {
        // The enemy is within range of the first tile only.
        const base = seedEnemies(fourPlayers(), [
            { enemyId: 'enemy-far', pos: { x: 2, y: 0 }, dir: 'down', species: 'Rattata', level: 5, shiny: false },
        ]);
        const pathTile = { x: 4, y: 3 };
        const landing = { x: 12, y: 3 };
        const state = replay(
            new FloorHost(2).validate(base, 'ddd-fourth', { kind: 'move', to: landing, via: [pathTile] }),
            base,
        );
        expect(state.peers['ddd-fourth'].pos).toEqual(landing);
        expect(state.enemyParticipants?.['enemy-far']).toContain('ddd-fourth');
    });

    it('rolls the whole walk back when its landing tile is taken', () => {
        const base = fourPlayers();
        const events = new FloorHost(2).validate(base, PEER, {
            kind: 'move', to: { x: 5, y: 5 }, via: [{ x: 6, y: 6 }],
        });
        expect(events.map(event => event.body)).toEqual([
            { kind: 'moveRejected', peerId: PEER, at: { x: 6, y: 5 }, reason: 'occupied' },
        ]);
    });
});
