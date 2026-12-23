import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { leanUntilParked } from '../helpers/hold-walk';
import { type Point, walkerRested, waitForPlayerControl } from '../helpers/walk';

/**
 * A base on real ground (design doc 33 §3, W5a).
 *
 * W5a retired `plot.json` — the painted west road with three model-home
 * silhouettes on it — and put the base on one of PMD's friend-area camps,
 * chosen by the player. Everything that changed is either data (the
 * descriptors, the snapshot fields, the yard's radius) or geometry (the four
 * authored points on each map), and all of that is covered by unit specs
 * that can read the real maps offline.
 *
 * What NO unit spec can cover is the thing that actually had to be built:
 * the plot scene now picks its map from a save read BETWEEN `preload` and the
 * first `add.image`, runs Phaser's loader itself mid-`create`, and draws a
 * structure whose door is the yard's centre cell. That is a Phaser lifecycle
 * question, so it is asked here, by walking it:
 *
 *   pick the forest → arrive from the square → walk to the door →
 *   open the editor → put a piece down in the yard → check it is saved.
 *
 * …and then the other half of doc 33 §3's promise: a visit to a base on a
 * DIFFERENT camp puts you on THEIR ground. That is driven through a model
 * home (`model-homes.ts` gives each of the three a camp), because doc 23 §10
 * keeps two-context P2P probes deploy-time rather than in the everyday suite —
 * and the visit path treats a model home exactly as it treats a peer's
 * snapshot, which is the whole reason model homes exist.
 *
 * Canvas + CDN test, so it skips itself when the asset host is unreachable,
 * like the rest of the canvas suite.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

interface BaseReport {
    terrain: string;
    bgm: string;
    water: boolean;
    house: string | null;
    houseDrawn: boolean;
    door: { x: number; y: number } | null;
    anchors: Record<string, { x: number; y: number }>;
    yard: { origin: { x: number; y: number }; w: number; h: number; blocked: number; placed: number };
}



function playerPos(page: Page): Promise<{ x: number; y: number } | null> {
    return page.evaluate(() => (window as any).__pmdTestApi.playerPos());
}

function plotBase(page: Page): Promise<BaseReport> {
    return page.evaluate(() => (window as any).__pmdTestApi.plotBase());
}

type Axis = 'x' | 'y';

/**
 * Rendered frames the walker may stand still, key down, before a hold gives
 * up on its line. A runaway guard in the walker's own unit, not a budget: a
 * body that is moving at all changes its rounded position well inside this
 * on any clock (a frame at `simSecondsPerSecond: 0.19` and 4fps still moves
 * it ~8px), so only a collider or a stolen input ever reaches it.
 */
const STILL_FRAMES = 30;

/** Holds one leg may take before it is called stuck — again a guard, not a budget. */
const MAX_HOLDS = 8;

interface Hold {
    /** Where the walker came to REST after the key went up. */
    rest: Point;
    /** True when it stood still against something before reaching the line. */
    blocked: boolean;
}

/**
 * Hold one arrow key until the walker crosses `line` on `axis` (heading
 * `dir`), then let go, and say where it came to rest.
 *
 * The release is decided IN the page, on every rendered frame
 * (`waitForFunction`'s `raf` polling), against the real body position — not
 * after a duration. The key is still a real, trusted press, and it goes up
 * before anything else is asked of the page.
 */
