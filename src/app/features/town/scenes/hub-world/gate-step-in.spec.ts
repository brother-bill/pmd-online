import OBSTACLES from '../../../../../testing/fixtures/hub-obstacles.json';
import { mapReach } from '../../../../../testing/station-reach';
import type { ObstacleFixture } from '../../../../../testing/station-reach';
import { GATE_ENTER_WEST_PX, GATE_LEAVE_WEST_PX, GateStepInLatch, gateStepInZone } from './gate-step-in';
import { HUB_DESCRIPTOR, SQUARE_STATIONS } from './square-stations';

const GATE = SQUARE_STATIONS.find(station => station.key === 'gate')!;
const BOARD = SQUARE_STATIONS.find(station => station.key === 'board')!;
const zone = gateStepInZone(GATE);
const REACH = mapReach(OBSTACLES as ObstacleFixture, HUB_DESCRIPTOR.spawnDefault);
const outside = { x: GATE.x - 60, y: GATE.y };
const onGate = { x: GATE.x, y: GATE.y };

/** Every standable sprite y on the road at one x. */
function roadAt(x: number): number[] {
    const ys: number[] = [];
    for (let y = GATE.y - 60; y <= GATE.y + 40; y++) if (REACH.standable({ x, y })) ys.push(y);
    return ys;
}

describe('walking onto the dungeon gate opens it (owner 2026-10-21)', () => {
    it('opens on the step in, once', () => {
        const latch = new GateStepInLatch(zone);
        expect(latch.step(outside, false)).toBe(false);
        expect(latch.step(onGate, false)).toBe(true);
        // Standing there after the map is dismissed: no reopen loop.
        for (let frame = 0; frame < 120; frame++) expect(latch.step(onGate, false)).toBe(false);
    });

    it('wants a step OUT past the wider band before it opens again', () => {
        const latch = new GateStepInLatch(zone);
        latch.step(outside, false);
        expect(latch.step(onGate, false)).toBe(true);
        // A drift to just west of the enter band and back is not a step out.
        const edge = { x: GATE.x - (GATE_ENTER_WEST_PX + GATE_LEAVE_WEST_PX) / 2, y: GATE.y };
        expect(latch.step(edge, false)).toBe(false);
        expect(latch.step(onGate, false)).toBe(false);
        // Out past the leave band, then back in: open again.
        expect(latch.step({ x: GATE.x - GATE_LEAVE_WEST_PX - 1, y: GATE.y }, false)).toBe(false);
        expect(latch.step(onGate, false)).toBe(true);
    });

    it('does not open on a walker who arrives already standing on it', () => {
        const latch = new GateStepInLatch(zone);
        for (let frame = 0; frame < 30; frame++) expect(latch.step(onGate, false)).toBe(false);
        latch.step(outside, false);
        expect(latch.step(onGate, false)).toBe(true);
    });

    it('spends a step in that lands while something else owns the screen', () => {
        const latch = new GateStepInLatch(zone);
        latch.step(outside, false);
        expect(latch.step(onGate, true)).toBe(false);
        // The dialog closes with the walker still on the gate: nothing pops up.
        expect(latch.step(onGate, false)).toBe(false);
        latch.step(outside, false);
        expect(latch.step(onGate, false)).toBe(true);
    });

    it('ignores a frame with no walker', () => {
        const latch = new GateStepInLatch(zone);
        latch.step(outside, false);
        expect(latch.step(null, false)).toBe(false);
        expect(latch.step(onGate, false)).toBe(true);
    });

    it('catches a walker on any lane of the road, verge to verge', () => {
        // Measured live: a walker on the road's north verge (y 296) walked
        // straight past a 16px ring round the point. Every standable row of
        // the road at the gate's x opens it.
        const road = roadAt(GATE.x);
        expect(road.length).toBeGreaterThanOrEqual(24);
        for (const y of road) {
            const latch = new GateStepInLatch(zone);
            latch.step({ x: GATE.x - 60, y }, false);
            expect(latch.step({ x: GATE.x, y }, false), `y ${y}`).toBe(true);
        }
    });

    it('is reached on foot, and reading the bulletin board beside it does not open it', () => {
        expect(REACH.standable(onGate)).toBe(true);
        // The board's spot on the road in front of it is west of the leave
        // band, so reading the board re-arms the gate rather than opening it.
        const boardSpot = { x: BOARD.x, y: 304 };
        expect(REACH.standable(boardSpot)).toBe(true);
        expect(REACH.promptAt(boardSpot, SQUARE_STATIONS.map(({ key, x, y }) => ({ key, x, y })))).toBe('board');
        const latch = new GateStepInLatch(zone);
        for (let frame = 0; frame < 10; frame++) expect(latch.step(boardSpot, false)).toBe(false);
        expect(latch.step(onGate, false)).toBe(true);
    });
});
