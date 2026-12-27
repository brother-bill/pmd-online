/**
 * The dungeon's bottom bar on small screens: what shape it takes at which
 * window and text size, how far the floor counter stands from the middle of
 * the screen, and pictures of each layout on one pinned floor with one party.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &     # on 4201
 *   node scripts/capture-hud-small-screens.cjs <url> <out dir> measure "1366x768 1280x720@125"
 *   node scripts/capture-hud-small-screens.cjs <url> <out dir> shots "now:1366x768@1.25 a:1280x720@1"
 *
 * `measure` takes windows, each with an optional browser zoom in percent
 * (a zoomed window lays out in its size over the zoom), and reads every text
 * size. `shots` takes `<layout>:<window>@<text size>[+open]`; the layout is
 * `now`, or `a`, `b`, `c`, `d1` or `d2`, switched in the Dev tools hub's storage before
 * the page loads, so one run is one layout. `+open` unfolds every panel, `+log` the log.
 * `walk` takes one `<layout>:<window>@<text size>` and prints what the
 * keyboard, a pad, the mouse and (`PMD_PROBE_PHONE=1`) a finger reach in it.
 * `PMD_PROBE_FULL=1` stages four requests and a party of eight.
 * `PMD_PROBE_PHONE=1` is a touch phone (DPR 2.75), `PMD_PROBE_TABLET=1` a
 * touch tablet with the stick and the buttons on screen, `PMD_PROBE_EMPTY=1` leaves
 * the quick slots empty, `PMD_PROBE_TURNS=5` fills the log.
 * `PMD_PROBE_ALSO="uprightA"` turns more developer
 * switches on (another layout this one is shown with).
 * `PMD_PROBE_LANG=es` draws the HUD's words from that pack.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { bootToHub, enterDungeon, takeTurn } = require('@singularity/pmd-capture/automation');

const [, , BASE = 'http://localhost:4201', OUT = '/tmp/hud-small-screens', MODE = 'measure', LIST = '1366x768 1280x720 1536x864 1920x1080'] = process.argv;
const LAYOUT = MODE !== 'measure' ? LIST.split(':')[0] : process.env.PMD_PROBE_LAYOUT || 'now';
const TOGGLES = { a: 'hudBarA', b: 'hudBarB', c: 'hudBarC', d1: 'hudBarD1', d2: 'hudBarD2' };
const PREFS = (process.env.PMD_PROBE_PREFS || '0.75 1 1.25 1.5 1.75 2').split(' ').map(Number);
const FULL = Boolean(process.env.PMD_PROBE_FULL);
const PHONE = Boolean(process.env.PMD_PROBE_PHONE);
const TABLET = Boolean(process.env.PMD_PROBE_TABLET);
const BEATS = ['square.pond', 'act1.awakening', 'act1.tutorial', 'square.chat-intro'];
const MOVES = ['Thunderbolt', 'Double-Edge', 'Quick Attack', 'Thunder Wave'];
const ITEMS = [['oran_berry', 3], ['reviver_seed', 1], ['max_elixir', 2], ['sitrus_berry', 1], ['pecha_berry', 2], ['luminous_orb', 1], ['iron_thorn', 12], ['sleep_seed', 1]];
const NAMES = [/Oran Berry/, /Reviver Seed/, /Max Elixir/, /Sitrus Berry/, /Pecha Berry/, /Luminous Orb/, /Iron Thorn/, /Sleep Seed/];
const PEERS = [['Mika', 'Eevee', 31, 44], ['Jo', 'Squirtle', 9, 40], ['Ren', 'Riolu', 38, 38], ['Ada', 'Mudkip', 22, 41], ['Kai', 'Vulpix', 35, 36], ['Lin', 'Skitty', 17, 33]];
const PIECES = {
    party: '.side-wrap', vitals: '.vitals', pill: 'app-dungeon-floor-pill .pill', map: '.minimap-plate',
    requests: '.tracker', toolbar: '.toolbar', moves: 'app-dungeon-move-cards .cards', items: 'app-dungeon-quick-items .strip',
    system: 'app-dungeon-quick-items .system', bar: '.bottom-bar', log: '.chat-panel',
};

/** The layout at rest: the HUD measures itself and lays out again, so wait until four frames agree. */
const settled = page => page.evaluate(async () => {
    const at = () => [...document.querySelectorAll('app-dungeon-hud-overlay *, .chat-panel')].map(el => {
        const r = el.getBoundingClientRect();
        return `${r.left | 0},${r.top | 0},${r.width | 0},${r.height | 0}`;
    }).join(';');
    for (let last = '', same = 0, i = 0; same < 4 && i < 120; i++) {
        await new Promise(r => requestAnimationFrame(() => r(null)));
        const now = at();
        same = now === last ? same + 1 : 0;
        last = now;
    }
});

