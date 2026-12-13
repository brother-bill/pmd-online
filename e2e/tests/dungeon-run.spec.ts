import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { DUNGEON_ASSETS, openApp, openGateMap, waitForFloor } from '../helpers/boot';
import { leaderTile, takeTurn } from '../helpers/dungeon-turn';
import { TURN_PACING_RUN_SEED } from '../../src/testing/e2e-floor-seeds';

/**
 * The one browser smoke of a dungeon run (doc 11 §4): the REAL flow — main
 * menu → hub → the gate's world map → the Hometown Wilds → Tiny Woods →
 * three turns on floor 1 — driven through the DOM menu, the gate's Map
 * view (doc 69, 2026-11-03), the region it picks on Free Exploration's
 * strip (#6365 item 3) and that region's list, the
 * party panel and the Phaser scenes, asserted through window.__pmdTestApi
 * instead of pixels.
 *
 * The map is walked by real keypresses: they reach it through the window,
 * past Phaser's own capture, which is the seam a unit spec cannot stand in
 * for. The pad's half of the same contract is in
 * set-out-dialog.component.spec.ts.
 *
 * ONE RELOAD of the shared page, deliberately. Its subject is the four
 * screens between a start and a floor, so it has to start at the first of
 * them: a page the fixture already walked to the square has nothing left for
 * "main menu → hub" to prove. A reload lands on the main menu with the save
 * `resetSave` just emptied, which is the cold start it used to buy a whole
 * browser context for. Everybody else asks for the floor (`enterDungeon`),
 * and this file is what keeps the route they skip honest.
 *
 * What it is NOT: the place for engine behaviour. Everything that only reads
 * deterministic engine state lives in the unit suite now — the floor advance
 * (`features/dungeon/scenes/floor-advance.spec.ts`), the floor clock and wind
 * (`floor-turn-limit.spec.ts`, `dungeon-floor-banner.component.spec.ts`),
 * ally orders (`ally-tactics.spec.ts`, `dungeon-ground-menu-party.spec.ts`)
 * and beams (`beam-vfx.spec.ts`). What stays here is what only a browser
 * has: the real screens, the real tileset off the CDN, a keypress reaching
 * the walker, and the quicksave landing in IndexedDB.
 *
 * Requires the game asset CDN (tilesets/sprites); skips itself when the
 * assets are unreachable (e.g. CI without the asset host).
 *
 * THE LIVE CDN, deliberately (`assetSource: 'live'`). Every other spec
 * reads the CDN through the runner's disk mirror (`helpers/asset-mirror-core.ts`),
 * so one CDN wobble cannot fail a deploy. This @smoke test is the one that
 * does not: its reload refetches the boot, the menus, the square and Tiny
 * Woods from `assets.tahatime.com` itself, with no copy to fall back on, so
 * the deploy tier still sees a CDN that is down or a file it does not have.
 * The page asks `/assets-local` on its own origin and the e2e server fetches
 * each file from the CDN (`scripts/lib/asset-proxy.mjs`) with no `Origin`
 * header: a browser on localhost asking the CDN directly is what the CDN's
 * origin guard refuses (epic 77).
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

/** How many turns the smoke takes on floor 1. */
const TURNS = 3;

/**
 * An arrow key that will buy a turn from here: an open tile no foe stands
 * on. A press into a wall or a foe spends nothing (and `takeTurn` would sit
 * out its re-press budget on it), so the floor is asked, not guessed. The
 * pinned floor has clear ground both ways off the spawn
 * (`TURN_PACING_RUN_SEED`, guarded by `e2e-floor-seeds.spec.ts`); this only
 * picks the side a wandering foe is not standing on.
 */
async function openStep(page: Page): Promise<string | null> {
    return page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        const state = api.dungeonState();
        const at = state.player.position;
        const foes = new Set(state.enemies.map((e: any) => `${e.x},${e.y}`));
        const steps: [string, number, number][] = [
            ['ArrowRight', 1, 0],
            ['ArrowLeft', -1, 0],
            ['ArrowDown', 0, 1],
            ['ArrowUp', 0, -1],
        ];
        for (const [key, dx, dy] of steps) {
            const x = at.x + dx;
            const y = at.y + dy;
            if (foes.has(`${x},${y}`)) continue;
            if (api.tileAt(x, y)?.walkableForLeader) return key;
        }
        return null;
    });
}

test.use({ assetSource: 'live' });

