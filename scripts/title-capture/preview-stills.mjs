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
 *   node scripts/title-capture/preview-stills.mjs camp --out <dir> [--tag a] [--times golden,day] [--angles home,pond]
 *       the `home` / `camp3d` shot of edit.json staged exactly as the beat
 *       stages it: <dir>/room-<tag>.png, camp-<tag>[-<angle>]-<time>.png
 *       (an angle other than `home` is one of camp3d.stillAngles)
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
const APP_BUILD = resolve(opt('app', join(APP_DIR, 'dist', 'apps', 'pmd-online-e2e', 'browser')));
const ONLY = opt('only', '');
const TIER = Number(opt('tier', '4'));

const t0 = Date.now();
const log = msg => console.log(`+${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s  ${msg}`);

/** High, as the owner's stills are judged. `PREVIEW_GRAPHICS='{"bloom":false}'` shoots High with those controls changed: for telling which effect a fault is, never for a still that is shown. */
const GRAPHICS_OVERRIDE = process.env.PREVIEW_GRAPHICS ? JSON.parse(process.env.PREVIEW_GRAPHICS) : null;
export const HIGH_GRAPHICS = `localStorage.setItem('pmd:graphics', JSON.stringify(${JSON.stringify(GRAPHICS_OVERRIDE ? { v: 1, mode: 'custom', custom: GRAPHICS_OVERRIDE } : { v: 1, mode: 'high' })}));`;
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

/**
 * The leader mid-stride for a still: stop the page's clock, step it a dozen
 * frames, THEN hold `key`, so the walk is stepped by `redraw` alone (4 px a
 * 34 ms frame) and every screenshot until `releaseStride` shows a Walk frame
 * a few px from where the leader was placed. The dozen frames first are for
 * Phaser's loop, which smooths its delta over the last ten frames: straight
 * after a freeze those are the software rasterizer's real ones (0.2–0.3 s),
 * and a key held through them walked the leader 20–37 px a frame, out of the
 * yard. (Holding the key on a running clock is worse: 120 px/s of real time
 * until the call that stops the clock lands.) A standing leader plays its
 * species' Idle, and Pikachu's Idle hops (6 frames, 13 of every 53 ticks off
 * the ground and leaning), which a still catches one time in four.
 */
export async function holdStride(page, key = 'ArrowDown') {
    // A stopped clock draws nothing by itself, so the pace that spares the screenshot is not needed while it is stopped.
    await page.evaluate(() => { window.__tcClock.freeze(); window.__pmdTestApi.camp3d?.pace(30); });
    for (let i = 0; i < 12; i++) {
        await page.evaluate(() => window.__tcClock.advance(34));
        await sleep(300);
    }
    await page.keyboard.down(key);
    return key;
}

/** A few drawn frames on the stopped clock, and time for the last to land. */
export async function redraw(page, frames = 3) {
    for (let i = 0; i < frames; i++) {
        await page.evaluate(() => window.__tcClock.advance(34));
        await sleep(900);
    }
    await sleep(1500);
}

export async function releaseStride(page, key) {
    await page.keyboard.up(key);
    await page.evaluate(() => { window.__pmdTestApi.camp3d?.pace(3); window.__tcClock.thaw(); });
    await sleep(600);
}

/**
 * Open ground for the leader to walk on, as [x, y] plot px: the first of
 * `spots` where no walk-up prompt shows (so no door, stand, sign or placed
 * piece is in reach and nothing is outlined) and a short walk towards the
 * camera is not stopped by a collider. Null when none is.
 */
