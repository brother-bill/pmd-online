import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { BALANCE } from '../../../../shared/config/balance.config';
import { gameplayRng, seedGameplayRng, withSeededRng } from '../../../../shared/lib/util/rng';
import { KitchenBot } from './kitchen-bot';
import type { KitchenItem, KitchenSetup, KitchenState } from './kitchen-machine';
import {
    devSpawnBlocked,
    gridOf,
    initKitchen,
    kitchenHash,
    patienceStage,
    starsFor,
    stepKitchen,
    vesselStage,
} from './kitchen-machine';
import { parseKitchenState } from './kitchen-parse';
import type { KitchenDir, KitchenIntent, TickInput } from './kitchen-protocol';
import { chopTicks } from './kitchen-recipes';

/**
 * The machine's contract (doc 45 §3.1, §8.1): determinism first, then the
 * rules of the kitchen at exact ticks.
 *
 * Coordinates below are the Diner's (`blueprints/diner.json`), cell (x, y).
 * With the default menu the crates fill in order: (1,1) apple_red, (2,1)
 * oran_berry, (3,1) sitrus_berry. Pot on (7,1), pan on (8,1), press (10,1),
 * counters (11,1)/(12,1), boards (13,1)/(14,1), sink (22,1), rack (22,2),
 * bin (22,3); tables at (3,7), (7,7), (11,7) and (3,9), (7,9), (11,9).
 */

const R = BALANCE.restaurant;
const W = 24;
const at = (x: number, y: number) => y * W + x;
const U = R.cellUnits;

const MENU = ['apple_slices', 'oran_stew', 'sitrus_sizzle'];

function setup(overrides: Partial<KitchenSetup> = {}): KitchenSetup {
    return {
        seed: 20260923,
        blueprintId: 'diner',
        menu: MENU,
        chefs: [
            { peer: 'aaa', species: 'Pikachu' },
            { peer: 'bbb', species: 'Chikorita' },
        ],
        countdownSeconds: 0,
        ...overrides,
    };
}

/** A service with nobody walking in — the stations on their own. */
function quiet(overrides: Partial<KitchenSetup> = {}): KitchenState {
    const s = initKitchen(setup(overrides));
    s.schedule = [];
    return s;
}

/** Stand chef `c` in the centre of cell (x, y). */
function stand(s: KitchenState, c: number, x: number, y: number): void {
    s.chefs[c].x = x * U + U / 2;
    s.chefs[c].y = y * U + U / 2;
}

let seqs: number[] = [];
function press(c: number, i: KitchenIntent): { c: number; q: number; i: KitchenIntent } {
    seqs[c] = (seqs[c] ?? 0) + 1;
    return { c, q: seqs[c], i };
}
const ia = (c: number, x: number, y: number) => press(c, { kind: 'ia', c: at(x, y) });
const wk = (c: number, x: number, y: number, on: 0 | 1 = 1) => press(c, { kind: 'wk', on, c: at(x, y) });
const mv = (c: number, d: KitchenDir) => press(c, { kind: 'mv', d, x: 0, y: 0 });

function run(s: KitchenState, ticks: number, inputs: TickInput[] = []): KitchenState {
    let out = stepKitchen(s, inputs);
    for (let i = 1; i < ticks; i++) out = stepKitchen(out, []);
    return out;
}

function cellAt(s: KitchenState, x: number, y: number) {
    return s.cells[gridOf(s).stationAt[at(x, y)]];
}

function held(s: KitchenState, c: number): KitchenItem | undefined {
    return s.items[s.chefs[c].held];
}

/** Put a fresh item into a chef's hands, returning its id. */
function give(s: KitchenState, c: number, item: Omit<KitchenItem, 'id'>): number {
    const id = s.nextId++;
    s.items[id] = { id, ...item };
    s.chefs[c].held = id;
    return id;
}

function ing(itemId: string, chopped = false): Omit<KitchenItem, 'id'> {
    return { kind: 'ing', itemId, via: chopped ? ['chop'] : [], progress: 0 };
}

/** Stand chef `c` beside the table group `g` sat at; returns the table's (x, y). */
function atTable(s: KitchenState, c: number, g = 0): [number, number] {
    const cell = gridOf(s).stations[s.customers[g].table].c;
    const x = cell % W;
    const y = Math.floor(cell / W);
    // Diner tables sit in rows 7 and 9; chef floor is above row 7 and below row 9.
    stand(s, c, x, y === 7 ? 6 : 10);
    return [x, y];
}

/** Record a whole bot-played service: every frame's inputs, in order. */
function recordService(overrides: Partial<KitchenSetup>, ticks = Infinity): TickInput[][] {
    let s = initKitchen(setup(overrides));
    const bot = new KitchenBot();
    const frames: TickInput[][] = [];
    while (s.phase !== 'ended' && frames.length < ticks) {
        const inputs = bot.plan(s);
        frames.push(inputs);
        s = stepKitchen(s, inputs);
    }
    return frames;
}

function replay(s: KitchenState, frames: readonly TickInput[][]): KitchenState {
    return frames.reduce((state, frame) => stepKitchen(state, frame), s);
}

const FOUR = [
    { peer: 'aaa', species: 'Pikachu' },
    { peer: 'bbb', species: 'Chikorita' },
    { peer: 'ccc', species: 'Totodile' },
    { peer: 'ddd', species: 'Cyndaquil' },
];

beforeEach(() => {
    seqs = [];
});

