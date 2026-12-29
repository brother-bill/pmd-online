import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { installVirtualPad, restoreVirtualPad } from '../helpers/kitchen-input';

test.describe.configure({ mode: 'serial' });
const api = (page: Page, fn: string, ...args: unknown[]) =>
    page.evaluate(([fn, args]) => (window as any).__pmdTestApi[fn as string](...(args as unknown[])), [fn, args] as const);

const setA = (page: Page, down: boolean) => page.evaluate(down => {
    const b = (window as any).__kitchenPad.buttons[0];
    b.pressed = down; b.touched = down; b.value = down ? 1 : 0;
}, down);

type Hold = (page: Page) => Promise<void>;
type Input = { down: Hold; up: Hold };
const inputs: Record<string, Input> = {
    'A': {
        down: async page => { await setA(page, true); await page.waitForTimeout(3000); },
        up: async page => { await setA(page, false); await page.waitForTimeout(200); },
    },
    'Enter': {
        down: async page => { for (let i = 0; i < 25; i++) { await page.keyboard.down('Enter'); await page.waitForTimeout(60); } },
        up: async page => { await page.keyboard.up('Enter'); await page.waitForTimeout(200); },
    },
};
const focused = (page: Page) => page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    return `${el?.className.split(' ').filter(c => /swap|action|icon|close/.test(c)).join('.')} "${el?.getAttribute('aria-label') ?? el?.textContent?.trim()}"`;
});
const bag = async (page: Page) => (await api(page, 'bagContents') as any[]).filter(r => /scizor|charm|armlet/.test(r.itemId)).map(r => `${r.itemId}x${r.qty}`).join(' ');

for (const [name, input] of Object.entries(inputs)) {
    test(`swap shop, held ${name}`, async ({ game }) => {
        const { page } = game;
        await page.evaluate(() => { const a = (window as any).__pmdTestApi; return a.arrange(async () => { await a.addToBag('scizor_wing', 3); await a.addToBag('scizor_card', 3); }); });
        await installVirtualPad(page);
        try {
            await api(page, 'openHubStation', 'swapshop');
            const row = page.locator('.pmd-dialog-pane .swap-row').first();
            await row.focus();
            console.log(`[swap ${name}] before      `, await bag(page), '| focus', await focused(page));
            await input.down(page);
            console.log(`[swap ${name}] held        `, await bag(page), '| focus', await focused(page));
            await input.up(page);
            await input.down(page);
            console.log(`[swap ${name}] fresh, held `, await bag(page), '| focus', await focused(page));
            await input.up(page);
            await input.down(page);
            console.log(`[swap ${name}] third, held `, await bag(page), '| focus', await focused(page));
            await input.up(page);
        } finally { await restoreVirtualPad(page); }
    });
    test(`residents, held ${name}`, async ({ game }) => {
        const { page } = game;
        await page.evaluate(() => { const a = (window as any).__pmdTestApi; return a.arrange(async () => { for (const s of ['Pikachu', 'Eevee', 'Mudkip', 'Torchic']) await a.addToRoster(s); await a.setHomeTier(4); }); });
        await installVirtualPad(page);
        const count = () => page.locator('.pmd-dialog-pane [role="tab"]').allInnerTexts();
        try {
            await api(page, 'openResidentsDialog');
            const tab = page.locator('.pmd-dialog-pane [role="tab"]').nth(1);
            await tab.click();
            const cell = page.locator('.pmd-dialog-pane .grid [role="gridcell"] button').first();
            await cell.focus();
            console.log(`[home ${name}] before      `, await count(), '| focus', await focused(page));
            await input.down(page);
            console.log(`[home ${name}] held        `, await count(), '| focus', await focused(page));
            await input.up(page);
            await input.down(page);
            console.log(`[home ${name}] fresh, held `, await count(), '| focus', await focused(page));
            await input.up(page);
            await page.locator('.pmd-dialog-pane [role="tab"]').first().click();
            await cell.focus();
            console.log(`[home ${name}] here, before`, await count(), '| focus', await focused(page));
            await input.down(page);
            console.log(`[home ${name}] here, held  `, await count(), '| focus', await focused(page));
            await input.up(page);
        } finally { await restoreVirtualPad(page); }
    });
}
test('done', () => { expect(1).toBe(1); });
