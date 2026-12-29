import { writeFileSync } from 'node:fs';
import { chromium, expect, test } from '@playwright/test';
import { HOME_TIER_COUNT } from '@pmd-app/shared/config/home.config';
import { HUB_ENTRY_BEATS, assetsReachable, bootToHub, enterPlot } from '../helpers/boot';
import { mirrorAssets } from '../helpers/asset-mirror';
import { installFrameMeter, type FrameReading } from '../helpers/frame-meter';
import { serveWithPacks } from '../helpers/packs';
import { waitForPlayerControl } from '../helpers/walk';
import { routeWaresStock } from '../helpers/wares-stock';

/**
 * How fast the camp, the house and Sudowoodo's shop draw on a slow computer
 * (player report 2026-12-27: "a bit laggy" at 1920×919).
 *
 *   pnpm run e2e:build
 *   cd e2e && npx playwright test --config=perf.config.ts perf/home-3d-frames.spec.ts
 *
 * The slow computer is a desktop window of 1920×919 with no graphics card
 * (SwiftShader draws, which Auto answers with its `software` row) and the
 * page's own thread four times slower (`Emulation.setCPUThrottlingRate`, on
 * only while a row is measured).
 *
 * - `PMD_FRAMES_PLACES` (`camp,house,shop`).
 * - `PMD_FRAMES_PRESET` (`auto`): the video setting, for a preset a computer
 *   with a graphics card gets.
 * - `PMD_FRAMES_SIZE` (`1920x919`): the window; a picture at High wants a small one.
 * - `PMD_FRAMES_CPU` (4), `PMD_FRAMES_MS` (10000, each row's window).
 * - `PMD_FRAMES_GPU=free` leaves every draw call out, from the start: the
 *   page's own thread, as beside a graphics card that is never the slow one.
 *   Its frames still wait for SwiftShader to clear and copy whole pictures,
 *   so read "page thread a frame", not the frames.
 * - `PMD_FRAMES_PICTURES=<folder>`: a picture of each place, to compare looks.
 * - `PMD_FRAMES_PROFILE=<folder>`: a CPU profile of each row.
 *
 * Players have the bought art packs, which the e2e build has not
 * (`environment.e2e.ts`): the served build is told where they are, on this
 * origin, so the house is the one they walk into and the shop has a floor.
 *
 * It asserts no time. A row means something beside a row of another build
 * taken on the same box, one after the other: how fast SwiftShader is depends
 * on the box, and on what else it does.
 */
const [width, height] = (process.env['PMD_FRAMES_SIZE'] ?? '1920x919').split('x').map(Number);
const VIEWPORT = { width, height };
const PLACES = (process.env['PMD_FRAMES_PLACES'] ?? 'camp,house,shop').split(',') as ('camp' | 'house' | 'shop')[];
const PRESET = process.env['PMD_FRAMES_PRESET'] ?? 'auto';
const CPU = Number(process.env['PMD_FRAMES_CPU'] ?? 4);
const WINDOW_MS = Number(process.env['PMD_FRAMES_MS'] ?? 10_000);
/** Leave every draw call out: what is left is the page's own thread, as beside a graphics card that is never the slow one. */
const FREE_GPU = process.env['PMD_FRAMES_GPU'] === 'free';
const PICTURES = process.env['PMD_FRAMES_PICTURES'];
const PROFILE = process.env['PMD_FRAMES_PROFILE'];

