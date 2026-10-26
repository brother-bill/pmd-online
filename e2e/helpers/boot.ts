import type { Page } from '@playwright/test';
import {
    enterDungeon,
    bootToHub as captureBootToHub,
    playFromMenu as capturePlayFromMenu,
} from '@singularity/pmd-capture/automation';
import type { BootOptions } from '@singularity/pmd-capture/automation';

// Keep existing e2e imports stable; the shared library owns the implementation.
export {
    DEFAULT_STARTER,
    type BootOptions,
    openApp,
    HUB_ASSET,
    DUNGEON_ASSETS,
    assetsReachable,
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

/**
 * The beats every e2e save spends up front: the square's entry cutscenes,
 * which own the input while they run (see `libs/pmd-capture`'s
 * `HUB_ENTRY_BEATS`, which this replaces for this suite), plus the chat
 * badge.
 *
 * `square.chat-intro` is the Quick Chat badge scene, and chat's town-feature
 * beat (`TOWN_FEATURES`): spending it keeps the chat widget, the emote wheel
 * and `sendChat` up for every spec, as a player has them after the guild
 * desk. It used to spend `square.chat`, a beat nothing in the game writes,
 * which kept chat open here while the real game's `chat-open` notice never
 * posted (2026-10-26). Only beats the game writes go here;
 * `town-beat-writers.spec.ts` holds every gate to that.
 */
export const HUB_ENTRY_BEATS = ['square.pond', 'act1.awakening', 'act1.tutorial', 'square.chat-intro'] as const;

/** The library's `bootToHub`, spending THIS suite's `HUB_ENTRY_BEATS` unless a spec passes its own. */
export function bootToHub(page: Page, opts: BootOptions = {}): Promise<void> {
    return captureBootToHub(page, { ...opts, beats: opts.beats ?? HUB_ENTRY_BEATS });
}

/** The library's `playFromMenu`, spending THIS suite's `HUB_ENTRY_BEATS` unless a spec passes its own. */
export function playFromMenu(page: Page, opts: BootOptions = {}): Promise<void> {
    return capturePlayFromMenu(page, { ...opts, beats: opts.beats ?? HUB_ENTRY_BEATS });
}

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
