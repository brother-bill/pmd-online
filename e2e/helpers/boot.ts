import type { Page } from '@playwright/test';
import { enterDungeon } from '@singularity/pmd-capture/automation';

// Keep existing e2e imports stable; the shared library owns the implementation.
export {
    DEFAULT_STARTER,
    HUB_ENTRY_BEATS,
    type BootOptions,
    openApp,
    HUB_ASSET,
    DUNGEON_ASSETS,
    assetsReachable,
    bootToHub,
    playFromMenu,
    waitForHub,
    enterSquare,
    waitForChatLayer,
    enterRoad,
    enterPlot,
    enterNorth,
    enterSouth,
    type DungeonOptions,
    enterDungeon,
    openGateMap,
    waitForFloor,
    atPlayerPhase,
} from '@singularity/pmd-capture/automation';

/** Enter through the normal gate, then advance to the guardian's intro. */
export async function enterBossFloor(page: Page, dungeonId: string, seed: number): Promise<void> {
    await page.evaluate(value => {
        const api = (window as unknown as {
            __pmdTestApi: { pinNextRunSeed(seed: number): void };
        }).__pmdTestApi;
        api.pinNextRunSeed(value);
    }, seed);
    await enterDungeon(page, dungeonId);
    const jumped = await page.evaluate(() => (window as unknown as {
        __pmdTestApi: { jumpToFloor(floor: number): Promise<boolean> };
    }).__pmdTestApi.jumpToFloor(99));
    if (!jumped) throw new Error(`Could not enter the boss floor of ${dungeonId}`);
    await page.waitForFunction(id => {
        const api = (window as unknown as {
            __pmdTestApi: { bossEncounter(): { dungeonId: string } | null };
        }).__pmdTestApi;
        return api.bossEncounter()?.dungeonId === id;
    }, dungeonId);
    await page.locator('app-story-text-dialog').waitFor({ state: 'visible' });
}
