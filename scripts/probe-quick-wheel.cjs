/**
 * What the two quick wheels cover (#11541, owner 2026-12-24: the wheel
 * "needs to fit within the HUD and not cover the other UI elements").
 * Enters one pinned floor with a full HUD (an ally, two staged teammates,
 * two accepted jobs, the combat log, the minimap and the bar), then for each
 * screen size and UI size holds Q, reads the boxes and prints one line: the
 * spokes' size and text, and every HUD piece a spoke or the hint covers and
 * how deep.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &     # on 4201
 *   node scripts/probe-quick-wheel.cjs http://localhost:4201 <out dir> after
 *
 * The third argument prefixes the pictures. Every size's boxes also go to
 * `<out>/<prefix>-boxes.json`. No assertions: `covers=` is what to read.
 * `PMD_PROBE_ITEMS=1` holds RT on an emulated pad instead (the item wheel;
 * run the two side by side). `PMD_PROBE_SIZES="1024x768 960x540"` swaps the
 * sizes, `PMD_PROBE_PREFS=2` the UI sizes.
 */
const fs = require('node:fs');
const path = require('node:path');
const { recordsDir } = require('./lib/records-dir.cjs');
const { chromium } = require('playwright');
const { bootToHub, enterDungeon, takeTurn } = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = process.argv[3] || recordsDir('review', 'quick-wheel');
const PREFIX = process.argv[4] || 'after';
const BEATS = ['square.pond', 'act1.awakening', 'act1.tutorial', 'square.chat-intro'];
const SIZES = process.env.PMD_PROBE_SIZES ? process.env.PMD_PROBE_SIZES.split(' ').map(s => s.split('x').map(Number)) : [[1920, 1080], [1366, 768], [1280, 720], [2560, 1440], [3440, 1440]];
/** The UI size setting: normal and largest. It is the text size too. */
const PREFS = (process.env.PMD_PROBE_PREFS || '1 2').split(' ').map(Number);
const MOVES = ['Thunderbolt', 'Double-Edge', 'Quick Attack', 'Thunder Wave'];
const ITEMS = ['oran_berry', 'reviver_seed', 'max_elixir', 'sitrus_berry', 'pecha_berry', 'luminous_orb', 'iron_thorn', 'sleep_seed'];
const NAMES = [/Oran Berry/, /Reviver Seed/, /Max Elixir/, /Sitrus Berry/, /Pecha Berry/, /Luminous Orb/, /Iron Thorn/, /Sleep Seed/];
const PIECES = {
    party: '.side-wrap', vitals: '.vitals', pill: 'app-dungeon-floor-pill .pill', map: '.minimap-plate',
    requests: '.tracker', toolbar: '.toolbar', bar: '.bottom-bar', log: '.chat-panel', dock: '.hud-dock-item[data-hud-obstacle]',
};

/** One standard pad: RT (button 7) holds the item wheel. */
const FAKE_PAD = () => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
    let stamp = 0;
    const pad = () => ({
        id: 'Probe pad (STANDARD GAMEPAD Vendor: 045e Product: 02ea)', index: 0, connected: true, mapping: 'standard',
        timestamp: ++stamp, axes: [0, 0, 0, 0], buttons: buttons.map(b => ({ ...b })), vibrationActuator: null, hapticActuators: [],
    });
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad(), null, null, null], configurable: true });
    window.__probePad = {
        connect() {
            const event = new Event('gamepadconnected');
            Object.defineProperty(event, 'gamepad', { value: pad() });
            window.dispatchEvent(event);
        },
        press(i, down) { buttons[i] = { pressed: down, touched: down, value: down ? 1 : 0 }; },
    };
};

const frames = (page, n = 4) => page.evaluate(async count => {
    for (let i = 0; i < count; i++) await new Promise(r => requestAnimationFrame(() => r(null)));
}, n);

