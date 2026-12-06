import type { Page } from '@playwright/test';
import { expect, test } from '../helpers/fixtures';
import { leanInto, waitForPlayerControl } from '../helpers/walk';
import { houseFault, roomWallFault, type ActorReach } from '../helpers/wall-clearance';

/**
 * The walker never clips into the house (owner playtest 2026-11-21: "im
 * walking through the door … before I can enter. My pokemon clips into the
 * building", and indoors "i clip through the wall, or part of my sprite
 * does … regardless of pokemon size").
 *
 * In a real browser, on the real CDN models, in 3D: the walker leans on the
 * house's front from the porch on the three camps whose houses stand
 * differently (Forest at full size; the Garden's one path and Spring's sign
 * behind the house, where the model is fitted, `fitHouseModel`), and on
 * the room's back wall and both side walls. The probes hand over the drawn
 * bodies' geometry (`walkerClearance`) and `helpers/wall-clearance.ts`
 * judges it. What is not a browser's question is a unit spec's: every
 * structure and tier against every camp's routes
 * (`plot-prop-colliders.spec.ts`), the upright depth against walls for the
 * smallest, a medium and the largest sprite at every azimuth stop
 * (`pmd-billboard.spec.ts`), the side-wall clamp for each size
 * (`home-3d-actors.spec.ts`), and every room of every house tier with the
 * roster's narrowest and widest real frames at the room's whole zoom range
 * (`home-3d-wall-clearance.spec.ts`).
 */
test.describe.configure({ mode: 'serial' });

interface CampClearance {
    readonly house: { minX: number; maxX: number; minZ: number; maxZ: number } | null;
    readonly actors: ActorReach[];
}

interface RoomClearance {
    readonly walls: { left: number; right: number; back: number };
    readonly actors: ActorReach[];
}

/** Arrive on camp `terrain` in 3D, its house model standing. */
async function arriveIn3d(page: Page, terrain: string): Promise<void> {
    await page.evaluate(async id => {
        const api = (window as any).__pmdTestApi;
        api.campRendererPreference.clear();
        api.pickTerrain(id);
        await api.setHomeTier(1);
        await api.openPlot();
    }, terrain);
    await page.waitForFunction(
        id => (window as any).__pmdTestApi.currentScene() === 'PlotScene' && (window as any).__pmdTestApi.plotBase()?.terrain === id && !!(window as any).__pmdTestApi.playerPos(),
        terrain,
        { timeout: 60_000 },
    );
    await waitForPlayerControl(page);
    // Drawing, the house's model in (not its placeholder), and the keys grid-aligned.
    // The predicate must stay SYNCHRONOUS: `waitForFunction` does not await a
    // promise, it takes one as truthy, so an `async` predicate passed at once
    // and the test leaned on a camp whose view had not mounted yet (nightly
    // 47631827293: the house was still held, `walkerClearance().house` null).
    // `walkerClearance` answers at once (`camp-3d-probe.ts`).
    await page.waitForFunction(() => {
        const camp = (window as any).__pmdTestApi.camp3d;
        const state = camp?.state();
        if (!((state?.frames ?? 0) > 1 && state?.counts?.house && !state?.counts?.houseHeld && state?.inputYaw === 0)) return false;
        return !!camp.walkerClearance()?.house;
    }, undefined, { timeout: 60_000 });
}

for (const terrain of ['forest', 'garden', 'spring']) {
    test(`${terrain}: leaning on the house from the porch, the walker stops outside it, in front of its walls`, async ({ game }, testInfo) => {
        const { page } = game;
        await game.skipWithoutAssets();
        await arriveIn3d(page, terrain);
        const door = await page.evaluate(() => (window as any).__pmdTestApi.plotBase().door as { x: number; y: number });
        expect(await page.evaluate(([x, y]) => (window as any).__pmdTestApi.placeWalker(x, y), [door.x, door.y + 32])).toBe(true);
        const parked = await leanInto(page, 'ArrowUp', `${terrain} porch to the house`);
        // The doorstep: on the door line, never past it.
        expect(parked.y, 'the walker stops on the door line').toBeGreaterThanOrEqual(door.y - 0.5);
        const clearance = await page.evaluate(() => (window as any).__pmdTestApi.camp3d.walkerClearance() as CampClearance);
        const leader = clearance.actors.find(actor => actor.id === 'leader');
        expect(leader, 'the leader is drawn').toBeDefined();
        expect(houseFault(clearance.house!, leader!)).toBeNull();
        // …and the door's prompt is up there, so the enter starts in front of the door.
        await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.camp3d.state().prompt as string | null)).not.toBeNull();
        await page.screenshot({ path: testInfo.outputPath(`${terrain}-doorstep.png`) });
    });
}

test('in the room, the walker on the back wall and either side wall stays wholly inside the walls', async ({ game }, testInfo) => {
    const { page } = game;
    await game.skipWithoutAssets();
    await page.evaluate(() => (window as any).__pmdTestApi.homeRendererPreference.clear());
    // The house is entered from the PLOT, at a tier with a room, as home-3d
    // enters it: `openPlotHouse` asks the live scene to step through its door,
    // so from the square (where the reset leaves every test) it is false
    // forever, and at tier 0 the door opens onto the tent, which has no room.
    await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        await api.setHomeTier(1);
        await api.openPlot();
    });
    await page.waitForFunction(
        () => (window as any).__pmdTestApi.currentScene() === 'PlotScene' && !!(window as any).__pmdTestApi.playerPos(),
        undefined,
        { timeout: 60_000 },
    );
    await expect(async () => {
        expect(await page.evaluate(() => (window as any).__pmdTestApi.openPlotHouse())).toBe(true);
    }).toPass({ timeout: 60_000 });
    expect(await page.evaluate(() => (window as any).__pmdTestApi.currentScene())).toBe('HomeRoomScene');
    await page.waitForFunction(() => ((window as any).__pmdTestApi.home3d?.state()?.frames ?? 0) > 1, undefined, { timeout: 60_000 });
    await waitForPlayerControl(page);
    for (const keys of [['ArrowUp'], ['ArrowUp', 'ArrowLeft'], ['ArrowUp', 'ArrowRight']]) {
        await leanInto(page, keys, `the room, ${keys.join('+')}`);
        const clearance = await page.evaluate(() => (window as any).__pmdTestApi.home3d.walkerClearance() as RoomClearance | null);
        expect(clearance, 'a room with walls').not.toBeNull();
        for (const actor of clearance!.actors) expect(roomWallFault(clearance!.walls, actor), keys.join('+')).toBeNull();
        await page.screenshot({ path: testInfo.outputPath(`room-${keys.join('-')}.png`) });
    }
});
