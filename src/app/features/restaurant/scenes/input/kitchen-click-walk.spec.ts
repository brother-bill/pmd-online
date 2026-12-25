import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { BLUEPRINTS } from '../../config/restaurant/blueprints';
import { cellChebyshev, isChefWay } from '../../lib/kitchen/kitchen-grid';
import { chefCell, gridOf, initKitchen, stepKitchen } from '../../lib/kitchen/kitchen-machine';
import type { KitchenState } from '../../lib/kitchen/kitchen-machine';
import type { KitchenDir, KitchenIntent } from '../../lib/kitchen/kitchen-protocol';
import {
    KitchenClickWalk,
    KitchenPointer,
    faceToward,
    kitchenCellAt,
    kitchenClickTarget,
    planKitchenWalk,
} from './kitchen-click-walk';
import type { KitchenClickTarget } from './kitchen-click-walk';
import { KitchenInputMachine } from './kitchen-input';

/**
 * Click (or tap) to walk the chef and use a station (owner 2026-11-26),
 * against the real machine on the Diner (`blueprints/diner.json`, cell
 * (x, y)): with the default menu the crate on (1,1) is apple_red, the boards
 * are (13,1)/(14,1), the sink (22,1).
 *
 * The walk is driven the way the scene drives it: each tick the steering
 * reads where the chef stands and the direction it asks for goes into the
 * machine as an ordinary `mv` (a sprint's with `r: 1`); arriving at a station
 * is a stop with a facing and one press through `KitchenInputMachine`, as E
 * would be. Nothing reaches the machine that a keyboard could not send.
 */

const U = BALANCE.restaurant.cellUnits;
const W = 24;
const at = (x: number, y: number) => y * W + x;

function kitchen(blueprintId = 'diner', menu?: readonly string[]): KitchenState {
    const blueprint = BLUEPRINTS.find(b => b.id === blueprintId)!;
    const s = initKitchen({
        seed: 7,
        blueprintId,
        menu: menu ?? blueprint.defaultMenu,
        chefs: [{ peer: 'me', species: '0025' }],
        countdownSeconds: 0,
    });
    s.schedule = [];
    return s;
}

function stand(s: KitchenState, cell: number, face: KitchenDir = 5, dx = 0, dy = 0): KitchenState {
    const next = structuredClone(s);
    const grid = gridOf(next);
    next.chefs[0].x = (cell % grid.w) * U + U / 2 + dx;
    next.chefs[0].y = Math.floor(cell / grid.w) * U + U / 2 + dy;
    next.chefs[0].face = face;
    next.chefs[0].move = 0;
    return next;
}

/** Half a tick's travel, the scene's slack (`KitchenClickControl.steer`). */
function slack(sprint: boolean): number {
    return Math.floor(Math.floor(BALANCE.restaurant.chefSpeedStraight * (sprint ? BALANCE.restaurant.chefSprintMult : 1)) / 2);
}

interface Walked {
    state: KitchenState;
    ticks: number;
    end: 'arrived' | 'stuck' | 'none';
    face: KitchenDir;
    sent: KitchenIntent[];
}

/**
 * Walk the click to its end, one machine tick per steer. `lag` ticks
 * between a press and the machine applying it, steering off the chef
 * predicted that far ahead (the session's own-chef prediction).
 */
function walk(s0: KitchenState, target: KitchenClickTarget, options: { sprint?: boolean; lag?: number; maxTicks?: number } = {}): Walked {
    const { sprint = false, lag = 0, maxTicks = 400 } = options;
    let s = s0;
    const clicks = new KitchenClickWalk();
    expect(clicks.start(gridOf(s), s.chefs[0], target), 'a plan').not.toBeNull();
    const queue: (KitchenIntent | null)[] = new Array(lag).fill(null);
    const sent: KitchenIntent[] = [];
    let held: KitchenDir = 0;
    let q = 0;
    for (let tick = 0; tick < maxTicks; tick++) {
        // Where the chef will be once what is on the wire lands.
        let predicted = s;
        for (const pending of [...queue]) {
            const d = pending?.kind === 'mv' ? pending.d : held;
            predicted = stepKitchen(predicted, [{ c: 0, q: 0, i: { kind: 'mv', d, x: 0, y: 0, ...(sprint && d !== 0 ? { r: 1 as const } : {}) } }]);
        }
        const step = clicks.steer(predicted.chefs[0], slack(sprint), tick * 50);
        let press: KitchenIntent | null = null;
        let done: Walked['end'] | null = null;
        let face: KitchenDir = 0;
        if (step?.kind === 'walk' && step.dir !== held) {
            press = { kind: 'mv', d: step.dir, x: 0, y: 0, ...(sprint ? { r: 1 as const } : {}) };
            held = step.dir;
        } else if (step && step.kind !== 'walk') {
            face = step.kind === 'arrived' ? step.face : 0;
            press = face !== 0 ? { kind: 'mv', d: 0, x: 0, y: 0, f: face } : { kind: 'mv', d: 0, x: 0, y: 0 };
            held = 0;
            done = step.kind;
        }
        if (press) sent.push(press);
        queue.push(press);
        const landing = queue.shift() ?? null;
        s = stepKitchen(s, landing ? [{ c: 0, q: ++q, i: landing }] : []);
        if (done) {
            // Let the rest of the wire land.
            for (const rest of queue.splice(0)) s = stepKitchen(s, rest ? [{ c: 0, q: ++q, i: rest }] : []);
            return { state: s, ticks: tick + 1, end: done, face, sent };
        }
    }
    return { state: s, ticks: maxTicks, end: 'none', face: 0, sent };
}

