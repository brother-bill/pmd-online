import { FloorHost } from './floor-host';
import { applyEvent, floorStateHash, initialFloorState, upsertPeer, type FloorSimState } from './floor-state';
import { parseFloorEvent, parseFloorSnapshot, parseIntentEnvelope, parsePresence } from './parse';
import type { FloorEvent, FloorIntent } from './protocol';

/**
 * The Pit wait's fields (doc 97 §5.3): bounded and checked on the way in,
 * ordered by the host only for a player on its floor, and invisible to a
 * build from before them.
 */
const HOST = 'aaa';
const PEER = 'bbb';
const FLOOR = 23;

const floor = (): FloorSimState =>
    [HOST, PEER].reduce((state, id, i) => upsertPeer(state, id, { x: 2 + i, y: 2 }, 0), initialFloorState(FLOOR, HOST));
const word = (fields: Partial<Extract<FloorIntent, { kind: 'stairsWait' }>>): FloorIntent =>
    ({ kind: 'stairsWait', waiting: false, floor: FLOOR, ...fields });
const play = (state: FloorSimState, events: FloorEvent[]) => events.reduce(applyEvent, state);
const wire = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

describe('the host orders who is deciding', () => {
    it('once per change, for a player on this floor only', () => {
        const host = new FloorHost(FLOOR);
        let state = floor();
        const opened = host.validate(state, PEER, word({ deciding: true }));
        expect(opened.map(event => event.body)).toEqual([
            { kind: 'peerAtStairs', peerId: PEER, waiting: false, deciding: true },
        ]);
        state = play(state, opened);
        expect(state.deciding).toEqual([PEER]);
        expect(host.validate(state, PEER, word({ deciding: true }))).toEqual([]);
        expect(host.validate(state, 'zzz-stranger', word({ deciding: true }))).toEqual([]);
        expect(host.validate(state, PEER, word({ deciding: false, floor: FLOOR + 1 }))).toEqual([]);
        state = play(state, host.validate(state, PEER, word({ deciding: false })));
        expect(state.deciding).toBeUndefined();
    });

    it('and never touches who is at the stairs', () => {
        const host = new FloorHost(FLOOR);
        let state = floor();
        state = play(state, host.validate(state, PEER, word({ waiting: true, transitionId: 1 })));
        state = play(state, host.validate(state, PEER, word({ waiting: true, deciding: true })));
        expect(state.atStairs).toEqual([PEER]);
        expect(state.stairsTransitions).toEqual({ [PEER]: 1 });
    });

    it('records a finished vote once and lets the party go only with nobody deciding', () => {
        const host = new FloorHost(FLOOR);
        let state = play(floor(), host.validate(floor(), PEER, word({ deciding: true })));
        expect(host.releaseLeave(state), 'no vote is over').toEqual([]);
        state = play(state, host.validate(state, HOST, word({ leave: { secret: 1, from: 0 } })));
        expect(state.partyLeave).toEqual({ secret: 1, from: 0, go: false });
        expect(host.validate(state, PEER, word({ leave: { secret: 0, from: 0 } })), 'the first one’s stairs stand').toEqual([]);
        expect(host.releaseLeave(state)).toEqual([]);
        state = play(state, host.validate(state, PEER, word({ deciding: false })));
        state = play(state, host.releaseLeave(state));
        expect(state.partyLeave).toEqual({ secret: 1, from: 0, go: true });
        expect(host.releaseLeave(state), 'said once').toEqual([]);
        // The detour room it led to is a place of its own under the same number.
        state = play(state, host.validate(state, PEER, word({ leave: { secret: 0, from: 1 } })));
        expect(state.partyLeave).toEqual({ secret: 0, from: 1, go: false });
    });

    it('passes a note on from a player the party waits for, each time, and from nobody else', () => {
        const host = new FloorHost(FLOOR);
        let state = play(floor(), host.validate(floor(), PEER, word({ deciding: true })));
        expect(host.validate(state, PEER, word({ deciding: true, note: 90 })), 'nobody is waiting yet').toEqual([]);
        state = play(state, host.validate(state, HOST, word({ leave: { secret: 0, from: 0 } })));
        for (const note of [90, 0, 0, -1]) {
            const events = host.validate(state, PEER, word({ deciding: true, note }));
            expect(events.map(e => e.body)).toEqual([{ kind: 'peerAtStairs', peerId: PEER, waiting: false, deciding: true, note }]);
            state = play(state, events);
        }
        expect(state.deciding).toEqual([PEER]);
        expect(state).not.toHaveProperty('note');
        expect(host.validate(state, PEER, word({ deciding: false, note: 30 }))[0].body).not.toHaveProperty('note');
    });

    it('carries a shortcut’s landing floor onto the word to go, and refuses one that is not below', () => {
        const host = new FloorHost(FLOOR);
        for (const landing of [1, FLOOR - 1, FLOOR]) {
            expect(host.validate(floor(), PEER, word({ leave: { secret: 0, from: 0, landing } })), String(landing)).toEqual([]);
        }
        expect(host.validate(floor(), PEER, word({ leave: { secret: 1, from: 0, landing: 40 } })), 'two ways out').toEqual([]);
        let state = play(floor(), host.validate(floor(), PEER, word({ leave: { secret: 0, from: 0, landing: 38 } })));
        expect(state.partyLeave).toEqual({ secret: 0, from: 0, landing: 38, go: false });
        expect(host.validate(state, HOST, word({ leave: { secret: 0, from: 0 } })), 'the first one stands').toEqual([]);
        const go = host.releaseLeave(state);
        expect(go.map(event => event.body)).toEqual([
            { kind: 'peerAtStairs', peerId: HOST, waiting: false, leave: { secret: 0, from: 0, landing: 38, go: true } },
        ]);
        state = play(state, go);
        expect(state.partyLeave).toEqual({ secret: 0, from: 0, landing: 38, go: true });
        // Like the rest of the word, it is not part of the floor both hash.
        expect(floorStateHash(state)).toBe(floorStateHash({ ...state, partyLeave: undefined }));
    });

    it('a player taken off the floor is not waited for', () => {
        const host = new FloorHost(FLOOR);
        let state = play(floor(), host.validate(floor(), PEER, word({ deciding: true })));
        state = play(state, host.validate(state, HOST, word({ leave: { secret: 0, from: 0 } })));
        state = play(state, host.peerDeparture(state, PEER));
        expect(state.deciding).toBeUndefined();
        expect(host.releaseLeave(state)).toHaveLength(1);
    });
});

