/**
 * The dungeon's bottom bar on small screens (`HudBarShape`): what shape it takes
 * at which window and HUD size, what is in sight, what overlaps, and pictures
 * on one pinned floor with one party.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &     # on 4201
 *   node scripts/capture-hud-small-screens.cjs <url> <out dir> measure "1366x768 1280x720@125"
 *   node scripts/capture-hud-small-screens.cjs <url> <out dir> shots "1366x768@1.25 760x600@2+items"
 *
 * `measure` takes windows, each with an optional browser zoom in percent
 * (a zoomed window lays out in its size over the zoom), and reads every HUD
 * size. `shots` takes `<window>@<HUD size>[+items|+log|+open]`: `+items` opens
 * the panel of quick slots, `+log` the log, `+open` every panel.
 * `walk` takes one `<window>@<HUD size>` and prints what the keyboard, a pad,
 * the mouse and (`PMD_PROBE_PHONE=1`) a finger reach in it.
 * `resize` takes a window and drags its width over the edge between the slim
 * row and the cards, there and back.
 * `PMD_PROBE_FULL=1` stages four requests and a party of eight.
 * `PMD_PROBE_PHONE=1` is a touch phone (DPR 2.75), `PMD_PROBE_TABLET=1` a
 * touch tablet with the stick and the buttons on screen, `PMD_PROBE_EMPTY=1` leaves
 * the quick slots empty, `PMD_PROBE_TURNS=5` fills the log.
 * `PMD_PROBE_SWITCHES="<id> <id>"` turns developer switches on.
 * On a phone the log is two lines on the picture, and `+log` taps
 * its button in the touch row; what covers the leader's tile or one beside it is
 * printed as `log>LEADER`, and `lines=` counts the whole lines of the open log.
 * `PMD_PROBE_CHANNELS=2` gives chat a second channel (Town beside Team), and
 * `PMD_PROBE_DUNGEON=dark-crater` another floor than Frosty Forest's snow.
 * `PMD_PROBE_LANG=es` draws the HUD's words from that pack.
 * `PMD_PROBE_CHAT=1` says a few chat lines among the turns, and
 * `PMD_PROBE_FILTER=chat` (or `dungeon`) picks it in the open log's channel menu;
 * `PMD_PROBE_MENU=1` leaves that menu open.
 * `PMD_PROBE_HIDE_LOG=1` hides the chat and the log, as Settings does.
 * `PMD_PROBE_NOTCH=1` gives the screen an iPhone's safe area: 47px of notch
 * at the sides and 21px of home bar on its side, 47px and 34px upright.
 * `PMD_PROBE_CSS` is added to the page, to try a rule before it is written.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { bootToHub, enterDungeon, takeTurn } = require('@singularity/pmd-capture/automation');

const [, , BASE = 'http://localhost:4201', OUT = '/tmp/hud-small-screens', MODE = 'measure', LIST = '1366x768 1280x720 1536x864 1920x1080'] = process.argv;
const SWITCHES = (process.env.PMD_PROBE_SWITCHES || '').split(' ').filter(Boolean);
const PREFS = (process.env.PMD_PROBE_PREFS || '0.75 1 1.25 1.5 1.75 2').split(' ').map(Number);
const FULL = Boolean(process.env.PMD_PROBE_FULL);
const PHONE = Boolean(process.env.PMD_PROBE_PHONE);
const TABLET = Boolean(process.env.PMD_PROBE_TABLET);
const BEATS = ['square.pond', 'act1.awakening', 'act1.tutorial', 'square.chat-intro'];
const MOVES = ['Thunderbolt', 'Double-Edge', 'Quick Attack', 'Thunder Wave'];
const ITEMS = [['oran_berry', 3], ['reviver_seed', 1], ['max_elixir', 2], ['sitrus_berry', 1], ['pecha_berry', 2], ['luminous_orb', 1], ['iron_thorn', 12], ['sleep_seed', 1]];
const PEERS = [['Mika', 'Eevee', 31, 44], ['Jo', 'Squirtle', 9, 40], ['Ren', 'Riolu', 38, 38], ['Ada', 'Mudkip', 22, 41], ['Kai', 'Vulpix', 35, 36], ['Lin', 'Skitty', 17, 33]];
const PIECES = {
    party: '.side-wrap', vitals: '.vitals', pill: 'app-dungeon-floor-pill .pill', map: '.minimap-plate',
    requests: '.tracker', toolbar: '.toolbar', moves: 'app-dungeon-move-cards .cards', items: 'app-dungeon-quick-items .strip',
    system: 'app-dungeon-quick-items .system', bar: '.bottom-bar', log: '.chat-panel, .log-strip',
};

/** The layout at rest: the HUD measures itself and lays out again, so wait until four frames agree. */
const settled = page => page.evaluate(async () => {
    const at = () => [...document.querySelectorAll('app-dungeon-hud-overlay *, .chat-panel, .log-strip')].map(el => {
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

/** The leader still on the screen: the camera eases to where the bar and the log leave room. */
const cameraAtRest = page => page.evaluate(async () => {
    const api = window.__pmdTestApi;
    const { x, y } = api.dungeonState().player.position;
    for (let last = '', same = 0, i = 0; same < 20 && i < 600; i++) {
        await new Promise(r => requestAnimationFrame(() => r(null)));
        const at = api.dungeonTileClientPoint(x, y);
        const now = `${Math.round((at?.x ?? 0) * 10)},${Math.round((at?.y ?? 0) * 10)}`;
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
    const has = (selector, name) => document.querySelector(selector)?.classList.contains(name) ?? false;
    const overlay = document.querySelector('app-dungeon-hud-overlay');
    // The slim row's items that show whole, no arrow over them.
    const strip = document.querySelector('app-dungeon-quick-items.row .slots');
    const arrows = [...document.querySelectorAll('app-dungeon-quick-items .edge')].map(el => el.getBoundingClientRect());
    const view = strip?.getBoundingClientRect();
    const inSight = view ? [...strip.querySelectorAll('.slot')].map(el => el.getBoundingClientRect()).filter(r => r.left >= view.left - 1 && r.right <= view.right + 1 && !arrows.some(o => r.left < o.right - 1 && r.right > o.left + 1)).length : 0;
    if (document.querySelector('app-dungeon-quick-items.panel') && hud.items) { hud.panel = hud.items; delete hud.items; }
    const pad = [...document.querySelectorAll('app-touch-controls button, app-touch-controls .stick-base:not(.planted)')].filter(seen).map(el => {
        const r = el.getBoundingClientRect();
        return { name: el.textContent.trim().split(/\s/)[0] || 'stick', l: r.left, t: r.top, r: r.right, b: r.bottom };
    });
    const targets = [...document.querySelectorAll('.bottom-bar button')].filter(el => seen(el) && !el.closest('.slots')).map(el => el.getBoundingClientRect());
    const bar = document.querySelector('.bottom-bar')?.getBoundingClientRect();
    const picture = document.querySelector('#game-container')?.getBoundingClientRect();
    // The leader's tile and those round it, against the log on the picture.
    const api = window.__pmdTestApi;
    const at = api.dungeonState().player.position;
    const leader = api.dungeonTileClientPoint(at.x, at.y);
    const tile = picture && api.dungeonView() ? picture.width / api.dungeonView().across : 0;
    const onPicture = document.querySelector('.log-strip, .over-picture')?.getBoundingClientRect();
    const over = leader && onPicture ? Math.round(leader.y + 1.5 * tile - onPicture.top) : 0;
    const [field, toggle] = ['.over-picture .input-row', '.pill.log.open'].map(name => document.querySelector(name)?.getBoundingClientRect());
    const onField = field && toggle ? Math.round(field.bottom - toggle.top) : 0;
    const log = document.querySelector('.over-picture .chat-log');
    const inLog = log?.getBoundingClientRect();
    const lines = log ? [...log.children].map(el => el.getBoundingClientRect()).filter(r => r.top >= inLog.top - 1 && r.bottom <= inLog.bottom + 1).length : null;
    return {
        hud,
        over,
        onField,
        lines,
        pad,
        foot: picture ? picture.bottom : innerHeight,
        box: [overlay.clientWidth, overlay.clientHeight],
        room: document.querySelector('.bar-slot')?.clientWidth ?? 0,
        phone: has('.hud-frame', 'phone'),
        shape: has('.hud-frame', 'row-bar') ? 'row' : has('.hud-frame', 'low') ? (has('app-dungeon-quick-items', 'panel') ? 'panel' : 'cards') : 'roomy',
        inSight,
        slots: [...document.querySelectorAll('app-dungeon-quick-items .strip .slot')].filter(seen).length,
        vitals: document.querySelector('.hud-frame')?.getAttribute('data-vitals') ?? '',
        smallest: targets.length ? Math.round(Math.min(...targets.map(r => Math.min(r.width, r.height))) * 10) / 10 : 0,
        outside: targets.filter(r => bar && (r.left < bar.left - 1 || r.right > bar.right + 1 || r.top < bar.top - 1 || r.bottom > bar.bottom + 1)).length,
        cut: [...document.querySelectorAll('app-dungeon-move-cards .name')].filter(el => {
            // Of the text itself: scrollWidth is rounded, and half a pixel too much is an ellipsis.
            const range = document.createRange();
            range.selectNodeContents(el);
            return range.getBoundingClientRect().width > el.getBoundingClientRect().width;
        }).map(el => el.textContent),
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

/** The eight items into the bag and the eight quick slots. */
const fillSlots = page => page.evaluate(async items => {
    const api = window.__pmdTestApi;
    for (const [slot, [id, n]] of items.entries()) {
        api.grantRunItems(id, n);
        await api.assignQuickSlot(slot, id);
    }
}, ITEMS);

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
    if ((await read(page)).shape === 'panel') {
        const button = page.locator('.sys.quick');
        const turn = () => page.evaluate(() => { const s = window.__pmdTestApi.dungeonState(); return `turn ${s.turnNumber ?? s.turn}, ${s.player.position.x},${s.player.position.y}`; });
        const look = async label => { await frames(6); console.log(label.padEnd(34), JSON.stringify(await open()), PHONE ? '' : JSON.stringify(await at()), await turn()); };
        const shut = async () => { for (let i = 0; i < 4 && ((await open()).menu || (await open()).strip); i++) { await page.keyboard.press('Escape'); await frames(8); } };
        const beside = async press => { const r = await page.locator('#game-container').boundingBox(); await press(r.x + r.width * 0.3, r.y + r.height * 0.55); };
        if (TABLET) {
            await button.tap();
            await look('finger, button:');
            await beside((x, y) => page.touchscreen.tap(x, y));
            await look('finger, beside the panel:');
            await button.tap();
            await page.locator('app-dungeon-quick-items .slot').first().tap();
            await look('finger, slot 1:');
            await shut();
            await button.tap();
            await frames(4);
            await page.locator('app-touch-controls button', { hasText: /^\s*B/ }).first().tap();
            await look('finger, the pad\'s B:');
            return;
        }
        const steps = async (how, next, press, back, arrow) => {
            for (let i = 0; i < 9 && (await at()).group !== 'system'; i++) await next();
            await press();
            await look(`${how}, button opened:`);
            const seen = [];
            for (const way of ['Right', 'Right', 'Right', 'Down', 'Left', 'Up']) {
                await arrow(way);
                const now = await at();
                seen.push(`${way} ${now.name.split(',')[0]}${now.ring ? '' : ' (NO RING)'}`);
            }
            console.log(`${how}, about the panel:`, seen.join(' | '));
            await back();
            await look(`${how}, shut:`);
            await press();
            await press();
            await look(`${how}, slot 1 pressed:`);
            await shut();
            await look(`${how}, menu backed out of:`);
            for (let i = 0; i < 2 && (await at()).group !== 'game'; i++) { await page.keyboard.press('Escape'); await frames(4); }
        };
        await steps('keys', () => page.keyboard.press('F6'), () => page.keyboard.press('Enter'), () => page.keyboard.press('Escape'), way => page.keyboard.press(`Arrow${way}`));
        await page.evaluate(() => window.__probePad.connect());
        await steps('pad', () => pad(11), () => pad(0), () => pad(1), way => pad({ Up: 12, Down: 13, Left: 14, Right: 15 }[way]));
        await shut();
        await button.click();
        await look('mouse, button:');
        await beside((x, y) => page.mouse.click(x, y));
        await look('mouse, beside the panel:');
        await button.click();
        await page.locator('app-dungeon-quick-items .slot').first().click();
        await look('mouse, slot 1:');
        await shut();
        return;
    }
    if ((await read(page)).shape === 'row') {
        const row = () => page.evaluate(() => {
            const box = document.querySelector('app-dungeon-quick-items .slots');
            const view = box.getBoundingClientRect();
            const arrows = [...document.querySelectorAll('app-dungeon-quick-items .edge')];
            const over = arrows.map(el => el.getBoundingClientRect());
            const clear = el => { const r = el.getBoundingClientRect(); return r.left >= view.left - 1 && r.right <= view.right + 1 && !over.some(o => r.left < o.right - 1 && r.right > o.left + 1); };
            const active = document.activeElement;
            return {
                seen: [...box.querySelectorAll('.slot')].filter(clear).map(el => el.querySelector('.slot-no').textContent).join(''),
                arrows: arrows.map(el => (el.classList.contains('before') ? '<' : '>')).join(''),
                focus: active.closest('app-dungeon-quick-items, app-dungeon-move-cards') ? `${(active.getAttribute('aria-label') || active.textContent.trim()).split(',')[0]}${getComputedStyle(active).outlineStyle === 'none' ? ' NO RING' : ''}${active.matches('.slot') && !clear(active) ? ' COVERED' : ''}` : '-',
            };
        });
        const say = async label => { await frames(5); console.log(label.padEnd(30), Object.values(await row()).join('  '), (await open()).menu ? 'menu open' : ''); };
        const press = async how => {
            await say(`${how}, at the start:`);
            for (const side of ['after', 'after', 'after', 'before', 'before', 'before']) {
                const arrow = page.locator(`app-dungeon-quick-items .edge.${side}`);
                if (!(await arrow.count())) continue;
                await (how === 'finger' ? arrow.tap() : arrow.click());
                await say(`${how}, ${side === 'after' ? 'right' : 'left'} arrow:`);
            }
        };
        await press(PHONE ? 'finger' : 'mouse');
        if (PHONE) {
            const slot = await page.locator('app-dungeon-quick-items .slot').nth(2).boundingBox();
            const cdp = await page.context().newCDPSession(page);
            const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: slot.y + slot.height / 2 }] });
            const x = slot.x + slot.width / 2;
            await touch('touchStart', x);
            for (let i = 1; i <= 10; i++) { await touch('touchMove', x - 6 * i); await frames(1); }
            await touch('touchEnd');
            await frames(20);
            await say('swipe that began on a slot:');
            for (const name of ['.bag', '.menu']) {
                await page.locator(`app-dungeon-quick-items .sys${name}`).tap();
                await say(`finger, ${name}:`);
                for (let i = 0; i < 3 && (await open()).menu; i++) { await page.keyboard.press('Escape'); await frames(6); }
            }
            const pp = () => page.locator('app-dungeon-move-cards .pp').first().textContent();
            const was = await pp();
            await page.locator('app-dungeon-move-cards .card').first().tap();
            await page.waitForFunction(old => document.querySelector('app-dungeon-move-cards .pp')?.textContent !== old, was, { timeout: 8000 }).catch(() => 0);
            console.log('finger, move 1: PP', was.trim(), '->', (await pp()).trim());
            return;
        }
        const box = await page.locator('app-dungeon-quick-items .slots').boundingBox();
        await page.mouse.move(box.x + 10, box.y + 10);
        await page.mouse.wheel(0, 120);
        await say('mouse, wheel down:');
        await page.mouse.wheel(0, -120);
        await frames(30);
        await page.mouse.wheel(0, -120);
        await say('mouse, wheel up:');
        await page.mouse.move(box.x, 40);
        for (let i = 0; i < 9 && (await at()).group !== 'items'; i++) await page.keyboard.press('F6');
        await say('keys, F6 to the items:');
        for (let i = 0; i < 8; i++) { await page.keyboard.press('ArrowRight'); await say('keys, Right:'); }
        await page.keyboard.press('PageDown');
        await say('keys, Page Down:');
        for (let i = 0; i < 4; i++) {
            await page.keyboard.press('Tab');
            await say('keys, Tab:');
            if ((await row()).focus.startsWith('Next')) { await page.keyboard.press('Enter'); await say('keys, Enter on it:'); break; }
        }
        await page.keyboard.press('Escape');
        await frames(4);
        await page.evaluate(() => window.__probePad.connect());
        for (let i = 0; i < 9 && (await at()).group !== 'items'; i++) await pad(11);
        for (let i = 0; i < 4; i++) { await pad(15); await say('pad, d-pad right:'); }
        await pad(7);
        await say('pad, RT:');
        await page.keyboard.press('Escape');
        await frames(4);
        return;
    }
    await tour('keys', () => page.keyboard.press('F6'), () => page.keyboard.press('ArrowRight'));
    // Out of focus mode first, or the pad's first press only leaves it.
    if ((await at()).group !== 'game') await page.keyboard.press('Escape');
    await frames(4);
    await page.evaluate(() => window.__probePad.connect());
    await frames(4);
    await tour('pad', () => pad(11), () => pad(15));
    {
        const chat = () => page.evaluate(() => {
            const panel = document.querySelector('.chat-panel');
            const r = panel.getBoundingClientRect();
            return { size: `${Math.round(r.width)}x${Math.round(r.height)}`, folded: panel.classList.contains('log-folded'), typing: document.activeElement?.className.includes('talk-input') ?? false, newest: panel.querySelector('.chat-log > :last-child')?.textContent.trim().slice(0, 40) };
        });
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
    if (process.env.PMD_PROBE_SHOT) await page.screenshot({ path: path.join(OUT, 'walk-log.jpg'), type: 'jpeg', quality: 86 });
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
    const on = SWITCHES;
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
    if (process.env.PMD_PROBE_CSS) await page.addStyleTag({ content: process.env.PMD_PROBE_CSS });
    await enterDungeon(page, process.env.PMD_PROBE_DUNGEON || 'frosty-forest', { seed: 3114 });
    await page.locator('app-dungeon-status-panel').first().waitFor({ state: 'visible', timeout: 30_000 });
    await page.evaluate(peers => {
        const api = window.__pmdTestApi;
        api.clearEnemies([]);
        const p = api.dungeonState().player;
        peers.forEach(([name, species, hp, maxHp], i) => api.stagePeer({
            name, species, hp, maxHp, floor: 1, rankTier: 2 + i, location: 'dungeon', level: 9 + i, x: (p.position.x + 2 + i) * 24, y: p.position.y * 24,
        }));
    }, PEERS.slice(0, FULL ? 6 : 2));
    if (process.env.PMD_PROBE_HIDE_LOG) await page.evaluate(() => window.__pmdTestApi.chatUi('hide'));
    if (process.env.PMD_PROBE_CHANNELS === '2') await page.evaluate(() => window.__pmdTestApi.stageWorldPeer({ name: 'Brave Charizard #4821', species: 'Charizard', x: 24, y: 24 }));
    if (!process.env.PMD_PROBE_EMPTY) await fillSlots(page);
    for (let i = 0; i < Number(process.env.PMD_PROBE_TURNS || 1); i++) {
        await takeTurn(page, () => page.keyboard.press(i % 2 ? '2' : 'Space')).catch(e => console.warn('[turn]', e.message));
        const line = process.env.PMD_PROBE_CHAT && ['Wait for me at the stairs!', null, 'I have a Reviver Seed if you need it', 'Snover is behind you'][i];
        if (!line) continue;
        await page.waitForFunction(() => window.__pmdTestApi.chatReady());
        await page.evaluate(text => window.__pmdTestApi.sendChat(text), line);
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
            // On a phone held upright the button in the touch row opens it, and closes the last one's.
            const toggle = page.locator('app-touch-controls .pill.log');
            if ((await toggle.count()) && ((await toggle.getAttribute('aria-expanded')) === 'true') !== (open === '+log')) {
                await toggle.tap();
                await page.mouse.move(385, 3);
            }
            // Open for `+items`, shut again after the last one's.
            await page.evaluate(want => {
                const quick = document.querySelector('.sys.quick');
                if (quick && (quick.getAttribute('aria-expanded') === 'true') !== want) quick.click();
            }, open === '+items');
            if (open === '+items') {
                await settled(page);
            } else if (open === '+log') {
                if (!(await toggle.count())) await page.keyboard.press('l');
                await settled(page);
            } else if (open) {
                await page.evaluate(() => {
                    for (const fold of document.querySelectorAll('.side-collapse[aria-expanded="false"], .tracker .fold[aria-expanded="false"], .chat-panel .log-fold[aria-expanded="false"]')) fold.click();
                });
                await settled(page);
            }
            const channel = page.locator('.chat-panel .channel-btn');
            const press = target => (PHONE || TABLET ? target.tap() : target.click());
            if (await channel.isVisible()) {
                const want = ['all', 'chat', 'dungeon'].indexOf(process.env.PMD_PROBE_FILTER);
                if (want >= 0) {
                    await press(channel);
                    await settled(page);
                    await press(page.locator('#pmd-chat-channel-menu [role="listbox"]').last().locator('[role="option"]').nth(want));
                }
                if (process.env.PMD_PROBE_MENU) await press(channel);
                else await page.mouse.move(385, 3);
                await settled(page);
            }
            await cameraAtRest(page);
            const at = await read(page);
            const { hud } = at;
            const off = hud.pill ? Math.round((hud.pill.l + hud.pill.r) / 2 - width / 2) : '-';
            console.log([
                label.padEnd(22), `box=${at.box.join('x')}`.padEnd(14), `room=${at.room}`.padEnd(10),
                at.shape.padEnd(6), `sight=${at.inSight}`, `slots=${at.slots}`, `least=${at.smallest}px`.padEnd(11),
                `log=${hud.log ? hud.log.r - hud.log.l : 0}`.padEnd(8), `pill=${off > 0 ? '+' : ''}${off}`.padEnd(9), at.vitals.padEnd(11),
                wrong(hud, width, height).join(' ') || 'fits', hud.bar && hud.bar.b > at.foot + 1 ? `bar>PICTURE:${Math.round(hud.bar.b - at.foot)}px` : '', at.outside ? `outside=${at.outside}` : '', underPad(at), at.over > 0 ? `log>LEADER:${at.over}px` : '', at.onField > 0 ? `button>FIELD:${at.onField}px` : '', at.lines === null ? '' : `lines=${at.lines}`, at.cut.length ? `cut=${at.cut}` : '',
            ].join(' '));
        };
        for (const item of LIST.split(' ')) {
            const [, w, h, at, open] = /^(\d+)x(\d+)(?:@([\d.]+))?(\+open|\+log|\+items)?$/.exec(item);
            if (MODE === 'resize') {
                const shape = () => page.evaluate(() => (document.querySelector('.hud-frame.row-bar') ? 'row' : 'cards'));
                const widths = [];
                for (let x = -30; x <= 40; x += 5) widths.push(Number(w) + x);
                for (const way of [widths, [...widths].reverse()]) {
                    const seen = [];
                    for (const width of way) {
                        await page.setViewportSize({ width, height: Number(h) });
                        await settled(page);
                        // Every shape drawn in the next second's half: more than one is a flicker.
                        const drawn = await page.evaluate(async () => {
                            const all = new Set();
                            for (let i = 0; i < 20; i++) {
                                await new Promise(r => requestAnimationFrame(() => r(null)));
                                all.add(document.querySelector('.hud-frame.row-bar') ? 'row' : 'cards');
                            }
                            return all.size;
                        });
                        seen.push(`${width}:${await shape()}${drawn > 1 ? ' FLICKERS' : ''}`);
                    }
                    console.log(way === widths ? 'wider:   ' : 'narrower:', seen.join(' '));
                }
                continue;
            }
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
                if (process.env.PMD_PROBE_NOTCH) {
                    const cdp = await page.context().newCDPSession(page);
                    const insets = Number(w) > Number(h) ? { left: 47, right: 47, top: 0, bottom: 21 } : { left: 0, right: 0, top: 47, bottom: 34 };
                    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets });
                }
                await page.evaluate(p => window.__pmdTestApi.uiScale(p), Number(at || 1));
                await say(item, Number(w), Number(h), open);
                if (MODE === 'walk') {
                    await walk(page);
                    continue;
                }
                const name = `${process.env.PMD_PROBE_NAME || 'hud'}-${FULL ? 'full-' : ''}${w}x${h}-${at || 1}x${open ? open.replace('+', '-') : ''}.jpg`;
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
