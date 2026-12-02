import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { openApp } from '../helpers/boot';

/**
 * A browser that cannot draw the game with WebGL gets a page saying so, not
 * a splash that never lifts (launch day, 2026-12-02):
 *
 * - PMD-ONLINE-1M, `Error: WebGL unsupported` from `new Phaser.Game` (Chrome
 *   on Android 10): no WebGL at all is the probe's case here.
 * - PMD-ONLINE-1D, a SecurityError from `texImage2D` inside Phaser's first
 *   texture uploads (Firefox on Windows, a fingerprinting protection): every
 *   image upload refused, while the probe's canvas upload goes through, so
 *   it is the guard on the live renderer that has to catch it.
 *
 * Each asserts the page, its focus, ONE handled report, and no uncaught
 * error. The first then takes the page's Canvas renderer and sees the game
 * boot on it. `webgl-support.spec.ts` and `render-failure-page.component.spec.ts`
 * hold the rest (the probe's verdicts, the creation-time catch, the steps
 * per browser).
 *
 * COLD BOOT: the subject is the boot itself, in a browser whose WebGL is
 * patched by an init script before any of the app's code runs. The shared
 * `{ game }` page has booted on real WebGL long before a spec gets it.
 */

const PAGE = 'app-render-failure-page [role="alert"]';

/** Uncaught errors, and the crash reporter's lines about this failure. */
function watch(page: Page) {
    const uncaught: string[] = [];
    const reports: string[] = [];
    page.on('pageerror', error => uncaught.push(String(error)));
    page.on('console', message => {
        if (message.text().includes('[crash-report]') && message.text().includes('Game could not start')) {
            reports.push(message.text());
        }
    });
    return { uncaught, reports };
}

test('no WebGL: the page instead of a dead splash, and the game on Canvas from it (PMD-ONLINE-1M)', async ({ page }) => {
    await page.addInitScript(() => {
        const getContext = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
            if (/webgl/.test(kind)) return null;
            return (getContext as (...args: unknown[]) => unknown).call(this, kind, ...rest);
        } as typeof getContext;
    });
    const { uncaught, reports } = watch(page);
    await openApp(page);

    const failure = page.locator(PAGE);
    await expect(failure).toBeVisible();
    await expect(failure).toHaveAttribute('data-reason', 'no-webgl');
    await expect(failure.getByRole('heading', { level: 1 })).toHaveText("PMD Online can't start its graphics");
    await expect(failure.getByRole('button', { name: 'Try again' })).toBeFocused();
    await expect(page.locator('#pmd-boot-splash'), 'the splash is retired').toHaveCount(0);
    await expect(page.locator('#game-container canvas'), 'no game behind it').toHaveCount(0);
    expect(reports, 'one handled report').toHaveLength(1);
    expect(uncaught, 'nothing uncaught').toEqual([]);

    await failure.getByRole('button', { name: 'Play with simple graphics' }).click();
    await expect(failure).toHaveCount(0);
    await expect(page.locator('#game-container canvas')).toHaveCount(1);
    await expect
        .poll(() => page.evaluate(() => (window as any).__pmdTestApi.currentScene?.() ?? null), {
            message: 'the Canvas game never reached a scene',
        })
        .not.toBeNull();
});

test('a browser that refuses texture uploads: the page, not an uncaught SecurityError (PMD-ONLINE-1D)', async ({ page }) => {
    await page.addInitScript(() => {
        const refuse = (original: (...args: unknown[]) => unknown) =>
            function (this: WebGLRenderingContext, ...args: unknown[]) {
                if (args.at(-1) instanceof HTMLImageElement) {
                    throw new DOMException('The operation is insecure.', 'SecurityError');
                }
                return original.apply(this, args);
            };
        const proto = WebGLRenderingContext.prototype as unknown as { texImage2D: (...args: unknown[]) => unknown };
        proto.texImage2D = refuse(proto.texImage2D);
    });
    const { uncaught, reports } = watch(page);
    await openApp(page);

    const failure = page.locator(PAGE);
    await expect(failure).toBeVisible();
    await expect(failure).toHaveAttribute('data-reason', 'blocked');
    await expect(failure.getByRole('button', { name: 'Try again' })).toBeFocused();
    expect(reports, 'one handled report').toHaveLength(1);
    expect(uncaught, 'nothing uncaught').toEqual([]);
});
