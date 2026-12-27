import type { Page } from '@playwright/test';

/** Eight different items, so every quick slot holds one. */
export const EIGHT_ITEMS = ['oran_berry', 'reviver_seed', 'max_elixir', 'sitrus_berry', 'pecha_berry', 'luminous_orb', 'iron_thorn', 'sleep_seed'] as const;

/** On a floor: `EIGHT_ITEMS` in the bag and in the eight quick slots, in order. */
export async function fillQuickSlots(page: Page): Promise<void> {
    await page.evaluate(async items => {
        const api = (window as any).__pmdTestApi;
        for (const [slot, item] of items.entries()) {
            api.grantRunItems(item, 1);
            await api.assignQuickSlot(slot, item);
        }
    }, EIGHT_ITEMS);
}
