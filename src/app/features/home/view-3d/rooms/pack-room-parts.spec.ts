import { describe, expect, it } from 'vitest';

import type { MeshBox } from './pack-room';
import { partKind, partMotion, seatKind, SeatTop, sleepsOn, type PartMotion } from './pack-room-parts';

const box = (x: [number, number], y: [number, number], z: [number, number]): MeshBox => ({
    min: { x: x[0], y: y[0], z: z[0] },
    max: { x: x[1], y: y[1], z: z[1] },
});

/** Where a point of the part goes, told from its origin, as three.js turns it. */
function moved({ kind, axis, amount }: PartMotion, [x, y, z]: [number, number, number]): [number, number, number] {
    if (kind === 'slide') return [x + (axis === 'x' ? amount : 0), y + (axis === 'y' ? amount : 0), z + (axis === 'z' ? amount : 0)];
    const [c, s] = [Math.cos(amount), Math.sin(amount)];
    if (axis === 'x') return [x, y * c - z * s, y * s + z * c];
    if (axis === 'y') return [x * c + z * s, y, z * c - x * s];
    return [x * c - y * s, x * s + y * c, z];
}

describe('the furnished rooms: what a name says', () => {
    it.each([
        ['R2_Bedside_Tablee_1_Drawer', 'drawer'],
        ['R3_Fridge_1_Door_2', 'door'],
        ['R2_Storage_Box_1_LId', 'lid'],
        ['R13_Jar_2_Lid001', 'lid'],
        ['R3_Gas_Stove_1_Knob_5', 'knob'],
        ['R4_Toilet_1_Flush_Handle', 'handle'],
        ['R3_Faucet_1_Handle_2', 'handle'],
        ['R3_Fridge_1_Door_1_Handle', null],
        ['R4_Window_1_Door', null],
        ['R19_Window_Door_1', null],
        ['R1_Sofa_1', null],
    ])('%s is %s', (name, kind) => expect(partKind(name)).toBe(kind));

    it.each([
        ['R2_Bed_1', 'lie'], ['R5_Bunk_Bed_1', 'lie'], ['R1_Sofa_1', 'sit'], ['R1_Armchair_with_Blanket_1', 'sit'], ['R4_Toilet_1', 'sit'],
        ['R458_Bench_1', 'sit'], ['R268_Stool_1', 'sit'], ['R3_Workbench_1', null],
        ['R12_Bedside_Table_1', null], ['R17_Couch_Pillow_1', null], ['R4_Toilet_Paper_1', null],
    ])('%s: %s', (name, kind) => expect(seatKind(name)).toBe(kind));
});

describe('the furnished rooms: where a night can be slept', () => {
    it.each([
        ['R2_Bed_1', true], ['R5_Bunk_Bed_1', true], ['R11_Couch', true], ['R1_Sofa_1', true],
        ['R1_Chair_1', false], ['R17_Couch_Pillow', false], ['R2_Bedside_Tablee_1', false], ['R1_Lamp_1', false],
    ])('%s: %s', (name, sleeps) => expect(sleepsOn(name)).toBe(sleeps));
});

