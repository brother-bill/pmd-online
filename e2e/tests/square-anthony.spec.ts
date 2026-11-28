import type { Page, Locator } from '@playwright/test';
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
