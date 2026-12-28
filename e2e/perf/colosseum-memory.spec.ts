import { chromium, test, type Page } from '@playwright/test';
import { assetsReachable, bootToHub, enterNorth } from '../helpers/boot';
import { mirrorAssets } from '../helpers/asset-mirror';
import { installMemoryMeter, type MemoryReading } from '../helpers/memory-meter';

/**
 * What one visit to the Colosseum holds in memory, bout by bout, on an
 * iPhone's screen (Sentry PMD-ONLINE-HA: Safari ended the tab there).
 *
 *   pnpm run e2e:build
 *   cd e2e && npx playwright test --config=perf.config.ts perf/colosseum-memory.spec.ts
 *
 * The square, the arena on entry, each bout of one visit, then the square
 * again. The phone is on its side (844×390, DPR 3) with an iPhone's user
 * agent and GPU name. `PMD_MEMORY_VIEW=2d` plays it in 2D; without it, in 3D,
 * which is what a phone that never chose gets.
 *
 * The bouts are the ladder's own rows, six to a card, each card its own seed
 * (`colosseumExhibition`: the scene's `playBout` with no Poké and no
 * receipt). So the recruit and stall panels are not in the count, nor the
 * line-up walking out before each bout. Each row is read after a forced
 * garbage collection, so it is HELD; `peak` is the largest total since the
 * row above. The Pokémon columns are Phaser's texture registry only: the 3D
 * view's own copies are in `Textures`.
 *
 * While a bout plays, WebGL draw calls are skipped (`skipDraws`): software GL
 * takes over a minute to draw a late 3D bout, and a draw call allocates
 * nothing. Every upload, decode and sound still happens, and draws are back
 * on for each reading.
 *
 * It asserts no size, and Chromium on software GL is not Safari: what it
 * shows is whether a visit GROWS, never an iPhone's limit. COLD BOOT, in a
 * browser of its own, for the same reasons as `first-run-memory.spec.ts`.
 *
 * `PMD_MEMORY_BOUTS=<n>` is how many bouts to play.
 */
const VIEWPORT = { width: 844, height: 390 };
const DPR = 3;
const VIEW = process.env['PMD_MEMORY_VIEW'] === '2d' ? '2d' : '3d';
const BOUTS = Number(process.env['PMD_MEMORY_BOUTS'] ?? 12);
const BOUTS_A_CARD = 6;
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1';
/** Inside the Guild Grounds' road home (`guild-grounds-round-trip`). */
const ROAD_HOME = { x: 160, y: 672 };
const MIB = 2 ** 20;

interface Row extends MemoryReading { readonly at: string; readonly heap: number; readonly layerBytes: number;
    readonly sheetMb: number; readonly speciesHeld: number }

/** In the page: WebGL draw calls do nothing while `__skipDraws` is set. */
function skipDraws(): void {
    for (const type of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
        const proto = type?.prototype as any;
        for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
            const draw = proto?.[name];
            if (typeof draw !== 'function') continue;
            proto[name] = function (this: unknown, ...args: unknown[]) { if (!(window as any).__skipDraws) draw.apply(this, args); };
        }
    }
}

const inScene = (page: Page, key: string) =>
    page.waitForFunction(want => (window as any).__pmdTestApi.currentScene() === want, key, { timeout: 60_000 });

