/**
 * The dungeon's party panel (top left) in a party of 8 (doc 69 §3 [A]): the
 * leader and seven staged teammates, open and folded, at normal and largest
 * text, on a desktop, a small window and a phone both ways up.
 *
 *   pnpm run e2e:build
 *   node scripts/capture-party-panel.cjs <build>/browser <out dir> <prefix> [size,...]
 *
 * It serves the build itself (the e2e server, the assets proxied from the
 * CDN), so a build of `main` and one of a branch can be captured side by
 * side. Files are `<prefix>-<size>-<open|folded>-text-<1x|2x>.jpg`.
 * `PEERS=3` stages a smaller party, `PARTNERS=1` one of the player's
 * own Pokémon at level 100 instead (a full card), `LOOK_ONLY=1` skips the reaching below.
 *
 * Beside each picture it prints which teammates are whole on screen, then
 * brings every one of them into view by the wheel or a finger, by the arrow
 * keys and by an emulated pad. FAULTS (and exit 1): a teammate one of those
 * cannot reach; the leader's card, the state line or the fold button off
 * the screen at any point; a scrolling list with no bar drawn; the panel
 * over the log, the bar or a touch control.
 *
 * The teammates are staged before the floor is entered, so the floor syncs
 * and the panel carries what a co-op floor's does: the two-line round, the
 * clock's line, and the Status and Co-op buttons.
 */
const fs = require('node:fs');
const path = require('node:path');
const { recordsDir } = require('./lib/records-dir.cjs');
const { chromium } = require('playwright');
const { bootToHub, enterDungeon } = require('@singularity/pmd-capture/automation');

const ROOT = path.resolve(process.argv[2] || 'dist/apps/pmd-online-e2e/browser');
const OUT = process.argv[3] || recordsDir('review', 'party-of-8');
const PREFIX = process.argv[4] || 'after';
const SIZES = [
    { width: 1920, height: 1080 },
    { width: 1280, height: 720 },
    { width: 844, height: 390, touch: true },
    { width: 390, height: 844, touch: true },
];
const ONLY = process.argv[5]?.split(',');
const BEATS = ['square.pond', 'act1.awakening', 'act1.tutorial', 'square.chat-intro'];
const DUNGEON = 'tiny-woods';
/** Long and short names, every step of HP, one fainted, conditions on three. */
const PEERS = [
    { name: 'Mika', species: 'Eevee', hp: 31, maxHp: 44, level: 14, rankTier: 3 },
    { name: 'Jo', species: 'Squirtle', hp: 9, maxHp: 40, level: 12, rankTier: 5, st: 'poison' },
    { name: 'Robin', species: 'Pikachu', hp: 38, maxHp: 38, level: 15, rankTier: 2 },
    { name: 'Alexandria', species: 'Bulbasaur', hp: 20, maxHp: 41, level: 13, rankTier: 1, st: 'burn,confusion' },
    { name: 'Sam', species: 'Charmander', hp: 36, maxHp: 39, level: 16, rankTier: 4 },
    { name: 'Marguerite', species: 'Totodile', hp: 0, maxHp: 43, level: 12, rankTier: 2 },
    { name: 'Lee', species: 'Chikorita', hp: 40, maxHp: 42, level: 14, rankTier: 1, st: 'sleep' },
].slice(0, Number(process.env.PEERS || 7));

const PIN_DECK = () => {
    if (localStorage.getItem('pmd:ui-settings')) return;
    localStorage.setItem('pmd:ui-settings', JSON.stringify({ v: 1, onScreenControls: 'always' }));
};
/** A standard pad the page can poll, with nothing pressed. */
const FAKE_PAD = () => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
    const pad = { id: 'capture pad', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons, timestamp: 0 };
    window.__capturePad = { on: false, set: (i, down) => { buttons[i] = { pressed: down, touched: down, value: down ? 1 : 0 }; pad.timestamp = performance.now(); } };
    navigator.getGamepads = () => (window.__capturePad.on ? [pad, null, null, null] : [null, null, null, null]);
};

