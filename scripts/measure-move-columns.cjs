/**
 * Are the columns of every list of moves columns (owner, 2026-12-29)? For each
 * list that draws `app-move-row` or a comparing `app-move-box`, and for the
 * Register's Traveling Pokémon and To register, it compares every column's left and right edge
 * in all rows, on a computer (1920x1080), a phone held upright (390x844) and
 * one on its side (844x390), at the normal and the largest interface size.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/measure-move-columns.cjs http://localhost:4201 [lang] [dialogs|menus] [picturesDir]
 *
 * `lang` is en, es or ja. `dialogs` opens the dialogs over the main menu;
 * `menus` walks the town's and a floor's Tab menu to their Moves page. It
 * prints a line per list and screen, and fails on a column whose edge differs
 * by more than a rounding error between two rows, on a row that breaks its
 * line at another place, and on a word that is cut off or leaves its row.
 */
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');
const { openApp, playFromMenu, enterDungeon } = require('@singularity/pmd-capture/automation');

const [BASE = 'http://localhost:4201', LANG = 'en', MODE = 'dialogs', OUT = ''] = process.argv.slice(2);
const DESKTOP = { width: 1920, height: 1080 };
const PHONES = [{ width: 390, height: 844 }, { width: 844, height: 390 }];
const SCALES = [1, 2];
const MOVES = ['Ember', 'Scratch', 'Double-Edge', 'Swords Dance'];
const RANKS = { ember: 20, doubleedge: 250 };

/** A row's columns, `>` for one whose text ends at its edge. */
const BOX = {
    name: '.name', type: 'app-type-chip', category: '.category',
    ...Object.fromEntries(['power', 'range', 'pp', 'accuracy'].flatMap(stat => [
        [`${stat} label`, `[data-stat=${stat}] .label`],
        [`${stat}${stat === 'range' || stat === 'accuracy' ? '' : '>'}`, `[data-stat=${stat}] .value`],
    ])),
};
const ROW = {
    type: '.badge', name: '.name-col', state: '.state-col', rank: 'app-move-rank-meter .track', category: '.cat',
    'power>': '.power', 'pp>': '.pp',
};
const REGISTER = { name: '.name', 'level>': '.level', place: '.place', until: '.until' };
const TRAVEL = { name: '.name-col', 'level>': '.level-col', origin: '.origin-col', state: '.chip', button: 'button' };

/** In the page: what is wrong with the rows of `rowSelector`, and the column edges they share. */
const measure = ([rowSelector, columns]) => {
    const rows = [...document.querySelectorAll(rowSelector)].filter(row => row.getBoundingClientRect().height > 0);
    const faults = [];
    const edges = {};
    const lines = new Map();
    const textBox = el => {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const boxes = [];
        while (walker.nextNode()) {
            if (!walker.currentNode.data.trim() || walker.currentNode.parentElement.closest('.sr-only')) continue;
            const range = document.createRange();
            range.selectNodeContents(walker.currentNode);
            boxes.push(range.getBoundingClientRect());
        }
        return boxes.length ? { left: Math.min(...boxes.map(b => b.left)), right: Math.max(...boxes.map(b => b.right)), n: Math.max(...boxes.map(b => b.height)) } : null;
    };
    for (const [key, selector] of Object.entries(columns)) {
        const seen = [];
        for (const row of rows) {
            const cell = row.querySelector(selector);
            if (!cell) { seen.push(null); continue; }
            // A column a narrow screen leaves out, in every row.
            if (getComputedStyle(cell).display === 'none') continue;
            const r = cell.getBoundingClientRect();
            const box = row.getBoundingClientRect();
            const text = textBox(cell);
            const who = `${row.dataset.move ?? row.textContent.trim().slice(0, 20)} / ${key}`;
            if (text) {
                if (text.right > box.right + 0.6 || text.left < box.left - 0.6) faults.push(`${who} leaves its row`);
                if (text.right > r.right + 0.6 || text.left < r.left - 0.6) faults.push(`${who} is cut off or leaves its column`);
                if (key.endsWith('>') && Math.abs(text.right - r.right) > 0.6) faults.push(`${who} does not end at its column's edge`);
                if (cell.matches('app-type-chip') && Math.abs(text.left + text.right - r.left - r.right) > 1.2) faults.push(`${who} is not centered`);
            }
            // The line of its row it is on: a new one starts under all of the last one's cells.
            const at = lines.get(row) ?? { line: 0, bottom: r.bottom };
            if (r.top >= at.bottom - 1) at.line++;
            at.bottom = Math.max(at.bottom, r.bottom);
            lines.set(row, at);
            seen.push({ left: r.left, right: r.right, line: at.line });
        }
        const there = seen.filter(Boolean);
        if (there.length === 0) continue;
        if (seen.length !== rows.length || there.length !== rows.length) faults.push(`${key} is missing in ${rows.length - there.length} of ${rows.length} rows`);
        const spread = side => Math.max(...there.map(c => c[side])) - Math.min(...there.map(c => c[side]));
        for (const side of ['left', 'right']) if (spread(side) > 0.05) faults.push(`${key}: ${side} edges differ by ${spread(side).toFixed(2)} px`);
        if (spread('line') > 0) faults.push(`${key} is on another line in some rows`);
        edges[key] = `${there[0].left.toFixed(1)}-${there[0].right.toFixed(1)}`;
    }
    if (rows.length === 0) faults.push('no rows');
    rows[0]?.scrollIntoView({ block: 'start' });
    return { rows: rows.length, faults: [...new Set(faults)], edges };
};

