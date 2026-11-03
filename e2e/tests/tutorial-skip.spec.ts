import { test, expect } from '../helpers/fixtures';
import { HUB_ENTRY_BEATS, waitForFloor } from '../helpers/boot';
import {
    awaitFloorTwo, clickInPage, readStory, readUntilBeat, routeStep, stairsTaken, stepOntoStairs,
    takeRoutedTurn, waitInPage, enterBeachPlea, walkOntoPickup, WalkClock,
} from '../helpers/tutorial-story';
import { nextFrame, waitForPlayerControl } from '../helpers/walk';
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
    let before!: { profile: { money: number; rankPoints: number }; bag: unknown; storage: unknown };
    const story = game.page.locator('app-story-text-dialog');
    await game.freshSave(async page => {
        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.completeQuiz('Docile', 'Charmander');
            await api.recruitPartner('Pikachu');
        });
        before = await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            return { profile: await api.getProfile(), bag: await api.bagContents(), storage: await api.storageContents() };
        });
        await page.getByRole('option', { name: /^play$/i }).press('Enter');
        await waitInPage(page, 'waiting for BeachIntroScene', () => (window as any).__pmdTestApi.currentScene() === 'BeachIntroScene');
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
        await clickInPage(page, 'the warning\'s Skip tutorial button', warning.getByRole('button', { name: 'Skip tutorial', exact: true }));
        await waitInPage(page, 'waiting for PlotScene', () => (window as any).__pmdTestApi.currentScene() === 'PlotScene');
        await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.plotBase()?.houseDrawn)).toBe(true);
        expect(await page.evaluate(() => (window as any).__pmdTestApi.plotBase())).toMatchObject({
            terrain: 'energetic-forest', house: 'tent_charmander',
        });
        await expect(story).toBeVisible();
        await readUntilBeat(page, 'home.arrival');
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

        // The reload below is `freshSave`'s own closing one, at phone
        // landscape: it puts back only localStorage, so the save is this one.
        await page.setViewportSize({ width: 844, height: 390 });
    });

    // Welcomed home once: Play after the reload stands in the square's plaza
    // (#1228: only the tutorial's own seam starts on the plot, and this
    // welcome has played), with no welcome and no skip offered again. It was
    // a third page load of this test's own until 2026-10-18; the next reset
    // walks home from here.
    const page = game.page;
    await page.getByRole('option', { name: /^play$/i }).press('Enter');
    await waitInPage(page, 'waiting for HubWorldScene', () => (window as any).__pmdTestApi.currentScene() === 'HubWorldScene');
    await waitForPlayerControl(page);
    await expect(story).toBeHidden();
    await expect(page.locator('app-tutorial-skip button')).toHaveCount(0);
    const finalProfile = await page.evaluate(() => (window as any).__pmdTestApi.getProfile());
    expect(finalProfile.money).toBe(before.profile.money);
    expect(finalProfile.rankPoints).toBe(before.profile.rankPoints);
});

/**
 * The tutorial run both floor tests play, pinned (`pinNextRunSeed`, consumed
 * by the run "Let's go." starts). A run seed fixes its floors and every
 * gameplay roll on them (`rng.ts`, doc 10 §2), so the walks below take the
 * same turns and meet the same wildlife every time.
 *
 * Unpinned, each run rolled a fresh seed, and the walks were whatever that
 * floor dealt. On the CI runner (2 CPUs, a turn costing seconds of round
 * trips) that was the whole flake: build-sites run 39651760110's solo test
 * drew a six-turn pickup walk through a fight and ran its 90s out waiting
 * for the plot after the skip, and run 39639098537's second-floor walk lost
 * Pikachu at turn 20 with a picked-up Reviver Seed in the bag, so the floor
 * sat (correctly) on "Use a Reviver Seed to revive Pikachu?", which no step
 * of this walk answers. Unpinned, a local floor-one walk took thirty-one
 * turns where seed 1's takes five; pinned, seeds 1-3 each replayed turn for
 * turn and hit point for hit point across runs. Seed 1 is a two-turn pickup
 * and a five-turn floor one in which nobody faints, the same on every run,
 * on one core (`taskset -c 0`) or many.
 */
const TUTORIAL_RUN_SEED = 1;

/**
 * The two floor tests start from the plea-stage save: every hub-entry beat
 * but the rescue's, and no Partner yet. It is their warm reset
 * (`resetOptions`), not a second reset of their own. Their run is
 * `TUTORIAL_RUN_SEED`'s.
 */