async function holdPast(page: Page, axis: Axis, line: number, dir: 1 | -1): Promise<Hold> {
    const key = axis === 'x' ? (dir > 0 ? 'ArrowRight' : 'ArrowLeft') : dir > 0 ? 'ArrowDown' : 'ArrowUp';
    await page.evaluate(() => {
        (window as any).__baseTerrainHold = { last: null, still: 0, blocked: false };
    });
    await page.keyboard.down(key);
    try {
        await page.waitForFunction(
            (arg) => {
                const at = (window as any).__pmdTestApi.playerPos();
                if (at && arg.dir * (at[arg.axis] - arg.line) >= 0) return true;
                const hold = (window as any).__baseTerrainHold;
                const here = at ? `${at.x},${at.y}` : null;
                hold.still = here !== null && here === hold.last ? hold.still + 1 : 0;
                hold.last = here;
                hold.blocked = hold.still >= arg.stillFrames;
                return hold.blocked;
            },
            { axis, line, dir, stillFrames: STILL_FRAMES },
            { polling: 'raf', timeout: 0 },
        );
    } finally {
        await page.keyboard.up(key);
    }
    const blocked = await page.evaluate(() => (window as any).__baseTerrainHold.blocked as boolean);
    const rest = (await walkerRested(page)) ?? (await playerPos(page));
    if (!rest) throw new Error(`the walker vanished holding ${key} toward ${axis}=${line}`);
    return { rest, blocked };
}

/**
 * Walk one axis to within `tolerance` of `target`, approaching from the
 * `home` side, in condition-released holds that measure — and then lead —
 * the walker's carry.
 *
 * This replaced timed 220ms bursts (CI run 39670517283). A timed hold is not
 * 220ms of walking: `keyboard.down` → `waitForTimeout` → `keyboard.up` are
 * three client round trips, and on the loaded 2-CPU runner each took
 * ~150ms, so the key was really down ~550ms and every burst walked ~95px.
 * That loop aimed at a 40px window (`within = 20` either side), so it stepped
 * clean over it — 296 → 200 → 296 → 198… — for all 24 of its bursts, and the
 * test read whichever side the last one landed on: "stopped at 294,211, door
 * at 228,204". How far a press carries the walker is a property of the
 * host, and on that host the shortest press was wider than the window.
 *
 * Releasing on the position does not make that go away by itself: the
 * release is seen up to a frame late and the key-up is one more round trip,
 * and the walker keeps walking through both. So:
 *
 * - every APPROACH measures its carry — how far past its release line the
 *   walker came to rest — on this host, this run. Only approaches count:
 *   they head into the open yard, while a back-off can run into the map's
 *   edge and read short (the yard's south edge stopped one 60px into a
 *   100px carry under injected latency), and a hold that stalled before its
 *   line says nothing about carry at all;
 * - the next approach lets go the middle of the carries seen so far EARLY,
 *   so it comes to rest inside the window for any of them;
 * - and an approach is only made from beyond that release point on the
 *   home side. Closer than that, or past the target, no press is short
 *   enough to stop in the window, so the walker first backs off — toward
 *   home, the side it arrived on — rather than bouncing over the target at
 *   its shortest step, which is exactly what the old loop did.
 *
 * Bounded by holds (`MAX_HOLDS`) and, inside a hold, by frames
 * (`STILL_FRAMES`) — never by a clock. Fails loud, with the trail.
 */
async function walkAxis(
    page: Page,
    axis: Axis,
    target: number,
    home: 1 | -1,
    tolerance: number,
): Promise<Point> {
    let at = (await walkerRested(page)) ?? (await playerPos(page));
    if (!at) throw new Error(`no walker to walk ${axis}=${target} with`);
    const trail: string[] = [`(${at.x},${at.y})`];
    const carries: number[] = [];
    for (let hold = 0; hold < MAX_HOLDS; hold++) {
        if (Math.abs(target - at[axis]) <= tolerance) return at;
        // How far out on the home side to let go of an approach.
        const lead = carries.length ? (Math.min(...carries) + Math.max(...carries)) / 2 : 0;
        const out = home * (at[axis] - target);
        const backOff = out <= lead;
        const dir: 1 | -1 = backOff ? home : home > 0 ? -1 : 1;
        const line = target + home * (backOff ? lead + tolerance : lead);
        const { rest, blocked } = await holdPast(page, axis, line, dir);
        if (!backOff && !blocked) carries.push(Math.max(0, dir * (rest[axis] - line)));
        at = rest;
        trail.push(`${backOff ? 'back' : 'in'} (${at.x},${at.y})${blocked ? ' blocked' : ''}`);
    }
    throw new Error(
        `never settled within ${tolerance}px of ${axis}=${target} in ${MAX_HOLDS} holds: ` +
            `${trail.join(' → ')}; carries ${carries.join(', ')}`,
    );
}

