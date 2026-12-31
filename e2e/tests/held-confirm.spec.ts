import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { nextFrame } from '../helpers/walk';

/**
 * A held Enter sells copies of ONE thing.
 *
 * Selling the last copy takes the item off the shelf and focus moves to the
 * next one. A held key goes on repeating there, and it used to open that item
 * and sell it, and the one after it, until the bag was empty.
 *
 * A BROWSER test because the click is the browser's: Chromium clicks the
 * focused button on every repeat of a held Enter, on whichever button focus
 * has reached by then, and jsdom does neither. The other lists and the pad
 * are unit specs (`dialog-held-confirm.spec.ts`).
 */

const KINDS = ['oran_berry', 'apple', 'pecha_berry', 'cheri_berry', 'sleep_seed'];
const COPIES = 2;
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

test('a held Enter, Space or F at the Sell shelf never goes on to the next item', async ({ game }) => {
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
    const sell = shop.getByRole('button', { name: /^sell /i });
    await expect(sell).toBeFocused();
    expect(await bagOf(page)).toEqual(before);

    // Held on Sell: every copy of that one kind, and no other.
    await hold(page, 'Enter');
    const after = await bagOf(page);
    const touched = Object.keys(before).filter(kind => after[kind] !== before[kind]);
    expect(touched).toHaveLength(1);
    expect(after[touched[0]]).toBeUndefined();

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
