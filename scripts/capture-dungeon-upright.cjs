/**
 * The dungeon on a phone held upright: today's layout and the three previews
 * of docs/reference/dungeon-upright-phone (dev tools, Upright dungeon).
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-dungeon-upright.cjs http://localhost:4201 [outDir] [shots]
 *
 * `shots` is a comma list of `<option>:<width>x<height>[@dpr][:flag...]`,
 * where option is today, a, b or c: `a:393x873@2.75:nolog`. The flags: `nolog`
 * hides the log, `boss` is Mt. Thunder's arena (and `-scene`, its scene),
 * `town` the square, `big` the largest text, `nodeck` no touch buttons; on a
 * floor `menu`, `bag`, `moves` and `items` open the menu, its bag and the two
 * wheels, and `turn` turns the phone on its side and back. Every shot is a
 * page of its own on the same floor, seed and party. It writes a jpg a shot,
 * and prints the camera's view in tiles and the boxes of the picture, the log,
 * the HUD and the touch controls. No assertions: read it and look.
 *
 * The device pixel ratio needs a browser of its own (CLAUDE.md), so shots are
 * grouped by it.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { openApp, waitForHub, enterDungeon, HUB_ENTRY_BEATS, DEFAULT_STARTER } = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = path.resolve(process.argv[3] || '/tmp/dungeon-upright-phone');
const SHOTS = (process.argv[4] || 'today:393x873@2.75').split(',').map(text => {
    const [option, box, ...flags] = text.split(':');
    const [size, dpr = '1'] = box.split('@');
    const [width, height] = size.split('x').map(Number);
    return { option, width, height, dpr: Number(dpr), log: !flags.includes('nolog'), is: flag => flags.includes(flag), name: [option, size, ...flags].join('-') };
});
const BAG = [['oran_berry', 3], ['reviver_seed', 1], ['blast_seed', 2], ['pecha_scarf', 1], ['escape_orb', 1], ['apple_red', 2]];

const frames = (page, n) =>
    page.evaluate(async count => {
        for (let i = 0; i < count; i++) await new Promise(resolve => requestAnimationFrame(() => resolve(null)));
    }, n);

/** The picture in tiles and the page's boxes, CSS px. */
const read = page =>
    page.evaluate(() => {
        const round = n => Math.round(n * 10) / 10;
        const box = selector => {
            const r = document.querySelector(selector)?.getBoundingClientRect();
            return r && r.width ? `${round(r.left)},${round(r.top)} ${round(r.width)}x${round(r.height)}` : null;
        };
        const view = window.__pmdTestApi.dungeonView?.() ?? null;
        const picture = document.querySelector('#game-container').getBoundingClientRect();
        return {
            window: `${innerWidth}x${innerHeight}`,
            view,
            tileCss: view ? round(picture.width / view.across) : null,
            aspect: round(picture.width / picture.height),
            picture: box('#game-container'),
            log: box('app-chat-widget .chat-panel, app-hud-dock .chat-panel'),
            row: box('app-touch-controls .top-row'),
            stick: box('app-touch-controls .stick-base'),
            faces: box('app-touch-controls .diamond'),
            band: box('app-dungeon-band-panel .band'),
            sheet: box('.ground-menu.sheet'),
            hud: Object.fromEntries(['.party-region .side-wrap', '.map-slot', '.requests-slot', '.pill-slot', '.bottom-bar'].map(part => [part, box(`app-dungeon-hud-overlay ${part}`)])),
        };
    });