/** The layout holds still, with its fonts and art in. */
const settle = (page, selector) =>
    page.waitForFunction(async query => {
        await document.fonts.ready;
        const el = document.querySelector(query);
        if (!el) return false;
        let last = '';
        for (let quiet = 0, n = 0; n < 200; n++) {
            await new Promise(done => requestAnimationFrame(() => done(null)));
            const { x, y, width, height } = el.getBoundingClientRect();
            const now = [x, y, width, height].join();
            quiet = now === last && height > 0 ? quiet + 1 : 0;
            if (quiet > 7) return true;
            last = now;
        }
        return false;
    }, selector, { timeout: 15_000 });

const problems = [];

async function check(page, name, sizes, rows, columns) {
    for (const size of sizes) {
        await page.setViewportSize(size);
        for (const scale of SCALES) {
            await page.evaluate(value => window.__pmdTestApi.uiScale(value), scale);
            const where = `${name} ${LANG} ${size.width}x${size.height} size ${scale}`;
            await settle(page, rows).catch(() => problems.push(`${where}: never settled`));
            const { rows: count, faults, edges } = await page.evaluate(measure, [rows, columns]);
            console.log(faults.length ? 'FAULT' : 'ok   ', where, `${count} rows`, faults.length ? faults.slice(0, 4).join('; ') : '', process.env.EDGES ? JSON.stringify(edges) : '');
            problems.push(...faults.map(fault => `${where}: ${fault}`));
            if (OUT) await page.screenshot({ path: path.join(OUT, `${name}-${LANG}-${size.width}-${scale}.png`) });
        }
    }
    await page.evaluate(() => window.__pmdTestApi.uiScale(1));
}

const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const traveller = (n, species, dexNo, brobotLevel, state) => ({
    brobotId: uuid(n), species, dexNo, shiny: n === 2, gender: n % 2 ? 'M' : 'F', brobotLevel, pmdLevel: Math.min(100, brobotLevel),
    levelCapped: brobotLevel > 100, moves: [], state, registerId: uuid(n), canMove: true, blockedReason: null,
});
/** Two origins, three states, levels of one to three digits, short and long names. */
const TRAVEL_API = {
    '/pmd/transfer/brobot': {
        linked: true,
        pokemon: [traveller(1, 'Abra', 63, 5, 'here'), traveller(2, 'Crabominable', 740, 100, 'in-brobot'), traveller(3, 'Eevee', 133, 42, 'in-brobot')],
    },
    '/pmd/transfer/minecraft': {
        available: true, linked: true, minecraftName: 'Steve',
        travellers: ['arrived', 'on-the-way'].map((state, i) => ({
            registerId: uuid(10 + i), transferId: uuid(20 + i), state, species: ['Mew', 'Fletchinder'][i], dexNo: [151, 662][i],
            shiny: false, gender: null, level: [7, 63][i], pmdLevel: [7, 63][i], levelCapped: false, nickname: null,
        })),
    },
};

/** Four that joined and can still be registered: levels of one to three digits. */
async function openReceipts(page) {
    const recruits = await page.evaluate(async () => {
        const api = window.__pmdTestApi;
        await api.arrange(async () => {
            for (const [species, level] of [['Abra', 5], ['Crabominable', 100], ['Eevee', 42], ['Fletchinder', 9]]) await api.addToRoster(species, level, true);
        });
        return (await api.getRoster()).filter(entry => entry.species !== 'Charmander').map(({ id, species, shiny }) => ({ id, species, shiny: shiny === true }));
    });
    const day = 86_400_000;
    TRAVEL_API['/pmd/registry/acquisition/receipts'] = {
        items: recruits.map(({ id, species, shiny }, i) => ({
            receiptKey: uuid(40 + i), entryId: id, runKey: uuid(60 + i), kind: 'wild', dungeonId: i % 2 ? 'mt-steel' : 'tiny-woods', floor: 3 + i * 4,
            species, dexNo: { Abra: 63, Crabominable: 740, Eevee: 133, Fletchinder: 662 }[species], shiny, gender: 'M',
            issuedAt: new Date(Date.now() - i * day).toISOString(), registerBy: new Date(Date.now() + (9 - i) * day).toISOString(),
        })),
        nextCursor: null, hasMore: false,
        places: { left: 5, ordinaryBossesLeft: 2 },
    };
}