test('what a visit holds, bout by bout', async ({ baseURL }, testInfo) => {
    const browser = await chromium.launch({
        args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--js-flags=--expose-gc', `--force-device-scale-factor=${DPR}`],
    });
    const rows: Row[] = [];
    try {
        const context = await browser.newContext({ baseURL, viewport: VIEWPORT, deviceScaleFactor: DPR, isMobile: true, hasTouch: true, userAgent: IPHONE });
        await mirrorAssets(context);
        await context.addInitScript(installMemoryMeter, { gpuName: 'Apple GPU' });
        await context.addInitScript(skipDraws);
        await context.addInitScript(view => localStorage.setItem('pmd:colosseum-renderer', view), VIEW);
        const page = await context.newPage();
        const cdp = await context.newCDPSession(page);
        let layers: { width: number; height: number; drawsContent: boolean }[] = [];
        cdp.on('LayerTree.layerTreeDidChange', event => { layers = event.layers ?? layers; });
        await cdp.send('LayerTree.enable');
        await bootToHub(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        const mb = (bytes: number) => (bytes / MIB).toFixed(1);
        const take = async (at: string): Promise<void> => {
            await page.waitForTimeout(1500);
            await cdp.send('HeapProfiler.collectGarbage');
            await cdp.send('HeapProfiler.collectGarbage');
            const heap = await cdp.send('Runtime.getHeapUsage');
            const read = await page.evaluate(() => {
                const api = (window as any).__pmdTestApi;
                return { meter: (window as any).__memoryMeter() as MemoryReading, held: api.textureBudget().pokemon as { species: number; mb: number } };
            });
            const row = { at, ...read.meter, heap: heap.usedSize, sheetMb: read.held.mb, speciesHeld: read.held.species,
                layerBytes: layers.filter(l => l.drawsContent).reduce((sum, l) => sum + l.width * l.height * 4, 0) };
            rows.push(row);
            // As it goes: a run that is stopped still says what it saw.
            console.log(`${at}: textures ${mb(row.textureBytes)}, images ${mb(row.imageBytes)}, canvases ${mb(row.canvasBytes)}, peak ${mb(row.peakBytes)}`);
        };

        await take('Square, before');
        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.arrange(async () => {
                for (const beat of ['act1.awakening', 'act1.lugia', 'square.dojo']) await api.markStoryBeat(beat);
            });
            api.colosseumGate(true);
        });
        await enterNorth(page);
        await page.waitForFunction(() => (window as any).__pmdTestApi.playerPos?.() !== null);
        await page.evaluate(() => { void (window as any).__pmdTestApi.openDistrictStation('colosseum'); });
        await inScene(page, 'ColosseumScene');
        await page.waitForFunction(() => {
            const state = (window as any).__pmdTestApi.colosseumState();
            return state?.stage === 'ready' && state.crowd > 0 && state.hosts === 2;
        }, undefined, { timeout: 60_000 });
        if (VIEW === '3d') await page.waitForFunction(() => (window as any).__pmdTestApi.colosseum3d?.state().stats?.crowd > 0, undefined, { timeout: 60_000 });
        await take('Arena, on entry');
        console.log('largest on entry', JSON.stringify(rows.at(-1)?.largest));

        await page.evaluate(() => (window as any).__pmdTestApi.colosseumSpeed(3));
        for (let n = 0; n < BOUTS; n++) {
            const played = await page.evaluate(async ([bout, seed]) => {
                (window as any).__skipDraws = true;
                try {
                    return await (window as any).__pmdTestApi.colosseumExhibition(bout, seed);
                } finally {
                    (window as any).__skipDraws = false;
                }
            }, [n % BOUTS_A_CARD, 7 + Math.floor(n / BOUTS_A_CARD)]);
            if (!played) throw new Error(`bout ${n + 1} did not play`);
            await take(`Bout ${n + 1}`);
        }
        console.log('largest after the last bout', JSON.stringify(rows.at(-1)?.largest));

        await page.keyboard.press('Escape');
        await inScene(page, 'DistrictNorthScene');
        await page.waitForFunction(() => (window as any).__pmdTestApi.playerPos?.() !== null);
        await take('Guild Grounds, after');
        await page.evaluate(at => (window as any).__pmdTestApi.placeWalker(at.x, at.y), ROAD_HOME);
        await page.keyboard.down('ArrowDown');
        await inScene(page, 'HubWorldScene');
        await page.keyboard.up('ArrowDown');
        await page.waitForFunction(() => (window as any).__pmdTestApi.playerPos?.() !== null);
        await take('Square, after');
        console.log('largest in the square after', JSON.stringify(rows.at(-1)?.largest));
        console.log('arena textures left', JSON.stringify(await page.evaluate(() => (window as any).__pmdTestApi.textureBudget().largest)));
    } finally {
        const mb = (bytes: number) => (bytes / MIB).toFixed(1);
        const table = [
            '| At | JS heap | Textures | Pokémon sheets | Species held | GL + render buffers | Drawing buffers (contexts) | 2D canvases | Images | Layers | Sounds | Peak counted |',
            '|---|---|---|---|---|---|---|---|---|---|---|---|',
            ...rows.map(r => `| ${r.at} | ${mb(r.heap)} | ${mb(r.textureBytes)} (${r.textures}) | ${r.sheetMb.toFixed(1)} | ${r.speciesHeld} | ${mb(r.bufferBytes + r.renderbufferBytes)} | ${mb(r.drawingBufferBytes)} (${r.contexts}) | ${mb(r.canvasBytes)} (${r.canvases}) | ${mb(r.imageBytes)} (${r.images}) | ${mb(r.layerBytes)} | ${mb(r.soundBytes)} (${r.sounds}) | ${mb(r.peakBytes)} |`),
        ].join('\n');
        console.log(`\nColosseum in ${VIEW}, MiB (${VIEWPORT.width}×${VIEWPORT.height} @${DPR}x):\n${table}\n`);
        await testInfo.attach('colosseum-memory.md', { body: table, contentType: 'text/markdown' });
        await browser.close();
    }
});
