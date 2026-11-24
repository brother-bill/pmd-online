#!/usr/bin/env node
/**
 * Preview stills for the intro's 3D shots (owner 2026-11-23: "create preview
 * images for me to look and approve before we render out the whole video").
 *
 *   node scripts/title-capture/preview-stills.mjs terrains --out <dir>
 *       every base camp terrain in 3D at High, bare (no player furniture),
 *       by day and at golden hour, from the stage camera's home stop and one
 *       turn to the right: <dir>/terrain-<name>-<time>-<angle>.png
 *   node scripts/title-capture/preview-stills.mjs room --out <dir> [--tag a]
 *   node scripts/title-capture/preview-stills.mjs camp --out <dir> [--tag a] [--time golden]
 *       the `home` / `camp3d` shot of edit.json staged exactly as the beat
 *       stages it, and one still of it: <dir>/room-<tag>.png, camp-<tag>.png
 *
 * One browser at a time, closed between terrains (a capture box is short of
 * memory). Stills are plain screenshots: nothing here is stepped film.
 */

import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { APP_DIR, HERE, launchBrowser, loadChromium, openClient, placePieces, serveStatic, setHudHidden, sleep, until, waitForSquare } from './lib.mjs';

const argv = process.argv.slice(2);
const opt = (n, d) => {
    const i = argv.indexOf(`--${n}`);
    return i >= 0 && argv[i + 1] ? argv[i + 1] : d;
};
const OUT = resolve(opt('out', '/tmp/preview-stills'));
const APP_BUILD = resolve(opt('app', join(APP_DIR, '..', '..', 'dist', 'apps', 'pmd-online-e2e', 'browser')));
const ONLY = opt('only', '');
const TIER = Number(opt('tier', '4'));

const t0 = Date.now();
const log = msg => console.log(`+${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s  ${msg}`);

export const HIGH_GRAPHICS = `localStorage.setItem('pmd:graphics', JSON.stringify({ v: 1, mode: 'high' }));`;
export const TERRAINS = ['forest', 'cliff', 'cavestop', 'snow', 'canyon', 'spring', 'garden'];

/** Clean plate for the 3D camp: its chrome hidden, the canvas kept. */
export async function hide3dChrome(page) {
    await page.evaluate(() => {
        document.getElementById('title-capture-hide-3d')?.remove();
        const tag = document.createElement('style');
        tag.id = 'title-capture-hide-3d';
        tag.textContent = [
            'app-camp-3d-walk-host > *:not(app-camp-3d-view)',
            'app-camp-3d-view .stage-corner, app-camp-3d-view .sign-chip, app-camp-3d-view .name-chip',
            'app-camp-3d-view .prompt-chip, app-camp-3d-view .graphics-notice, app-camp-3d-view .chat-chip',
            'app-toast-host, app-hud-dock',
        ].join(', ') + ' { visibility: hidden !important; }';
        document.head.appendChild(tag);
    });
}

export async function pressViewButton(page, name) {
    const ok = await page.evaluate(n => {
        const b = [...document.querySelectorAll('button')].find(e => (e.getAttribute('aria-label') ?? e.textContent ?? '').trim() === n);
        b?.click();
        return !!b;
    }, name);
    if (!ok) throw new Error(`no button named "${name}"`);
}

/** Clean plate for the 3D room: camera tools, prompts and the HUD dock hidden. */
export async function hideRoomChrome(page) {
    await page.evaluate(() => {
        document.getElementById('title-capture-hide-room')?.remove();
        const tag = document.createElement('style');
        tag.id = 'title-capture-hide-room';
        tag.textContent = [
            'app-home-3d-view .stage-tools, app-home-3d-view .prompt-chip, app-home-3d-view .sign-chip',
            'app-home-3d-view .name-chip, app-home-3d-view .chat-chip, app-toast-host, app-hud-dock',
        ].join(', ') + ' { visibility: hidden !important; }';
        document.head.appendChild(tag);
    });
}

