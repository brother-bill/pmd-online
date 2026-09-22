import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * Beams in play (design doc 30 §3.3, ticket A5), driven through the real
 * game rather than through a stub.
 *
 * The unit specs pin which move names which beam and what geometry comes out
 * of `emitMoveVfx`. What they cannot reach is the half this file is for:
 *
 *  1. The Electric fallback is decided at RENDER time, against whatever the
 *     particle manifest on THIS client actually holds — a peer replaying our
 *     move is free to answer it differently. Only a live CDN can say whether
 *     `Thunder_Shock` is really absent from the 665-sheet dump, which is the
 *     whole premise of the fallback existing.
 *
 *     Note the move: Thunderbolt is authored to `Spark`, which resolves, so
 *     it keeps its puff (and its beam fallback stays inert) — exactly the
 *     "a beam is the floor, not an override" rule. Thunder Shock has no
 *     sheet under any name, so it is the one that falls through.
 *
 *  2. A floor advance plays `Column_White`. That column is emitted from the
 *     scene, on entry, with the leader's real tile under it — none of which
 *     exists outside a staged floor.
 *
 * Both assertions read `__pmdTestApi.particleLog()`, where a `PLAY_BEAM` is
 * logged under `event: 'beam'` alongside the particle events.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

/** Electric, and absent from the particle dump under every name. */
const SHEETLESS_ELECTRIC = 'Thunder Shock';
/** A `beam`-animation move: the shaft draws whether or not a sheet exists. */
const BEAM_MOVE = 'Ice Beam';

async function waitForTestApi(page: Page): Promise<void> {
    await page.goto(APP_URL);
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 15000 });
}

async function assetsReachable(page: Page): Promise<boolean> {
    return page.evaluate(async () => {
        try {
            const url = (window as any).__pmdTestApi.assetUrl('feature/hub-world/5327.png');
            const res = await fetch(url, { method: 'HEAD' });
            return res.ok;
        } catch {
            return false;
        }
    });
}

/** Quiz → hub → Tiny Woods → B1F staged, with a live player entity. */
async function enterDungeon(page: Page): Promise<void> {
    await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'));
    await page.getByRole('option', { name: /^play$/i }).click();

    const tinyWoods = page.getByRole('button', { name: /^\s*\d*\s*tiny woods\b/i });
    await expect(async () => {
        await page.keyboard.press('Enter');
        await expect(tinyWoods).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 30_000 });
    await tinyWoods.click();
    await page.getByRole('button', { name: /enter!/i }).click();

    await page.waitForFunction(
        () => {
            const state = (window as any).__pmdTestApi.dungeonState();
            return state.dungeonActive && state.player !== null;
        },
        { timeout: 60_000 },
    );
}

/** The engine only takes an action at the player prompt. */
async function atPlayerPhase(page: Page): Promise<void> {
    await page.waitForFunction(
        () => (window as any).__pmdTestApi.dungeonState().phase === 'player',
        { timeout: 60_000 },
    );
}

async function beamsInLog(page: Page): Promise<{ key: string; column?: boolean }[]> {
    return page.evaluate(() =>
        (window as any).__pmdTestApi.particleLog().filter((e: any) => e.event === 'beam'),
    );
}

test.describe('doc 30 §3.3 beams', () => {
    test('an Electric move with no sheet draws the Lightning beam', async ({ page }) => {
        test.setTimeout(180_000); // real asset loads (tileset + sprites)
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');
        await enterDungeon(page);
        await atPlayerPhase(page);

        await page.evaluate(() => (window as any).__pmdTestApi.clearParticleLog());
        await page.evaluate(
            move => (window as any).__pmdTestApi.useMove(move),
            SHEETLESS_ELECTRIC,
        );

        // Whiff or hit, the cast renders: combat-vfx fires down the facing
        // when nothing is in range, so this does not need a target.
        await page.waitForFunction(
            () =>
                (window as any).__pmdTestApi
                    .particleLog()
                    .some((e: any) => e.event === 'beam' && e.key === 'Lightning'),
            { timeout: 30_000 },
        );

        const log = await page.evaluate(() => (window as any).__pmdTestApi.particleLog());

        // The REQUEST carried the beam fallback on the wire, which is what a
        // peer needs to answer the same miss against its own manifest.
        const requested = log.find(
            (e: any) => e.event === 'particle' && e.key === 'Thunder_Shock',
        );
        expect(requested, 'the move asked for its own sheet first').toBeTruthy();
        expect(requested.beamFallback?.key).toBe('Lightning');

        // …and what RENDERED is the beam, reported under the beam's key.
        const resolved = log.filter((e: any) => e.event === 'particle-resolved');
        const shock = resolved.find((e: any) => e.key === 'Thunder_Shock');
        expect(shock, 'the scene resolved a Thunder Shock particle').toBeTruthy();
        expect(shock.usedFallback).toBe(true);
        expect(shock.resolved).toEqual(['Lightning']);
    });

    test('a beam move casts its shaft from the attacker', async ({ page }) => {
        test.setTimeout(180_000);
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');
        await enterDungeon(page);
        await atPlayerPhase(page);

        const before = await page.evaluate(
            () => (window as any).__pmdTestApi.dungeonState().player.position,
        );
        await page.evaluate(() => (window as any).__pmdTestApi.clearParticleLog());
        await page.evaluate(move => (window as any).__pmdTestApi.useMove(move), BEAM_MOVE);

        await page.waitForFunction(
            () =>
                (window as any).__pmdTestApi
                    .particleLog()
                    .some((e: any) => e.event === 'beam' && e.key === 'Beam'),
            { timeout: 30_000 },
        );

        const shaft = (await beamsInLog(page)).find(b => b.key === 'Beam') as any;
        // A cast, not a column: it starts on the attacker's own tile.
        expect(shaft.column).toBe(false);
        expect(shaft.from).toEqual({ x: before.x, y: before.y });
        expect(shaft.to).not.toEqual(shaft.from);
    });

    test('a floor advance plays a white arrival column', async ({ page }) => {
        test.setTimeout(180_000);
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');
        await enterDungeon(page);
        await atPlayerPhase(page);

        await page.evaluate(() => (window as any).__pmdTestApi.clearParticleLog());
        await page.evaluate(() => (window as any).__pmdTestApi.advanceFloor());

        await page.waitForFunction(
            () => (window as any).__pmdTestApi.dungeonState().floorNumber === 2,
            { timeout: 90_000 },
        );
        await page.waitForFunction(
            () =>
                (window as any).__pmdTestApi
                    .particleLog()
                    .some((e: any) => e.event === 'beam' && e.key === 'Column_White'),
            { timeout: 60_000 },
        );

        const column = (await beamsInLog(page)).find(b => b.key === 'Column_White') as any;
        expect(column.column).toBe(true);
        // The shaft drops straight down: same x, and the source is ABOVE.
        expect(column.from.x).toBe(column.to.x);
        expect(column.from.y).toBeLessThan(column.to.y);
        // …and it lands on the tile the party actually arrived on.
        const player = await page.evaluate(
            () => (window as any).__pmdTestApi.dungeonState().player.position,
        );
        expect(column.to).toEqual({ x: player.x, y: player.y });
    });
});
