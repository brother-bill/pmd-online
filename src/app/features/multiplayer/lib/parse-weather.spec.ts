import { applyEvent, floorStateHash, initialFloorState } from './floor-state';
import { parseFloorEvent, parseFloorSnapshot, parsePresence } from './parse';

/**
 * The floor's weather on the wire (`weatherSet`, `FloorSimState.weather`,
 * presence `wab`): what the parse gate lets through, what the reducer keeps,
 * and what the state hash sees.
 */

const event = (body: Record<string, unknown>) => ({ seq: 1, floor: 1, body: { kind: 'weatherSet', ...body } });

describe('weatherSet', () => {
    it('parses a sky, a clear sky and the announce flag', () => {
        expect(parseFloorEvent(event({ type: 'rain', turns: 10, round: 3 }))?.body)
            .toEqual({ kind: 'weatherSet', type: 'rain', turns: 10, round: 3 });
        expect(parseFloorEvent(event({ type: null, turns: 0, round: 0, announce: true }))?.body)
            .toEqual({ kind: 'weatherSet', type: null, turns: 0, round: 0, announce: true });
    });

    it('refuses a sky this build cannot draw, a missing type, bad turns or a bad flag', () => {
        expect(parseFloorEvent(event({ type: 'meteor', turns: 10, round: 0 }))).toBeNull();
        expect(parseFloorEvent(event({ turns: 10, round: 0 }))).toBeNull();
        expect(parseFloorEvent(event({ type: 'rain', turns: -1, round: 0 }))).toBeNull();
        expect(parseFloorEvent(event({ type: 'rain', turns: 1e6, round: 0 }))).toBeNull();
        expect(parseFloorEvent(event({ type: 'rain', turns: 10, round: 0, announce: 'yes' }))).toBeNull();
    });

    it('is kept by the reducer, travels in the snapshot and moves the hash', () => {
        const start = initialFloorState(1, 'host');
        const next = applyEvent(start, { seq: 1, floor: 1, body: { kind: 'weatherSet', type: 'sandstorm', turns: 20, round: 2 } });
        expect(next.weather).toEqual({ type: 'sandstorm', turns: 20, round: 2 });
        expect(floorStateHash(next)).not.toBe(floorStateHash({ ...next, weather: undefined }));
        // A floor the host has not settled hashes the bytes it always did
        expect(floorStateHash({ ...start, seq: 1 })).toBe(floorStateHash({ ...next, weather: undefined }));
        const wire = JSON.parse(JSON.stringify(next)) as unknown;
        expect(parseFloorSnapshot(wire)?.weather).toEqual(next.weather);
        expect(parseFloorSnapshot({ ...(wire as object), weather: { type: 'meteor', turns: 1, round: 0 } })).toBeNull();
    });
});

describe('presence wab', () => {
    const presence = { name: 'Team', species: 'Pikachu', badge: '', floor: 1, hp: 20, maxHp: 20, x: 1, y: 1 };

    it('keeps the verdicts this build knows and drops an unknown one, never the heartbeat', () => {
        expect(parsePresence({ ...presence, wab: 'rain,sun' })?.wab).toBe('rain,sun');
        expect(parsePresence({ ...presence, wab: 'rain,meteor' })?.wab).toBe('rain');
        expect(parsePresence({ ...presence, wab: 7 })).toBeNull();
        expect(parsePresence(presence)?.wab).toBeUndefined();
    });
});
