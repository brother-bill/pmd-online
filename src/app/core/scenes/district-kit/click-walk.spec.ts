import { describe, expect, it, vi } from 'vitest';
import SHIPPED_OBSTACLES from '../../../../testing/fixtures/hub-obstacles.json';
import { reachGrid } from '../../../../testing/station-reach';
import type { ObstacleFixture } from '../../../../testing/station-reach';
import { onGround } from '../../../../testing/stage-walk-audit';
import { BALANCE } from '../../../shared/config/balance.config';
import { stageGround } from '../../../shared/lib/cutscene-stage/stage-ground';
import type { GroundCollider, GroundPoint, StageGround } from '../../../shared/lib/cutscene-stage/stage-ground';
import { ClickWalk, interactStop, isWalkPress, pickClickTarget } from './click-walk';
import { nearestWithin, walkUpReach } from './district-map';
import type { ClickWalkEnd } from './click-walk';

/**
 * Click to walk (owner 2026-11-20): the follower, walked frame by frame the
 * way `HubWorldPlayer.update` walks it, over a hand-drawn field and over the
 * shipped square's real collision. The scene's half (the hit test, the
 * gates, walk-then-use) is `district-click-walk.spec.ts`.
 */

const FRAME_MS = 1000 / 60;
const STEP_PX = BALANCE.walkerWalkPxPerSecond * (FRAME_MS / 1000);

/** A 200×200 field with a wall across the middle, x 40..160, y 90..110. */
const WALL: GroundCollider = { kind: 'rect', x: 40, y: 90, w: 120, h: 20 };
const field = (colliders: GroundCollider[] = [WALL], home: GroundPoint = { x: 100, y: 30 }) =>
    stageGround({ width: 200, height: 200, colliders, home });

interface Walked {
    trail: GroundPoint[];
    end: ClickWalkEnd | null;
}

/**
 * Walk `walk` from `from` as the walker would: each frame ask for a
 * direction and move by it at the walk pace. `hold` stands in for a body the
 * route did not know about (return false and the walker does not move).
 */
function walkOut(walk: ClickWalk, from: GroundPoint, end: { value: ClickWalkEnd | null }, hold?: (p: GroundPoint) => boolean): Walked {
    const trail = [{ ...from }];
    let at = { ...from };
    for (let frame = 0; frame < 60 * 60 && walk.active; frame++) {
        const v = walk.steer(at, STEP_PX, frame * FRAME_MS);
        if (!v) break;
        expect(Math.hypot(v.x, v.y)).toBeLessThanOrEqual(1 + 1e-9);
        const next = { x: at.x + v.x * STEP_PX, y: at.y + v.y * STEP_PX };
        if (hold && !hold(next)) continue;
        at = next;
        trail.push(at);
    }
    return { trail, end: end.value };
}

function start(walk: ClickWalk, ground: StageGround, from: GroundPoint, to: GroundPoint, target?: { key: string; point: GroundPoint }) {
    const end = { value: null as ClickWalkEnd | null };
    const goal = walk.start(ground, from, to, { target, onEnd: e => (end.value = e) });
    return { end, goal };
}

/** Every frame's step is clear of every collider, judged by the ground's own body test. */
function trailClear(ground: StageGround, trail: GroundPoint[]): boolean {
    for (let i = 1; i < trail.length; i++) if (!ground.lineClear(trail[i - 1], trail[i])) return false;
    return true;
}

