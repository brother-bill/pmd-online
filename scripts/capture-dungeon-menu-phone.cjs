/**
 * The dungeon menu on a phone held upright, page by page (2026-12-25): the
 * actions page was taller than the 180px picture it was drawn in and lost its
 * first and last rows. Every page is a sheet under the picture now.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-dungeon-menu-phone.cjs http://localhost:4201 [outDir] [en|es|ja] [390x844,360x640] [1,2] [page]
 *
 * It walks the menu by taps at each size and text size (1 is the default, 2
 * the largest), writes `<page>-<size>-x<text>-<language>.jpg`, and prints for
 * each page where the picture ends, the sheet's box, and what is wrong: a row
 * or button off the screen or under something (rows a scroll reaches are only
 * counted), a target under 44px, text under 14px, text cut off, over other
 * text or over its own next line. No assertions (`e2e/tests/dungeon-menu-phone.spec.ts` has those): run
 * it, read it and look. `page` is a pattern for the pages to visit (`01` is the
 * actions page, all that a build from before the sheet can show). About a
 * minute a language and size for all of them; run the languages side by side.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { openApp, waitForHub, enterDungeon, HUB_ENTRY_BEATS, DEFAULT_STARTER } = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = path.resolve(process.argv[3] || '/tmp/dungeon-menu-phone');
const LANG = process.argv[4] || 'en';
const SIZES = (process.argv[5] || '390x844,360x640').split(',').map(size => {
    const [width, height] = size.split('x').map(Number);
    return { name: size, width, height };
});
const TEXT = (process.argv[6] || '1,2').split(',').map(Number);
const PAGES = new RegExp(process.argv[7] || '');
const PACK = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'i18n', `${LANG}.json`), 'utf8'));
const WORDS = PACK.dungeon.hud.menu;

const MENU = ':is(app-dungeon-ground-menu .ground-menu, .pmd-band-sheet-pane .ground-menu.sheet)';
/** Long names, a dry-able move, and one that hits teammates. */
const MOVES = ['Dynamic Punch', 'High Jump Kick', 'Earthquake', 'Thunder Punch'];
const BAG = [
    ['oran_berry', 3], ['elixir', 2], ['link_box', 1], ['reviver_seed', 1], ['blast_seed', 2], ['pecha_scarf', 1],
    ['escape_orb', 1], ['grass_gummi', 2], ['sleep_seed', 1], ['apple_red', 2], ['tm_dig', 1], ['max_elixir', 1],
];

const frames = (page, n = 4) =>
    page.evaluate(async count => {
        for (let i = 0; i < count; i++) await new Promise(resolve => requestAnimationFrame(() => resolve(null)));
    }, n);

