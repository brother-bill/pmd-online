#!/usr/bin/env node
/**
 * Ground truth for the film's Pokémon Square: a screenshot of the GAME's
 * square, by day and at night, framed as the film's resting camera frames it
 * (map x 184–824, y 152–512 at ×3), from the e2e build. The film's square
 * (page/variants/town-v5/core.js) is a mirror of the game's code, so it
 * drifts when the game's square changes; this is what to hold it against.
 *
 *   node scripts/title-film/square-truth.mjs [--out <dir>] [--dist <e2e browser dir>]
 *
 * The game is served the REPO's contract (src/testing/fixtures/square-v5.json)
 * in place of the CDN's, which is what the next deploy uploads.
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { APP_DIR, launchBrowser, loadChromium, openClient, serveStatic, setHudHidden, sleep } from '../title-capture/lib.mjs';

const arg = (name, fallback) => {
    const i = process.argv.indexOf(name);
    return i > 0 ? process.argv[i + 1] : fallback;
};
const out = resolve(arg('--out', join(process.env.PMD_LOCAL_ASSETS ?? '.', 'video', 'film', 'truth')));
const dist = resolve(arg('--dist', join(APP_DIR, 'dist', 'apps', 'pmd-online-e2e', 'browser')));
const CENTER = { x: 504, y: 332 };

mkdirSync(out, { recursive: true });
const contract = readFileSync(join(APP_DIR, 'src', 'testing', 'fixtures', 'square-v5.json'));
const server = await serveStatic(dist);
const browser = await launchBrowser(await loadChromium());
try {
    const log = line => console.log(line);
    // the contract is fetched as the square builds, so the route must be on
    // the context before the page loads: every context this browser opens has it.
    // It is the hashed square-v5.<fnv>.json the CDN's manifest names, or the
    // fixed square-v5.json when there is none (#7222): both are answered.
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async options => {
        const context = await newContext(options);
        await context.route(/\/feature\/hub-world\/square-v5\/square-v5(\.[0-9a-f]{8})?\.json(\?|$)/, route =>
            route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: contract }),
        );
        return context;
    };
    const { page } = await openClient(browser, server.url, {
        starter: 'Pikachu',
        name: 'Truth',
        log,
        initScript: { content: `try { localStorage.setItem('pmd:graphics', '{"mode":"high"}'); } catch {}` },
    });
    await sleep(4000);
    await setHudHidden(page, true, { overlays: true });
    await page.evaluate(() => window.__pmdTestApi.tuneCamera({ zoom: 3 }));
    const shoot = async name => {
        await page.evaluate(([x, y]) => window.__pmdTestApi.placeWalker(x, y), [CENTER.x, CENTER.y]);
        await sleep(600);
        await page.evaluate(() => window.__pmdTestApi.snapCamera());
        await sleep(1500);
        const frame = await page.evaluate(() => window.__pmdTestApi.cameraFrame?.());
        const file = join(out, `square-${name}.png`);
        await page.locator('canvas').first().screenshot({ path: file });
        console.log(file, JSON.stringify(frame)?.slice(0, 300));
    };
    await page.evaluate(() => window.__pmdLighting.setHour(12));
    await sleep(2500);
    await shoot('day');
    await page.evaluate(() => window.__pmdLighting.setHour(22));
    await sleep(9000);
    await shoot('night');
    const v5 = await page.evaluate(() => window.__pmdTestApi.squareV5?.() ?? null);
    if (v5) {
        console.log('layout', v5.layout, 'objects', v5.objects?.length, 'stations', JSON.stringify(v5.stations?.map(s => [s.key, s.x, s.y])));
        console.log('night', JSON.stringify(v5.night)?.slice(0, 1500));
    }
} finally {
    await browser.close();
    server.close();
}
