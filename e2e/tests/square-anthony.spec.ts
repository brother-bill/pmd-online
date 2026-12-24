import type { CDPSession, Page, Locator } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { plainStoryText } from '../helpers/tutorial-story';
import { waitForPlayerControl } from '../helpers/walk';
import EN from '../../public/i18n/en.json';

const NPC = 'npc:HubWorldScene:anthony-hater';
const CHOICE = 'spine.square-anthony-name';
const LEGACY = 'spine.awakening-anthony';
const COPY = EN.story.square.townsfolk['anthony-hater'];

interface StoryRecord {
    choices: Record<string, string>;
}
interface AnthonyApi {
    openDistrictStation(key: string): Promise<boolean>;
    getStoryRecord(): Promise<StoryRecord | null>;
}

function choices(page: Page): Promise<Record<string, string>> {
    return page.evaluate(async () => {
        const api = (window as unknown as { __pmdTestApi: AnthonyApi }).__pmdTestApi;
        return (await api.getStoryRecord())?.choices ?? {};
    });
}

/** Existing real NPC route: openDebugStation → interactWith → actual dialogue/queue.
 * This deliberately checks the conversation, not a walk. Its native prompt
 * geometry and sprite uniqueness are pinned by the real square-pois unit seam. */
function interact(page: Page): Promise<boolean> {
    return page.evaluate(key =>
        (window as unknown as { __pmdTestApi: AnthonyApi }).__pmdTestApi.openDistrictStation(key), NPC);
}

async function readAndClose(dialog: Locator, text: string): Promise<void> {
    await expect(dialog.locator('.story-line:not(.story-line-sizer)')).toHaveText(plainStoryText(text));
    const next = dialog.getByRole('button', { name: EN.story.box.advance, exact: true });
    await expect(next).toHaveClass(/\bready\b/);
    // Its ready chevron animates; keyboard activation exercises the actual
    // focused button without waiting for that visual animation to settle.
    await next.press('Enter');
    await expect(dialog).toBeHidden();
}

test.describe.configure({ mode: 'serial' });

test('the square Anthony neighbour owns real replies, its cycle and saved answers', async ({ game }) => {
    // Retain the shared suite's original 90s/retries 0; no test timeout override,
    // fixed sleeps, direct story writes, synthetic choices or account traffic.
    const { page } = game;
    await game.skipWithoutAssets();
    await waitForPlayerControl(page);
    const before = await choices(page);
    const dialog = page.locator('app-story-text-dialog');

    const no = interact(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.story-line:not(.story-line-sizer)')).toHaveText(plainStoryText(COPY['1']));
    const noButton = dialog.getByRole('button', { name: COPY['1-opt'].no, exact: true });
    const yesButton = dialog.getByRole('button', { name: COPY['1-opt'].yes, exact: true });
    await expect(noButton).toBeVisible();
    await expect(yesButton).toBeVisible();
    await noButton.click();
    await readAndClose(dialog, COPY.reply.no);
    expect(await no).toBe(true);
    await waitForPlayerControl(page);
    expect((await choices(page))[CHOICE]).toBe('no');

    for (const line of [COPY['2'], COPY['3']]) {
        const speaking = interact(page);
        await expect(dialog).toBeVisible();
        await expect(dialog.locator('.choice-option')).toHaveCount(0);
        await readAndClose(dialog, line);
        expect(await speaking).toBe(true);
        await waitForPlayerControl(page);
        expect((await choices(page))[CHOICE]).toBe('no');
    }

    const yes = interact(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.story-line:not(.story-line-sizer)')).toHaveText(plainStoryText(COPY['1']));
    await expect(yesButton).toBeVisible();
    await yesButton.click();
    await expect(dialog.locator('.story-line:not(.story-line-sizer)')).toHaveText(plainStoryText(COPY.reply.yes));
    await test.info().attach('Snubbull Anthony yes reply', {
        body: await page.screenshot(), contentType: 'image/png',
    });
    await readAndClose(dialog, COPY.reply.yes);
    expect(await yes).toBe(true);
    await waitForPlayerControl(page);
    const after = await choices(page);
    expect(after[CHOICE]).toBe('yes');
    // The existing observation API can read but cannot seed an old yes save.
    // Its actual one-extra-greeting behavior is covered by the real host units;
    // this browser case proves the NPC never rewrites the legacy answer.
    expect(after[LEGACY]).toBe(before[LEGACY]);
    await test.info().attach('Anthony saved choices', {
        body: JSON.stringify({ before, after }, null, 2), contentType: 'application/json',
    });
});

/**
 * The same question on the phone that reported it frozen (384x667, upright,
 * 2026-12-22), answered with the on-screen buttons alone. The box's backdrop
 * lies over the whole touch deck, so what only a browser shows is that a real
 * finger on A or the stick still reaches it: hit testing through the
 * backdrop, and the touch, pointer and mouse events one finger makes. The
 * rules are `touch-deck-question.spec.ts`'s.
 */
test.describe('on a phone', () => {
    // A new visit, so his first line is the question again.
    test.use({ resetOptions: { rebuild: true } });

    test('phone: the on-screen A and stick answer the question', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();
        await page.setViewportSize({ width: 384, height: 667 });
        const cdp: CDPSession = await page.context().newCDPSession(page);
        const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: { x: number; y: number }) =>
            cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] });
        const centre = async (selector: string): Promise<{ x: number; y: number }> => {
            const box = await page.locator(selector).boundingBox();
            if (!box) throw new Error(`${selector} is not on screen`);
            return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        };
        try {
            await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
            await expect(page.locator('app-touch-controls .face-a')).toBeVisible();
            await waitForPlayerControl(page);
            const dialog = page.locator('app-story-text-dialog');
            const line = dialog.locator('.story-line:not(.story-line-sizer)');
            const options = dialog.locator('.choice-option');
            const pressA = async () => {
                const at = await centre('app-touch-controls .face-a');
                await touch('touchStart', at);
                await touch('touchEnd');
            };

            const talk = interact(page);
            await expect(options).toHaveCount(2);
            await expect(options.nth(0)).toBeFocused();
            const stick = await centre('app-touch-controls .stick-base');
            await touch('touchStart', stick);
            await touch('touchMove', { x: stick.x, y: stick.y + 60 });
            await expect(options.nth(1)).toBeFocused();
            await touch('touchEnd');
            await pressA();
            await expect(line).toHaveText(plainStoryText(COPY.reply.yes));
            await expect(dialog.locator('.advance-hint')).toHaveClass(/\bready\b/);
            await pressA();
            await expect(dialog).toBeHidden();
            expect(await talk).toBe(true);
            await waitForPlayerControl(page);
            expect((await choices(page))[CHOICE]).toBe('yes');
        } finally {
            await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
            await cdp.detach();
        }
    });
});
