import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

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
 * keeps two-context P2P probes deploy-time rather than in the fleet suite —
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

async function waitForTestApi(page: Page): Promise<void> {
    await page.goto(APP_URL);
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 15000 });
}

async function assetsReachable(page: Page): Promise<boolean> {
    return page.evaluate(async () => {
        try {
            const url = (window as any).__pmdTestApi.assetUrl('feature/district/forest.png');
            const res = await fetch(url, { method: 'HEAD' });
            return res.ok;
        } catch {
            return false;
        }
    });
}

function playerPos(page: Page): Promise<{ x: number; y: number } | null> {
    return page.evaluate(() => (window as any).__pmdTestApi.playerPos());
}

function plotBase(page: Page): Promise<BaseReport> {
    return page.evaluate(() => (window as any).__pmdTestApi.plotBase());
}

/**
 * Walk toward a point in bursts until it is within `within` px, or the bursts
 * run out. Bursts rather than one long hold: the walker is frame-rate driven
 * and a single timed press overshoots on a fast box and stops short on a busy
 * one. One axis per burst, the larger error first — a diagonal into a tree
 * band wedges, and every camp has one.
 */
async function approach(
    page: Page,
    target: { x: number; y: number },
    within = 20,
    bursts = 24,
): Promise<{ x: number; y: number }> {
    let pos = (await playerPos(page)) ?? { x: 0, y: 0 };
    for (let i = 0; i < bursts; i++) {
        const dx = target.x - pos.x;
        const dy = target.y - pos.y;
        if (Math.hypot(dx, dy) <= within) break;
        const key =
            Math.abs(dx) > Math.abs(dy)
                ? dx > 0
                    ? 'ArrowRight'
                    : 'ArrowLeft'
                : dy > 0
                  ? 'ArrowDown'
                  : 'ArrowUp';
        await page.keyboard.down(key);
        await page.waitForTimeout(220);
        await page.keyboard.up(key);
        await page.waitForTimeout(60);
        pos = (await playerPos(page)) ?? pos;
    }
    return pos;
}

async function reachHub(page: Page): Promise<void> {
    await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'));
    await page.getByRole('option', { name: /^play$/i }).click();
    await page.waitForFunction(
        () => (window as any).__pmdTestApi.currentScene() === 'HubWorldScene',
        { timeout: 90_000 },
    );
}

async function openPlot(page: Page): Promise<void> {
    await page.evaluate(() => (window as any).__pmdTestApi.openPlot());
    await page.waitForFunction(
        () => (window as any).__pmdTestApi.currentScene() === 'PlotScene',
        { timeout: 60_000 },
    );
}

test.describe('the base stands on the ground you picked (doc 33 §3, W5a)', () => {
    test('pick the forest, walk to the door, and put something in the yard', async ({ page }) => {
        test.setTimeout(240_000); // quiz + hub staging + a painted camp + furniture art
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        await reachHub(page);

        // A cabin, so there is a house to walk into and a yard to decorate —
        // and the forest, picked the way the Wares row picks it.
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
        expect(Object.keys(base.anchors).sort()).toEqual(['door', 'sign', 'wares']);
        // Tier 1 is a house, and its art came off the objects manifest
        // (that it DREW is polled above, with the rest of the staging).
        expect(base.house).toBe('house');

        // The yard is the ground AROUND the door: radius 2 at tier 1, so a
        // 5×5 grid whose middle cell is the door's.
        expect([base.yard.w, base.yard.h]).toEqual([5, 5]);
        expect(base.yard.origin.x + 2 * 16 + 8).toBe(base.door!.x);
        expect(base.yard.origin.y + 2 * 16 + 8).toBe(base.door!.y);

        // ─── walk to the door ───
        const door = base.door!;
        const spawn = (await playerPos(page))!;
        await approach(page, { x: door.x, y: spawn.y });
        const at = await approach(page, { x: door.x, y: door.y + 24 });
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
            // The bottom-left of a 5×5 yard: clear of the house, which stands
            // in the middle of its own garden.
            api.homeEditor.cursor(0, 4);
            const ok = await api.homeEditor.place();
            const state = api.homeEditor.state();
            api.homeEditor.close();
            return { ok, announcement: state.announcement, placed: state.placed.length };
        });
        expect(placed.ok, `yard placement refused: ${placed.announcement ?? ''}`).toBe(true);
        expect(placed.placed).toBeGreaterThan(0);

        // Done restores the interior room at its doorway. Leave the room
        // before inspecting the yard's outdoor renderer and terrain mask.
        await page.waitForFunction(() => {
            const state = (window as any).__pmdTestApi.homeInteract();
            return state?.roomId === 'main' && !state.swallowed;
        }, { timeout: 30_000 });
        await page.keyboard.press('e');
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.currentScene() === 'PlotScene',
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

    test('visiting a base on another camp puts you on THEIR ground', async ({ page }) => {
        test.setTimeout(240_000);
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        await reachHub(page);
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
            expect([home.yard.w, home.yard.h]).toEqual([5, 5]);
        }).toPass({ timeout: 60_000 });
    });
});
