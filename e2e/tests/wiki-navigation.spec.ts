import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { OPEN_APP_DEADLINE_MS } from '../helpers/boot-stall';

// COLD BOOT (takes Playwright's own `{ page }`, not the shared `{ game }`):
// the subject is the public /wiki reader, which boots no game, so a page
// standing in the square has nothing to offer it.

async function reader(page: Page, fragment = ''): Promise<void> {
    // Public reader only: no account, game save or auth/provider hooks.
    // Optional discussion/health reads may report unavailable locally.
    await page.route('**/api/**', route => route.request().method() === 'GET'
        ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"message":"Unavailable in local reader acceptance"}' })
        : route.abort('blockedbyclient'));
    await page.goto('/wiki' + fragment, { waitUntil: 'load' });
    // `load` is only index.html and its first scripts (0.2s in): the app's
    // chunks, the dex and the reader's own come after it, so this is the rest
    // of a page boot and is bounded as one, not by the 10s an assertion gets.
    // On a runner 90% busy the reader was drawn 11.2s in (nightly 51552876743).
    await expect(page.locator('app-wiki')).toBeVisible({ timeout: OPEN_APP_DEADLINE_MS });
}
async function viewportOwned(page: Page): Promise<void> {
    await expect.poll(() => page.evaluate(() => {
        const host = document.querySelector('app-wiki');
        if (!host) return null;
        const rect = host.getBoundingClientRect();
        return { top: rect.top, height: rect.height, width: rect.width,
            viewportHeight: innerHeight, viewportWidth: innerWidth,
            documentScroll: document.scrollingElement?.scrollTop };
    })).toEqual({
        top: 0, height: page.viewportSize()?.height, width: page.viewportSize()?.width,
        viewportHeight: page.viewportSize()?.height, viewportWidth: page.viewportSize()?.width,
        documentScroll: 0,
    });
}
async function noStaticRing(page: Page, id: string): Promise<void> {
    await expect(page.locator('#' + id)).toBeFocused();
    expect(await page.locator('#' + id).evaluate(node => getComputedStyle(node).outlineStyle)).toBe('none');
}

