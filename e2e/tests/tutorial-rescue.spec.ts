import { test, expect } from '../helpers/fixtures';
import { HUB_ENTRY_BEATS, assetsReachable, openApp, enterRoad, waitForFloor } from '../helpers/boot';
import { takeTurn } from '../helpers/dungeon-turn';
import { nextFrame, waitForPlayerControl, walkIntoExit } from '../helpers/walk';
import { TUTORIAL_REWARD } from '../../src/app/shared/config/tutorial.config';
import { getItemDef } from '../../src/app/shared/config/item-registry';
import type { Page } from '@playwright/test';


/**
 * Use the current Continue to finish its typewriter, then acknowledge that
 * same rendered line. Observe its replacement or the next typing generation.
 *
 * A prompt line's typing replaces Continue with its replies. A locator would
 * then wait for some later dialog's Continue, and Enter on a visible choice
 * picks its default reply. So the box, line and button are captured once, and
 * a choice, a retired box or a changed line returns without any input.
 */
async function advanceReadyLine(page: Page): Promise<void> {
    const scene = await page.evaluate(() => (window as any).__pmdTestApi.currentScene());
    // The beach cutscene can close its story box while actors are staged. Wait
    // on the rendered owner or scene transition, yielding a frame each time;
    // the test's existing 90s case budget remains the outer bound.
    while (true) {
        const state = await page.evaluate(previous => {
            if ((window as any).__pmdTestApi.currentScene() !== previous) return 'scene';
            const box = document.querySelector('app-story-text-dialog');
            if (!box) return 'waiting';
            if (box.querySelector('.choice-option')) return 'choice';
            return box.querySelector('button.advance-hint') ? 'input' : 'waiting';
        }, scene);
        if (state === 'scene' || state === 'choice') return;
        if (state === 'input') break;
        await nextFrame(page);
    }
    const owner = await page.evaluateHandle(() => {
        const box = document.querySelector('app-story-text-dialog');
        const line = box?.querySelector('.story-line-sizer') ?? null;
        return { box, line, before: line?.getAttribute('data-text') ?? null,
            button: box?.querySelector('button.advance-hint') ?? null };
    });
    const buttonHandle = await owner.getProperty('button');
    const button = buttonHandle.asElement();
    // progressed: this Continue no longer owns this line (choice, new line,
    // retired or idle box). ready: it owns it and the line finished typing.
    const state = () => owner.evaluate(({ box, line, before, button: input }) => {
        const progressed = !box?.isConnected || document.querySelector('app-story-text-dialog') !== box ||
            !line?.isConnected || box.querySelector('.story-line-sizer') !== line ||
            line.getAttribute('data-text') !== before || !!box.querySelector('.choice-option') ||
            !input?.isConnected || box.querySelector('button.advance-hint') !== input;
        return { progressed, ready: !progressed && input!.classList.contains('ready'), before };
    });
    try {
        expect((await state()).before).not.toBeNull();
        const pressOwned = async () => {
            try {
                // An ElementHandle never retargets a later Continue.
                await button!.press('Enter');
            } catch (error) {
                // A replacement can detach it during focus; that is progression.
                if (error instanceof Error && /not attached to the DOM/i.test(error.message) &&
                    (await state()).progressed) return;
                throw error;
            }
        };
        const first = await state();
        if (first.progressed) return;
        if (!first.ready) {
            // The product's first interaction completes the crawl. If typing
            // completed just before the key arrived, progression owns the result.
            await pressOwned();
            await expect.poll(async () => {
                const current = await state();
                return current.progressed || current.ready;
            }).toBe(true);
        }
        if ((await state()).progressed) return;
        expect((await state()).ready).toBe(true);
        await pressOwned();
        await expect.poll(async () => {
            const current = await state();
            // Consecutive identical lines can reuse every DOM node and text;
            // a ready line restarting its typewriter is a new generation too.
            return current.progressed || !current.ready;
        }).toBe(true);
    } finally {
        await buttonHandle.dispose();
        await owner.dispose();
    }
}