const read = (page, pieces) => page.evaluate(pieces => {
    const box = el => {
        const r = el.getBoundingClientRect();
        return { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom) };
    };
    const seen = el => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
    };
    const hud = {};
    for (const [name, selector] of Object.entries(pieces)) {
        const el = [...document.querySelectorAll(selector)].find(seen);
        if (el) hud[name] = box(el);
    }
    const px = selector => {
        const el = document.querySelector(selector);
        return el ? Math.round(parseFloat(getComputedStyle(el).fontSize) * 10) / 10 : null;
    };
    const wheel = {};
    for (const el of document.querySelectorAll('.wheel .spoke, .wheel .hint')) {
        const side = el.closest('.diamond.dpad') ? 'd-' : '';
        const dir = ['up', 'right', 'down', 'left'].find(d => el.classList.contains(d)) ?? 'hint';
        wheel[side + dir] = { ...box(el), cut: el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1 };
    }
    return { hud, wheel, font: { name: px('.wheel .move, .wheel .name'), pp: px('.wheel .pp, .wheel .count'), chip: px('.wheel .chip'), key: px('.wheel .key'), hint: px('.wheel .hint'), icon: Math.round(document.querySelector('.wheel .icon')?.getBoundingClientRect().height ?? 0) } };
}, pieces);

/** The camera at rest: it eases to the leader after a resize, and the wheel stands round where they are. */
const settled = page => page.evaluate(async () => {
    const at = () => JSON.stringify(window.__pmdTestApi.cameraFrame().worldView);
    for (let last = '', same = 0, i = 0; same < 10 && i < 300; i++) {
        await new Promise(r => requestAnimationFrame(() => r(null)));
        same = at() === last ? same + 1 : 0;
        last = at();
    }
});

/** Eight items in the eight quick slots, each through the wheel's own "choose an item". */
async function fillSlots(page) {
    await page.evaluate(items => {
        window.__probePad.connect();
        for (const id of items) window.__pmdTestApi.grantRunItems(id, 1);
    }, ITEMS);
    const holdRt = async down => {
        await page.evaluate(d => window.__probePad.press(7, d), down);
        await frames(page, 3);
    };
    for (let slot = 0; slot < ITEMS.length; slot++) {
        await holdRt(true);
        await page.locator('app-dungeon-item-wheel .wheel').waitFor({ state: 'visible', timeout: 5_000 });
        await page.locator(`.spoke[data-quick-slot="${slot + 1}"]`).dispatchEvent('pointerdown');
        await holdRt(false);
        if (process.env.PMD_PROBE_DEBUG) console.log(slot, await page.evaluate(() => document.querySelector('.ground-menu')?.innerText.slice(0, 300) ?? 'no menu'), JSON.stringify(await page.evaluate(() => window.__pmdTestApi.dungeonState().phase)));
        await page.locator('.ground-menu li', { hasText: NAMES[slot] }).first().click({ timeout: 5_000 });
        await page.waitForFunction(() => !document.querySelector('.ground-menu'), undefined, { timeout: 2_000 }).catch(() => page.keyboard.press('Escape'));
        await frames(page, 6);
    }
}

