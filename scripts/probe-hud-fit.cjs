/**
 * Whether the whole dungeon HUD is on the screen at every text size (#7763's
 * follow-up, owner 2026-12-24). Enters one pinned floor with a full HUD (an
 * ally, two staged teammates, four statuses, two accepted jobs, four moves,
 * the log), then for each window and each step of the UI size
 * setting reads every panel's box and prints one line: what is past an edge
 * of the screen, what is cut by its own box, and what covers what.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &     # on 4201
 *   node scripts/probe-hud-fit.cjs http://localhost:4201 <out dir> after
 *
 * The third argument prefixes the pictures (taken at the normal and the
 * largest size). Every box also goes to `<out>/<prefix>-boxes.json`.
 * `PMD_PROBE_SIZES="1024x768 960x540"` swaps the windows, `PMD_PROBE_PREFS="1 2"`
 * the text sizes, `PMD_PROBE_LANG=es` the HUD's words, and `PMD_PROBE_OPEN=1`
 * opens every panel a big text size starts folded (`requests`: that one alone), and
 * `PMD_PROBE_PIECES='{"minimap":{"place":{"x":"left","dxEm":0,"y":"bottom","dyEm":5}}}'`
 * stands pieces where a player put them (doc 116). `PMD_PROBE_TOUCH=1` is a
 * touch screen with its buttons up, which count as pieces, in phones on their
 * side by default (`PMD_PROBE_BUTTONS=130` their size, `PMD_PROBE_SWAP=1` the
 * sides swapped). `PMD_PROBE_JOBS=0` accepts no job, so there are no requests. No assertions:
 * `e2e/tests/hud-text-size.spec.ts` holds the rule.
 */
const fs = require('node:fs');
const path = require('node:path');
const { recordsDir } = require('./lib/records-dir.cjs');
const { chromium } = require('playwright');
const { bootToHub, enterDungeon, takeTurn } = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = process.argv[3] || recordsDir('review', 'hud-fit');
const PREFIX = process.argv[4] || 'after';
const BEATS = ['square.pond', 'act1.awakening', 'act1.tutorial', 'square.chat-intro'];
const TOUCH = !!process.env.PMD_PROBE_TOUCH;
const WINDOWS = TOUCH ? '568x320 640x360 667x375 740x360 844x390 932x430 1024x768' : '1366x768 1600x900 1920x1080 2560x1440 3440x1440';
const SIZES = (process.env.PMD_PROBE_SIZES || WINDOWS).split(' ').map(s => s.split('x').map(Number));
const PREFS = (process.env.PMD_PROBE_PREFS || '0.75 1 1.25 1.5 1.75 2').split(' ').map(Number);
const PICTURES = (process.env.PMD_PROBE_PICTURES || '1 2').split(' ').map(Number);
const MOVES = ['Thunderbolt', 'Double-Edge', 'Quick Attack', 'Thunder Wave'];
const PIECES = {
    party: '.side-wrap', vitals: '.vitals', pill: 'app-dungeon-floor-pill .pill', map: '.minimap-plate',
    requests: '.tracker', toolbar: '.toolbar', moves: 'app-dungeon-move-cards .cards', items: 'app-dungeon-quick-items .strip',
    system: 'app-dungeon-quick-items .system', bar: '.bottom-bar', log: '.chat-panel',
};
const BUTTONS = {
    L: '.shoulder-l', R: '.shoulder-r', stick: '.stick-base', faces: '.diamond', start: '.start', report: '.report', logButton: '.with-log .log',
};
if (TOUCH) {
    for (const [name, selector] of Object.entries(BUTTONS)) PIECES[name] = `app-touch-controls ${selector}`;
    // The panel and its tab each by itself: round both, a box takes in the floor under the tab.
    Object.assign(PIECES, { party: '.side-body', partyTab: '.side-collapse', log: '.log-strip', moves: 'app-dungeon-move-cards .card:last-child' });
}
/** What Settings, Controls holds, before the page reads it. */
const PAD = { v: 1, onScreenControls: 'always', touchButtonSize: Number(process.env.PMD_PROBE_BUTTONS || 100), touchSidesSwapped: !!process.env.PMD_PROBE_SWAP };

const read = page => page.evaluate(pieces => {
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
    return hud;
}, PIECES);

/** The layout at rest: the HUD measures itself and lays out again, so wait until two frames agree. */
const settled = page => page.evaluate(async () => {
    const at = () => [...document.querySelectorAll('app-dungeon-hud-overlay *, .chat-panel')].map(el => {
        const r = el.getBoundingClientRect();
        return `${r.left | 0},${r.top | 0},${r.width | 0},${r.height | 0}`;
    }).join(';');
    for (let last = '', same = 0, i = 0; same < 6 && i < 200; i++) {
        await new Promise(r => requestAnimationFrame(() => r(null)));
        const now = at();
        same = now === last ? same + 1 : 0;
        last = now;
    }
});

