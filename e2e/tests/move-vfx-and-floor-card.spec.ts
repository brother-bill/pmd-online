import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * Presentation probes for doc 30 §1.7 — the two halves of "no swing is
 * invisible", driven through the real game rather than through a stub:
 *
 *  1. A move the particle manifest has NO sheet for still renders. The
 *     probe asks for Fire Punch (one of the 177 EoS moves that used to
 *     render nothing at all) and asserts the scene resolved it to Fire's
 *     fallback burst. The assertion is on `particle-resolved`, not on the
 *     emitted PLAY_PARTICLE: the payload only says what was ASKED for, and
 *     what this is about is what got drawn.
 *
 *  2. The floor-entry card appears on a floor advance and then goes away on
 *     its own. It is not a dialog, so there is nothing to dismiss — the
 *     whole contract is "shows, then stops showing".
 *
 * Both live in one file on purpose: each needs a real dungeon entry (tileset
 * + sprite loads off the CDN), and that is the expensive part.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

/** A Fire move with no sheet of its own — the fallback's reason to exist. */
const SHEETLESS_MOVE = 'Fire Punch';
const FIRE_FALLBACK = 'Ember.None';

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

    // The hub binds Enter → dungeon select; scene creation is async, so
    // keep knocking until the dialog answers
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

test.describe('doc 30 §1.7 presentation', () => {
    test('a move with no sheet renders its type fallback', async ({ page }) => {
        test.setTimeout(180_000); // real asset loads (tileset + sprites)
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');
        await enterDungeon(page);

        // The engine only takes an action at the player prompt
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.dungeonState().phase === 'player',
            { timeout: 60_000 },
        );

        await page.evaluate(() => (window as any).__pmdTestApi.clearParticleLog());
        await page.evaluate(
            move => (window as any).__pmdTestApi.useMove(move),
            SHEETLESS_MOVE,
        );

        // Whiff or hit, the swing renders: combat-vfx bursts on the tile we
        // swung at when nothing is in range, so this does not need a target.
        await page.waitForFunction(
            () =>
                (window as any).__pmdTestApi
                    .particleLog()
                    .some((e: any) => e.event === 'particle-resolved'),
            { timeout: 30_000 },
        );

        const log = await page.evaluate(() => (window as any).__pmdTestApi.particleLog());
        const resolved = log.filter((e: any) => e.event === 'particle-resolved');
        const firePunch = resolved.find((e: any) => e.key === 'Fire_Punch');

        expect(firePunch, 'the scene resolved a Fire Punch particle').toBeTruthy();
        expect(firePunch.usedFallback).toBe(true);
        expect(firePunch.resolved).toEqual([FIRE_FALLBACK]);

        // The request carried the fallback on the wire (what a PEER needs to
        // resolve the same miss against its own manifest)
        const requested = log.find(
            (e: any) => e.event === 'particle' && e.key === 'Fire_Punch',
        );
        expect(requested.fallbackKey).toBe(FIRE_FALLBACK);
    });

    test('the floor-entry card shows on arrival, then goes away', async ({ page }) => {
        test.setTimeout(180_000);
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');
        await enterDungeon(page);

        const card = page.locator('app-dungeon-floor-card .floor-card');
        // B1F's own card may still be on screen from the entry fade — wait
        // it out, so what the probe below records is the floor we ASK for.
        await expect(card).toBeHidden({ timeout: 30_000 });

        // The card holds for ~1.2s and that is the whole window, so it is
        // watched from INSIDE the page on rAF rather than polled over CDP:
        // a busy runner can walk straight past a 1.2s element between two
        // Playwright poll ticks and report a card that did appear as absent.
        await page.evaluate(() => {
            const probe = { text: null as string | null, gone: false };
            (window as any).__cardProbe = probe;
            const tick = () => {
                const el = document.querySelector('app-dungeon-floor-card .floor-card');
                if (el) probe.text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
                else if (probe.text !== null) probe.gone = true;
                requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
        });

        await page.evaluate(() => (window as any).__pmdTestApi.advanceFloor());

        // It is a card, not a dialog: nothing dismisses it and nothing traps
        // focus in it — it shows, then it stops being there.
        await page.waitForFunction(() => (window as any).__cardProbe.gone === true, {
            timeout: 90_000,
        });
        const cardText = await page.evaluate(() => (window as any).__cardProbe.text as string);
        expect(cardText).toContain('B2F');
        expect(cardText).toMatch(/tiny woods/i);

        // …and the one announcement went to the message log's live region
        const messages = await page.evaluate(
            () => (window as any).__pmdTestApi.dungeonState().messages,
        );
        expect(messages.some((m: string) => /B2F/.test(m))).toBe(true);
    });
});
