/**
 * Who can use an exclusive item, in the item's description, and the bag
 * lists' "Works from bag" column (owner 2026-12-22). Four screens in one
 * language: 1920x1080, 1280x720, an 844x390 phone, a 390x844 phone and a
 * 360x640 one.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-exclusive-who.cjs http://localhost:4201 [outDir] [en|es|ja] [screen,screen] [storage]
 *
 * It writes `bag-<screen>.png` (the town Bag), `dungeon-bag-<screen>.png`
 * and `description-<screen>.png` (Kangaskhan's storage), and prints what it
 * measured on each bag page: the left edges of the markers, how far each
 * marker's middle is from its name's, the lines each name takes, and whether
 * the panel or its item box holds more than it shows. On a phone it also
 * prints the rows a page shows, whether the panel touches the town clock, and
 * which of the deck's top row buttons a finger still reaches. No assertions: run it,
 * read it and look. `storage` stops after the storage pane. About a minute a
 * language.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { openApp, waitForHub, enterDungeon, HUB_ENTRY_BEATS, DEFAULT_STARTER } = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = path.resolve(process.argv[3] || '/tmp/exclusive-who');
const LANG = process.argv[4] || 'en';
const ONLY = process.argv[5]?.split(',');
/** The language's own words for the two buttons it presses. */
const PACK = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'i18n', `${LANG}.json`), 'utf8'));

const ITEMS = new RegExp(`^\\s*${PACK.dungeon.hud.menu.items}`);

const SCREENS = [
    { name: 'desktop', viewport: { width: 1920, height: 1080 }, touch: false },
    { name: '1280', viewport: { width: 1280, height: 720 }, touch: false },
    { name: 'landscape', viewport: { width: 844, height: 390 }, touch: true },
    { name: 'phone', viewport: { width: 390, height: 844 }, touch: true },
    { name: 'phone-360', viewport: { width: 360, height: 640 }, touch: true },
].filter(screen => !ONLY || ONLY.includes(screen.name));
/** Short and long names, one Pokémon to eight, a type item, and ordinary piles beside them. */
const BAG = [
    ['cruel_ring', 1], ['eevee_card', 1], ['blaze_torc', 1], ['aqua_gem', 1], ['venomoth_bow', 1], ['mystic_scarf', 1],
    ['straw_cape', 1], ['yanmega_bow', 1], ['grass_gummi', 12], ['oran_berry', 3], ['reviver_seed', 2], ['persian_claw', 1],
];
/** The town menu: over the canvas, or on a phone held upright a sheet in its own overlay pane. */
const HUB = ':is(app-hub-menu .ground-menu, .pmd-band-sheet-pane .ground-menu.sheet)';
const GROUND = ':is(app-dungeon-ground-menu .ground-menu, .pmd-band-sheet-pane .ground-menu.sheet)';
const STORAGE = 'app-storage-dialog';

const frames = (page, n = 4) =>
    page.evaluate(async count => {
        for (let i = 0; i < count; i++) await new Promise(resolve => requestAnimationFrame(() => resolve(null)));
    }, n);

/** Every picture under `selector` has landed, so no shot catches a half-drawn page. */
async function settle(page, selector) {
    await page
        .waitForFunction(
            sel => [...document.querySelectorAll(`${sel} img`)].every(img => img.complete),
            selector,
            { timeout: 15_000 },
        )
        .catch(() => console.warn('still loading in', selector));
    await frames(page);
}

