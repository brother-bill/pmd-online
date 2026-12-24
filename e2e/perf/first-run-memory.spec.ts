import { readFileSync } from 'node:fs';
import { chromium, expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { assetsReachable, openApp } from '../helpers/boot';
import { mirrorAssets } from '../helpers/asset-mirror';
import { installMemoryMeter, type MemoryReading } from '../helpers/memory-meter';

/**
 * What the first run holds in memory on an iPhone's screen (player
 * report, 2026-12-24: Safari ended the tab over and over after the quiz).
 *
 *   pnpm run e2e:build
 *   cd e2e && npx playwright test --config=perf.config.ts perf/first-run-memory.spec.ts
 *
 * One new save at 390×844, DPR 3, touch, an iPhone's user agent and GPU name:
 * the menu, the quiz's end, the partner pick, the beach, Tiny Woods floors 1
 * and 2 and the first arrival home, in 2D or in 3D. Each row is taken
 * after a forced garbage collection, so what it shows is HELD; `peak` is the
 * largest total sampled since the row above it, garbage included.
 *
 * `installMemoryMeter` counts what the page allocates; the last two columns
 * are the processes' own proportional set size. COLD BOOT, in a browser of
 * its own: a real DPR needs one (`ui-scale-probe`), and so does a heap no
 * earlier test has grown.
 *
 * Layers are the page's composited surfaces, at their layout size times the
 * pixel ratio, once each. Safari sizes them the same way (`GraphicsLayerCA::
 * updateContentsScale`: the page's and the device's scale, never an outer
 * transform's), and keeps a second buffer or more for one that repaints.
 *
 * It asserts no size. Chromium on software GL is not Safari: the rows compare
 * two builds and two scenes, never an iPhone's limit. The intro film and the
 * title's loop are H.264, which this Chromium cannot decode, so the run opens
 * on the menu.
 *
 * `PMD_MEMORY_HOME=3d` arrives home in 3D, at the preset Auto picks (the `camp`
 * line says which: it starts at Medium and may step down); without it, in 2D.
 * `PMD_MEMORY_SCREEN=sideways` holds the phone on its side (844×390).
 */
const SIDEWAYS = process.env['PMD_MEMORY_SCREEN'] === 'sideways';
const VIEWPORT = SIDEWAYS ? { width: 844, height: 390 } : { width: 390, height: 844 };
const DPR = 3;
/** Stop after this row (`PMD_MEMORY_UNTIL='partner pick'`): a minute's run for the quiz alone. */
const UNTIL = process.env['PMD_MEMORY_UNTIL'];
class Stop extends Error {}
const HOME_3D = process.env['PMD_MEMORY_HOME'] === '3d';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const MIB = 2 ** 20;

interface Row extends MemoryReading { readonly at: string; readonly heap: number; readonly buffers: number; readonly renderer: number; readonly gpu: number;
    /** Composited layers that draw, and the bytes of their device pixels. */
    readonly layers: number; readonly layerBytes: number }

const scene = (page: Page): Promise<string> => page.evaluate(() => (window as any).__pmdTestApi.currentScene());

/** Read story lines until `done` answers in the page; a choice is answered with its first reply. */
async function readUntil(page: Page, done: () => unknown, limitMs = 150_000): Promise<void> {
    const deadline = Date.now() + limitMs;
    while (!(await page.evaluate(done))) {
        if (Date.now() > deadline) throw new Error(`still in ${await scene(page)}: ${await page.locator('app-story-text-dialog').textContent().catch(() => '')}`);
        await page.evaluate(() => {
            const box = document.querySelector('app-story-text-dialog');
            const next = box?.querySelector<HTMLElement>('.choice-option') ?? box?.querySelector<HTMLElement>('button.advance-hint');
            next?.click();
        });
        await page.waitForTimeout(120);
    }
}

test('what the first run holds, from the end of the quiz to the first arrival home', async ({ baseURL }, testInfo) => {
    const browser = await chromium.launch({
        args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--js-flags=--expose-gc', `--force-device-scale-factor=${DPR}`],
    });
    const processes = await browser.newBrowserCDPSession();
    const pss = async (type: string): Promise<number> => {
        const { processInfo } = await processes.send('SystemInfo.getProcessInfo');
        let kib = 0;
        for (const { id, type: kind } of processInfo) {
            if (kind !== type) continue;
            try { kib = Math.max(kib, Number(/^Pss:\s+(\d+)/m.exec(readFileSync(`/proc/${id}/smaps_rollup`, 'utf8'))?.[1] ?? 0)); } catch { /* the process has gone */ }
        }
        return kib * 1024;
    };
    try {
        const context = await browser.newContext({ baseURL, viewport: VIEWPORT, deviceScaleFactor: DPR, isMobile: true, hasTouch: true, userAgent: IPHONE });
        await mirrorAssets(context);
        await context.addInitScript(installMemoryMeter, { gpuName: 'Apple GPU' });
        const page = await context.newPage();
        const cdp = await context.newCDPSession(page);
        const rows: Row[] = [];
        let layers: { layerId: string; width: number; height: number; drawsContent: boolean; backendNodeId?: number }[] = [];
        cdp.on('LayerTree.layerTreeDidChange', event => { layers = event.layers ?? layers; });
        await cdp.send('LayerTree.enable');
        const name = async (layer: (typeof layers)[number]): Promise<string> => {
            const size = `${layer.width}x${layer.height}`;
            try {
                const { node } = await cdp.send('DOM.describeNode', { backendNodeId: layer.backendNodeId });
                const { compositingReasonIds } = await cdp.send('LayerTree.compositingReasons', { layerId: layer.layerId });
                const attributes = node.attributes ?? [];
                return `${size} ${node.localName}.${attributes[attributes.indexOf('class') + 1] ?? ''} [${compositingReasonIds.join()}]`;
            } catch { return size; }
        };
        const take = async (at: string): Promise<void> => {
            await page.waitForTimeout(1_500);
            await cdp.send('HeapProfiler.collectGarbage');
            await page.waitForTimeout(300);
            await cdp.send('HeapProfiler.collectGarbage');
            const heap = await cdp.send('Runtime.getHeapUsage') as { usedSize: number; backingStorageSize?: number };
            const reading = await page.evaluate(() => (window as any).__memoryMeter() as MemoryReading);
            const drawn = layers.filter(layer => layer.drawsContent);
            rows.push({ at, ...reading, layers: drawn.length, layerBytes: drawn.reduce((sum, l) => sum + l.width * l.height * 4, 0),
                heap: heap.usedSize, buffers: heap.backingStorageSize ?? 0, renderer: await pss('renderer'), gpu: await pss('GPU') });
            const keys = await page.evaluate(() => (window as any).__pmdTestApi.textureBudget?.()?.largest?.map((t: { key: string; mb: number }) => `${t.key} ${t.mb}`));
            console.log(at, JSON.stringify({ largest: rows.at(-1)!.largest, keys, layers: await Promise.all(drawn.map(name)) }));
            if (at === UNTIL) throw new Stop();
        };
        const inScene = (key: string) => page.waitForFunction(name => (window as any).__pmdTestApi.currentScene() === name, key, { timeout: 90_000 });

        try {
            await openApp(page);
            test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');
            await page.evaluate(home3d => {
                const api = (window as any).__pmdTestApi;
                if (home3d) api.campRendererPreference.clear(); else api.campRendererPreference.pin2d();
            }, HOME_3D);
            await take('main menu');

            await page.getByRole('option', { name: /^play$/i }).click();
            await inScene('PersonalityQuizScene');
            const answer = page.locator('app-personality-quiz-overlay [role="option"]').first();
            await answer.click();
            const reveal = page.locator('app-story-text-dialog').first();
            for (let asked = 0; asked < 200 && !(await reveal.isVisible()); asked++) {
                await answer.click({ timeout: 1_000 }).catch(() => undefined);
            }
            await take('quiz answered');
            await readUntil(page, () => document.querySelector('app-starter-choice-dialog'));
            await take('starter choice');
            await page.locator('app-starter-choice-dialog .card').first().click();
            await page.locator('app-starter-choice-dialog').getByRole('button', { name: /yes/i }).click();
            await readUntil(page, () => document.querySelector('app-partner-select-dialog'));
            await take('partner pick');
            await page.evaluate(() => (window as any).__pmdTestApi.pinNextRunSeed(1));
            await page.locator('app-partner-select-dialog .card').first().click();
            await page.locator('app-partner-select-dialog').getByRole('button', { name: /team up/i }).click();

            await inScene('BeachIntroScene');
            await expect(reveal).toBeVisible({ timeout: 60_000 });
            await take('beach, first line');
            await readUntil(page, () => document.querySelector('app-story-text-dialog .choice-option'));
            await take('beach, the plea');
            await readUntil(page, () => (window as any).__pmdTestApi.currentScene() === 'DungeonScene');
            await page.waitForFunction(() => (window as any).__pmdTestApi.dungeonState()?.player?.position, undefined, { timeout: 90_000 });
            await take('Tiny Woods 1F');

            await page.evaluate(() => (window as any).__pmdTestApi.clearEnemies());
            await readUntil(page, () => (window as any).__pmdTestApi.playerPromptOpen?.() !== false && !document.querySelector('app-story-text-dialog'));
            await page.evaluate(() => (window as any).__pmdTestApi.jumpToFloor(2));
            await page.waitForFunction(() => (window as any).__pmdTestApi.dungeonState()?.floorNumber === 2 && document.querySelector('app-story-text-dialog'), undefined, { timeout: 90_000 });
            await take('Tiny Woods 2F');
            await readUntil(page, () => (window as any).__pmdTestApi.currentScene() === 'PlotScene');
            await page.waitForFunction(() => (window as any).__pmdTestApi.playerPos() || document.querySelector('app-story-text-dialog'), undefined, { timeout: 90_000 });
            if (HOME_3D) {
                await page.waitForFunction(() => ((window as any).__pmdTestApi.camp3d?.state()?.frames ?? 0) > 5, undefined, { timeout: 90_000 });
                console.log('camp', JSON.stringify(await page.evaluate(() => (window as any).__pmdTestApi.camp3d.state())).slice(0, 900));
            }
            await take(HOME_3D ? 'home, 3D' : 'home, 2D');
        } catch (error) {
            if (!(error instanceof Stop)) throw error;
        } finally {
            // Whatever rows a run took, a failed one's included.
            const mb = (bytes: number) => (bytes / MIB).toFixed(1);
            const table = [
                '| At | JS heap | Array buffers | Textures | GL buffers | Renderbuffers | Drawing buffers | 2D canvases | Images | Layers | Sounds | Media | Peak counted | Page PSS | GPU PSS |',
                '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|',
                ...rows.map(r => `| ${r.at} | ${mb(r.heap)} | ${mb(r.buffers)} | ${mb(r.textureBytes)} (${r.textures}) | ${mb(r.bufferBytes)} | ${mb(r.renderbufferBytes)} | ${mb(r.drawingBufferBytes)} (${r.contexts}) | ${mb(r.canvasBytes)} (${r.canvases}) | ${mb(r.imageBytes)} (${r.images}) | ${mb(r.layerBytes)} (${r.layers}) | ${mb(r.soundBytes)} (${r.sounds}) | ${r.media} | ${mb(r.peakBytes)} | ${mb(r.renderer)} | ${mb(r.gpu)} |`),
            ].join('\n');
            console.log(`\nFirst run, MiB (${VIEWPORT.width}×${VIEWPORT.height} @${DPR}x, home in ${HOME_3D ? '3D' : '2D'}):\n${table}\n`);
            await testInfo.attach('first-run-memory.md', { body: table, contentType: 'text/markdown' });
        }
    } finally {
        await browser.close();
    }
});
