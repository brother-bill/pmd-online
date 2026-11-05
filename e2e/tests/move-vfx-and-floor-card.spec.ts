import { test, expect } from '../helpers/fixtures';
import { BALANCE } from '@pmd-app/shared/config/balance.config';
import { enterDungeon } from '../helpers/boot';
import { expectReadableAtZoom, holdFarsightSpecs, readWithLeaderDamageNumber } from '../helpers/readable-text';

/**
 * Presentation probe for doc 30 §1.7 — "no swing is invisible", driven
 * through the real game rather than through a stub: the floor-entry card
 * appears on a floor advance and then goes away on its own. It is not a
 * dialog, so there is nothing to dismiss — the whole contract is "shows,
 * then stops showing". On the same floor, the canvas's damage number still
 * reads with the camera wheeled all the way out (`helpers/readable-text.ts`).
 *
 * The other half, a move the particle manifest has no sheet for rendering
 * its type's fallback burst, was a second test here until 2026-11-05. It is
 * `particle-fallback.spec.ts` ("falls back to the type key when the move's
 * own sheet is missing", "plays the fallback as ONE sheet…", "survives the
 * trip through the replayable VFX shape (MP parity)").
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

test.describe('doc 30 §1.7 presentation', () => {
    test('the floor-entry card shows on arrival, then goes away', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();
        // Farsight Specs unlock the dungeon zoom, for the readable-text check
        // at the end; nothing about the card depends on the held item.
        await holdFarsightSpecs(page);
        await enterDungeon(page);

        const card = page.locator('app-scene-loading-curtain .curtain');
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
                const el = document.querySelector('app-scene-loading-curtain .curtain');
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

        // Canvas text on a floor at the most zoomed-out camera in the game
        // (owner 2026-10-22): a damage number drawn with the wheel all the way
        // out still reaches the readable floor. The phone's half is
        // `ui-scale-probe`'s.
        await expectReadableAtZoom(page, 'desktop, a dungeon floor', BALANCE.dungeonZoom.min, {
            read: readWithLeaderDamageNumber(page),
        });
    });
});
