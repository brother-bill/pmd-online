import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { DUNGEON_ASSETS, enterDungeon } from '../helpers/boot';
import { type Tile, waitForLeaderAt, waitForPointerReady } from '../helpers/dungeon-turn';
import { TURN_PACING_RUN_SEED } from '../../src/testing/e2e-floor-seeds';

/**
 * The dungeon's pointer with a real mouse (#4540): a left click walks the
 * leader to a tile, and the right button held turns it without a step; a left
 * press meanwhile attacks that way (owner 2026-12-30). The browser sends that
 * second button no `pointerdown`, only a `mousedown`, which no unit spec shows.
 *
 * What only a browser can say is the seam: a `page.mouse` press is a real
 * mousedown on the real canvas, read by Phaser's own window and canvas
 * listeners, turned into game px by the live scale manager and into a tile by
 * the live camera, and the browser's own context menu is either opened or
 * not. Where a click goes, the path, what stops a walk and the face-only
 * branch are the engine's, and unit-tested without a browser:
 * `dungeon-click-walk.spec.ts` (the planner), `dungeon-pointer-walk.spec.ts`
 * (the scene's controller) and the leader's hooks in `dungeon-player`'s specs.
 * The tile → client px projection the presses aim with is
 * `__pmdTestApi.dungeonTileClientPoint`, whose maths (and its round trip
 * back through Phaser's input path) is `dungeon-pointer-hooks.spec.ts`.
 *
 * Nothing here is a stopwatch. A walk is counted in the engine's turns
 * (`dungeonState().turnNumber`), every wait is on state (`waitForPointerReady`,
 * `waitForLeaderAt`), and "did not move" is read after a count of drawn
 * frames, the suite's unit of "later".
 *
 * The floor is `TURN_PACING_RUN_SEED`'s: clear ground four tiles east and
 * west of the spawn (`src/testing/e2e-floor-seeds.ts`, held true by the
 * generator's `e2e-floor-seeds.spec.ts`). The lane each test uses is still
 * read off the live floor, so an item, a trap or a teammate standing in it
 * moves the test to another lane rather than turning it red.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

/** How far the click walk goes: "a few steps". */
const LANE_STEPS = 3;

/** Frames the leader is given to take a step it should not take. */
const STILL_FRAMES = 20;

const CARDINALS = [
    { dx: 1, dy: 0, name: 'right' },
    { dx: -1, dy: 0, name: 'left' },
    { dx: 0, dy: 1, name: 'down' },
    { dx: 0, dy: -1, name: 'up' },
] as const;

type Cardinal = (typeof CARDINALS)[number];

/** `__pmdTestApi.dungeonTileClientPoint`'s answer. */
interface ClientPoint {
    x: number;
    y: number;
    explored: boolean;
    onCanvas: boolean;
}

interface Lane {
    start: Tile;
    dir: Cardinal;
    goal: Tile;
    /** Where on the page the goal tile's centre is. */
    point: ClientPoint;
}

/** The leader's tile, facing and the turn counter, in one read. */
async function leaderState(page: Page): Promise<{ at: Tile; facing: string | null; turn: number }> {
    return page.evaluate(() => {
        const s = (window as any).__pmdTestApi.dungeonState();
        return { at: { ...s.player.position }, facing: s.leaderFacing, turn: s.turnNumber };
    });
}

/** Enter the pinned floor alone, and wait until a press on it will be taken. */
async function arriveOnFloor(page: Page): Promise<void> {
    await enterDungeon(page, 'tiny-woods', { seed: TURN_PACING_RUN_SEED });
    const runSeed = await page.evaluate(() => (window as any).__pmdTestApi.runState().runSeed);
    expect(runSeed, 'the hub started the run on its own seed').toBe(TURN_PACING_RUN_SEED);
    // The subject is the pointer, not a fight: a foe in view stops a walk
    // (`DungeonClickWalk`'s enemy-in-view rule), which is the planner's spec.
    await page.evaluate(() => (window as any).__pmdTestApi.clearEnemies());
    await waitForPointerReady(page);
}

/**
 * A straight lane of `LANE_STEPS` tiles from the leader, every tile of it
 * plain explored floor with nothing on it: no item (a pickup stops a walk),
 * no trap (a hidden one springs, a known one is refused), not the stairs, no
 * teammate, and its end on the canvas where a press reaches it. In a straight
 * cardinal lane the shortest path is the lane itself, so the walk is exactly
 * `LANE_STEPS` steps. Among the lanes that qualify, the one heading furthest
 * from the teammates, who follow the leader and could step into it.
 */