describe('ClickWalk', () => {
    it('walks round a wall to the clicked spot, never through it, and arrives on it', () => {
        const ground = field();
        const walk = new ClickWalk();
        const from = { x: 100, y: 30 };
        const to = { x: 100, y: 170 };
        const { end, goal } = start(walk, ground, from, to);
        expect(goal).toEqual(to);
        expect(walk.destination).toEqual(to);
        const walked = walkOut(walk, from, end);
        expect(walked.end).toBe('arrived');
        expect(walk.active).toBe(false);
        expect(trailClear(ground, walked.trail)).toBe(true);
        const last = walked.trail.at(-1)!;
        expect(Math.hypot(last.x - to.x, last.y - to.y)).toBeLessThanOrEqual(BALANCE.clickWalk.arrivePx);
        // It went round, not straight down: some frame stood beside the wall's end.
        expect(walked.trail.some(p => p.x < 40 || p.x > 160)).toBe(true);
    });

    it('takes the short way round: no longer than the straight line plus the detour the wall forces', () => {
        const ground = field();
        const walk = new ClickWalk();
        const from = { x: 60, y: 30 };
        const { end } = start(walk, ground, from, { x: 60, y: 170 });
        const walked = walkOut(walk, from, end);
        const length = walked.trail.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - walked.trail[i].x, p.y - walked.trail[i].y), 0);
        // Round the west end (x < 40 - 10 - slack): two legs out to x ~28 and back.
        const viaWest = 2 * Math.hypot(60 - 28, 70);
        expect(length).toBeLessThan(viaWest + 8);
    });

    it('a spot nobody can stand on walks to the nearest one that can be', () => {
        // A box, x 120..180 y 120..180, walled on all four sides.
        const box: GroundCollider[] = [
            { kind: 'rect', x: 120, y: 120, w: 60, h: 4 },
            { kind: 'rect', x: 120, y: 176, w: 60, h: 4 },
            { kind: 'rect', x: 120, y: 120, w: 4, h: 60 },
            { kind: 'rect', x: 176, y: 120, w: 4, h: 60 },
        ];
        const ground = field(box);
        const walk = new ClickWalk();
        const from = { x: 100, y: 30 };
        const inside = { x: 150, y: 140 };
        const { end, goal } = start(walk, ground, from, inside);
        expect(goal).toEqual(ground.nearest(inside));
        expect(ground.standable(goal)).toBe(true);
        const walked = walkOut(walk, from, end);
        expect(walked.end).toBe('arrived');
        expect(trailClear(ground, walked.trail)).toBe(true);
    });

    it('aims at the corner it is walking to, then the next, and at nothing once ended (the walker\'s step clamp reads it)', () => {
        const ground = field();
        const walk = new ClickWalk();
        expect(walk.aim).toBeNull();
        const { end } = start(walk, ground, { x: 100, y: 30 }, { x: 100, y: 170 });
        const firstCorner = walk.aim!;
        expect(firstCorner).not.toBeNull();
        expect(firstCorner).not.toEqual(walk.destination);
        // Reading it steers nothing: the walk is where it was.
        expect(walk.aim).toEqual(firstCorner);
        // Standing on the corner turns the aim to the next leg.
        walk.steer(firstCorner, STEP_PX, 0);
        expect(walk.aim).not.toEqual(firstCorner);
        walkOut(walk, walk.aim!, end);
        expect(end.value).toBe('arrived');
        expect(walk.aim).toBeNull();
    });

    it('cancels: no more steering, onCancel once, and never onEnd', () => {
        const ground = field();
        const walk = new ClickWalk();
        const onEnd = vi.fn();
        const onCancel = vi.fn();
        walk.start(ground, { x: 100, y: 30 }, { x: 100, y: 170 }, { onEnd, onCancel });
        expect(walk.steer({ x: 100, y: 30 }, STEP_PX, 0)).not.toBeNull();
        walk.cancel();
        walk.cancel();
        expect(walk.active).toBe(false);
        expect(walk.steer({ x: 100, y: 30 }, STEP_PX, 16)).toBeNull();
        expect(onCancel).toHaveBeenCalledTimes(1);
        expect(onEnd).not.toHaveBeenCalled();
    });

    it('a new click replaces the walk under way: the old one is cancelled, the new one steered', () => {
        const ground = field();
        const walk = new ClickWalk();
        const first = { onEnd: vi.fn(), onCancel: vi.fn() };
        walk.start(ground, { x: 100, y: 30 }, { x: 100, y: 170 }, first);
        walk.start(ground, { x: 100, y: 30 }, { x: 180, y: 30 });
        expect(first.onCancel).toHaveBeenCalledTimes(1);
        expect(first.onEnd).not.toHaveBeenCalled();
        const v = walk.steer({ x: 100, y: 30 }, STEP_PX, 0)!;
        expect(v.x).toBeCloseTo(1, 9);
        expect(v.y).toBeCloseTo(0, 9);
    });

    it('walks up to a target and ends in reach of it, well before its point', () => {
        const ground = field();
        const walk = new ClickWalk();
        const from = { x: 100, y: 30 };
        const keeper = { key: 'kecleon', point: { x: 100, y: 160 } };
        const { end } = start(walk, ground, from, keeper.point, keeper);
        expect(walk.targetKey).toBe('kecleon');
        const walked = walkOut(walk, from, end);
        expect(walked.end).toBe('reached');
        const last = walked.trail.at(-1)!;
        const d = Math.hypot(last.x - keeper.point.x, last.y - keeper.point.y);
        expect(d).toBeLessThanOrEqual(BALANCE.clickWalk.interactStopPx + STEP_PX);
        expect(d).toBeLessThanOrEqual(BALANCE.walkUpPromptRadiusPx);
        expect(trailClear(ground, walked.trail)).toBe(true);
    });

    it('a target the ground never gets in reach of ends short, as near as it could', () => {
        // A keeper at the bottom of a deep sealed pen: its nearest standable spot is outside the reach.
        const pen: GroundCollider[] = [{ kind: 'rect', x: 0, y: 100, w: 200, h: 100 }];
        const ground = field(pen);
        const walk = new ClickWalk();
        const from = { x: 100, y: 30 };
        const keeper = { key: 'deep', point: { x: 100, y: 190 } };
        const { end } = start(walk, ground, from, keeper.point, keeper);
        expect(walkOut(walk, from, end).end).toBe('short');
    });

    it('a body the route did not know about ends the walk once it has held the walker for stuckMs', () => {
        const ground = field([]);
        const walk = new ClickWalk();
        const from = { x: 20, y: 30 };
        const { end } = start(walk, ground, from, { x: 180, y: 30 });
        // An invisible post at x 100.
        const walked = walkOut(walk, from, end, p => p.x < 100);
        expect(walked.end).toBe('stuck');
        expect(walk.active).toBe(false);
    });

    it('…and a target is still used when the walker is held inside its reach', () => {
        const ground = field([]);
        const walk = new ClickWalk();
        const from = { x: 20, y: 30 };
        const target = { key: 'sign', point: { x: 140, y: 30 } };
        const { end } = start(walk, ground, from, target.point, target);
        expect(walkOut(walk, from, end, p => p.x < 100).end).toBe('reached');
    });
});

