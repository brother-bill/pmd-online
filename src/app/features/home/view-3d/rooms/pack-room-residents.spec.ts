import { describe, expect, it, vi } from 'vitest';

import { BALANCE } from '../../../../shared/config/balance.config';
import { PackRoomFloor, type FloorPoint } from './pack-room';
import { RoomResidents, type HomeThing, type LivedRoom, type OtherBody } from './pack-room-residents';

/** Two rooms of 5 m with a wall between them and a way through at z = 0. */
const DOOR: FloorPoint = { x: 0, z: 0 };
const isWall = (x: number, z: number): boolean => Math.abs(x) < 0.2 && Math.abs(z) > 0.7;

/** The same numbers every run. */
function dice(seed = 1): () => number {
    let at = seed;
    return () => {
        at = (at * 16807) % 2147483647;
        return at / 2147483647;
    };
}

function home({ calm = false, seed = 1, weights = {}, first = 0 }: { calm?: boolean; seed?: number; weights?: Partial<Record<keyof typeof BALANCE.homeResidents.weights, number>>; first?: number } = {}) {
    const ajar = vi.fn();
    const things: HomeThing[] = [
        { id: 'sofa', at: { x: -4, z: -3 }, from: { x: -3, z: -3 }, seat: 'sit' },
        { id: 'bed', at: { x: 4, z: -3 }, from: { x: 3, z: -3 }, seat: 'lie' },
        { id: 'fridge', at: { x: 4, z: 3 }, from: { x: 3, z: 3 }, seat: null, ajar },
    ];
    const room: LivedRoom = {
        floor: new PackRoomFloor(-5, -5, 10, 10, isWall),
        width: 10, depth: 10, raised: new Map(), seated: new Map(), things: () => things, doorways: () => [DOOR],
    };
    const none = { turn: 0, stroll: 0, sit: 0, sleep: 0, open: 0 };
    const residents = new RoomResidents({
        tuning: { ...BALANCE.homeResidents, seatedAtFirst: first, weights: Object.keys(weights).length ? { ...none, ...weights } : BALANCE.homeResidents.weights },
        calm, idOf: i => `resident-${i}`, random: dice(seed),
        spotOn: thing => ({ ...thing.at, y: 0.5, faceX: 0, faceZ: 1 }),
    });
    residents.place([{ x: -2, z: 2 }, { x: 2, z: 2 }], room);
    let open = false;
    ajar.mockImplementation((on: boolean) => { open = on; });
    const run = (seconds: number, others: readonly OtherBody[] = [], each: () => void = () => undefined): void => {
        for (let t = 0; t < seconds; t += 1 / 30) {
            residents.step(1 / 30, others);
            each();
        }
    };
    const until = (done: () => boolean, others: readonly OtherBody[] = []): void => {
        for (let t = 0; t < 600 && !done(); t += 1 / 30) residents.step(1 / 30, others);
        expect(done()).toBe(true);
    };
    return { residents, room, run, until, ajar, isOpen: () => open };
}

