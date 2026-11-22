import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { CELL_PX } from '../../src/app/shared/lib/home-draw/furniture-draw';
import { waitForPlayerControl } from './walk';
import { routeWaresStock } from './wares-stock';

/**
 * The planting journey's steps (#4607), shared by `garden-planting.spec.ts`
 * (the assertions) and `review-planting.spec.ts` (the screenshots), so the
 * pictures are of the very path the suite holds.
 *
 * Every wait here is on game state, never on a timer (CLAUDE.md): the
 * garden's own snapshot (`gardenState()`), what the scene drew
 * (`sceneSprites`), the camp's 3D probe (`camp3d`), or a DOM node.
 *
 * NOTE: page.evaluate callbacks serialize into the browser, so each one
 * reaches the hook through `window` and closes over nothing from here.
 */

/** The bed the journey plants: Pink Lavender, seed stock `101` (`stripBeds('lavender', …)`). */
export const LAVENDER_BED = 'flowers_lavender_2';

/** Its base stage strip, as the plot loads it (`objects/<sheet>.png`); what a CDN check names. */
export const LAVENDER_STRIP_FILE = 'objects/Flower_Lavender_Base.None.png';

/** The strip's texture key prefix (`flowerStripTextureKey`); its sway sheet adds `:sway`. */
export const LAVENDER_STRIP_KEY = 'furniture-strip-Flower_Lavender_Base';

/**
 * Where the bed goes on a tier-1 yard: the 7×7 grid since #4606, with the
 * house in its middle and the door at (3, 3). Two rows below the door and
 * one column clear of it, the cell `home-3d.spec.ts` stands its Clay Pot on.
 */
export const BED_CELL = { x: 2, y: 5 } as const;

/** The cell the walker inspects it from: the one under it, on the yard's bottom row. */
export const INSPECT_CELL = { x: BED_CELL.x, y: BED_CELL.y + 1 } as const;

/** One hour, ms: the server clock's pins are counted in it. */
export const HOUR_MS = 3_600_000;

/** One flower as `gardenState()` reports it (the fields these specs read). */
export interface FlowerSnapshot {
    instanceId: string;
    furnitureId: string;
    roomId: string;
    species: string;
    genes: string;
    colour: string;
    stage: string;
    wateredDay: string | null;
    plantedAt: number | null;
    boostMs: number;
    nextStageAt: number | null;
    x: number;
    y: number;
}

/** A drawn object as `sceneSprites` reports it (the fields these specs read). */
export interface SceneSprite {
    texture?: string;
    frame?: string;
    name?: string;
    alpha?: number;
    visible?: boolean;
}

/**
 * Buy the Watering Can at Sudowoodo Wares through the real counter: the
 * Plants shelf, the can's cell, then Buy in its panel. The stock is stubbed
 * as today's (`routeWaresStock`): with no api-time the counter is closed.
 * Resolves the counter's dialog, still open (the guide opens over it).
 */
export async function buyWateringCan(page: Page): Promise<Locator> {
    await routeWaresStock(page);
    await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        await api.arrange(() => api.earnMoney(5_000));
    });
    await page.waitForFunction(() => !!(window as any).__pmdTestApi.hubStations(), undefined, { timeout: 60_000 });
    const opened = await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('wareshop'));
    expect(opened, 'the square is not the live scene').toBe(true);
    const shop = page.locator('app-kecleon-shop-dialog');
    await expect(shop.locator('h2.title')).toHaveText('Sudowoodo Wares');
    // The can is on the Plants shelf (`waresCategoryOf`), until it is owned.
    await shop.locator('.tab').filter({ hasText: 'Plants' }).click();
    await expect(shop.locator('ul.grid')).toHaveAttribute('aria-label', 'Plants shelf');
    await shop.locator('.grid [role="gridcell"] button.icon[aria-label^="Watering Can,"]').click();
    await shop.getByRole('button', { name: /^buy watering can for \d+/i }).click();
    await expect(shop.locator('.notice')).toContainText('Bought Watering Can!');
    return shop;
}

/**
 * `PLANTING_GUIDE_SEEN_FLAG` (`planting-guide.service.ts`), written out:
 * importing the service would pull Angular into the Playwright process.
 */
const PLANTING_GUIDE_SEEN_FLAG = 'garden.planting-guide.seen';

/**
 * Put a Watering Can in the bag on the plot, with the planting guide
 * already seen on this save.
 *
 * Not a bare `addToBag`: the arrival's story chain (`playHomeStory`) is
 * still running when `standOnForestPlot` returns, and its last step asks
 * `PlantingGuideService.maybeShow()`. A can that lands before that ask
 * opens the guide over the plot, and an open dialog swallows the interact
 * key (`homeInteract().swallowed`), so `inspectBed` waited on a press that
 * could never land. That is the game working: a player who comes home with
 * a can is shown the guide once. The guide is `buyWateringCan`'s journey,
 * so here it is marked seen first, the way a save past it would be.
 */
