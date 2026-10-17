import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { HUB_ENTRY_BEATS, openApp, enterRoad, waitForFloor } from '../helpers/boot';
import { advanceReadyLine, readStory } from '../helpers/tutorial-story';
import { nextFrame, waitForPlayerControl, walkIntoExit } from '../helpers/walk';
import { takeTurn } from '../helpers/dungeon-turn';
import { collapseStacks } from '../../src/app/shared/lib/items/item-stacking';
import { bankedLevel } from '../../src/app/shared/lib/dungeon/progression/first-clear-cap';
import { TUTORIAL_REWARD } from '../../src/app/shared/config/tutorial.config';

test.describe.configure({ mode: 'serial' });

/**
 * Quiz/Partner writes are the only arrangement. No story/home/reward flags
 * are seeded. The real Beach warning, Partner welcome and reload route are
 * the subject. Shared page, on `game.freshSave` (`helpers/fixtures.ts`): a
 * wipe and a reload give it the never-quizzed save it used to buy with a
 * cold boot (until 2026-10-17), and the one page changes viewport rather
 * than buying another context per size.
 */
test('Beach cancel preserves its story; phone confirmation earns no quest reward and welcomes home once', async ({ game }) => {
    await game.skipWithoutAssets();
    await game.page.setViewportSize({ width: 1280, height: 960 });
    await game.freshSave(async page => {
        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.completeQuiz('Docile', 'Charmander');
            await api.recruitPartner('Pikachu');
        });
        const before = await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            return { profile: await api.getProfile(), bag: await api.bagContents(), storage: await api.storageContents() };
        });
        await page.getByRole('option', { name: /^play$/i }).press('Enter');
        await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'BeachIntroScene');
        const story = page.locator('app-story-text-dialog');
        await expect(story).toBeVisible();
        const line = story.locator('.story-line-sizer');
        const initialLine = await line.getAttribute('data-text');
        expect(initialLine).not.toBeNull();
        await story.getByRole('button', { name: 'Skip tutorial', exact: true }).click();
        const warning = page.getByRole('alertdialog');
        await expect(warning).toContainText(String(TUTORIAL_REWARD.money) + ' Poké');
        await expect(warning).toContainText(String(TUTORIAL_REWARD.rp) + ' RP');
        await expect(warning).toContainText('starter crafting materials');
        await expect(warning.getByRole('button', { name: 'Keep playing', exact: true })).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(warning).toBeHidden();
        expect(await page.evaluate(() => (window as any).__pmdTestApi.currentScene())).toBe('BeachIntroScene');
        expect(await line.getAttribute('data-text')).toBe(initialLine);
        expect(await page.evaluate(() => (window as any).__pmdTestApi.getStoryFlags())).not.toHaveProperty('tutorial-skipped', true);

        await page.setViewportSize({ width: 390, height: 844 });
        const skip = story.getByRole('button', { name: 'Skip tutorial', exact: true });
        await expect(skip).toBeInViewport();
        await skip.click();
        await expect(warning).toBeVisible();
        await warning.getByRole('button', { name: 'Skip tutorial', exact: true }).click();
        await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'PlotScene');
        await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.plotBase()?.houseDrawn)).toBe(true);
        expect(await page.evaluate(() => (window as any).__pmdTestApi.plotBase())).toMatchObject({
            terrain: 'energetic-forest', house: 'tent_charmander',
        });
        await expect(story).toBeVisible();
        for (let lines = 0; lines < 8; lines++) {
            if (await page.evaluate(async () => (await (window as any).__pmdTestApi.getStoryRecord())?.beats?.['spine.home.arrival'])) break;
            await advanceReadyLine(page);
        }
        await expect.poll(() => page.evaluate(async () => (await (window as any).__pmdTestApi.getStoryRecord())?.beats?.['spine.home.arrival'])).toBe(true);
        await waitForPlayerControl(page);
        await expect(story).toBeHidden();
        const after = await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            return { profile: await api.getProfile(), bag: await api.bagContents(),
                storage: await api.storageContents(), flags: await api.getStoryFlags() };
        });
        expect(after.profile.money).toBe(before.profile.money);
        expect(after.profile.rankPoints).toBe(before.profile.rankPoints);
        expect(after.bag).toEqual(before.bag);
        expect(after.storage).toEqual(before.storage);
        expect(after.flags['tutorial-skipped']).toBe(true);
        expect(after.flags['tutorial-skip-home-pending']).toBe(false);
        expect(after.flags['tutorial-reward-paid']).not.toBe(true);
        expect(after.flags['tutorial-child-found']).not.toBe(true);

        await page.setViewportSize({ width: 844, height: 390 });
        await openApp(page);
        await page.getByRole('option', { name: /^play$/i }).press('Enter');
        await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'PlotScene');
        await waitForPlayerControl(page);
        await expect(story).toBeHidden();
        await expect(page.locator('app-tutorial-skip button')).toHaveCount(0);
        const finalProfile = await page.evaluate(() => (window as any).__pmdTestApi.getProfile());
        expect(finalProfile.money).toBe(before.profile.money);
        expect(finalProfile.rankPoints).toBe(before.profile.rankPoints);
    });
});