const meet = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ args: ['--mute-audio', '--disable-dev-shm-usage'] });
    const context = await browser.newContext({ baseURL: BASE, viewport: { width: 1920, height: 1080 } });
    if (process.env.PMD_PROBE_ITEMS) await context.addInitScript(FAKE_PAD);
    const page = await context.newPage();
    page.on('pageerror', error => console.warn('[pageerror]', error.message));
    await bootToHub(page, { beats: BEATS });
    await page.evaluate(async moves => {
        const api = window.__pmdTestApi;
        await api.recruitPartner('Snorunt');
        const leader = await api.saveLeader();
        await api.updateRosterEntry(leader.id, { moves });
        const job = { kind: 'daily', difficulty: 2, reward: { money: 100, rp: 1 }, dungeonId: 'frosty-forest' };
        await api.acceptMission({ ...job, id: 'probe-find', type: 'find-item', client: 'Snover', targetFloor: 3, target: 'oran_berry' });
        await api.acceptMission({ ...job, id: 'probe-rescue', type: 'rescue', client: 'Caterpie', target: 'Caterpie', targetFloor: 2 });
    }, MOVES);
    await enterDungeon(page, 'frosty-forest', { seed: 3114 });
    await page.locator('app-dungeon-status-panel').first().waitFor({ state: 'visible', timeout: 30_000 });
    await page.evaluate(() => {
        const api = window.__pmdTestApi;
        api.clearEnemies([]);
        for (const status of ['poison', 'confusion', 'reflect', 'lightScreen']) api.applyStatusToPlayer(status);
        const p = api.dungeonState().player;
        [{ name: 'Mika', species: 'Eevee', hp: 31, maxHp: 44, floor: 1, rankTier: 3 }, { name: 'Jo', species: 'Squirtle', hp: 9, maxHp: 40, floor: 1, rankTier: 5 }]
            .forEach((peer, i) => api.stagePeer({ ...peer, location: 'dungeon', x: (p.position.x + 2 + i) * 24, y: p.position.y * 24 }));
    });
    await takeTurn(page, () => page.keyboard.press('Space')).catch(e => console.warn('[turn]', e.message));
    if (process.env.PMD_PROBE_ITEMS) await fillSlots(page);
    // Off every control, so no tooltip is in the pictures.
    await page.mouse.move(700, 420);
    const all = [];
    const wheels = process.env.PMD_PROBE_ITEMS ? ['items'] : ['moves'];
    for (const [width, height] of SIZES) {
        await page.setViewportSize({ width, height });
        for (const pref of PREFS) {
            await page.evaluate(p => window.__pmdTestApi.uiScale(p), pref);
            await settled(page);
            const rest = await read(page, PIECES);
            for (const kind of wheels) {
                const hold = down => (kind === 'moves' ? page.keyboard[down ? 'down' : 'up']('q') : page.evaluate(d => window.__probePad.press(7, d), down));
                await page.waitForFunction(() => window.__pmdTestApi.dungeonState().phase === 'player', undefined, { timeout: 20_000 });
                await hold(true);
                await page.locator('.wheel').first().waitFor({ state: 'visible', timeout: 5_000 });
                await frames(page, 4);
                const { hud, wheel, font } = await read(page, PIECES);
                const covers = [];
                for (const [part, w] of Object.entries(wheel)) for (const [name, h] of Object.entries(hud)) if (meet(w, h)) covers.push(`${part}>${name}:${Math.min(w.r - h.l, h.r - w.l, w.b - h.t, h.b - w.t)}px`);
                const names = Object.keys(wheel);
                for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) if (meet(wheel[names[i]], wheel[names[j]])) covers.push(`${names[i]}x${names[j]}`);
                for (const [part, w] of Object.entries(wheel)) {
                    if (w.l < 0 || w.t < 0 || w.r > width || w.b > height) covers.push(`${part}>OFFSCREEN`);
                    if (w.cut) covers.push(`${part}>CUT`);
                }
                const label = `${width}x${height}-${pref}x-${kind}`;
                const spoke = wheel.up;
                console.log(label, `card=${spoke.r - spoke.l}x${spoke.b - spoke.t}`, `font=${JSON.stringify(font)}`, `covers=${covers.join(' ') || 'nothing'}`);
                all.push({ label, width, height, pref, kind, rest: rest.hud, hud, wheel, font, covers });
                await page.screenshot({ path: path.join(OUT, `${PREFIX}-${label}.jpg`), type: 'jpeg', quality: 85 });
                await hold(false);
                await page.locator('.wheel').first().waitFor({ state: 'detached', timeout: 5_000 });
            }
        }
    }
    fs.writeFileSync(path.join(OUT, `${PREFIX}-boxes.json`), JSON.stringify(all, null, 1));
    await browser.close();
})().catch(error => {
    console.error(error);
    process.exit(1);
});