const PARTS = { bar: ['moves', 'items', 'system'], ...Object.fromEntries(Object.keys(BUTTONS).map(name => [name, Object.keys(BUTTONS)])) };
function report(hud, width, height) {
    const out = [];
    for (const [name, b] of Object.entries(hud)) {
        const past = Math.max(-b.l, -b.t, b.r - width, b.b - height);
        if (past > 0) out.push(`${name}>OFF:${past}px`);
    }
    const names = Object.keys(hud);
    for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
        if (PARTS[names[j]]?.includes(names[i]) || PARTS[names[i]]?.includes(names[j])) continue;
        const a = hud[names[i]];
        const b = hud[names[j]];
        const depth = Math.min(a.r - b.l, b.r - a.l, a.b - b.t, b.b - a.t);
        if (depth > 0) out.push(`${names[i]}x${names[j]}:${depth}px`);
    }
    return out;
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ args: ['--mute-audio', '--disable-dev-shm-usage'] });
    const context = await browser.newContext({ baseURL: BASE, viewport: { width: 1920, height: 1080 }, ...(TOUCH ? { hasTouch: true, isMobile: true } : {}) });
    if (TOUCH) await context.addInitScript(pad => localStorage.getItem('pmd:ui-settings') ?? localStorage.setItem('pmd:ui-settings', JSON.stringify(pad)), PAD);
    const page = await context.newPage();
    page.on('pageerror', error => console.warn('[pageerror]', error.message));
    if (process.env.PMD_PROBE_LANG) {
        // The HUD's words from the other pack; the menus on the way in stay English for the boot helper.
        const pack = lang => JSON.parse(fs.readFileSync(path.join(__dirname, `../public/i18n/${lang}.json`), 'utf8'));
        const [en, other] = [pack('en'), pack(process.env.PMD_PROBE_LANG)];
        const { chat, party, dungeon } = other.story;
        await page.route('**/i18n/en.json*', route => route.fulfill({ json: { ...en, dungeon: other.dungeon, story: { ...en.story, chat, party, dungeon } } }));
    }
    await bootToHub(page, { beats: BEATS });
    await page.evaluate(async ({ moves, jobs }) => {
        const api = window.__pmdTestApi;
        await api.recruitPartner('Snorunt');
        const leader = await api.saveLeader();
        await api.updateRosterEntry(leader.id, { moves });
        const job = { kind: 'daily', difficulty: 2, reward: { money: 100, rp: 1 }, dungeonId: 'frosty-forest' };
        if (!jobs) return;
        await api.acceptMission({ ...job, id: 'probe-find', type: 'find-item', client: 'Snover', targetFloor: 3, target: 'oran_berry' });
        await api.acceptMission({ ...job, id: 'probe-rescue', type: 'rescue', client: 'Caterpie', target: 'Caterpie', targetFloor: 2 });
    }, { moves: MOVES, jobs: process.env.PMD_PROBE_JOBS !== '0' });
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
    if (process.env.PMD_PROBE_PIECES) await page.evaluate(pieces => window.__pmdTestApi.hudPieces(pieces), JSON.parse(process.env.PMD_PROBE_PIECES));
    const all = [];
    // Off every control, so no tooltip is in the pictures.
    await page.mouse.move(700, 420);
    for (const [width, height] of SIZES) {
        await page.setViewportSize({ width, height });
        for (const pref of PREFS) {
            await page.evaluate(p => window.__pmdTestApi.uiScale(p), pref);
            await settled(page);
            if (process.env.PMD_PROBE_OPEN) {
                await page.evaluate(only => {
                    const folds = only === 'requests' ? ['.tracker .fold'] : ['.side-collapse', '.tracker .fold', '.chat-panel .log-fold'];
                    for (const fold of document.querySelectorAll(folds.map(f => `${f}[aria-expanded="false"]`).join())) fold.click();
                }, process.env.PMD_PROBE_OPEN);
                await settled(page);
            }
            const hud = await read(page);
            const said = report(hud, width, height);
            const label = `${width}x${height}-${pref}x`;
            console.log(label.padEnd(16), said.join(' ') || 'fits');
            all.push({ label, width, height, pref, hud, said });
            if (PICTURES.includes(pref)) await page.screenshot({ path: path.join(OUT, `${PREFIX}-${label}.jpg`), type: 'jpeg', quality: 85 });
        }
    }
    fs.writeFileSync(path.join(OUT, `${PREFIX}-boxes.json`), JSON.stringify(all, null, 1));
    await browser.close();
})().catch(error => {
    console.error(error);
    process.exit(1);
});
