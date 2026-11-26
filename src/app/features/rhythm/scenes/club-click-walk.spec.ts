import { describe, expect, it } from 'vitest';

import { BALANCE } from '../../../shared/config/balance.config';
import { ClickWalk } from '../../../core/scenes/district-kit/click-walk';
import type { ClickWalkEnd } from '../../../core/scenes/district-kit/click-walk';
import type { GroundPoint } from '../../../shared/lib/cutscene-stage/stage-ground';
import { CLUB_BAR, CLUB_WALK } from '../config/rhythm.config';
import { clubWalkBounds } from './club-stage';
import {
    clubCounterCollider,
    clubGround,
    clubGroundColliders,
    clubTargetInReach,
    pickClubClickTarget,
} from './club-click-walk';

/**
 * Click to walk on the Stadium floor (owner 2026-11-26), over the room's
 * real geometry: `CLUB_WALK`'s box, the bar's counter and a ×3 body. The
 * walker is a point moved by the real `ClickWalk`'s steering, one frame at a
 * time at the walker's own pace in this room, the way `HubWorldPlayer.update`
 * moves it (its half is pinned in `HubWorldPlayer.spec.ts`). The scene's
 * wiring (the press, the gates, the arrival) is `club-click-walk-scene.spec.ts`.
 */

const STAGE = { width: 1920, height: 1080 };
const SCALE = CLUB_WALK.scale;
const BOUNDS = clubWalkBounds(CLUB_WALK, SCALE);
const COUNTER = clubCounterCollider(CLUB_BAR);
const SPAWN = { x: CLUB_WALK.spawnX, y: CLUB_WALK.spawnY };
const FRAME_MS = 1000 / 60;
/** The walker's walk in this room: the square's pace times the scale (`HubWorldPlayer.paceScale`). */
const STEP_PX = BALANCE.walkerWalkPxPerSecond * SCALE * (FRAME_MS / 1000);

/** The walker's 48×48 feet box at a sprite position: centred on x, top on y. */
function feet(at: GroundPoint): { left: number; right: number; top: number; bottom: number } {
    const half = 8 * SCALE;
    return { left: at.x - half, right: at.x + half, top: at.y, bottom: at.y + 2 * half };
}

/** Walk a point along the click walk until it ends, as the walker would. */
function walk(walker: ClickWalk, from: GroundPoint): { at: GroundPoint; end: ClickWalkEnd | null; path: GroundPoint[] } {
    let at = { ...from };
    let end: ClickWalkEnd | null = null;
    const path: GroundPoint[] = [at];
    for (let frame = 0, now = 0; frame < 2000 && walker.active; frame++, now += FRAME_MS) {
        const steer = walker.steer(at, STEP_PX, now);
        if (!steer) break;
        at = { x: at.x + steer.x * STEP_PX, y: at.y + steer.y * STEP_PX };
        path.push(at);
    }
    end = lastEnd;
    return { at, end, path };
}
let lastEnd: ClickWalkEnd | null = null;
const onEnd = (end: ClickWalkEnd) => {
    lastEnd = end;
};

