import { FloorHost } from './floor-host';
import {
    applyEvent,
    DANGER_RANGE_TILES,
    engagedPeers,
    floorStateHash,
    initialFloorState,
    peersInDanger,
    seedEnemies,
    stepSpendsAction,
    upsertPeer,
} from './floor-state';
import type { FloorSimState } from './floor-state';
import type { FloorEvent, FloorIntent } from './protocol';
import { parseFloorSnapshot } from './parse';

/**
 * Discord #bugs 2026-12-10 (epic #84): in a party, an enemy out of the
 * danger radius with a long-range move (Sonic Boom, 10 tiles) fired once
 * per player action, so the player it was shooting could not move, use an
 * item or fight back without eating another hit. The player it shot was
 * never "in danger" (5 tiles), so each teammate's action closed a round on
 * its own, and each closed round gave the sniper a turn.
 *
 * The rule now: an enemy attacking a player from beyond the radius puts
 * that player in its fight (`FloorSimState.rangedThreats`), the round waits
 * for them, and the enemy acts once per round.
 */

const SNIPED = 'aaa-sniped';
const ALLY = 'bbb-ally';
const SNIPER = 'enemy-sonic';
/** Eight tiles east of the sniped player: past the radius, inside Sonic Boom's 10. */
const SNIPER_AT = { x: 13, y: 5 };

function seedFloor(): FloorSimState {
    let state = initialFloorState(3, SNIPED);
    state = upsertPeer(state, SNIPED, { x: 5, y: 5 }, 0);
    state = upsertPeer(state, ALLY, { x: 4, y: 8 }, 0);
    return seedEnemies(state, [
        { enemyId: SNIPER, pos: SNIPER_AT, dir: 'left', species: 'Voltorb', level: 9, shiny: false },
    ]);
}

/**
 * A party floor run the way `FloorSyncService` runs it: the host orders each
 * intent, and every `roundAdvanced` opens the host's enemy phase, in which
 * the sniper fires Sonic Boom at `SNIPED` — while `firing` says it can.
 */
class PartyFloor {
    readonly host = new FloorHost(3);
    state = seedFloor();
    enemyTurns = 0;
    firing = true;

    act(peerId: string, intent: FloorIntent): FloorEvent[] {
        const events = this.host.validate(this.state, peerId, intent);
        for (const event of events) {
            this.state = applyEvent(this.state, event);
            if (event.body.kind === 'roundAdvanced') this.enemyPhase();
        }
        return events;
    }

    private enemyPhase(): void {
        this.enemyTurns += 1;
        const event = this.firing
            ? this.host.enemyActed(SNIPER, 'attack', 'left', undefined, 'Sonic Boom', SNIPER_AT, [
                  { targetPeerId: SNIPED, damage: 20, hpAfter: 40 },
              ])
            : this.host.enemyActed(SNIPER, 'move', 'right', { x: SNIPER_AT.x + 1, y: SNIPER_AT.y });
        this.state = applyEvent(this.state, event);
    }
}