describe('kitchenClickTarget', () => {
    const grid = gridOf(kitchen());

    it('a station is itself; a seat is its table; anything else is floor; off the grid is nothing', () => {
        expect(kitchenClickTarget(grid, at(1, 1))).toEqual({ kind: 'station', cell: at(1, 1) });
        expect(kitchenClickTarget(grid, at(5, 5))).toEqual({ kind: 'station', cell: at(5, 5) });
        const table = grid.stations.find(station => station.kind === 'table')!;
        expect(table.seats.length).toBeGreaterThan(0);
        expect(kitchenClickTarget(grid, table.seats[0])).toEqual({ kind: 'station', cell: table.c });
        expect(kitchenClickTarget(grid, at(10, 3))).toEqual({ kind: 'floor', cell: at(10, 3) });
        expect(kitchenClickTarget(grid, at(0, 3))).toEqual({ kind: 'floor', cell: at(0, 3) });
        expect(kitchenClickTarget(grid, -1)).toBeNull();
        expect(kitchenClickTarget(grid, grid.w * grid.h)).toBeNull();
    });

    it('reads a world point in room px as its cell, and off the room as -1', () => {
        expect(kitchenCellAt(grid, 1 * 16 + 3, 1 * 16 + 15, 16)).toBe(at(1, 1));
        expect(kitchenCellAt(grid, -1, 5, 16)).toBe(-1);
        expect(kitchenCellAt(grid, 24 * 16, 5, 16)).toBe(-1);
    });
});

describe('planKitchenWalk', () => {
    const grid = gridOf(kitchen());

    it('walks to the cell straight in front of a station, and stops facing it', () => {
        const plan = planKitchenWalk(grid, at(10, 3), { kind: 'station', cell: at(1, 1) })!;
        expect(plan.goal).toBe(at(1, 2));
        expect(plan.face).toBe(1);
        expect(plan.cells[plan.cells.length - 1]).toBe(at(1, 2));
    });

    it('does not walk at all when the station is already in reach, even from its corner: it only turns', () => {
        expect(planKitchenWalk(grid, at(2, 2), { kind: 'station', cell: at(1, 1) })).toEqual({ cells: [], goal: at(2, 2), face: 8 });
        expect(planKitchenWalk(grid, at(1, 2), { kind: 'station', cell: at(1, 1) })).toEqual({ cells: [], goal: at(1, 2), face: 1 });
    });

    it('a click on a wall or a counter walks to the nearest floor to it', () => {
        const wall = planKitchenWalk(grid, at(10, 3), { kind: 'floor', cell: at(0, 3) })!;
        expect(wall.goal).toBe(at(1, 3));
        expect(wall.face).toBe(0);
    });

    it('never cuts a corner: every diagonal step has both cells beside it walkable', () => {
        for (const blueprint of BLUEPRINTS) {
            const g = gridOf(kitchen(blueprint.id));
            const from = g.chefSpawns[0];
            for (const station of g.stations) {
                const plan = planKitchenWalk(g, from, { kind: 'station', cell: station.c });
                if (!plan) continue;
                let prev = from;
                for (const cell of plan.cells) {
                    expect(isChefWay(g.kinds[cell]), `${blueprint.id}: ${cell} walkable`).toBe(true);
                    const dx = (cell % g.w) - (prev % g.w);
                    const dy = Math.floor(cell / g.w) - Math.floor(prev / g.w);
                    expect(Math.max(Math.abs(dx), Math.abs(dy))).toBe(1);
                    if (dx !== 0 && dy !== 0) {
                        expect(isChefWay(g.kinds[prev + dx]), `${blueprint.id}: corner beside ${prev}→${cell}`).toBe(true);
                        expect(isChefWay(g.kinds[prev + dy * g.w]), `${blueprint.id}: corner beside ${prev}→${cell}`).toBe(true);
                    }
                    prev = cell;
                }
                expect(cellChebyshev(g, plan.goal, station.c)).toBeLessThanOrEqual(BALANCE.restaurant.reachCells);
            }
        }
    });

    it('faces the station it stands beside, eight ways', () => {
        expect(faceToward(grid, at(5, 5), at(5, 4))).toBe(1);
        expect(faceToward(grid, at(5, 5), at(6, 4))).toBe(2);
        expect(faceToward(grid, at(5, 5), at(4, 5))).toBe(7);
        expect(faceToward(grid, at(5, 5), at(5, 5))).toBe(0);
    });
});