test('how fast home draws on a slow computer', async ({ baseURL }, testInfo) => {
    const origin = new URL(baseURL!).origin;
    const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    const rows: (FrameReading & { place: string; preset: string })[] = [];
    try {
        const context = await browser.newContext({ baseURL, viewport: VIEWPORT, deviceScaleFactor: 1 });
        await mirrorAssets(context);
        await serveWithPacks(context, origin);
        await context.addInitScript(installFrameMeter);
        await context.addInitScript(free => { (window as any).__skipDraws = free; }, FREE_GPU);
        const page = await context.newPage();
        // A program that does not link draws nothing, in no time at all.
        const broken: string[] = [];
        page.on('console', message => { if (message.text().includes('Shader Error')) broken.push(message.text().slice(0, 900)); });
        await routeWaresStock(page);
        const cdp = await context.newCDPSession(page);
        await bootToHub(page, { beats: [...HUB_ENTRY_BEATS, 'square.plot', 'home.arrival', 'act1.lugia', 'square.dojo', 'act2.sea-sound'] });
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        const read = async (place: string): Promise<void> => {
            // COMMAND: late models and pictures land, and the arrival's own work is over.
            await page.waitForTimeout(5000);
            if (PICTURES) await page.screenshot({ path: `${PICTURES}/${place}.png`, timeout: 180_000 });
            if (PROFILE) {
                await cdp.send('Profiler.enable');
                await cdp.send('Profiler.start');
            }
            await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
            const reading = await page.evaluate(ms => (window as any).__frameMeter(ms), WINDOW_MS) as FrameReading;
            await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
            if (PROFILE) writeFileSync(`${PROFILE}/${place}.cpuprofile`, JSON.stringify((await cdp.send('Profiler.stop')).profile));
            expect(broken, `shaders that did not link, ${place}`).toEqual([]);
            rows.push({ place, preset: PRESET, ...reading });
            console.log(place, JSON.stringify(reading));
        };

        await page.evaluate(tier => (window as any).__pmdTestApi.arrange(async () => {
            const api = (window as any).__pmdTestApi;
            await api.setHomeTier(tier);
            await api.pickTerrain('forest');
        }), HOME_TIER_COUNT - 1);
        await page.evaluate(() => (window as any).__pmdTestApi.campRendererPreference.clear());
        if (PRESET !== 'auto') await page.evaluate(mode => localStorage.setItem('pmd:graphics', JSON.stringify({ mode })), PRESET);
        await enterPlot(page);
        await page.waitForFunction(() => {
            const state = (window as any).__pmdTestApi.camp3d?.state();
            return state?.frames > 3 && !!state.counts?.house && !state.counts.houseHeld;
        }, undefined, { timeout: 120_000 });
        await waitForPlayerControl(page);
        if (PRESET !== 'auto') await page.evaluate(mode => (window as any).__pmdTestApi.camp3d.setPreset(mode), PRESET);
        console.log('camp', JSON.stringify(await page.evaluate(() => (window as any).__pmdTestApi.camp3d.state().graphics)));

        for (const place of PLACES) {
            if (place === 'camp') {
                await read('camp');
                continue;
            }
            // The plot's own handler for its door and Sudowoodo's.
            await page.evaluate(key => (window as any).__pmdTestApi.openDistrictStation(key), place === 'house' ? 'door' : 'wares');
            await page.locator('[data-testid="pack-room-canvas"]').waitFor({ timeout: 60_000 });
            await page.locator('[data-testid="room-loading"]').waitFor({ state: 'detached', timeout: 120_000 });
            // The shop comes up out of the dark, or, slow to load, by the button on the list it shows meanwhile.
            const goIn = page.locator('[data-testid="plain-go-in"]');
            await page.waitForFunction(() => !document.querySelector('[data-covering]') || document.querySelector('[data-testid="plain-go-in"]'), undefined, { timeout: 120_000 });
            if (await goIn.count()) await goIn.click();
            await page.waitForFunction(() => !document.querySelector('[data-covering]'), undefined, { timeout: 30_000 });
            await read(place);
            await page.evaluate(() => (window as any).__pmdTestApi.closeDialogs());
            await page.waitForFunction(() => !document.querySelector('[data-testid="pack-room-canvas"]'), undefined, { timeout: 120_000 });
            await waitForPlayerControl(page);
        }
    } finally {
        const table = [
            '| Place | fps | Frame p50 / p95 / p99, ms | Page thread a frame, ms | Long tasks (total ms) | Draw calls | Triangles |',
            '|---|---|---|---|---|---|---|',
            ...rows.map(row => `| ${row.place} | ${row.fps} | ${row.p50} / ${row.p95} / ${row.p99} | ${row.scriptMs} | ${row.longTasks} (${row.longTaskMs}) | ${row.drawCalls} | ${row.triangles.toLocaleString('en-US')} |`),
        ].join('\n');
        console.log(`\nHome in 3D, ${VIEWPORT.width}×${VIEWPORT.height}, no graphics card, page thread ${CPU}× slower, ${PRESET}:\n${table}\n`);
        await testInfo.attach('home-3d-frames.md', { body: table, contentType: 'text/markdown' });
        await browser.close();
    }
});