/** A bare camp on `terrain`, in 3D at High, the house up. */
export async function openCamp3d(browser, url, { terrain, tier = TIER, starter = 'Pikachu' }) {
    const initScript = { content: `try { ${HIGH_GRAPHICS} localStorage.setItem('pmd:camp-renderer-v2', '3d'); } catch {}` };
    const { page } = await openClient(browser, url, { starter, name: starter, log, initScript });
    await page.evaluate(async ({ terrain, tier }) => {
        const api = window.__pmdTestApi;
        api.pickTerrain(terrain);
        await api.setHomeTier(tier);
        await api.openPlot();
    }, { terrain, tier });
    await until(page, () => window.__pmdTestApi.currentScene() === 'PlotScene' && !!window.__pmdTestApi.playerPos(), { label: 'the plot', timeout: 60_000 });
    await until(page, () => (window.__pmdTestApi.camp3d?.state()?.frames ?? 0) > 3, { label: 'the 3D camp', timeout: 120_000 });
    await until(page, () => window.__pmdTestApi.camp3d.state().counts?.houseHeld === false, { label: 'the house model', timeout: 120_000 });
    return page;
}

async function terrains(url, chromium) {
    const names = ONLY ? ONLY.split(',') : TERRAINS;
    for (const terrain of names) {
        const browser = await launchBrowser(chromium);
        try {
            log(`── ${terrain}`);
            const page = await openCamp3d(browser, url, { terrain });
            await page.evaluate(() => window.__pmdTestApi.camp3d.setTimeOfDay('day'));
            // In front of the house, where a player stands to look at their camp (the camera follows the leader).
            await page.evaluate(() => {
                const door = window.__pmdTestApi.plotBase().door;
                window.__pmdTestApi.placeWalker(door.x + 24, door.y + 64);
            });
            await sleep(20_000);
            await setHudHidden(page, true);
            await hide3dChrome(page);
            // A software rasterizer drawing flat out starves the screenshot: hold the view to a few frames a second.
            await page.evaluate(() => window.__pmdTestApi.camp3d.pace(3));
            const st = await page.evaluate(() => {
                const s = window.__pmdTestApi.camp3d.state();
                return { counts: s.counts, stop: s.stop, dist: s.dist, base: window.__pmdTestApi.plotBase?.(), me: window.__pmdTestApi.playerPos() };
            });
            log(`   ${JSON.stringify(st).slice(0, 700)}`);
            const shoot = async (time, angle) => {
                await page.evaluate(t => window.__pmdTestApi.camp3d.setTimeOfDay(t), time);
                await sleep(4000);
                await page.screenshot({ path: join(OUT, `terrain-${terrain}-${time}-${angle}.png`), timeout: 240_000 });
            };
            await shoot('golden', 'near');
            await pressViewButton(page, 'Zoom out');
            await sleep(1500);
            await pressViewButton(page, 'Zoom out');
            await sleep(2500);
            await shoot('golden', 'wide');
            await shoot('day', 'wide');
        } catch (e) {
            log(`   FAILED: ${e.stack ?? e}`);
        } finally {
            await browser.close().catch(() => {});
        }
    }
}