describe('ClickWalk on the shipped square', () => {
    const square = SHIPPED_OBSTACLES as ObstacleFixture;
    /** The shipped square's own default spawn (`HUB_DESCRIPTOR.spawnDefault`). */
    const spawn = { x: 300, y: 300 };
    const ground = stageGround({ width: square.mapWidth, height: square.mapHeight, colliders: square.colliders, home: spawn });
    const flood = reachGrid(square, spawn);

    it('stands the test spawn on the ground the reach flood reaches', () => {
        expect(ground.standable(spawn)).toBe(true);
        expect(onGround(flood, spawn)).toBe(true);
    });

    it.each([
        { name: 'north-west corner', to: { x: 60, y: 260 } },
        { name: 'north-east', to: { x: 880, y: 260 } },
        { name: 'a wall top (not standable)', to: { x: 60, y: 100 } },
        { name: 'the far south-east', to: { x: 900, y: 660 } },
    ])('walks to the $name over the real collision, every frame clear', ({ to }) => {
        const walk = new ClickWalk();
        const { end, goal } = start(walk, ground, spawn, to);
        expect(ground.standable(goal)).toBe(true);
        const walked = walkOut(walk, spawn, end);
        expect(walked.end).toBe('arrived');
        expect(trailClear(ground, walked.trail)).toBe(true);
        // …and the station-reach flood (the walker's real body, no slack) agrees with every leg's end.
        expect(onGround(flood, goal)).toBe(true);
    });
});