export async function openGround(page, spots, log) {
    for (const [x, y] of spots) {
        await page.evaluate(([x, y]) => window.__pmdTestApi.placeWalker(x, y), [x, y]);
        await sleep(1500);
        await page.keyboard.down('ArrowDown');
        await sleep(350);
        await page.keyboard.up('ArrowDown');
        await sleep(700);
        const at = await page.evaluate(() => ({ me: window.__pmdTestApi.playerPos(), prompt: window.__pmdTestApi.camp3d.state().prompt }));
        const walked = at.me.y - y;
        log?.(`   spot ${x},${y}: walked ${walked} px, prompt ${JSON.stringify(at.prompt)}`);
        if (walked >= 20 && Math.abs(at.me.x - x) <= 4 && at.prompt === null) return [x, y];
    }
    return null;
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
            // Open dirt in front of the house, clear of the door's prompt: the dirt reaches some 45 px below the door
            // (less than the yard grid). The old spot (right of the door) is where the Forest and Cavestop camps
            // keep their fire and the Canyon a dead tree, and the Garden's stand is left of it.
            const { door, yard } = await page.evaluate(() => window.__pmdTestApi.plotBase());
            const spots = [[-40, 34], [40, 34], [-60, 30], [60, 30], [-30, 64], [30, 64], [0, 84]].map(([dx, dy]) => [door.x + dx, door.y + dy]);
            log(`   door ${door.x},${door.y} yard ${JSON.stringify(yard)}`);
            const start = await openGround(page, spots, log);
            if (!start) throw new Error('no open ground in front of the house');
            const place = () => page.evaluate(([x, y]) => window.__pmdTestApi.placeWalker(x, y), start);
            await place();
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
            // Each still starts its stride from the same spot (the leader steps 12 px before the picture).
            const shoot = async (time, angle) => {
                await page.evaluate(t => window.__pmdTestApi.camp3d.setTimeOfDay(t), time);
                await place();
                await redraw(page);
                await page.screenshot({ path: join(OUT, `terrain-${terrain}-${time}-${angle}.png`), timeout: 240_000 });
                log(`   ${time} ${angle}: leader at ${JSON.stringify(await page.evaluate(() => window.__pmdTestApi.playerPos()))}, facing ${await page.evaluate(() => window.__pmdTestApi.playerFacing?.())}`);
            };
            let key = await holdStride(page);
            await shoot('golden', 'near');
            await releaseStride(page, key);
            await pressViewButton(page, 'Zoom out');
            await sleep(1500);
            await pressViewButton(page, 'Zoom out');
            await sleep(2500);
            await place();
            await sleep(3000);
            key = await holdStride(page);
            await shoot('golden', 'wide');
            await shoot('day', 'wide');
            await releaseStride(page, key);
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
            // The leader walks in from the door and turns back to the camera, every step on a stopped clock (as
            // `holdStride`): a key held on the real clock under a software rasterizer walked it the length of the
            // room into the hearth. `stillSteps`: [{ key, frames }], 4 px a frame; the last is the stride in the picture.
            const pos = () => page.evaluate(() => ({ me: window.__pmdTestApi.playerPos(), facing: window.__pmdTestApi.playerFacing?.() }));
            log(`   room: leader in at ${JSON.stringify(await pos())}`);
            await page.evaluate(() => window.__tcClock.freeze());
            for (let i = 0; i < 12; i++) {
                await page.evaluate(() => window.__tcClock.advance(34));
                await sleep(300);
            }
            const steps = EDIT.shots.home.stillSteps ?? [{ key: 'ArrowUp', frames: 20 }, { key: 'ArrowDown', frames: 3 }];
            for (const [i, step] of steps.entries()) {
                await page.keyboard.down(step.key);
                for (let f = 0; f < step.frames; f++) {
                    await page.evaluate(() => window.__tcClock.advance(34));
                    await sleep(300);
                }
                // the last key stays down: the picture is mid-stride
                if (i < steps.length - 1) {
                    await page.keyboard.up(step.key);
                    await page.evaluate(() => window.__tcClock.advance(34));
                    await sleep(300);
                }
                log(`   room: ${step.key} x${step.frames} -> ${JSON.stringify(await pos())}`);
            }
            await sleep(2500);
            await page.screenshot({ path: join(OUT, `room-${tag}.png`), timeout: 240_000 });
            await page.keyboard.up(steps[steps.length - 1].key);
            await page.evaluate(() => window.__tcClock.thaw());
        } else {
            // `--times golden,day` shoots the staged camp at each; `--angles home,pond` adds the view turned one
            // stop and stepped to the pond's side of the yard: camp-<tag>[-pond]-<time>.png.
            const times = opt('times', opt('time', '') || EDIT.shots.camp3d.timeOfDay || 'golden').split(',');
            const angles = opt('angles', 'home').split(',');
            const { v6Beats } = await import('./beats-v6.mjs');
            const beats = v6Beats({ EDIT: { ...EDIT, shots: { ...EDIT.shots, camp3d: { ...EDIT.shots.camp3d, stillOnly: true, timeOfDay: times[0] } } }, FPS: EDIT.fps, log });
            const { page } = await beats.camp3d({ browser, url });
            const shot = EDIT.shots.camp3d;
            await page.evaluate(() => window.__pmdTestApi.camp3d.pace(3));
            for (const angle of angles) {
                const alt = angle !== 'home' ? shot.stillAngles?.[angle] : null;
                if (angle !== 'home' && !alt) throw new Error(`edit.json camp3d.stillAngles has no "${angle}"`);
                for (const name of alt?.buttons ?? []) {
                    await pressViewButton(page, name);
                    await sleep(2500);
                }
                const from = alt?.walker ?? shot.stillWalker ?? shot.walker;
                if (from) await page.evaluate(([x, y]) => window.__pmdTestApi.placeWalker(x, y), from);
                await sleep(3000);
                const key = await holdStride(page, alt?.strideKey ?? shot.stillStrideKey ?? 'ArrowDown');
                for (const time of times) {
                    await page.evaluate(t => window.__pmdTestApi.camp3d.setTimeOfDay(t), time);
                    if (from) await page.evaluate(([x, y]) => window.__pmdTestApi.placeWalker(x, y), from);
                    await redraw(page);
                    await page.screenshot({ path: join(OUT, `camp-${tag}${angle === 'home' ? '' : `-${angle}`}-${time}.png`), timeout: 240_000 });
                    log(`   camp ${angle} ${time}: ${JSON.stringify(await page.evaluate(() => ({ prompt: window.__pmdTestApi.camp3d.state().prompt, me: window.__pmdTestApi.playerPos(), stop: window.__pmdTestApi.camp3d.state().stop, dist: window.__pmdTestApi.camp3d.state().dist })))}`);
                }
                await releaseStride(page, key);
                log(`   camp ${angle}: ${JSON.stringify(await page.evaluate(() => ({ prompt: window.__pmdTestApi.camp3d.state().prompt, me: window.__pmdTestApi.playerPos(), stop: window.__pmdTestApi.camp3d.state().stop, dist: window.__pmdTestApi.camp3d.state().dist })))}`);
            }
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
