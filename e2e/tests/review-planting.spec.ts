import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { recordsDir } from '../../scripts/lib/records-dir.cjs';
import { closeDialog } from '../helpers/close-dialog';
import {
    LAVENDER_STRIP_FILE,
    buyWateringCan,
    camp3dDampBeds,
    closeCamp3d,
    expectStripFrame,
    growTo,
    inspectBed,
    openCamp3d,
    plantLavender,
    plantingGuide,
    sceneSprites,
    standOnForestPlot,
    waterFromInspect,
} from '../helpers/planting';

/**
 * REVIEW SCREENSHOTS, NOT A TEST OF THE SUITE (#4607). Skipped unless
 * `PMD_REVIEW_SHOTS=1`, and never tagged `@smoke`.
 *
 * Walks `garden-planting.spec.ts`'s journey (the same helpers,
 * `helpers/planting.ts`) once per review viewport, 2560×1440 and 390×844,
 * and writes what a reviewer looks at into `review/planting-growth/` in the
 * records folder (`scripts/lib/records-dir.cjs`; `PMD_REVIEW_DIR` overrides
 * it, as in `home-3d.spec.ts`):
 *
 * - `guide-<w>x<h>.png`: the planting guide over the Wares counter;
 * - `mound-`, `sprout-`, `bloom-<w>x<h>.png`: the bed at each stage in 2D;
 * - `inspect-<w>x<h>.png`: the inspect line and its choice list;
 * - `watered-2d-`, `watered-3d-<w>x<h>.png`: the wet soil and sparkle;
 *
 * and each 2D shot again as `…-close-<w>x<h>.png`, the middle third of the
 * screen, where the camera has the walker and the bed above it.
 *
 * Run it from `e2e/`, outside an automated agent job, against the live CDN so the art
 * is today's:
 *
 *     PMD_E2E_ASSETS=live PMD_REVIEW_SHOTS=1 npx playwright test review-planting
 *
 * Only waits on state; nothing here asserts more than the helpers need to
 * know the picture is the one it is named for.
 */

const REVIEW = process.env['PMD_REVIEW_SHOTS'] === '1';
const OUT_DIR = process.env['PMD_REVIEW_DIR'] ?? recordsDir('review', 'planting-growth');

const VIEWPORTS = [
    { width: 2560, height: 1440 },
    { width: 390, height: 844 },
] as const;

/** Write one capture to the review folder and attach it to the report. */
async function shot(page: Page, name: string, close = false): Promise<void> {
    const viewport = page.viewportSize()!;
    const suffix = `${viewport.width}x${viewport.height}`;
    const write = async (file: string, body: Buffer) => {
        await test.info().attach(file, { body, contentType: 'image/png' });
        mkdirSync(OUT_DIR, { recursive: true });
        writeFileSync(join(OUT_DIR, `${file}.png`), body);
    };
    await write(`${name}-${suffix}`, await page.screenshot());
    if (close) {
        const w = Math.round(viewport.width / 3);
        const h = Math.round(viewport.height / 3);
        await write(`${name}-close-${suffix}`, await page.screenshot({ clip: { x: w, y: h, width: w, height: h } }));
    }
}

test.describe.configure({ mode: 'serial' });

test.describe('#4607 review screenshots — planting and growth', () => {
    test.skip(!REVIEW, 'review screenshots: set PMD_REVIEW_SHOTS=1');

    for (const viewport of VIEWPORTS) {
        test(`${viewport.width}x${viewport.height}: the guide, the mound, the inspect line, the watered look in 2D and 3D, the sprout and the bloom`, async ({ game }) => {
            const { page } = game;
            // A review walk, two views and seven captures, over the 90s default.
            test.slow();
            await game.skipWithoutAssets([LAVENDER_STRIP_FILE]);
            const before = page.viewportSize();
            await page.setViewportSize(viewport);
            try {
                // The guide, over the counter that sold the can.
                const shop = await buyWateringCan(page);
                const guide = plantingGuide(page);
                await expect(guide).toBeVisible();
                await expect(guide.locator('.timelapse [role="img"]').first()).toBeVisible();
                await shot(page, 'guide');
                await closeDialog(guide);
                await closeDialog(shop);

                // The plot, a bed planted: the dirt mound.
                await standOnForestPlot(page);
                const bed = await plantLavender(page);
                await expectStripFrame(page, 0, 'dirt mound');
                await shot(page, 'mound', true);

                // The inspect line and its choices, once they are up.
                const box = await inspectBed(page);
                await expect(box.locator('.choice-list')).toBeVisible();
                await shot(page, 'inspect');

                // Watered from that list: wet soil and the sparkle.
                await waterFromInspect(page, box, bed.instanceId);
                await expect.poll(async () => (await sceneSprites(page, 'garden-sparkle')).length, { timeout: 30_000 }).toBe(1);
                await shot(page, 'watered-2d', true);

                // The same bed in the camp's 3D view.
                const canvas = await openCamp3d(page);
                await expect.poll(() => camp3dDampBeds(page), { timeout: 30_000 }).toBe(1);
                await shot(page, 'watered-3d');
                await closeCamp3d(page, canvas);

                // Grown on the server clock.
                expect((await growTo(page, bed, 8))?.stage).toBe('sprout');
                await expectStripFrame(page, 1, 'sprout');
                await shot(page, 'sprout', true);
                expect((await growTo(page, bed, 24))?.stage).toBe('bloom');
                await expectStripFrame(page, 3, 'bloom');
                await shot(page, 'bloom', true);
            } finally {
                if (before) await page.setViewportSize(before);
            }
        });
    }
});