describe('isWalkPress', () => {
    const canvas = {};
    it('takes a left click, a right click and a tap on the canvas', () => {
        expect(isWalkPress({ button: 0, downElement: canvas }, canvas)).toBe(true);
        expect(isWalkPress({ button: 2, downElement: canvas }, canvas)).toBe(true);
        expect(isWalkPress({ button: 1, wasTouch: true, downElement: canvas }, canvas)).toBe(true);
    });

    it('refuses a middle click, and any press on something drawn over the canvas (HUD, chat, a dialog)', () => {
        expect(isWalkPress({ button: 1, downElement: canvas }, canvas)).toBe(false);
        expect(isWalkPress({ button: 0, downElement: { tagName: 'BUTTON' } }, canvas)).toBe(false);
        expect(isWalkPress({ button: 0, wasTouch: true, downElement: { tagName: 'DIV' } }, canvas)).toBe(false);
    });
});

describe('pickClickTarget', () => {
    const keeper = { key: 'shop', point: { x: 100, y: 100 }, box: { left: 88, top: 70, right: 112, bottom: 104 } };
    const sign = { key: 'poi:sign', point: { x: 160, y: 100 } };

    it('hits a sprite on its drawn box, and a bodiless walk-up near its point', () => {
        expect(pickClickTarget({ x: 90, y: 72 }, [keeper, sign])?.key).toBe('shop');
        expect(pickClickTarget({ x: 160 + BALANCE.clickWalk.targetHitRadiusPx - 1, y: 100 }, [keeper, sign])?.key).toBe('poi:sign');
    });

    it('is null on bare ground', () => {
        expect(pickClickTarget({ x: 130, y: 160 }, [keeper, sign])).toBeNull();
    });

    it('takes the one whose point is nearest when two are hit', () => {
        const near = { key: 'near', point: { x: 104, y: 100 } };
        expect(pickClickTarget({ x: 106, y: 100 }, [keeper, near])?.key).toBe('near');
    });

    it('hits a candidate across its own hit radius where it carries one (a painted board sized to its art)', () => {
        const board = { key: 'board', point: { x: 0, y: 0 }, hitRadiusPx: 24 };
        expect(pickClickTarget({ x: 0, y: -23 }, [board])?.key).toBe('board');
        expect(pickClickTarget({ x: 0, y: -25 }, [board])).toBeNull();
    });
});

describe('a walk-up with its own reach (owner playtest 2026-11-22, the square\'s bulletin board)', () => {
    const R = BALANCE.walkUpPromptRadiusPx;

    it('is offered only inside its reach, and nearest still wins inside it', () => {
        const board = { key: 'board', x: 0, y: 0, reachPx: 24 };
        const gate = { key: 'gate', x: 60, y: 0 };
        expect(nearestWithin(23, 0, R, [board])?.key).toBe('board');
        expect(nearestWithin(24, 0, R, [board])).toBeNull();
        expect(nearestWithin(40, 0, R, [board, gate])?.key).toBe('gate');
        expect(nearestWithin(10, 0, R, [board, gate])?.key).toBe('board');
    });

    it('never reaches further than the map radius, and a bad reach is the radius', () => {
        expect(walkUpReach({ reachPx: 99 }, R)).toBe(R);
        expect(walkUpReach({}, R)).toBe(R);
        expect(walkUpReach({ reachPx: 0 }, R)).toBe(R);
        expect(walkUpReach({ reachPx: Number.NaN }, R)).toBe(R);
    });

    it('a click walk stops inside it, so the arrival opens it', () => {
        expect(interactStop({})).toBe(BALANCE.clickWalk.interactStopPx);
        expect(interactStop({ reachPx: 24 })).toBe(24 - BALANCE.clickWalk.reachMarginPx);
        expect(interactStop({ reachPx: 24 })).toBeLessThan(24);
    });
});
