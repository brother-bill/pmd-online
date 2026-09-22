import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * Furniture that reads like furniture (design doc 31 §2.3, ticket D2).
 *
 * The unit specs prove the maths: a 1×1 footprint with 32×32 art puts its
 * origin on the cell's bottom-centre, a 2-tall prop sorts against a walker
 * one row below, the yard builder asks a fake scene for the right sprites,
 * and the verb dispatcher answers per verb and per visitor. What none of
 * them can prove is that the real scene wires any of it up — every one of
 * these three seams fails SILENTLY when it is wrong:
 *
 *  1. a statue drawn at 16×16 instead of 32×32 is not an error, it is a
 *     squashed picture, and only a human looking at the screen ever noticed;
 *  2. a yard that draws nothing looks exactly like a yard you never
 *     decorated;
 *  3. an `interact` verb with no handler is a key that does nothing, which
 *     is precisely the state doc 31 §1 found the game in.
 *
 * So this drives the real plot scene and reads the real display list back
 * through `sceneSprites` (origin, size, depth) and `homeInteract`.
 *
 * Requires the asset CDN (the statue and stool PNGs); skips itself when it
 * is unreachable, like the rest of the canvas suite.
 *
 * ## No stopwatch
 *
 * The sit case used to wait 700ms for "the door's own 400ms guard" and 400ms
 * for the seat's, then press once. Both numbers are measured from a moment
 * inside the scene that Playwright cannot see, and a single press that lands
 * inside a guard is swallowed with nothing left to retry it — so under
 * `--workers=4` the leader never sat down and the spec spent its remaining
 * 30s polling a state no further press was coming for. `homeInteract()` now
 * reports the gate itself (`swallowed`, `residentUnderCursor`), so the press
 * waits for the key to MEAN something instead of for a clock.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

/** World pixels per placement cell (`furniture-draw.ts`). */
const CELL_PX = 16;

async function waitForTestApi(page: Page): Promise<void> {
    await page.goto(APP_URL);
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 15000 });
}

async function assetsReachable(page: Page): Promise<boolean> {
    return page.evaluate(async () => {
        try {
            const url = (window as any).__pmdTestApi.assetUrl('objects/Statue_Guild.None.png');
            const res = await fetch(url, { method: 'HEAD' });
            return res.ok;
        } catch {
            return false;
        }
    });
}

/**
 * What the scene reports about the interact key and the cell under the hand
 * (`debugHomeInteract`) — the gate the presses below wait on.
 */
function homeInteract(page: Page): Promise<{
    verb: string | null;
    furnitureId: string | null;
    refused: boolean;
    sitting: boolean;
    swallowed: boolean;
    residentUnderCursor: boolean;
}> {
    return page.evaluate(() => (window as any).__pmdTestApi.homeInteract());
}

/** Quiz → square → a cabin (tier 0 is a tent, which has no grid) → the plot. */
async function standOnThePlot(page: Page): Promise<void> {
    await waitForTestApi(page);
    await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'));
    await page.getByRole('option', { name: /^play$/i }).click();
    await page.waitForFunction(
        () => (window as any).__pmdTestApi.currentScene() === 'HubWorldScene',
        { timeout: 90_000 },
    );
    await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        await api.setHomeTier(1);
    });
    await page.evaluate(() => (window as any).__pmdTestApi.openPlot());
    // The scene KEY flips at the top of an async `onCreate`, so it is not on
    // its own a plot anyone can stand on: the leader's sheet is a CDN fetch,
    // and `enterInterior` bails outright until there is a walker to hide.
    // Wait for the walker, not the key.
    await page.waitForFunction(
        () =>
            (window as any).__pmdTestApi.currentScene() === 'PlotScene' &&
            !!(window as any).__pmdTestApi.playerPos(),
        { timeout: 60_000 },
    );
}

/**
 * Grant a piece and place it, through the editor's own store.
 *
 * `roomId` picks the room by NAME rather than by index (`'main'`, `'ext'`,
 * `'yard'` — `hydrateRooms`): the list is "the tier's interiors, then the
 * yard", so a spec that hard-coded 1 for the yard would quietly start
 * decorating a second bedroom at tier 3. A name that matches nothing leaves
 * the editor wherever the walk ended, so the caller checks `roomId` back.
 */