export async function holdWateringCan(page: Page): Promise<void> {
    await page.evaluate(async flag => {
        const api = (window as any).__pmdTestApi;
        await api.arrange(async () => {
            await api.setStoryFlag(flag);
            await api.addToBag('watering_can', 1);
        });
    }, PLANTING_GUIDE_SEEN_FLAG);
}

/** The planting guide's dialog (`PlantingGuideDialogComponent`), by its own element. */
export function plantingGuide(page: Page): Locator {
    return page.locator('app-planting-guide-dialog');
}

/**
 * From the square to a tier-1 Forest Clearing plot, on a TRUSTED server
 * clock pinned at this instant. Trusted, because an untrusted clock plants
 * no `plantedAt` and grows nothing (#1453, #4607); the Forest, because it is
 * a pilot camp, so its 3D view is offered. `resetGame` unpins the clock and
 * stores 2D for the camp, so the plot comes up in 2D.
 */
export async function standOnForestPlot(page: Page): Promise<void> {
    await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        api.serverClock({ trusted: true });
        api.pickTerrain('forest');
        await api.setHomeTier(1);
        await api.openPlot();
    });
    await page.waitForFunction(
        () => {
            const api = (window as any).__pmdTestApi;
            return api.currentScene() === 'PlotScene' && api.plotBase()?.terrain === 'forest' && !!api.playerPos();
        },
        undefined,
        { timeout: 60_000 },
    );
    // The day roll sits behind two sheet loads in `onDistrictReady`: a
    // garden read before it ran is the read that looks like "not wired".
    await page.waitForFunction(() => (window as any).__pmdTestApi.gardenState()?.dayKey != null, undefined, { timeout: 60_000 });
    await waitForPlayerControl(page);
}

/**
 * Plant one Pink Lavender bed at `BED_CELL` in the yard, through the
 * editor's own store (the bag first: the editor reads its catalogue on
 * open). Resolves the new bed as `gardenState()` reports it.
 */
export async function plantLavender(page: Page): Promise<FlowerSnapshot> {
    const placed = await page.evaluate(async ({ id, cell }) => {
        const api = (window as any).__pmdTestApi;
        await api.addToBag(id, 1);
        const editor = api.homeEditor;
        if (!(await editor.open())) return { ok: false, why: 'the editor did not open' };
        for (let index = 0; index < 4; index++) {
            editor.room(index);
            if (editor.state().roomId === 'yard') break;
        }
        if (editor.state().roomId !== 'yard') {
            editor.close();
            return { ok: false, why: 'no yard room' };
        }
        editor.select(id);
        editor.cursor(cell.x, cell.y);
        const ok = await editor.place();
        const why = editor.state().announcement ?? null;
        editor.close();
        return { ok, why };
    }, { id: LAVENDER_BED, cell: BED_CELL });
    expect(placed.ok, `the yard refused the bed: ${placed.why}`).toBe(true);
    const flowers = await gardenFlowers(page);
    const bed = flowers.find(flower => flower.furnitureId === LAVENDER_BED && flower.x === BED_CELL.x && flower.y === BED_CELL.y);
    expect(bed, `no lavender at ${BED_CELL.x},${BED_CELL.y}: ${JSON.stringify(flowers)}`).toBeDefined();
    return bed!;
}

/** Every flower on the plot now. */
export function gardenFlowers(page: Page): Promise<FlowerSnapshot[]> {
    return page.evaluate(() => ((window as any).__pmdTestApi.gardenState()?.flowers ?? []) as FlowerSnapshot[]);
}

/** One flower by id now, or null. */
export async function flowerById(page: Page, instanceId: string): Promise<FlowerSnapshot | null> {
    return (await gardenFlowers(page)).find(flower => flower.instanceId === instanceId) ?? null;
}

/** What the live scene draws whose texture key or name holds `substr`. */
export function sceneSprites(page: Page, substr: string): Promise<SceneSprite[]> {
    return page.evaluate(match => (window as any).__pmdTestApi.sceneSprites(match) as SceneSprite[], substr);
}

/**
 * Wait until the 2D yard draws the lavender's base strip at `stage`'s frame
 * (`FLOWER_STRIP_FRAMES`: seed 0, sprout 1, bud 2, bloom 3). The still frame
 * is `stage-<n>`; a swaying bed draws its baked sheet's `stage-<n>~<shift>`.
 * Until the strip has loaded the bed draws its row art, so this polls.
 */
export async function expectStripFrame(page: Page, frameIndex: number, what: string): Promise<void> {
    const pattern = new RegExp(`^stage-${frameIndex}(~|$)`);
    await expect
        .poll(
            async () => (await sceneSprites(page, LAVENDER_STRIP_KEY)).some(s => !!s.frame && pattern.test(s.frame) && s.visible !== false),
            { message: `the 2D yard never drew the ${what} frame (stage-${frameIndex})`, timeout: 30_000 },
        )
        .toBe(true);
}

/** The player's key for an action, from their own bindings. */
export function keyFor(page: Page, action: string): Promise<string> {
    return page.evaluate(id => (window as any).__pmdTestApi.inputBindings()[id].keys[0] as string, action);
}