async function shoot(browser, shot) {
    const context = await browser.newContext({ baseURL: BASE, viewport: { width: shot.width, height: shot.height }, isMobile: true, hasTouch: true, deviceScaleFactor: shot.dpr });
    await context.addInitScript(({ option, log, text, buttons }) => {
        localStorage.setItem('pmd:ui-settings', JSON.stringify({ v: 1, scale: text, onScreenControls: buttons ? 'always' : 'auto', ...(buttons ? {} : { touchButtonsHidden: true }), language: 'en', ...(log ? {} : { chatUi: 'hide' }) }));
        if (option !== 'today') localStorage.setItem('pmd.devTools.toggles.v1', JSON.stringify({ [`upright${option.toUpperCase()}`]: true }));
    }, { option: shot.option, log: shot.log, text: shot.is('big') ? 2 : 1, buttons: !shot.is('nodeck') });
    const page = await context.newPage();
    page.on('pageerror', error => console.warn(shot.name, error.message));
    await openApp(page, { dev: '' });
    // Chat open, as most players have it, not the first dungeon's notice in its place.
    await page.evaluate(([starter, beats]) => {
        const api = window.__pmdTestApi;
        return beats.reduce((done, beat) => done.then(() => api.markStoryBeat(beat)), Promise.resolve(api.completeQuiz(starter.nature, starter.species)));
    }, [DEFAULT_STARTER, [...HUB_ENTRY_BEATS, 'act1.guild-induction']]);
    await page.evaluate(() => window.__pmdTestApi.recruitPartner('Charmander'));
    await page.locator('[role=option]', { hasText: /^\s*Play\s*$/i }).click();
    await waitForHub(page);
    await page.waitForFunction(() => window.__pmdTestApi.hubStations()?.promptReady === true, null, { timeout: 60_000 });
    const snap = async (name = shot.name) => {
        // Off every button: a tooltip is not part of the layout.
        await page.mouse.move(2, shot.height - 2);
        await frames(page, 90);
        await page.screenshot({ path: path.join(OUT, `${name}.jpg`), type: 'jpeg', quality: 86 });
        console.log(`[${name}] ${JSON.stringify(await read(page))}`);
    };
    if (shot.is('town')) {
        await snap();
        return context.close();
    }
    await enterDungeon(page, shot.is('boss') ? 'mt-thunder' : 'tiny-woods', { seed: 2211 });

    await page.locator('app-dungeon-status-panel').first().waitFor({ state: 'attached', timeout: 60_000 });
    await page.evaluate(items => {
        for (const [id, qty] of items) window.__pmdTestApi.addToRunInventory(id, qty);
    }, BAG);
    const ready = () => page.waitForFunction(() => window.__pmdTestApi.dungeonState()?.phase === 'player', null, { timeout: 60_000 });
    await ready();
    await page.locator('[data-screen-notice] button').first().click({ timeout: 1_500 }).catch(() => undefined);
    if (shot.is('boss')) {
        await page.evaluate(() => window.__pmdTestApi.jumpToFloor(99));
        await page.locator('app-story-text-dialog').waitFor({ state: 'visible', timeout: 60_000 });
        await page.screenshot({ path: path.join(OUT, `${shot.name}-scene.jpg`), type: 'jpeg', quality: 86 });
        for (let press = 0; press < 80 && (await page.locator('app-story-text-dialog').count()); press++) {
            await page.keyboard.press('Enter');
            await frames(page, 12);
        }
        // The scene's last staging is over once the bar is back.
        await page.waitForFunction(() => getComputedStyle(document.querySelector('app-dungeon-hud-overlay .bar-slot')).opacity === '1', null, { timeout: 60_000 });
    } else {
        // Something for the log to say: the same three turns on every shot.
        for (let turn = 0; turn < 3; turn++) {
            await ready();
            await page.evaluate(() => window.__pmdTestApi.useMove?.(window.__pmdTestApi.dungeonState()?.moves?.[0] ?? 'Tackle')).catch(() => undefined);
            await frames(page, 30);
        }
    }
    await ready();
    const deck = page.locator('app-touch-controls button');
    if (shot.is('menu') || shot.is('bag')) {
        await deck.filter({ hasText: 'START' }).tap();
        await page.locator('.ground-menu.sheet').waitFor({ timeout: 10_000 });
        if (shot.is('bag')) await page.locator('.ground-menu.sheet .lib-game-menu-item', { hasText: 'Items' }).tap();
    }
    if (shot.is('moves')) await deck.filter({ hasText: /^\s*L/ }).dispatchEvent('pointerdown', { pointerId: 9, pointerType: 'touch' });
    if (shot.is('items')) await deck.filter({ hasText: /^\s*R/ }).dispatchEvent('pointerdown', { pointerId: 9, pointerType: 'touch' });
    await snap();
    if (shot.is('turn')) {
        await page.setViewportSize({ width: shot.height, height: shot.width });
        await snap(`${shot.name}-sideways`);
        await page.setViewportSize({ width: shot.width, height: shot.height });
        await snap(`${shot.name}-back`);
    }
    await context.close();
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    for (const dpr of new Set(SHOTS.map(shot => shot.dpr))) {
        const browser = await chromium.launch({ args: ['--mute-audio', '--disable-dev-shm-usage', `--force-device-scale-factor=${dpr}`] });
        try {
            // Three at a time, in one browser: each is a software-drawn game of its own.
            const waiting = SHOTS.filter(one => one.dpr === dpr);
            const work = async () => {
                for (let shot = waiting.shift(); shot; shot = waiting.shift()) {
                    await shoot(browser, shot).catch(error => {
                        console.error(shot.name, error.message.split('\n')[0]);
                        process.exitCode = 1;
                    });
                }
            };
            await Promise.all([work(), work(), work()]);
        } finally {
            await browser.close();
        }
    }
})();