/**
 * Arrangement is the existing plea-stage save, not an earned outcome. From
 * Let's go onward, every pickup is a real keyboard turn. No enemies/items,
 * money, XP, found-child, home or payment receipt are injected.
 */
test('solo tutorial skip retains its real picked-up haul and live progression without the quest reward', async ({ game }, testInfo) => {
    await game.skipWithoutAssets(['feature/zone/energetic-forest.png']);
    const page = game.page;
    await game.reset({ beats: HUB_ENTRY_BEATS.filter(beat =>
        !['act1.tutorial', 'home.arrival', 'square.plot'].includes(String(beat))) });
    await page.evaluate(() => (window as any).__pmdTestApi.recruitPartner('Pikachu'));
    const before = await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        return { profile: await api.getProfile(), bag: await api.bagContents(), storage: await api.storageContents() };
    });
    await enterRoad(page, 'south', 'DistrictSouthScene');
    await page.waitForFunction(() => !!(window as any).__pmdTestApi.playerPos());
    await waitForPlayerControl(page);
    await walkIntoExit(page, 'ArrowUp', 'HubWorldScene');
    const story = page.locator('app-story-text-dialog');
    await expect(story).toBeVisible();
    const go = page.getByRole('button', { name: "Let's go.", exact: true });
    for (let line = 0; line < 6 && !(await go.isVisible()); line++) await advanceReadyLine(page);
    await expect(go).toBeVisible(); await go.click();
    await waitForFloor(page, false);
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.tutorialState()?.plan?.items.length)).toBe(3);
    // Decline optional Journal reading here; the original rescue case retains
    // its actual chapter/focus/route acceptance unchanged.
    const declineJournal = { value: true };
    await readStory(page, declineJournal);
    const initial = await page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        const target = api.tutorialState().plan.items[0];
        const pile = api.floorItems().items.find((item: { x: number; y: number; itemKey: string }) =>
            item.x === target.pos.x && item.y === target.pos.y && item.itemKey === target.itemId);
        return { target, pile, stacks: api.runBagStacks(), party: api.partyState() };
    });
    expect(initial.party.peers).toBe(0);
    expect(initial.pile, 'the first authored pickup exists on the real floor').toBeTruthy();
    for (let turn = 0; turn < 60; turn++) {
        await readStory(page, declineJournal);
        const step = await page.evaluate(goal => {
            const api = (window as any).__pmdTestApi;
            if (!api.floorItems().items.some((item: { x: number; y: number }) => item.x === goal.x && item.y === goal.y)) return null;
            const start = api.dungeonState().player.position;
            const stairs = api.stairs();
            const seen = new Set([`${start.x},${start.y}`]);
            const queue = [{ ...start, first: '' }];
            const directions = [
                { key: 'ArrowRight', x: 1, y: 0 }, { key: 'ArrowDown', x: 0, y: 1 },
                { key: 'ArrowLeft', x: -1, y: 0 }, { key: 'ArrowUp', x: 0, y: -1 },
            ];
            for (let i = 0; i < queue.length; i++) {
                const at = queue[i];
                if (at.x === goal.x && at.y === goal.y) return at.first;
                for (const direction of directions) {
                    const pos = { x: at.x + direction.x, y: at.y + direction.y };
                    const key = `${pos.x},${pos.y}`;
                    if (seen.has(key) || stairs.some((tile: { x: number; y: number }) => tile.x === pos.x && tile.y === pos.y)) continue;
                    seen.add(key);
                    if (api.tileAt(pos.x, pos.y)?.walkableForLeader) queue.push({ ...pos, first: at.first || direction.key });
                }
            }
            throw new Error('authored tutorial pickup has no walkable route');
        }, initial.target.pos);
        if (step === null) break;
        expect(step).toBeTruthy();
        await takeTurn(page, () => page.keyboard.press(step!));
        await nextFrame(page);
    }
    await readStory(page, declineJournal);
    const live = await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        return { state: api.dungeonState(), stacks: api.runBagStacks(), money: api.shopState().runMoney,
            roster: await api.getRoster(), flags: await api.getStoryFlags(), items: api.floorItems(),
            tutorial: api.tutorialState() };
    });
    expect(live.tutorial.floor).toBe(1);
    expect(live.state.endReason).toBeNull();
    expect(live.items.items.some((item: { x: number; y: number }) =>
        item.x === initial.target.pos.x && item.y === initial.target.pos.y)).toBe(false);
    const earned = collapseStacks(live.stacks);
    const initialHaul = collapseStacks(initial.stacks);
    const qty = (rows: { itemId: string; qty: number }[], id: string) => rows.find(row => row.itemId === id)?.qty ?? 0;
    expect(qty(earned, initial.target.itemId)).toBe(qty(initialHaul, initial.target.itemId) + initial.pile.count);
    expect(live.flags['tutorial-child-found']).not.toBe(true);
    expect(live.flags['tutorial-reward-paid']).not.toBe(true);
    const leader = live.roster.find((entry: { partySlot?: number }) => entry.partySlot === 0);
    expect(leader, 'actual saved leader maps the live progression to its durable roster id').toBeTruthy();
    const expectedLeader = { id: leader.id, level: bankedLevel(live.state.player.stats),
        xp: live.state.player.stats.xp ?? 0, moves: live.state.player.moves };
    // This authored floor has item_density0, no shop and no money recipe.
    // Capture actual ordinary money (normally0); do not fabricate a positive
    // earning claim. Nonzero money/replay has real RxDB core coverage.
    await testInfo.attach('earned-tutorial-skip-before', { body: JSON.stringify({ initial, live, earned, expectedLeader }), contentType: 'application/json' });
    await page.locator('app-tutorial-skip').getByRole('button', { name: 'Skip tutorial', exact: true }).click();
    const warning = page.getByRole('alertdialog');
    await expect(warning.getByRole('button', { name: 'Keep playing', exact: true })).toBeFocused();
    await warning.getByRole('button', { name: 'Skip tutorial', exact: true }).click();
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'PlotScene');
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.plotBase()?.houseDrawn)).toBe(true);
    for (let lines = 0; lines < 8; lines++) {
        if (await page.evaluate(async () => (await (window as any).__pmdTestApi.getStoryRecord())?.beats?.['spine.home.arrival'])) break;
        await advanceReadyLine(page);
    }
    await expect.poll(() => page.evaluate(async () => (await (window as any).__pmdTestApi.getStoryRecord())?.beats?.['spine.home.arrival'])).toBe(true);
    await waitForPlayerControl(page); await expect(story).toBeHidden();
    const after = await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        return { profile: await api.getProfile(), bag: await api.bagContents(), storage: await api.storageContents(),
            roster: await api.getRoster(), flags: await api.getStoryFlags() };
    });
    expect(after.profile.money).toBe(before.profile.money + live.money);
    expect(after.profile.rankPoints).toBe(before.profile.rankPoints);
    const allItems = [...after.bag, ...after.storage];
    const oldItems = [...before.bag, ...before.storage];
    // Tutorial entry MOVES the saved bag into initialHaul. Count only its
    // real net change, so carried supplies are neither duplicated nor lost.
    for (const id of new Set([...oldItems, ...initialHaul, ...earned, ...allItems].map(row => row.itemId))) {
        const total = (rows: { itemId: string; qty: number }[]) => rows.filter(row => row.itemId === id).reduce((sum, row) => sum + row.qty, 0);
        expect(total(allItems), `retained ${id}, without starter quest materials`).toBe(total(oldItems) + total(earned) - total(initialHaul));
        const sticky = (rows: { itemId: string; stickyQty?: number }[]) => rows.filter(row => row.itemId === id).reduce((sum, row) => sum + (row.stickyQty ?? 0), 0);
        expect(sticky(allItems), `retained sticky ${id}`).toBe(sticky(oldItems) + sticky(earned) - sticky(initialHaul));
    }
    expect(after.roster.find((entry: { id: string }) => entry.id === leader.id)).toMatchObject(expectedLeader);
    expect(after.flags['tutorial-skipped']).toBe(true);
    expect(after.flags['tutorial-skip-home-pending']).toBe(false);
    expect(after.flags['tutorial-child-found']).not.toBe(true);
    expect(after.flags['tutorial-reward-paid']).not.toBe(true);
    await testInfo.attach('earned-tutorial-skip-after', { body: JSON.stringify(after), contentType: 'application/json' });
});


