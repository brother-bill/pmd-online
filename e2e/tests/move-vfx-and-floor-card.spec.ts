import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * Presentation probes for doc 30 §1.7 — the two halves of "no swing is
 * invisible", driven through the real game rather than through a stub:
 *
 *  1. A move the particle manifest has NO sheet for still renders. The probe
 *     swings a move that is still on the fallback tier and asserts the scene
 *     resolved it to that move's TYPE burst. The assertion is on
 *     `particle-resolved`, not on the emitted PLAY_PARTICLE: the payload only
 *     says what was ASKED for, and what this is about is what got drawn.
 *
 *     **Which move is not this file's to decide (PR #221, 2026-09-21).** It
 *     used to hard-code Fire Punch — one of the 177 EoS moves that rendered
 *     nothing at all before doc 30 §1.7 — and then #221 authored 137 real
 *     particleKeys in a single pass, `firepunch` among them
 *     (`pmd-move-overrides.ts`). Fire Punch has had a sheet ever since, so
 *     `usedFallback` could never be true again and the probe asserted
 *     behaviour the product had deliberately stopped having. The move now
 *     comes from `__pmdTestApi.movesUsingFallback()` — the same `fallback`
 *     tier `pnpm run audit:move-vfx` counts, computed against the manifest
 *     THIS client loaded — so the next authoring pass moves the pick instead
 *     of breaking the spec. If that list ever empties, there is no fallback
 *     left to prove and the test says so and skips.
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

/** One row of `__pmdTestApi.movesUsingFallback()`. */
interface FallbackMove {
    id: string;
    name: string;
    type: string;
    category: string;
    range: string;
    animationType: string;
    particleKey: string;
    fallbackKey: string;
    resolvedFallback: string;
    beamKey?: string;
    beamFallbackKey?: string;
    charge: boolean;
}

/**
 * The move this probe can swing, out of the ones still on a fallback.
 *
 * Four conditions, and each is a way the swing would render something other
 * than the type burst this test is about:
 *
 * - **melee at front-1** — with nothing in range the whiff still bursts, on
 *   the tile we swung at (`combat-vfx.ts`'s `melee` case). The probe does
 *   not place an enemy, so that is the path it takes; a `special`/`room`
 *   move's geometry is a different promise.
 * - **not Status** — a status move's VFX hang off its effect, not its swing.
 * - **not a charge move** — Bounce's first use spends the turn charging and
 *   emits nothing.
 * - **no beam** — an Electric miss draws `Lightning` INSTEAD of the burst
 *   (`play-particle-event.ts`), which is a different assertion than this one.
 */
function pickProbeMove(rows: FallbackMove[]): FallbackMove | undefined {
    return rows.find(
        move =>
            move.animationType === 'melee' &&
            move.range === 'front-1' &&
            move.category !== 'Status' &&
            !move.charge &&
            !move.beamKey &&
            !move.beamFallbackKey,
    );
}

async function waitForTestApi(page: Page): Promise<void> {
    await page.goto('/');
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

        // The fallback tier as THIS client's manifest sees it. Null means the
        // particle manifest never loaded, which would make an empty list read
        // as "every move has art" — a false pass, so it is asserted apart.
        const fallbacks: FallbackMove[] | null = await page.evaluate(() =>
            (window as any).__pmdTestApi.movesUsingFallback(),
        );
        expect(fallbacks, 'the scene never loaded a particle manifest').not.toBeNull();

        const probe = pickProbeMove(fallbacks!);
        console.log(
            `moves still on a type fallback: ${fallbacks!.length}` +
                (probe ? ` — swinging ${probe.name} (${probe.type})` : ''),
        );
        test.skip(
            !probe,
            `no move is on a type fallback any more (${fallbacks!.length} listed, none swingable)` +
                ' — nothing left for this probe to prove',
        );

        await page.evaluate(() => (window as any).__pmdTestApi.clearParticleLog());
        await page.evaluate(move => (window as any).__pmdTestApi.useMove(move), probe!.name);

        // Whiff or hit, the swing renders: combat-vfx bursts on the tile we
        // swung at when nothing is in range, so this does not need a target.
        await page.waitForFunction(
            key =>
                (window as any).__pmdTestApi
                    .particleLog()
                    .some((e: any) => e.event === 'particle-resolved' && e.key === key),
            probe!.particleKey,
            { timeout: 30_000 },
        );

        const log = await page.evaluate(() => (window as any).__pmdTestApi.particleLog());
        const resolved = log.filter((e: any) => e.event === 'particle-resolved');
        const swing = resolved.find((e: any) => e.key === probe!.particleKey);

        expect(swing, `the scene resolved a ${probe!.name} particle`).toBeTruthy();
        expect(swing.usedFallback).toBe(true);
        expect(swing.resolved).toEqual([probe!.resolvedFallback]);

        // The request carried the fallback on the wire (what a PEER needs to
        // resolve the same miss against its own manifest)
        const requested = log.find(
            (e: any) => e.event === 'particle' && e.key === probe!.particleKey,
        );
        expect(requested.fallbackKey).toBe(probe!.fallbackKey);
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