/** What the open page measures, in CSS px, and its faults in words. */
const read = page =>
    page.evaluate(selector => {
        const menu = document.querySelector(selector);
        if (!menu) return { faults: ['no menu'] };
        const round = n => Math.round(n * 10) / 10;
        const box = menu.getBoundingClientRect();
        const picture = document.querySelector('#game-container').getBoundingClientRect();
        const faults = [];
        const shown = el => el.getClientRects().length > 0 && getComputedStyle(el).clip !== 'rect(0px, 0px, 0px, 0px)' && !el.closest('.sr-only');
        const name = el => (el.textContent || el.getAttribute('aria-label') || el.className).trim().replace(/\s+/g, ' ').slice(0, 40);
        let scrolled = 0;
        for (const el of menu.querySelectorAll('button')) {
            if (!shown(el)) continue;
            const r = el.getBoundingClientRect();
            if (r.width < 43.5 || r.height < 43.5) faults.push(`small target "${name(el)}" ${round(r.width)}x${round(r.height)}`);
            const list = el.closest('.ground-rows, .reorder-rows, .pane');
            const view = list?.getBoundingClientRect();
            if (view && list.scrollHeight > list.clientHeight + 1 && (r.top < view.top - 1 || r.bottom > view.bottom + 1)) {
                scrolled++;
                continue;
            }
            const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
            if (r.top < -0.5 || r.bottom > innerHeight + 0.5 || r.left < -0.5 || r.right > innerWidth + 0.5) faults.push(`off screen "${name(el)}" ${round(r.top)}..${round(r.bottom)}`);
            else if (!el.contains(hit)) faults.push(`covered "${name(el)}" by ${hit?.tagName}.${hit?.className}`);
        }
        const texts = [];
        const walker = document.createTreeWalker(menu, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const el = node.parentElement;
            if (!node.textContent.trim() || !shown(el)) continue;
            const size = parseFloat(getComputedStyle(el).fontSize);
            if (size < 13.95) faults.push(`small text "${name(el)}" ${round(size)}px`);
            const range = document.createRange();
            range.selectNodeContents(node);
            const r = range.getBoundingClientRect();
            const tops = [...range.getClientRects()].map(line => line.top).sort((a, b) => a - b);
            if (tops.some((y, i) => i > 0 && y - tops[i - 1] > 1 && y - tops[i - 1] < size * 0.75)) faults.push(`lines on each other "${name(el)}"`);
            if (r.left < box.left - 0.5 || r.right > box.right + 0.5) faults.push(`text past the side "${name(el)}" ${round(r.left)}..${round(r.right)}`);
            texts.push({ el, r, what: name(el) });
        }
        for (const el of menu.querySelectorAll('*')) {
            const style = getComputedStyle(el);
            if (style.overflowX === 'visible' || !shown(el) || el.matches('.ground-rows, .reorder-rows, .menu-scroll')) continue;
            if (el.scrollWidth > el.clientWidth + 1) faults.push(`cut "${name(el)}" ${el.scrollWidth - el.clientWidth}px`);
            if (style.overflowY === 'hidden' && el.scrollHeight > el.clientHeight + 6 && el.matches('.menu-info, .menu-info *')) {
                faults.push(`cut below "${name(el)}" ${el.scrollHeight - el.clientHeight}px`);
            }
        }
        // Words over other words: only where both are on the page's fixed parts or in one row.
        const depth = (a, b) => Math.min(a.right - b.left, b.right - a.left, a.bottom - b.top, b.bottom - a.top);
        const dismiss = menu.querySelector('.sheet-dismiss')?.getBoundingClientRect();
        for (const [i, a] of texts.entries()) {
            const row = a.el.closest('button, .menu-title, li');
            if (dismiss && a.el.closest('.menu-title') && depth(a.r, dismiss) > 1) faults.push(`title "${a.what}" under Back`);
            for (const b of texts.slice(i + 1)) {
                if (row && row === b.el.closest('button, .menu-title, li') && !a.el.contains(b.el) && depth(a.r, b.r) > 3) faults.push(`"${a.what}" over "${b.what}"`);
            }
        }
        const top = [...document.querySelectorAll('app-touch-controls .top-row button')].filter(button => {
            const b = button.getBoundingClientRect();
            return !button.contains(document.elementFromPoint((b.left + b.right) / 2, (b.top + b.bottom) / 2));
        });
        return {
            sheet: menu.classList.contains('sheet'), picture: `${round(picture.top)}..${round(picture.bottom)}`, box: `${round(box.top)}..${round(box.bottom)}`,
            rows: menu.querySelectorAll('.lib-game-menu-item, .item-entry, .reorder-pick').length, scrolled,
            deckUnder: top.map(button => button.textContent.trim()), faults,
        };
    }, MENU);