/** Prefer a route around living wildlife; attack only an occupied next step. */
async function towardStairs(page: Page): Promise<{ key: string; attack: boolean } | null> {
    return page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        const state = api.dungeonState();
        const start = state.player.position;
        const goal = api.stairs().find((stairs: { hidden: boolean }) => !stairs.hidden);
        if (!goal) throw new Error('the tutorial floor has no stairs');
        const enemies = new Set(state.enemies.filter((enemy: { hp: number }) => enemy.hp > 0)
            .map((enemy: { x: number; y: number }) => `${enemy.x},${enemy.y}`));
        const steps = [
            { key: 'ArrowRight', x: 1, y: 0 }, { key: 'ArrowDown', x: 0, y: 1 },
            { key: 'ArrowLeft', x: -1, y: 0 }, { key: 'ArrowUp', x: 0, y: -1 },
        ];
        const route = (avoidEnemies: boolean) => {
            const seen = new Set([`${start.x},${start.y}`]);
            const queue = [{ ...start, first: '' }];
            for (let i = 0; i < queue.length; i++) {
                const at = queue[i];
                if (at.x === goal.x && at.y === goal.y) return at.first;
                for (const step of steps) {
                    const pos = { x: at.x + step.x, y: at.y + step.y };
                    const id = `${pos.x},${pos.y}`;
                    if (seen.has(id) || (avoidEnemies && enemies.has(id))) continue;
                    seen.add(id);
                    if (api.tileAt(pos.x, pos.y)?.walkableForLeader) {
                        queue.push({ ...pos, first: at.first || step.key });
                    }
                }
            }
            return null;
        };
        const key = route(true) ?? route(false);
        if (!key) return null;
        const next = steps.find(step => step.key === key)!;
        return { key, attack: enemies.has(`${start.x + next.x},${start.y + next.y}`) };
    });
}