const short = label => label.replace(/^Open (.*)'s menu$/, '$1');

const frames = (page, n = 4) =>
    page.evaluate(async count => {
        for (let i = 0; i < count; i++) await new Promise(r => requestAnimationFrame(() => r(null)));
    }, n);

/** Every teammate's row and the pieces that must hold still, with what covers them. */
const read = page => page.evaluate(() => {
    const q = sel => document.querySelector(`app-dungeon-hud-overlay ${sel}`);
    const shown = el => !!el && el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    const rect = el => { const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
    /** The part of `el` its clipping ancestors and the screen leave, of its height. */
    const seen = el => {
        const box = rect(el);
        let { t, b } = box;
        for (let at = el.parentElement; at; at = at.parentElement) {
            if (getComputedStyle(at).overflowY === 'visible') continue;
            const clip = at.getBoundingClientRect();
            t = Math.max(t, clip.top);
            b = Math.min(b, clip.bottom);
        }
        return box.h ? Math.max(0, Math.min(b, innerHeight) - Math.max(t, 0)) / box.h : 0;
    };
    const members = Array.from(document.querySelectorAll('#dhud-team-cards > *'), el => {
        const box = rect(el);
        const top = document.elementFromPoint((box.l + box.r) / 2, (box.t + box.b) / 2);
        const share = seen(el);
        return { name: el.querySelector('.member-hit').getAttribute('aria-label'), share, hit: share > 0.98 && el.contains(top), h: Math.round(box.h) };
    });
    const faults = [];
    const still = { 'the leader': q('.leader-block'), 'the state line': q('.turn-banner'), 'the fold button': q('.side-collapse') };
    for (const [name, el] of Object.entries(still)) if (!el || seen(el) < 0.98) faults.push(`${name} is ${el ? Math.round(seen(el) * 100) : 0}% on screen`);
    const panel = q('.side-wrap');
    const own = [q('.side-panel'), q('.side-collapse')].filter(Boolean).map(rect);
    const p = rect(panel);
    const others = [
        ...document.querySelectorAll('app-touch-controls button, app-touch-controls .stick-base:not(.planted), .chat-panel, .chat-icon, app-dungeon-hud-overlay .bottom-bar, app-dungeon-vitals .vitals, app-dungeon-floor-pill, app-dungeon-minimap canvas, app-dungeon-hud-toolbar button'),
    ].filter(shown);
    for (const el of others) {
        const o = rect(el);
        if (o.w && own.some(m => Math.min(m.r, o.r) - Math.max(m.l, o.l) > 1 && Math.min(m.b, o.b) - Math.max(m.t, o.t) > 1)) faults.push(`the panel is over ${el.className || el.tagName}`);
    }
    if (p.b > innerHeight + 1 || p.r > innerWidth + 1) faults.push('the panel leaves the screen');
    const list = Array.from(document.querySelectorAll('app-dungeon-hud-overlay .side-panel, app-dungeon-hud-overlay .side-panel *'))
        .find(el => /auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 1);
    if (list && !document.querySelector('app-dungeon-hud-overlay .side-panel .pmd-scrollbar') && list.offsetWidth - list.clientWidth < 4) faults.push('the list scrolls with no bar drawn');
    const small = document.querySelector('#dhud-team-cards .small') !== null;
    return { members, faults, scrolls: list ? `${list.className.split(' ')[0]} ${list.clientHeight} of ${list.scrollHeight}` : 'no', small, panel: `${Math.round(p.w)}x${Math.round(p.h)}` };
});

const LIST = '#dhud-team-cards';

/** Each way of reaching the teammates; every one must bring all of them whole into view. */
async function reach(page, touch, note) {
    const everyone = (await read(page)).members.map(m => m.name);
    const run = async (how, steps, step) => {
        const met = new Set();
        const look = async () => {
            await frames(page, 3);
            const now = await read(page);
            now.members.filter(m => m.hit).forEach(m => met.add(m.name));
            now.faults.forEach(f => note(`${how}: ${f}`));
        };
        await look();
        for (let i = 0; i < steps && met.size < everyone.length; i++) {
            await step(i);
            await look();
        }
        const missed = everyone.filter(name => !met.has(name));
        if (missed.length) note(`${how} never reaches ${missed.length}: ${missed.map(short).join(', ')}`);
    };
    /** The middle of what scrolls the teammates, as much of it as is on screen. */
    const middle = () => page.evaluate(sel => {
        let box = null;
        for (let at = document.querySelector(sel).parentElement; at; at = at.parentElement) {
            if (getComputedStyle(at).overflowY === 'visible') continue;
            const c = at.getBoundingClientRect();
            if (!box) {
                if (at.scrollHeight > at.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(at).overflowY)) box = { l: c.left, r: c.right, t: c.top, b: c.bottom };
                continue;
            }
            box.t = Math.max(box.t, c.top);
            box.b = Math.min(box.b, c.bottom);
        }
        return box && { x: (box.l + box.r) / 2, y: (box.t + box.b) / 2, h: box.b - box.t };
    }, LIST);
    const rewind = () => page.evaluate(sel => { for (let at = document.querySelector(sel); at; at = at.parentElement) at.scrollTop = 0; }, LIST);
    if (touch) {
        const cdp = await page.context().newCDPSession(page);
        // Down the list and back up: a card can stand whole in a gap of a few px.
        await run('a finger', 100, async i => {
            const at = await middle();
            if (!at) return;
            // The browser keeps the first 15px or so to tell a drag from a tap.
            const pull = (16 + at.h * 0.2) * (i < 50 ? 1 : -1);
            const point = y => ({ touchPoints: [{ x: at.x, y }] });
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', ...point(at.y + pull / 2) });
            for (let n = 1; n <= 5; n++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', ...point(at.y + pull / 2 - (pull * n) / 5) });
            // Held still before it lifts: a drag, not a fling past a whole card.
            for (let n = 0; n < 3; n++) {
                await page.waitForTimeout(40); // COMMAND: hold the finger there.
                await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', ...point(at.y - pull / 2) });
            }
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        });
        await cdp.detach();
    } else {
        await run('the wheel', 80, async i => {
            const at = await middle();
            if (!at) return;
            await page.mouse.move(at.x, at.y);
            await page.mouse.wheel(0, Math.max(12, at.h * 0.15) * (i < 40 ? 1 : -1));
        });
        await page.mouse.move(page.viewportSize().width / 2, page.viewportSize().height / 2);
    }
    /** HUD focus mode on the party panel: its key (or R3) until focus is in it. */
    const enter = async press => {
        await rewind();
        for (let i = 0; i < 9; i++) {
            await press();
            await frames(page, 4);
            if (await page.evaluate(() => !!document.activeElement?.closest('[data-hud-group="party"]'))) return true;
        }
        return false;
    };
    const focused = async (how, press, step) => {
        if (!(await enter(press))) return note(`${how}: focus never lands on the party panel`);
        const met = new Set();
        for (let i = 0; i < 24 && met.size < everyone.length; i++) {
            await step();
            await frames(page, 4);
            const name = await page.evaluate(() => document.activeElement?.matches('.member-hit') ? document.activeElement.getAttribute('aria-label') : null);
            const now = await read(page);
            now.faults.forEach(f => note(`${how}: ${f}`));
            const card = now.members.find(m => m.name === name);
            if (card && card.share > 0.98) met.add(name);
        }
        const missed = everyone.filter(name => !met.has(name));
        if (missed.length) note(`${how} never brings ${missed.length} whole into view: ${missed.map(short).join(', ')}`);
        await page.keyboard.press('Escape');
        await frames(page, 3);
    };
    await focused('the arrow keys', () => page.keyboard.press('F6'), () => page.keyboard.press('ArrowDown'));
    /** One press, let go the moment focus moves: held on, the d-pad repeats. */
    const pad = async button => {
        await page.evaluate(async i => {
            const was = document.activeElement;
            window.__capturePad.set(i, true);
            for (let n = 0; n < 8 && document.activeElement === was; n++) await new Promise(r => requestAnimationFrame(() => r(null)));
            window.__capturePad.set(i, false);
        }, button);
        await frames(page, 3);
    };
    await page.evaluate(() => { window.__capturePad.on = true; window.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: navigator.getGamepads()[0] })); });
    await frames(page, 4);
    await focused('the pad', () => pad(11), () => pad(13));
    await page.evaluate(() => { window.__capturePad.on = false; window.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: null })); });
    await rewind();
}

