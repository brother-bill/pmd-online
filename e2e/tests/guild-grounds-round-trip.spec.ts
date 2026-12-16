import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { enterNorth } from '../helpers/boot';
import { advanceReadyLine } from '../helpers/tutorial-story';
import { BALANCE } from '@pmd-app/shared/config/balance.config';
import { expectReadableAtZoom, expectReadableWorldText } from '../helpers/readable-text';
import { playerPos, waitForPlayerControl, walkIntoExit } from '../helpers/walk';

/**
 * The north road goes both ways, and the dojo is up it (doc 32 §2–§4, H2).
 *
 * The unit specs cover the numbers — every Guild Grounds station is walkable
 * from `spawn-south`, none of them closer than 64px, the descriptor mounts the
 * right painting — and, since 2026-09-22, the WALKS this spec used to make:
 * the square's spawn up into the north road (`hub-station-reach.spec.ts`),
 * the south lane and cross lane to the dojo with Marowak's prompt up, and
 * the way back down through the 48px gap into the road home
 * (`district-lane-reach.spec.ts`). Each leg is asserted there against the
 * shipped collider layer, with this spec's own waypoints.
 *
 * What is left is what only exists while the game is running:
 *
 * 1. the district comes up at all — a scene whose map, stations, 29 NPCs and
 *    48 decorations all load off the CDN — and puts the player at the carved
 *    south opening, at the districts' zoom;
 * 2. a station that MOVED still opens, gate and all. The dojo is the one with
 *    a Gate, so it is the one worth opening — through `openDistrictStation`,
 *    which runs the scene's REAL handler (the walk-up that would have got
 *    there is the unit spec's);
 * 3. the road home fires on a walked-INTO-it intent check and lands at
 *    `spawn-north` rather than cold-starting the player in the middle of the
 *    square. The arrival point is already inside the exit rect, so this is
 *    one held key rather than a walk — and standing there through (1) and
 *    (2) without being sent home is the other half of the same rule.
 *
 * The road OUT is `openRoad` (`enterNorth`). "Held up against the rect with
 * intent" on the square's side is the same `maybeDepart` the road home runs,
 * and `landing-round-trip` still walks the square's south road into it.
 *
 * Canvas + CDN test, so it skips itself when the asset host is unreachable,
 * like the rest of the canvas suite.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

/** Hub spawn — the cold-start point the way home must NOT land on. */
const HUB_SPAWN = { x: 300, y: 300 };
/** `HUB_ROADS.north.returnSpawn` — where coming back down the road lands. */
const NORTH_RETURN = { x: 506, y: 96 };
/** The Guild Grounds' `spawn-south` point, in the carved south opening. */
const SPAWN_SOUTH = { x: 160, y: 672 };

function currentScene(page: Page): Promise<string | null> {
    return page.evaluate(() => (window as any).__pmdTestApi.currentScene());
}

/** The guild hall's `spawn` point (`guild-hall.json`), at the front of the room: the foot of the stairs. */
const HALL_SPAWN = { x: 352, y: 300 };

function waitForScene(page: Page, key: string): Promise<unknown> {
    return page.waitForFunction(
        expected => (window as any).__pmdTestApi.currentScene() === expected,
        key,
        { timeout: 30_000 },
    );
}

/** The district's stations are listening: the `[E]` text exists (see `stadium-exit`'s `waitForGrounds`). */
function waitForStations(page: Page): Promise<unknown> {
    return page.waitForFunction(
        () => (window as any).__pmdTestApi.districtStations()?.promptReady === true,
        undefined,
        { timeout: 30_000 },
    );
}

test.describe.configure({ mode: 'serial' });

