import { applyEvent, floorStateHash, initialFloorState, seedEnemies, seedEscorts, upsertPeer } from './floor-state';
import type { EscortLiveState, FloorSimState } from './floor-state';
import { FloorHost } from './floor-host';
import type { FloorEvent, ReplicatedHit } from './protocol';
import { parseFloorEvent, parseFloorIntent, parseFloorSnapshot } from './parse';

const escort: EscortLiveState = {
    escortId: 'escort-daily-escort',
    missionId: 'daily-escort',
    species: 'Bidoof',
    level: 8,
    pos: { x: 3, y: 4 },
    dir: 'down',
    hp: 16,
    maxHp: 20,
};

describe('shared mission escorts (ticket #848)', () => {
    it('replays identity, movement, HP, defeat and carry state through the floor reducer', () => {
        const initial = seedEscorts(
            initialFloorState(2, 'host', ['daily-escort']),
            [escort],
        );
        const host = new FloorHost(2);
        const events = [
            host.escortMoved(escort.escortId, { x: 4, y: 4 }, 'right'),
            host.setEscortHp(escort.escortId, 9),
            host.carryEscorts(),
        ];
        const carried = events.reduce(applyEvent, initial);
        expect(carried.escorts?.[escort.escortId]).toMatchObject({
            pos: { x: 4, y: 4 },
            dir: 'right',
            hp: 9,
        });
        expect(carried.carriedEscorts?.[escort.escortId]?.hp).toBe(9);

        const defeated = applyEvent(
            carried,
            host.defeatEscort(escort.escortId),
        );
        expect(defeated.escorts?.[escort.escortId]).toMatchObject({ hp: 0, defeated: true });
        expect(defeated.carriedEscorts?.[escort.escortId]).toBeUndefined();
        expect(floorStateHash(defeated)).not.toBe(floorStateHash(carried));
    });

    it('round-trips live and carried escort snapshots and rejects mismatched identities', () => {
        const state = seedEscorts(
            initialFloorState(1, 'host', ['daily-escort']),
            [escort],
        );
        const host = new FloorHost(1);
        const carried = applyEvent(state, host.carryEscorts());
        const parsed = parseFloorSnapshot(JSON.parse(JSON.stringify(carried)));
        expect(parsed).toEqual(carried);
        expect(floorStateHash(parsed!)).toBe(floorStateHash(carried));
        const turnedCarry = {
            ...carried,
            carriedEscorts: {
                ...carried.carriedEscorts,
                [escort.escortId]: {
                    ...carried.carriedEscorts![escort.escortId],
                    dir: 'left',
                },
            },
        };
        expect(floorStateHash(turnedCarry)).not.toBe(floorStateHash(carried));
        expect(parseFloorSnapshot({
            ...carried,
            escorts: { ...carried.escorts, [escort.escortId]: { ...escort, missionId: 'other' } },
        })).toBeNull();
    });

    it('a Reviver Seed after the ordered KO puts the escort back in the carry (Discord dec7)', () => {
        const host = new FloorHost(2);
        const seeded = seedEscorts(initialFloorState(2, 'host', ['daily-escort']), [escort]);
        const fallen = applyEvent(seeded, host.defeatEscort(escort.escortId));
        const revived = applyEvent(fallen, host.reviveEscort(escort.escortId, 20));
        expect(revived.escorts?.[escort.escortId]).toEqual({ ...escort, hp: 20 });
        expect('defeated' in revived.escorts![escort.escortId]).toBe(false);
        // Alive again for every later escort event…
        const moved = applyEvent(revived, host.escortMoved(escort.escortId, { x: 4, y: 4 }, 'right'));
        expect(moved.escorts?.[escort.escortId]?.pos).toEqual({ x: 4, y: 4 });
        // …and for the stairs: it comes along to the next floor.
        const carried = applyEvent(moved, host.carryEscorts());
        expect(carried.carriedEscorts?.[escort.escortId]).toMatchObject({ hp: 20, pos: { x: 4, y: 4 } });
        // A peer that missed the revive is caught by the hash, and a snapshot carries it.
        expect(floorStateHash(revived)).not.toBe(floorStateHash(fallen));
        expect(parseFloorSnapshot(JSON.parse(JSON.stringify(carried)))).toEqual(carried);
    });

    it('a revive names a defeated escort only, and never stands it up at 0 HP', () => {
        const host = new FloorHost(2);
        const seeded = seedEscorts(initialFloorState(2, 'host', ['daily-escort']), [escort]);
        // Not down: nothing to take back (the host sends an HP set instead).
        expect(applyEvent(seeded, host.reviveEscort(escort.escortId, 20)).escorts).toEqual(seeded.escorts);
        expect(applyEvent(seeded, host.reviveEscort('escort-other', 20)).escorts).toEqual(seeded.escorts);
        expect(parseFloorEvent({ floor: 2, seq: 1, body: { kind: 'escortRevived', escortId: escort.escortId, hp: 0 } }))
            .toBeNull();
        expect(parseFloorEvent({ floor: 2, seq: 1, body: { kind: 'escortRevived', escortId: 'enemy-1', hp: 5 } }))
            .toBeNull();
    });

    it('parses escort damage intents and all host event shapes', () => {
        expect(parseFloorIntent({ kind: 'damageEscort', escortId: escort.escortId, damage: 3 })).toEqual({
            kind: 'damageEscort',
            escortId: escort.escortId,
            damage: 3,
        });
        expect(parseFloorIntent({ kind: 'damageEscort', escortId: 'enemy-1', damage: 3 })).toBeNull();
        const events = [
            { kind: 'escortMoved', escortId: escort.escortId, to: { x: 4, y: 4 }, direction: 'right' },
            { kind: 'escortHpSet', escortId: escort.escortId, hp: 0 },
            { kind: 'escortDefeated', escortId: escort.escortId },
            { kind: 'escortRevived', escortId: escort.escortId, hp: 20 },
            { kind: 'escortsCarried' },
        ];
        for (const [seq, body] of events.entries()) {
            const event = { floor: 1, seq: seq + 1, body };
            expect(parseFloorEvent(JSON.parse(JSON.stringify(event)))).toEqual(event);
        }
    });
});