async function main() {
    fs.mkdirSync(OUT, { recursive: true });
    const { createE2eServer } = await import('./e2e-serve.mjs');
    const { CDN_ORIGIN } = await import('./lib/asset-proxy.mjs');
    const port = Number(process.env.PORT || 4300 + (process.pid % 500));
    const server = createE2eServer({ root: ROOT, port, assetUpstream: CDN_ORIGIN });
    await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
    const browser = await chromium.launch();
    const summary = [];

    const shootAll = async ({ width, height, touch }) => {
        const context = await browser.newContext({
            baseURL: `http://localhost:${port}`, viewport: { width, height }, ...(touch ? { isMobile: true, hasTouch: true } : {}),
        });
        if (touch) await context.addInitScript(PIN_DECK);
        await context.addInitScript(FAKE_PAD);
        const page = await context.newPage();
        page.on('pageerror', error => console.warn('[pageerror]', error.message));
        await bootToHub(page, { beats: BEATS });
        page.setDefaultTimeout(15_000);
        const stage = () => page.evaluate(([peers, dungeonId]) => {
            const at = window.__pmdTestApi.dungeonState?.()?.player?.position ?? { x: 5, y: 5 };
            peers.forEach((peer, i) => window.__pmdTestApi.stagePeer({
                ...peer, peerId: `~staged-${i}`, location: 'dungeon', floor: 1, dungeonId, x: (at.x - 1 - (i % 3)) * 24, y: (at.y + Math.floor(i / 3)) * 24,
            }));
        }, [PEERS, DUNGEON]);
        if (process.env.PARTNERS) await page.evaluate(async () => {
            const api = window.__pmdTestApi;
            await api.recruitPartner('Snorunt');
            for (const entry of await api.getRoster()) await api.updateRosterEntry(entry.id, { level: entry.partySlot === 0 ? 25 : 100 });
        });
        else await stage();
        await enterDungeon(page, DUNGEON, { seed: 3114 });
        await page.locator('app-dungeon-hud-overlay .leader-block').waitFor({ state: 'attached', timeout: 30_000 });
        if (!process.env.PARTNERS) await stage();
        await page.waitForTimeout(3500); // COMMAND: the floor card's fade, sprites and portraits arriving.
        const put = async (text, fold) => {
            if (!touch) await page.mouse.move(width / 2, height / 2);
            await page.evaluate(([t, f]) => {
                window.__pmdTestApi.uiScale(t);
                window.__pmdTestApi.setDungeonHud('partyCards', f === 'open' ? 'expanded' : 'collapsed');
            }, [text, fold]);
            await page.waitForTimeout(500); // COMMAND: the resize observers, the log's and the camera's ease.
        };
        const states = [1, 2].flatMap(text => ['open', 'folded'].map(fold => ({ text, fold, name: `${PREFIX}-${width}x${height}-${fold}-text-${text}x` })));
        // Every picture before anything is pressed, so they show one moment of one floor.
        for (const state of states) {
            await put(state.text, state.fold);
            state.rest = await read(page);
            await page.screenshot({ path: path.join(OUT, `${state.name}.jpg`), type: 'jpeg', quality: 82 });
        }
        for (const { text, fold, name, rest } of states) {
            /** Each fault once, with the ways of moving it was seen under. */
            const seenAt = new Map(rest.faults.map(fault => [fault, new Set(['at rest'])]));
            const faults = {
                add: fault => {
                    const [, how, what] = /^(a finger|the wheel|the arrow keys|the pad):? (.*)$/.exec(fault);
                    const key = what.replace(/ is (\d+)% on screen/, ' is cut');
                    seenAt.set(key, (seenAt.get(key) ?? new Set()).add(how));
                },
            };
            if (!process.env.LOOK_ONLY) {
                await put(text, fold);
                await reach(page, touch, fault => faults.add(fault));
            }
            const hidden = rest.members.filter(m => !m.hit).map(m => `${short(m.name)} ${Math.round(m.share * 100)}%`);
            summary.push({ name, faults: seenAt.size });
            console.log(`${name}: ${rest.members.length - hidden.length} of ${rest.members.length} whole at rest${rest.small ? ' (small cards)' : ''}, panel ${rest.panel}, scrolls ${rest.scrolls}, card ${rest.members[0].h}px${hidden.length ? `\n    not whole: ${hidden.join(', ')}` : ''}${seenAt.size ? `\n    FAULTS ${[...seenAt].map(([what, how]) => `${what} (${[...how].join(', ')})`).join('\n           ')}` : ''}`);
        }
        await context.close();
    };

    try {
        const queue = SIZES.filter(s => !ONLY || ONLY.includes(`${s.width}x${s.height}`));
        const failures = [];
        // One renderer a size, about 0.7 GB each.
        await Promise.all(SIZES.map(async () => {
            for (let size = queue.shift(); size; size = queue.shift()) await shootAll(size).catch(error => failures.push(error));
        }));
        failures.forEach(failure => console.error(failure));
        const bad = summary.filter(s => s.faults);
        console.log(bad.length ? `${bad.length} of ${summary.length} with faults` : `${summary.length} clear`);
        if (failures.length || bad.length) process.exitCode = 1;
    } finally {
        await browser.close();
        server.close();
    }
}

main().then(() => process.exit(), error => {
    console.error(error);
    process.exit(1);
});