describe('the wire', () => {
    const intent = (fields: object) => parseIntentEnvelope({ from: PEER, sentAt: 0, floor: FLOOR, intent: { ...word({}), ...fields } });
    const event = (fields: object) =>
        parseFloorEvent({ seq: 1, floor: FLOOR, body: { kind: 'peerAtStairs', peerId: PEER, waiting: false, ...fields } });

    it('takes the fields it knows', () => {
        expect(intent({ deciding: true })?.intent).toMatchObject({ deciding: true });
        expect(intent({ leave: { secret: 2, from: 0 } })?.intent).toMatchObject({ leave: { secret: 2, from: 0 } });
        expect(event({ deciding: false })?.body).toMatchObject({ deciding: false });
        expect(event({ leave: { secret: 0, from: 1, go: true } })?.body).toMatchObject({ leave: { secret: 0, from: 1, go: true } });
        // Without them, the stairs report every build knows.
        expect(intent({})?.intent).not.toHaveProperty('deciding');
        expect(event({})?.body).not.toHaveProperty('leave');
    });

    it.each([
        { deciding: 1 }, { deciding: 'yes' }, { deciding: null },
        { leave: 0 }, { leave: null }, { leave: { secret: 0 } }, { leave: { secret: 99, from: 0 } },
        { leave: { secret: 0.5, from: 0 } }, { leave: { secret: 0, from: -1 } }, { leave: { secret: '0', from: 0 } },
    ])('refuses a sender’s %j', fields => {
        expect(intent(fields)).toBeNull();
    });

    it.each([
        { deciding: 'no' }, { leave: 0 }, { leave: { secret: 0, from: 0 } }, { leave: { go: true } }, { leave: { secret: 0, go: true } },
        { leave: { secret: 99, from: 0, go: true } }, { leave: { secret: 0, from: 0, go: 1 } },
    ])('refuses a host’s %j', fields => {
        expect(event(fields)).toBeNull();
    });

    it('round-trips a snapshot, and bounds the list in it', () => {
        const state = { ...floor(), deciding: [PEER], partyLeave: { secret: 1, from: 0, go: false } };
        const parsed = parseFloorSnapshot(wire(state));
        expect(parsed?.deciding).toEqual([PEER]);
        expect(parsed?.partyLeave).toEqual({ secret: 1, from: 0, go: false });
        expect(parseFloorSnapshot(wire({ ...state, deciding: [PEER, PEER] }))?.deciding).toEqual([PEER]);
        expect(parseFloorSnapshot(wire({ ...state, deciding: Array.from({ length: 500 }, (_, i) => `p${i}`) }))).toBeNull();
        expect(parseFloorSnapshot(wire({ ...state, deciding: 'bbb' }))).toBeNull();
        expect(parseFloorSnapshot(wire({ ...state, partyLeave: { secret: 42, from: 0, go: true } }))).toBeNull();
        expect(parseFloorSnapshot(wire(floor()))).not.toHaveProperty('partyLeave');
    });

    it('takes a landing floor below this one, and refuses any other', () => {
        const exit = { secret: 0, from: 0 };
        const snapshot = (landing: unknown) => parseFloorSnapshot(wire({ ...floor(), partyLeave: { ...exit, landing, go: true } }));
        for (const landing of [FLOOR + 1, FLOOR + 11]) {
            expect(intent({ leave: { ...exit, landing } })?.intent).toMatchObject({ leave: { ...exit, landing } });
            expect(event({ leave: { ...exit, landing, go: true } })?.body).toMatchObject({ leave: { ...exit, landing, go: true } });
            expect(snapshot(landing)?.partyLeave).toEqual({ ...exit, landing, go: true });
        }
        for (const landing of [FLOOR, FLOOR - 1, 0, -1, 30.5, 1e9, '30', null]) {
            expect(intent({ leave: { ...exit, landing } }), String(landing)).toBeNull();
            expect(event({ leave: { ...exit, landing, go: true } }), String(landing)).toBeNull();
            expect(snapshot(landing), String(landing)).toBeNull();
        }
        expect(intent({ leave: { secret: 1, from: 0, landing: 30 } }), 'two ways out').toBeNull();
        expect(intent({ floor: undefined, leave: { ...exit, landing: 30 } }), 'below which floor?').toBeNull();
        // Without it, the word every build knows.
        expect((intent({ leave: exit })?.intent as { leave: object }).leave).toEqual(exit);
        expect((event({ leave: { ...exit, go: true } })?.body as { leave: object }).leave).toEqual({ ...exit, go: true });
    });

    it('bounds a note, on a floor and at the gate', () => {
        for (const note of [-1, 0, 90, 600]) {
            expect(intent({ deciding: true, note })?.intent).toMatchObject({ note });
            expect(event({ deciding: true, note })?.body).toMatchObject({ note });
        }
        for (const note of [-2, 601, 1.5, '30', null, NaN]) {
            expect(intent({ deciding: true, note }), String(note)).toBeNull();
            expect(event({ deciding: true, note }), String(note)).toBeNull();
        }
        const presence = { name: 'Team', species: 'Pikachu', badge: '', floor: 0, hp: 1, maxHp: 1, x: 0, y: 0 };
        expect(parsePresence({ ...presence, mn: 3, ml: -1 })).toMatchObject({ mn: 3, ml: -1 });
        for (const bad of [{ mn: -1 }, { mn: 70_000 }, { ml: 601 }, { ml: 'x' }]) expect(parsePresence({ ...presence, ...bad })).toBeNull();
    });

    it('reads the gate’s flag, 0 to 2', () => {
        const presence = { name: 'Team', species: 'Pikachu', badge: '', floor: 0, hp: 1, maxHp: 1, x: 0, y: 0 };
        expect(parsePresence({ ...presence, md: 2 })?.md).toBe(2);
        expect(parsePresence(presence)?.md).toBeUndefined();
        for (const md of [3, -1, 0.5, 'open']) expect(parsePresence({ ...presence, md }), String(md)).toBeNull();
    });

    it('is no change at all to a build that drops the fields', () => {
        const plain = applyEvent(floor(), { seq: 1, floor: FLOOR, body: { kind: 'peerAtStairs', peerId: PEER, waiting: false } });
        expect({ ...plain, seq: 0 }).toEqual(floor());
        const flagged = applyEvent(floor(), { seq: 1, floor: FLOOR, body: { kind: 'peerAtStairs', peerId: PEER, waiting: false, deciding: true } });
        expect(floorStateHash(flagged), 'and both hash the same floor').toBe(floorStateHash(plain));
    });
});
