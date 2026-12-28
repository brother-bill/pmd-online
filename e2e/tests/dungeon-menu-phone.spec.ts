import type { Page } from '@playwright/test';
import { UI_SCALE_PREF_MAX } from '@pmd-app/shared/config/ui-scale.config';
import { assetsReachable, enterDungeon, openApp, playFromMenu } from '../helpers/boot';
import { expect, test } from '../helpers/fixtures';
import { openHubMenu } from '../helpers/hub-menu';
import { BAND_SHEET, phoneFloorFaultLines } from '../helpers/phone-floors';

/**
 * The dungeon menu on a phone held upright (2026-12-25). It was drawn in the
 * 180px picture, where the actions page is taller than the picture: the title
 * and Moves were above the screen and Rest was under the log. Every page is a
 * sheet now, as the town menu is: under the picture, and on a tall phone, whose
 * picture is tall, over its foot with 240px of it left in sight. At the largest text size
 * no name on those pages, or on the town menu's Moves page, is cut short, and
 * on a phone held sideways the menu is over the open log.
 *
 * It needs a browser: the answer is where a fixed box in the overlay
 * container lands against the canvas strip, the touch deck and the window's
 * two sizes. Which pages are a sheet, and what its button does, is
 * `dungeon-ground-menu-exclusive.spec.ts`. The other languages are read with
 * `scripts/capture-dungeon-menu-phone.cjs`.
 *
 * COLD BOOT: `isMobile` / `hasTouch` are context options, which the shared
 * desktop page cannot change.
 */
const PHONES = [{ width: 390, height: 844 }, { width: 360, height: 640 }];
const SHEET = `${BAND_SHEET.root} .ground-menu.sheet`;
const ROWS = ':is(.lib-game-menu-item, .item-entry, .reorder-pick, .reorder-arrow)';

test.use({ viewport: PHONES[0], isMobile: true, hasTouch: true });

interface Reading {
    /** What of the page a player cannot see or press, in words. Empty is the pass. */
    wrong: string[];
    rows: number;
    /** The rows need scrolling to be read. */
    scrolls: boolean;
    /** The page at its full height stands between what is left of the picture and the window's foot. */
    hasRoom: boolean;
}

/** Each row scrolled to in turn, then the title and the way back, which never scroll away. */
const read = (page: Page): Promise<Reading> =>
    page.evaluate(({ sheetSelector, rowSelector }) => {
        const sheet = document.querySelector(sheetSelector);
        if (!sheet) return { wrong: ['no sheet'], rows: 0, scrolls: false, hasRoom: false };
        const wrong: string[] = [];
        const picture = document.querySelector('#game-container')!.getBoundingClientRect();
        const box = sheet.getBoundingClientRect();
        // The least of the picture a sheet leaves in sight (styles.scss).
        const sight = Math.min(240, picture.bottom);
        if (box.top < sight - 1) wrong.push(`the sheet is ${Math.round(sight - box.top)}px too far up the picture`);
        const see = (el: Element) => {
            const r = el.getBoundingClientRect();
            const top = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
            const inside = r.left >= -0.5 && r.top >= -0.5 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5;
            if (!inside || !top || !el.contains(top)) {
                wrong.push(`${el.textContent!.trim().replace(/\s+/g, ' ')}: ${r.top.toFixed(1)}..${r.bottom.toFixed(1)} of ${innerHeight}${inside ? ', covered' : ''}`);
            }
        };
        const rows = [...sheet.querySelectorAll(rowSelector)];
        const list = sheet.querySelector('.ground-rows, .reorder-rows');
        const scrolls = !!list && list.scrollHeight > list.clientHeight + 1;
        // What the list hides counts toward the height the page would take.
        const full = box.height + (list ? list.scrollHeight - list.clientHeight : 0);
        const hasRoom = full <= innerHeight - sight + 1;
        for (const row of rows) {
            if (scrolls) row.scrollIntoView({ block: 'nearest' });
            see(row);
        }
        for (const part of sheet.querySelectorAll('.menu-title, .sheet-dismiss')) see(part);
        return { wrong, rows: rows.length, scrolls, hasRoom };
    }, { sheetSelector: SHEET, rowSelector: ROWS });

/**
 * The open page on both phones: every row in the window, a finger's size, and
 * nothing under 14px. `allAtOnce`: it scrolls only where its rows do not fit.
 * The actions page has nine rows once Chat is one of them, and nine rows of
 * 44px are taller than what a 360x640 phone has under the picture. The
 * larger phone always shows them all.
 */
async function expectPageFits(page: Page, name: string, allAtOnce = false): Promise<void> {
    for (const size of PHONES) {
        const at = `${name}, ${size.width}x${size.height}`;
        await page.setViewportSize(size);
        await expect.poll(async () => (await read(page)).wrong, { message: at }).toEqual([]);
        const { rows, scrolls, hasRoom } = await read(page);
        expect(rows, `${at}: rows`).toBeGreaterThan(0);
        if (allAtOnce) expect(scrolls, `${at}: every row at once where they fit`).toBe(size.height < 700 && !hasRoom);
        expect(await phoneFloorFaultLines(page, at, BAND_SHEET)).toEqual([]);
    }
}