describe('who lives in the home', () => {
    it('goes about its day: walks, sits, sleeps and looks into a cupboard, never through a wall', () => {
        const { residents, room, run, isOpen } = home();
        const seen = new Set<string>();
        run(900, [], () => {
            for (const body of residents.bodies) {
                if (body.moving) seen.add('walk');
                else if (body.seat) seen.add(body.lying ? 'sleep' : 'sit');
                if (!body.seat) expect(room.floor.isOpen(body.x, body.z)).toBe(true);
                if (body.idle) expect(Math.hypot(body.x - DOOR.x, body.z - DOOR.z)).toBeGreaterThan(0.8);
            }
            if (isOpen()) seen.add('open');
        });
        expect([...seen].sort()).toEqual(['open', 'sit', 'sleep', 'walk']);
    });

    it('shuts whatever it opened by itself', () => {
        const { residents, run, until, ajar, isOpen } = home({ weights: { open: 1 } });
        until(isOpen);
        run(BALANCE.homeResidents.openSeconds[1] + 0.1);
        expect(isOpen()).toBe(false);
        expect(ajar.mock.calls).toEqual([[true], [false]]);
        expect(residents.bodies.every(({ seat }) => seat === null)).toBe(true);
    });

    it.each([
        ['decorating starts or a guest\'s room is left', ({ residents }: ReturnType<typeof home>) => residents.rest()],
        ['the room is built again', ({ residents, room }: ReturnType<typeof home>) => residents.move(room, at => at)],
        ['the home is left', ({ residents }: ReturnType<typeof home>) => residents.place([])],
        ['someone else comes to it', ({ residents }: ReturnType<typeof home>) => residents.step(0.01, [{ x: 0, z: 4, seat: 'fridge' }])],
    ])('shuts it when %s', (_name, happens) => {
        const all = home({ weights: { open: 1 } });
        all.until(all.isOpen);
        happens(all);
        expect(all.isOpen()).toBe(false);
    });

    it('stands up out of the way when decorating starts', () => {
        const { residents, room, until } = home({ weights: { sit: 1 } });
        until(() => residents.bodies.some(({ seat }) => seat === 'sofa'));
        expect(room.raised.size).toBe(1);
        residents.rest();
        expect(room.raised.size + room.seated.size).toBe(0);
        for (const body of residents.bodies) {
            expect(body).toMatchObject({ moving: false, seat: null, idle: true });
            expect(room.floor.isOpen(body.x, body.z)).toBe(true);
        }
    });

    it('leaves a piece somebody uses alone, and gives up its own when asked', () => {
        const taken = home({ weights: { sit: 1 } });
        taken.run(300, [{ x: -4, z: -3, seat: 'sofa' }], () => expect(taken.residents.bodies.every(({ seat }) => seat === null)).toBe(true));
        const { residents, until, run } = home({ weights: { sit: 1 } });
        until(() => residents.bodies.some(({ seat }) => seat));
        // One sofa, so the other of them stays off it.
        run(10);
        expect(residents.bodies.filter(({ seat }) => seat)).toHaveLength(1);
        // Beside someone on a long sofa there is room; in their lap there is not.
        run(0.1, [{ x: -3, z: -3, seat: 'sofa' }]);
        expect(residents.bodies.some(({ seat }) => seat)).toBe(true);
        expect(residents.giveUp('sofa')).toBe(true);
        expect(residents.bodies.some(({ seat }) => seat)).toBe(false);
    });

    it('stops before the player, and makes room for one who stands on it', () => {
        const { residents, run } = home({ weights: { stroll: 1 } });
        const player = { x: residents.bodies[0].x, z: residents.bodies[0].z, seat: null };
        run(8, [player]);
        expect(Math.hypot(residents.bodies[0].x - player.x, residents.bodies[0].z - player.z)).toBeGreaterThan(0.7);
    });

    it('stays where it is with reduced motion, and only looks another way', () => {
        const { residents, run, ajar } = home({ calm: true });
        const at = residents.bodies.map(({ x, z }) => [x, z]);
        const looks = new Set<string>();
        run(300, [], () => {
            looks.add(residents.bodies[0].dir);
            expect(residents.bodies.some(({ moving }) => moving)).toBe(false);
        });
        expect(residents.bodies.map(({ x, z }) => [x, z])).toEqual(at);
        expect(looks.size).toBeGreaterThan(1);
        expect(ajar).not.toHaveBeenCalled();
    });

    it('stops and looks at whoever talks to it for as long as that takes, then walks on', () => {
        const { residents, run, until } = home({ weights: { stroll: 1 } });
        until(() => residents.bodies[0].moving);
        const { x, z } = residents.bodies[0];
        residents.heed(0, { x: x + 2, z });
        run(120, [{ x: x + 0.2, z, seat: null }]);
        expect(residents.bodies[0]).toMatchObject({ x, z, moving: false, dir: 'right' });
        residents.letGo(0);
        until(() => residents.bodies[0].moving);
    });

    it('is found in a seat or a bed by whoever comes in', () => {
        const { residents, run } = home({ first: 1 });
        residents.settleIn([]);
        expect(residents.bodies.map(({ seat }) => seat).sort()).toEqual(['bed', 'sofa']);
        run(1);
        expect(residents.bodies.every(({ seat }) => seat)).toBe(true);
    });

    it('still finds somewhere to go in a home full of furniture', () => {
        // Lanes of a body's width between rows of things.
        const residents = new RoomResidents({
            tuning: { ...BALANCE.homeResidents, weights: { turn: 0, stroll: 1, sit: 0, sleep: 0, open: 0 } },
            calm: false, idOf: String, random: dice(), spotOn: () => null,
        });
        const floor = new PackRoomFloor(-5, -5, 10, 10, (_x, z) => Math.abs(z % 1.4) > 0.5);
        const from = floor.nearest(0, 0)!;
        residents.place([from], { floor, width: 10, depth: 10, raised: new Map(), seated: new Map(), things: () => [], doorways: () => [] });
        let walked = 0;
        for (let t = 0; t < 120; t += 1 / 30) {
            residents.step(1 / 30, []);
            if (residents.bodies[0].moving) walked++;
        }
        expect(walked).toBeGreaterThan(30);
    });
});