const read = page => page.evaluate(pieces => {
    const seen = el => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
    };
    const hud = {};
    for (const [name, selector] of Object.entries(pieces)) {
        const r = [...document.querySelectorAll(selector)].find(seen)?.getBoundingClientRect();
        if (r) hud[name] = { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom) };
    }
    const layoutOf = () => { const f = document.querySelector('.hud-frame'); return f?.getAttribute('data-bar-layout') ? `${f.getAttribute('data-bar-layout')}/${f.classList.contains('low') ? 'low' : 'roomy'}` : ''; };
    const has = (selector, name) => document.querySelector(selector)?.classList.contains(name) ?? false;
    const overlay = document.querySelector('app-dungeon-hud-overlay');
    // A row that scrolls is as wide as its view, and what it hides is not outside the bar.
    const scroller = document.querySelector('app-dungeon-quick-items.scrolls');
    if (scroller && hud.items) {
        const r = scroller.getBoundingClientRect();
        hud.items = { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom) };
        delete hud.system;
    }
    const pad = [...document.querySelectorAll('app-touch-controls button, app-touch-controls .stick-base:not(.planted)')].filter(seen).map(el => {
        const r = el.getBoundingClientRect();
        return { name: el.textContent.trim().split(/\s/)[0] || 'stick', l: r.left, t: r.top, r: r.right, b: r.bottom };
    });
    const targets = [...document.querySelectorAll('.bottom-bar button')].filter(el => seen(el) && !scroller?.contains(el)).map(el => el.getBoundingClientRect());
    const bar = document.querySelector('.bottom-bar')?.getBoundingClientRect();
    const picture = document.querySelector('#game-container')?.getBoundingClientRect();
    return {
        hud,
        pad,
        foot: picture ? picture.bottom : innerHeight,
        box: [overlay.clientWidth, overlay.clientHeight],
        room: document.querySelector('.bar-slot')?.clientWidth ?? 0,
        phone: has('.hud-frame', 'phone'),
        tight: has('.hud-frame', 'tight'),
        shape: has('app-dungeon-quick-items', 'icons') ? 'least' : has('app-dungeon-quick-items', 'half') ? 'half' : has('app-dungeon-move-cards', 'paired') ? 'paired' : 'wide',
        layout: layoutOf(),
        slots: [...document.querySelectorAll('app-dungeon-quick-items .strip .slot')].filter(seen).length,
        vitals: document.querySelector('.hud-frame')?.getAttribute('data-vitals') ?? '',
        smallest: targets.length ? Math.round(Math.min(...targets.map(r => Math.min(r.width, r.height))) * 10) / 10 : 0,
        outside: targets.filter(r => bar && (r.left < bar.left - 1 || r.right > bar.right + 1 || r.top < bar.top - 1 || r.bottom > bar.bottom + 1)).length,
        cut: [...document.querySelectorAll('app-dungeon-move-cards .name')].filter(el => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 14).map(el => el.textContent),
    };
}, PIECES);

const PARTS = { bar: ['moves', 'items', 'system'] };
function wrong(hud, width, height) {
    const out = [];
    const names = Object.keys(hud);
    for (const [name, b] of Object.entries(hud)) {
        const past = Math.max(-b.l, -b.t, b.r - width, b.b - height);
        if (past > 1) out.push(`${name}>OFF:${Math.ceil(past)}px`);
    }
    for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
        if (PARTS[names[j]]?.includes(names[i]) || PARTS[names[i]]?.includes(names[j])) continue;
        const [a, b] = [hud[names[i]], hud[names[j]]];
        const depth = Math.min(a.r - b.l, b.r - a.l, a.b - b.t, b.b - a.t);
        if (depth > 1) out.push(`${names[i]}x${names[j]}:${depth}px`);
    }
    return out;
}