/** The `home` shot's room, dressed and entered, in 3D at High. */
export async function stageRoom(browser, url, shot, log) {
    // The 2D renderers for the staging visit only (the editor stalls beside a High 3D view on a software rasterizer);
    // the reload below brings the room up in 3D at High, the camp outside left in 2D.
    const initScript = {
        content: `try { if (!sessionStorage.getItem('tc-staged')) { sessionStorage.setItem('tc-staged', '1'); localStorage.setItem('pmd:camp-renderer-v2', '2d'); localStorage.setItem('pmd:home-renderer', '2d'); } } catch {}`,
    };
    const { page } = await openClient(browser, url, { starter: shot.starter ?? 'Pikachu', name: 'Pikachu', log, initScript });
    await page.evaluate(async ({ pieces, swatches, tier }) => {
        await window.__pmdTestApi.setHomeTier(tier);
        for (const id of swatches) await window.__pmdTestApi.addToBag(id, 1);
        for (const [id, n] of pieces) await window.__pmdTestApi.addToBag(id, n);
    }, {
        pieces: Object.entries(shot.pieces.reduce((m, p) => ({ ...m, [p.id]: (m[p.id] ?? 0) + 1 }), {})),
        swatches: shot.swatches ?? [],
        tier: shot.tier ?? 2,
    });
    log('   home: tier set, bag filled');
    await setHudHidden(page, true);
    await page.evaluate(() => window.__pmdTestApi.openPlot());
    await until(page, () => window.__pmdTestApi.currentScene() === 'PlotScene', { label: 'the plot', timeout: 60_000 });
    await sleep(2000);
    log('   home: on the plot, opening the editor');
    await page.evaluate(() => window.__pmdTestApi.homeEditor.open());
    await sleep(600);
    await page.evaluate(() => window.__pmdTestApi.homeEditor.inside(true));
    await sleep(300);
    for (const id of shot.swatches ?? []) {
        const ok = await page.evaluate(s => window.__pmdTestApi.homeEditor.swatch(s), id);
        if (!ok) throw new Error(`the editor refused swatch ${id}`);
        await sleep(300);
    }
    const refused = await placePieces(page, shot.pieces, log, 'home');
    const st = await page.evaluate(() => {
        const s = window.__pmdTestApi.homeEditor.state();
        return { roomId: s.roomId, entry: s.entry, placed: s.placed.length };
    });
    log(`   home: ${JSON.stringify(st)} refused ${refused.length}`);
    await page.evaluate(() => window.__pmdTestApi.homeEditor.close());
    await sleep(2500);
    await page.evaluate(high => {
        new Function(high)();
        localStorage.setItem('pmd:home-renderer', '3d');
    }, HIGH_GRAPHICS);
    await page.reload({ waitUntil: 'load' });
    await until(page, () => !!window.__pmdTestApi, { label: 'test api', timeout: 90_000 });
    await page.getByRole('option', { name: /^play$/i }).click();
    await waitForSquare(page);
    await setHudHidden(page, true);
    await page.evaluate(() => window.__pmdTestApi.openPlot());
    await until(page, () => window.__pmdTestApi.currentScene() === 'PlotScene', { label: 'the plot again', timeout: 60_000 });
    await sleep(2000);
    let inside = false;
    for (let i = 0; i < 20 && !inside; i++) {
        inside = await page.evaluate(() => window.__pmdTestApi.openPlotHouse());
        if (!inside) await sleep(500);
    }
    if (!inside) throw new Error('never got inside the house');
    log('   home: inside');
    await hideRoomChrome(page);
    await sleep(shot.settleMs ?? 6000);
    for (const name of shot.preButtons ?? []) {
        await pressViewButton(page, name).catch(e => log(`   home: ${e.message}`));
        await sleep(800);
    }
    const view = await page.evaluate(() => {
        const s = window.__pmdTestApi.home3d?.state?.();
        return s ? { frames: s.frames, quality: s.quality, size: s.size, placed: s.placed, camera: s.camera, modelled: s.modelled?.length } : null;
    });
    log(`   home 3D: ${JSON.stringify(view).slice(0, 600)}`);
    return { page, refused };
}

async function still(url, chromium, mode) {
    const EDIT = JSON.parse(readFileSync(join(HERE, 'edit.json'), 'utf8'));
    const tag = opt('tag', 'a');
    const browser = await launchBrowser(chromium);
    try {
        if (mode === 'room') {
            const { page } = await stageRoom(browser, url, EDIT.shots.home, log);
            for (const step of EDIT.shots.home.stillWalk ?? [{ key: 'ArrowUp', ms: 650 }]) {
                await page.keyboard.down(step.key);
                await sleep(step.ms);
                await page.keyboard.up(step.key);
            }
            await sleep(1500);
            // The room view has no frame pacing: freeze the clock so the software rasterizer stops drawing and the screenshot can land.
            await page.evaluate(() => { window.__tcClock.freeze(); window.__tcClock.advance(34); });
            await sleep(1500);
            await page.screenshot({ path: join(OUT, `room-${tag}.png`), timeout: 240_000 });
        } else {
            const { v6Beats } = await import('./beats-v6.mjs');
            const beats = v6Beats({ EDIT: { ...EDIT, shots: { ...EDIT.shots, camp3d: { ...EDIT.shots.camp3d, stillOnly: true, ...(opt('time', '') ? { timeOfDay: opt('time', '') } : {}) } } }, FPS: EDIT.fps, log });
            const { page } = await beats.camp3d({ browser, url });
            await page.evaluate(() => window.__pmdTestApi.camp3d.pace(3));
            await sleep(3000);
            await page.screenshot({ path: join(OUT, `camp-${tag}.png`), timeout: 240_000 });
        }
    } finally {
        await browser.close().catch(() => {});
    }
}

async function main() {
    const mode = argv.find(a => !a.startsWith('--')) ?? 'terrains';
    mkdirSync(OUT, { recursive: true });
    const server = await serveStatic(APP_BUILD);
    log(`app: ${server.url}`);
    const chromium = await loadChromium();
    try {
        if (mode === 'terrains') await terrains(server.url, chromium);
        else if (mode === 'room' || mode === 'camp') await still(server.url, chromium, mode);
        else throw new Error(`unknown mode "${mode}"`);
    } finally {
        server.close();
    }
    log('done');
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