async function signIn(page) {
    const json = (route, status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    await page.route('**/api/**', route => {
        const at = new URL(route.request().url()).pathname.replace(/^\/api/, '');
        if (at === '/auth/current-user') return json(route, 200, { id: uuid(99), email: 'me@example.test' });
        return TRAVEL_API[at] ? json(route, 200, TRAVEL_API[at]) : json(route, 503, {});
    });
    await page.addInitScript(id => localStorage.setItem('pmd-auth-last-user', id), uuid(99));
}

/** A leader with the four moves, some ranked, one in a chain and one out of PP, and money for the tutor. */
async function arrange(page) {
    await page.evaluate(async ([moves, ranks]) => {
        const api = window.__pmdTestApi;
        const blob = await api.exportSave();
        await api.importSave({ ...blob, profile: { ...blob.profile, moveRanks: ranks, money: 99_999, rankPoints: 41_250 } });
        const [leader] = await api.getRoster();
        await api.updateRosterEntry(leader.id, { moves, level: 60 });
    }, [MOVES, RANKS]);
}

async function dialogs(page, sizes) {
    await openApp(page);
    await page.getByRole('option').first().waitFor();
    await page.evaluate(() => window.__pmdTestApi.completeQuiz('Docile', 'Charmander'));
    await arrange(page);
    // The main menu's sheet comes back over the dialog each time the phone turns.
    await page.addStyleTag({ content: '.pmd-band-sheet-pane { display: none !important; }' });
    const audit = name => page.evaluate(dialog => window.__pmdTestApi.openAuditDialog(dialog), name);
    const close = async tag => {
        await page.evaluate(() => window.__pmdTestApi.closeDialogs());
        await page.locator(tag).waitFor({ state: 'detached' });
        await page.setViewportSize(sizes[0]);
    };
    // The element's own click: after a turn of the phone the main menu can lie over the dialog.
    const press = target => target.evaluate(el => el.click());
    const pick = (tag, index) => press(page.locator(`${tag} .lib-game-menu-item`).nth(index));

    await audit('move-replace');
    await check(page, 'learn-a-move', sizes, 'app-move-replace-dialog app-move-box', BOX);
    await close('app-move-replace-dialog');

    if (await audit('pit-tutor')) {
        await pick('app-pit-tutor-dialog', 0);
        await check(page, 'pit-tutor', sizes, 'app-pit-tutor-dialog app-move-row', ROW);
        await page.setViewportSize(sizes[0]);
        await pick('app-pit-tutor-dialog', 0);
        await page.locator('app-pit-tutor-dialog app-move-row').first().waitFor({ state: 'detached' });
        await pick('app-pit-tutor-dialog', 0);
        await page.locator('app-pit-tutor-dialog app-move-row').first().waitFor();
        await check(page, 'pit-tutor-forget', sizes, 'app-pit-tutor-dialog app-move-row', ROW);
        await close('app-pit-tutor-dialog');

        await audit('pit-moves');
        await page.locator('app-pit-moves-dialog app-move-row').first().waitFor();
        await check(page, 'pit-moves', sizes, 'app-pit-moves-dialog app-move-row', ROW);
        await close('app-pit-moves-dialog');

        for (const stock of ['relearn', 'tm']) {
            await audit('relearner');
            await pick('app-move-relearner-dialog', 0);
            const pages = page.locator('app-move-relearner-dialog .lib-game-menu-item');
            await press(pages.nth(stock === 'tm' ? (await pages.count()) - 1 : 0));
            if ((await page.locator('app-move-relearner-dialog app-move-row').count()) === 0) await pick('app-move-relearner-dialog', 0);
            await page.locator('app-move-relearner-dialog app-move-row').first().waitFor();
            await check(page, `tutor-${stock}`, sizes, 'app-move-relearner-dialog app-move-row', ROW);
            await close('app-move-relearner-dialog');
        }
    }

    await openReceipts(page);
    await page.evaluate(() => window.__pmdTestApi.openHubStation('team'));
    const team = 'app-team-management-dialog';
    await press(page.locator(`${team} app-pmd-tab-strip [role=tab]`).last());
    await page.locator('app-travelling-pokemon-pane .row button').first().waitFor();
    await check(page, 'traveling-pokemon', sizes, 'app-travelling-pokemon-pane .row', TRAVEL);
    await page.setViewportSize(sizes[0]);
    await press(page.locator(`${team} app-pmd-tab-strip [role=tab]`).nth(4));
    await page.locator('app-recruit-register-pane .pick').first().waitFor();
    await check(page, 'to-register', sizes, 'app-recruit-register-pane .pick', REGISTER);
    await page.setViewportSize(sizes[0]);
    await press(page.locator(`${team} app-pmd-tab-strip [role=tab]`).first());
    await press(page.locator(`${team} .icon[aria-label*="Charmander"]`).first());
    await press(page.locator('.cdk-overlay-container [role=menuitem]').first());
    await page.locator(`${team} .detail-moves`).waitFor();
    await check(page, 'team-moves', sizes, `${team} .detail-moves app-move-row`, ROW);
    await close(team);
}

async function menus(page, sizes) {
    await openApp(page);
    await page.getByRole('option').first().waitFor();
    await page.evaluate(() => window.__pmdTestApi.completeQuiz('Docile', 'Charmander'));
    await arrange(page);
    await page.evaluate(async () => {
        for (const beat of ['square.pond', 'act1.awakening', 'act1.tutorial', 'square.chat-intro']) await window.__pmdTestApi.markStoryBeat(beat);
    });
    await page.getByRole('option').first().click();
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'HubWorldScene' && window.__pmdTestApi.hubMenu().canOpen);
    // Escape toggles the menu, and a frame may eat the first press.
    const open = () => page.waitForFunction(() => window.__pmdTestApi.hubMenu().open, null, { timeout: 4000 }).then(() => true, () => false);
    for (let i = 0; i < 3; i++) {
        await page.keyboard.press('Escape');
        if (await open()) break;
    }
    // Bag, then Team, whose page has Moves once the leader's moves are read:
    // opened again if they were not by the first time.
    const moves = page.locator('[data-testid="hub-menu-moves"]:not([disabled])');
    for (let i = 0; i < 4; i++) {
        await page.locator('.ground-menu .menu-item').nth(1).evaluate(el => el.click());
        if (await moves.waitFor({ timeout: 3000 }).then(() => true, () => false)) break;
        await page.keyboard.press('Escape');
        if (!(await open())) await page.keyboard.press('Escape');
    }
    await moves.evaluate(el => el.click());
    await check(page, 'town-menu', sizes, '.ground-menu app-move-row', ROW);
    await page.setViewportSize(sizes[0]);
    for (let i = 0; i < 3; i++) await page.keyboard.press('Escape');

    await enterDungeon(page, 'tiny-woods', { seed: 2211 });
    await page.locator('app-dungeon-ground-menu').first().waitFor({ state: 'attached' });
    await page.keyboard.press('Escape');
    await page.locator('.ground-menu .lib-game-menu-item').first().waitFor();
    for (const item of await page.locator('.ground-menu .lib-game-menu-item').all()) {
        await item.click();
        if (await page.locator('.ground-menu app-move-row').first().waitFor({ timeout: 1000 }).then(() => true, () => false)) break;
        await page.keyboard.press('Escape');
    }
    await check(page, 'floor-menu', sizes, '.ground-menu app-move-row', ROW);
}