test.describe('the Guild Grounds round trip (doc 32 §6 H2)', () => {
    // Not @smoke since 2026-10-26: `colosseum-solo` took the tier's Guild
    // Grounds slot (it walks this road and opens this dojo, then goes on).
    test('square → north road → the dojo → back down to spawn-north', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets(['feature/district/north.png']);

        // Act 1's opening beat owns the input on hub entry, and a probe
        // pressing into a cutscene stands still exactly like one pressing into
        // a wall (the pit spec, #606). And the dojo's Gate open before we get
        // there (doc 19 §3.1 row 5 — Act 1, or Silver rank). Otherwise the
        // walk-up is the closed line, which is also correct behaviour but
        // proves less: we want the mat list. Both inside one `arrange`, with
        // the square's loop asleep for the writes.
        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.arrange(async () => {
                await api.markStoryBeat('act1.awakening');
                await api.markStoryBeat('act1.lugia');
            });
        });

        // ── up the north road ──────────────────────────────────────────────
        await enterNorth(page);

        // ── the Guild Grounds ──────────────────────────────────────────────
        // Arrived at the carved south opening, not at the descriptor's
        // fallback: `{ from: 'hub' }` → `spawns.hub` → the `spawn-south` point.
        await expect(async () => {
            const pos = await playerPos(page);
            expect(pos).not.toBeNull();
            expect(Math.abs(pos!.x - SPAWN_SOUTH.x)).toBeLessThan(48);
            expect(Math.abs(pos!.y - SPAWN_SOUTH.y)).toBeLessThan(48);
        }).toPass({ timeout: 30_000 });
        // Districts render at zoom 3 (doc 32 §2) — the square's 4 would mean
        // the descriptor never reached the camera.
        expect(await page.evaluate(() => (window as any).__pmdTestApi.cameraZoom())).toBe(3);
        // …and at that zoom the walk-up prompt still reads (owner
        // 2026-10-22); the phone's half of this is `ui-scale-probe`'s.
        await expectReadableWorldText(page, 'desktop, the Guild Grounds');
        // …and at the most zoomed-out camera in the game, the dungeon wheel's floor.
        await expectReadableAtZoom(page, 'desktop, the Guild Grounds', BALANCE.dungeonZoom.min);

        // ── the dojo, on the plaza ─────────────────────────────────────────
        // The handler that moved out of `hub-world.scene.ts` verbatim: Marowak
        // says his line, then the mat list opens. NOT awaited — the handler
        // awaits the story box and then the dialog closing, and this test is
        // the one that closes them.
        await waitForPlayerControl(page, 30_000);
        await page.evaluate(() => {
            void (window as any).__pmdTestApi.openDistrictStation('dojo');
        });
        await expect(page.locator('app-story-text-dialog')).toBeVisible({ timeout: 30_000 });
        // He is sweeping a wall of empty name-plates — the FIRST-visit line,
        // which is the dojo's "open" branch talking (the closed branch says
        // so and stops). Read until he is done and the mat list is up, the
        // way the other story e2e do: a line can wrap to more than one box.
        // `advanceReadyLine` presses only a Continue it captured and focused
        // in the page. The loop it replaced pressed Enter whenever the box
        // looked visible, and a press that landed after the last line closed
        // went to the dojo dialog opening behind it.
        for (let line = 0; line < 12; line++) {
            if ((await advanceReadyLine(page, { opens: 'app-dojo-dialog' })) === 'settled') break;
        }
        await expect(page.locator('app-dojo-dialog')).toBeVisible();

        // Out of the dojo the way a player backs out of it.
        await page.keyboard.press('Escape');
        await expect(page.locator('app-dojo-dialog')).toBeHidden({ timeout: 15_000 });

        // Still here: the arrival point is INSIDE the road home's rect, and
        // standing in it — through a story box and a dialog — must not
        // depart. `maybeDepart` wants the walking intent, not a position.
        expect(await currentScene(page)).toBe('DistrictNorthScene');

        // ── and back down the south opening ────────────────────────────────
        // Held INTO the rect, which is the rule under test.
        await waitForPlayerControl(page, 30_000);
        await walkIntoExit(page, 'ArrowDown', 'HubWorldScene');

        // The square catches the player below its north road — `spawn-north`,
        // the whole point of `{ from: 'north' }` reaching the hub's arrival
        // table — and emphatically not at the cold-start centre.
        //
        // Polled: the scene key flips before the walker exists (the leader's
        // sheet is a CDN fetch), so `playerPos()` is null for a beat after the
        // handoff. Tolerances are generous because the walker keeps its last
        // input for a step or two after the transition.
        await expect(async () => {
            const home = await playerPos(page);
            expect(home).not.toBeNull();
            expect(Math.abs(home!.x - NORTH_RETURN.x)).toBeLessThan(64);
            expect(Math.abs(home!.y - NORTH_RETURN.y)).toBeLessThan(64);
            expect(Math.hypot(home!.x - HUB_SPAWN.x, home!.y - HUB_SPAWN.y)).toBeGreaterThan(
                100,
            );
        }).toPass({ timeout: 30_000 });
    });
    /**
     * R83 and doc 87 §3: the tree-hut door still leads into the guild hall
     * (the A1-4 induction's room, walkable) until the post office takes it
     * (G-5), and the hall's notice board opens the Team Log. Walking down off
     * the front of the hall now goes UP the guild's stairs, into the square
     * at their top, east of Ampharos's shop; and with the guild's books open
     * (A1-3 recorded), the stairs' prompt takes the player back down,
     * arriving at their foot. The door and the stairs are opened through the
     * scenes' real handlers (`openDistrictStation`); that every station can
     * be walked to is `district-station-reach.spec.ts`'s and the square's
     * reach specs'. The walk OUT of the hall is real input.
     */
    test('the tree-hut door → the guild hall → its notice board → up the stairs to the square → back down them', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets(['feature/district/north.png', 'feature/zone/eos/g01p03a-png-878/frame0.png']);

        // Act 1's opening beat must not own the square's input when we come
        // up into it, and the stairs are lit only once Team Alakazam's scene
        // has opened the guild's books (A1-3, doc 87 §3.3). The square reads
        // that at entry, so it holds by the time we come up the stairs.
        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.arrange(async () => {
                await api.markStoryBeat('act1.awakening');
                await api.markStoryBeat('act1.lugia');
                await api.markStoryBeat('act1.alakazam-sighting');
            });
        });

        await enterNorth(page);
        await waitForStations(page);
        await waitForPlayerControl(page, 30_000);

        // ── through the door ───────────────────────────────────────────────
        void page.evaluate(() => (window as any).__pmdTestApi.openDistrictStation('guildhall'));
        await waitForScene(page, 'GuildHallScene');
        await expect(async () => {
            const pos = await playerPos(page);
            expect(pos).not.toBeNull();
            expect(Math.hypot(pos!.x - HALL_SPAWN.x, pos!.y - HALL_SPAWN.y)).toBeLessThan(16);
        }).toPass({ timeout: 30_000 });
        expect(await page.evaluate(() => (window as any).__pmdTestApi.cameraZoom())).toBe(3);
        await waitForStations(page);
        // The two boards (the Team Log's and the Guild Roll's) and Sentret
        // (the clerk, doc 87 §3.2), on the map's own points.
        const stations: { key: string }[] = await page.evaluate(
            () => (window as any).__pmdTestApi.districtStations()?.stations ?? [],
        );
        expect(stations.map(station => station.key).sort()).toEqual(['clerk', 'guildRoll', 'noticeboard']);

        // ── the notice board opens the Team Log ────────────────────────────
        await waitForPlayerControl(page, 30_000);
        void page.evaluate(() => (window as any).__pmdTestApi.openDistrictStation('noticeboard'));
        await expect(page.locator('app-team-log-dialog')).toBeVisible({ timeout: 30_000 });
        await page.keyboard.press('Escape');
        await expect(page.locator('app-team-log-dialog')).toBeHidden({ timeout: 15_000 });
        expect(await currentScene(page)).toBe('GuildHallScene');

        // ── up the stairs, walking down off the front of the hall ──────────
        await waitForPlayerControl(page, 30_000);
        await walkIntoExit(page, 'ArrowDown', 'HubWorldScene');
        // At the stairs' top, inside their own walk-up prompt: v5 lands on the
        // stair head itself, the fallback square on the gate road a step north.
        await waitForStations(page);
        const stairs: { x: number; y: number } | undefined = await page.evaluate(
            () => (window as any).__pmdTestApi.districtStations()?.stations?.find((station: { key: string }) => station.key === 'stairs'),
        );
        expect(stairs).toBeDefined();
        await expect(async () => {
            const pos = await playerPos(page);
            expect(pos).not.toBeNull();
            expect(Math.hypot(pos!.x - stairs!.x, pos!.y - stairs!.y)).toBeLessThan(BALANCE.walkUpPromptRadiusPx);
            expect(Math.hypot(pos!.x - HUB_SPAWN.x, pos!.y - HUB_SPAWN.y)).toBeGreaterThan(100);
        }).toPass({ timeout: 30_000 });

        // ── and back down them, lit ────────────────────────────────────────
        await waitForPlayerControl(page, 30_000);
        void page.evaluate(() => (window as any).__pmdTestApi.openDistrictStation('stairs'));
        await waitForScene(page, 'GuildHallScene');
        await expect(async () => {
            const pos = await playerPos(page);
            expect(pos).not.toBeNull();
            expect(Math.hypot(pos!.x - HALL_SPAWN.x, pos!.y - HALL_SPAWN.y)).toBeLessThan(16);
        }).toPass({ timeout: 30_000 });
    });
});