describe('kitchen machine — determinism (doc 45 §3.1, §8.1)', () => {
    const frames = recordService({ chefs: FOUR, countdownSeconds: 3 }, 2000);

    it('two reducers fed the same frames agree at every hash point', () => {
        let a = initKitchen(setup({ chefs: FOUR, countdownSeconds: 3 }));
        let b = initKitchen(setup({ chefs: FOUR, countdownSeconds: 3 }));
        let checked = 0;
        frames.forEach((frame, i) => {
            a = stepKitchen(a, frame);
            b = stepKitchen(b, frame);
            if ((i + 1) % R.hashEveryTicks === 0) {
                expect(kitchenHash(b)).toBe(kitchenHash(a));
                checked++;
            }
        });
        expect(checked).toBe(2000 / R.hashEveryTicks);
        expect(b).toEqual(a);
        // The script is a real service, not an idle room.
        expect(a.score.served).toBeGreaterThan(0);
    });

    it('a snapshot resumes exactly — through structuredClone and over the wire (host migration)', () => {
        const base = initKitchen(setup({ chefs: FOUR, countdownSeconds: 3 }));
        const straight = replay(base, frames);
        const half = replay(base, frames.slice(0, 1000));
        const cloned = structuredClone(half);
        const wired = parseKitchenState(JSON.parse(JSON.stringify(half)));
        expect(wired).not.toBeNull();
        const rest = frames.slice(1000);
        expect(replay(half, rest)).toEqual(straight);
        expect(replay(cloned, rest)).toEqual(straight);
        expect(kitchenHash(replay(wired!, rest))).toBe(kitchenHash(straight));
    });

    it('never mutates the state it is given', () => {
        const s = initKitchen(setup());
        const before = JSON.stringify(s);
        stepKitchen(s, [mv(0, 3), ia(1, 1, 1)]);
        expect(JSON.stringify(s)).toBe(before);
    });

    it('holds only integers — no float ever crosses a tick boundary', () => {
        const nonIntegers: string[] = [];
        const walk = (value: unknown, path: string) => {
            if (typeof value === 'number' && !Number.isInteger(value)) nonIntegers.push(path);
            else if (value && typeof value === 'object') {
                for (const [key, inner] of Object.entries(value)) walk(inner, `${path}.${key}`);
            }
        };
        let s = initKitchen(setup({ chefs: FOUR, countdownSeconds: 3 }));
        frames.forEach((frame, i) => {
            s = stepKitchen(s, frame);
            if (i % 50 === 0) walk(s, 'state');
        });
        expect(nonIntegers).toEqual([]);
    });

    it('never touches the global gameplay stream (a parked dungeon run keeps its sequence)', () => {
        const expected = withSeededRng(99, () => [gameplayRng(), gameplayRng()]);
        seedGameplayRng(99);
        replay(initKitchen(setup({ chefs: FOUR })), frames.slice(0, 400));
        expect([gameplayRng(), gameplayRng()]).toEqual(expected);
    });

    it('different seeds make different services', () => {
        const a = initKitchen(setup({ seed: 1 }));
        const b = initKitchen(setup({ seed: 2 }));
        expect(a.schedule).not.toEqual(b.schedule);
        expect(initKitchen(setup({ seed: 1 })).schedule).toEqual(a.schedule);
    });

    it('reads no clock, no Math.random and no trig anywhere in the machine', () => {
        const dir = join(
            (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '',
            'src/app/features/restaurant/lib/kitchen',
        );
        const offenders: string[] = [];
        for (const file of readdirSync(dir)) {
            if (!file.endsWith('.ts') || file.endsWith('.spec.ts') || file === 'kitchen-runner.ts') continue;
            const source = readFileSync(join(dir, file), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
            for (const banned of [
                /Math\.random/, /\bDate\b/, /performance\./, /Math\.(sin|cos|tan|atan2?|pow|sqrt|exp|log|hypot)\b/,
            ]) {
                if (banned.test(source)) offenders.push(`${file}: ${banned}`);
            }
        }
        expect(offenders).toEqual([]);
    });
});

describe('kitchen machine — the clock and the schedule', () => {
    it('counts down, serves, calls last orders and closes an empty room at the configured ticks', () => {
        let s = quiet({ countdownSeconds: 3, serviceSeconds: 60 });
        expect(s.phase).toBe('countdown');
        expect(s.clock).toEqual({ start: 60, lastOrders: 60 + 1200 - 600, end: 60 + 1200 });
        s = run(s, 59);
        expect(s.phase).toBe('countdown');
        s = run(s, 1);
        expect(s.phase).toBe('service');
        s = run(s, 600);
        expect(s.phase).toBe('lastOrders');
        s = run(s, 600);
        expect(s.phase).toBe('ended');
        expect(stepKitchen(s, [])).toBe(s);
    });

    /** One group of one walking in a tick before last orders, nobody else all day. */
    function lateCustomer(overrides: Partial<KitchenSetup> = {}): KitchenState {
        const s = quiet({ serviceSeconds: 60, ...overrides });
        s.schedule = [{ tick: s.clock.lastOrders - 1, size: 1, species: ['Bidoof'], order: ['apple_slices'] }];
        return s;
    }

    it('keeps the doors closed on a customer still waiting at the end: the day closes when they storm off and are gone', () => {
        let s = run(lateCustomer(), 1200);
        expect(s.tick).toBe(s.clock.end);
        expect(s.customers).toHaveLength(1);
        expect(s.phase).toBe('lastOrders');
        while (s.phase !== 'ended') {
            expect(s.tick, 'the cap is never needed while patience runs').toBeLessThan(s.clock.end + R.closingMaxSeconds * R.tickHz);
            s = stepKitchen(s, []);
        }
        expect(s.customers).toEqual([]);
        expect(s.score.lost).toBe(1);
    });

    it('serves a waiting customer after the clock ran out: they eat, pay and leave, and then the day closes', () => {
        let s = lateCustomer();
        while (s.tick < s.clock.end) s = stepKitchen(s, []);
        expect(s.customers[0].phase).toBe('waiting');
        const [tx, ty] = atTable(s, 0);
        s = stepKitchen(s, [ia(0, tx, ty)]);
        expect(s.customers[0].phase).toBe('ordered');
        give(s, 0, { kind: 'plate', contents: [], progress: 0 });
        const food = s.nextId++;
        s.items[food] = { id: food, ...ing('apple_red', true) };
        s.items[s.chefs[0].held].contents = [food];
        s = stepKitchen(s, [ia(0, tx, ty)]);
        expect(s.customers[0].phase).toBe('eating');
        expect(s.score.served).toBe(1);
        const eating = s.tick;
        while (s.phase !== 'ended') s = stepKitchen(s, []);
        expect(s.tick).toBeGreaterThan(eating + R.eatSeconds * R.tickHz - 1);
        expect(s.score).toMatchObject({ served: 1, lost: 0 });
        expect(s.score.takings).toBeGreaterThan(0);
    });

    it('relaxed patience: the closing cap sends a never-leaving customer out by end + closingMaxSeconds', () => {
        let s = run(lateCustomer({ assists: { patience: 3, speed: 0, burn: 0 } }), 1200);
        const cap = s.clock.end + R.closingMaxSeconds * R.tickHz;
        while (s.tick < cap - 1) s = stepKitchen(s, []);
        expect(s.phase).toBe('lastOrders');
        expect(s.customers[0].phase).toBe('waiting');
        s = stepKitchen(s, []);
        expect(s.customers[0]).toMatchObject({ phase: 'leaving', angry: true });
        expect(s.score.lost).toBe(1);
        while (s.phase !== 'ended') {
            expect(s.tick, 'a walk to the door, no longer').toBeLessThan(cap + 20 * R.tickHz);
            s = stepKitchen(s, []);
        }
        expect(s.customers).toEqual([]);
    });

    it('builds the arrival curve from the seed: nobody after last orders, more with more chefs', () => {
        const solo = initKitchen(setup({ chefs: [FOUR[0]] }));
        const four = initKitchen(setup({ chefs: FOUR }));
        for (const s of [solo, four]) {
            expect(s.schedule.length).toBeGreaterThan(0);
            expect(s.schedule.every(a => a.tick >= s.clock.start && a.tick < s.clock.lastOrders)).toBe(true);
            expect(s.schedule.every(a => a.order.every(d => MENU.includes(d)))).toBe(true);
            expect(s.schedule.every(a => a.size === a.species.length && a.size <= 2)).toBe(true);
        }
        expect(four.schedule.length).toBeGreaterThan(solo.schedule.length);
        const species = new Set(four.schedule.flatMap(a => a.species));
        expect(species.size).toBeLessThanOrEqual(R.maxSpeciesPerService);
    });

    it('does nothing during the countdown', () => {
        const s = initKitchen(setup({ countdownSeconds: 3 }));
        stand(s, 0, 2, 2);
        const next = stepKitchen(s, [mv(0, 3), ia(0, 1, 1)]);
        expect(next.chefs[0].x).toBe(s.chefs[0].x);
        expect(next.chefs[0].held).toBe(-1);
    });
});

describe('kitchen machine — movement', () => {
    it('moves 128 units a tick straight and 90 per axis diagonally (the lobby walk, ≈ 10 cells/s)', () => {
        const s = quiet();
        stand(s, 0, 4, 3);
        const x0 = s.chefs[0].x;
        const y0 = s.chefs[0].y;
        const right = stepKitchen(s, [mv(0, 3)]);
        expect(right.chefs[0].x - x0).toBe(R.chefSpeedStraight);
        const diag = stepKitchen(s, [mv(0, 4)]);
        expect(R.chefSpeedStraight).toBe(128);
        expect([diag.chefs[0].x - x0, diag.chefs[0].y - y0]).toEqual([90, 90]);
        expect(diag.chefs[0].face).toBe(4);
    });

    it('a move with a facing (`mv.f`) walks `d` and faces `f`; a stop keeps the facing', () => {
        const s = quiet();
        stand(s, 0, 4, 3);
        const x0 = s.chefs[0].x;
        const y0 = s.chefs[0].y;
        const walking = stepKitchen(s, [press(0, { kind: 'mv', d: 3, x: 0, y: 0, f: 4 })]);
        expect([walking.chefs[0].x - x0, walking.chefs[0].y - y0]).toEqual([R.chefSpeedStraight, 0]);
        expect(walking.chefs[0].face).toBe(4);
        const stopped = stepKitchen(walking, [mv(0, 0)]);
        expect(stopped.chefs[0].face).toBe(4);
        // A stop with a facing (the turn it superseded in the same tick) turns the chef as it stops.
        const turned = stepKitchen(walking, [press(0, { kind: 'mv', d: 0, x: 0, y: 0, f: 3 })]);
        expect([turned.chefs[0].move, turned.chefs[0].face]).toEqual([0, 3]);
        // Without `f`, the chef faces the way they walk.
        expect(stepKitchen(stopped, [mv(0, 3)]).chefs[0].face).toBe(3);
    });

    it('Running Shoes apply the run upgrade once: 25% faster, in integer units', () => {
        const s = quiet({ appliances: ['running_shoes'] });
        stand(s, 0, 4, 3);
        const x0 = s.chefs[0].x;
        const y0 = s.chefs[0].y;
        const right = stepKitchen(s, [mv(0, 3)]);
        const diag = stepKitchen(s, [mv(0, 4)]);
        expect(R.upgrades.running_shoes.speedMult).toBe(1.25);
        expect(right.chefs[0].x - x0).toBe(Math.floor(R.chefSpeedStraight * R.upgrades.running_shoes.speedMult));
        expect([diag.chefs[0].x - x0, diag.chefs[0].y - y0]).toEqual([
            Math.floor(R.chefSpeedDiagonal * R.upgrades.running_shoes.speedMult),
            Math.floor(R.chefSpeedDiagonal * R.upgrades.running_shoes.speedMult),
        ]);
    });

    it('a sprint (`mv.r`) walks at the walker\'s own ratio, 1.5×, straight and diagonal, with Running Shoes too', () => {
        expect(R.chefSprintMult).toBe(BALANCE.walkerRunPxPerSecond / BALANCE.walkerWalkPxPerSecond);
        expect(R.chefSprintMult).toBe(1.5);
        for (const appliances of [[], ['running_shoes']]) {
            const s = quiet({ appliances });
            stand(s, 0, 4, 3);
            const x0 = s.chefs[0].x;
            const y0 = s.chefs[0].y;
            const walk = stepKitchen(s, [mv(0, 3)]).chefs[0].x - x0;
            const right = stepKitchen(s, [press(0, { kind: 'mv', d: 3, x: 0, y: 0, r: 1 })]);
            expect(right.chefs[0].run).toBe(1);
            expect(right.chefs[0].x - x0, appliances.join()).toBe(Math.floor(walk * R.chefSprintMult));
            const diagWalk = stepKitchen(s, [mv(0, 4)]).chefs[0].x - x0;
            const diag = stepKitchen(s, [press(0, { kind: 'mv', d: 4, x: 0, y: 0, r: 1 })]);
            expect([diag.chefs[0].x - x0, diag.chefs[0].y - y0], appliances.join()).toEqual([
                Math.floor(diagWalk * R.chefSprintMult),
                Math.floor(diagWalk * R.chefSprintMult),
            ]);
        }
    });

    it('a stop ends a sprint, and so does a walk without `r`; a service nobody sprints in never carries the field', () => {
        const s = quiet();
        stand(s, 0, 4, 3);
        const sprinting = stepKitchen(s, [press(0, { kind: 'mv', d: 3, x: 0, y: 0, r: 1 })]);
        expect(sprinting.chefs[0].run).toBe(1);
        const walking = stepKitchen(sprinting, [mv(0, 3)]);
        expect('run' in walking.chefs[0]).toBe(false);
        expect(walking.chefs[0].x - sprinting.chefs[0].x).toBe(R.chefSpeedStraight);
        const again = stepKitchen(walking, [press(0, { kind: 'mv', d: 3, x: 0, y: 0, r: 1 })]);
        expect('run' in stepKitchen(again, [mv(0, 0)]).chefs[0]).toBe(false);
        // Never a key at all on a plain walk: the hash of such a state is the one it always had.
        expect('run' in run(s, 4, [mv(0, 3)]).chefs[0]).toBe(false);
    });

    it('a sprint is two half-steps: it still slips onto a gap\'s lane and stops flush at a counter, from any offset', () => {
        for (const appliances of [[], ['running_shoes']]) {
            const s = quiet({ appliances });
            stand(s, 0, 5, 6);
            s.chefs[0].x += 100;
            const down = run(s, 12, [press(0, { kind: 'mv', d: 5, x: 0, y: 0, r: 1 })]);
            // Through the gap: in its lane (a half-step's slip may leave it a few units off centre).
            expect(Math.abs(down.chefs[0].x - (5 * U + U / 2)), appliances.join()).toBeLessThanOrEqual(U / 2 - R.chefHalfBody);
            expect(down.chefs[0].y, appliances.join()).toBe(11 * U - R.chefHalfBody);
        }
        const top = Math.floor(Math.floor(R.chefSpeedStraight * R.upgrades.running_shoes.speedMult) * R.chefSprintMult);
        for (let off = 0; off < top; off += 7) {
            const s = quiet({ appliances: ['running_shoes'] });
            stand(s, 0, 11, 3);
            s.chefs[0].y += off;
            const up = run(s, 12, [press(0, { kind: 'mv', d: 1, x: 0, y: 0, r: 1 })]);
            expect(up.chefs[0].y).toBe(2 * U + R.chefHalfBody);
        }
    });

    it('a diagonal sprint along a wall still drops into a one-cell gap (every half-step is inside its window)', () => {
        // Down-right along the counter row's top edge from (2,4): the gap at
        // x 10–13 is under the chef on some tick, as it is for a walk.
        for (const appliances of [[], ['running_shoes']]) {
            for (let off = 0; off < 160; off += 9) {
                const s = quiet({ appliances });
                stand(s, 0, 2, 4);
                s.chefs[0].x += off;
                const through = run(s, 40, [press(0, { kind: 'mv', d: 4, x: 0, y: 0, r: 1 })]);
                expect(through.chefs[0].y, `${appliances.join()} +${off}`).toBeGreaterThan(5 * U);
            }
        }
    });

    it('stops flush against a wall, and slides along it on a diagonal', () => {
        const s = quiet();
        stand(s, 0, 1, 3);
        const left = run(s, 10, [mv(0, 7)]);
        expect(left.chefs[0].x).toBe(U + R.chefHalfBody);
        const slide = run(s, 4, [mv(0, 6)]);
        expect(slide.chefs[0].x).toBe(U + R.chefHalfBody);
        expect(slide.chefs[0].y).toBeGreaterThan(s.chefs[0].y);
    });

    it('never steps through a counter at the Running Shoes top speed, from any offset: it stops flush', () => {
        // The counter (11,1) sits over chef floor at (11,2); walk up into it
        // from every sub-cell offset a tick of travel can leave a chef on.
        const topSpeed = Math.floor(R.chefSpeedStraight * R.upgrades.running_shoes.speedMult);
        for (let off = 0; off < topSpeed; off++) {
            const s = quiet({ appliances: ['running_shoes'] });
            stand(s, 0, 11, 3);
            s.chefs[0].y += off;
            const up = run(s, 12, [mv(0, 1)]);
            expect(up.chefs[0].y).toBe(2 * U + R.chefHalfBody);
        }
    });

    it('keeps moving until told to stop — mv is state, not a step', () => {
        const s = quiet();
        stand(s, 0, 4, 3);
        const moving = run(s, 3, [mv(0, 3)]);
        expect(moving.chefs[0].x).toBe(s.chefs[0].x + 3 * R.chefSpeedStraight);
        const stopped = run(moving, 3, [mv(0, 0)]);
        expect(stopped.chefs[0].x).toBe(moving.chefs[0].x);
    });

    it('lets chefs pass through each other', () => {
        const s = quiet();
        stand(s, 0, 4, 3);
        stand(s, 1, 5, 3);
        const next = run(s, 10, [mv(0, 3)]);
        expect(next.chefs[0].x).toBeGreaterThan(s.chefs[1].x);
    });

    it('walks straight across the customers\' aisle and on to the far side (playtest 2026-09-27)', () => {
        // (5,7) and (5,9) are the floor between two table groups, (5,8) the
        // aisle: down from (5,6) used to stop flush on the aisle's edge.
        const s = quiet();
        stand(s, 0, 5, 6);
        const down = run(s, 12, [mv(0, 5)]);
        expect(down.chefs[0].y).toBe(11 * U - R.chefHalfBody);
        // Still no standing on a seat: along row 7 from the gap, it stops flush.
        const along = quiet();
        stand(along, 0, 5, 7);
        expect(run(along, 4, [mv(0, 3)]).chefs[0].x).toBe(6 * U - R.chefHalfBody);
        // And the doorway (23,8) is walkable, but the street past it is not.
        const out = quiet();
        stand(out, 0, 21, 8);
        expect(run(out, 8, [mv(0, 3)]).chefs[0].x).toBe(W * U - R.chefHalfBody);
    });

    it('slips a straight press that snags a gap onto the lane it is lined up with', () => {
        // 100 units right of the (5,6)→(5,7) gap's centre: the body overhangs
        // the seat at (6,7). Top speed would step clean over the 129-unit
        // window, so the machine eases the chef onto the lane instead.
        for (const appliances of [[], ['running_shoes']]) {
            const s = quiet({ appliances });
            stand(s, 0, 5, 6);
            s.chefs[0].x += 100;
            const down = run(s, 12, [mv(0, 5)]);
            expect(down.chefs[0].x, appliances.join()).toBe(5 * U + U / 2);
            expect(down.chefs[0].y, appliances.join()).toBe(11 * U - R.chefHalfBody);
        }
        // Lined up with a SEAT (its centre in column 6), nothing slips: it waits flush.
        const seat = quiet();
        stand(seat, 0, 6, 6);
        const blocked = run(seat, 6, [mv(0, 5)]);
        expect(blocked.chefs[0].x).toBe(6 * U + U / 2);
        expect(blocked.chefs[0].y).toBe(7 * U - R.chefHalfBody);
    });
});

describe('kitchen machine — stations at exact ticks (§2.2)', () => {
    it('chops at the board: 30 ticks an apple, and progress survives walking away', () => {
        // Progress is in quarter-ticks since R13 (§16.2): a hold adds 4 a tick, 6 strokes' worth = 120.
        expect(chopTicks('apple_red', [])).toBe(30);
        expect(chopTicks('grass_gummi', [])).toBe(20);
        expect(chopTicks('big_apple', [])).toBe(50);
        expect(chopTicks('apple_red', ['kecleon_knife'])).toBe(21);

        let s = quiet();
        stand(s, 0, 13, 2);
        give(s, 0, ing('apple_red'));
        s = stepKitchen(s, [ia(0, 13, 1), wk(0, 13, 1)]);
        expect(s.chefs[0].work).toBe(at(13, 1));
        s = run(s, 9);
        const onBoard = s.items[cellAt(s, 13, 1).holds[0]];
        expect(onBoard.progress).toBe(40);
        // Walk away: work stops, progress stays.
        s = run(s, 1, [mv(0, 5)]);
        expect(s.chefs[0].work).toBe(-1);
        s = stepKitchen(s, [mv(0, 1)]);
        s = stepKitchen(s, [mv(0, 0)]);
        stand(s, 0, 13, 2);
        expect(s.items[onBoard.id].progress).toBe(40);
        s = stepKitchen(s, [wk(0, 13, 1)]);
        s = run(s, 18);
        expect(s.items[onBoard.id].via).toEqual([]);
        s = run(s, 1);
        expect(s.items[onBoard.id].via).toEqual(['chop']);
        expect(s.chefs[0].work).toBe(-1);
    });

    it('two chefs cannot work one board', () => {
        let s = quiet();
        stand(s, 0, 13, 2);
        stand(s, 1, 14, 2);
        give(s, 0, ing('apple_red'));
        s = stepKitchen(s, [ia(0, 13, 1), wk(0, 13, 1), wk(1, 13, 1)]);
        expect(s.chefs[0].work).toBe(at(13, 1));
        expect(s.chefs[1].work).toBe(-1);
    });

    // The done windows are R13's (§16.2): a pot's is 10 s, warning for its last 40%.
    it('boils a pot: done at N, warning at N + 120, burnt at N + 200', () => {
        let s = quiet();
        stand(s, 0, 7, 2);
        give(s, 0, ing('oran_berry'));
        s = stepKitchen(s, [ia(0, 7, 1)]);
        const pot = s.items[cellAt(s, 7, 1).holds[0]];
        expect(pot.kind).toBe('pot');
        expect(pot.progress).toBe(1);
        const N = R.boilSeconds * R.tickHz; // one ingredient: 240
        s = run(s, N - 2);
        expect(vesselStage(s, s.items[pot.id])).toBe('cooking');
        s = run(s, 1);
        expect(s.items[pot.id].progress).toBe(N);
        expect(vesselStage(s, s.items[pot.id])).toBe('done');
        s = run(s, 119);
        expect(vesselStage(s, s.items[pot.id])).toBe('done');
        s = run(s, 1);
        expect(vesselStage(s, s.items[pot.id])).toBe('warning');
        s = run(s, 79);
        expect(s.items[pot.id].burnt).toBe(false);
        s = run(s, 1);
        expect(s.items[pot.id].burnt).toBe(true);
        expect(s.score.burnt).toBe(1);
        // Only the bin fixes a burnt pot.
        s = stepKitchen(s, [ia(0, 7, 1)]);
        expect(held(s, 0)?.kind).toBe('pot');
        stand(s, 0, 21, 3);
        s = stepKitchen(s, [ia(0, 22, 3)]);
        expect(held(s, 0)).toMatchObject({ kind: 'pot', burnt: false, contents: [], progress: 0 });
    });

    it('fries a pan faster and burns it sooner: done at N, warning N + 84, burnt N + 140', () => {
        let s = quiet();
        stand(s, 0, 8, 2);
        give(s, 0, ing('sitrus_berry', true));
        s = stepKitchen(s, [ia(0, 8, 1)]);
        const pan = s.items[cellAt(s, 8, 1).holds[0]];
        const N = R.frySeconds * R.tickHz;
        s = run(s, N - 1);
        expect(vesselStage(s, s.items[pan.id])).toBe('done');
        s = run(s, 83);
        expect(vesselStage(s, s.items[pan.id])).toBe('done');
        s = run(s, 1);
        expect(vesselStage(s, s.items[pan.id])).toBe('warning');
        s = run(s, 55);
        expect(s.items[pan.id].burnt).toBe(false);
        s = run(s, 1);
        expect(s.items[pan.id].burnt).toBe(true);
    });

    it('the burn-grace assist doubles the offsets, and off never burns', () => {
        let doubled = quiet({ assists: { patience: 0, speed: 0, burn: 1 } });
        let off = quiet({ assists: { patience: 0, speed: 0, burn: 2 } });
        for (const s of [doubled, off]) {
            stand(s, 0, 8, 2);
            give(s, 0, ing('sitrus_berry', true));
        }
        doubled = run(doubled, 120 + 279, [ia(0, 8, 1)]);
        off = run(off, 5000, [ia(0, 8, 1)]);
        const pan = (s: KitchenState) => s.items[cellAt(s, 8, 1).holds[0]];
        expect(pan(doubled).burnt).toBe(false);
        expect(pan(stepKitchen(doubled, [])).burnt).toBe(true);
        expect(pan(off).burnt).toBe(false);
    });

    it('a cold ingredient winds a finished pot back instead of being refused', () => {
        let s = quiet();
        stand(s, 0, 7, 2);
        give(s, 0, ing('oran_berry'));
        s = run(s, 300, [ia(0, 7, 1)]);
        const pot = cellAt(s, 7, 1).holds[0];
        expect(s.items[pot].progress).toBe(300);
        give(s, 0, ing('oran_berry'));
        s = stepKitchen(s, [ia(0, 7, 1)]);
        // Two ingredients: done at 280; never less than the last 2 s to go.
        expect(s.items[pot].progress).toBe(280 - 40 + 1);
        expect(vesselStage(s, s.items[pot])).toBe('cooking');
    });

    it('washes at the sink: 40 ticks a plate, onto the drying rack', () => {
        let s = quiet();
        stand(s, 0, 21, 2);
        give(s, 0, { kind: 'dirty', count: 2, progress: 0 });
        const plates = cellAt(s, 22, 2).count;
        s = stepKitchen(s, [ia(0, 22, 1), wk(0, 22, 1)]);
        expect(cellAt(s, 22, 1).count).toBe(2);
        s = run(s, 39);
        expect(cellAt(s, 22, 1).count).toBe(1);
        expect(cellAt(s, 22, 2).count).toBe(plates + 1);
        s = run(s, 40);
        expect(cellAt(s, 22, 1).count).toBe(0);
        expect(cellAt(s, 22, 2).count).toBe(plates + 2);
        expect(s.chefs[0].work).toBe(-1);
    });

    it('Chansey washes on her own clock', () => {
        let s = quiet({ appliances: ['chansey_dishwasher'] });
        cellAt(s, 22, 1).count = 2;
        s = run(s, R.upgrades.chansey_dishwasher.washSeconds * R.tickHz * 2);
        expect(cellAt(s, 22, 1).count).toBe(0);
    });

    it('presses juice in 100 ticks into a bottle, no plate', () => {
        let s = quiet({ menu: ['dream_juice', 'apple_slices'] });
        stand(s, 0, 10, 2);
        for (const item of ['pecha_berry', 'oran_berry', 'nectar']) {
            give(s, 0, ing(item));
            s = stepKitchen(s, [ia(0, 10, 1)]);
            expect(s.chefs[0].held).toBe(-1);
        }
        s = run(s, 98);
        s = stepKitchen(s, [ia(0, 10, 1)]);
        expect(s.chefs[0].held).toBe(-1);
        s = stepKitchen(s, [ia(0, 10, 1)]);
        expect(held(s, 0)).toMatchObject({ kind: 'bottle', vessel: 'press' });
    });

    it('starts a layout with the plates and vessels its blueprint says', () => {
        const s = quiet();
        expect(cellAt(s, 22, 2).count).toBe(R.startPlates);
        expect(s.items[cellAt(s, 7, 1).holds[0]].kind).toBe('pot');
        expect(s.items[cellAt(s, 8, 1).holds[0]].kind).toBe('pan');
        // The stove slot is a counter without the appliance, and holds nothing.
        expect(cellAt(s, 9, 1).holds).toEqual([]);
        const upgraded = quiet({ appliances: ['second_stove', 'plate_rack_plus'] });
        expect(upgraded.items[cellAt(upgraded, 9, 1).holds[0]].kind).toBe('pot');
        expect(cellAt(upgraded, 22, 2).count).toBe(R.startPlates + 2);
    });
});

describe('kitchen machine — carrying and combining (§2.3)', () => {
    it('takes from a crate only with empty hands', () => {
        let s = quiet();
        stand(s, 0, 1, 2);
        s = stepKitchen(s, [ia(0, 1, 1)]);
        expect(held(s, 0)).toMatchObject({ kind: 'ing', itemId: 'apple_red', via: [] });
        s = stepKitchen(s, [ia(0, 2, 1)]);
        expect(held(s, 0)?.itemId).toBe('apple_red');
        expect(s.chefs[0].bonk).toBe(1);
    });

    it('plates a chopped apple either way round, and serves a pot onto a plate both directions', () => {
        let s = quiet();
        stand(s, 0, 11, 2);
        give(s, 0, { kind: 'plate', contents: [], progress: 0 });
        s = stepKitchen(s, [ia(0, 11, 1)]);
        give(s, 0, ing('apple_red', true));
        s = stepKitchen(s, [ia(0, 11, 1)]);
        const plate = s.items[cellAt(s, 11, 1).holds[0]];
        expect(plate.contents).toHaveLength(1);

        // Plate in hand, finished pan on the stove.
        let t = quiet();
        stand(t, 0, 8, 2);
        give(t, 0, ing('sitrus_berry', true));
        t = run(t, 120, [ia(0, 8, 1)]);
        give(t, 0, { kind: 'plate', contents: [], progress: 0 });
        t = stepKitchen(t, [ia(0, 8, 1)]);
        expect(held(t, 0)?.contents).toHaveLength(1);
        expect(t.items[held(t, 0)!.contents![0]]).toMatchObject({ kind: 'mix', vessel: 'pan' });
        expect(t.items[cellAt(t, 8, 1).holds[0]].contents).toEqual([]);

        // Pan in hand, plate on the counter.
        let u = quiet();
        stand(u, 0, 8, 2);
        give(u, 0, ing('sitrus_berry', true));
        u = run(u, 120, [ia(0, 8, 1)]);
        u = stepKitchen(u, [ia(0, 8, 1)]);
        expect(held(u, 0)?.kind).toBe('pan');
        stand(u, 0, 11, 2);
        cellAt(u, 11, 1).holds = [u.nextId];
        u.items[u.nextId] = { id: u.nextId, kind: 'plate', contents: [], progress: 0 };
        u.nextId++;
        u = stepKitchen(u, [ia(0, 11, 1)]);
        expect(held(u, 0)).toMatchObject({ kind: 'pan', contents: [] });
        expect(u.items[cellAt(u, 11, 1).holds[0]].contents).toHaveLength(1);
    });

    it('refuses a combination no dish on this menu contains (the menu prefix)', () => {
        let s = quiet();
        stand(s, 0, 11, 2);
        give(s, 0, { kind: 'plate', contents: [], progress: 0 });
        s = stepKitchen(s, [ia(0, 11, 1)]);
        // A RAW apple is on no plated dish here (Apple Slices wants it chopped).
        give(s, 0, ing('apple_red'));
        s = stepKitchen(s, [ia(0, 11, 1)]);
        expect(held(s, 0)?.itemId).toBe('apple_red');
        expect(s.chefs[0].bonk).toBe(1);
        // Raw sitrus is not in any pot; chopped apple is (Oran Stew).
        stand(s, 0, 7, 2);
        give(s, 0, ing('sitrus_berry'));
        s = stepKitchen(s, [ia(0, 7, 1)]);
        expect(s.chefs[0].bonk).toBe(2);
        give(s, 0, ing('apple_red', true));
        s = stepKitchen(s, [ia(0, 7, 1)]);
        expect(s.chefs[0].held).toBe(-1);
        // An oran berry is never chopped on this menu: the board will not start.
        stand(s, 0, 13, 2);
        give(s, 0, ing('oran_berry'));
        s = stepKitchen(s, [ia(0, 13, 1), wk(0, 13, 1)]);
        expect(s.chefs[0].work).toBe(-1);
    });

    it('bins contents but keeps the vessel or plate, and never bins dirty plates', () => {
        let s = quiet();
        stand(s, 0, 21, 3);
        const plate = give(s, 0, { kind: 'plate', contents: [], progress: 0 });
        const apple = s.nextId++;
        s.items[apple] = { id: apple, ...ing('apple_red', true) };
        s.items[plate].contents = [apple];
        s = stepKitchen(s, [ia(0, 22, 3)]);
        expect(held(s, 0)).toMatchObject({ kind: 'plate', contents: [] });
        expect(s.items[apple]).toBeUndefined();
        give(s, 0, { kind: 'dirty', count: 1, progress: 0 });
        s = stepKitchen(s, [ia(0, 22, 3)]);
        expect(held(s, 0)?.kind).toBe('dirty');
    });

    it('contested grab: the first input in the frame wins, the second bonks — on every reducer', () => {
        const base = quiet();
        stand(base, 0, 11, 2);
        stand(base, 1, 12, 2);
        const apple = base.nextId++;
        base.items[apple] = { id: apple, ...ing('apple_red', true) };
        cellAt(base, 12, 1).holds = [apple];
        const frame = [ia(0, 12, 1), ia(1, 12, 1)];
        const a = stepKitchen(base, frame);
        const b = stepKitchen(structuredClone(base), frame);
        for (const s of [a, b]) {
            expect(s.chefs[0].held).toBe(apple);
            expect(s.chefs[1].held).toBe(-1);
            expect(s.chefs[1].bonk).toBe(1);
        }
        expect(kitchenHash(a)).toBe(kitchenHash(b));
        // Reverse the frame and the verdict reverses.
        const flipped = stepKitchen(base, [frame[1], frame[0]]);
        expect(flipped.chefs[1].held).toBe(apple);
        expect(flipped.chefs[0].bonk).toBe(1);
    });

    it('refuses an interact two cells away (reach is Chebyshev 1 from the authoritative position)', () => {
        let s = quiet();
        stand(s, 0, 11, 3);
        s = stepKitchen(s, [ia(0, 11, 1)]);
        expect(s.chefs[0].bonk).toBe(1);
        stand(s, 0, 2, 2);
        s = stepKitchen(s, [ia(0, 1, 1)]);
        expect(held(s, 0)?.kind).toBe('ing');
    });

    it('applies a resent intent once — the reducer skips a seq at or below the watermark', () => {
        let s = quiet();
        stand(s, 0, 1, 2);
        const once = ia(0, 1, 1);
        s = stepKitchen(s, [once]);
        expect(s.seen[0]).toBe(once.q);
        const apple = s.chefs[0].held;
        stand(s, 0, 21, 3);
        s = stepKitchen(s, [{ ...once, i: { kind: 'ia', c: at(22, 3) } }]);
        expect(s.chefs[0].held).toBe(apple);
    });
});

describe('kitchen machine — customers (§1.3, §2.6)', () => {
    /** One solo customer ordering Apple Slices at tick 1, every table but (3,7) dirty. */
    function oneCustomer(): KitchenState {
        const s = quiet();
        s.schedule = [{ tick: 1, size: 1, species: ['Bidoof'], order: ['apple_slices'] }];
        return s;
    }

    it('shares the aisle: chefs standing in it hold no customer up, so every walk is unchanged', () => {
        const trace = (chefsInAisle: boolean) => {
            let s = oneCustomer();
            // The queue head's own cell, and mid-aisle on the way to a table.
            if (chefsInAisle) {
                stand(s, 0, 22, 8);
                stand(s, 1, 8, 8);
            }
            const steps: string[] = [];
            for (let t = 0; t < 400; t++) {
                s = stepKitchen(s, []);
                steps.push(s.customers.map(g => `${g.phase}:${g.members.map(m => `${m.x},${m.y}`).join('|')}`).join(';'));
            }
            return { steps, s };
        };
        const clear = trace(false);
        const shared = trace(true);
        expect(shared.steps).toEqual(clear.steps);
        expect(shared.s.customers[0].phase).not.toBe('queue');
    });

    it('walks the whole order lifecycle: queue → seat → wave → order → serve → eat → pay → bus → free', () => {
        let s = oneCustomer();
        const grid = gridOf(s);
        for (const t of grid.tables) s.cells[t].count = 1;
        s = stepKitchen(s, []);
        expect(s.customers[0].phase).toBe('queue');
        expect(s.customers[0].patienceMax).toBe(R.patience.queue * R.tickHz);

        // Bus the table at (3,7): the queue head takes it next tick.
        const t37 = grid.stationAt[at(3, 7)];
        stand(s, 0, 3, 6);
        s = stepKitchen(s, [ia(0, 3, 7)]);
        expect(held(s, 0)).toMatchObject({ kind: 'dirty', count: 1 });
        expect(s.customers[0]).toMatchObject({ phase: 'walking', table: t37 });

        while (s.customers[0].phase === 'walking') s = stepKitchen(s, []);
        expect(s.customers[0].phase).toBe('waiting');
        expect(s.customers[0].members[0].seat).toBeGreaterThanOrEqual(0);
        expect(s.customers[0].patienceMax).toBe(R.patience.order * R.tickHz);

        s.chefs[0].held = -1;
        s = stepKitchen(s, [ia(0, 3, 7)]);
        expect(s.customers[0].phase).toBe('ordered');
        expect(s.orders).toMatchObject([{ dish: 'apple_slices', table: t37, served: false }]);
        expect(s.customers[0].patienceMax).toBe(R.patience.food * R.tickHz);

        s = run(s, 600);
        const plate = give(s, 0, { kind: 'plate', contents: [], progress: 0 });
        const apple = s.nextId++;
        s.items[apple] = { id: apple, ...ing('apple_red', true) };
        s.items[plate].contents = [apple];
        const left = s.customers[0].patience / s.customers[0].patienceMax;
        s = stepKitchen(s, [ia(0, 3, 7)]);
        expect(s.customers[0].phase).toBe('eating');
        expect(s.orders[0]).toMatchObject({ served: true, pay: 20, tip: Math.round(20 * 0.5 * left) });
        expect(s.score).toMatchObject({ served: 1, takings: 20 + s.orders[0].tip, combo: 11 });
        expect(s.score.perDish).toEqual({ apple_slices: 1 });

        s = run(s, R.eatSeconds * R.tickHz - 2);
        expect(s.customers[0].phase).toBe('eating');
        s = stepKitchen(s, []);
        expect(s.customers[0].phase).toBe('leaving');
        expect(s.cells[t37]).toMatchObject({ holds: [], count: 1 });
        expect(s.items[plate]).toBeUndefined();

        s = stepKitchen(s, [ia(0, 3, 7)]);
        expect(held(s, 0)).toMatchObject({ kind: 'dirty', count: 1 });
        expect(s.cells[t37].count).toBe(0);

        while (s.customers.length > 0) s = stepKitchen(s, []);
        expect(s.orders).toEqual([]);
        expect(s.score.lost).toBe(0);
    });

    it('storms off when patience runs out: no pay, and the combo breaks', () => {
        let s = oneCustomer();
        s.score.combo = 13;
        while (s.customers.length === 0 || s.customers[0].phase !== 'waiting') s = stepKitchen(s, []);
        const [tx, ty] = atTable(s, 0);
        s = stepKitchen(s, [ia(0, tx, ty)]);
        expect(s.customers[0].phase).toBe('ordered');
        expect(patienceStage(s.customers[0])).toBe(0);
        s = run(s, R.patience.food * R.tickHz * 0.5);
        expect(patienceStage(s.customers[0])).toBe(1);
        s = run(s, R.patience.food * R.tickHz * 0.35);
        expect(patienceStage(s.customers[0])).toBe(2);
        while (s.customers[0].phase === 'ordered') s = stepKitchen(s, []);
        expect(s.customers[0]).toMatchObject({ phase: 'leaving', angry: true });
        expect(s.score).toMatchObject({ lost: 1, combo: R.comboStartTenths, takings: 0 });
        expect(s.orders).toEqual([]);
    });

    it('relaxed patience never storms off', () => {
        let s = quiet({ assists: { patience: 3, speed: 0, burn: 0 } });
        s.schedule = [{ tick: 1, size: 2, species: ['Bidoof', 'Marill'], order: ['apple_slices', 'oran_stew'] }];
        s = run(s, 5000);
        expect(s.score.lost).toBe(0);
        expect(s.customers[0].phase).toBe('waiting');
    });

    it('turns a group away at a full door, and counts them lost', () => {
        let s = quiet();
        const grid = gridOf(s);
        for (const t of grid.tables) s.cells[t].count = 1;
        s.schedule = Array.from({ length: grid.queue.length + 1 }, () => ({
            tick: 1,
            size: 1,
            species: ['Bidoof'],
            order: ['apple_slices'],
        }));
        s = stepKitchen(s, []);
        expect(s.customers.filter(g => g.phase === 'queue')).toHaveLength(grid.queue.length);
        expect(s.score.lost).toBe(1);
    });
});

describe("kitchen machine — the Zosma café's guests (doc 75 §3.5)", () => {
    const guest = (o: string, dish = 'apple_slices', sp = 'Spinda'): TickInput => ({ h: { kind: 'guest', o, dish, sp } });
    const gone = (o: string): TickInput => ({ h: { kind: 'guestGone', o } });

    /** A quiet service already in `service`, every table free. */
    function serving(overrides: Partial<KitchenSetup> = {}): KitchenState {
        let s = quiet(overrides);
        while (s.phase !== 'service') s = stepKitchen(s, []);
        return s;
    }

    function plateOf(s: KitchenState, c: number, itemId: string): void {
        const plate = give(s, c, { kind: 'plate', contents: [], progress: 0 });
        const food = s.nextId++;
        s.items[food] = { id: food, ...ing(itemId, true) };
        s.items[plate].contents = [food];
    }

    it('walks in as a group of one, is fed like anyone, and scores nothing: no pay, no tip, no combo, no count', () => {
        let s = serving();
        const score = structuredClone(s.score);
        s = stepKitchen(s, [guest('g1', 'apple_slices', 'Mr. Mime')]);
        expect(s.guests).toEqual([{ o: 'g1', dish: 'apple_slices', group: s.customers[0].id, st: 'in' }]);
        expect(s.customers[0]).toMatchObject({ guest: 'g1', members: [{ species: 'Mr. Mime', dish: 'apple_slices' }] });

        while (s.customers[0].phase !== 'waiting') s = stepKitchen(s, []);
        const [tx, ty] = atTable(s, 0);
        s = stepKitchen(s, [ia(0, tx, ty)]);
        expect(s.orders).toMatchObject([{ dish: 'apple_slices', guest: 'g1', served: false }]);

        // Never storms off, however long the kitchen takes.
        s = run(s, (R.patience.food + R.patience.foodPerTier) * R.tickHz + 20);
        expect(s.phase).toBe('service');
        expect(s.customers[0].phase).toBe('ordered');
        expect(s.score.lost).toBe(0);

        plateOf(s, 0, 'apple_red');
        s = stepKitchen(s, [ia(0, tx, ty)]);
        expect(s.customers[0].phase).toBe('eating');
        expect(s.orders[0]).toMatchObject({ served: true, pay: 0, tip: 0 });
        expect(s.guests![0].st).toBe('plated');
        expect(s.score).toEqual(score);

        s = run(s, R.eatSeconds * R.tickHz);
        expect(s.customers[0].phase).toBe('leaving');
        expect(s.guests![0].st).toBe('ate');
        while (s.customers.length > 0) s = stepKitchen(s, []);
        // The record outlives the customer, so a new host reads what happened.
        expect(s.guests).toEqual([expect.objectContaining({ o: 'g1', st: 'ate' })]);
    });

    it('asks a timed dish in the middle band, and takes nothing from the RNG to do it', () => {
        let s = serving({ menu: ['steak', 'apple_slices', 'oran_stew'] });
        s = stepKitchen(s, [guest('g1', 'steak')]);
        while (s.customers[0].phase !== 'waiting') s = stepKitchen(s, []);
        const [tx, ty] = atTable(s, 0);
        const took = stepKitchen(s, [ia(0, tx, ty)]);
        const idle = stepKitchen(s, []);
        expect(took.orders).toMatchObject([{ dish: 'steak', done: 1, guest: 'g1' }]);
        expect(took.rng).toBe(idle.rng);
    });

    it('is refused, the same on every client, outside service, off the menu, twice, in a run, or at a full door', () => {
        const countdown = initKitchen(setup({ countdownSeconds: 3 }));
        expect(stepKitchen(countdown, [guest('g1')]).guests).toBeUndefined();

        let s = serving();
        expect(stepKitchen(s, [guest('g1', 'steak')]).guests).toBeUndefined();
        s = stepKitchen(s, [guest('g1'), guest('g1')]);
        expect(s.guests).toHaveLength(1);
        expect(s.customers).toHaveLength(1);

        let last = serving();
        while (last.phase !== 'lastOrders') last = stepKitchen(last, []);
        expect(stepKitchen(last, [guest('g2')]).guests).toBeUndefined();

        let full = serving();
        const grid = gridOf(full);
        for (const t of grid.tables) full.cells[t].count = 1;
        full.schedule = Array.from({ length: grid.queue.length }, () => ({
            tick: full.tick + 1,
            size: 1,
            species: ['Bidoof'],
            order: ['apple_slices'],
        }));
        full.nextArrival = 0;
        full = stepKitchen(full, []);
        expect(full.customers.filter(g => g.phase === 'queue')).toHaveLength(grid.queue.length);
        const refused = stepKitchen(full, [guest('g3')]);
        expect(refused.guests).toBeUndefined();
        expect(refused.score.lost).toBe(full.score.lost);
    });

    it('guestGone walks out a guest not yet fed, as nobody\'s loss, and leaves a fed one eating', () => {
        let s = serving();
        s.score.combo = 13;
        s = stepKitchen(s, [guest('g1'), guest('g2')]);
        while (s.customers.some(g => g.phase !== 'waiting')) s = stepKitchen(s, []);
        const [tx, ty] = atTable(s, 0, 0);
        s = stepKitchen(s, [ia(0, tx, ty)]);
        plateOf(s, 0, 'apple_red');
        s = stepKitchen(s, [ia(0, tx, ty)]);
        expect(s.guests!.map(g => g.st)).toEqual(['plated', 'in']);

        s = stepKitchen(s, [gone('g1'), gone('g2')]);
        expect(s.guests!.map(g => g.st)).toEqual(['plated', 'gone']);
        expect(s.customers.find(g => g.guest === 'g1')!.phase).toBe('eating');
        expect(s.customers.find(g => g.guest === 'g2')!.phase).toBe('leaving');
        expect(s.score).toMatchObject({ lost: 0, combo: 13 });
        // Gone is gone: the same order id never walks in again this service.
        expect(stepKitchen(s, [guest('g2')]).guests).toHaveLength(2);
    });

    it('a guest whose dish reached the table has eaten when the doors close', () => {
        let s = serving({ serviceSeconds: 60 });
        s = stepKitchen(s, [guest('g1')]);
        while (s.customers[0].phase !== 'waiting') s = stepKitchen(s, []);
        const [tx, ty] = atTable(s, 0);
        s = stepKitchen(s, [ia(0, tx, ty)]);
        plateOf(s, 0, 'apple_red');
        s = stepKitchen(s, [ia(0, tx, ty)]);
        expect(s.guests![0].st).toBe('plated');
        // The doors close mid-meal: the guest finishes before the day does.
        s.clock = { ...s.clock, lastOrders: s.tick + 1, end: s.tick + 1 };
        s = stepKitchen(s, []);
        expect(s.phase).toBe('lastOrders');
        while (s.phase !== 'ended') s = stepKitchen(s, []);
        expect(s.guests![0].st).toBe('ate');
    });

    it('a guest still unfed at the closing cap leaves as nobody\'s loss, their order still open for the next service', () => {
        let s = serving({ serviceSeconds: 60, assists: { patience: 3, speed: 0, burn: 0 } });
        s = stepKitchen(s, [guest('g1')]);
        while (s.tick < s.clock.end + R.closingMaxSeconds * R.tickHz) s = stepKitchen(s, []);
        expect(s.customers[0].phase).toBe('leaving');
        while (s.phase !== 'ended') s = stepKitchen(s, []);
        expect(s.score.lost).toBe(0);
        expect(s.guests![0].st).toBe('in');
    });

    it('a service with no guest carries no guests field, so its hash is what it always was', () => {
        const s = run(serving(), 200);
        expect('guests' in s).toBe(false);
    });
});

describe('kitchen machine — Dev tools → Café (#4264 item 13)', () => {
    const spawn = (...order: string[]): TickInput => ({ h: { kind: 'devSpawn', order } });
    const close: TickInput = { h: { kind: 'devClose' } };

    function serving(overrides: Partial<KitchenSetup> = {}): KitchenState {
        let s = quiet(overrides);
        while (s.phase !== 'service') s = stepKitchen(s, []);
        return s;
    }

    it('devSpawn seats a group ordering the given dish, through the door like anyone', () => {
        let s = serving();
        s = stepKitchen(s, [spawn('oran_stew')]);
        expect(s.customers).toHaveLength(1);
        expect(s.customers[0].members.map(m => m.dish)).toEqual(['oran_stew']);
        expect(s.customers[0].guest).toBeUndefined();

        while (s.customers[0].phase !== 'waiting') s = stepKitchen(s, []);
        expect(s.customers[0].table).toBeGreaterThanOrEqual(0);
        const [tx, ty] = atTable(s, 0);
        s = stepKitchen(s, [ia(0, tx, ty)]);
        expect(s.orders).toMatchObject([{ dish: 'oran_stew', served: false }]);
    });

    it('a pair takes one dish each, and an empty dish is the kitchen\'s own pick from the cook menu', () => {
        const s = stepKitchen(serving(), [spawn('sitrus_sizzle', '')]);
        const [group] = s.customers;
        expect(group.members).toHaveLength(2);
        expect(group.members[0].dish).toBe('sitrus_sizzle');
        expect(MENU).toContain(group.members[1].dish);
        for (const member of group.members) expect(member.species).toEqual(expect.any(String));
    });

    it('is refused the same on every client: in the countdown, for a dish not cooked today, at a full door, after the doors close', () => {
        const countdown = initKitchen(setup({ countdownSeconds: 3 }));
        expect(devSpawnBlocked(countdown, ['apple_slices'])).toBe('closed');
        expect(stepKitchen(countdown, [spawn('apple_slices')]).customers).toHaveLength(0);

        const s = serving();
        expect(devSpawnBlocked(s, ['steak'])).toBe('dish');
        expect(stepKitchen(s, [spawn('steak')]).customers).toHaveLength(0);
        expect(devSpawnBlocked(s, ['apple_slices'])).toBeNull();

        let full = serving();
        const grid = gridOf(full);
        for (const t of grid.tables) full.cells[t].count = 1;
        full.schedule = Array.from({ length: grid.queue.length }, () => ({
            tick: full.tick + 1,
            size: 1,
            species: ['Bidoof'],
            order: ['apple_slices'],
        }));
        full.nextArrival = 0;
        full = stepKitchen(full, []);
        expect(devSpawnBlocked(full, ['apple_slices'])).toBe('full');
        const refused = stepKitchen(full, [spawn('apple_slices')]);
        expect(refused.customers).toHaveLength(full.customers.length);
        // Never a lost customer: a refused dev group is simply not there.
        expect(refused.score.lost).toBe(full.score.lost);

        const late = serving({ serviceSeconds: 60 });
        late.clock = { ...late.clock, lastOrders: late.tick, end: late.tick + 1 };
        expect(devSpawnBlocked(stepKitchen(late, []), ['apple_slices'])).toBe('closed');
    });

    it('devClose ends the service on that tick, with customers still in the room, and nothing moves after it', () => {
        let s = stepKitchen(serving({ serviceSeconds: 120 }), [spawn('apple_slices')]);
        s = run(s, 10);
        const before = s;
        s = stepKitchen(s, [close]);
        expect(s.phase).toBe('ended');
        expect(s.tick).toBe(before.tick + 1);
        expect(s.tick).toBeLessThan(s.clock.end);
        // The close is the whole tick: the group stood where it stood.
        expect(s.customers[0].members[0].x).toBe(before.customers[0].members[0].x);
        expect(s.customers[0].members[0].y).toBe(before.customers[0].members[0].y);
        expect(s.score.stars).toBe(starsFor(s));
        // `ended` is final for a one-day service: a second close changes nothing.
        expect(stepKitchen(s, [close])).toBe(s);
    });

    it('devClose settles a run\'s day once', () => {
        const { run: _run, ...oneDay } = setup();
        let s = initKitchen({ ...oneDay, run: { playlist: ['a'] } });
        while (s.phase === 'countdown') s = stepKitchen(s, []);
        s = stepKitchen(s, [close]);
        expect(s.phase).toBe('ended');
        expect(s.run!.ledger.map(row => row.day)).toEqual([1]);
        // A run's `ended` still takes host inputs (its `next`): a second close is not a second settle.
        expect(stepKitchen(s, [close]).run!.ledger).toHaveLength(1);
    });
});

describe('kitchen machine — parking (§3.6)', () => {
    it('park stops a chef and ignores its intents; resume brings it back', () => {
        let s = quiet();
        stand(s, 0, 4, 3);
        s = stepKitchen(s, [mv(0, 3)]);
        s = stepKitchen(s, [{ h: { kind: 'park', c: 0 } }]);
        const x = s.chefs[0].x;
        s = run(s, 5, [mv(0, 3)]);
        expect(s.chefs[0]).toMatchObject({ parked: true, x });
        s = run(s, 2, [{ h: { kind: 'resume', c: 0 } }, mv(0, 3)]);
        expect(s.chefs[0].x).toBeGreaterThan(x);
    });

    it('release puts what the chef held on the nearest free counter — a plate is never lost', () => {
        let s = quiet();
        stand(s, 0, 11, 2);
        const plate = give(s, 0, { kind: 'plate', contents: [], progress: 0 });
        s = stepKitchen(s, [{ h: { kind: 'park', c: 0 } }, { h: { kind: 'release', c: 0 } }]);
        expect(s.chefs[0].held).toBe(-1);
        expect(cellAt(s, 11, 1).holds).toEqual([plate]);
    });

    it('host bookkeeping inputs change nothing in the machine', () => {
        const s = quiet();
        const next = stepKitchen(s, [{ h: { kind: 'hostChanged', to: 'bbb' } }, { h: { kind: 'handoff', to: 'ccc' } }]);
        expect(kitchenHash(next)).toBe(kitchenHash(stepKitchen(s, [])));
    });
});

describe('kitchen machine — score, stars and pay (§7.2, D2)', () => {
    it('grades stars against the blueprint, scaled for team size and lifted by assists', () => {
        // The Diner's ladder: 255 / 600 / 1030 (300 / 700 / 1200 × 6/7 since its service lost 30 s).
        const s = quiet({ chefs: FOUR });
        s.score.takings = 600;
        expect(starsFor(s)).toBe(2);
        s.score.takings = 1029;
        expect(starsFor(s)).toBe(2);
        s.score.takings = 1030;
        expect(starsFor(s)).toBe(3);
        const solo = quiet({ chefs: [FOUR[0]] });
        solo.score.takings = Math.round(1030 * 0.775);
        expect(starsFor(solo)).toBe(3);
        const assisted = quiet({ chefs: FOUR, assists: { patience: 1, speed: 0, burn: 0 } });
        assisted.score.takings = 1030;
        expect(starsFor(assisted)).toBe(2);
        const relaxed = quiet({ chefs: FOUR, assists: { patience: 3, speed: 0, burn: 0 } });
        relaxed.score.takings = 99_999;
        relaxed.score.served = 12;
        expect(starsFor(relaxed)).toBe(2);
    });

    it('pays the daily special ×1.5', () => {
        let s = quiet({ special: 'apple_slices' });
        s.schedule = [{ tick: 1, size: 1, species: ['Bidoof'], order: ['apple_slices'] }];
        while (s.customers.length === 0 || s.customers[0].phase !== 'waiting') s = stepKitchen(s, []);
        const [tx, ty] = atTable(s, 0);
        s = stepKitchen(s, [ia(0, tx, ty)]);
        const plate = give(s, 0, { kind: 'plate', contents: [], progress: 0 });
        const apple = s.nextId++;
        s.items[apple] = { id: apple, ...ing('apple_red', true) };
        s.items[plate].contents = [apple];
        s = stepKitchen(s, [ia(0, tx, ty)]);
        expect(s.orders[0].pay).toBe(30);
    });
});