/** What of the HUD lies under the touch pad's stick or buttons. */
function underPad({ hud, pad }) {
    const out = [];
    for (const [name, h] of Object.entries(hud)) for (const p of pad) {
        const depth = Math.min(h.r - p.l, p.r - h.l, h.b - p.t, p.b - h.t);
        if (depth > 1) out.push(`${name}<PAD ${p.name}:${Math.round(depth)}px`);
    }
    return pad.length ? out.join(' ') || 'clear of the pad' : '';
}

/** The eight items into the eight quick slots, each through the bar's own "choose an item". */
async function fillSlots(page) {
    await page.evaluate(items => items.forEach(([id, n]) => window.__pmdTestApi.grantRunItems(id, n)), ITEMS);
    for (let slot = 0; slot < ITEMS.length; slot++) {
        // The DOM's own click: a phone's buttons stand over the bar, and one layout keeps the slots behind a button.
        await page.evaluate(n => document.querySelector(`[data-strip-cell="${n}"]`).click(), slot + 1);
        const item = page.locator('.ground-menu li', { hasText: NAMES[slot] }).first();
        await item.waitFor({ timeout: 5_000 });
        await item.evaluate(el => (el.querySelector('button') ?? el).click());
        await page.waitForFunction(() => !document.querySelector('.ground-menu'), undefined, { timeout: 2_000 }).catch(() => page.keyboard.press('Escape'));
    }
}

/** The same on a phone, whose layout may draw no cells: the slots go to the save, which the next floor reads. */
async function storeSlots(page) {
    await page.setViewportSize({ width: 1280, height: 720 });
    await settled(page);
    await fillSlots(page);
    await page.setViewportSize({ width: 393, height: 873 });
    await settled(page);
}

/** One standard pad, pressed by index. */
const FAKE_PAD = () => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
    let stamp = 0;
    const pad = () => ({ id: 'Probe pad (STANDARD GAMEPAD Vendor: 045e Product: 02ea)', index: 0, connected: true, mapping: 'standard', timestamp: ++stamp, axes: [0, 0, 0, 0], buttons: buttons.map(b => ({ ...b })), vibrationActuator: null, hapticActuators: [] });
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