/**
 * A bodyguard job (#7152): its client (`escort-<id>`) and its attacker
 * (`outlaw-<id>`) share the floor. The scene's half is `bodyguard-job.spec.ts`.
 */
describe("a bodyguard job's attacker falls", () => {
    const JOB = escort.missionId;
    const ATTACKER = `outlaw-${JOB}`;
    const PLAIN = 'daily-outlaw';
    const attackerHit: ReplicatedHit = { targetEnemyId: ATTACKER, damage: 9, hpAfter: 0, fainted: true };
    const clientHit: ReplicatedHit = { targetEscortId: escort.escortId, damage: 16, hpAfter: 0, fainted: true };

    function floor(): FloorSimState {
        let state = initialFloorState(2, 'host', [JOB, PLAIN]);
        state = upsertPeer(state, 'host', { x: 5, y: 5 }, 0);
        state = upsertPeer(state, 'peer', { x: 6, y: 5 }, 0);
        state = seedEscorts(state, [escort]);
        return seedEnemies(state, [ATTACKER, `outlaw-${PLAIN}`].map((enemyId, at) => ({
            enemyId, pos: { x: 7, y: 5 + at }, dir: 'left', species: 'Zubat', level: 6, shiny: false,
        })));
    }

    /** The floor's host, issuing after what `state` has seen (a repeated seq is ignored). */
    const hostOn = (state: FloorSimState) => new FloorHost(2, state.seq);
    const strike = (state: FloorSimState, hits: ReplicatedHit[], defeats = [ATTACKER]) =>
        hostOn(state).resolvedStrike(state, 'peer', 5, {
            moveName: 'Swift', direction: 'right', at: { x: 6, y: 5 },
            strikes: [{ vfx: [], hits }], log: [], defeats, hitDelayMs: 0, animMs: 0,
        });
    const kinds = (events: FloorEvent[]) => events.map(event => event.body.kind);
    const log = (events: FloorEvent[]) => (events[0].body as { log: unknown[] }).log;
    const complete = (state: FloorSimState, missionId = JOB) =>
        hostOn(state).validate(state, 'peer', { kind: 'completeMission', missionId });
    const beaten = (state: FloorSimState) =>
        hostOn(state).validate(state, 'peer', { kind: 'defeatEnemy', enemyId: ATTACKER, byPlayer: false })
            .reduce(applyEvent, state);

    it('to a strike, with the client standing: the job is done under its own line, and the client leaves the floor', () => {
        const state = floor();
        const events = strike(state, [attackerHit]);
        expect(kinds(events)).toEqual(expect.arrayContaining(['strikeResolved', 'enemyDefeated', 'missionCompleted']));
        expect(log(events)).toEqual([
            { key: 'dungeon.log.mission.attacker-defeated', params: { target: 'Zubat', name: 'Bidoof' } },
        ]);
        for (const event of events) expect(parseFloorEvent(JSON.parse(JSON.stringify(event)))).toEqual(event);
        const after = events.reduce(applyEvent, state);
        expect(after.completedMissions).toEqual([JOB]);
        expect(after.escorts).toEqual({});
        // Nobody to carry down, and the trap report behind it is a repeat.
        expect(applyEvent(after, hostOn(after).carryEscorts()).carriedEscorts).toEqual({});
        expect(complete(after)).toEqual([]);
        expect(parseFloorSnapshot(JSON.parse(JSON.stringify(after)))).toEqual(after);
    });

    it.each([['the attacker first', [attackerHit, clientHit]], ['the client first', [clientHit, attackerHit]]])(
        'in the strike that fells the client, %s: nothing is completed or said', (_order, hits) => {
            const state = floor();
            const events = strike(state, hits);
            expect(kinds(events)).toEqual(expect.arrayContaining(['enemyDefeated', 'escortDefeated']));
            expect(kinds(events)).not.toContain('missionCompleted');
            expect(log(events)).toEqual([]);
            const after = events.reduce(applyEvent, state);
            expect(after.completedMissions).toEqual([]);
            expect(complete(after)).toEqual([]);
        },
    );

    it('after the client fell: neither a strike nor the reported completion pays', () => {
        const down = applyEvent(floor(), new FloorHost(2).defeatEscort(escort.escortId));
        const events = strike(down, [attackerHit]);
        expect(kinds(events)).not.toContain('missionCompleted');
        expect(log(events)).toEqual([]);
        expect(complete(beaten(down))).toEqual([]);
        // HP ordered to 0 with the defeat still to come counts as down.
        expect(complete(beaten(applyEvent(floor(), new FloorHost(2).setEscortHp(escort.escortId, 0))))).toEqual([]);
        // A Reviver Seed stands it back up, and the job with it.
        const both = beaten(down);
        const revived = applyEvent(both, hostOn(both).reviveEscort(escort.escortId, 20));
        expect(kinds(complete(revived))).toEqual(['missionCompleted']);
    });

    it("to a trap: the reported completion pays, and not while the attacker stands", () => {
        const state = floor();
        expect(complete(state)).toEqual([]);
        expect(kinds(complete(beaten(state)))).toEqual(['missionCompleted']);
        // Nobody could place the attacker: the arrival is the completion.
        const alone = seedEscorts(initialFloorState(2, 'host', [JOB]), [escort]);
        expect(kinds(complete(alone))).toEqual(['missionCompleted']);
    });

    it('an outlaw beside it is judged on its own, whatever became of the client', () => {
        const down = applyEvent(floor(), new FloorHost(2).defeatEscort(escort.escortId));
        const events = strike(down, [{ ...attackerHit, targetEnemyId: `outlaw-${PLAIN}` }], [`outlaw-${PLAIN}`]);
        expect(log(events)).toEqual([{ key: 'dungeon.log.mission.outlaw-defeated' }]);
        expect(events.reduce(applyEvent, down).completedMissions).toEqual([PLAIN]);
        expect(events.reduce(applyEvent, down).escorts).toEqual(down.escorts);
        // Reported by itself, it waits for its own outlaw to be down too.
        expect(complete(floor(), PLAIN)).toEqual([]);
        const fell = events.filter(event => event.body.kind === 'enemyDefeated').reduce(applyEvent, down);
        expect(kinds(complete(fell, PLAIN))).toEqual(['missionCompleted']);
    });
});
