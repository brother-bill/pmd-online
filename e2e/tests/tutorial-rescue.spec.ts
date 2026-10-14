import { test, expect } from '../helpers/fixtures';
import { HUB_ENTRY_BEATS, enterRoad, waitForFloor } from '../helpers/boot';
import { takeTurn } from '../helpers/dungeon-turn';
import { nextFrame, walkIntoExit } from '../helpers/walk';
import { TUTORIAL_REWARD } from '../../src/app/shared/config/tutorial.config';
import { getItemDef } from '../../src/app/shared/config/item-registry';
import type { Page } from '@playwright/test';

async function readStory(page: Page): Promise<void> {
    const box = page.locator('app-story-text-dialog');
    for (let line = 0; line < 100 && await box.isVisible(); line++) {
        const advance = box.getByRole('button', { name: 'Continue', exact: true });
        await expect(advance).toHaveClass(/ready/);
        await advance.click();
        await nextFrame(page);
    }
    await expect(box).toBeHidden();
}

/** Recompute from the live tiles each turn, including the Partner's occupied tile. */
async function towardStairs(page: Page): Promise<string | null> {
    return page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        const state = api.dungeonState();
        const start = state.player.position;
        const goal = api.stairs().find((stairs: { hidden: boolean }) => !stairs.hidden);
        if (!goal) throw new Error('the tutorial floor has no stairs');
        const blocked = new Set(state.allies.map((a: { x: number; y: number }) => `${a.x},${a.y}`));
        const seen = new Set([`${start.x},${start.y}`]);
        const queue = [{ ...start, first: '' }];
        const steps = [
            { key: 'ArrowRight', x: 1, y: 0 }, { key: 'ArrowDown', x: 0, y: 1 },
            { key: 'ArrowLeft', x: -1, y: 0 }, { key: 'ArrowUp', x: 0, y: -1 },
        ];
        for (let i = 0; i < queue.length; i++) {
            const at = queue[i];
            if (at.x === goal.x && at.y === goal.y) return at.first;
            for (const step of steps) {
                const pos = { x: at.x + step.x, y: at.y + step.y };
                const id = `${pos.x},${pos.y}`;
                if (seen.has(id) || blocked.has(id)) continue;
                seen.add(id);
                if (api.tileAt(pos.x, pos.y)?.walkableForLeader) {
                    queue.push({ ...pos, first: at.first || step.key });
                }
            }
        }
        return null;
    });
}

test('the solo plea rescues the child and pays the tutorial reward on return', async ({ game }) => {
    await game.skipWithoutAssets();
    const page = game.page;
    // Reset has no Partner, so the plea stays due until we return with one.
    await game.reset({ beats: [...HUB_ENTRY_BEATS.filter(beat => String(beat) !== 'act1.tutorial'), 'home.arrival'] });
    await page.evaluate(() => (window as any).__pmdTestApi.recruitPartner('Pikachu'));
    const before = await page.evaluate(() => (window as any).__pmdTestApi.getProfile());
    await enterRoad(page, 'south', 'DistrictSouthScene');
    await walkIntoExit(page, 'ArrowUp', 'HubWorldScene');
    const dialog = page.locator('app-story-text-dialog');
    await expect(dialog).toBeVisible();
    const go = page.getByRole('button', { name: "Let's go.", exact: true });
    for (let line = 0; line < 6; line++) {
        const advance = dialog.getByRole('button', { name: 'Continue', exact: true });
        await expect(advance).toHaveClass(/ready/);
        await advance.click();
    }
    await expect(go).toBeVisible();
    await go.click();
    await waitForFloor(page, false);
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.tutorialState()?.plan?.items.length)).toBe(3);
    await expect(dialog).toBeVisible();
    await readStory(page);
    // Wildlife is already covered by the tutorial floor specs; this browser
    // path checks the input, room transition, dialogue and durable rewards.
    await page.evaluate(() => (window as any).__pmdTestApi.clearEnemies());
    for (let turn = 0; turn < 200; turn++) {
        if (await page.evaluate(() => (window as any).__pmdTestApi.tutorialState()?.floor === 2)) break;
        await readStory(page);
        const key = await towardStairs(page);
        expect(key).toBeTruthy();
        const lastStep = await page.evaluate(() => {
            const api = (window as any).__pmdTestApi;
            const pos = api.dungeonState().player.position;
            const stairs = api.stairs().find((tile: { hidden: boolean }) => !tile.hidden);
            return Math.abs(pos.x - stairs.x) + Math.abs(pos.y - stairs.y) === 1;
        });
        if (lastStep) {
            // The floor rebuild resets its counter; wait for the next floor
            // rather than asking takeTurn to observe the outgoing counter.
            await page.keyboard.press(key!);
            break;
        }
        await takeTurn(page, async () => {
            await readStory(page);
            await page.keyboard.press(key!);
        });
        await nextFrame(page);
    }
    await page.waitForFunction(() => (window as any).__pmdTestApi.tutorialState()?.floor === 2);
    await waitForFloor(page);
    // The authored room puts the approach two tiles right of the spawn.
    await takeTurn(page, () => page.keyboard.press('ArrowRight'));
    await takeTurn(page, () => page.keyboard.press('ArrowRight'));
    await expect(dialog).toBeVisible();
    // Stop at the room's last line so this reader cannot consume the hub thanks.
    for (let line = 0; line < 7; line++) {
        const advance = dialog.getByRole('button', { name: 'Continue', exact: true });
        await expect(advance).toHaveClass(/ready/);
        await advance.click();
    }
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'HubWorldScene');
    await expect(dialog).toBeVisible();
    // Both staged thankers speak before any of the five paid rewards.
    for (let line = 0; line < 5; line++) {
        expect(await page.evaluate(async () => (await (window as any).__pmdTestApi.getStoryRecord())?.beats?.['spine.act1.tutorial'])).not.toBe(true);
        const advance = dialog.getByRole('button', { name: 'Continue', exact: true });
        await expect(advance).toHaveClass(/ready/);
        await advance.click();
    }
    const handouts = [
        `${TUTORIAL_REWARD.money} Poké`, `${TUTORIAL_REWARD.rp} rank points`,
        ...TUTORIAL_REWARD.materials.map(material => `${getItemDef(material.itemId)!.name} x${material.qty}`),
    ];
    for (const reward of handouts) {
        await expect(dialog).toContainText(reward);
        expect(await page.evaluate(async () => (await (window as any).__pmdTestApi.getStoryRecord())?.beats?.['spine.act1.tutorial'])).not.toBe(true);
        const accept = dialog.getByRole('button', { name: 'Continue', exact: true });
        await expect(accept).toHaveClass(/ready/);
        await accept.click();
    }
    await expect(dialog).toBeHidden();
    await expect.poll(() => page.evaluate(async () => (await (window as any).__pmdTestApi.getStoryRecord())?.beats?.['spine.act1.tutorial'])).toBe(true);
    const result = await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        return { profile: await api.getProfile(), items: [...await api.bagContents(), ...await api.storageContents()] };
    });
    expect(result.profile.money).toBe(before.money + TUTORIAL_REWARD.money);
    expect(result.profile.rankPoints).toBe(before.rankPoints + TUTORIAL_REWARD.rp);
    for (const material of TUTORIAL_REWARD.materials) {
        const qty = result.items.filter((row: { itemId: string }) => row.itemId === material.itemId)
            .reduce((total: number, row: { qty: number }) => total + row.qty, 0);
        expect(qty).toBe(material.qty);
    }
});
