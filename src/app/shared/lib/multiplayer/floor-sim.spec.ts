import { FloorHost, electHost } from './floor-host';
import {
    applyEvent,
    floorStateHash,
    initialFloorState,
    isItemClaimed,
    peersInDanger,
    roundComplete,
    roundLaggards,
    seedEnemies,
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

/** An enemy in combat range of both peers → danger-scoped lockstep is ON. */
function seedCombat(state: FloorSimState): FloorSimState {
    return seedEnemies(state, [{ enemyId: 'enemy-9', pos: { x: 7, y: 6 }, dir: 'down' }]);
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
            for (const event of host.timeoutRound(state)) {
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
        const events = host.timeoutRound(state, new Set([PEER]));
        expect(events).toEqual([]); // nobody auto-waited, round stays open
        expect(roundComplete(state)).toBe(false);

        // The moment the cutscene ends, their action completes the round
        for (const event of host.validate(state, PEER, { kind: 'wait' })) {
            state = applyEvent(state, event);
        }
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
            { enemyId: 'enemy-9', pos: { x: 11, y: 5 }, dir: 'down' },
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

    it('seeded enemy spawns give every enemy an authoritative position', () => {
        const seeded = seedEnemies(seedState(), [
            { enemyId: 'enemy-0', pos: { x: 21, y: 7 }, dir: 'up' },
            { enemyId: 'enemy-1', pos: { x: 9, y: 3 }, dir: 'down' },
        ]);
        expect(seeded.enemies!['enemy-0']).toEqual({ pos: { x: 21, y: 7 }, dir: 'up', hp: -1 });
        // Two clients seeding the same deterministic spawn agree byte-for-byte
        const again = seedEnemies(seedState(), [
            { enemyId: 'enemy-0', pos: { x: 21, y: 7 }, dir: 'up' },
            { enemyId: 'enemy-1', pos: { x: 9, y: 3 }, dir: 'down' },
        ]);
        expect(floorStateHash(seeded)).toBe(floorStateHash(again));
        // A replicated position always beats a (re-)seed
        const host = new FloorHost(2);
        const moved = applyEvent(
            seeded,
            host.enemyActed('enemy-0', 'move', 'left', { x: 20, y: 7 }),
        );
        const reseeded = seedEnemies(moved, [{ enemyId: 'enemy-0', pos: { x: 21, y: 7 }, dir: 'up' }]);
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
        state = seedEnemies(state, [{ enemyId: 'enemy-0', pos: { x: 9, y: 5 }, dir: 'left' }]);
        // Enemy at distance 3 from PEER (in range), 4 from HOST (in range: ≤5)
        expect(peersInDanger(state)).toEqual(new Set([HOST, PEER]));
        // Far-away enemy endangers nobody
        let far = seedEnemies(seedState(), [{ enemyId: 'enemy-1', pos: { x: 30, y: 20 }, dir: 'down' }]);
        expect(peersInDanger(far)).toEqual(new Set());
        // Unknown positions (never seeded/moved) don't count
        far = { ...far, enemies: { 'enemy-2': { pos: { x: -1, y: -1 }, dir: 'down', hp: -1 } } };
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

describe('teammate pass-through swap (doc 10 §4, PMD swap rule)', () => {
    it('stepping into a teammate emits a paired swap instead of a rejection', () => {
        const host = new FloorHost(2);
        let state = seedState(); // HOST at 5,5 — PEER at 6,5
        const events = host.validate(state, HOST, {
            kind: 'move',
            to: { x: 6, y: 5 },
            roomIndex: 0,
            swap: true,
        });
        const kinds = events.map(e => e.body.kind);
        expect(kinds).not.toContain('moveRejected');
        const moves = events.filter(e => e.body.kind === 'peerMoved');
        expect(moves).toHaveLength(2);
        expect(moves[0].body).toMatchObject({ peerId: HOST, to: { x: 6, y: 5 } });
        expect(moves[1].body).toMatchObject({ peerId: PEER, to: { x: 5, y: 5 }, free: true });

        for (const event of events) state = applyEvent(state, event);
        expect(state.peers[HOST].pos).toEqual({ x: 6, y: 5 });
        expect(state.peers[PEER].pos).toEqual({ x: 5, y: 5 });
    });

    it('the free reposition never charges the swapped teammate, even in combat', () => {
        const host = new FloorHost(2);
        // Enemy adjacent to BOTH peers: danger-scoped spending is live
        let state = seedCombat(seedState());
        const spentBefore = state.peers[PEER].spent;
        const events = host.validate(state, HOST, {
            kind: 'move',
            to: { x: 6, y: 5 },
            roomIndex: 0,
            swap: true,
        });
        for (const event of events) state = applyEvent(state, event);
        expect(state.peers[PEER].spent).toBe(spentBefore);
        expect(state.peers[HOST].spent).toBeGreaterThan(0);
    });

    it('swap events replay to identical hashes on independent sims', () => {
        const host = new FloorHost(2);
        let authoritative = seedState();
        const log: FloorEvent[] = [];
        for (const event of host.validate(authoritative, HOST, {
            kind: 'move',
            to: { x: 6, y: 5 },
            roomIndex: 0,
            swap: true,
        })) {
            log.push(event);
            authoritative = applyEvent(authoritative, event);
        }
        expect(floorStateHash(replay(log, seedState()))).toBe(floorStateHash(authoritative));
    });

    it('an unseeded mover still gets no events (no-origin edge)', () => {
        const host = new FloorHost(2);
        let state = initialFloorState(2, HOST);
        state = upsertPeer(state, PEER, { x: 6, y: 5 }, 0);
        const events = host.validate(state, 'ghost-unknown', {
            kind: 'move',
            to: { x: 6, y: 5 },
            roomIndex: 0,
            swap: true,
        });
        expect(events).toHaveLength(0);
    });
});