/** One bag page's numbers, in CSS px. */
const measure = (page, selector) =>
    page.evaluate(sel => {
        const round = n => Math.round(n * 10) / 10;
        const root = document.querySelector(sel);
        const rows = [...root.querySelectorAll('app-bag-row')].map(row => {
            const name = row.querySelector('.name');
            const mark = row.querySelector('.mark.exclusive') ?? row.querySelector('.mark.town');
            const [n, r] = [name.getBoundingClientRect(), row.closest('button').getBoundingClientRect()];
            const m = mark?.getBoundingClientRect();
            return {
                name: name.textContent.trim(),
                lines: Math.round(name.offsetHeight / parseFloat(getComputedStyle(name).lineHeight)),
                cut: name.scrollWidth > name.clientWidth + 1 || name.scrollHeight > name.clientHeight + 6,
                height: round(r.height),
                edge: m ? round(m.left - r.left) : null,
                offMiddle: m ? round((m.top + m.bottom - n.top - n.bottom) / 2) : null,
            };
        });
        const box = root.querySelector('app-item-box');
        const body = box?.querySelector('.body');
        const inner = body?.getBoundingClientRect();
        const last = body?.lastElementChild.getBoundingClientRect();
        const clock = document.querySelector('.hub-clock')?.getBoundingClientRect();
        const title = root.querySelector('.menu-title').getBoundingClientRect();
        // What a finger at the middle of each deck button would press.
        const reach = [...document.querySelectorAll('app-touch-controls .top-row button')].map(button => {
            const b = button.getBoundingClientRect();
            const hit = document.elementFromPoint((b.left + b.right) / 2, (b.top + b.bottom) / 2);
            return `${button.textContent.trim()}${button.contains(hit) ? '' : ' COVERED'}`;
        });
        return {
            rows,
            panel: { top: round(root.getBoundingClientRect().top), bottom: round(root.getBoundingClientRect().bottom), hidden: root.scrollHeight - root.clientHeight },
            box: box && { height: round(box.getBoundingClientRect().height), hidden: body.scrollHeight - body.clientHeight, offScreen: Math.max(0, round(last.bottom - Math.min(innerHeight, inner.bottom))) },
            clockGap: clock ? round(title.top - clock.bottom) : null,
            reach,
        };
    }, selector);

/** One line a list: every edge the column has, and what is off, cut or hidden on any page. */
function report(where, pages) {
    const rows = pages.flatMap(page => page.rows);
    const set = values => JSON.stringify([...new Set(values)]);
    console.log(
        `${where}: ${pages.length} pages, edges ${set(rows.map(row => row.edge).filter(edge => edge !== null))}, ` +
            `off the middle ${set(rows.map(row => row.offMiddle).filter(off => off !== null))}, row heights ${set(rows.map(row => row.height))}, ` +
            `two lines ${set(rows.filter(row => row.lines > 1).map(row => row.name))}, cut ${set(rows.filter(row => row.cut).map(row => row.name))}, ` +
            `panel ${set(pages.map(page => `${page.panel.top}..${page.panel.bottom} hides ${page.panel.hidden}`))}, ` +
            `box ${set(pages.map(page => `${page.box.height} hides ${page.box.hidden} off screen ${page.box.offScreen}`))}, ` +
            `rows a page ${set(pages.map(page => page.rows.length))}, under the clock by ${set(pages.map(page => page.clockGap))}, deck ${set(pages.flatMap(page => page.reach))}`,
    );
}

/** Read every page of an open bag list; shoot the page the list opens on. */
async function readBag(page, where, selector, file) {
    await page.locator(`${selector} app-bag-row`).first().waitFor({ timeout: 15_000 });
    await settle(page, selector);
    const next = page.locator(`${selector} app-pmd-cursor-rail button`).last();
    const pages = [];
    for (let i = 0; i < 12; i++) {
        pages.push(await measure(page, selector));
        const shown = page.locator(`${selector} app-bag-row[data-item="blaze_torc"]`);
        if (await shown.count()) {
            await shown.hover();
            await settle(page, selector);
            await page.screenshot({ path: path.join(OUT, file) });
        }
        if (!(await next.count()) || !(await next.isEnabled()) || (await next.getAttribute('aria-disabled')) === 'true') break;
        const before = await page.locator(`${selector} app-bag-row`).first().getAttribute('data-item');
        await next.click();
        await settle(page, selector);
        if ((await page.locator(`${selector} app-bag-row`).first().getAttribute('data-item')) === before) break;
    }
    report(where, pages);
}