describe('an enemy sniping from beyond the danger radius acts once per round', () => {
    it('sets the scene: the sniped player is out of the radius and nobody is engaged', () => {
        const floor = new PartyFloor();
        expect(Math.max(SNIPER_AT.x - 5, 0)).toBeGreaterThan(DANGER_RANGE_TILES);
        expect(peersInDanger(floor.state).size).toBe(0);
    });

    it('fires once per round, never once per teammate action', () => {
        const floor = new PartyFloor();

        // Nobody is in its fight yet, so the ally's wait closes a round on
        // its own and the sniper takes its first shot.
        floor.act(ALLY, { kind: 'wait' });
        expect(floor.enemyTurns).toBe(1);
        expect(peersInDanger(floor.state)).toEqual(new Set([SNIPED]));

        // From here every round waits for the player being shot at: the
        // ally's action alone gives the sniper nothing.
        for (let round = 0; round < 4; round++) {
            const before = floor.enemyTurns;
            const allyEvents = floor.act(ALLY, { kind: 'wait' });
            expect(allyEvents.map(e => e.body.kind)).toEqual(['peerWaited']);
            expect(floor.enemyTurns).toBe(before);
            // The ally has spent this round; a second action waits for it.
            expect(floor.act(ALLY, { kind: 'wait' })).toEqual([]);

            const snipedEvents = floor.act(SNIPED, { kind: 'attack', direction: 'right', moveName: 'Swift' });
            expect(snipedEvents.map(e => e.body.kind)).toContain('roundAdvanced');
            expect(floor.enemyTurns).toBe(before + 1);
        }
    });

    it('lets the sniped player act alone at one shot per action, as in a solo run', () => {
        const floor = new PartyFloor();
        floor.act(ALLY, { kind: 'wait' });
        const before = floor.enemyTurns;
        for (let i = 0; i < 3; i++) floor.act(SNIPED, { kind: 'wait' });
        // The ally is exploring (not engaged), so the round is the sniped
        // player's alone: one shot per action of theirs, none for nothing.
        expect(floor.enemyTurns).toBe(before + 3);
        expect(engagedPeers(floor.state).has(ALLY)).toBe(false);
    });

    it('charges a step taken under fire, as fleeing costs a turn in the radius', () => {
        const floor = new PartyFloor();
        expect(stepSpendsAction(floor.state, SNIPED)).toBe(false);
        floor.act(ALLY, { kind: 'wait' });
        expect(stepSpendsAction(floor.state, SNIPED)).toBe(true);
        floor.act(SNIPED, { kind: 'move', to: { x: 4, y: 5 } });
        expect(floor.state.peers[SNIPED].spent).toBe(0); // the step closed the round
        expect(floor.enemyTurns).toBe(2);
    });

    it('lets the threat lapse one round after the sniper stops firing', () => {
        const floor = new PartyFloor();
        floor.act(ALLY, { kind: 'wait' }); // shot 1: round 1
        floor.firing = false;
        floor.act(SNIPED, { kind: 'wait' }); // round 2: it walks instead
        // Still in its fight through the round after the last shot…
        expect(peersInDanger(floor.state).has(SNIPED)).toBe(true);
        floor.act(SNIPED, { kind: 'wait' }); // round 3
        // …and free once that round is over: the entry is gone from state.
        expect(peersInDanger(floor.state).has(SNIPED)).toBe(false);
        expect(floor.state.rangedThreats).toBeUndefined();
        expect(stepSpendsAction(floor.state, SNIPED)).toBe(false);
    });

    it('frees the sniped player the moment the sniper is defeated', () => {
        const floor = new PartyFloor();
        floor.act(ALLY, { kind: 'wait' });
        expect(peersInDanger(floor.state).has(SNIPED)).toBe(true);
        floor.state = applyEvent(floor.state, {
            seq: floor.state.seq + 1,
            floor: 3,
            body: { kind: 'enemyDefeated', enemyId: SNIPER, byPeerId: ALLY, participants: [ALLY] },
        });
        expect(peersInDanger(floor.state).size).toBe(0);
        expect(floor.state.rangedThreats).toBeUndefined();
    });

    it('never stands for a player who left the board (downed or on the stairs)', () => {
        const floor = new PartyFloor();
        floor.act(ALLY, { kind: 'wait' });
        floor.state = { ...floor.state, atStairs: [SNIPED] };
        expect(peersInDanger(floor.state).size).toBe(0);
    });

    it('records nothing for an attack inside the radius, so a melee fight hashes as before', () => {
        let state = seedFloor();
        const host = new FloorHost(3);
        const before = floorStateHash(state);
        state = applyEvent(
            state,
            host.enemyActed(SNIPER, 'attack', 'left', undefined, 'Tackle', { x: 6, y: 5 }, [
                { targetPeerId: SNIPED, damage: 4 },
            ]),
        );
        expect(state.rangedThreats).toBeUndefined();
        expect(floorStateHash(state)).not.toBe(before); // the enemy moved, nothing else
        expect(floorStateHash({ ...state, rangedThreats: undefined })).toBe(floorStateHash(state));
    });

    it('counts a miss, and ignores a hit on another enemy', () => {
        const host = new FloorHost(3);
        let state = applyEvent(
            seedFloor(),
            host.enemyActed(SNIPER, 'attack', 'left', undefined, 'Sonic Boom', SNIPER_AT, [
                { targetEnemyId: 'enemy-other', damage: 20 },
            ]),
        );
        expect(state.rangedThreats).toBeUndefined();
        state = applyEvent(
            state,
            host.enemyActed(SNIPER, 'attack', 'left', undefined, 'Sonic Boom', SNIPER_AT, [
                { targetPeerId: SNIPED, damage: 0, miss: true },
            ]),
        );
        expect(state.rangedThreats).toEqual({ [SNIPER]: { peers: [SNIPED], round: 0 } });
    });

    it('rides the snapshot, and the hash tells a client that lost it', () => {
        const floor = new PartyFloor();
        floor.act(ALLY, { kind: 'wait' });
        const adopted = parseFloorSnapshot(JSON.parse(JSON.stringify(floor.state)))!;
        expect(adopted.rangedThreats).toEqual(floor.state.rangedThreats);
        expect(floorStateHash(adopted)).toBe(floorStateHash(floor.state));
        expect(peersInDanger(adopted)).toEqual(new Set([SNIPED]));

        const lost = { ...floor.state, rangedThreats: undefined };
        expect(floorStateHash(lost)).not.toBe(floorStateHash(floor.state));

        const malformed = JSON.parse(JSON.stringify(floor.state));
        malformed.rangedThreats[SNIPER].peers = [];
        expect(parseFloorSnapshot(malformed)).toBeNull();
    });
});