/**
 * The column the walk to the forest's door goes up: a sprite x from which
 * holding Up ends on the doorstep, (x, 204), against the house.
 *
 * The forest's tier-1 colliders (`plotPropColliders`, the same boxes the
 * scene stands up): the house's ground is x 181 to 275 with its front on
 * the door line (y 204), and the camp's campfire is x 255 to 265, y 247 to
 * 257. The 16px feet box is centered on the sprite, so the walk up meets
 * the house front from any x of 189 to 267, and the campfire first from any
 * x of 248 to 272. The column that reaches the door is therefore x 189 to
 * 247, and this is its middle: the x leg's 20px window, 198 to 238, keeps
 * 9px of it on each side. Aimed at the door's own x (228) the window was 208
 * to 248, and the deploy gate's runner (Build Site Images run 45950466151,
 * 2026-11-27) stopped the leg at 248, 1px into the campfire's column, so
 * the walk up parked on the campfire at (248,257).
 */
const DOOR_COLUMN_X = 218;

/**
 * The row the walk west to `DOOR_COLUMN_X` goes along: the forest's arrival
 * row until its re-lay for the 19×19 yard (1074dd4e6, #6142) moved the spawn
 * 80px south, to (350,384). There the Sudowoodo stall (`WARES_STALLS.forest`,
 * (284,404), its box x 260 to 308, y 390 to 422) is beside the arrival, and
 * the 16px feet box reaches 392 on the spawn row, so a walk west along it
 * stops on the stall at x 316. So the walk goes north first, to this row:
 * the leg's 20px window, 284 to 324, keeps the feet box clear of the stall
 * (from y 382 up) and of the campfire (y 247 to 257, so from y 266 down),
 * and the column at the spawn's x (350) is open between them.
 */
const WEST_ROW_Y = 304;

async function openPlot(page: Page): Promise<void> {
    await page.evaluate(() => (window as any).__pmdTestApi.openPlot());
    await page.waitForFunction(
        () => (window as any).__pmdTestApi.currentScene() === 'PlotScene',
        undefined,
        { timeout: 60_000 },
    );
}

/*
 * Serial, over the ONE page this worker booted.
 *
 * `fullyParallel` would otherwise be free to spread these tests across
 * workers, and each worker that takes one pays a full Phaser boot for it —
 * which is the cost `helpers/fixtures.ts` exists to stop paying. Serial keeps
 * the file on one boot, and `resetGame` between tests is what makes that safe.
 */
test.describe.configure({ mode: 'serial' });