async function pickLane(page: Page): Promise<Lane | { refused: string }> {
    return page.evaluate(
        ({ steps, cardinals }) => {
            const api = (window as any).__pmdTestApi;
            const state = api.dungeonState();
            const start = { x: state.player.position.x, y: state.player.position.y };
            const key = (x: number, y: number) => `${x},${y}`;
            const taken = new Set<string>();
            for (const a of state.allies) taken.add(key(a.x, a.y));
            for (const i of api.floorItems().items) taken.add(key(i.x, i.y));
            for (const t of api.floorTraps().local) taken.add(key(t.x, t.y));
            for (const st of api.stairs()) taken.add(key(st.x, st.y));
            const reasons: string[] = [];
            let best: { lane: unknown; score: number } | null = null;
            for (const dir of cardinals) {
                let ok = true;
                for (let k = 1; k <= steps && ok; k++) {
                    const x = start.x + dir.dx * k;
                    const y = start.y + dir.dy * k;
                    const tile = api.tileAt(x, y);
                    const point = api.dungeonTileClientPoint(x, y);
                    if (!tile || tile.type !== 2 || !tile.walkableForLeader) reasons.push(`${dir.name}: (${x},${y}) not floor`);
                    else if (taken.has(key(x, y))) reasons.push(`${dir.name}: (${x},${y}) occupied`);
                    else if (!point?.explored) reasons.push(`${dir.name}: (${x},${y}) unexplored`);
                    else continue;
                    ok = false;
                }
                if (!ok) continue;
                const goal = { x: start.x + dir.dx * steps, y: start.y + dir.dy * steps };
                const point = api.dungeonTileClientPoint(goal.x, goal.y);
                if (!point?.onCanvas) {
                    reasons.push(`${dir.name}: the goal is under something`);
                    continue;
                }
                // Away from the teammates: the sum of their distances from the goal.
                const score = state.allies.reduce(
                    (sum: number, a: { x: number; y: number }) => sum + Math.max(Math.abs(a.x - goal.x), Math.abs(a.y - goal.y)),
                    0,
                );
                if (!best || score > best.score) best = { lane: { start, dir, goal, point }, score };
            }
            return best ? (best.lane as Lane) : { refused: reasons.join('; ') };
        },
        { steps: LANE_STEPS, cardinals: CARDINALS },
    );
}

/** Tile `(at + k·dir)`'s client point, or null when a press there would not reach the canvas. */
async function pointAt(page: Page, at: Tile, dir: { dx: number; dy: number }, k: number): Promise<ClientPoint | null> {
    const point: ClientPoint | null = await page.evaluate(
        ({ x, y }) => (window as any).__pmdTestApi.dungeonTileClientPoint(x, y),
        { x: at.x + dir.dx * k, y: at.y + dir.dy * k },
    );
    return point?.onCanvas ? point : null;
}

/** Wait for the leader's live facing to read `facing`. */
async function waitForFacing(page: Page, facing: string): Promise<void> {
    await page.waitForFunction(
        (want: string) => (window as any).__pmdTestApi.dungeonState().leaderFacing === want,
        facing,
        { timeout: 15_000 },
    );
}

/** `n` drawn frames of the real game loop, in one round trip. */
async function framesLater(page: Page, n: number): Promise<void> {
    await page.evaluate(
        (count: number) =>
            new Promise<void>(resolve => {
                let left = count;
                const tick = () => (--left <= 0 ? resolve() : requestAnimationFrame(tick));
                requestAnimationFrame(tick);
            }),
        n,
    );
}