async function main() {
    if (OUT) fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ args: ['--mute-audio'] });
    try {
        const run = async sizes => {
            const touch = sizes !== DESKTOP_ONLY;
            const context = await browser.newContext({ baseURL: BASE, viewport: sizes[0], isMobile: touch, hasTouch: touch, reducedMotion: 'reduce' });
            const page = await context.newPage();
            page.setDefaultTimeout(20_000);
            await context.addInitScript(language => localStorage.setItem('pmd:ui-settings', JSON.stringify({ language })), LANG);
            try {
                if (MODE === 'menus') await menus(page, sizes);
                else {
                    await signIn(page);
                    await dialogs(page, sizes);
                }
            } catch (error) {
                problems.push(`${LANG} ${sizes[0].width}: ${error.message.slice(0, 400)}`);
                if (OUT) await page.screenshot({ path: path.join(OUT, `error-${LANG}-${sizes[0].width}.png`) }).catch(() => {});
            } finally {
                await context.close();
            }
        };
        const DESKTOP_ONLY = [DESKTOP];
        await Promise.all([run(DESKTOP_ONLY), run(PHONES)]);
    } finally {
        await browser.close();
    }
    if (problems.length) throw new Error(`${problems.length} fault(s)\n${problems.slice(-12).join('\n')}`);
}

main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