/** What the keyboard, the pad, the mouse or a finger reaches in the bar and the log. */
async function walk(page) {
    const frames = n => page.evaluate(async count => {
        for (let i = 0; i < count; i++) await new Promise(r => requestAnimationFrame(() => r(null)));
    }, n);
    const at = () => page.evaluate(() => {
        const el = document.activeElement;
        const style = getComputedStyle(el);
        const ring = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
        const group = el.closest('[data-hud-group]')?.getAttribute('data-hud-group') ?? 'game';
        return { group, name: el.getAttribute('aria-label') || el.textContent.trim().slice(0, 40), ring };
    });
    const open = () => page.evaluate(() => {
        const strip = document.querySelector('app-dungeon-quick-items .strip');
        return { strip: strip ? getComputedStyle(strip).display !== 'none' : false, menu: Boolean(document.querySelector('.ground-menu')) };
    });
    const pad = async i => {
        await page.evaluate(n => window.__probePad.press(n, true), i);
        // One frame: a longer hold on a slow box is the pad's auto-repeat.
        await frames(1);
        await page.evaluate(n => window.__probePad.press(n, false), i);
        await frames(3);
    };
    const tour = async (how, next, step) => {
        for (let hop = 0; hop < 9; hop++) {
            await next();
            const first = await at();
            if (first.group === 'game') break;
            const names = [`${first.name}${first.ring ? '' : ' (NO RING)'}`];
            for (let i = 0; i < 12 && ['moves', 'items', 'system'].includes(first.group); i++) {
                await step();
                const now = await at();
                if (now.name === first.name || now.group !== first.group) break;
                names.push(`${now.name}${now.ring ? '' : ' (NO RING)'}`);
            }
            console.log(`${how} ${first.group}: ${names.join(' | ')}`);
        }
    };
    if (PHONE && LAYOUT.startsWith('d')) {
        const row = () => page.evaluate(() => {
            const el = document.querySelector('app-dungeon-quick-items');
            return { at: Math.round(el.scrollLeft), of: el.scrollWidth - el.clientWidth };
        });
        const turn = () => page.evaluate(() => { const s = window.__pmdTestApi.dungeonState(); return { turn: s.turnNumber ?? s.turn, pp: document.querySelector('app-dungeon-move-cards .pp')?.textContent.trim() }; });
        const inView = () => page.evaluate(() => {
            const r = document.activeElement.getBoundingClientRect();
            const v = document.querySelector('app-dungeon-quick-items').getBoundingClientRect();
            return r.left >= v.left - 1 && r.right <= v.right + 1;
        });
        const slot = await page.locator('app-dungeon-quick-items .slot').nth(1).boundingBox();
        console.log('row before a swipe:', JSON.stringify(await row()));
        const cdp = await page.context().newCDPSession(page);
        const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: slot.y + slot.height / 2 }] });
        await touch('touchStart', slot.x + slot.width / 2);
        for (let i = 1; i <= 10; i++) {
            await touch('touchMove', slot.x + slot.width / 2 - 8 * i);
            await frames(1);
        }
        await touch('touchEnd');
        await frames(12);
        console.log('row after a swipe that began on a slot:', JSON.stringify(await row()), JSON.stringify(await open()));
        await page.evaluate(() => { document.querySelector('app-dungeon-quick-items').scrollLeft = 0; });
        for (let hop = 0; hop < 9 && (await at()).group !== 'items'; hop++) await page.keyboard.press('F6');
        const names = [];
        for (let i = 0; i < 7; i++) {
            await page.keyboard.press('ArrowRight');
            await frames(4);
        }
        names.push((await at()).name, await inView());
        await page.keyboard.press('F6');
        await page.keyboard.press('End');
        await frames(4);
        names.push((await at()).name, await inView());
        console.log('keys along the row, last slot then the end:', JSON.stringify(names), JSON.stringify(await row()));
        await page.keyboard.press('Escape');
        await frames(4);
        const before = await turn();
        await page.locator('app-dungeon-move-cards .card').first().tap();
        await page.waitForFunction(pp => document.querySelector('app-dungeon-move-cards .pp')?.textContent.trim() !== pp, before.pp, { timeout: 8000 }).catch(() => 0);
        console.log('finger on move 1:', JSON.stringify(before), '->', JSON.stringify(await turn()));
        return;
    }
    if (PHONE) {
        for (const name of ['.sys.quick', '.sys.bag', '.sys.menu', '.strip .slot']) {
            const target = page.locator(`app-dungeon-quick-items ${name}`).first();
            if (!(await target.isVisible().catch(() => false))) { console.log(`finger ${name}: not drawn`); continue; }
            await target.tap();
            await frames(6);
            console.log(`finger ${name}:`, JSON.stringify(await open()));
            for (let i = 0; i < 3 && (await open()).menu; i++) {
                await page.keyboard.press('Escape');
                await frames(6);
            }
            await frames(6);
        }
        return;
    }
    await tour('keys', () => page.keyboard.press('F6'), () => page.keyboard.press('ArrowRight'));
    // Out of focus mode first, or the pad's first press only leaves it.
    if ((await at()).group !== 'game') await page.keyboard.press('Escape');
    await frames(4);
    await page.evaluate(() => window.__probePad.connect());
    await frames(4);
    await tour('pad', () => pad(11), () => pad(15));
    if (LAYOUT.startsWith('d')) {
        const strip = () => page.evaluate(() => ({ open: document.querySelector('.sys.quick').getAttribute('aria-expanded'), kept: JSON.parse(localStorage.getItem('pmd:ui-settings') || '{}').dungeonHud?.quickItems ?? 'never folded' }));
        const chat = () => page.evaluate(() => {
            const panel = document.querySelector('.chat-panel');
            const r = panel.getBoundingClientRect();
            return { size: `${Math.round(r.width)}x${Math.round(r.height)}`, folded: panel.classList.contains('log-folded'), typing: document.activeElement?.className.includes('talk-input') ?? false, newest: panel.querySelector('.chat-log > :last-child')?.textContent.trim().slice(0, 40) };
        });
        console.log('slots at the start:', JSON.stringify(await strip()));
        await page.locator('.sys.quick').click();
        await settled(page);
        console.log('slots, button pressed:', JSON.stringify(await strip()));
        await page.locator('.sys.quick').click();
        await settled(page);
        console.log('slots, pressed again:', JSON.stringify(await strip()));
        console.log('log at rest:', JSON.stringify(await chat()));
        await page.keyboard.press('Enter');
        await settled(page);
        console.log('log, Enter:', JSON.stringify(await chat()), wrong((await read(page)).hud, page.viewportSize().width, page.viewportSize().height).join(' ') || 'fits');
        await page.keyboard.type('hello');
        await page.keyboard.press('Enter');
        await settled(page);
        console.log('log, a line sent:', JSON.stringify(await chat()));
        await page.keyboard.press('Enter');
        await settled(page);
        await page.keyboard.press('Escape');
        await settled(page);
        console.log('log, Enter then Escape:', JSON.stringify(await chat()), JSON.stringify(await open()));
        await page.evaluate(() => window.__probePad.connect());
        await pad(5);
        await settled(page);
        console.log('log, the pad\'s RB:', JSON.stringify(await chat()), await page.locator('.quick-menu').count() ? 'Quick Chat is open' : 'no Quick Chat');
        for (let i = 0; i < 3 && !(await chat()).folded; i++) {
            await page.keyboard.press('Escape');
            await settled(page);
        }
        await page.locator('.compact-chat').click();
        await settled(page);
        console.log('log, its chat button:', JSON.stringify(await chat()));
        await page.locator('.quick-btn').click();
        await settled(page);
        console.log('Quick Chat:', await page.evaluate(() => [...document.querySelectorAll('.quick-menu .lib-game-menu-item')].slice(0, 6).map(el => el.textContent.trim()).join(' | ')));
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Enter');
        await settled(page);
        console.log('log, a Quick Chat line sent:', JSON.stringify(await chat()));
        await page.keyboard.press('l');
        await settled(page);
        console.log('log, L:', JSON.stringify(await chat()));
        await page.keyboard.press('l');
        await settled(page);
        console.log('log, L again:', JSON.stringify(await chat()));
    } else if (await page.locator('.sys.quick').count()) {
        const to = async next => { for (let i = 0; i < 9 && (await at()).group !== 'system'; i++) await next(); };
        await to(() => page.keyboard.press('F6'));
        await page.keyboard.press('Enter');
        console.log('keys, button opened:', JSON.stringify(await open()), JSON.stringify(await at()));
        await page.keyboard.press('ArrowDown');
        console.log('keys, down a row:', JSON.stringify(await at()));
        await page.keyboard.press('Escape');
        console.log('keys, Escape:', JSON.stringify(await open()), JSON.stringify(await at()));
        await page.keyboard.press('Escape');
        await to(() => pad(11));
        await pad(0);
        console.log('pad, button opened:', JSON.stringify(await open()), JSON.stringify(await at()));
        await pad(1);
        console.log('pad, B:', JSON.stringify(await open()), JSON.stringify(await at()));
        await page.locator('.sys.quick').click();
        console.log('mouse, button opened:', JSON.stringify(await open()), JSON.stringify(await at()));
        if (process.env.PMD_PROBE_SHOT) await page.screenshot({ path: path.join(OUT, `${LAYOUT}-walk-slots.jpg`), type: 'jpeg', quality: 86 });
    }
    await page.locator('app-dungeon-quick-items .slot').first().click();
    await frames(6);
    console.log('mouse, slot 1:', JSON.stringify(await open()));
    for (let i = 0; i < 3 && (await open()).menu; i++) {
        await page.keyboard.press('Escape');
        await frames(6);
    }
    console.log('menu shut:', JSON.stringify(await open()));
    const log = () => page.evaluate(() => { const r = document.querySelector('.chat-panel').getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)}`; });
    const seen = [await log()];
    await page.keyboard.press('l');
    await settled(page);
    seen.push(await log());
    const { hud } = await read(page);
    const { width, height } = page.viewportSize();
    console.log('log, L key:', seen.join(' -> '), wrong(hud, width, height).join(' ') || 'fits');
    if (process.env.PMD_PROBE_SHOT) await page.screenshot({ path: path.join(OUT, `${LAYOUT}-walk-log.jpg`), type: 'jpeg', quality: 86 });
    const grip = page.locator('.chat-resize');
    if (await grip.isVisible()) {
        const box = await grip.boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x + 120, box.y - 20, { steps: 5 });
        await page.mouse.up();
        await page.mouse.move(960, 300);
        await settled(page);
        console.log('log, widened by its grip:', await log(), wrong((await read(page)).hud, width, height).join(' ') || 'fits');
    }
}

async function floor(browser) {
    const context = await browser.newContext({ baseURL: BASE, ...(PHONE ? { viewport: { width: 393, height: 873 }, deviceScaleFactor: 2.75, isMobile: true, hasTouch: true } : { viewport: { width: 1920, height: 1080 }, ...(TABLET ? { isMobile: true, hasTouch: true } : {}) }) });
    const on = [TOGGLES[LAYOUT], ...(process.env.PMD_PROBE_ALSO || '').split(' ')].filter(Boolean);
    if (on.length) await context.addInitScript(ids => localStorage.setItem('pmd.devTools.toggles.v1', JSON.stringify(Object.fromEntries(ids.map(id => [id, true])))), on);
    if (MODE === 'walk') await context.addInitScript(FAKE_PAD);
    const page = await context.newPage();
    page.on('pageerror', error => console.warn('[pageerror]', error.message));
    if (process.env.PMD_PROBE_LANG) {
        const pack = lang => JSON.parse(fs.readFileSync(path.join(__dirname, `../public/i18n/${lang}.json`), 'utf8'));
        const [en, other] = [pack('en'), pack(process.env.PMD_PROBE_LANG)];
        const { chat, party, dungeon } = other.story;
        await page.route('**/i18n/en.json*', route => route.fulfill({ json: { ...en, dungeon: other.dungeon, story: { ...en.story, chat, party, dungeon } } }));
    }
    await bootToHub(page, { beats: BEATS, ...(on.length ? { params: { dev: '' } } : {}) });
    await page.evaluate(async ({ moves, full }) => {
        const api = window.__pmdTestApi;
        await api.recruitPartner('Snorunt');
        const leader = await api.saveLeader();
        await api.updateRosterEntry(leader.id, { moves });
        const job = { kind: 'daily', difficulty: 2, reward: { money: 100, rp: 1 }, dungeonId: 'frosty-forest' };
        await api.acceptMission({ ...job, id: 'probe-find', type: 'find-item', client: 'Snover', targetFloor: 3, target: 'oran_berry' });
        await api.acceptMission({ ...job, id: 'probe-rescue', type: 'rescue', client: 'Caterpie', target: 'Caterpie', targetFloor: 2 });
        if (!full) return;
        await api.acceptMission({ ...job, id: 'probe-rescue-2', type: 'rescue', client: 'Swinub', target: 'Swinub', targetFloor: 4 });
        await api.acceptMission({ ...job, id: 'probe-find-2', type: 'find-item', client: 'Teddiursa', targetFloor: 5, target: 'pecha_berry' });
    }, { moves: MOVES, full: FULL });
    await enterDungeon(page, 'frosty-forest', { seed: 3114 });
    await page.locator('app-dungeon-status-panel').first().waitFor({ state: 'visible', timeout: 30_000 });
    await page.evaluate(peers => {
        const api = window.__pmdTestApi;
        api.clearEnemies([]);
        const p = api.dungeonState().player;
        peers.forEach(([name, species, hp, maxHp], i) => api.stagePeer({
            name, species, hp, maxHp, floor: 1, rankTier: 2 + i, location: 'dungeon', level: 9 + i, x: (p.position.x + 2 + i) * 24, y: p.position.y * 24,
        }));
    }, PEERS.slice(0, FULL ? 6 : 2));
    if (!process.env.PMD_PROBE_EMPTY) await (PHONE ? storeSlots(page) : fillSlots(page));
    for (let i = 0; i < Number(process.env.PMD_PROBE_TURNS || 1); i++) {
        await takeTurn(page, () => page.keyboard.press(i % 2 ? '2' : 'Space')).catch(e => console.warn('[turn]', e.message));
    }
    // Off every control, so no tooltip is in the pictures; by touch, so a phone draws its buttons.
    if (PHONE || TABLET) await page.touchscreen.tap(PHONE ? 200 : 700, PHONE ? 100 : 400);
    else await page.mouse.move(960, 520);
    // The turn over and the leader's sprite drawn before the first picture.
    await page.evaluate(async () => {
        for (let i = 0; i < 40; i++) await new Promise(r => requestAnimationFrame(() => r(null)));
    });
    return page;
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ args: ['--mute-audio', '--disable-dev-shm-usage'] });
    try {
        const page = await floor(browser);
        const say = async (label, width, height, open) => {
            await settled(page);
            if (open === '+log') {
                await page.keyboard.press('l');
                await settled(page);
            } else if (open) {
                await page.evaluate(() => {
                    for (const fold of document.querySelectorAll('.side-collapse[aria-expanded="false"], .tracker .fold[aria-expanded="false"], .chat-panel .log-fold[aria-expanded="false"]')) fold.click();
                });
                await settled(page);
            }
            const at = await read(page);
            const { hud } = at;
            const off = hud.pill ? Math.round((hud.pill.l + hud.pill.r) / 2 - width / 2) : '-';
            console.log([
                label.padEnd(22), `box=${at.box.join('x')}`.padEnd(14), `room=${at.room}`.padEnd(10),
                (at.layout || (at.phone ? 'phone' : at.shape)).padEnd(8), at.tight ? 'tight' : '     ', `slots=${at.slots}`, `least=${at.smallest}px`.padEnd(11),
                `log=${hud.log ? hud.log.r - hud.log.l : 0}`.padEnd(8), `pill=${off > 0 ? '+' : ''}${off}`.padEnd(9), at.vitals.padEnd(11),
                wrong(hud, width, height).join(' ') || 'fits', hud.bar && hud.bar.b > at.foot + 1 ? `bar>PICTURE:${Math.round(hud.bar.b - at.foot)}px` : '', at.outside ? `outside=${at.outside}` : '', underPad(at), at.cut.length ? `cut=${at.cut}` : '',
            ].join(' '));
        };
        for (const item of LIST.replace(/^\w+:/, '').split(' ').map(s => s.replace(/^\w+:/, ''))) {
            const [, w, h, at, open] = /^(\d+)x(\d+)(?:@([\d.]+))?(\+open|\+log)?$/.exec(item);
            if (MODE === 'measure') {
                const zoom = Number(at || 100) / 100;
                const [width, height] = [Math.round(w / zoom), Math.round(h / zoom)];
                await page.setViewportSize({ width, height });
                for (const pref of PREFS) {
                    await page.evaluate(p => window.__pmdTestApi.uiScale(p), pref);
                    await say(`${w}x${h} z${zoom * 100}% ${pref}x`, width, height, open);
                }
            } else {
                await page.setViewportSize({ width: Number(w), height: Number(h) });
                await page.evaluate(p => window.__pmdTestApi.uiScale(p), Number(at || 1));
                await say(`${LAYOUT} ${item}`, Number(w), Number(h), open);
                if (MODE === 'walk') {
                    await walk(page);
                    continue;
                }
                const name = `${process.env.PMD_PROBE_NAME || LAYOUT}-${FULL ? 'full-' : ''}${w}x${h}-${at || 1}x${open ? open.replace('+', '-') : ''}.jpg`;
                await page.screenshot({ path: path.join(OUT, name), type: 'jpeg', quality: 86 });
            }
        }
    } finally {
        await browser.close();
    }
})().catch(error => {
    console.error(error);
    process.exit(1);
});