async function run(browser, size) {
    const context = await browser.newContext({ baseURL: BASE, viewport: { width: size.width, height: size.height }, isMobile: true, hasTouch: true });
    await context.addInitScript(language => {
        const saved = JSON.parse(localStorage.getItem('pmd:ui-settings') ?? '{"v":1,"scale":1}');
        localStorage.setItem('pmd:ui-settings', JSON.stringify({ ...saved, language }));
    }, LANG);
    const page = await context.newPage();
    page.on('pageerror', error => console.warn(size.name, error.message));

    await openApp(page);
    await page.evaluate(([starter, beats]) => {
        const api = window.__pmdTestApi;
        return beats.reduce((done, beat) => done.then(() => api.markStoryBeat(beat)), Promise.resolve(api.completeQuiz(starter.nature, starter.species)));
    }, [DEFAULT_STARTER, HUB_ENTRY_BEATS]);
    await page.evaluate(async moves => {
        const api = window.__pmdTestApi;
        await api.recruitPartner('Charmander');
        for (const entry of (await api.getRoster()).filter(e => e.partySlot >= 0)) await api.updateRosterEntry(entry.id, { moves, heldItem: 'power_band' });
    }, MOVES);
    await page.locator('[role=option]', { hasText: new RegExp(`^\\s*${PACK.common_play}\\s*$`, 'i') }).click();
    await waitForHub(page);
    await page.waitForFunction(() => window.__pmdTestApi.hubStations()?.promptReady === true, null, { timeout: 30_000 });
    await enterDungeon(page, 'tiny-woods', { seed: 2211 });
    await page.locator('app-dungeon-status-panel').first().waitFor({ state: 'attached', timeout: 30_000 });
    await page.evaluate(items => {
        for (const [id, qty] of items) window.__pmdTestApi.addToRunInventory(id, qty);
    }, BAG);

    const menu = page.locator(MENU);
    const start = page.locator('app-touch-controls button', { hasText: 'START' });
    const ready = () => page.waitForFunction(() => window.__pmdTestApi.dungeonState()?.phase === 'player', null, { timeout: 30_000 });
    context.setDefaultTimeout(5_000);
    // The save's first notice stands over the floor until it is closed.
    await page.locator('[data-screen-notice] button').first().click({ timeout: 1_500 }).catch(() => undefined);

    const open = async () => {
        for (let press = 0; press < 5 && !(await menu.count()); press++) {
            await ready();
            await start.tap();
            await menu.waitFor({ timeout: 2_000 }).catch(() => undefined);
        }
    };
    const list = page.locator(`${MENU} .lib-game-menu-item`);
    const bag = page.locator(`${MENU} .item-entry`);
    /** A row by its words; forced, because a refused row (aria-disabled) answers a tap too. */
    const row = words => page.locator(`${MENU} :is(.lib-game-menu-item, .item-entry)`, { hasText: words }).first();
    const word = text => new RegExp(`^\\s*${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);
    const shut = async () => {
        for (let press = 0; press < 8 && (await menu.count()); press++) {
            await page.locator(`${MENU} .sheet-dismiss`).tap().catch(() => undefined);
            await frames(page, 2);
        }
    };
    let text = 1;
    const shoot = async name => {
        await frames(page, 6);
        const file = `${name}-${size.name}-x${text}-${LANG}.jpg`;
        await page.screenshot({ path: path.join(OUT, file), type: 'jpeg', quality: 88 });
        const facts = await read(page);
        console.log(`[${LANG} ${size.name} x${text}] ${name}: ${JSON.stringify(facts)}`);
    };
    /** One page, from the closed menu by the rows given; one not there is said, and the walk goes on. */
    const visit = async (name, ...rows) => {
        if (!PAGES.test(name)) return;
        try {
            await shut();
            await open();
            for (const locator of rows) {
                // A forced tap does not wait for a half-hidden row to be clear of the description.
                await locator.evaluate(el => el.scrollIntoView({ block: 'center' }));
                await locator.tap({ force: true });
                await frames(page);
            }
            await shoot(name);
        } catch (error) {
            console.warn(`[${LANG} ${size.name} x${text}] ${name} NOT REACHED: ${String(error.message).split('\n')[0]}`);
        }
    };
    const item = id => new RegExp(PACK.item_names?.id?.[id] ?? id.replace(/_/g, ' '), 'i');

    // One dry move on the leader: Dynamic Punch holds 13.
    for (let use = 0; use < 14 && PAGES.test('03-restore-pp'); use++) {
        await ready();
        const turn = await page.evaluate(move => {
            const before = window.__pmdTestApi.dungeonState().turnNumber;
            window.__pmdTestApi.useMove(move);
            return before;
        }, MOVES[0]);
        await page.waitForFunction(before => window.__pmdTestApi.dungeonState().turnNumber > before, turn, { timeout: 8_000 }).catch(() => undefined);
    }

    for (text of TEXT) {
        await page.evaluate(pref => window.__pmdTestApi.uiScale(pref), text);
        await frames(page, 10);
        await visit('01-actions');
        const party = PACK.story.party.menu;
        const moves = row(word(WORDS.moves));
        const items = row(word(WORDS.items));
        const team = row(word(party.title));
        const [use, give, quick] = [WORDS.use, WORDS.give, WORDS.quick].map(words => row(new RegExp(`${word(words).source}\\s*$`)));
        await visit('02-moves', moves);
        await visit('03-restore-pp', moves, row(MOVES[0]));
        await visit('04-link-moves', moves, row(PACK.story.moves.link.open));
        await visit('05-link-partner', moves, row(PACK.story.moves.link.open), list.first());
        await visit('06-reorder-moves', moves, row(PACK.story.moves.reorder.open));
        await visit('07-items', items);
        await visit('08-item-action', items, row(item('oran_berry')));
        await visit('09-quick-slot', items, row(item('oran_berry')), quick);
        await visit('10-give-target', items, row(item('oran_berry')), give);
        await visit('11-use-target', items, row(item('oran_berry')), use);
        await visit('12-restore-move', items, row(item('elixir')), use, list.first());
        await visit('13-held-item', items, bag.first());
        await visit('14-team', team);
        await visit('15-member', team, list.nth(1));
        await visit('16-tactics', team, list.nth(1), row(word(party.tactics)));
        await visit('17-ally-moves', team, list.nth(1), row(word(party.moves)));
        await shut();
    }
    await context.close();
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ args: ['--mute-audio', '--disable-dev-shm-usage'] });
    try {
        const done = await Promise.allSettled(SIZES.map(size => run(browser, size)));
        for (const result of done) if (result.status === 'rejected') console.error(result.reason);
        process.exitCode = done.some(result => result.status === 'rejected') ? 1 : 0;
    } finally {
        await browser.close();
    }
})();