test.describe('the base stands on the ground you picked (doc 33 §3, W5a)', () => {
    test('pick the forest, walk to the door, and put something in the yard', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets(['feature/district/forest.png']);

        // A cabin, so there is a house to walk into and a yard to decorate —
        // and the forest, picked the way the Ground row picks it.
        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.setHomeTier(1);
            await api.pickTerrain('forest');
        });

        await openPlot(page);

        // ─── the camp is the one that was picked ───
        let base!: BaseReport;
        await expect(async () => {
            base = await plotBase(page);
            expect(base?.terrain).toBe('forest');
            expect(base?.door).toBeTruthy();
            // The structure is resolved in `onDistrictCreate`, a beat after
            // the map is read — so this is what "staged" means here, and
            // polling for it keeps the walk below off a half-built scene
            // rather than sleeping past one.
            expect(base?.house).toBeTruthy();
            // …and `houseDrawn` is polled WITH it, not asserted after it.
            // The two are a decision and a CDN fetch: `createStructure` sets
            // `structure` (which is what `house` reports) synchronously and
            // only flips `houseDrawn` after `sheetLoader.ensureLoaded` has
            // pulled the sheet and the sprite is on the display list. On a
            // runner whose clock reported `fps: 4` that gap is seconds long,
            // and a bare `expect(base.houseDrawn).toBe(true)` below was
            // asserting the fetch had finished rather than that it happened
            // (CI run 35681506996, red on every retry, green here at 2 and 4
            // workers). Polling asserts exactly the same fact and lets the
            // fetch take the time it takes.
            expect(base?.houseDrawn).toBe(true);
        }).toPass({ timeout: 40_000 });

        // The camp's own music, not the old west road's Rescue Team Base.
        expect(base.bgm).toBe('blue_rescue_team/1-17-friend-area-forest');
        // The forest has no water, so no pond station stands on it (the
        // picker's copy is where the player is told where it went).
        expect(base.water).toBe(false);
        expect(base.anchors).toHaveProperty('door');
        expect(base.anchors).toHaveProperty('sign');
        expect(base.anchors).not.toHaveProperty('pond');
        // The friend plots (ticket #2018) are rows of the road sign's menu, not
        // signposts of their own (owner 2026-11-24): no slot is a walk-up.
        expect(Object.keys(base.anchors).filter((key) => key.startsWith('plot-'))).toEqual([]);
        // Tier 1 is a house, and its art came off the objects manifest
        // (that it DREW is polled above, with the rest of the staging).
        expect(base.house).toBe('house');

        // The yard is the ground AROUND the door: radius 3 at tier 1 (#4606),
        // so a 7×7 grid whose middle cell is the door's.
        expect([base.yard.w, base.yard.h]).toEqual([7, 7]);
        expect(base.yard.origin.x + 3 * 16 + 8).toBe(base.door!.x);
        expect(base.yard.origin.y + 3 * 16 + 8).toBe(base.door!.y);

        // ─── walk to the door ───
        // One axis at a time — a diagonal into a tree band wedges, and every
        // camp has one: north off the arrival to a row clear of the stall
        // (`WEST_ROW_Y`), along it to a column that leads to the door
        // (`walkAxis`), then straight up it until the house stops the walker
        // on its doorstep. The column is the forest's own geometry, so the
        // walk lands by collision, not by a band: see `DOOR_COLUMN_X`.
        const door = base.door!;
        expect(door, 'the forest door the column below is measured from').toEqual({ x: 228, y: 204 });
        await waitForPlayerControl(page);
        const spawn = (await walkerRested(page))!;
        const row = await walkAxis(page, 'y', WEST_ROW_Y, spawn.y >= WEST_ROW_Y ? 1 : -1, 20);
        const column = await walkAxis(page, 'x', DOOR_COLUMN_X, row.x >= DOOR_COLUMN_X ? 1 : -1, 20);
        const at = await leanUntilParked(page, 'ArrowUp', 'up to the house front');
        expect(at.x, `still in the door's column, from ${column.x}`).toBe(column.x);
        expect(at.y, 'parked on the doorstep, against the house').toBe(door.y);
        expect(
            Math.hypot(at.x - door.x, at.y - door.y),
            `stopped at ${Math.round(at.x)},${Math.round(at.y)}, door at ${door.x},${door.y}`,
        ).toBeLessThan(56);

        // The prompt the scene resolved: the door, not the stall or the sign.
        await expect(async () => {
            const live = await page.evaluate(() =>
                (window as any).__pmdTestApi.districtStations(),
            );
            expect(live?.prompt).toBe('door');
        }).toPass({ timeout: 15_000 });

        // ─── open the editor and put a piece down in the yard ───
        // Through the door (the real `enterInterior`, fade and all) — the
        // editor only opens on a real room, never over a tent.
        await expect(async () => {
            expect(
                await page.evaluate(() => (window as any).__pmdTestApi.openPlotHouse()),
            ).toBe(true);
        }).toPass({ timeout: 40_000 });

        const placed = await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            // Own a piece to put down, then edit the YARD room rather than
            // the cabin: the yard is the room W5a changed the shape of.
            // Tier 1 has one interior room, so the yard is room index 1.
            await api.addToBag('flowerbed', 1);
            await api.homeEditor.open();
            api.homeEditor.room(1);
            api.homeEditor.select('flowerbed');
            // The ground a 5×5 yard's bottom-left cell was, (1,5) on the 7×7
            // one (#4606): clear of the house, which stands in the middle of
            // its own garden.
            api.homeEditor.cursor(1, 5);
            const ok = await api.homeEditor.place();
            const state = api.homeEditor.state();
            api.homeEditor.close();
            return { ok, announcement: state.announcement, placed: state.placed.length };
        });
        expect(placed.ok, `yard placement refused: ${placed.announcement ?? ''}`).toBe(true);
        expect(placed.placed).toBeGreaterThan(0);

        // Done restores the interior room at its doorway, a beat after the
        // editor names it: `swallowed` holds until that room is staged and
        // the walker stands on its door, where E leaves. Leave the room
        // before inspecting the yard's outdoor renderer and terrain mask.
        await page.waitForFunction(() => {
            const state = (window as any).__pmdTestApi.homeInteract();
            return state?.roomId === 'main' && !state.swallowed;
        }, undefined, { timeout: 30_000 });
        await page.keyboard.press('e');
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.currentScene() === 'PlotScene',
            undefined,
            { timeout: 30_000 },
        );

        // …and the scene drew it on the camp, on the ground around the house.
        await expect(async () => {
            const after = await plotBase(page);
            expect(after.yard.placed).toBeGreaterThan(0);
        }).toPass({ timeout: 20_000 });

        // The ground itself vetoes some of that grid — the house is standing
        // in the middle of it — and the editor says so per cell rather than
        // dead-clicking (`not-your-ground`).
        expect((await plotBase(page)).yard.blocked).toBeGreaterThan(0);
    });

    test('visiting a base on another camp puts you on THEIR ground', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets(['feature/district/forest.png']);

        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.setHomeTier(1);
            await api.pickTerrain('forest');
        });
        await openPlot(page);
        await expect(async () => {
            const home = await plotBase(page);
            expect(home?.terrain).toBe('forest');
            expect(home?.house).toBeTruthy();
        }).toPass({ timeout: 40_000 });

        // Chansey's model home is on the garden (model-homes.ts). A visit is
        // a scene restart now, because the host's base is a different MAP —
        // which is the whole thing this case exists to prove.
        // ONCE, then poll: the visit restarts the scene, and re-issuing it
        // on every retry would restart it again and the poll would never see
        // a settled camp.
        const state = await page.evaluate(() =>
            (window as any).__pmdTestApi.visitHome('model:chansey'),
        );
        expect(state.status).toBe('ready');
        await expect(async () => {
            const visited = await plotBase(page);
            expect(visited?.terrain).toBe('garden');
            expect(visited?.house).toBeTruthy();
        }).toPass({ timeout: 60_000 });

        // Their tier, their structure, their yard grid — and ours untouched
        // underneath, which is what going home proves.
        const visited = await plotBase(page);
        expect(visited.house).toBe('house');
        expect([visited.yard.w, visited.yard.h]).toEqual([7, 7]);

        await page.evaluate(() => (window as any).__pmdTestApi.leaveHomeVisit());
        // Same rule coming back: one call, then poll for the camp to settle.
        await expect(async () => {
            const home = await plotBase(page);
            expect(home?.terrain).toBe('forest');
            expect([home.yard.w, home.yard.h]).toEqual([7, 7]);
        }).toPass({ timeout: 60_000 });
    });
});