describe('KitchenClickWalk on the real machine', () => {
    it('a click on the apple crate walks there, stops facing it, and one press hands over an apple', () => {
        let s = stand(kitchen(), at(10, 3));
        const walked = walk(s, { kind: 'station', cell: at(1, 1) });
        expect(walked.end).toBe('arrived');
        expect(walked.face).toBe(1);
        s = walked.state;
        const chef = s.chefs[0];
        expect(chefCell(gridOf(s), chef)).toBe(at(1, 2));
        expect(chef.face).toBe(1);
        expect(chef.move).toBe(0);
        // Only ordinary moves went out: directions, a stop with its facing.
        expect(walked.sent.every(i => i.kind === 'mv')).toBe(true);

        // The press, as the stations layer's driver sends it (`KitchenPointer.interact`).
        const pointer = new KitchenPointer();
        pointer.interact(at(1, 1));
        const clicked = pointer.take();
        const result = new KitchenInputMachine(0).step(
            { interactKeyPresses: 0, interactPad: false, workKey: false, workPad: false, captured: false, pointerInteract: clicked.interact, aimAt: clicked.aimAt },
            s,
            gridOf(s),
        );
        expect(result.intents).toEqual([{ kind: 'ia', c: at(1, 1) }]);
        s = stepKitchen(s, result.intents.map(i => ({ c: 0, q: 1000, i })));
        expect(s.items[s.chefs[0].held]).toMatchObject({ kind: 'ing', itemId: 'apple_red' });
    });

    it('walks a sprint to the same spot as a walk, in fewer ticks', () => {
        const s = stand(kitchen(), at(20, 3));
        const walked = walk(s, { kind: 'station', cell: at(1, 1) });
        const sprinted = walk(s, { kind: 'station', cell: at(1, 1) }, { sprint: true });
        expect(sprinted.end).toBe('arrived');
        expect(chefCell(gridOf(sprinted.state), sprinted.state.chefs[0])).toBe(at(1, 2));
        expect(sprinted.ticks).toBeLessThan(walked.ticks);
        expect(sprinted.sent.filter(i => i.kind === 'mv' && i.d !== 0).every(i => i.kind === 'mv' && i.r === 1)).toBe(true);
    });

    it('a click on the floor ends on that cell, round the counters', () => {
        // From above the counter row to below it: through the gap at x 10–13.
        const s = stand(kitchen(), at(3, 3));
        const walked = walk(s, { kind: 'floor', cell: at(3, 6) });
        expect(walked.end).toBe('arrived');
        expect(chefCell(gridOf(walked.state), walked.state.chefs[0])).toBe(at(3, 6));
    });

    it('steers off the predicted chef, so a press landing three ticks late still arrives (a guest)', () => {
        const s = stand(kitchen(), at(3, 3));
        for (const sprint of [false, true]) {
            const walked = walk(s, { kind: 'floor', cell: at(20, 6) }, { lag: 3, sprint });
            expect(walked.end, `sprint ${sprint}`).toBe('arrived');
            expect(chefCell(gridOf(walked.state), walked.state.chefs[0]), `sprint ${sprint}`).toBe(at(20, 6));
        }
    });

    it('from each chef spawn, walking and sprinting, reaches every station of every layout and ends in reach of it', () => {
        for (const blueprint of BLUEPRINTS) {
            const base = kitchen(blueprint.id);
            const grid = gridOf(base);
            const s0 = { ...base, customers: [], orders: [] };
            for (const spawn of grid.chefSpawns.slice(0, 2)) {
                for (const station of grid.stations) {
                    if (!planKitchenWalk(grid, spawn, { kind: 'station', cell: station.c })) continue;
                    for (const sprint of [false, true]) {
                        const walked = walk(stand(s0, spawn), { kind: 'station', cell: station.c }, { sprint });
                        const where = `${blueprint.id} ${spawn} → ${station.kind} ${station.c}, sprint ${sprint}`;
                        expect(walked.end, where).toBe('arrived');
                        expect(cellChebyshev(grid, chefCell(grid, walked.state.chefs[0]), station.c), where).toBeLessThanOrEqual(1);
                    }
                }
            }
        }
    });

    it('a second start replaces the walk, and cancel drops it', () => {
        const s = stand(kitchen(), at(10, 3));
        const clicks = new KitchenClickWalk();
        clicks.start(gridOf(s), s.chefs[0], { kind: 'floor', cell: at(3, 3) });
        clicks.start(gridOf(s), s.chefs[0], { kind: 'floor', cell: at(18, 3) });
        expect(clicks.goal).toBe(at(18, 3));
        expect(clicks.steer(s.chefs[0], slack(false), 0)).toEqual({ kind: 'walk', dir: 3 });
        clicks.cancel();
        expect(clicks.active).toBe(false);
        expect(clicks.steer(s.chefs[0], slack(false), 0)).toBeNull();
    });

    it('a prediction that pauses while the machine still moves the chef is not stuck', () => {
        const s = stand(kitchen(), at(10, 3));
        const clicks = new KitchenClickWalk();
        clicks.start(gridOf(s), s.chefs[0], { kind: 'floor', cell: at(3, 3) });
        const held = { x: s.chefs[0].x, y: s.chefs[0].y };
        // The prediction stands still for twice the stuck time; the machine walks on, a step a tick.
        for (let t = 0; t <= 2 * BALANCE.clickWalk.stuckMs; t += 50) {
            const truth = { x: held.x - (t / 50) * BALANCE.restaurant.chefSpeedStraight, y: held.y };
            expect(clicks.steer(held, slack(false), t, truth)?.kind, `at ${t} ms`).toBe('walk');
        }
    });

    it('a walk the machine stops moving (nothing moves for the click walk\'s stuck time) stops', () => {
        const s = stand(kitchen(), at(10, 3));
        const clicks = new KitchenClickWalk();
        clicks.start(gridOf(s), s.chefs[0], { kind: 'floor', cell: at(3, 3) });
        expect(clicks.steer(s.chefs[0], slack(false), 0)?.kind).toBe('walk');
        expect(clicks.steer(s.chefs[0], slack(false), BALANCE.clickWalk.stuckMs + 1)).toEqual({ kind: 'stuck', target: { kind: 'floor', cell: at(3, 3) } });
        expect(clicks.active).toBe(false);
    });
});

