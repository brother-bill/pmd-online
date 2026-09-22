import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * Rooms that move — the e2e half (design doc 31 §2.2, ticket D3).
 *
 * `interior-set.spec.ts` proves the draw path against a fake scene: one
 * sprite per floor cell, phased by the cell, falling back to the swatch's
 * still twin and then to flat colour. What a unit spec cannot prove is the
 * thing the ticket is named after — that the floor MOVES — because that is a
 * property of a real Phaser clock running an animation registered from a
 * real atlas fetched from the CDN.
 *
 * So this buys an animated floor, applies it through the editor's own store,
 * and reads the display list twice:
 *
 *  1. every floor cell is drawn from the strip's namespaced atlas and is
 *     playing a looping animation at the rate the SWATCH stated (6 fps —
 *     `ANIMATED_OBJECTS` has no say over a wall fill);
 *  2. between two reads the frames changed, and the cells are not all
 *     showing the same one, which is what the per-cell phase is for.
 *
 * Plus the effects the same row carries (§2.2's `mood`/`light`/`bgm`),
 * resolved from the room rather than stored on it.
 *
 * Requires the asset CDN (the atlas), and skips itself when it is
 * unreachable, like the rest of the canvas suite.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

/** The Stormy Sea Tidepool floor: `Sea_Cradle.None` at 6 fps, 6 frames. */
const SWATCH_ID = 'swatch_floor_tidepool';
const SHEET = 'Sea_Cradle.None';

interface SpriteSnap {
    texture?: string;
    frame?: string;
    visible?: boolean;
    alpha?: number;
    depth?: number;
    // The census FLATTENS the animation component — `animPlaying`/`animKey`,
    // never a nested `anims.currentAnim` (see `sceneSprites` in
    // test-api.service.ts, and the note in `animated-props.spec.ts`).
    animPlaying?: boolean;
    animKey?: string;
}

async function waitForTestApi(page: Page): Promise<void> {
    await page.goto(APP_URL);
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 15000 });
}

async function assetsReachable(page: Page): Promise<boolean> {
    return page.evaluate(async () => {
        try {
            const url = (window as any).__pmdTestApi.assetUrl('objects/Sea_Cradle.None.png');
            const res = await fetch(url, { method: 'HEAD' });
            return res.ok;
        } catch {
            return false;
        }
    });
}

/** Every live cell drawn from the animated floor's atlas. */
async function floorCells(page: Page): Promise<SpriteSnap[]> {
    return page.evaluate(() =>
        (window as any).__pmdTestApi.sceneSprites('sheet:objects:Sea_Cradle'),
    );
}

test.describe('animated swatches (doc 31 §2.2)', () => {
    test('an animated floor plays, cell by cell, and carries its effects', async ({ page }) => {
        test.setTimeout(180_000); // hub staging + the plot scene + atlas loads
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        await page.evaluate(() =>
            (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'),
        );
        await page.getByRole('option', { name: /^play$/i }).click();
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.currentScene() === 'HubWorldScene',
            { timeout: 90_000 },
        );

        // A room to stand in, and the swatch in the bag. Tier 0 is a tent —
        // no grid, no wallpaper — and buying the deed for real is 3,500
        // banked Poké and a story beat, neither of which is under test.
        await page.evaluate(async (swatchId) => {
            const api = (window as any).__pmdTestApi;
            await api.setHomeTier(1);
            await api.addToBag(swatchId, 1);
        }, SWATCH_ID);

        // Down the west road and through the door — neither walk is the
        // thing under test, and both are canvas input on a busy runner.
        await page.evaluate(() => (window as any).__pmdTestApi.openPlot());
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.currentScene() === 'PlotScene',
            { timeout: 60_000 },
        );
        await expect(async () => {
            const opened = await page.evaluate(() =>
                (window as any).__pmdTestApi.openPlotHouse(),
            );
            expect(opened).toBe(true);
        }).toPass({ timeout: 60_000 });

        // Apply it through the store — the same call the swatch picker makes.
        const applied = await page.evaluate(async (swatchId) => {
            const api = (window as any).__pmdTestApi;
            await api.homeEditor.open();
            return api.homeEditor.swatch(swatchId);
        }, SWATCH_ID);
        expect(applied, 'the swatch was refused — is it in the bag?').toBe(true);

        // The room stores the ANIMATED shape, sheet and rate and all.
        const surface = await page.evaluate(
            () => (window as any).__pmdTestApi.homeEditor.state().floor,
        );
        expect(surface).toMatchObject({ sheet: SHEET, fps: 6 });

        // The atlas is fetched lazily on the commit, so the cells appear a
        // moment after the swatch lands — and they appear TWICE: the watcher
        // draws what it has now (the swatch's still twin, a different
        // texture) and draws again once the strip lands. A tier-1 room is
        // 8×6: one wall row and forty floor cells.
        //
        // One poll for the whole shape, not a gate followed by a straight
        // read: "at least eight cells exist" can be true of a floor whose
        // sprites are mid-rebuild, and asserting on that snapshot is the
        // frame-advance-read-too-soon-after-a-mount that fails under
        // `--workers=4` and passes alone.
        await expect(async () => {
            const cells = await floorCells(page);
            expect(cells.length, 'the animated floor is not drawn yet').toBeGreaterThanOrEqual(8);
            for (const cell of cells) {
                expect(cell.visible, cell.texture).toBe(true);
                expect(cell.alpha, cell.texture).toBeGreaterThan(0);
                // Drawn from the namespaced sheet atlas, never the bare
                // texture the dungeon queues for still props.
                expect(cell.texture).toBe(`sheet:objects:${SHEET}`);
                expect(cell.animPlaying, cell.texture).toBe(true);
                // …at the rate the SWATCH ROW states, looping. A wall fill
                // has no furniture row, so `ANIMATED_OBJECTS` never named it.
                expect(cell.animKey).toBe(`sheet:objects:${SHEET}:down@6r-1`);
            }
        }).toPass({ timeout: 60_000 });

        const first = await floorCells(page);

        // The frames moved. Poll rather than sleep-and-read once: the phase
        // offset holds a cell on frame 0 for up to one cycle before it
        // starts, and a 6-frame strip at 6 fps cycles in a second.
        await expect(async () => {
            const now = await floorCells(page);
            const moved = now.some((cell, i) => cell.frame !== first[i]?.frame);
            expect(moved, 'no cell of the floor changed frame').toBe(true);
        }).toPass({ timeout: 30_000 });

        // …and the cells are not all on the same frame, which is the whole
        // point of phasing from the cell rather than starting them together.
        await expect(async () => {
            const now = await floorCells(page);
            expect(
                new Set(now.map(c => c.frame)).size,
                'the whole floor pulses in lockstep',
            ).toBeGreaterThan(1);
        }).toPass({ timeout: 30_000 });

        // The same row's effects, resolved from the room (never stored on
        // it): a visitor computes these from the snapshot the same way.
        const effects = await page.evaluate(() =>
            (window as any).__pmdTestApi.roomEffects(),
        );
        expect(effects).toEqual({
            mood: 'restful',
            light: 'moonlit',
            bgm: 'explorers_of_sky/1-24-waterfall-cave',
        });
    });
});
