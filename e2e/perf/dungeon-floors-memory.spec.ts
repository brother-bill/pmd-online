import { chromium, test } from '@playwright/test';
import { assetsReachable, bootToHub, enterDungeon } from '../helpers/boot';
import { mirrorAssets } from '../helpers/asset-mirror';
import { installMemoryMeter, type MemoryReading } from '../helpers/memory-meter';

/**
 * What a run holds in memory, floor by floor, on an iPhone's screen (Sentry
 * PMD-ONLINE-HA: Safari ended the tab in dungeons).
 *
 *   pnpm run e2e:build
 *   cd e2e && npx playwright test --config=perf.config.ts perf/dungeon-floors-memory.spec.ts
 *
 * One run at 390×844, DPR 3, an iPhone's user agent and GPU name, taken down
 * by `jumpToFloor`, which is the stairs' own path. Each row is read after a
 * forced garbage collection, so it is HELD; `peak` is the largest total since
 * the row above. The Pokémon columns are the game's own texture registry:
 * how many species' sheets it holds, and how many species are on the floor.
 *
 * It asserts no size, and Chromium on software GL is not Safari: what it
 * shows is whether a run GROWS, never an iPhone's limit. COLD BOOT, in a
 * browser of its own, for the same reasons as `first-run-memory.spec.ts`.
 *
 * `PMD_MEMORY_DUNGEON=<id>` picks the dungeon (`pit` for the Pit, whose
 * tileset and Pokémon change every five floors), `PMD_MEMORY_FLOORS=<n>` how
 * many floors.
 */
const VIEWPORT = { width: 390, height: 844 };
const DPR = 3;
const DUNGEON = process.env['PMD_MEMORY_DUNGEON'] ?? 'pit';
const FLOORS = Number(process.env['PMD_MEMORY_FLOORS'] ?? 16);
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.4 Mobile/15E148 Safari/604.1';
const MIB = 2 ** 20;

interface Row extends MemoryReading { readonly floor: number; readonly heap: number; readonly layerBytes: number;
    readonly sheetBytes: number; readonly speciesHeld: number; readonly speciesHere: number }

test('what a run holds, floor by floor', async ({ baseURL }, testInfo) => {
    const browser = await chromium.launch({
        args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--js-flags=--expose-gc', `--force-device-scale-factor=${DPR}`],
    });
    const rows: Row[] = [];
    try {
        const context = await browser.newContext({ baseURL, viewport: VIEWPORT, deviceScaleFactor: DPR, isMobile: true, hasTouch: true, userAgent: IPHONE });
        await mirrorAssets(context);
        await context.addInitScript(installMemoryMeter, { gpuName: 'Apple GPU' });
        const page = await context.newPage();
        const cdp = await context.newCDPSession(page);
        let layers: { width: number; height: number; drawsContent: boolean }[] = [];
        cdp.on('LayerTree.layerTreeDidChange', event => { layers = event.layers ?? layers; });
        await cdp.send('LayerTree.enable');
        await bootToHub(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        const take = async (floor: number): Promise<void> => {
            await page.waitForTimeout(800);
            await cdp.send('HeapProfiler.collectGarbage');
            await cdp.send('HeapProfiler.collectGarbage');
            const heap = await cdp.send('Runtime.getHeapUsage');
            const read = await page.evaluate(() => {
                const api = (window as any).__pmdTestApi;
                const scene = api.scene?.() ?? (window as any).__pmdGame?.scene?.getScene('DungeonScene');
                // A Pokémon sheet's key is `<Animation>_<Anim|Shadow|Offsets>_<dex>_<form>`.
                const held = new Set<string>();
                let sheetBytes = 0;
                const list = scene?.textures?.list ?? {};
                for (const key of Object.keys(list)) {
                    const dex = /_(?:Anim|Shadow|Offsets)_(\d{4})_/.exec(key)?.[1];
                    if (!dex) continue;
                    held.add(dex);
                    for (const source of list[key].source ?? []) sheetBytes += source.width * source.height * 4;
                }
                const state = api.dungeonState();
                const here = new Set((state?.enemies ?? []).map((enemy: any) => enemy.species ?? enemy.name));
                return { meter: (window as any).__memoryMeter() as MemoryReading, sheetBytes, speciesHeld: held.size, speciesHere: here.size };
            });
            rows.push({ floor, ...read.meter, heap: heap.usedSize, sheetBytes: read.sheetBytes, speciesHeld: read.speciesHeld, speciesHere: read.speciesHere,
                layerBytes: layers.filter(l => l.drawsContent).reduce((sum, l) => sum + l.width * l.height * 4, 0) });
        };

        if (DUNGEON === 'pit') await page.evaluate(() => (window as any).__pmdTestApi.startPitRun(7));
        await enterDungeon(page, DUNGEON, { seed: 7 });
        await take(1);
        for (let floor = 2; floor <= FLOORS; floor++) {
            await page.evaluate(() => (window as any).__pmdTestApi.clearEnemies());
            if (!(await page.evaluate(n => (window as any).__pmdTestApi.jumpToFloor(n), floor))) break;
            await page.waitForFunction(n => {
                const state = (window as any).__pmdTestApi.dungeonState();
                return state?.floorNumber === n && state.player?.position && !state.loading;
            }, floor, { timeout: 40_000 });
            await take(floor);
        }
        console.log('largest on the last floor', JSON.stringify(rows.at(-1)?.largest));
    } finally {
        const mb = (bytes: number) => (bytes / MIB).toFixed(1);
        const table = [
            '| Floor | JS heap | Textures | Pokémon sheets | Species held / here | GL + render buffers | Drawing buffers | 2D canvases | Images | Layers | Sounds | Peak counted |',
            '|---|---|---|---|---|---|---|---|---|---|---|---|',
            ...rows.map(r => `| ${r.floor} | ${mb(r.heap)} | ${mb(r.textureBytes)} (${r.textures}) | ${mb(r.sheetBytes)} | ${r.speciesHeld} / ${r.speciesHere} | ${mb(r.bufferBytes + r.renderbufferBytes)} | ${mb(r.drawingBufferBytes)} | ${mb(r.canvasBytes)} (${r.canvases}) | ${mb(r.imageBytes)} (${r.images}) | ${mb(r.layerBytes)} | ${mb(r.soundBytes)} (${r.sounds}) | ${mb(r.peakBytes)} |`),
        ].join('\n');
        console.log(`\n${DUNGEON}, MiB (${VIEWPORT.width}×${VIEWPORT.height} @${DPR}x):\n${table}\n`);
        await testInfo.attach('dungeon-floors-memory.md', { body: table, contentType: 'text/markdown' });
        await browser.close();
    }
});