async function readStory(page: Page, journalRead: { value: boolean }): Promise<void> {
    const box = page.locator('app-story-text-dialog');
    for (let line = 0; line < 100; line++) {
        // A turn can queue a coach line before its asynchronous script opens
        // the dialog. Observe a real rendered frame and its actual input owner.
        await nextFrame(page);
        await expect.poll(async () => {
            if (await box.isVisible()) return true;
            return page.evaluate(() => {
                const api = (window as any).__pmdTestApi;
                const player = api.shopCheckoutDiagnostics()?.scene?.player;
                return !!player && !player.uiCaptured && api.playerPromptReady() &&
                    api.dungeonState().phase === 'player';
            });
        }).toBe(true);
        if (!(await box.isVisible())) {
            await expect(box).toBeHidden();
            return;
        }
        const read = box.getByRole('button', { name: 'Read Journal', exact: true });
        const advance = box.getByRole('button', { name: 'Continue', exact: true });
        await expect.poll(async () => await read.isVisible() ||
            await advance.evaluateAll(nodes => nodes.some(node => node.classList.contains('ready')))).toBe(true);
        if (await read.isVisible()) {
            await expect(box.getByRole('button', { name: 'Keep going', exact: true })).toBeVisible();
            if (journalRead.value) {
                await box.getByRole('button', { name: 'Keep going', exact: true }).click();
            } else {
                const originalUrl = page.url();
                await read.click();
                await expect(box).toBeHidden();
                const journal = page.locator('app-journal-dialog');
                await expect(journal).toBeVisible();
                await expect(journal.locator('#recruitment')).toBeInViewport();
                await expect(journal.getByRole('heading', { name: 'Recruitment & IQ', exact: true })).toBeVisible();
                expect(page.url()).toBe(originalUrl);
                expect(await page.evaluate(() => (window as any).__pmdTestApi.currentScene())).toBe('DungeonScene');
                await journal.getByRole('button', { name: 'Close Journal', exact: true }).click();
                await expect(journal).toBeHidden();
                journalRead.value = true;
            }
        } else await advanceReadyLine(page);
    }
    await expect(box).toBeHidden();
}

/** Recompute from live terrain; walking into a stationary Partner swaps places. */
async function towardStairs(page: Page): Promise<string | null> {
    return page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        const state = api.dungeonState();
        const start = state.player.position;
        const goal = api.stairs().find((stairs: { hidden: boolean }) => !stairs.hidden);
        if (!goal) throw new Error('the tutorial floor has no stairs');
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
                if (seen.has(id)) continue;
                seen.add(id);
                if (api.tileAt(pos.x, pos.y)?.walkableForLeader) {
                    queue.push({ ...pos, first: at.first || step.key });
                }
            }
        }
        return null;
    });
}

// COLD BOOT: only the real quiz/Partner writes prepare this save. No story
// beats manufacture a home or bypass the virgin beach-to-plea eligibility.
test('the virgin beach hands straight to the lost-child plea before any home welcome', async ({ page }) => {
    await openApp(page);
    test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');
    await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        await api.completeQuiz('Docile', 'Charmander');
        await api.recruitPartner('Pikachu');
    });
    await page.getByRole('option', { name: /^play$/i }).press('Enter');
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'BeachIntroScene');
    await expect(page.locator('app-story-text-dialog')).toBeVisible();
    const go = page.getByRole('button', { name: "Let's go.", exact: true });
    while (!(await go.isVisible())) await advanceReadyLine(page);
    await expect(go).toBeVisible();
    expect(await page.evaluate(() => (window as any).__pmdTestApi.currentScene())).toBe('HubWorldScene');
    const record = await page.evaluate(async () => (window as any).__pmdTestApi.getStoryRecord());
    expect(record.beats['spine.act1.awakening']).toBe(true);
    for (const beat of ['act1.tutorial', 'home.arrival', 'square.plot']) expect(record.beats[`spine.${beat}`]).not.toBe(true);
});

