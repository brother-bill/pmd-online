import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { enterPlot, HUB_ENTRY_BEATS, waitForFloor } from '../helpers/boot';
import { takeTurn } from '../helpers/dungeon-turn';
import { nextFrame, waitForPlayerControl } from '../helpers/walk';
import { TUTORIAL_REWARD } from '../../src/app/shared/config/tutorial.config';
import { getItemDef } from '../../src/app/shared/config/item-registry';
import {
    advanceReadyLine, awaitFloorTwo, readStory, readUntilBeat, routeStep, stairsTaken, stepOntoStairs,
    takeRoutedTurn, waitInPage, enterBeachPlea, WalkClock,
} from '../helpers/tutorial-story';


/*
 * Shared page, no cold boot. Its first test was one until 2026-10-17 — the
 * virgin beach handing straight to the lost-child plea before any home
 * welcome — and it had the same arrangement as story-act1's cold open
 * (Docile Charmander, Pikachu partner, Play to the beach), so its
 * assertions now run in that read-through, on `game.freshSave`.
 *
 * Two tests, not one journey (2026-10-18). When the thank-you moved home
 * (#1069) one test covered the plea, both floors, the memory room, the
 * family's scene at home, the reward, the welcome and a reload, and CI run
 * 39088928612 spent its whole 90s before the family's last line. The rescue
 * ends where the floor hands the team home; the home test starts from the
 * save that handoff writes (`arrangeTutorialChildFound`: the found flag and
 * the granted tent), so neither replays the other's half.
 */
test.describe.configure({ mode: 'serial' });

/**
 * Every hub-entry beat but the rescue's own, which only the thank-you
 * records: each test's warm reset (no Partner, so the square does not send
 * the save on to the plea until one is recruited).
 */
const RESCUE_OWED_BEATS = HUB_ENTRY_BEATS.filter(beat => beat !== 'act1.tutorial');
test.use({ resetOptions: { beats: RESCUE_OWED_BEATS } });

/** Whether the rescue is recorded: the family has thanked the team and walked off. */
const rescueRecorded = (page: Page) => page.evaluate(async () =>
    (await (window as any).__pmdTestApi.getStoryRecord())?.beats?.['spine.act1.tutorial'] === true);

test('the solo plea rescues the child, and the floor hands the team straight home', async ({ game }) => {
    // The plot below stands on the Pikachu partner's friend area.
    await game.skipWithoutAssets(['feature/zone/energetic-forest.png']);
    const page = game.page;
    const journalRead = { value: false };
    // The reset has no Partner, so the plea stays due until we return with one.
    await page.evaluate(() => (window as any).__pmdTestApi.recruitPartner('Pikachu'));
    const dialog = page.locator('app-story-text-dialog');
    // The square sends this save on to the beach, where the plea is asked;
    // "Let's go" runs the team off the beach straight onto the first floor.
    const go = await enterBeachPlea(page);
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
    expect(await page.evaluate(async () => (await (window as any).__pmdTestApi.getStoryFlags())?.['tutorial-child-found'])).toBe(true);
    // The thanks itself is the next test's, from the save this handoff wrote.
    expect(await rescueRecorded(page)).toBe(false);
});

test('at home the family thanks the team and pays the reward, then the Partner welcomes them', async ({ game }) => {
    await game.skipWithoutAssets(['feature/zone/energetic-forest.png']);
    const page = game.page;
    const dialog = page.locator('app-story-text-dialog');
    // The save the first test's handoff writes, arranged in the square: a
    // Partner, the child found, and the tent granted on the Partner's ground.
    // The square already played its entry, so nothing sends the team on
    // until the road does.
    await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        await api.recruitPartner('Pikachu');
        await api.arrangeTutorialChildFound();
    });
    const before = await page.evaluate(() => (window as any).__pmdTestApi.getProfile());
    await enterPlot(page);
    // The family's thank-you is the plot's first story scene.
    await waitInPage(page, 'waiting for the plot to stage the thanks', () =>
        (window as any).__pmdTestApi.walkerInput()?.cutsceneActive === true);
    await expect(dialog).toBeVisible();
    // The reunion (three lines) and the thanks to the team (four) come before
    // any of the five paid rewards.
    for (let line = 0; line < 7; line++) {
        expect(await rescueRecorded(page)).toBe(false);
        await advanceReadyLine(page);
    }
    const handouts = [
        `${TUTORIAL_REWARD.money} Poké`, `${TUTORIAL_REWARD.rp} rank points`,
        ...TUTORIAL_REWARD.materials.map(material => `${getItemDef(material.itemId)!.name} x${material.qty}`),
    ];
    for (const reward of handouts) {
        await expect(dialog).toContainText(reward);
        expect(await rescueRecorded(page)).toBe(false);
        await advanceReadyLine(page);
    }
    // The goodbyes; the beat is recorded once the family has walked off.
    for (let line = 0; line < 2; line++) {
        expect(await rescueRecorded(page)).toBe(false);
        await advanceReadyLine(page);
    }
    await expect.poll(() => rescueRecorded(page)).toBe(true);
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
    await expect(dialog).toBeHidden();
    // No reload here (2026-10-18): that a welcomed tier-0 home is where Play
    // starts is `home-arrival.service.spec.ts`'s, the found flag no longer
    // owing the beach is `intro-owed`'s, and the reload seam into an owned
    // plot is `home-arrival.spec.ts`'s and `tutorial-skip`'s, each with a
    // page load of its own. This one was a third, a whole boot per run.
});
