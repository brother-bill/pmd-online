import { describe, expect, it, vi } from 'vitest';

import { BALANCE } from '../../../../shared/config/balance.config';
import { stageGround } from '../../../../shared/lib/cutscene-stage/stage-ground';
import type { GroundCollider, GroundPoint } from '../../../../shared/lib/cutscene-stage/stage-ground';
import type { ClickWalk } from '../../../../core/scenes/district-kit/click-walk';
import { exitSigns } from '../../../../core/scenes/district-kit/district-exit-signs';
import type { MapRect } from '../../../../core/scenes/district-kit/district-map';
import { PlotScene } from '../../../home/scenes/plot.scene';
import { RestaurantScene } from '../../../restaurant/scenes/restaurant.scene';
import { GuildGroundsScene } from './guild-grounds.scene';
import { NORTH_DESCRIPTOR } from './guild-grounds-stations';

/**
 * Click to walk, the scene's half (owner 2026-11-20): what a click is on,
 * which gates refuse it, and that a click on a walk-up WALKS UP FIRST and
 * only then does what `[E]` does there. Driven through the real
 * `DistrictScene` methods on a prototype stand-in, as
 * `district-exit-prompt.spec.ts` is; the walker is a point moved by the
 * real `ClickWalk`'s steering over a real `StageGround`, the way
 * `HubWorldPlayer.update` moves it (its own half is pinned in
 * `HubWorldPlayer.spec.ts`).
 */

const FRAME_MS = 1000 / 60;
const STEP_PX = BALANCE.walkerWalkPxPerSecond * (FRAME_MS / 1000);

/** The Guild Grounds' 912×696 lawn with one wall across the middle, x 300..600, y 300..330. */
const WALL: GroundCollider = { kind: 'rect', x: 300, y: 300, w: 300, h: 30 };
const START = { x: 450, y: 200 };
const SHOP = { key: 'shop', x: 450, y: 450 };

const NORTH_SIGNS = exitSigns(
    NORTH_DESCRIPTOR.exits,
    new Map<string, MapRect>([['hub', NORTH_DESCRIPTOR.exits['hub'].rect!]]),
    { width: 912, height: 696 },
);

interface Graphic {
    x: number;
    y: number;
    destroyed: boolean;
    setDepth(): Graphic;
    setPosition(x: number, y: number): Graphic;
    destroy(): void;
    [method: string]: unknown;
}

function graphic(): Graphic {
    const g: Graphic = {
        x: 0,
        y: 0,
        destroyed: false,
        setDepth: () => g,
        setPosition: (x, y) => Object.assign(g, { x, y }),
        destroy: () => { g.destroyed = true; },
        fillStyle: () => g,
        fillEllipse: () => g,
        lineStyle: () => g,
        strokeEllipse: () => g,
    };
    return g;
}

