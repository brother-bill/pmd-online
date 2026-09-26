import { applyEvent, floorStateHash, initialFloorState, seedEscorts } from './floor-state';
import type { EscortLiveState } from './floor-state';
import { FloorHost } from './floor-host';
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
            { kind: 'escortsCarried' },
        ];
        for (const [seq, body] of events.entries()) {
            const event = { floor: 1, seq: seq + 1, body };
            expect(parseFloorEvent(JSON.parse(JSON.stringify(event)))).toEqual(event);
        }
    });
});