/**
 * Stage-only arrangement matches floor one. The floor transition, pickup and
 * any combat are earned by keyboard input. Skip BEFORE the memory approach.
 * This case retains the authored 90s budget.
 */
test('second-floor tutorial skip retains the real haul and progression before finding the child', async ({ game }, testInfo) => {
    await game.skipWithoutAssets(['feature/zone/energetic-forest.png']);
    const page = game.page;
    await game.reset({ beats: HUB_ENTRY_BEATS.filter(beat =>
        !['act1.tutorial', 'home.arrival', 'square.plot'].includes(String(beat))) });
    await page.evaluate(() => (window as any).__pmdTestApi.recruitPartner('Pikachu'));
    const before = await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        return { profile: await api.getProfile(), bag: await api.bagContents(), storage: await api.storageContents() };
    });
    await enterRoad(page, 'south', 'DistrictSouthScene');
    await page.waitForFunction(() => !!(window as any).__pmdTestApi.playerPos());
    await waitForPlayerControl(page);
    await walkIntoExit(page, 'ArrowUp', 'HubWorldScene');
    const story = page.locator('app-story-text-dialog');
    await expect(story).toBeVisible();
    const go = page.getByRole('button', { name: "Let's go.", exact: true });
    for (let line = 0; line < 6 && !(await go.isVisible()); line++) await advanceReadyLine(page);
    await expect(go).toBeVisible(); await go.click();
    await waitForFloor(page, false);
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.tutorialState()?.plan?.items.length)).toBe(3);
    // Decline optional Journal reading here; the original rescue case retains
    // its actual chapter/focus/route acceptance unchanged.
    const declineJournal = { value: true };
    await readStory(page, declineJournal);
    const initial = await page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        const target = api.tutorialState().plan.items[0];
        const pile = api.floorItems().items.find((item: { x: number; y: number; itemKey: string }) =>
            item.x === target.pos.x && item.y === target.pos.y && item.itemKey === target.itemId);
        return { target, pile, stacks: api.runBagStacks(), party: api.partyState() };
    });
    expect(initial.party.peers).toBe(0);
    expect(initial.pile, 'the first authored pickup exists on the real floor').toBeTruthy();
    for (let turn = 0; turn < 60; turn++) {
        await readStory(page, declineJournal);
        const step = await page.evaluate(goal => {
            const api = (window as any).__pmdTestApi;
            if (!api.floorItems().items.some((item: { x: number; y: number }) => item.x === goal.x && item.y === goal.y)) return null;
            const start = api.dungeonState().player.position;
            const stairs = api.stairs();
            const seen = new Set([`${start.x},${start.y}`]);
            const queue = [{ ...start, first: '' }];
            const directions = [
                { key: 'ArrowRight', x: 1, y: 0 }, { key: 'ArrowDown', x: 0, y: 1 },
                { key: 'ArrowLeft', x: -1, y: 0 }, { key: 'ArrowUp', x: 0, y: -1 },
            ];
            for (let i = 0; i < queue.length; i++) {
                const at = queue[i];
                if (at.x === goal.x && at.y === goal.y) return at.first;
                for (const direction of directions) {
                    const pos = { x: at.x + direction.x, y: at.y + direction.y };
                    const key = `${pos.x},${pos.y}`;
                    if (seen.has(key) || stairs.some((tile: { x: number; y: number }) => tile.x === pos.x && tile.y === pos.y)) continue;
                    seen.add(key);
                    if (api.tileAt(pos.x, pos.y)?.walkableForLeader) queue.push({ ...pos, first: at.first || direction.key });
                }
            }
            throw new Error('authored tutorial pickup has no walkable route');
        }, initial.target.pos);
        if (step === null) break;
        expect(step).toBeTruthy();
        await takeTurn(page, () => page.keyboard.press(step!));
        await nextFrame(page);
    }
    const pickedUp = await page.evaluate(target => {
        const api = (window as any).__pmdTestApi;
        return { floor: api.tutorialState()?.floor, stacks: api.runBagStacks(),
            remains: api.floorItems().items.some((item: { x: number; y: number }) =>
                item.x === target.x && item.y === target.y) };
    }, initial.target.pos);
    expect(pickedUp.floor).toBe(1);
    expect(pickedUp.remains).toBe(false);
    const pickedStack = collapseStacks(pickedUp.stacks).find(row => row.itemId === initial.target.itemId);
    const carriedStack = collapseStacks(initial.stacks).find(row => row.itemId === initial.target.itemId);
    expect(pickedStack?.qty ?? 0).toBe((carriedStack?.qty ?? 0) + initial.pile.count);
    // Keep real wildlife. Avoid its current tiles where possible; at a
    // chokepoint, a blocked direction only faces the enemy, so Space must
    // spend the actual attack turn. Recompute after each genuine round.
    for (let turn = 0; turn < 200; turn++) {
        if (await page.evaluate(() => (window as any).__pmdTestApi.tutorialState()?.floor === 2)) break;
        await readStory(page, declineJournal);
        const step = await towardStairs(page);
        expect(step, 'the live first floor retains a real route to its stairs').toBeTruthy();
        const lastStep = await page.evaluate(() => {
            const api = (window as any).__pmdTestApi;
            const pos = api.dungeonState().player.position;
            const stairs = api.stairs().find((tile: { hidden: boolean }) => !tile.hidden);
            return Math.abs(pos.x - stairs.x) + Math.abs(pos.y - stairs.y) === 1;
        });
        if (lastStep && !step!.attack) {
            // The outgoing turn counter resets on a floor rebuild.
            await page.keyboard.press(step!.key);
            break;
        }
        if (step!.attack) {
            await page.keyboard.press(step!.key);
            await nextFrame(page);
        }
        expect(await takeTurn(page, () => page.keyboard.press(step!.attack ? 'Space' : step!.key)),
            'a real tutorial movement or attack turn was accepted').toBe(true);
        await nextFrame(page);
    }
    await page.waitForFunction(() => (window as any).__pmdTestApi.tutorialState()?.floor === 2);
    await waitForFloor(page);
    await readStory(page, declineJournal);
    // Do NOT take the two rightward approach steps from normal rescue: floor
    // two is genuinely reached, but the staged child's found scene is not.
    const live = await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        return { state: api.dungeonState(), stacks: api.runBagStacks(), money: api.shopState().runMoney,
            roster: await api.getRoster(), flags: await api.getStoryFlags(), items: api.floorItems(),
            tutorial: api.tutorialState() };
    });
    expect(live.tutorial.floor).toBe(2);
    expect(live.tutorial.childFound).toBe(false);
    expect(live.state.endReason).toBeNull();
    const earned = collapseStacks(live.stacks);
    const initialHaul = collapseStacks(initial.stacks);
    expect(live.flags['tutorial-child-found']).not.toBe(true);
    expect(live.flags['tutorial-reward-paid']).not.toBe(true);
    const leader = live.roster.find((entry: { partySlot?: number }) => entry.partySlot === 0);
    expect(leader, 'actual saved leader maps the live progression to its durable roster id').toBeTruthy();
    const expectedLeader = { id: leader.id, level: bankedLevel(live.state.player.stats),
        xp: live.state.player.stats.xp ?? 0, moves: live.state.player.moves };
    // This authored floor has item_density0, no shop and no money recipe.
    // Capture actual ordinary money (normally0); do not fabricate a positive
    // earning claim. Nonzero money/replay has real RxDB core coverage.
    await testInfo.attach('earned-tutorial-skip-before', { body: JSON.stringify({ initial, live, earned, expectedLeader }), contentType: 'application/json' });
    await page.locator('app-tutorial-skip').getByRole('button', { name: 'Skip tutorial', exact: true }).click();
    const warning = page.getByRole('alertdialog');
    await expect(warning.getByRole('button', { name: 'Keep playing', exact: true })).toBeFocused();
    await warning.getByRole('button', { name: 'Skip tutorial', exact: true }).click();
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'PlotScene');
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.plotBase()?.houseDrawn)).toBe(true);
    for (let lines = 0; lines < 8; lines++) {
        if (await page.evaluate(async () => (await (window as any).__pmdTestApi.getStoryRecord())?.beats?.['spine.home.arrival'])) break;
        await advanceReadyLine(page);
    }
    await expect.poll(() => page.evaluate(async () => (await (window as any).__pmdTestApi.getStoryRecord())?.beats?.['spine.home.arrival'])).toBe(true);
    await waitForPlayerControl(page); await expect(story).toBeHidden();
    const after = await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        return { profile: await api.getProfile(), bag: await api.bagContents(), storage: await api.storageContents(),
            roster: await api.getRoster(), flags: await api.getStoryFlags() };
    });
    expect(after.profile.money).toBe(before.profile.money + live.money);
    expect(after.profile.rankPoints).toBe(before.profile.rankPoints);
    const allItems = [...after.bag, ...after.storage];
    const oldItems = [...before.bag, ...before.storage];
    // Tutorial entry MOVES the saved bag into initialHaul. Count only its
    // real net change, so carried supplies are neither duplicated nor lost.
    for (const id of new Set([...oldItems, ...initialHaul, ...earned, ...allItems].map(row => row.itemId))) {
        const total = (rows: { itemId: string; qty: number }[]) => rows.filter(row => row.itemId === id).reduce((sum, row) => sum + row.qty, 0);
        expect(total(allItems), `retained ${id}, without starter quest materials`).toBe(total(oldItems) + total(earned) - total(initialHaul));
        const sticky = (rows: { itemId: string; stickyQty?: number }[]) => rows.filter(row => row.itemId === id).reduce((sum, row) => sum + (row.stickyQty ?? 0), 0);
        expect(sticky(allItems), `retained sticky ${id}`).toBe(sticky(oldItems) + sticky(earned) - sticky(initialHaul));
    }
    expect(after.roster.find((entry: { id: string }) => entry.id === leader.id)).toMatchObject(expectedLeader);
    expect(after.flags['tutorial-skipped']).toBe(true);
    expect(after.flags['tutorial-skip-home-pending']).toBe(false);
    expect(after.flags['tutorial-child-found']).not.toBe(true);
    expect(after.flags['tutorial-reward-paid']).not.toBe(true);
    await testInfo.attach('earned-tutorial-skip-after', { body: JSON.stringify(after), contentType: 'application/json' });
});