describe('the Stadium floor as a click walk sees it', () => {
    const ground = clubGround(STAGE, BOUNDS, [COUNTER], SPAWN, SCALE);

    it('is the walk box: the walker can stand where it spawns, and not past an edge of the box', () => {
        expect(ground.standable(SPAWN)).toBe(true);
        expect(ground.standable({ x: 700, y: BOUNDS.y - 10 })).toBe(false);
        expect(ground.standable({ x: BOUNDS.x + BOUNDS.width + 10, y: 900 })).toBe(false);
        // The feet box is 48 tall: a sprite 30 px above the box's bottom puts its feet through it.
        expect(ground.standable({ x: 700, y: BOUNDS.y + BOUNDS.height - 30 })).toBe(false);
    });

    it('has the counter as its one solid inside the box', () => {
        const colliders = clubGroundColliders(STAGE, BOUNDS, [COUNTER]);
        expect(colliders).toContain(COUNTER);
        expect(ground.standable({ x: CLUB_BAR.x + CLUB_BAR.width / 2, y: CLUB_BAR.y + 20 })).toBe(false);
    });

    it('walks a click on bare floor to the spot, in straight steps at the room\'s pace', () => {
        const walker = new ClickWalk();
        lastEnd = null;
        const spot = { x: 1100, y: 800 };
        const goal = walker.start(ground, SPAWN, spot, { onEnd });
        expect(goal).toEqual(spot);
        const { at, end } = walk(walker, SPAWN);
        expect(end).toBe('arrived');
        expect(Math.hypot(at.x - spot.x, at.y - spot.y)).toBeLessThanOrEqual(BALANCE.clickWalk.arrivePx);
    });

    it('walks round the counter, never through it, to the floor behind its far end', () => {
        const walker = new ClickWalk();
        lastEnd = null;
        // Under the counter's left end, then over to the right of the box: the
        // counter hangs down into the floor band between them.
        const from = { x: CLUB_BAR.x - 60, y: BOUNDS.y + 4 * SCALE };
        const to = { x: CLUB_BAR.x + CLUB_BAR.width - 20, y: CLUB_BAR.y + CLUB_BAR.height + 12 };
        const home = clubGround(STAGE, BOUNDS, [COUNTER], from, SCALE);
        walker.start(home, from, to, { onEnd });
        const { end, path } = walk(walker, from);
        expect(end).toBe('arrived');
        const counter = { left: COUNTER.x, right: COUNTER.x + COUNTER.w, top: COUNTER.y, bottom: COUNTER.y + COUNTER.h };
        for (const at of path) {
            const box = feet(at);
            const overlaps = box.right > counter.left && box.left < counter.right && box.bottom > counter.top && box.top < counter.bottom;
            expect(overlaps, `feet at (${at.x.toFixed(1)},${at.y.toFixed(1)}) inside the counter`).toBe(false);
        }
    });

    it('walks a click off the floor (the back wall) to the nearest spot on it', () => {
        const walker = new ClickWalk();
        lastEnd = null;
        const goal = walker.start(ground, SPAWN, { x: 900, y: 300 }, { onEnd });
        expect(ground.standable(goal)).toBe(true);
        expect(goal.y).toBeGreaterThanOrEqual(BOUNDS.y);
        // Within the ground's slack (2 px a side) and one grid step (4 px) of the box's top, times the scale.
        expect(goal.y).toBeLessThanOrEqual(BOUNDS.y + (2 + 4) * SCALE);
    });

    it('walks a click on the doorway up to it, ending where its prompt is offered', () => {
        const walker = new ClickWalk();
        lastEnd = null;
        const door = { x: 210, y: 1000 };
        walker.start(ground, SPAWN, door, { target: { key: 'leave', point: door }, onEnd });
        const { at, end } = walk(walker, SPAWN);
        expect(end).toBe('reached');
        expect(clubTargetInReach(at, door, SCALE)).toBe(true);
    });
});

describe('what a press on the Stadium floor means', () => {
    const star = { id: 'dance', point: { x: 820, y: 720 }, box: { left: 760, top: 470, right: 880, bottom: 620 } };
    const barfly = { id: 'barfly', point: { x: 1540, y: 900 }, box: { left: 1500, top: 790, right: 1580, bottom: 890 } };
    const bar = {
        id: 'bar',
        point: { x: 1670, y: 800 },
        box: { left: CLUB_BAR.x, top: CLUB_BAR.y - 130, right: CLUB_BAR.x + CLUB_BAR.width, bottom: CLUB_BAR.y + CLUB_BAR.height },
    };

    it('is a body when it lands on one, before an area it also lands on', () => {
        // The barfly's box overlaps the counter's here.
        const overBoth = { ...barfly, box: { ...barfly.box, top: CLUB_BAR.y } };
        expect(pickClubClickTarget({ x: 1540, y: 760 }, [overBoth], [bar], SCALE)?.key).toBe('barfly');
        expect(pickClubClickTarget({ x: 820, y: 540 }, [star, barfly], [bar], SCALE)?.key).toBe('dance');
    });

    it('is an area when no body has it, and bare floor otherwise', () => {
        expect(pickClubClickTarget({ x: 1700, y: 650 }, [star, barfly], [bar], SCALE)?.key).toBe('bar');
        expect(pickClubClickTarget({ x: 400, y: 850 }, [star, barfly], [bar], SCALE)).toBeNull();
    });

    it('hits a bodiless target near its point, within the outdoor radius times the scale', () => {
        const point = { id: 'dance', point: { x: 820, y: 720 }, box: null };
        const radius = BALANCE.clickWalk.targetHitRadiusPx * SCALE;
        expect(pickClubClickTarget({ x: 820 + radius - 1, y: 720 }, [point], [], SCALE)?.key).toBe('dance');
        expect(pickClubClickTarget({ x: 820 + radius + 1, y: 720 }, [point], [], SCALE)).toBeNull();
    });

    it('uses a target from wherever the [E] prompt would offer it', () => {
        const reach = BALANCE.walkUpPromptRadiusPx * SCALE;
        expect(clubTargetInReach({ x: 0, y: 0 }, { x: reach - 1, y: 0 }, SCALE)).toBe(true);
        expect(clubTargetInReach({ x: 0, y: 0 }, { x: reach, y: 0 }, SCALE)).toBe(false);
    });
});
