import type { Page } from '@playwright/test';
import { expect, test } from '../helpers/fixtures';
import { waitForPlayerControl, walkerRested } from '../helpers/walk';

// TEMPORARY measurement probe (not committed): samples every animation
// frame through the four Decorate transitions in 3D, on any build.

function keyFor(page: Page, action: string): Promise<string> {
    return page.evaluate(id => (window as any).__pmdTestApi.inputBindings()[id].keys[0] as string, action);
}

async function startSampler(page: Page, label: string): Promise<void> {
    await page.evaluate(name => {
        const w = window as any;
        performance.setResourceTimingBufferSize(100000);
        performance.clearResourceTimings();
        const startedAt = performance.now();
        const run = { name, startedAt, samples: [] as any[], stop: false };
        w.__probe = run;
        const tick = () => {
            if (run.stop) return;
            const phaser = document.querySelector('#game-container > canvas') as HTMLCanvasElement | null;
            const curtain = document.querySelector('app-scene-loading-curtain .curtain');
            const curtainOpacity = curtain ? Number(getComputedStyle(curtain).opacity) : 0;
            const phaserVisible = !!phaser && phaser.style.visibility !== 'hidden';
            const threeCanvases = document.querySelectorAll('app-home-3d-view canvas, app-camp-3d-view canvas').length;
            const hold = document.querySelector('app-view-3d-handover .freeze, app-view-3d-handover .hold');
            run.samples.push({
                t: performance.now() - startedAt,
                phaserVisible,
                curtainOpacity,
                threeCanvases,
                hold: !!hold,
                scene: w.__pmdTestApi?.currentScene?.(),
                editor: w.__pmdTestApi?.homeEditor?.state?.().open,
            });
            requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
    }, label);
}

async function stopSampler(page: Page): Promise<any> {
    return page.evaluate(() => {
        const w = window as any;
        const run = w.__probe;
        run.stop = true;
        const endedAt = performance.now();
        const resources = (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
            .filter(entry => entry.startTime >= run.startedAt && entry.startTime <= endedAt)
            .map(entry => entry.name.replace(/^https?:\/\/[^/]+\//, ''));
        const samples = run.samples as any[];
        let visible2dMs = 0;
        let visible2dFrames = 0;
        for (let i = 0; i < samples.length; i++) {
            const s = samples[i];
            const dt = i + 1 < samples.length ? samples[i + 1].t - s.t : 0;
            if (s.phaserVisible && s.curtainOpacity < 0.99) {
                visible2dMs += dt;
                visible2dFrames++;
            }
        }
        const firstTransitionsAt = samples.filter((s, i) => i === 0 || JSON.stringify({ ...s, t: 0, curtainOpacity: Math.round(s.curtainOpacity * 10) }) !== JSON.stringify({ ...samples[i - 1], t: 0, curtainOpacity: Math.round(samples[i - 1].curtainOpacity * 10) }));
        return {
            name: run.name,
            durationMs: Math.round(endedAt - run.startedAt),
            frames: samples.length,
            visible2dFrames,
            visible2dMs: Math.round(visible2dMs),
            requests: resources.length,
            resources,
            changes: firstTransitionsAt.map(s => ({ ...s, t: Math.round(s.t), curtainOpacity: Math.round(s.curtainOpacity * 100) / 100 })),
        };
    });
}

/** Wait until a 3D canvas is up and stays up with Phaser hidden for 30 frames (measurement only). */
async function settled3d(page: Page): Promise<void> {
    await page.waitForFunction(() => {
        const w = window as any;
        const phaser = document.querySelector('#game-container > canvas') as HTMLCanvasElement | null;
        const three = document.querySelectorAll('app-home-3d-view canvas, app-camp-3d-view canvas').length;
        const curtain = document.querySelector('app-scene-loading-curtain .curtain');
        const ok = !!phaser && phaser.style.visibility === 'hidden' && three > 0 && !curtain
            && !document.querySelector('app-view-3d-handover .freeze, app-view-3d-handover .hold');
        w.__stable = ok ? (w.__stable ?? 0) + 1 : 0;
        return w.__stable > 90;
    }, undefined, { timeout: 60_000, polling: 'raf' });
}

test('probe: Decorate transitions in 3D', async ({ game }) => {
    test.setTimeout(240_000);
    const { page } = game;
    await game.skipWithoutAssets();
    const interactKey = await keyFor(page, 'home.interact');
    const editorKey = await keyFor(page, 'home.editor');
    await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        api.pickTerrain('forest');
        await api.setHomeTier(1);
        api.campRendererPreference.clear();
        api.homeRendererPreference.clear();
        await api.openPlot();
    });
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'PlotScene' && (window as any).__pmdTestApi.plotBase()?.houseDrawn, undefined, { timeout: 60_000 });
    await waitForPlayerControl(page);
    await settled3d(page);
    const results: any[] = [];

    // 1. Yard Decorate in 3D: camp 3D -> editor on the Yard (camp editor view).
    const door = await page.evaluate(() => (window as any).__pmdTestApi.plotBase().door as { x: number; y: number });
    expect(await page.evaluate(({ x, y }) => (window as any).__pmdTestApi.placeWalker(x, y + 40), door)).toBe(true);
    await walkerRested(page);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await startSampler(page, 'yard: camp 3D -> Decorate');
    await page.keyboard.press(editorKey);
    await expect.poll(async () => (await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.state())).open, { timeout: 60_000 }).toBe(true);
    await settled3d(page);
    { const r = await stopSampler(page); results.push(r); console.log(`\n=== ${r.name}: ${r.durationMs}ms, ${r.frames} frames, 2D visible ${r.visible2dFrames} frames / ${r.visible2dMs}ms, ${r.requests} requests\n` + JSON.stringify(r.changes) + '\n' + r.resources.join('\n')); }

    // 2. Done from the yard editor -> camp 3D.
    await startSampler(page, 'yard: Done -> camp 3D');
    await page.locator('button.done[aria-keyshortcuts]').click();
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'PlotScene' && !(window as any).__pmdTestApi.homeEditor.state().open, undefined, { timeout: 60_000 });
    await waitForPlayerControl(page);
    await settled3d(page);
    { const r = await stopSampler(page); results.push(r); console.log(`\n=== ${r.name}: ${r.durationMs}ms, ${r.frames} frames, 2D visible ${r.visible2dFrames} frames / ${r.visible2dMs}ms, ${r.requests} requests\n` + JSON.stringify(r.changes) + '\n' + r.resources.join('\n')); }

    // 3. Into the house by the door, in 3D (carried), then F in the room.
    expect(await page.evaluate(({ x, y }) => (window as any).__pmdTestApi.placeWalker(x, y + 40), door)).toBe(true);
    await page.keyboard.down('ArrowUp');
    try {
        await page.waitForFunction(() => (window as any).__pmdTestApi.districtStations()?.prompt === 'door', undefined, { timeout: 30_000 });
    } finally {
        await page.keyboard.up('ArrowUp');
    }
    await page.waitForFunction(() => { const s = (window as any).__pmdTestApi.homeInteract(); return !!s && !s.swallowed; }, undefined, { timeout: 30_000 });
    await page.keyboard.press(interactKey);
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'HomeRoomScene' && (window as any).__pmdTestApi.homeInteract()?.inside, undefined, { timeout: 60_000 });
    await waitForPlayerControl(page);
    await settled3d(page);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await startSampler(page, 'room: walk 3D -> Decorate');
    await page.keyboard.press(editorKey);
    await expect.poll(async () => (await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.state())).open, { timeout: 60_000 }).toBe(true);
    await settled3d(page);
    { const r = await stopSampler(page); results.push(r); console.log(`\n=== ${r.name}: ${r.durationMs}ms, ${r.frames} frames, 2D visible ${r.visible2dFrames} frames / ${r.visible2dMs}ms, ${r.requests} requests\n` + JSON.stringify(r.changes) + '\n' + r.resources.join('\n')); }

    // 4. Done in the room -> walk 3D.
    await startSampler(page, 'room: Done -> walk 3D');
    await page.locator('button.done[aria-keyshortcuts]').click();
    await expect.poll(async () => (await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.state())).open, { timeout: 60_000 }).toBe(false);
    await settled3d(page);
    { const r = await stopSampler(page); results.push(r); console.log(`\n=== ${r.name}: ${r.durationMs}ms, ${r.frames} frames, 2D visible ${r.visible2dFrames} frames / ${r.visible2dMs}ms, ${r.requests} requests\n` + JSON.stringify(r.changes) + '\n' + r.resources.join('\n')); }

});