test('the solo plea rescues the child and pays the tutorial reward on return', async ({ game }) => {
    // The plot below stands on the Pikachu partner's friend area.
    await game.skipWithoutAssets(['feature/zone/energetic-forest.png']);
    const page = game.page;
    const journalRead = { value: false };
    // Reset has no Partner, so the plea stays due until we return with one.
    await game.reset({ beats: HUB_ENTRY_BEATS.filter(beat =>
        !['act1.tutorial', 'home.arrival', 'square.plot'].includes(String(beat))) });
    await page.evaluate(() => (window as any).__pmdTestApi.recruitPartner('Pikachu'));
    const before = await page.evaluate(() => (window as any).__pmdTestApi.getProfile());
    await enterRoad(page, 'south', 'DistrictSouthScene');
    // The scene key precedes the async walker and its keyboard controls.
    // A key pressed before those controls exist is never held by Phaser.
    await page.waitForFunction(() => !!(window as any).__pmdTestApi.playerPos());
    await waitForPlayerControl(page);
    await walkIntoExit(page, 'ArrowUp', 'HubWorldScene');
    const dialog = page.locator('app-story-text-dialog');
    await expect(dialog).toBeVisible();
    const go = page.getByRole('button', { name: "Let's go.", exact: true });
    for (let line = 0; line < 6 && !(await go.isVisible()); line++) {
        await advanceReadyLine(page);
    }
    await expect(go).toBeVisible();
    await go.click();
    await waitForFloor(page, false);
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.tutorialState()?.plan?.items.length)).toBe(3);
    await expect(dialog).toBeVisible();
    await readStory(page, journalRead);
    // Wildlife is already covered by the tutorial floor specs; this browser
    // path checks the input, room transition, dialogue and durable rewards.
    await page.evaluate(() => (window as any).__pmdTestApi.clearEnemies());
    let journalPromptTurns = 0;
    for (let turn = 0; turn < 200; turn++) {
        if (await page.evaluate(() => (window as any).__pmdTestApi.tutorialState()?.floor === 2)) break;
        await readStory(page, journalRead);
        const key = await towardStairs(page);
        expect(key).toBeTruthy();
        const lastStep = await page.evaluate(() => {
            const api = (window as any).__pmdTestApi;
            const pos = api.dungeonState().player.position;
            const stairs = api.stairs().find((tile: { hidden: boolean }) => !tile.hidden);
            return Math.abs(pos.x - stairs.x) + Math.abs(pos.y - stairs.y) === 1;
        });
        if (lastStep && !journalRead.value) {
            // The real coach owns one speaking slot per completed turn.
            // Spend a bounded real attack in place before leaving its room,
            // so earlier pickup hints cannot hide the Journal acceptance.
            expect(journalPromptTurns).toBeLessThan(8);
            await takeTurn(page, () => page.keyboard.press('Space'));
            journalPromptTurns++;
            continue;
        }
        if (lastStep) {
            // The floor rebuild resets its counter; wait for the next floor
            // rather than asking takeTurn to observe the outgoing counter.
            await page.keyboard.press(key!);
            break;
        }
        await takeTurn(page, async () => {
            await readStory(page, journalRead);
            await page.keyboard.press(key!);
        });
        await nextFrame(page);
    }
    expect(journalRead.value, 'the actual tutorial hint opened its recruitment chapter').toBe(true);
    await page.waitForFunction(() => (window as any).__pmdTestApi.tutorialState()?.floor === 2);
    await waitForFloor(page);
    // The authored room puts the approach two tiles right of the spawn.
    await takeTurn(page, () => page.keyboard.press('ArrowRight'));
    await takeTurn(page, () => page.keyboard.press('ArrowRight'));
    await expect(dialog).toBeVisible();
    // Stop at the room's last line so this reader cannot consume the hub thanks.
    for (let line = 0; line < 7; line++) {
        await advanceReadyLine(page);
    }
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'HubWorldScene');
    await expect(dialog).toBeVisible();
    // Both staged thankers speak before any of the five paid rewards.
    for (let line = 0; line < 5; line++) {
        expect(await page.evaluate(async () => (await (window as any).__pmdTestApi.getStoryRecord())?.beats?.['spine.act1.tutorial'])).not.toBe(true);
        await advanceReadyLine(page);
    }
    const handouts = [
        `${TUTORIAL_REWARD.money} Poké`, `${TUTORIAL_REWARD.rp} rank points`,
        ...TUTORIAL_REWARD.materials.map(material => `${getItemDef(material.itemId)!.name} x${material.qty}`),
    ];
    for (const reward of handouts) {
        await expect(dialog).toContainText(reward);
        expect(await page.evaluate(async () => (await (window as any).__pmdTestApi.getStoryRecord())?.beats?.['spine.act1.tutorial'])).not.toBe(true);
        await advanceReadyLine(page);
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
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'PlotScene');
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.plotBase()?.houseDrawn)).toBe(true);
    // The ground follows the PARTNER, the tent the hero (owner 2026-10-13):
    // the Charmander hero's tent, pitched in the Pikachu partner's forest.
    const base = await page.evaluate(() => (window as any).__pmdTestApi.plotBase());
    expect(base.terrain).toBe('energetic-forest');
    expect(base.house).toBe('tent_charmander');
    await expect(dialog).toBeVisible();
    // This is the real staged welcome, not a stamped home.arrival fixture.
    for (let line = 0; line < 8; line++) {
        const welcomed = await page.evaluate(async () => (await (window as any).__pmdTestApi.getStoryRecord())?.beats?.['spine.home.arrival']);
        if (welcomed) break;
        await advanceReadyLine(page);
    }
    await expect.poll(() => page.evaluate(async () => (await (window as any).__pmdTestApi.getStoryRecord())?.beats?.['spine.home.arrival'])).toBe(true);
    await waitForPlayerControl(page);
    // Reload takes the same owned home without repeating intro or tutorial.
    await openApp(page);
    await page.getByRole('option', { name: /^play$/i }).press('Enter');
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'PlotScene');
    await waitForPlayerControl(page);
    await expect(dialog).toBeHidden();
});