test.describe('dungeon run through the real scenes', () => {
    test('main menu → hub → Tiny Woods, then three turns on floor 1', { tag: '@smoke' }, async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets(DUNGEON_ASSETS);

        // Back to the front door with a fresh install's save. Wiped BEFORE
        // the reload, so the menu boots on it as a first visit would.
        await page.evaluate(() => (window as any).__pmdTestApi.resetSave());
        await openApp(page);

        // Arrange: skip the quiz so Play routes straight to the hub
        await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'));
        // …and the beach's cold open is behind this save. A quiz result with
        // no Partner and no story begun owes the partner pick since #2155, so
        // Play would resume the quiz scene there (`onboardingOwed`); this run
        // is about the gate and the floor, on a save that has played on.
        await page.evaluate(() => (window as any).__pmdTestApi.markStoryBeat('act1.awakening'));
        // A floor with room to walk. Pinned BEFORE the click: the gate's own
        // launch consumes it, so the dialog path below is still the real one.
        await page.evaluate(
            (seed: number) => (window as any).__pmdTestApi.pinNextRunSeed(seed),
            TURN_PACING_RUN_SEED,
        );

        // Main menu is a DOM lib-game-menu — click Play
        await page.getByRole('option', { name: /^play$/i }).click();

        // The gate opens by stepping onto it, never by a key (owner
        // 2026-11-01: Enter is chat's in the square). `openGateMap` warps
        // that one step through the square's own station handler, once the
        // square is staged; everything from the map on is clicked for real.
        const map = await openGateMap(page);

        // The map is the gate's Map view (doc 69, 2026-11-03). Its cursor
        // starts where the player IS: a fresh save stands in the Hometown
        // Wilds, whose node is the one tab stop. Opening the view moves no
        // focus (owner 2026-11-03), so the walk starts by focusing it.
        const home = map.locator('button.node[aria-current="location"]');
        await expect(home).toHaveAttribute('data-node', 'the-hometown-wilds');
        await expect(home).toHaveAttribute('tabindex', '0');

        // Drawn as the painting off the live CDN — the square preloaded it —
        // never the CSS placeholder first (owner, 2026-10-13).
        await expect(map.locator('.stage-loading')).toHaveCount(0);
        await expect(map.locator('img.backdrop')).toBeVisible();
        await expect(map.locator('.placeholder-sky')).toHaveCount(0);

        // Walk by keypress and back: an arrow goes to the nearest node that
        // way on screen.
        await home.focus();
        await page.keyboard.press('ArrowRight');
        await expect(map.locator('button.node[data-node="the-sealed-coast"]')).toBeFocused();
        await page.keyboard.press('ArrowLeft');
        await expect(home).toBeFocused();

        // Enter picks the region on Free Exploration's strip; its places are rows.
        // Matched on the row's NAME: a locked row reads "???" there, and its
        // line names what opens it ("Locked: Clear Tiny Woods"), so a match
        // on the whole row's text also finds the places Tiny Woods unlocks.
        await page.keyboard.press('Enter');
        const gate = page.locator('app-set-out-dialog');
        const tinyWoods = gate
            .locator('.place-list button.place')
            .filter({ has: page.locator('.name', { hasText: /^tiny woods$/i }) });
        await expect(tinyWoods).toBeVisible();
        await tinyWoods.click();

        // Pressing the row selects it, its detail showing (doc 08 §1 +
        // player feedback 2026-09-24), and enters nothing: Enter!, named for
        // the place (#6365), is the second, explicit press.
        await gate.locator('[data-set-out-enter]').click();

        // The dungeon scene builds floor 1 off the CDN tileset and the turn
        // engine registers — the same wait every floor spec uses
        await waitForFloor(page);

        const entry = await page.evaluate(() => {
            const api = (window as any).__pmdTestApi;
            return { dungeon: api.dungeonState(), run: api.runState(), clock: api.floorClock() };
        });
        expect(entry.run.dungeonId).toBe('tiny-woods');
        expect(entry.run.onBossFloor).toBe(false);
        expect(entry.run.runSeed).toBe(TURN_PACING_RUN_SEED);
        expect(entry.dungeon.floorNumber).toBe(1);
        expect(entry.dungeon.belly).toBe(100);
        expect(entry.dungeon.player.speciesName).toBe('Charmander');
        expect(entry.dungeon.player.stats.hp).toBeGreaterThan(0);
        // A regular floor runs the shipped clock — the scene did not zero it
        // the way it does for a boss arena or a dojo mat (doc 30 §1.3)
        expect(entry.clock?.limit).toBeGreaterThan(0);

        // The floor-boundary quicksave (doc 05 §4) went to IndexedDB.
        // (Poll with toPass — an async waitForFunction predicate returns a
        // truthy Promise immediately instead of waiting.)
        await expect(async () => {
            const s = await page.evaluate(() => (window as any).__pmdTestApi.getRunState());
            expect(s?.dungeonId).toBe('tiny-woods');
        }).toPass({ timeout: 15_000 });
        const quicksave = await page.evaluate(() => (window as any).__pmdTestApi.getRunState());
        expect(quicksave.floorNumber).toBe(1);
        expect(quicksave.runSeed).toBe(entry.run.runSeed);
        expect(quicksave.status).toBe('active');

        // ── three turns, by keypress ──
        // Counted in the ENGINE's turns (`turnNumber`), never in seconds.
        const start = await leaderTile(page);
        for (let turn = 0; turn < TURNS; turn++) {
            const key = await openStep(page);
            expect(key, 'the leader is boxed in on a floor pinned for its open ground').not.toBeNull();
            const spent = await takeTurn(page, () => page.keyboard.press(key!));
            expect(spent, `turn ${turn + 1}: the press never bought a turn`).toBe(true);
        }

        const after = await page.evaluate(() => {
            const api = (window as any).__pmdTestApi;
            return { dungeon: api.dungeonState(), clock: api.floorClock() };
        });
        expect(after.dungeon.turnNumber - entry.dungeon.turnNumber).toBe(TURNS);
        // The keyboard reached the walker: the leader is somewhere else…
        expect(after.dungeon.player.position).not.toEqual(start);
        // …the steps drove the floor's clock, not just the turn counter…
        expect(after.clock.turnsOnFloor).toBeGreaterThan(entry.clock.turnsOnFloor);
        // …and the run is still very much live.
        expect(after.dungeon.dungeonActive).toBe(true);
        expect(after.dungeon.endReason).toBeNull();
        expect(after.dungeon.floorNumber).toBe(1);
    });
});