test('upright, every page of the dungeon menu is a sheet that leaves the picture in sight, with each row in the window', async ({ page }) => {
    await openApp(page);
    test.skip(!(await assetsReachable(page)), 'asset CDN unreachable');
    await playFromMenu(page);
    // After the starter, so that Pikachu is the partner and not the leader.
    await page.evaluate(() => (window as any).__pmdTestApi.recruitPartner('Pikachu'));
    await enterDungeon(page, 'tiny-woods', { seed: 2211 });
    await page.evaluate(() => {
        for (const id of ['oran_berry', 'reviver_seed', 'blast_seed', 'pecha_scarf']) (window as any).__pmdTestApi.addToRunInventory(id, 1);
    });

    const sheet = page.locator(SHEET);
    const title = sheet.locator('.menu-title');
    const out = sheet.locator('.sheet-dismiss');
    const deck = page.locator('app-touch-controls');
    const row = (name: RegExp) => sheet.locator(':is(.lib-game-menu-item, .item-entry)').filter({ hasText: name }).first();
    await page.waitForFunction(() => (window as any).__pmdTestApi.dungeonState().phase === 'player');
    await deck.locator('button', { hasText: 'START' }).tap();

    await expect(title).toContainText('Actions');
    await expect(row(/^\s*Moves/)).toBeVisible();
    await expect(row(/Rest \(save & leave\)/)).toBeVisible();
    await expectPageFits(page, 'Actions', true);

    // A keyboard used last puts the deck away; the menu is still the sheet.
    await page.keyboard.press('ArrowDown');
    await expect(deck).toHaveCount(0);
    await expectPageFits(page, 'Actions by keys', true);
    await title.tap({ position: { x: 8, y: 8 } });
    await expect(deck).toHaveCount(1);

    // Page by page, there by a tap and back by the sheet's own button.
    await row(/^\s*Moves/).tap();
    await expect(sheet.locator('app-move-box')).toBeVisible();
    await expectPageFits(page, 'Moves');
    await row(/^\s*Reorder moves/).tap();
    await expect(sheet.locator('app-move-reorder-list')).toBeVisible();
    await expectPageFits(page, 'Reorder moves');
    await out.tap();
    await row(/^\s*Link moves/).tap();
    await expect(sheet.locator('app-move-box')).toHaveCount(0);
    await expectPageFits(page, 'Link moves');
    await out.tap();
    await out.tap();

    await row(/^\s*Team/).tap();
    await expect(title).toContainText('Team');
    await expectPageFits(page, 'Team');
    await row(/Pikachu/).tap();
    await expectPageFits(page, 'a teammate');
    await row(/^\s*Tactics/).tap();
    await expectPageFits(page, 'Tactics');
    await out.tap();
    await out.tap();
    await out.tap();

    // The bag's sheet keeps its own box, and an item's pages with it.
    await row(/^\s*Items/).tap();
    await expect(sheet).toHaveClass(/\bbag-sheet\b/);
    await expect(sheet.locator('.item-entry')).toHaveCount(4);
    await expectPageFits(page, 'Items');
    await sheet.locator('.item-entry').first().tap();
    await expectPageFits(page, 'an item');
    await row(/^\s*Quick slot/).tap();
    await expectPageFits(page, 'Quick slot');
    await out.tap();
    await out.tap();
    await out.tap();

    // The largest text, then out by Close.
    await expect(title).toContainText('Actions');
    await page.evaluate(pref => (window as any).__pmdTestApi.uiScale(pref), UI_SCALE_PREF_MAX);
    await expectPageFits(page, 'Actions at the largest text');
    await expect(out).toHaveText(/Close/);
    await out.tap();
    await expect(sheet).toHaveCount(0);
});

/** The open sheet's names that lose their end (an ellipsis, a line cut off), and how many it has. */
const readNames = (page: Page, selector: string): Promise<{ names: number; cut: string[] }> =>
    page.evaluate(sel => {
        const names = [...document.querySelectorAll<HTMLElement>(sel)];
        const cut = names.filter(el => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1);
        return { names: names.length, cut: cut.map(el => `${el.textContent!.trim()}: ${el.clientWidth}px of ${el.scrollWidth}`) };
    }, `${BAND_SHEET.root} .ground-menu.sheet ${selector}`);

/** On both phones: every name whole, at least `atLeast` of them, and every row of one height where `uniform`. */
async function expectNamesWhole(page: Page, name: string, selector: string, atLeast: number, uniform = false): Promise<void> {
    for (const size of PHONES) {
        const at = `${name}, ${size.width}x${size.height}`;
        await page.setViewportSize(size);
        await expect.poll(async () => {
            const { names, cut } = await readNames(page, selector);
            return names < atLeast ? [`${names} names`] : cut;
        }, { message: at }).toEqual([]);
        if (!uniform) continue;
        // The bag drops the rows a shorter screen has no room for a frame after the resize. Read in the page in one go: a
        // locator's rows can leave between being found and being measured, and a row that left measures 0.
        const heights = () => page.evaluate(sel => [...new Set([...document.querySelectorAll(sel)]
            .map(row => Math.round(row.getBoundingClientRect().height)))], `${SHEET} .item-entry`);
        await expect.poll(async () => (await heights()).length, { message: `${at}: the windowed list measures one row` }).toBe(1);
    }
}