test.describe('from the plea-stage save', () => {
    test.use({ resetOptions: { beats: HUB_ENTRY_BEATS.filter(beat => beat !== 'act1.tutorial') } });

    /**
     * Arrangement is the existing plea-stage save (the cold open spent, the plea
     * owed: the square sends it to the beach), not an earned outcome. From
     * Let's go onward, every pickup is a real keyboard turn. No enemies/items,
     * money, XP, found-child, home or payment receipt are injected.
     */
    test('solo tutorial skip retains its real picked-up haul and live progression without the quest reward', async ({ game }, testInfo) => {
        await game.skipWithoutAssets(['feature/zone/energetic-forest.png']);
        const page = game.page;
        await page.evaluate(() => (window as any).__pmdTestApi.recruitPartner('Pikachu'));
        const before = await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            return { profile: await api.getProfile(), bag: await api.bagContents(), storage: await api.storageContents() };
        });
        const story = page.locator('app-story-text-dialog');
        await page.evaluate(seed => (window as any).__pmdTestApi.pinNextRunSeed(seed), TUTORIAL_RUN_SEED);
        // The square sends this save on to the beach for the plea.
        const go = await enterBeachPlea(page);
        await go.click();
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
        await walkOntoPickup(page, declineJournal, initial.target.pos);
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
        await clickInPage(page, 'the HUD Skip tutorial button', page.locator('app-tutorial-skip').getByRole('button', { name: 'Skip tutorial', exact: true }));
        const warning = page.getByRole('alertdialog');
        await expect(warning.getByRole('button', { name: 'Keep playing', exact: true })).toBeFocused();
        await clickInPage(page, 'the warning\'s Skip tutorial button', warning.getByRole('button', { name: 'Skip tutorial', exact: true }));
        await waitInPage(page, 'waiting for PlotScene', () => (window as any).__pmdTestApi.currentScene() === 'PlotScene');
        await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.plotBase()?.houseDrawn)).toBe(true);
        await readUntilBeat(page, 'home.arrival');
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


    /**
     * Stage-only arrangement matches floor one. The floor transition, pickup and
     * any combat are earned by keyboard input. Skip BEFORE the memory approach.
     * It is the one tutorial-skip case on `test.slow()` (below).
     */
    test('second-floor tutorial skip retains the real haul and progression before finding the child', async ({ game }, testInfo) => {
        // Floor one's pickup and stairs, then floor two, by real keyboard
        // turns with every coach line read: CI run 39111310747 spent the 90s
        // while still reading floor two's story, on a runner about twice as
        // slow as the operator's.
        test.slow();
        await game.skipWithoutAssets(['feature/zone/energetic-forest.png']);
        const page = game.page;
        await page.evaluate(() => (window as any).__pmdTestApi.recruitPartner('Pikachu'));
        const before = await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            return { profile: await api.getProfile(), bag: await api.bagContents(), storage: await api.storageContents() };
        });
        const story = page.locator('app-story-text-dialog');
        await page.evaluate(seed => (window as any).__pmdTestApi.pinNextRunSeed(seed), TUTORIAL_RUN_SEED);
        // The square sends this save on to the beach for the plea.
        const go = await enterBeachPlea(page);
        await go.click();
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
        await walkOntoPickup(page, declineJournal, initial.target.pos);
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
        // `stairsTaken` before and after the story read: a step that reached the
        // stairs is a floor being left, and routing from ON them is no route.
        let droppedStairSteps = 0;
        const stairsWalk = new WalkClock(page, 'the walk to the floor-one stairs');
        for (let turn = 0; turn < 200; turn++) {
            await stairsWalk.check();
            if (await stairsTaken(page)) break;
            await readStory(page, declineJournal);
            if (await stairsTaken(page)) break;
            const step = await routeStep(page, null, false);
            expect(step, 'the live first floor retains a real route to its stairs').toBeTruthy();
            const lastStep = await page.evaluate(() => {
                const api = (window as any).__pmdTestApi;
                const pos = api.dungeonState().player.position;
                const stairs = api.stairs().find((tile: { hidden: boolean }) => !tile.hidden);
                return Math.abs(pos.x - stairs.x) + Math.abs(pos.y - stairs.y) === 1;
            });
            if (lastStep && !step!.attack) {
                const outcome = await stepOntoStairs(page, step!.key);
                if (outcome === 'floor') break;
                if (outcome === 'dropped') {
                    expect(++droppedStairSteps, 'the prompt keeps refusing the stairs step').toBeLessThan(6);
                } else stairsWalk.turn();
                // Another turn was spent here, or a tip opened: read it, re-route.
                continue;
            }
            await takeRoutedTurn(page, step!, 'the walk to the floor-one stairs');
            stairsWalk.turn();
            await nextFrame(page);
        }
        await awaitFloorTwo(page);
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
        await clickInPage(page, 'the HUD Skip tutorial button', page.locator('app-tutorial-skip').getByRole('button', { name: 'Skip tutorial', exact: true }));
        const warning = page.getByRole('alertdialog');
        await expect(warning.getByRole('button', { name: 'Keep playing', exact: true })).toBeFocused();
        await clickInPage(page, 'the warning\'s Skip tutorial button', warning.getByRole('button', { name: 'Skip tutorial', exact: true }));
        await waitInPage(page, 'waiting for PlotScene', () => (window as any).__pmdTestApi.currentScene() === 'PlotScene');
        await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.plotBase()?.houseDrawn)).toBe(true);
        await readUntilBeat(page, 'home.arrival');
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
});
