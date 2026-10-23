import { test, expect } from '../helpers/fixtures';
import { BALANCE } from '@pmd-app/shared/config/balance.config';
import { enterDungeon } from '../helpers/boot';
import { expectReadableAtZoom, holdFarsightSpecs, popLeaderDamageNumber } from '../helpers/readable-text';

/**
 * Presentation probes for doc 30 §1.7 — the two halves of "no swing is
 * invisible", driven through the real game rather than through a stub:
 *
 *  1. A move the particle manifest has NO sheet for still renders. The
 *     probe asks the running game for such a Fire move
 *     (`__pmdTestApi.sheetlessMove`) and asserts the scene resolved it to
 *     Fire's fallback burst. The assertion is on `particle-resolved`, not on
 *     the emitted PLAY_PARTICLE: the payload only says what was ASKED for,
 *     and what this is about is what got drawn.
 *
 *     It used to NAME the move — Fire Punch, since #81. #221 then authored
 *     137 real particleKeys, Fire Punch got one (`Fire_Fang_Hit`), and the
 *     probe spent a day being called flaky for asserting that a move with a
 *     sheet had used a fallback. The set of sheetless moves is the exact
 *     thing this feature is about and it shrinks on purpose, so the probe
 *     reads it off the live manifest instead of carrying a copy.
 *
 *  2. The floor-entry card appears on a floor advance and then goes away on
 *     its own. It is not a dialog, so there is nothing to dismiss — the
 *     whole contract is "shows, then stops showing". On the same floor, the
 *     canvas's damage number still reads with the camera wheeled all the
 *     way out (`helpers/readable-text.ts`).
 *
 * Both live in one file on purpose: each needs a real dungeon entry (tileset
 * + sprite loads off the CDN), and that is the expensive part.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

/** The type whose fallback burst this probe asks for. */
const FALLBACK_TYPE = 'Fire';
const FIRE_FALLBACK = 'Ember.None';

/** `__pmdTestApi.sheetlessMove()` — a move that still has no sheet. */
interface SheetlessMove {
    move: string;
    key: string;
    fallbackKey: string;
}




/*
 * Serial, over the ONE page this worker booted.
 *
 * `fullyParallel` would otherwise be free to spread these tests across
 * workers, and each worker that takes one pays a full Phaser boot for it —
 * which is the cost `helpers/fixtures.ts` exists to stop paying. Serial keeps
 * the file on one boot, and `resetGame` between tests is what makes that safe.
 */
test.describe.configure({ mode: 'serial' });

test.describe('doc 30 §1.7 presentation', () => {
    test('a move with no sheet renders its type fallback', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();
        await enterDungeon(page);

        // Which Fire move is still living on the fallback, as the LIVE
        // manifest sees it. Null means the type has none left — a real
        // answer, and one nothing else in the suite would notice.
        const sheetless: SheetlessMove | null = await page.evaluate(
            type => (window as any).__pmdTestApi.sheetlessMove(type),
            FALLBACK_TYPE,
        );
        expect(
            sheetless,
            `no ${FALLBACK_TYPE} move is missing a sheet any more — every one of them ` +
                'now has an authored particleKey, so this probe has nothing left to ' +
                'prove the fallback with (pmd-move-overrides.ts, doc 30 §1.7)',
        ).toBeTruthy();
        expect(sheetless!.fallbackKey).toBe(FIRE_FALLBACK);
        console.log(`VFX fallback probe: ${sheetless!.move} → ${sheetless!.key}`);

        await page.evaluate(() => (window as any).__pmdTestApi.clearParticleLog());
        await page.evaluate(
            move => (window as any).__pmdTestApi.useMove(move),
            sheetless!.move,
        );

        // Whiff or hit, the swing renders: combat-vfx bursts on the tile we
        // swung at when nothing is in range, so this does not need a target.
        //
        // Waited for by KEY, not "any resolution": an enemy strike in the
        // same round resolves its own particle into this log, and a wait for
        // the first `particle-resolved` returns on THAT — then reads the log
        // before our swing is in it and reports a move that rendered fine as
        // never rendered.
        await page.waitForFunction(
            key =>
                (window as any).__pmdTestApi
                    .particleLog()
                    .some((e: any) => e.event === 'particle-resolved' && e.key === key),
            sheetless!.key,
            { timeout: 30_000 },
        );

        const log = await page.evaluate(() => (window as any).__pmdTestApi.particleLog());
        const resolved = log.filter((e: any) => e.event === 'particle-resolved');
        const swing = resolved.find((e: any) => e.key === sheetless!.key);

        expect(swing, `the scene resolved a ${sheetless!.move} particle`).toBeTruthy();
        expect(swing.usedFallback).toBe(true);
        expect(swing.resolved).toEqual([FIRE_FALLBACK]);

        // The request carried the fallback on the wire (what a PEER needs to
        // resolve the same miss against its own manifest)
        const requested = log.find(
            (e: any) => e.event === 'particle' && e.key === sheetless!.key,
        );
        expect(requested.fallbackKey).toBe(FIRE_FALLBACK);
    });

    test('the floor-entry card shows on arrival, then goes away', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();
        // Farsight Specs unlock the dungeon zoom, for the readable-text check
        // at the end; nothing about the card depends on the held item.
        await holdFarsightSpecs(page);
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

        // Canvas text on a floor at the most zoomed-out camera in the game
        // (owner 2026-10-22): a damage number drawn with the wheel all the way
        // out still reaches the readable floor. The phone's half is
        // `ui-scale-probe`'s.
        await expectReadableAtZoom(page, 'desktop, a dungeon floor', BALANCE.dungeonZoom.min, {
            afterZoom: () => popLeaderDamageNumber(page),
        });
    });
});