async function place(
    page: Page,
    furnitureId: string,
    x: number,
    y: number,
    roomId = 'main',
): Promise<{ placed: boolean; roomId: string | null; announcement: string | null }> {
    return page.evaluate(
        async ({ furnitureId, x, y, roomId }) => {
            const api = (window as any).__pmdTestApi;
            // Before `open()`: the editor refreshes its catalogue on load,
            // and a piece that is not in the bag yet is a palette row with
            // nothing owned, which `select()` refuses out loud.
            await api.addToBag(furnitureId, 1);
            const editor = api.homeEditor;
            if (!(await editor.open())) {
                return { placed: false, roomId: null, announcement: 'editor refused to open' };
            }
            for (let index = 0; index < 4; index++) {
                editor.room(index);
                if (editor.state().roomId === roomId) break;
            }
            editor.select(furnitureId);
            editor.cursor(x, y);
            const placed = await editor.place();
            const state = editor.state();
            editor.close();
            return { placed, roomId: state.roomId, announcement: state.announcement };
        },
        { furnitureId, x, y, roomId },
    );
}

test.describe('doc 31 D2 — feet-anchoring, the yard, and the verbs', () => {
    test('a statue stands on its cell at its own size, and sorts by the row it stands on', async ({
        page,
    }) => {
        test.setTimeout(240_000);
        await standOnThePlot(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        // Two statues, two rows apart, in the tier-1 cabin (8×6).
        const back = await place(page, 'statue_guild', 2, 1);
        expect(back.placed, `back statue refused: ${back.announcement}`).toBe(true);
        const front = await place(page, 'statue_dungeon', 5, 3);
        expect(front.placed, `front statue refused: ${front.announcement}`).toBe(true);

        await expect(async () => {
            const opened = await page.evaluate(() =>
                (window as any).__pmdTestApi.openPlotHouse(),
            );
            expect(opened).toBe(true);
        }).toPass({ timeout: 60_000 });

        await expect(async () => {
            const sprites = await page.evaluate(() =>
                (window as any).__pmdTestApi.sceneSprites('furniture-statue_'),
            );
            expect(sprites.length, 'the statues are not on the display list').toBe(2);

            for (const sprite of sprites) {
                // THE payload: bottom-centre origin, not the centre anchor
                // that squashed every tall prop before D2.
                expect(sprite.originX, `${sprite.texture} origin`).toBe(0.5);
                expect(sprite.originY, `${sprite.texture} origin`).toBe(1);
                // …drawn at the declared 32², which is two cells of picture
                // on one cell of floor.
                expect(sprite.w, `${sprite.texture} width`).toBe(32);
                expect(sprite.h, `${sprite.texture} height`).toBe(32);
                expect(sprite.visible).toBe(true);
            }

            const byKey = Object.fromEntries(sprites.map((s: any) => [s.texture, s]));
            const backSprite = byKey['furniture-statue_guild'];
            const frontSprite = byKey['furniture-statue_dungeon'];

            // Feet two rows apart on screen, because the cells are.
            expect(frontSprite.y - backSprite.y).toBe(2 * CELL_PX);
            // …and the nearer one draws over the further one (doc 31 §2.3's
            // "depth by the footprint's bottom cell").
            expect(frontSprite.depth).toBeGreaterThan(backSprite.depth);
            // Both still inside one layer band: the row term refines a band,
            // it never climbs into the next one.
            expect(frontSprite.depth - backSprite.depth).toBeLessThan(1);
        }).toPass({ timeout: 60_000 });
    });

    test('the yard draws what was placed in it, on the plot map', async ({ page }) => {
        test.setTimeout(240_000);
        await standOnThePlot(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        const placed = await place(page, 'statue_friend', 3, 2, 'yard');
        expect(placed.roomId, 'the yard room was not found').toBe('yard');
        expect(placed.placed, `the yard refused it: ${placed.announcement}`).toBe(true);

        // No door to open and no scene to change: the yard IS the outside,
        // and the commit watcher redraws it where the player is standing.
        await expect(async () => {
            const sprites = await page.evaluate(() =>
                (window as any).__pmdTestApi.sceneSprites('furniture-statue_friend'),
            );
            expect(sprites.length, 'nothing was drawn in the yard').toBe(1);
            expect(sprites[0].visible).toBe(true);
            expect(sprites[0].originY, 'yard art is feet-anchored too').toBe(1);
            expect(sprites[0].w).toBe(32);
        }).toPass({ timeout: 60_000 });

        // It stands where the yard grid says, not at some scene default.
        const { origin, sprite } = await page.evaluate(() => {
            const api = (window as any).__pmdTestApi;
            return {
                origin: api.homeInteract().yardOrigin,
                sprite: api.sceneSprites('furniture-statue_friend')[0],
            };
        });
        expect(sprite.x).toBe(origin.x + 3.5 * CELL_PX);
        expect(sprite.y).toBe(origin.y + 3 * CELL_PX);
        // The hub's ambient band, not the interior overlay's 7500s.
        expect(sprite.depth).toBeGreaterThanOrEqual(25);
        expect(sprite.depth).toBeLessThan(26);
    });

    test('sitting on a stump stool holds the leader, and any key stands them up', async ({
        page,
    }) => {
        test.setTimeout(240_000);
        await standOnThePlot(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        const placed = await place(page, 'stump_chair_indoors', 3, 3);
        expect(placed.placed, `the stool was refused: ${placed.announcement}`).toBe(true);

        await expect(async () => {
            const opened = await page.evaluate(() =>
                (window as any).__pmdTestApi.openPlotHouse(),
            );
            expect(opened).toBe(true);
        }).toPass({ timeout: 60_000 });

        expect(await page.evaluate(() => (window as any).__pmdTestApi.currentScene()))
            .toBe('HomeRoomScene');
        // Walk from the doorway toward the stool. Its solid footprint stops
        // the walker beside it; the editor cursor no longer aims interactions.
        await page.keyboard.down('ArrowUp');
        try {
            await page.waitForFunction(
                () => (window as any).__pmdTestApi.homeInteract()?.furnitureId === 'stump_chair_indoors',
                { timeout: 30_000 },
            );
        } finally {
            await page.keyboard.up('ArrowUp');
        }
        // …and the key has to actually be ours before it is pressed: the
        // door's guard, a resident with a word to get in first, the editor,
        // a dialog. All of them are scene state, so all of them are waited
        // on rather than slept past.
        await expect(async () => {
            const state = await homeInteract(page);
            expect(state.verb, 'the stool offers no verb').toBe('sit');
            expect(state.furnitureId).toBe('stump_chair_indoors');
            expect(state.refused).toBe(false);
            expect(state.sitting).toBe(false);
            expect(state.swallowed, 'the interact key is still being swallowed').toBe(false);
            expect(state.residentUnderCursor, 'somebody is standing on the stool').toBe(false);
        }).toPass({ timeout: 30_000 });

        // Press, and press again if that one landed in a guard that opened
        // between the read and the keystroke — a swallowed press is dropped
        // by design, so the fix is another press, not a longer sleep.
        //
        // The wait after each press is the load-bearing part. `sitting` is
        // set on the scene's next update, so reading it straight back can be
        // "not yet" on a busy box; pressing again on THAT would stand the
        // leader up in the same breath and the retry would flip forever.
        // 3s is many frames either way, so a retry only ever follows a press
        // that really did nothing.
        await expect(async () => {
            await page.keyboard.press('e');
            await page.waitForFunction(
                () => (window as any).__pmdTestApi.homeInteract()?.sitting === true,
                undefined,
                { timeout: 3_000 },
            );
        }).toPass({ timeout: 30_000 });

        // Any input stands up — including a key that means something else.
        // The seat's own grace window has to pass first, and `swallowed`
        // reports exactly that while the leader is sitting.
        await expect
            .poll(async () => (await homeInteract(page)).swallowed, {
                message: 'the seat grace never expired',
                timeout: 30_000,
            })
            .toBe(false);
        await expect(async () => {
            await page.keyboard.press('ArrowLeft');
            await page.waitForFunction(
                () => (window as any).__pmdTestApi.homeInteract()?.sitting === false,
                undefined,
                { timeout: 3_000 },
            );
        }).toPass({ timeout: 30_000 });
    });
});