test('at the largest text no name is cut short, and held sideways the dungeon menu is over the open log', async ({ page }) => {
    await openApp(page);
    test.skip(!(await assetsReachable(page)), 'asset CDN unreachable');
    await playFromMenu(page);
    await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        await api.recruitPartner('Charmander');
        const moves = ['Dynamic Punch', 'High Jump Kick', 'Earthquake', 'Thunder Punch'];
        for (const entry of (await api.getRoster()).filter((e: any) => e.partySlot >= 0)) {
            await api.updateRosterEntry(entry.id, { moves, heldItem: 'power_band' });
        }
    });
    const largest = (on: boolean) => page.evaluate(pref => (window as any).__pmdTestApi.uiScale(pref), on ? UI_SCALE_PREF_MAX : 1);
    const sheet = page.locator(SHEET);
    const out = sheet.locator('.sheet-dismiss');
    const row = (name: RegExp) => sheet.locator('.lib-game-menu-item').filter({ hasText: name }).first();

    // The town menu's Moves page.
    await openHubMenu(page);
    await largest(true);
    await sheet.locator('button.menu-item', { hasText: /^\s*Team\s*$/ }).tap();
    await sheet.getByTestId('hub-menu-moves').tap();
    await expect(sheet.locator('app-move-box')).toBeVisible();
    await expectNamesWhole(page, 'the town Moves page', 'app-move-row .name', 4);
    await out.tap();
    await out.tap();
    await out.tap();
    await largest(false);
    await page.setViewportSize(PHONES[0]);

    // The bag's held rows, then Reorder.
    await enterDungeon(page, 'tiny-woods', { seed: 2211 });
    await page.evaluate(() => {
        for (const id of ['oran_berry', 'reviver_seed', 'blast_seed']) (window as any).__pmdTestApi.addToRunInventory(id, 1);
    });
    const start = page.locator('app-touch-controls button', { hasText: 'START' });
    await page.waitForFunction(() => (window as any).__pmdTestApi.dungeonState().phase === 'player');
    await start.tap();
    await largest(true);
    await row(/^\s*Items/).tap();
    // The tap leaves the cursor on the row that comes up under it.
    await page.keyboard.press('Home');
    await expect(sheet.locator('app-bag-holder').first()).toContainText('Held by Charmander');
    await expectNamesWhole(page, 'Items', ':is(app-bag-row .name, app-bag-holder .words)', 3, true);
    await page.setViewportSize(PHONES[0]);
    await out.tap();
    await row(/^\s*Moves/).tap();
    await row(/^\s*Reorder moves/).tap();
    await expectNamesWhole(page, 'Reorder moves', '.reorder-pick .move-name', 4);
    await out.tap();
    await out.tap();
    await out.tap();
    await largest(false);

    // Sideways, with the log open: nothing of the menu is under it.
    await page.setViewportSize({ width: 844, height: 390 });
    const log = page.locator('.chat-panel.compact-log');
    const folded = page.locator('.log-rest');
    await expect(log.or(folded).first()).toBeVisible();
    if (await folded.isVisible()) await folded.tap();
    await expect(log).toBeVisible();
    await start.tap();
    const menu = page.locator('app-dungeon-ground-menu .ground-menu');
    await expect(menu.locator('.menu-title')).toContainText('Actions');
    /** Whose the points are where the log and the menu cross. */
    const crossing = () => page.evaluate(() => {
        const of = (selector: string) => document.querySelector(selector)!;
        const [logBox, menuBox] = ['.chat-panel.compact-log', 'app-dungeon-ground-menu .ground-menu'].map(s => of(s).getBoundingClientRect());
        const [left, right] = [Math.max(logBox.left, menuBox.left), Math.min(logBox.right, menuBox.right)];
        const [top, bottom] = [Math.max(logBox.top, menuBox.top), Math.min(logBox.bottom, menuBox.bottom)];
        const owners: string[] = [];
        for (let x = left + 4; x < right - 2; x += 8) {
            for (let y = top + 4; y < bottom - 2; y += 8) {
                const hit = document.elementFromPoint(x, y);
                owners.push(hit?.closest('.ground-menu') ? 'menu' : hit?.closest('.chat-panel') ? 'log' : `${hit?.tagName}`);
            }
        }
        return [...new Set(owners)];
    });
    await expect.poll(crossing, { message: 'where the open log and the menu cross' }).toEqual(['menu']);
    await start.tap();
    await expect(menu).toHaveCount(0);
    // Closed, the log takes a tap again.
    await expect.poll(() => log.evaluate(el => {
        const box = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2));
    })).toBe(true);
});
