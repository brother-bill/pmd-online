import { describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { gridOf, initKitchen, stepKitchen, vesselBand } from '../lib/kitchen/kitchen-machine';
import type { KitchenState } from '../lib/kitchen/kitchen-machine';
import type { KitchenIntent } from '../lib/kitchen/kitchen-protocol';
import { getBlueprint } from '../config/restaurant/blueprints';
import { KitchenInputMachine } from './input/kitchen-input';
import { KitchenClickControl } from './kitchen-click';
import type { KitchenLink } from './kitchen-link';

/**
 * The café scene's click and tap during a service (`kitchen-click.ts`), on a
 * stand-in scene and service: a real press through the scene's input event,
 * steered to its end over the real machine, and what it hands the stations
 * layer (`KitchenPointer`). The path and the steering themselves are
 * `input/kitchen-click-walk.spec.ts`'s.
 *
 * The Diner (`blueprints/diner.json`): the apple crate on (1,1), the boards
 * (13,1)/(14,1); on a steak-only menu the stove (8,1) is bare. Cells are 16 room px.
 */

const U = BALANCE.restaurant.cellUnits;
const W = 24;
const at = (x: number, y: number) => y * W + x;
/** The room px a press lands on for cell (x, y): its middle. */
const px = (x: number, y: number) => ({ x: x * 16 + 8, y: y * 16 + 8 });

type Handler = (pointer: unknown, over?: unknown[]) => void;

function fakeScene() {
    const handlers = new Map<string, Handler[]>();
    const canvas = { addEventListener: () => undefined };
    const marker = {
        setDepth: () => marker,
        fillStyle: () => marker,
        fillEllipse: () => marker,
        lineStyle: () => marker,
        strokeEllipse: () => marker,
        setPosition: vi.fn(() => marker),
        destroy: vi.fn(),
    };
    const scene = {
        game: { canvas },
        input: {
            on: (event: string, handler: Handler) => handlers.set(event, [...(handlers.get(event) ?? []), handler]),
            off: (event: string, handler: Handler) => handlers.set(event, (handlers.get(event) ?? []).filter(h => h !== handler)),
            setDefaultCursor: vi.fn(),
        },
        cameras: { main: { getWorldPoint: (x: number, y: number) => ({ x, y }) } },
        add: { graphics: vi.fn(() => marker) },
        tweens: { add: vi.fn(), killTweensOf: vi.fn() },
    };
    const fire = (event: string, pointer: object, over: unknown[] = []) => {
        for (const handler of handlers.get(event) ?? []) handler({ button: 0, downElement: canvas, ...pointer }, over);
    };
    return { scene, fire, marker, handlers };
}

function kitchenAt(x: number, y: number, face = 5): KitchenState {
    const s = initKitchen({
        seed: 7,
        blueprintId: 'diner',
        menu: ['apple_slices', 'oran_stew', 'sitrus_sizzle'],
        chefs: [{ peer: 'me', species: '0025' }],
        countdownSeconds: 0,
    });
    s.schedule = [];
    s.chefs[0].x = x * U + U / 2;
    s.chefs[0].y = y * U + U / 2;
    s.chefs[0].face = face as KitchenState['chefs'][0]['face'];
    return s;
}

/** A stand-in for the live service: the machine stepped by what the scene would send. */
function fakeLink(start: KitchenState) {
    let state = start;
    let q = 0;
    const link = {
        get state() {
            return state;
        },
        self: 0,
        ownChef: () => ({ x: state.chefs[0].x, y: state.chefs[0].y }),
    } as unknown as KitchenLink;
    const apply = (intents: KitchenIntent[]) => {
        state = stepKitchen(state, intents.map(i => ({ c: 0, q: ++q, i })));
    };
    return { link, apply, get state() { return state; } };
}

function mount(start: KitchenState, live = true, mouseWalk = true) {
    const { scene, fire, marker, handlers } = fakeScene();
    const service = fakeLink(start);
    let clickable = live;
    const control = new KitchenClickControl(scene as unknown as Phaser.Scene, {
        clickableKitchen: () => (clickable ? service.link : null),
        reducedMotion: () => true,
        mouseWalk: () => mouseWalk,
    });
    control.install();
    return { control, fire, marker, handlers, scene, service, setClickable: (on: boolean) => (clickable = on) };
}

/** Steer to the end as the scene's move read does, one machine tick a frame. Returns the last step. */
function steerOut(control: KitchenClickControl, service: ReturnType<typeof fakeLink>) {
    let held = 0;
    for (let frame = 0; frame < 400; frame++) {
        const step = control.steer(service.link, false, frame * 50);
        if (!step) return null;
        if (step.kind === 'stop') {
            service.apply([step.face !== 0 ? { kind: 'mv', d: 0, x: 0, y: 0, f: step.face } : { kind: 'mv', d: 0, x: 0, y: 0 }]);
            // The machine has the chef standing: the station is used on the next read.
            expect(control.steer(service.link, false, (frame + 1) * 50)).toBeNull();
            return step;
        }
        if (step.dir !== held) {
            held = step.dir;
            service.apply([{ kind: 'mv', d: step.dir, x: 0, y: 0 }]);
        } else {
            service.apply([]);
        }
    }
    throw new Error('never arrived');
}

/** Steer to the stop, then put the machine's chef a cell further down (short of the crate row), and read once. */
function steerOutShort(control: KitchenClickControl, service: ReturnType<typeof fakeLink>) {
    let held = 0;
    for (let frame = 0; frame < 400; frame++) {
        const step = control.steer(service.link, false, frame * 50)!;
        if (step.kind === 'stop') {
            service.apply([{ kind: 'mv', d: 0, x: 0, y: 0, f: step.face }]);
            service.state.chefs[0].y += U;
            expect(control.steer(service.link, false, (frame + 1) * 50)).toBeNull();
            return;
        }
        if (step.dir !== held) {
            held = step.dir;
            service.apply([{ kind: 'mv', d: step.dir, x: 0, y: 0 }]);
        } else {
            service.apply([]);
        }
    }
}

describe('KitchenClickControl', () => {
    it('a left click on the apple crate walks there, stops facing it, and hands the stations layer one Interact at it', () => {
        const { control, fire, service } = mount(kitchenAt(10, 3));
        fire('pointerdown', px(1, 1));
        expect(control.walking).toBe(true);
        fire('pointerup', px(1, 1));
        const end = steerOut(control, service);
        expect(end).toEqual({ kind: 'stop', face: 1 });
        expect(service.state.chefs[0].face).toBe(1);
        expect(control.pointer.take()).toEqual({ interact: true, workPresses: 0, workHeld: false, aimAt: at(1, 1) });
    });

    it('a tap walks the floor, with the gold ring on the spot until the chef is there', () => {
        const { control, fire, service, marker, scene } = mount(kitchenAt(10, 3));
        fire('pointerdown', { ...px(4, 3), wasTouch: true });
        expect(control.goal).toBe(at(4, 3));
        expect(scene.add.graphics).toHaveBeenCalledTimes(1);
        expect(marker.setPosition).toHaveBeenCalledWith(4 * 16 + 8, expect.any(Number));
        expect(steerOut(control, service)).toEqual({ kind: 'stop', face: 0 });
        expect(marker.destroy).toHaveBeenCalled();
        expect(Math.floor(service.state.chefs[0].x / U)).toBe(4);
        // A floor walk presses nothing.
        expect(control.pointer.take().aimAt).toBe(-1);
    });

    it('a press still held on a board with work on it, when the chef gets there, is Work held until it goes up', () => {
        const start = kitchenAt(10, 3);
        const grid = gridOf(start);
        const id = start.nextId++;
        start.items[id] = { id, kind: 'ing', itemId: 'apple_red', via: [], progress: 0 };
        start.cells[grid.stationAt[at(13, 1)]].holds = [id];
        const { control, fire, service } = mount(start);
        fire('pointerdown', px(13, 1));
        expect(steerOut(control, service)).toEqual({ kind: 'stop', face: 1 });
        expect(control.pointer.take()).toEqual({ interact: false, workPresses: 1, workHeld: true, aimAt: at(13, 1) });
        expect(control.pointer.take()).toMatchObject({ workPresses: 0, workHeld: true, aimAt: at(13, 1) });
        fire('pointerup', px(13, 1));
        expect(control.pointer.take()).toMatchObject({ workHeld: false });
    });

    it('a press on the board the knife is gripped at is a Work press, never a walk', () => {
        const { control, fire } = mount(kitchenAt(13, 2, 1));
        control.pointer.gripCell = at(13, 1);
        fire('pointerdown', px(13, 1));
        expect(control.walking).toBe(false);
        expect(control.pointer.take()).toMatchObject({ interact: false, workPresses: 1, workHeld: true, aimAt: at(13, 1) });
    });

    it('a station already in reach is used at once, with only the turn', () => {
        const { control, fire, service } = mount(kitchenAt(1, 2, 3));
        fire('pointerdown', px(1, 1));
        expect(control.steer(service.link, false, 0)).toEqual({ kind: 'stop', face: 1 });
        expect(control.steer(service.link, false, 16)).toBeNull();
        expect(control.pointer.take().interact).toBe(true);
    });

    it('a stop the machine left a step short of the station (a prediction a tick ahead) walks the rest, then uses it', () => {
        const { control, fire, service } = mount(kitchenAt(10, 3));
        fire('pointerdown', px(1, 1));
        // Walk it, but hold the machine's chef back a cell from where the walk stopped.
        steerOutShort(control, service);
        expect(control.walking).toBe(true);
        expect(control.pointer.take().interact).toBe(false);
        steerOut(control, service);
        expect(control.pointer.take()).toMatchObject({ interact: true, aimAt: at(1, 1) });
        expect(Math.floor(service.state.chefs[0].y / U)).toBe(2);
    });

    it('waits for a prediction still ahead of a chef that stopped short, then walks the rest (a slow device, e2e 2026-12-24)', () => {
        const { control, fire, service } = mount(kitchenAt(10, 3));
        // `predictedOwnChef` replays the last few ticks' held direction, so for
        // as long after a stop it can stand where the chef never got to.
        let predicted: { x: number; y: number } | null = null;
        const applied = () => ({ x: service.state.chefs[0].x, y: service.state.chefs[0].y });
        (service.link as { ownChef: () => { x: number; y: number } }).ownChef = () => predicted ?? applied();
        fire('pointerdown', px(1, 1));
        let ms = 0;
        for (let step = control.steer(service.link, false, ms); ; step = control.steer(service.link, false, (ms += 50))) {
            if (step?.kind === 'walk') {
                service.apply([{ kind: 'mv', d: step.dir, x: 0, y: 0 }]);
                continue;
            }
            service.apply([{ kind: 'mv', d: 0, x: 0, y: 0 }]);
            break;
        }
        predicted = applied();
        service.state.chefs[0].y += U;
        for (let frame = 0; frame < 6; frame++) {
            control.steer(service.link, false, (ms += 50));
            service.apply([]);
        }
        expect(control.trace.filter(line => line.startsWith('short at'))).toEqual([]);
        predicted = null;
        // One retry from where the machine has the chef, and it is used.
        expect(control.steer(service.link, false, (ms += 50))).toBeNull();
        expect(control.walking).toBe(true);
        steerOut(control, service);
        expect(control.pointer.take()).toMatchObject({ interact: true, aimAt: at(1, 1) });
    });

    /** Two frames to a tick, and the prediction counts a step the moment a direction is held: only the last order before the tick lands. */
    function steerSlowly(control: KitchenClickControl, service: ReturnType<typeof fakeLink>, press: () => void, done: () => boolean) {
        const applied = () => ({ x: service.state.chefs[0].x, y: service.state.chefs[0].y });
        let ahead = { x: 0, y: 0 };
        (service.link as { ownChef: () => { x: number; y: number } }).ownChef = () => ({ x: applied().x + ahead.x, y: applied().y + ahead.y });
        press();
        for (let frame = 1; frame <= 80 && !done(); frame++) {
            const step = control.steer(service.link, false, frame * 25);
            const order: KitchenIntent = { kind: 'mv', d: step?.kind === 'walk' ? step.dir : 0, x: 0, y: 0 };
            const next = stepKitchen(service.state, [{ c: 0, q: 10_000 + frame, i: order }]).chefs[0];
            ahead = { x: next.x - applied().x, y: next.y - applied().y };
            if (frame % 2 === 0) {
                service.apply([order]);
                ahead = { x: 0, y: 0 };
            }
        }
    }

    it.each([
        ['straight up to it', 410, 1200],
        ['on the diagonal', 872, 1136],
    ])('a slow device does not lose the last step to a station: %s (e2e 2026-12-25)', (_name, x, y) => {
        const start = kitchenAt(2, 3);
        Object.assign(start.chefs[0], { x, y });
        const { control, fire, service } = mount(start);
        steerSlowly(control, service, () => fire('pointerdown', px(1, 1)), () => control.trace.some(line => line.startsWith('use station')));
        expect(control.trace.filter(line => line.endsWith('given up'))).toEqual([]);
        expect(control.pointer.take()).toMatchObject({ interact: true, aimAt: at(1, 1) });
    });

    it.each([
        ['straight down to it', 424, 720],
        ['straight across to it', 788, 1072],
    ])('a slow device does not lose the last step to a floor cell either: %s (e2e 2026-12-25)', (_name, x, y) => {
        const start = kitchenAt(2, 3);
        Object.assign(start.chefs[0], { x, y });
        const { control, fire, service } = mount(start);
        const cell = () => at(Math.floor(service.state.chefs[0].x / U), Math.floor(service.state.chefs[0].y / U));
        steerSlowly(control, service, () => fire('pointerdown', px(1, 4)), () => false);
        expect(cell()).toBe(at(1, 4));
        expect(control.walking).toBe(false);
    });

    it("from where the e2e's pace samples left the chef (744, 948), facing left, a click on day 1's steak crate takes a steak", () => {
        // Day 1 of a Solo run in the Open Kitchen cooks steak alone, from one crate.
        const s = initKitchen({
            seed: 9,
            blueprintId: 'open',
            menu: getBlueprint('open')!.defaultMenu,
            chefs: [{ peer: 'me', species: '0004' }],
            countdownSeconds: 0,
            run: {},
        });
        s.schedule = [];
        s.chefs[0].x = 744;
        s.chefs[0].y = 948;
        s.chefs[0].face = 7;
        const grid = gridOf(s);
        const crate = grid.stations.find(station => station.kind === 'crate' && station.crate === 'steak')!;
        const { control, fire, service } = mount(s);
        fire('pointerdown', { x: (crate.c % grid.w) * 16 + 8, y: Math.floor(crate.c / grid.w) * 16 + 8 });
        fire('pointerup', {});
        expect(control.walking).toBe(true);
        expect(steerOut(control, service)).toEqual({ kind: 'stop', face: 1 });
        const clicked = control.pointer.take();
        expect(clicked).toMatchObject({ interact: true, aimAt: crate.c });
        service.apply([{ kind: 'ia', c: clicked.aimAt }]);
        expect(service.state.items[service.state.chefs[0].held]).toMatchObject({ kind: 'ing', itemId: 'steak' });
        expect(control.trace.some(line => line.startsWith('use station'))).toBe(true);
    });

    it('a click on the bare stove with cooked steak on it walks there, settles, and lifts the cooked dish in its band into free hands (#6134)', () => {
        // A steak-only menu: the Diner's stove (8,1) is bare, and the steak goes straight on it.
        const s = initKitchen({
            seed: 11,
            blueprintId: 'diner',
            menu: ['steak'],
            chefs: [{ peer: 'me', species: '0025' }],
            countdownSeconds: 0,
            assists: { patience: 0, speed: 0, burn: 0 },
        });
        s.schedule = [];
        const grid = gridOf(s);
        const stove = s.cells[grid.stationAt[at(8, 1)]];
        const steak = s.nextId++;
        const rare = Math.round(BALANCE.restaurant.doneness['steak'].bandSeconds[0] * BALANCE.restaurant.tickHz);
        s.items[steak] = { id: steak, kind: 'ing', itemId: 'steak', via: [], progress: rare };
        stove.holds = [steak];
        s.chefs[0].x = 10 * U + U / 2;
        s.chefs[0].y = 3 * U + U / 2;
        const { control, service } = mount(s);
        expect(vesselBand(service.state, service.state.items[steak])).toBe(0);
        expect(control.press(px(8, 1).x, px(8, 1).y)).toBe(true);
        expect(control.walking).toBe(true);
        expect(steerOut(control, service)).toEqual({ kind: 'stop', face: 1 });
        // Settled: the stations layer gets one Interact at the stove, and the driver's machine sends it.
        const clicked = control.pointer.take();
        expect(clicked).toEqual({ interact: true, workPresses: 0, workHeld: false, aimAt: at(8, 1) });
        const { intents } = new KitchenInputMachine(0).step(
            { interactKeyPresses: 0, interactPad: false, workKey: false, workPad: false, captured: false, pointerInteract: clicked.interact, aimAt: clicked.aimAt },
            service.state,
            gridOf(service.state),
        );
        expect(intents).toEqual([{ kind: 'ia', c: at(8, 1) }]);
        const band = vesselBand(service.state, service.state.items[steak]);
        expect(band).toBe(0);
        service.apply(intents);
        const chef = service.state.chefs[0];
        expect(chef.bonk).toBe(0);
        expect(service.state.items[chef.held]).toMatchObject({ kind: 'mix', vessel: 'pan', contents: [steak], done: band });
        expect(service.state.cells[grid.stationAt[at(8, 1)]].holds).toEqual([]);
    });

    it('with walking by mouse off, a click walks to a station but not to the floor; a finger walks to both', () => {
        const { control, fire } = mount(kitchenAt(10, 3), true, false);
        fire('pointerdown', px(4, 3));
        expect(control.walking).toBe(false);
        expect(control.trace.at(-1)).toContain('walking by mouse is off');
        fire('pointerdown', px(1, 1));
        expect(control.walking).toBe(true);
        control.cancel();
        fire('pointerdown', { ...px(4, 3), wasTouch: true });
        expect(control.goal).toBe(at(4, 3));
    });

    it('a refused press says why in the trace', () => {
        const { scene, fire, handlers } = fakeScene();
        const control = new KitchenClickControl(scene as unknown as Phaser.Scene, {
            clickableKitchen: () => null,
            refusal: () => 'a dialog or menu holds input',
            reducedMotion: () => true,
            mouseWalk: () => true,
        });
        control.install();
        expect(handlers.get('pointerdown')).toHaveLength(1);
        fire('pointerdown', px(4, 3));
        expect(control.trace.at(-1)).toContain('refused, a dialog or menu holds input');
    });

    it('a second press retargets; a cancel (a key, the stick) drops the walk and its ring', () => {
        const { control, fire, marker } = mount(kitchenAt(10, 3));
        fire('pointerdown', px(4, 3));
        fire('pointerdown', px(18, 3));
        expect(control.goal).toBe(at(18, 3));
        control.cancel();
        expect(control.walking).toBe(false);
        expect(marker.destroy).toHaveBeenCalled();
    });

    it('refuses a press while the service takes none (a dialog, the countdown, watching), and drops a walk it was on', () => {
        const { control, fire, service, setClickable } = mount(kitchenAt(10, 3));
        setClickable(false);
        fire('pointerdown', px(4, 3));
        expect(control.walking).toBe(false);
        setClickable(true);
        fire('pointerdown', px(4, 3));
        setClickable(false);
        expect(control.steer(service.link, false, 0)).toBeNull();
        expect(control.walking).toBe(false);
    });

    it('leaves a press that is not the canvas\'s alone (the HUD, the deck, a drawn button)', () => {
        const { control, fire } = mount(kitchenAt(10, 3));
        fire('pointerdown', { ...px(4, 3), downElement: {} });
        fire('pointerdown', px(4, 3), [{}]);
        fire('pointerdown', { ...px(4, 3), button: 1 });
        expect(control.walking).toBe(false);
    });

    it('the mouse over a station outlines it and shows the pointing hand; a finger does not hover', () => {
        const { control, fire, scene } = mount(kitchenAt(10, 3));
        fire('pointermove', px(1, 1));
        expect(control.pointer.hover).toBe(at(1, 1));
        expect(scene.input.setDefaultCursor).toHaveBeenLastCalledWith('pointer');
        fire('pointermove', px(10, 3));
        expect(control.pointer.hover).toBe(-1);
        expect(scene.input.setDefaultCursor).toHaveBeenLastCalledWith('');
        fire('pointermove', { ...px(1, 1), wasTouch: true });
        expect(control.pointer.hover).toBe(-1);
    });

    it('uninstall takes its listeners off the scene', () => {
        const { control, handlers } = mount(kitchenAt(10, 3));
        control.uninstall();
        for (const event of ['pointerdown', 'pointermove', 'pointerup', 'pointerupoutside']) expect(handlers.get(event)).toEqual([]);
    });
});