function standIn(options: { proto?: object; targets?: { key: string; x: number; y: number }[]; reducedMotion?: boolean; mouseWalk?: boolean } = {}) {
    const proto = options.proto ?? GuildGroundsScene.prototype;
    const sprite = { ...START };
    const markers: Graphic[] = [];
    const dialogs = { open: false };
    const tweens = { add: vi.fn(), killTweensOf: vi.fn() };
    const order: string[] = [];
    const scene = Object.assign(Object.create(proto), {
        scene: { isActive: () => true },
        tweens,
        add: { graphics: () => { const g = graphic(); markers.push(g); return g; } },
        descriptor: NORTH_DESCRIPTOR,
        stationNpcs: new Map(),
        interactables: { bodyOf: () => undefined },
        exitSignsHere: NORTH_SIGNS,
        map: { widthPx: 912, heightPx: 696 },
        obstacles: {},
        player: { sprite, inputLocked: false, face: vi.fn() },
        stageGround: () => stageGround({ width: 912, height: 696, colliders: [WALL], home: { x: sprite.x, y: sprite.y } }),
        effectiveReducedMotion: () => options.reducedMotion ?? false,
        dialogService: { hasOpenDialogs: () => dialogs.open },
        hubMenu: { open: () => false },
        worldMap: { isOpen: () => false },
        chatCapture: { inputCaptured: () => false },
        chat: { inputCaptured: () => false },
        selectOpen: false,
        promptTargets: () => options.targets ?? [SHOP],
        ambienceSettings: { mouseWalk: () => options.mouseWalk ?? true },
        canDepart: () => true,
        openStation: vi.fn(async (key: string) => { order.push(`open ${key} at ${Math.round(sprite.x)},${Math.round(sprite.y)}`); }),
        leaveBy: vi.fn((name: string) => { order.push(`leave ${name}`); }),
        departing: false,
        dialogBusy: false,
        cutsceneFlag: false,
    });
    const call = <T = unknown>(method: string, ...args: unknown[]) =>
        (Reflect.get(proto, method) as (...a: unknown[]) => T).call(scene, ...args);
    /** Walk frames as `HubWorldPlayer.update` does until the click walk ends. */
    const walk = (frames = 60 * 30): GroundPoint[] => {
        const trail: GroundPoint[] = [];
        const clickWalk = scene.clickWalk as ClickWalk;
        for (let frame = 0; frame < frames && clickWalk.active; frame++) {
            const v = clickWalk.steer({ x: sprite.x, y: sprite.y }, STEP_PX, frame * FRAME_MS);
            if (!v) break;
            sprite.x += v.x * STEP_PX;
            sprite.y += v.y * STEP_PX;
            trail.push({ x: sprite.x, y: sprite.y });
        }
        return trail;
    };
    return { scene, sprite, markers, dialogs, tweens, order, call, walk };
}

describe('a click on a walk-up walks up to it first, then uses it', () => {
    it('opens nothing at the click; walks round the wall; opens it once in reach', () => {
        const h = standIn();
        expect(h.call('clickWalkTo', { x: SHOP.x, y: SHOP.y })).toBe(true);
        // Never from a distance: nothing has opened, the walker is still at the start.
        expect(h.scene.openStation).not.toHaveBeenCalled();
        expect((h.scene.clickWalk as ClickWalk).targetKey).toBe('shop');
        // A walk-up gets no ground marker: the thing itself is the target.
        expect(h.markers).toHaveLength(0);
        const trail = h.walk();
        expect(h.scene.openStation).toHaveBeenCalledTimes(1);
        expect(h.scene.openStation).toHaveBeenCalledWith('shop');
        // Opened at the END of the walk, in reach of the shop, south of the wall.
        const last = trail.at(-1)!;
        expect(Math.hypot(last.x - SHOP.x, last.y - SHOP.y)).toBeLessThanOrEqual(BALANCE.walkUpPromptRadiusPx);
        expect(last.y).toBeGreaterThan(330);
        expect(trail.some(p => p.x < 300 || p.x > 600)).toBe(true);
        // …and the leader turned to face it.
        expect(h.scene.player.face).toHaveBeenCalled();
    });

    it('a click on its drawn sprite counts too, not only its point', () => {
        const h = standIn();
        h.scene.stationNpcs.set('shop', {
            sprite: { visible: true, active: true, getBounds: () => ({ x: 430, y: 410, width: 40, height: 48 }) },
        });
        h.call('clickWalkTo', { x: 435, y: 415 });
        expect((h.scene.clickWalk as ClickWalk).targetKey).toBe('shop');
    });

    it('a walk-up the map stops offering on the way (a prompt hidden from where it ends) is not used', () => {
        const h = standIn();
        h.call('clickWalkTo', { x: SHOP.x, y: SHOP.y });
        h.scene.promptTargets = () => [];
        h.walk();
        expect(h.scene.openStation).not.toHaveBeenCalled();
    });

    it('a road is walked to and then taken, as its prompt would take it', () => {
        const h = standIn();
        const trigger = NORTH_SIGNS[0].trigger;
        const onRoad = { x: trigger.x + trigger.w / 2, y: trigger.y + trigger.h / 2 };
        h.call('clickWalkTo', onRoad);
        expect((h.scene.clickWalk as ClickWalk).targetKey).toBe('exit:hub');
        expect(h.scene.leaveBy).not.toHaveBeenCalled();
        h.walk();
        expect(h.order).toEqual(['leave hub']);
    });

    it('a keeper on a road is the keeper, not the road', () => {
        const trigger = NORTH_SIGNS[0].trigger;
        const keeper = { key: 'gatekeeper', x: trigger.x + 4, y: trigger.y + 2 };
        const h = standIn({ targets: [keeper] });
        h.call('clickWalkTo', { x: keeper.x, y: keeper.y });
        expect((h.scene.clickWalk as ClickWalk).targetKey).toBe('gatekeeper');
    });
});