/**
 * A slow device: the scene steers once every `frameTicks` machine ticks, and
 * the chef holds the last direction in between. A stop out of reach walks the
 * rest, twice at most, as `KitchenClickControl.settle` does. Ticks until the
 * chef stands in reach of the station, or -1.
 */
function walkOnSlowFrames(s0: KitchenState, cell: number, frameTicks: number, sprint: boolean): number {
    let s = s0;
    let q = 0;
    let ticks = 0;
    const grid = gridOf(s);
    const send = (i: KitchenIntent) => {
        s = stepKitchen(s, [{ c: 0, q: ++q, i }]);
        ticks += 1;
    };
    for (let tries = 0; tries <= 2; tries++) {
        const clicks = new KitchenClickWalk();
        if (!clicks.start(grid, s.chefs[0], { kind: 'station', cell })) return -1;
        for (let frame = 0; frame < 120; frame++) {
            const step = clicks.steer(s.chefs[0], slack(sprint), ticks * 50);
            const d = step?.kind === 'walk' ? step.dir : 0;
            send({ kind: 'mv', d, x: 0, y: 0, ...(sprint && d !== 0 ? { r: 1 as const } : {}) });
            if (step?.kind !== 'walk') break;
            for (let t = 1; t < frameTicks; t++) {
                s = stepKitchen(s, []);
                ticks += 1;
            }
        }
        if (cellChebyshev(grid, chefCell(grid, s.chefs[0]), cell) <= BALANCE.restaurant.reachCells) return ticks;
    }
    return -1;
}