/**
 * Inspect the bed the way a player does: stand on `INSPECT_CELL` (placed,
 * not walked: the walk to a yard cell is `station-reach`'s), wait until the
 * yard's own resolver names the lavender's Water verb with the key live,
 * and press the interact key. Resolves the story box, its status line up.
 */
export async function inspectBed(page: Page): Promise<Locator> {
    const origin = await page.evaluate(() => (window as any).__pmdTestApi.homeInteract().yardOrigin as { x: number; y: number });
    const at = { x: origin.x + (INSPECT_CELL.x + 0.5) * CELL_PX, y: origin.y + (INSPECT_CELL.y + 0.5) * CELL_PX };
    expect(await page.evaluate(({ x, y }) => (window as any).__pmdTestApi.placeWalker(x, y), at), 'no walker to place').toBe(true);
    await page.waitForFunction(
        id => {
            const state = (window as any).__pmdTestApi.homeInteract();
            return state?.where === 'yard' && state.furnitureId === id && state.verb === 'water' && !state.swallowed;
        },
        LAVENDER_BED,
        { timeout: 20_000 },
    );
    await page.keyboard.press(await keyFor(page, 'home.interact'));
    const box = page.locator('app-story-text-dialog');
    await expect(box).toBeVisible();
    return box;
}

/**
 * Pick Water from the inspect choice, then wait for the garden to record
 * the drink (the can's VFX plays first) and the 2D yard to draw the wet soil.
 */
export async function waterFromInspect(page: Page, box: Locator, instanceId: string): Promise<void> {
    await box.locator('.choice-list').getByRole('button', { name: 'Water', exact: true }).click();
    await expect(box).toHaveCount(0);
    await expect
        .poll(async () => (await flowerById(page, instanceId))?.wateredDay ?? null, { message: 'the can never watered the bed', timeout: 20_000 })
        .not.toBeNull();
    await expect
        .poll(async () => (await sceneSprites(page, 'garden-damp')).length, { message: 'no wet soil under the watered bed', timeout: 20_000 })
        .toBe(1);
}

/** The camp's 3D probe state, or null with no view up. */
export function camp3dState(page: Page): Promise<{ frames: number } | null> {
    return page.evaluate(() => (window as any).__pmdTestApi.camp3d?.state() ?? null);
}

/**
 * How many beds the camp's 3D view draws as watered today (wet soil under a
 * sparkle): `camp3d.state().counts.damp`, `Camp3dGarden.markCount`. Null
 * with no view up. A count on the probe's existing `counts`, not a method
 * of its own, because the camp's lazy chunk sits at its 175 KB hard cap
 * (`camp-3d-chunk.spec.ts`).
 */
export function camp3dDampBeds(page: Page): Promise<number | null> {
    return page.evaluate(() => ((window as any).__pmdTestApi.camp3d?.state()?.counts?.damp ?? null) as number | null);
}

/** The dock's 3D switch: the camp's offer in 2D, its "2D view" while 3D is up. */
function dockButton(page: Page, name: string): Locator {
    return page.locator('app-hud-dock').getByRole('button', { name, exact: true });
}

/**
 * Up into the camp's 3D view by the dock's "3D view (preview)", and wait for
 * a second drawn frame. Resolves the 3D canvas.
 */
export async function openCamp3d(page: Page): Promise<Locator> {
    await expect
        .poll(() => page.evaluate(() => (window as any).__pmdTestApi.campRendererPreference.state().offered), { message: 'the Forest offers no 3D view' })
        .toBe(true);
    await dockButton(page, '3D view (preview)').click();
    const canvas = page.locator('app-camp-3d-walk-host').getByRole('img', { name: /Forest Clearing in three dimensions/ });
    await expect(canvas).toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => (await camp3dState(page))?.frames ?? 0, { message: 'the camp drew no second frame', timeout: 30_000 }).toBeGreaterThan(1);
    return canvas;
}

/** Back to the painted camp by the dock's "2D view"; the 3D probe goes with the view. */
export async function closeCamp3d(page: Page, canvas: Locator): Promise<void> {
    await dockButton(page, '2D view').click();
    await expect(canvas).toBeHidden();
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.camp3d ?? null)).toBeNull();
}

/**
 * Pin the server clock `hours` after the bed was planted (plus a minute, so
 * the threshold is behind it), still trusted, and settle the garden the way
 * every garden entry point does. Resolves the bed after the settle.
 */
export async function growTo(page: Page, bed: FlowerSnapshot, hours: number): Promise<FlowerSnapshot | null> {
    expect(typeof bed.plantedAt, 'the bed was planted on the trusted clock').toBe('number');
    return page.evaluate(
        async ({ id, at }) => {
            const api = (window as any).__pmdTestApi;
            api.serverClock({ offsetMs: at - Date.now(), trusted: true });
            const after = await api.settleGarden();
            return (after.flowers.find((f: { instanceId: string }) => f.instanceId === id) ?? null) as FlowerSnapshot | null;
        },
        { id: bed.instanceId, at: bed.plantedAt! + hours * HOUR_MS + 60_000 },
    );
}