async function run(browser, screen) {
    const context = await browser.newContext({
        baseURL: BASE, viewport: screen.viewport, isMobile: screen.touch, hasTouch: screen.touch,
    });
    await context.addInitScript(language => {
        const saved = JSON.parse(localStorage.getItem('pmd:ui-settings') ?? '{"v":1,"scale":1}');
        localStorage.setItem('pmd:ui-settings', JSON.stringify({ ...saved, language }));
    }, LANG);
    const page = await context.newPage();
    const where = `[${LANG} ${screen.name}]`;
    page.on('pageerror', error => console.warn(where, error.message));
    const file = surface => `${surface}-${screen.name}${LANG === 'en' ? '' : `-${LANG}`}.png`;

    await openApp(page);
    // The library's playFromMenu, on this language's Play.
    await page.evaluate(([starter, beats]) => {
        const api = window.__pmdTestApi;
        return beats.reduce((done, beat) => done.then(() => api.markStoryBeat(beat)), Promise.resolve(api.completeQuiz(starter.nature, starter.species)));
    }, [DEFAULT_STARTER, HUB_ENTRY_BEATS]);
    await page.locator('[role=option]', { hasText: new RegExp(`^\\s*${PACK.common_play}\\s*$`, 'i') }).click();
    await waitForHub(page);
    const fill = () => page.evaluate(async items => {
        const api = window.__pmdTestApi;
        await api.arrange(async () => {
            for (const [id, qty] of items) await api.addToBag(id, qty);
        });
    }, BAG);
    await fill();
    // The starting save's own notice, off the pictures.
    await page.locator('[data-screen-notice] button').click({ timeout: 2_000 }).catch(() => undefined);

    // Storage first: its bag tab shows the pane over the same piles.
    await page.evaluate(() => window.__pmdTestApi.openHubStation('storage'));
    const cell = page.locator(`${STORAGE} button.icon`);
    await cell.first().waitFor({ timeout: 20_000 });
    // The second pile, Blaze Torc: a line of three.
    await cell.nth(1).focus();
    await settle(page, STORAGE);
    await page.screenshot({ path: path.join(OUT, file('description')) });
    console.log(where, 'pane', JSON.stringify(await page.evaluate(sel => {
        const pane = document.querySelector(`${sel} .panel-body`);
        return { hidden: pane.scrollHeight - pane.clientHeight, dialog: document.querySelector(sel).scrollHeight - document.querySelector(sel).clientHeight, page: document.documentElement.scrollHeight - innerHeight };
    }, STORAGE)));
    if (process.argv[6] === 'storage') return context.close();
    await page.evaluate(() => window.__pmdTestApi.closeDialogs());

    // Escape TOGGLES, and a press can go unanswered while a dialog leaves (e2e/helpers/hub-menu.ts).
    const start = page.locator('app-touch-controls button', { hasText: 'START' });
    for (let press = 0; press < 4 && !(await page.evaluate(() => window.__pmdTestApi.hubMenu().open)); press++) {
        await page.waitForFunction(() => window.__pmdTestApi.hubMenu().canOpen, null, { timeout: 20_000 });
        if (screen.touch) await start.tap();
        else await page.keyboard.press('Escape');
        await page.waitForFunction(() => window.__pmdTestApi.hubMenu().open, null, { timeout: 2_000 }).catch(() => undefined);
    }
    await page.locator(`${HUB} button.menu-item`, { hasText: new RegExp(`^\\s*${PACK.story.hub_menu.bag}\\s*$`) }).click({ timeout: 8_000 });
    await readBag(page, `${where} town`, HUB, file('bag'));
    // A key press would put a phone's deck away: START closes the menu there, through the sheet.
    // One press at a time: Escape leaves the page, then the menu, and once more would open it again.
    for (let press = 0; press < 4 && (await page.evaluate(() => window.__pmdTestApi.hubMenu().open)); press++) {
        if (screen.touch) await start.tap();
        else await page.keyboard.press('Escape');
        await frames(page);
    }

    await enterDungeon(page, 'tiny-woods', { seed: 2211 });
    await page.locator('app-dungeon-status-panel').first().waitFor({ state: 'visible', timeout: 30_000 });
    await page.evaluate(items => {
        for (const [id, qty] of items) window.__pmdTestApi.addToRunInventory(id, qty);
    }, BAG);
    await page.waitForFunction(() => window.__pmdTestApi.dungeonState()?.phase === 'player', null, { timeout: 30_000 }).catch(() => undefined);
    for (let press = 0; press < 5 && !(await page.locator(`${GROUND} app-bag-row`).count()); press++) {
        if (screen.touch) {
            if (!(await page.locator(GROUND).count())) await start.tap();
            await page.locator(`${GROUND} button`, { hasText: ITEMS }).first().click({ timeout: 3_000 }).catch(() => undefined);
        } else await page.keyboard.press('i');
        await page.locator(`${GROUND} app-bag-row`).first().waitFor({ timeout: 2_000 }).catch(() => undefined);
    }
    await readBag(page, `${where} dungeon`, GROUND, file('dungeon-bag'));
    await context.close();
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ args: ['--mute-audio', '--disable-dev-shm-usage'] });
    try {
        // Two screens at a time: each is a whole game, and a container has a limit on tasks.
        const done = [];
        for (let i = 0; i < SCREENS.length; i += 2) {
            done.push(...(await Promise.allSettled(SCREENS.slice(i, i + 2).map(screen => run(browser, screen)))));
        }
        for (const result of done) if (result.status === 'rejected') console.error(result.reason);
        process.exitCode = done.some(result => result.status === 'rejected') ? 1 : 0;
    } finally {
        await browser.close();
    }
})();