describe('a click on bare ground walks there', () => {
    it('walks to the spot round the wall, marks it, and clears the mark on arrival', () => {
        const h = standIn();
        const spot = { x: 450, y: 600 };
        h.call('clickWalkTo', spot);
        expect(h.markers).toHaveLength(1);
        const [marker] = h.markers;
        expect(marker.x).toBe(spot.x);
        expect(h.tweens.add).toHaveBeenCalledTimes(1);
        const trail = h.walk();
        const last = trail.at(-1)!;
        expect(Math.hypot(last.x - spot.x, last.y - spot.y)).toBeLessThanOrEqual(BALANCE.clickWalk.arrivePx);
        expect(marker.destroyed).toBe(true);
        expect(h.scene.openStation).not.toHaveBeenCalled();
    });

    it('the marker stands still under Reduce Motion', () => {
        const h = standIn({ reducedMotion: true });
        h.call('clickWalkTo', { x: 450, y: 600 });
        expect(h.markers).toHaveLength(1);
        expect(h.tweens.add).not.toHaveBeenCalled();
    });

    it('a spot inside the wall walks to the nearest spot beside it', () => {
        const h = standIn();
        h.call('clickWalkTo', { x: 450, y: 315 });
        const goal = (h.scene.clickWalk as ClickWalk).destination!;
        expect(goal.y < 300 || goal.y > 330).toBe(true);
        h.walk();
        expect((h.scene.clickWalk as ClickWalk).active).toBe(false);
    });

    it('a new click replaces the walk, and its old mark goes', () => {
        const h = standIn();
        h.call('clickWalkTo', { x: 450, y: 600 });
        h.walk(10);
        h.call('clickWalkTo', { x: 100, y: 100 });
        expect(h.markers).toHaveLength(2);
        expect(h.markers[0].destroyed).toBe(true);
        expect((h.scene.clickWalk as ClickWalk).destination).toEqual({ x: 100, y: 100 });
    });

    it('a key or the stick (the walker cancels) drops the walk and its mark', () => {
        const h = standIn();
        h.call('clickWalkTo', { x: 450, y: 600 });
        (h.scene.clickWalk as ClickWalk).cancel();
        expect(h.markers[0].destroyed).toBe(true);
    });
});

