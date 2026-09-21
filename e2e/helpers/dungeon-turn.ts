import type { Page } from '@playwright/test';

/**
 * Spending a TURN in a dungeon, for probes that drive the leader by keypress.
 *
 * `walk.ts` is the overworld's closed-loop walk — pixels, bursts and a wall
 * clock. A dungeon floor is turn-based, so none of that applies: a press
 * either buys a turn or it does not, and the only honest bound is turns
 * taken. `ally-tactics` grew this first and `secondary-terrain` needed the
 * same thing; this is the one copy.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

export interface Tile {
    x: number;
    y: number;
}

/**
 * Presses allowed per turn. A tap that lands mid-round is dropped BY DESIGN
 * (turn-pacing-probe's header) — so a step the floor has already agreed to
 * is retried rather than failed, and callers stay bounded by turns taken.
 */
const PRESS_ATTEMPTS = 6;

/** Where the leader is standing, in tiles. */
export async function leaderTile(page: Page): Promise<Tile> {
    return page.evaluate(() => {
        const p = (window as any).__pmdTestApi.dungeonState().player;
        return { x: p.position.x, y: p.position.y };
    });
}

/**
 * Spend ONE turn on `act`, and say whether it landed.
 *
 * Two things are going on, and neither is a stopwatch.
 *
 * The phase wait is not politeness: the engine only takes input in `player`
 * (`DungeonTurnStore.isPlayerTurn`). And even then a tap that arrives while
 * the round is still resolving is dropped — that is the documented input
 * behaviour, not a bug (turn-pacing-probe's header), so an action the floor
 * has already agreed to is REPRESSED rather than failed. The per-attempt
 * bound is a retry budget; what the caller counts is turns taken.
 */
export async function takeTurn(page: Page, act: () => Promise<void>): Promise<boolean> {
    const before = await page.evaluate(
        () => (window as any).__pmdTestApi.dungeonState().turnNumber,
    );
    for (let attempt = 0; attempt < PRESS_ATTEMPTS; attempt++) {
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.dungeonState().phase === 'player',
            undefined,
            { timeout: 15_000 },
        );
        await act();
        const landed = await page
            .waitForFunction(
                (t: number) => (window as any).__pmdTestApi.dungeonState().turnNumber > t,
                before,
                { timeout: 3_000 },
            )
            .then(() => true)
            .catch(() => false);
        if (landed) return true;
    }
    return false;
}