test.describe('dungeon pointer: real mouse input', () => {
    test.describe.configure({ mode: 'serial' });

    test.beforeEach(async ({ game }) => {
        await game.skipWithoutAssets(DUNGEON_ASSETS);
        await arriveOnFloor(game.page);
    });

    test('a left click on an explored tile walks the leader there, one turn a step', async ({ game }) => {
        const { page } = game;
        const lane = await pickLane(page);
        if ('refused' in lane) throw new Error(`no clear lane of ${LANE_STEPS} from the spawn: ${lane.refused}`);
        expect(lane.point.explored).toBe(true);

        const before = await leaderState(page);
        expect(before.at).toEqual(lane.start);

        await page.mouse.click(lane.point.x, lane.point.y);
        const turnAfter = await waitForLeaderAt(page, lane.goal);

        expect(turnAfter - before.turn, 'turns spent on the walk').toBe(LANE_STEPS);
        // The walk ended there: the leader stays put with the prompt open.
        await framesLater(page, STILL_FRAMES);
        const after = await leaderState(page);
        expect(after.at).toEqual(lane.goal);
        expect(after.turn).toBe(turnAfter);
    });

    test('the right button held turns the leader toward the pointer, a left press then attacks, and no context menu opens', async ({ game }) => {
        const { page } = game;
        await page.evaluate(() => {
            const w = window as any;
            w.__pmdContextMenus = [] as { defaultPrevented: boolean; onCanvas: boolean }[];
            // Bubble phase on window: the canvas's own listener has run by now.
            // Kept on window so the test takes it off again: the page is the
            // worker's, shared with the tests after this one.
            w.__pmdContextMenuProbe = (event: MouseEvent) => {
                w.__pmdContextMenus.push({
                    defaultPrevented: event.defaultPrevented,
                    onCanvas: event.target instanceof HTMLCanvasElement,
                });
            };
            window.addEventListener('contextmenu', w.__pmdContextMenuProbe);
        });
        try {
            await turnAndAttackByRightButton(page);
        } finally {
            await page.evaluate(() => {
                const w = window as any;
                window.removeEventListener('contextmenu', w.__pmdContextMenuProbe);
                delete w.__pmdContextMenuProbe;
            });
        }
        const menus: { defaultPrevented: boolean; onCanvas: boolean }[] = await page.evaluate(() => {
            const w = window as any;
            const seen = w.__pmdContextMenus;
            delete w.__pmdContextMenus;
            return seen;
        });
        expect(menus.length, 'the right button raised no contextmenu event at all').toBeGreaterThan(0);
        expect(menus).toEqual(menus.map(() => ({ defaultPrevented: true, onCanvas: true })));
    });
});

/**
 * Right button down on one side of the leader, across to the other: the facing
 * follows the pointer, and the leader neither steps nor spends a turn. Then a
 * left press there, held: one attack, one turn, no step. Right up first, then
 * left: nothing more.
 */
async function turnAndAttackByRightButton(page: Page): Promise<void> {
    const before = await leaderState(page);
    expect(before.facing, 'no live leader facing').not.toBeNull();

    // A pair of opposite sides of the leader, both on the canvas, whose
    // second side is not the way it already faces: down on one, release
    // on the other, and the facing has to have changed.
    let side: Cardinal | null = null;
    let near: ClientPoint | null = null;
    let far: ClientPoint | null = null;
    for (const dir of CARDINALS) {
        const opposite = CARDINALS.find(c => c.dx === -dir.dx && c.dy === -dir.dy)!;
        if (opposite.name === before.facing) continue;
        near = await pointAt(page, before.at, dir, 2);
        far = await pointAt(page, before.at, opposite, 2);
        if (near && far) {
            side = dir;
            break;
        }
    }
    if (!side || !near || !far) throw new Error('no two opposite sides of the leader are on the canvas');
    const from = side;
    const opposite = CARDINALS.find(c => c.dx === -from.dx && c.dy === -from.dy)!;

    await page.mouse.move(near.x, near.y);
    await page.mouse.down({ button: 'right' });
    await waitForFacing(page, from.name);
    await page.mouse.move(far.x, far.y, { steps: 4 });
    await waitForFacing(page, opposite.name);

    // Nothing walked: given frames to take a step, the leader took none.
    await framesLater(page, STILL_FRAMES);
    const after = await leaderState(page);
    expect(after.facing).toBe(opposite.name);
    expect(after.facing).not.toBe(before.facing);
    expect(after.at).toEqual(before.at);
    expect(after.turn).toBe(before.turn);

    await page.mouse.down({ button: 'left' });
    await page.waitForFunction(turn => (window as any).__pmdTestApi.dungeonState().turnNumber > turn, before.turn);
    await framesLater(page, STILL_FRAMES);
    await page.mouse.up({ button: 'right' });
    await page.mouse.up({ button: 'left' });
    await framesLater(page, STILL_FRAMES);
    const attacked = await leaderState(page);
    expect(attacked.turn - before.turn, 'turns the held left button spent').toBe(1);
    expect(attacked.at).toEqual(before.at);
    expect(attacked.facing).toBe(opposite.name);
}