test('direct patch notes and resize keep the full public reader on screen', { tag: '@smoke' }, async ({ page }) => {
    await reader(page, '#patch-notes');
    // Patch notes is a section with its own h2 since the comment tab went
    // (#2566, comments moved to Discord); the fragment lands on that heading.
    const heading = page.getByRole('heading', { name: 'Patch notes', exact: true });
    await expect(heading).toBeInViewport();
    await viewportOwned(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await viewportOwned(page);
    await expect(heading).toBeInViewport();
    await noStaticRing(page, 'patch-notes');
    await page.getByRole('link', { name: 'Back to top', exact: true }).last().click();
    await expect(page).toHaveURL(/#wiki-top$/);
    await viewportOwned(page);
    await expect(page.getByRole('heading', { name: 'How PMD Online works', exact: true })).toBeInViewport();
    await noStaticRing(page, 'wiki-top');
    await test.info().attach('public wiki full phone viewport after hash and resize', {
        body: await page.screenshot(), contentType: 'image/png',
    });
});

test('real keyboard fragment links, history and table focus remain accessible', async ({ page }) => {
    await reader(page);
    await noStaticRing(page, 'wiki-title');
    const link = page.locator('nav a[href="/wiki#battle"]');
    // Real keyboard focus/activation: programmatic focus enters the existing
    // link, then Enter follows its actual href and the production handler.
    await link.focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(link).toBeFocused();
    expect(await link.evaluate(node => getComputedStyle(node).outlineStyle)).toBe('solid');
    await link.press('Enter');
    await expect(page).toHaveURL(/#battle$/);
    await viewportOwned(page);
    await noStaticRing(page, 'battle');
    const back = page.locator('a.back-link').first();
    await back.focus(); await back.press('Enter');
    await expect(page).toHaveURL(/#wiki-top$/);
    await page.goBack();
    await expect(page).toHaveURL(/#battle$/);
    await viewportOwned(page);
    await expect(page.locator('#battle')).toBeInViewport();
    await page.goForward();
    await expect(page).toHaveURL(/#wiki-top$/);
    await viewportOwned(page);
    await noStaticRing(page, 'wiki-top');
    const table = page.locator('app-wiki .table-scroll[role="region"][tabindex="0"]')
        .filter({ has: page.locator('table') }).first();
    await expect(table).toHaveAttribute('aria-label', /.+/);
    await table.focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(table).toBeFocused();
    expect(await table.evaluate(node => getComputedStyle(node).outlineStyle)).toBe('solid');
});

// "Where Pokémon live" (owner 2026-12-02): the finder's tables are their own
// chunk, fetched only once the finder nears the screen, so the browser-only
// part is that split and the real keyboard through the controls. What it
// lists is `spawn-index.spec.ts`'s and `spawn-finder.component.spec.ts`'s.
// The reader's /api answers 503 here, so the connection banner is up; it is
// not the subject of the two pictures.
const HIDE_BANNER = 'app-connection-banner, lib-connection-health-banner { display: none !important; }';

test('the spawn finder fetches its tables on demand and finds Gabite by keyboard, desktop and phone', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await reader(page, '#where-pokemon-live');
    const finder = page.locator('app-wiki-spawn-finder');
    await expect(finder.getByRole('status')).toHaveText('Type a Pokémon’s name, or pick a type.');
    const search = finder.getByRole('searchbox', { name: /Pokémon name/ });
    await search.focus();
    await page.keyboard.type('Gabite');
    const card = finder.locator('article').first();
    await expect(card.locator('.card-title')).toContainText('Gabite');
    await expect(card.locator('.card-title')).toContainText('ガバイト');
    await expect(card.locator('caption')).toHaveText('Where Gabite lives');
    expect(await card.locator('tbody tr').count()).toBeGreaterThan(0);
    await expect(card.locator('.relatives')).toContainText('Garchomp:');
    await card.scrollIntoViewIfNeeded();
    await test.info().attach('finder: Gabite on a desktop', { body: await finder.screenshot({ style: HIDE_BANNER }), contentType: 'image/png' });

    // Tab from the search through the filters (type, recruitable) to the
    // card's Friend Area link (#2602), with its ring drawn, then its IQ skills
    // link and the first dungeon, and Enter opens its table.
    await search.focus();
    for (let i = 0; i < 3; i++) await page.keyboard.press('Tab');
    const friendArea = card.locator('.home a');
    await expect(friendArea).toBeFocused();
    expect(await friendArea.evaluate(node => getComputedStyle(node).outlineStyle)).not.toBe('none');
    await page.keyboard.press('Tab');
    await expect(card.locator('.iq a')).toBeFocused();
    await page.keyboard.press('Tab');
    const firstDungeon = card.locator('tbody th button').first();
    await expect(firstDungeon).toBeFocused();
    const dungeonName = (await firstDungeon.textContent())!.trim();
    await page.keyboard.press('Enter');
    await expect(finder.locator('caption')).toHaveText(`Pokémon in ${dungeonName}`);
    await expect(finder.locator('thead th[aria-sort="descending"]')).toContainText('How common');

    await page.setViewportSize({ width: 390, height: 844 });
    await finder.getByRole('button', { name: 'By Pokémon' }).click();
    await expect(card.locator('caption')).toHaveText('Where Gabite lives');
    const box = (await finder.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    await card.scrollIntoViewIfNeeded();
    await test.info().attach('finder: Gabite on a phone', { body: await finder.screenshot({ style: HIDE_BANNER }), contentType: 'image/png' });
});

// The move list (doc 101 §8 ticket 11): its own chunk, a link that lands on an
// opened move, the real keyboard, and rows that turn into blocks on a phone.
// What it lists and says is `move-list.component.spec.ts`'s.
test('a move link opens its move in the list, and the keyboard filters and opens another, desktop and phone', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await reader(page, '#moves?move=flamethrower');
    const list = page.locator('app-wiki-move-list');
    const linked = list.getByRole('button', { name: 'Flamethrower' });
    await expect(linked).toHaveAttribute('aria-expanded', 'true');
    await expect(linked).toBeFocused();
    await expect(linked).toBeInViewport();
    // Who learns it needs two more chunks and a pass over every learnset, so it
    // is the rest of the page's load, bounded as `reader` is. By attribute: a
    // role query reads this whole page's tree each poll, between those passes.
    const byTm = list.locator('[data-way="tm"]');
    await expect(byTm).toBeVisible({ timeout: OPEN_APP_DEADLINE_MS });
    await expect(byTm).toHaveAccessibleName(/^By TM: \d+ Pokémon$/);
    await test.info().attach('move list: a linked move on a desktop', { body: await page.screenshot({ style: HIDE_BANNER }), contentType: 'image/png' });

    await list.getByRole('button', { name: 'Clear the filters' }).press('Enter');
    await expect(list.getByRole('searchbox', { name: 'Name' })).toBeFocused();
    await page.keyboard.type('ember');
    await expect(list.getByRole('status')).toHaveText(/^Moves that match: \d+ of \d+\.$/);
    const ember = list.getByRole('button', { name: 'Ember', exact: true });
    await ember.focus();
    await page.keyboard.press('Space');
    await expect(ember).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Enter');
    await expect(ember).toHaveAttribute('aria-expanded', 'false');

    await page.setViewportSize({ width: 390, height: 844 });
    await viewportOwned(page);
    await ember.click();
    await expect(list.locator('[data-way="level"]')).toHaveAccessibleName(/^By level: \d+ Pokémon$/);
    expect(await list.evaluate(node => node.scrollWidth <= node.clientWidth), 'nothing scrolls sideways').toBe(true);
    // A block row is still a table row to a screen reader.
    await expect(list.getByRole('row').filter({ has: page.getByRole('button', { name: 'Ember', exact: true }) }).getByRole('cell', { name: 'Fire' })).toBeVisible();
    await test.info().attach('move list: an open move on a phone', { body: await page.screenshot({ style: HIDE_BANNER }), contentType: 'image/png' });
});

/**
 * A viewport screenshot with `part` at the top. The calculator sits inside
 * the reader's own scroll box, where an element screenshot only paints what
 * is on screen; and the API stub above trips the connection banner, which
 * is hidden for the picture alone.
 */
async function calculatorShot(page: Page, name: string, part: string): Promise<void> {
    await page.locator(`app-damage-calculator ${part}`).evaluate(node => node.scrollIntoView({ block: 'start' }));
    const hide = await page.addStyleTag({ content: 'app-connection-banner { visibility: hidden !important; }' });
    await test.info().attach(name, { body: await page.screenshot(), contentType: 'image/png' });
    await hide.evaluate(node => (node as Element).remove());
}

test('the damage calculator opens on a shared matchup, recomputes by keyboard and shows each step', async ({ page }) => {
    // A shared link: the reader lands on the section, and the calculator's
    // own chunk loads with the matchup the fragment carries.
    await reader(page, '#damage-calculator?a=pikachu&al=5&d=wingull&dl=3&m=thundershock&s=team');
    const calculator = page.locator('app-damage-calculator');
    await expect(calculator).toBeVisible();
    await expect(page.locator('#damage-calculator')).toBeInViewport();
    const range = calculator.locator('[data-calc="range"]');
    const steps = calculator.locator('[data-calc="steps"] li');
    await expect(range).toHaveText(/^\d+ to \d+ damage per hit$|^\d+ damage per hit$/);
    await expect(steps.first()).toHaveText('Move power: Thunder Shock has 40.');
    await expect(steps.filter({ hasText: /^Level term: 5 × 2 ÷ 5 \+ 2/ })).toHaveCount(1);
    await expect(steps.filter({ hasText: /^Type matchup: Electric against Water \/ Flying is ×1\.96/ })).toHaveCount(1);
    // Your team swinging: no layer after the spread, so its rolls ARE the range.
    const spread = (await steps.last().textContent()) ?? '';
    const [, low, high] = /run (\d+) to (\d+)/.exec(spread) ?? [];
    await expect(range).toHaveText(low === high ? `${low} damage per hit` : `${low} to ${high} damage per hit`);
    await calculatorShot(page, 'damage calculator, desktop: the form', '.calc-form');
    await calculatorShot(page, 'damage calculator, desktop: the result and the steps', '.calc-result');

    // The keyboard: a crit by Space on its checkbox, then Swap by Enter.
    const before = await range.textContent();
    await calculator.locator('[data-calc="critical"]').focus();
    await page.keyboard.press('Space');
    await expect(steps.filter({ hasText: 'Critical hit: ×1.5.' })).toHaveCount(1);
    await expect(range).not.toHaveText(before ?? '');
    const swap = calculator.locator('[data-calc="swap"]');
    await swap.focus();
    expect(await swap.evaluate(node => getComputedStyle(node).outlineStyle)).not.toBe('none');
    await page.keyboard.press('Enter');
    await expect(calculator.locator('[data-calc="attacker-species"]')).toHaveValue('Wingull');
    await expect(steps.filter({ hasText: /^The attacker is not on your team/ })).toHaveCount(1);
    await expect(steps.filter({ hasText: /^An enemy hitting your team/ })).toHaveCount(1);
    await expect(calculator.locator('[data-calc="share"]')).toHaveAttribute('href', /^\/wiki#damage-calculator\?a=wingull&al=3&d=pikachu&dl=5&m=\w+&s=foe&c=1$/);

    await page.setViewportSize({ width: 390, height: 844 });
    await viewportOwned(page);
    const width = await calculator.evaluate(node => node.scrollWidth <= node.clientWidth + 1);
    expect(width, 'nothing wider than a phone').toBe(true);
    await calculatorShot(page, 'damage calculator, phone: the result and the steps', '.calc-result');
});