describe('KitchenClickWalk on a slow device', () => {
    // batch 77's browser run, 2026-12-24: a six-cell walk took half a minute,
    // the chef stepping over each corner and turning back for it.
    it.each([2, 3, 4])('one frame every %i ticks still reaches every station, without pacing back and forth', frameTicks => {
        const failed: string[] = [];
        for (const blueprint of BLUEPRINTS) {
            const base = kitchen(blueprint.id);
            const grid = gridOf(base);
            const s0 = { ...base, customers: [], orders: [] };
            for (const spawn of grid.chefSpawns.slice(0, 2)) {
                for (const station of grid.stations) {
                    const plan = planKitchenWalk(grid, spawn, { kind: 'station', cell: station.c });
                    if (!plan) continue;
                    for (const sprint of [false, true]) {
                        const ticks = walkOnSlowFrames(stand(s0, spawn), station.c, frameTicks, sprint);
                        // A cell is two ticks at a walk; the rest is frames and turns.
                        const limit = plan.cells.length * 6 + frameTicks * 12;
                        if (ticks < 0 || ticks > limit) failed.push(`${blueprint.id} ${spawn} → ${station.kind} ${station.c}, sprint ${sprint}: ${ticks} of ${limit}`);
                    }
                }
            }
        }
        expect(failed).toEqual([]);
    });
});

describe('KitchenPointer → KitchenInputMachine (a click presses as a key would)', () => {
    const idle = { interactKeyPresses: 0, interactPad: false, workKey: false, workPad: false, captured: false };

    it('aims the press at the clicked station even when the chef still faces elsewhere (the turn lands a tick later)', () => {
        const s = stand(kitchen(), at(2, 2), 5);
        const pointer = new KitchenPointer();
        pointer.interact(at(1, 1));
        const clicked = pointer.take();
        const result = new KitchenInputMachine(0).step({ ...idle, pointerInteract: clicked.interact, aimAt: clicked.aimAt }, s, gridOf(s));
        expect(result.intents).toEqual([{ kind: 'ia', c: at(1, 1) }]);
        expect(result.target).toBe(at(1, 1));
        // Taken once: the next frame presses nothing.
        expect(pointer.take()).toEqual({ interact: false, workPresses: 0, workHeld: false, aimAt: -1 });
    });

    it('a held press on a board with an apple on it is Work held: wk on while held, off when it goes up (Hold assist)', () => {
        let s = stand(kitchen(), at(13, 2), 5);
        const grid = gridOf(s);
        const id = s.nextId++;
        s.items[id] = { id, kind: 'ing', itemId: 'apple_red', via: [], progress: 0 };
        s.cells[grid.stationAt[at(13, 1)]].holds = [id];
        const input = new KitchenInputMachine(0, 'hold');
        const pointer = new KitchenPointer();
        const frame = () => {
            const clicked = pointer.take();
            return { ...idle, workKey: clicked.workHeld, workPresses: clicked.workPresses, aimAt: clicked.aimAt };
        };
        input.step(idle, s, grid);
        pointer.work(at(13, 1), true);
        let out = input.step(frame(), s, grid);
        expect(out.intents).toEqual([{ kind: 'wk', on: 1, c: at(13, 1) }]);
        s = stepKitchen(s, out.intents.map(i => ({ c: 0, q: 1, i })));
        expect(s.chefs[0].work).toBe(at(13, 1));
        pointer.release();
        out = input.step(frame(), s, grid);
        expect(out.intents).toEqual([{ kind: 'wk', on: 0, c: at(13, 1) }]);
    });

    it('in Alternate, the click grips the knife and each further tap on the board is one stroke', () => {
        let s = stand(kitchen(), at(13, 2), 1);
        const grid = gridOf(s);
        const id = s.nextId++;
        s.items[id] = { id, kind: 'ing', itemId: 'apple_red', via: [], progress: 0 };
        s.cells[grid.stationAt[at(13, 1)]].holds = [id];
        const input = new KitchenInputMachine(0, 'alternate');
        const pointer = new KitchenPointer();
        const tap = () => {
            pointer.work(at(13, 1), false);
            const clicked = pointer.take();
            return input.step({ ...idle, workPresses: clicked.workPresses, aimAt: clicked.aimAt, nowMs: 0 }, s, grid);
        };
        input.step(idle, s, grid);
        const grip = tap();
        expect(grip.intents).toEqual([{ kind: 'wk', on: 2, c: at(13, 1) }]);
        s = stepKitchen(s, grip.intents.map(i => ({ c: 0, q: 1, i })));
        const stroke = tap();
        expect(stroke.intents.map(i => i.kind)).toEqual(['st']);
    });
});
