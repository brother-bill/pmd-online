import { test, expect } from '../helpers/fixtures';
import { HUB_ENTRY_BEATS, openApp, waitForFloor } from '../helpers/boot';
import { takeTurn } from '../helpers/dungeon-turn';
import { nextFrame, waitForPlayerControl } from '../helpers/walk';
import { TUTORIAL_REWARD } from '../../src/app/shared/config/tutorial.config';
import { getItemDef } from '../../src/app/shared/config/item-registry';
import {
    advanceReadyLine, awaitFloorTwo, readStory, readUntilBeat, routeStep, stairsTaken, stepOntoStairs,
    takeRoutedTurn, waitInPage, walkIntoBeachPlea, WalkClock,
} from '../helpers/tutorial-story';


/*
 * Shared page, no cold boot. Its first test was one until 2026-10-17 — the
 * virgin beach handing straight to the lost-child plea before any home
 * welcome — and it had the same arrangement as story-act1's cold open
 * (Docile Charmander, Pikachu partner, Play to the beach), so its
 * assertions now run in that read-through, on `game.freshSave`.
 */
test('the solo plea rescues the child, and the family thanks the team and pays the reward at home', async ({ game }) => {
    // The plot below stands on the Pikachu partner's friend area.
    await game.skipWithoutAssets(['feature/zone/energetic-forest.png']);
    const page = game.page;
    const journalRead = { value: false };
    // Reset has no Partner, so the plea stays due until we return with one.
    await game.reset({ beats: HUB_ENTRY_BEATS.filter(beat =>
        !['act1.tutorial', 'home.arrival', 'square.plot'].includes(String(beat))) });
    await page.evaluate(() => (window as any).__pmdTestApi.recruitPartner('Pikachu'));
    const before = await page.evaluate(() => (window as any).__pmdTestApi.getProfile());
    const dialog = page.locator('app-story-text-dialog');
    // The square sends this save on to the beach, where the plea is asked;
    // "Let's go" runs the team off the beach straight onto the first floor.
    const go = await walkIntoBeachPlea(page);
    await go.click();
    await waitForFloor(page, false);
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.tutorialState()?.plan?.items.length)).toBe(3);
    await expect(dialog).toBeVisible();
    await readStory(page, journalRead);
    // Wildlife is already covered by the tutorial floor specs; this browser
    // path checks the input, room transition, dialogue and durable rewards.
    await page.evaluate(() => (window as any).__pmdTestApi.clearEnemies());
    let journalPromptTurns = 0;
    let droppedStairSteps = 0;
    // The shared route (walking into a stationary Partner swaps places), and
    // `stairsTaken` before and after the story read: routing from ON the
    // stairs is the empty step this loop once failed on (2026-10-17).
    const stairsWalk = new WalkClock(page, 'the walk to the floor-one stairs');
    for (let turn = 0; turn < 200; turn++) {
        await stairsWalk.check();
        if (await stairsTaken(page)) break;
        await readStory(page, journalRead);
        if (await stairsTaken(page)) break;
        const step = await routeStep(page, null, false);
        expect(step, 'the live first floor retains a real route to its stairs').toBeTruthy();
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
            stairsWalk.turn();
            continue;
        }
        if (lastStep && !step!.attack) {
            const outcome = await stepOntoStairs(page, step!.key);
            if (outcome === 'floor') break;
            if (outcome === 'dropped') {
                expect(++droppedStairSteps, 'the prompt keeps refusing the stairs step').toBeLessThan(6);
            } else stairsWalk.turn();
            continue;
        }
        await takeRoutedTurn(page, step!, 'the walk to the floor-one stairs');
        stairsWalk.turn();
        await nextFrame(page);
    }
    expect(journalRead.value, 'the actual tutorial hint opened its recruitment chapter').toBe(true);
    await awaitFloorTwo(page);
    await waitForFloor(page);
    // The authored room puts the approach two tiles right of the spawn.
    await takeTurn(page, () => page.keyboard.press('ArrowRight'));
    await takeTurn(page, () => page.keyboard.press('ArrowRight'));
    await expect(dialog).toBeVisible();
    // Every scene from here until home: the rescue is settled at home now,
    // and the team never passes through the square on the way.
    await page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        const seen: string[] = (window as any).__tutorialReturnScenes = [];
        const tick = () => {
            const scene = api.currentScene();
            if (seen.at(-1) !== scene) seen.push(scene);
            if (scene !== 'PlotScene') requestAnimationFrame(tick);
        };
        tick();
    });
    // Stop at the room's last line so this reader cannot consume the thanks at home.
    for (let line = 0; line < 7; line++) {
        await advanceReadyLine(page);
    }
    // The family's thank-you is the plot's first story scene.
    await waitInPage(page, 'waiting for the plot to stage the thanks', () => {
        const api = (window as any).__pmdTestApi;
        return api.currentScene() === 'PlotScene' && api.walkerInput()?.cutsceneActive === true;
    });
    expect(await page.evaluate(() => (window as any).__tutorialReturnScenes)).not.toContain('HubWorldScene');
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.plotBase()?.houseDrawn)).toBe(true);
    // The ground follows the PARTNER, the tent the hero (owner 2026-10-13):
    // the Charmander hero's tent, pitched in the Pikachu partner's forest.
    const base = await page.evaluate(() => (window as any).__pmdTestApi.plotBase());
    expect(base.terrain).toBe('energetic-forest');
    expect(base.house).toBe('tent_charmander');
    await expect(dialog).toBeVisible();
    // The reunion (three lines) and the thanks to the team (four) come before
    // any of the five paid rewards.
    for (let line = 0; line < 7; line++) {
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
    // The goodbyes; the beat is recorded once the family has walked off.
    for (let line = 0; line < 2; line++) {
        expect(await page.evaluate(async () => (await (window as any).__pmdTestApi.getStoryRecord())?.beats?.['spine.act1.tutorial'])).not.toBe(true);
        await advanceReadyLine(page);
    }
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
    // …and the Partner's welcome follows straight on.
    await expect(dialog).toBeVisible();
    // This is the real staged welcome, not a stamped home.arrival fixture.
    await readUntilBeat(page, 'home.arrival');
    await waitForPlayerControl(page);
    // Reload takes the same owned home without repeating intro or tutorial.
    await openApp(page);
    await page.getByRole('option', { name: /^play$/i }).press('Enter');
    await waitInPage(page, 'waiting for PlotScene', () => (window as any).__pmdTestApi.currentScene() === 'PlotScene');
    await waitForPlayerControl(page);
    await expect(dialog).toBeHidden();
});