describe('the furnished rooms: how a part opens', () => {
    const cabinet = box([-0.3, 0.3], [0, 1], [-0.5, 0.5]);

    it('slides a drawer out through its cabinet\'s front', () => {
        expect(partMotion('drawer', box([-0.25, 0.33], [0.5, 0.7], [-0.4, 0.4]), { x: 0.33, y: 0.6, z: 0 }, cabinet))
            .toMatchObject({ kind: 'slide', axis: 'x', amount: expect.closeTo(0.348) });
    });

    it('swings a door out, whichever side its hinge is on', () => {
        const left = partMotion('door', box([0.3, 0.32], [0.1, 0.9], [-0.5, 0]), { x: 0.3, y: 0.5, z: -0.5 }, cabinet)!;
        const right = partMotion('door', box([0.3, 0.32], [0.1, 0.9], [0, 0.5]), { x: 0.3, y: 0.5, z: 0.5 }, cabinet)!;
        expect(moved(left, [0, 0, 0.5])[0]).toBeGreaterThan(0.4);
        expect(moved(right, [0, 0, -0.5])[0]).toBeGreaterThan(0.4);
    });

    it('lets an oven\'s door down', () => {
        const oven = partMotion('door', box([0.3, 0.35], [0.1, 0.7], [-0.5, 0.5]), { x: 0.3, y: 0.1, z: 0 }, cabinet)!;
        const [x, y] = moved(oven, [0, 0.6, 0]);
        expect(x).toBeGreaterThan(0.5);
        expect(y).toBeLessThan(0.1);
    });

    it('lifts a hinged lid by the edge across from its hinge, and one that stands open down over its seat', () => {
        const bin = partMotion('lid', box([0, 0.4], [1, 1.05], [-0.2, 0.2]), { x: 0, y: 1, z: 0 }, box([0, 0.4], [0, 1], [-0.2, 0.2]))!;
        expect(moved(bin, [0.4, 0, 0])[1]).toBeGreaterThan(0.35);
        const toilet = partMotion('lid', box([0.1, 0.15], [0.4, 1], [-0.25, 0.25]), { x: 0.12, y: 0.4, z: 0 }, box([0, 0.8], [0, 0.4], [-0.25, 0.25]))!;
        const [x, y] = moved(toilet, [0, 0.6, 0]);
        expect(x).toBeCloseTo(0.6);
        expect(y).toBeCloseTo(0);
    });

    it('lifts a loose lid, which falls back, and leaves a bottle\'s cap alone', () => {
        const pot = box([-0.2, 0.2], [0, 0.2], [-0.2, 0.2]);
        expect(partMotion('lid', box([-0.15, 0.15], [0.2, 0.28], [-0.15, 0.15]), { x: 0, y: 0.2, z: 0 }, pot)).toMatchObject({ axis: 'y', back: true });
        expect(partMotion('lid', box([-0.03, 0.03], [0.2, 0.25], [-0.03, 0.03]), { x: 0, y: 0.2, z: 0 }, pot)).toBeNull();
    });

    it('leaves a drawer alone that is all of its piece, and opens a door only where its hinge is at its side', () => {
        const door = box([0, 1], [0, 2], [0, 0.1]);
        expect(partMotion('drawer', cabinet, { x: 0, y: 0.5, z: 0 }, null)).toBeNull();
        expect(partMotion('door', door, { x: 0.5, y: 0, z: 0.05 }, null)).toBeNull();
        expect(partMotion('door', door, { x: 0, y: 0, z: 0.05 }, null)).toMatchObject({ kind: 'turn', axis: 'y' });
    });

    it('turns a knob about the way it stands out', () => {
        expect(partMotion('knob', box([0.3, 0.4], [0.83, 0.97], [-0.07, 0.07]), { x: 0.3, y: 0.9, z: 0 }, cabinet)).toMatchObject({ kind: 'turn', axis: 'x' });
    });
});

describe('the furnished rooms: where a body sits', () => {
    /** An armchair facing +z: a seat at 0.45, wide arms at 0.65 and a back at 0.95. */
    const chair = (): SeatTop => {
        const top = new SeatTop(box([0, 1.2], [0, 0.95], [0, 1]));
        for (let x = 0.02; x < 1.2; x += 0.04) {
            for (let z = 0.02; z < 1; z += 0.04) top.add(x, z < 0.3 ? 0.95 : x < 0.3 || x > 0.9 ? 0.65 : 0.45, z, 1);
        }
        return top;
    };

    it('takes the seat, not the wider arms, and looks away from the back', () => {
        const spot = chair().spot('sit', { x: 0.6, z: 1 })!;
        expect(spot.y).toBeGreaterThan(0.38);
        expect(spot.y).toBeLessThan(0.52);
        expect(spot.x).toBeGreaterThan(0.3);
        expect(spot.x).toBeLessThan(0.9);
        expect(spot.faceZ).toBeGreaterThan(0.8);
    });

    it('puts a sleeper in the middle of the bed, under its canopy, looking nowhere', () => {
        const bed = new SeatTop(box([0, 2], [0, 2.4], [0, 1.6]));
        for (let x = 0.02; x < 2; x += 0.04) for (let z = 0.02; z < 1.6; z += 0.04) for (const y of [0.55, 2.4]) bed.add(x, y, z, 1);
        const spot = bed.spot('lie', { x: 0, z: 0 })!;
        expect(spot.x).toBeCloseTo(1, 1);
        expect(spot.z).toBeCloseTo(0.8, 1);
        expect(spot).toMatchObject({ faceX: 0, faceZ: 0 });
    });

    it('answers null where nothing is level at a seat\'s height', () => {
        expect(new SeatTop(box([0, 1], [0, 1], [0, 1])).spot('sit', { x: 0, z: 0 })).toBeNull();
    });
});
