import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { HUB_ASSET, assetsReachable, enterNorth, openApp, playFromMenu, waitForChatLayer } from '../helpers/boot';
import { waitForPlayerControl } from '../helpers/walk';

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
 * - A context lost under a running game and not given back (2026-12-25,
 *   beside PMD-ONLINE-H1 and -3M): the last test, through WEBGL_lose_context.
 *   It ends on a game whose loop a throw stopped (PMD-ONLINE-CP): not this
 *   page but the loading card's own "stopped" state, with its Reload.
 *
 * Each asserts the page, its focus, ONE handled report, and no uncaught
 * error. The first then takes the page's Canvas renderer ("Play with simple
 * graphics") and plays on it: the main menu, the square with its chat layer
 * built, the Guild Grounds, and Marowak's Colosseum with its crowd seated,
 * the scenes that met Canvas's gaps (`shared/lib/rendering/canvas-renderer.ts`:
 * the crowd's GPU layer threw, NineSlice and gradient fills drew nothing or
 * garbage), with nothing uncaught on the way. `test.slow()`: every frame of
 * that walk is painted by the CPU. `webgl-support.spec.ts` and
 * `render-failure-page.component.spec.ts` hold the rest (the probe's verdicts,
 * the creation-time catch, the steps per browser), and each fallback has its
 * own unit spec.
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
        if (message.text().includes('[crash-report]') && /Game (could not start|stopped drawing)/.test(message.text())) {
            reports.push(message.text());
        }
    });
    return { uncaught, reports };
}

test('no WebGL: the page instead of a dead splash, and the game on Canvas from it (PMD-ONLINE-1M)', async ({ page }) => {
    test.slow(); // a cold boot and three scenes (the square, the Guild Grounds, the Colosseum), every frame painted by the CPU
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
    expect(await page.evaluate(() => (window as any).__pmdTestApi.rendererType?.() ?? null), 'Phaser.CANVAS').toBe(1);

    // The rest plays the game on Canvas, which needs the CDN's art.
    test.skip(!(await assetsReachable(page, [HUB_ASSET, 'feature/district/north.png'])), 'game asset CDN unreachable here');

    // The main menu's Play, into the square (the quiz and entry beats spent).
    await playFromMenu(page);
    await waitForChatLayer(page);
    expect(uncaught, 'nothing uncaught in the square').toEqual([]);

    // The Guild Grounds, then Hitmonchan's gate into the Colosseum.
    await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        await api.arrange(async () => {
            await api.markStoryBeat('act1.lugia');
            await api.markStoryBeat('square.dojo');
        });
        api.colosseumGate(true);
    });
    await enterNorth(page);
    await waitForPlayerControl(page, 60_000);
    await page.evaluate(() => {
        void (window as any).__pmdTestApi.openDistrictStation('colosseum');
    });
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'ColosseumScene', undefined, {
        timeout: 60_000,
    });
    await expect(page.getByTestId('colosseum-panel')).toHaveAttribute('data-phase', 'start', { timeout: 60_000 });
    // The stands seated on plain sprites, where the GPU layer used to throw.
    await expect
        .poll(() => page.evaluate(() => (window as any).__pmdTestApi.colosseumState()?.crowdCast?.bodies ?? 0), {
            message: 'the crowd never took its seats on Canvas',
            timeout: 60_000,
        })
        .toBeGreaterThan(0);
    expect(uncaught, 'nothing uncaught in the Colosseum').toEqual([]);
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

test('a WebGL context lost for good: the page over the paused game, back in the game if it returns, or on Canvas from it', async ({ page }) => {
    const { uncaught, reports } = watch(page);
    await openApp(page);
    const scene = () => page.evaluate(() => (window as any).__pmdTestApi.currentScene?.() ?? null);
    await expect.poll(scene, { message: 'the game never reached a scene' }).not.toBeNull();

    // The extension has to be asked for while there is a context.
    await page.evaluate(() => {
        const canvas = document.querySelector<HTMLCanvasElement>('#game-container canvas');
        const gl = canvas?.getContext('webgl');
        (window as any).__loss = gl?.getExtension('WEBGL_lose_context');
        (window as any).__loss.loseContext();
    });
    const failure = page.locator(PAGE);
    await expect(failure).toBeVisible({ timeout: 30_000 });
    await expect(failure).toHaveAttribute('data-reason', 'no-webgl');
    await expect(failure.getByRole('button', { name: 'Try again' })).toBeFocused();
    await expect(page.locator('#game-container canvas'), 'the game is kept behind it').toHaveCount(1);

    await page.evaluate(() => (window as any).__loss.restoreContext());
    await expect(failure, 'the context came back').toHaveCount(0);
    expect(await scene(), 'and the game with it').not.toBeNull();
    const drawn = await page.evaluate(() => {
        const canvas = document.querySelector<HTMLCanvasElement>('#game-container canvas');
        const gl = canvas?.getContext('webgl');
        return { canvas: [0, 0, canvas?.width, canvas?.height], viewport: gl && Array.from(gl.getParameter(gl.VIEWPORT) as Int32Array) };
    });
    expect(drawn.viewport, 'drawn over the whole canvas again').toEqual(drawn.canvas);

    await page.evaluate(() => (window as any).__loss.loseContext());
    await expect(failure).toBeVisible({ timeout: 30_000 });
    expect(reports, 'one handled report for the session').toHaveLength(1);
    await Promise.all([
        page.waitForEvent('load'),
        failure.getByRole('button', { name: 'Play with simple graphics' }).click(),
    ]);
    await expect
        .poll(() => page.evaluate(() => (window as any).__pmdTestApi?.rendererType?.() ?? null), { message: 'Phaser.CANVAS after the reload' })
        .toBe(1);
    await expect(failure).toHaveCount(0);
    expect(uncaught, 'nothing uncaught').toEqual([]);

    // That game's loop stops for good: a throw inside Phaser's own frame, with no loading card up.
    await expect.poll(scene, { message: 'the Canvas game never reached a scene' }).not.toBeNull();
    const stopped = page.waitForEvent('console', message => message.text().includes('game loop stopped stepping'));
    await page.evaluate(() => {
        const proto = CanvasRenderingContext2D.prototype;
        const setTransform = proto.setTransform;
        proto.setTransform = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
            if (this.canvas.parentElement?.id === 'game-container') {
                proto.setTransform = setTransform;
                throw new Error('thrown in the frame');
            }
            return (setTransform as (...args: unknown[]) => void).apply(this, args);
        } as typeof setTransform;
    });
    const reload = page.locator('app-scene-loading-curtain').getByRole('button', { name: 'Reload' });
    await expect(reload, 'the card that says the game stopped').toBeFocused({ timeout: 30_000 });
    expect(await (await stopped).args()[2].jsonValue(), 'the report names the throw').toMatchObject({
        error: 'Error: thrown in the frame',
    });
    await Promise.all([page.waitForEvent('load'), page.keyboard.press('Enter')]);
});
