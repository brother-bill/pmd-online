import { expect, test } from '@playwright/test';
import { assetsReachable, openApp, playFromMenu } from '../helpers/boot';
import { waitForPlayerControl } from '../helpers/walk';
import { mirrorAssets } from '../helpers/asset-mirror';

/**
 * The camp's phone bench (#3303 step 7, doc 58 §1.7). Run ONLY through its
 * own config, from `e2e/`:
 *
 *   npx playwright test --config=camp-3d-bench.config.ts
 *
 * COLD BOOT, in a browser of its own: a real DPR needs its own browser
 * (`--force-device-scale-factor`, see `ui-scale-probe`), and the floor is
 * software GL (`--use-angle=swiftshader`), the lake's reference (doc 44
 * §9.3), never a phone. The profile is the lake's: 390×844 at DPR 3, touch.
 *
 * The camp is the Forest at the top home tier, opened in 3D by the real J.
 * Then, for Full and for Light (`__pmdTestApi.camp3d.setQuality`), two
 * windows of `BENCH_MS`: Phaser stepping headless beside the camp (walk
 * mode, as a player has it) and Phaser parked. Each row is the scene's
 * bench: fps, the drawing buffer in device px, the last frame's draw calls
 * (shadow and post passes included), the renderer's live textures and
 * geometries, and the window's peak JS heap.
 *
 * It asserts only that each window drew. The draw-call budget is a unit
 * spec's (`camp-3d-scene.spec.ts`, `CAMP_3D.drawBudget`); this prints the
 * table and attaches it as `camp3d-phone-bench`.
 */

const VIEWPORT = { width: 390, height: 844 };
const DPR = 3;
const BENCH_MS = 10_000;

interface BenchRow {
    readonly quality: string;
    readonly phaser: string;
    readonly fps: number;
    readonly frames: number;
    readonly bufferPx: { readonly width: number; readonly height: number };
    readonly drawCalls: number;
    readonly textures: number;
    readonly geometries: number;
    readonly peakHeapBytes: number | null;
}

function table(rows: readonly BenchRow[]): string {
    const mb = (bytes: number | null) => (bytes === null ? 'n/a' : `${(bytes / 2 ** 20).toFixed(1)} MiB`);
    return [
        '| Quality | Phaser | fps | Buffer (device px) | Draw calls | Textures | Geometries | Peak JS heap |',
        '|---|---|---|---|---|---|---|---|',
        ...rows.map(row => `| ${row.quality} | ${row.phaser} | ${row.fps} | ${row.bufferPx.width}×${row.bufferPx.height} | ${row.drawCalls} | ${row.textures} | ${row.geometries} | ${mb(row.peakHeapBytes)} |`),
    ].join('\n');
}

test('benches the Forest camp in 3D at the phone profile, Full and Light, Phaser headless and parked', async ({ playwright, baseURL }, testInfo) => {
    const browser = await playwright.chromium.launch({
        args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', `--force-device-scale-factor=${DPR}`],
    });
    try {
        const context = await browser.newContext({ baseURL, viewport: VIEWPORT, deviceScaleFactor: DPR, isMobile: true, hasTouch: true });
        await mirrorAssets(context);
        const page = await context.newPage();
        await openApp(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');
        await playFromMenu(page);

        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            api.pickTerrain('forest');
            await api.setHomeTier(4);
            await api.openPlot();
        });
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.currentScene() === 'PlotScene' && (window as any).__pmdTestApi.plotBase()?.houseDrawn,
            undefined,
            { timeout: 120_000 },
        );
        await waitForPlayerControl(page);
        await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.campRendererPreference.state().offered)).toBe(true);
        const viewKey = await page.evaluate(() => (window as any).__pmdTestApi.inputBindings()['home.view-3d'].keys[0]);
        await page.keyboard.press(viewKey);
        await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.camp3d?.state().frames ?? 0), { timeout: 120_000 }).toBeGreaterThan(1);

        const rows: BenchRow[] = [];
        for (const quality of ['full', 'light'] as const) {
            await page.evaluate(q => (window as any).__pmdTestApi.camp3d.setQuality(q), quality);
            await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.camp3d.state().quality)).toBe(quality);
            // Let the switch's recompiles and the impostor bake settle before timing.
            const settled = await page.evaluate(() => (window as any).__pmdTestApi.camp3d.state().frames);
            await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.camp3d.state().frames), { timeout: 60_000 }).toBeGreaterThan(settled + 10);
            for (const parked of [false, true]) {
                const row = await page.evaluate(
                    ({ ms, parked }) => (window as any).__pmdTestApi.camp3d.bench(ms, parked),
                    { ms: BENCH_MS, parked },
                ) as BenchRow;
                expect(row.frames, `${quality}, Phaser ${parked ? 'parked' : 'headless'}`).toBeGreaterThan(0);
                rows.push(row);
            }
        }
        const text = table(rows);
        console.log(`\nCamp 3D phone bench (${VIEWPORT.width}×${VIEWPORT.height} @${DPR}x, SwiftShader):\n${text}\n`);
        testInfo.annotations.push({ type: 'camp3d-phone-bench', description: JSON.stringify(rows) });
        await testInfo.attach('camp3d-phone-bench.md', { body: text, contentType: 'text/markdown' });
    } finally {
        await browser.close();
    }
});