describe('what a click never does', () => {
    it('starts no walk while a dialog, a story or a departure owns input', () => {
        const h = standIn();
        h.dialogs.open = true;
        expect(h.call('clickWalkTo', { x: SHOP.x, y: SHOP.y })).toBe(false);
        h.dialogs.open = false;
        h.scene.cutsceneFlag = true;
        expect(h.call('clickWalkTo', { x: 450, y: 600 })).toBe(false);
        h.scene.cutsceneFlag = false;
        h.scene.departing = true;
        expect(h.call('clickWalkTo', { x: 450, y: 600 })).toBe(false);
        h.scene.departing = false;
        h.scene.player.inputLocked = true;
        expect(h.call('clickWalkTo', { x: 450, y: 600 })).toBe(false);
        expect((h.scene.clickWalk as ClickWalk).active).toBe(false);
        expect(h.markers).toHaveLength(0);
    });

    it('uses nothing on arrival when a dialog opened on the way', () => {
        const h = standIn();
        h.call('clickWalkTo', { x: SHOP.x, y: SHOP.y });
        h.walk(20);
        h.dialogs.open = true;
        h.walk();
        expect(h.scene.openStation).not.toHaveBeenCalled();
    });

    it('a press on the HUD, the chat or a dialog never reaches the walk (only the canvas walks)', () => {
        const h = standIn();
        const handlers = new Map<string, (pointer: unknown) => void>();
        const canvas = document.createElement('canvas');
        Object.assign(h.scene, {
            game: { canvas },
            input: { on: (event: string, handler: (pointer: unknown) => void) => handlers.set(event, handler), setDefaultCursor: vi.fn() },
            cameras: { main: { getWorldPoint: (x: number, y: number) => ({ x, y }) } },
        });
        h.call('installClickWalk');
        expect(h.scene.player.autoWalk).toBe(h.scene.clickWalk);
        const press = handlers.get('pointerdown')!;
        press({ button: 0, x: 450, y: 600, downElement: { tagName: 'BUTTON' } });
        expect((h.scene.clickWalk as ClickWalk).active).toBe(false);
        press({ button: 1, x: 450, y: 600, downElement: canvas });
        expect((h.scene.clickWalk as ClickWalk).active).toBe(false);
        press({ button: 2, x: 450, y: 600, downElement: canvas });
        expect((h.scene.clickWalk as ClickWalk).active).toBe(true);
        // A right click walks, so the browser's menu stays shut over the canvas.
        const menu = new MouseEvent('contextmenu', { cancelable: true });
        canvas.dispatchEvent(menu);
        expect(menu.defaultPrevented).toBe(true);
    });

    describe('with walking by mouse off (owner 2026-12-29)', () => {
        const ROAD = { x: NORTH_SIGNS[0].trigger.x + 20, y: NORTH_SIGNS[0].trigger.y + 4 };

        function mounted(mouseWalk: boolean) {
            const h = standIn({ mouseWalk });
            const handlers = new Map<string, (pointer: unknown) => void>();
            const canvas = document.createElement('canvas');
            const setDefaultCursor = vi.fn();
            Object.assign(h.scene, {
                game: { canvas },
                input: { on: (event: string, handler: (pointer: unknown) => void) => handlers.set(event, handler), setDefaultCursor },
                cameras: { main: { getWorldPoint: (x: number, y: number) => ({ x, y }) } },
            });
            h.call('installClickWalk');
            const press = (at: GroundPoint, wasTouch = false) => handlers.get('pointerdown')!({ button: 0, ...at, wasTouch, downElement: canvas });
            const hover = (at: GroundPoint) => handlers.get('pointermove')!({ ...at, wasTouch: false });
            return { ...h, press, hover, setDefaultCursor, active: () => (h.scene.clickWalk as ClickWalk).active };
        }

        it('a click on the ground or a road walks nowhere, and draws no ring', () => {
            const h = mounted(false);
            h.press({ x: 450, y: 600 });
            expect(h.active()).toBe(false);
            h.press(ROAD);
            expect(h.active()).toBe(false);
            expect(h.markers).toHaveLength(0);
            // The same two presses walk while it is on.
            const on = mounted(true);
            on.press({ x: 450, y: 600 });
            expect(on.active()).toBe(true);
            on.press(ROAD);
            expect((on.scene.clickWalk as ClickWalk).targetKey).toBe('exit:hub');
        });

        it('a click on a walk-up still walks up to it and uses it', () => {
            const h = mounted(false);
            h.press({ x: SHOP.x, y: SHOP.y });
            h.walk();
            expect(h.scene.openStation).toHaveBeenCalledWith('shop');
        });

        it('a finger still walks to the ground and to a road', () => {
            const h = mounted(false);
            h.press({ x: 450, y: 600 }, true);
            expect(h.active()).toBe(true);
            h.press(ROAD, true);
            expect((h.scene.clickWalk as ClickWalk).targetKey).toBe('exit:hub');
        });

        it('the pointing hand shows over a walk-up, not over a road a click no longer takes', () => {
            const h = mounted(false);
            h.hover(ROAD);
            expect(h.setDefaultCursor).not.toHaveBeenCalledWith('pointer');
            h.hover({ x: SHOP.x, y: SHOP.y });
            expect(h.setDefaultCursor).toHaveBeenLastCalledWith('pointer');
        });
    });

    it('shows the pointing hand over a walk-up and the plain cursor over ground', () => {
        const h = standIn();
        const setDefaultCursor = vi.fn();
        Object.assign(h.scene, {
            input: { setDefaultCursor },
            cameras: { main: { getWorldPoint: (x: number, y: number) => ({ x, y }) } },
        });
        h.call('updateClickCursor', { x: SHOP.x, y: SHOP.y });
        h.call('updateClickCursor', { x: SHOP.x + 1, y: SHOP.y });
        h.call('updateClickCursor', { x: 100, y: 100 });
        expect(setDefaultCursor.mock.calls).toEqual([['pointer'], ['']]);
    });

    it('reads no keeper under the pointer once the map is handing off (R73)', () => {
        // The next scene's entry sweeps this map's sheets while Phaser's
        // transition out is pending; a swept keeper is still active and
        // visible, and its getBounds threw on the frame data it lost.
        const h = standIn();
        const setDefaultCursor = vi.fn();
        const getBounds = vi.fn(() => { throw new TypeError("Cannot read properties of null (reading 'sourceSize')"); });
        h.scene.stationNpcs.set(SHOP.key, { sprite: { visible: true, active: true, getBounds } });
        Object.assign(h.scene, {
            input: { setDefaultCursor },
            cameras: { main: { getWorldPoint: (x: number, y: number) => ({ x, y }) } },
            sys: { isTransitioning: () => true, settings: { isTransition: false } },
        });
        expect(() => h.call('updateClickCursor', { x: SHOP.x, y: SHOP.y })).not.toThrow();
        expect(h.call('clickWalkTo', { x: SHOP.x, y: SHOP.y })).toBe(false);
        expect(getBounds).not.toHaveBeenCalled();
        expect(setDefaultCursor).not.toHaveBeenCalledWith('pointer');
    });

    it('a route that brushes a road it was not sent to does not leave by it', () => {
        const h = standIn();
        h.scene.player.isMoving = true;
        h.scene.player.direction = 'down';
        const depart = vi.fn();
        h.scene.depart = depart;
        h.call('clickWalkTo', { x: 450, y: 600 });
        h.call('maybeDepart', 'hub', NORTH_DESCRIPTOR.exits['hub']);
        expect(depart).not.toHaveBeenCalled();
        // …while a walk sent to that road, or no walk at all, still does.
        (h.scene.clickWalk as ClickWalk).cancel();
        h.call('maybeDepart', 'hub', NORTH_DESCRIPTOR.exits['hub']);
        expect(depart).toHaveBeenCalledTimes(1);
    });

    it('is off on the plot, whose canvas presses mean something else', () => {
        expect(Reflect.get(PlotScene.prototype, 'clickWalkEnabled').call({})).toBe(false);
        expect(Reflect.get(GuildGroundsScene.prototype, 'clickWalkEnabled').call({})).toBe(true);
    });

    it('walks the café between services, and leaves a press during one to the kitchen (owner 2026-11-26)', () => {
        expect(Reflect.get(RestaurantScene.prototype, 'clickWalkEnabled').call({})).toBe(true);
        const allowed = Reflect.get(RestaurantScene.prototype, 'clickWalkAllowed') as (this: object) => boolean;
        // During a service the chef walks to a press (`kitchen-click.ts`), not the hidden walker.
        expect(allowed.call({ kitchen: {} })).toBe(false);
    });

    it("on shift a press meets the keys' gate: the lobby's dialogBusy flag does not refuse it, a dialog holding input does", () => {
        const refusal = Reflect.get(RestaurantScene.prototype, 'clickRefusal') as (this: object) => string | null;
        const scene = (patch: object = {}) => ({
            kitchen: { watching: null, ended: false, state: { phase: 'service' } },
            departing: false,
            dialogBusy: true,
            isUiCaptured: () => false,
            planning: { draft: () => null },
            ...patch,
        });
        expect(refusal.call(scene())).toBeNull();
        expect(refusal.call(scene({ isUiCaptured: () => true }))).toBe('a dialog or menu holds input');
        expect(refusal.call(scene({ kitchen: { watching: null, ended: false, state: { phase: 'countdown' } } }))).toBe('the countdown');
        expect(refusal.call(scene({ planning: { draft: () => ({}) } }))).toBe('the layout editor');
    });
});
