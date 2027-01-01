import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { nextFrame } from '../helpers/walk';

/**
 * A held Enter sells ONE thing, and Sell all asks before it sells the rest.
 *
 * A held key used to sell copy after copy; the last one takes the item off
 * the shelf and focus moves to the next, where the key went on repeating and
 * sold that too, until the bag was empty.
 *
 * A BROWSER test because the click is the browser's: Chromium clicks the
 * focused button on every repeat of a held Enter, on whichever button focus
 * has reached by then, and jsdom does neither. The other lists and the pad
 * are unit specs (`dialog-held-confirm.spec.ts`).
 */

const KINDS = ['oran_berry', 'apple', 'pecha_berry', 'cheri_berry', 'sleep_seed'];
const COPIES = 3;
/** Four repeats for every copy in the bag: enough to empty it. */
const REPEATS = 40;

async function bagOf(page: Page): Promise<Record<string, number>> {
    const bag: { itemId: string; qty: number }[] = await page.evaluate(() => (window as any).__pmdTestApi.getBag());
    return Object.fromEntries(bag.map(row => [row.itemId, row.qty]));
}

/** Playwright marks every keydown after the first as a repeat until the key is let go. */
async function hold(page: Page, key: string): Promise<void> {
    for (let i = 0; i <= REPEATS; i++) {
        await page.keyboard.down(key);
        await nextFrame(page);
    }
    await page.keyboard.up(key);
}

test('a held Enter, Space or F at the Sell shelf sells one, and Sell all asks', async ({ game }) => {
    await game.skipWithoutAssets();
    const { page } = game;
    await page.evaluate(async ({ kinds, copies }) => {
        for (const kind of kinds) await (window as any).__pmdTestApi.addToBag(kind, copies);
    }, { kinds: KINDS, copies: COPIES });
    const before = await bagOf(page);
    for (const kind of KINDS) expect(before[kind], kind).toBeGreaterThanOrEqual(COPIES);

    await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('shop'));
    const shop = page.getByRole('dialog', { name: 'Kecleon Shop' });
    await shop.getByRole('tab', { name: 'Sell' }).click();
    const cell = shop.getByRole('gridcell').getByRole('button').first();
    await cell.focus();

    // Held on the item: it opens, and nothing is sold.
    await hold(page, 'Enter');
    const sell = shop.getByRole('button', { name: /^sell (?!all )/i });
    await expect(sell).toBeFocused();
    expect(await bagOf(page)).toEqual(before);

    // Held on Sell: one copy.
    await hold(page, 'Enter');
    const one = await bagOf(page);
    const touched = Object.keys(before).filter(kind => one[kind] !== before[kind]);
    expect(touched).toHaveLength(1);
    expect(one[touched[0]]).toBe(before[touched[0]] - 1);

    // Held on Sell all: the question, on No, which the held key does not answer.
    const all = shop.getByRole('button', { name: /^sell all /i });
    const question = page.getByRole('alertdialog');
    const no = question.getByRole('button', { name: 'Not now' });
    await all.focus();
    await hold(page, 'Enter');
    await expect(question).toContainText(`×${one[touched[0]]} for `);
    await expect(no).toBeFocused();
    expect(await bagOf(page)).toEqual(one);
    // No, by a new press: nothing sold. Yes: every copy of that kind, and no other.
    await page.keyboard.press('Enter');
    await expect(question).toBeHidden();
    expect(await bagOf(page)).toEqual(one);
    await all.click();
    await question.getByRole('button', { name: 'Sell' }).click();
    await expect.poll(() => bagOf(page)).toEqual(Object.fromEntries(Object.entries(one).filter(([kind]) => kind !== touched[0])));
    const after = await bagOf(page);

    // Space presses once, on its release; F is one press, one sale.
    await cell.focus();
    await hold(page, ' ');
    expect(await bagOf(page)).toEqual(after);
    await cell.focus();
    await hold(page, 'f');
    const last = await bagOf(page);
    const sold = Object.keys(after).filter(kind => last[kind] !== after[kind]);
    expect(sold).toHaveLength(1);
    expect(last[sold[0]]).toBe(after[sold[0]] - 1);
});
