import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { enterPlot, HUB_ENTRY_BEATS, waitForFloor } from '../helpers/boot';
import { takeTurn } from '../helpers/dungeon-turn';
import { nextFrame, waitForPlayerControl } from '../helpers/walk';
import { TUTORIAL_REWARD } from '../../src/app/features/story/config/tutorial.config';
import { getItemDef } from '../../src/app/shared/config/item-registry';
import {
    advanceReadyLine, awaitFloorTwo, enterBeachPlea, firedTips, floorReport, readStory, readUntilBeat, routeStep,
    stairsTaken, stepEntersStairs, stepOntoStairs, takeRoutedTurn, waitInPage, WalkClock,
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

/**
 * The rescue walk's tutorial run, pinned (`pinNextRunSeed`, consumed by the
 * run "Let's go." starts), as `tutorial-skip`'s floor tests pin theirs. The
 * wildlife is cleared below, but the floor itself was still a fresh roll
 * every run: two local runs of this walk took 46 and 19 turns to reach floor
 * two. Pinned, it is the same floor every time: seed 1 stands beside the
 * stairs after one step, spends two turns there until the coach's
 * Journal tip comes (so it is read before the stairs), and is on floor two
 * at turn 3, on every run.
 */
const TUTORIAL_RUN_SEED = 1;

/** Whether the rescue is recorded: the family has thanked the team and walked off. */
const rescueRecorded = (page: Page) => page.evaluate(async () =>
    (await (window as any).__pmdTestApi.getStoryRecord())?.beats?.['spine.act1.tutorial'] === true);

test('the solo plea rescues the child, and the floor hands the team straight home', async ({ game }) => {
    // Two floors by real keyboard turns, every coach line read through the
    // box, and the memory room's scene: a minute on the operator's box, and
    // CI runs about twice as slow.
    test.slow();
    // The plot below stands on the camp nearest the Pikachu partner's friend area.
    await game.skipWithoutAssets(['feature/district/forest.png']);
    const page = game.page;
    const journalRead = { value: false };
    // The reset has no Partner, so the plea stays due until we return with one.
    await page.evaluate(() => (window as any).__pmdTestApi.recruitPartner('Pikachu'));
    const dialog = page.locator('app-story-text-dialog');
    await page.evaluate(seed => (window as any).__pmdTestApi.pinNextRunSeed(seed), TUTORIAL_RUN_SEED);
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
    // What the walk did, newest last, for the error a failed walk throws.
    const trail: unknown[] = [];
    const note = async (what: string, extra: Record<string, unknown> = {}) => {
        const at = await page.evaluate(() => (window as any).__pmdTestApi.dungeonState().player?.position ?? null);
        trail.push({ what, at, ...extra });
        if (trail.length > 16) trail.shift();
    };
    // Stairs taken before the Journal was read: say what the coach said and
    // where the walk went, so the next red run names its own cause.
    const failUnread = async (why: string) => {
        throw new Error(`${why}: ` + JSON.stringify({ firedTips: await firedTips(page), trail,
            floor: await floorReport(page) }, null, 1));
    };
    // The shared route (walking into a stationary Partner swaps places), and
    // `stairsTaken` before and after the story read: routing from ON the
    // stairs is the empty step this loop once failed on (2026-10-17).
    //
    // The Journal tip (the coach's last, in its stairs room) must be read
    // BEFORE the stairs. So the walk never presses a step that lands on a
    // staircase until it has been (`stepEntersStairs`, any visible stairs,
    // asked of the step itself), and spends a bounded real attack in place
    // instead: the coach owns one speaking slot per completed turn, so
    // earlier pickup hints drain first. CI run 39111310747 failed this
    // walk's final check with the Journal unread; the walk used to decide
    // "last step" as a distance from the first staircase listed.
    const stairsWalk = new WalkClock(page, 'the walk to the floor-one stairs');
    for (let turn = 0; turn < 200; turn++) {
        await stairsWalk.check();
        if (await stairsTaken(page)) {
            if (!journalRead.value) await failUnread('the stairs were taken before the Journal tip was read');
            break;
        }
        await readStory(page, journalRead);
        if (await stairsTaken(page)) {
            if (!journalRead.value) await failUnread('the stairs were taken before the Journal tip was read');
            break;
        }
        if (!journalRead.value && (await firedTips(page)).includes('journal')) {
            await failUnread('the Journal tip was spoken and closed without the walk reading it');
        }
        const step = await routeStep(page, null, false);
        expect(step, 'the live first floor retains a real route to its stairs').toBeTruthy();
        const lastStep = await stepEntersStairs(page, step!.key);
        if (lastStep && !journalRead.value) {
            if (journalPromptTurns >= 8) await failUnread('the Journal tip never came in eight turns beside the stairs');
            await note('wait beside the stairs for the Journal', { turn: journalPromptTurns });
            await takeTurn(page, () => page.keyboard.press('Space'));
            journalPromptTurns++;
            stairsWalk.turn();
            continue;
        }
        if (lastStep && !step!.attack) {
            await note('onto the stairs', { key: step!.key });
            const outcome = await stepOntoStairs(page, step!.key);
            if (outcome === 'floor') break;
            if (outcome === 'dropped') {
                expect(++droppedStairSteps, 'the prompt keeps refusing the stairs step').toBeLessThan(6);
            } else stairsWalk.turn();
            continue;
        }
        await note('step', { key: step!.key, attack: step!.attack });
        await takeRoutedTurn(page, step!, 'the walk to the floor-one stairs');
        stairsWalk.turn();
        await nextFrame(page);
    }
    expect(journalRead.value, 'the actual tutorial hint opened its recruitment chapter').toBe(true);
    await awaitFloorTwo(page);
    await waitForFloor(page);
    // The new floor offers the skip again: the HUD's Skip is registered by
    // each floor's scene (tutorial-skip's second-floor case, cut 2026-11-05),
    // in the HUD toolbar beside Face (R70).
    await expect(page.getByRole('toolbar', { name: 'HUD view' }).getByRole('button', { name: 'Skip tutorial', exact: true })).toBeVisible();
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
    // the Charmander hero's tent, pitched on the forest camp, the one
    // nearest the Pikachu partner's Energetic Forest (owner 2026-11-05).
    const base = await page.evaluate(() => (window as any).__pmdTestApi.plotBase());
    expect(base.terrain).toBe('forest');
    expect(base.house).toBe('tent_charmander');
    await expect(dialog).toBeVisible();
    expect(await page.evaluate(async () => (await (window as any).__pmdTestApi.getStoryFlags())?.['tutorial-child-found'])).toBe(true);
    // The thanks itself is the next test's, from the save this handoff wrote.
    expect(await rescueRecorded(page)).toBe(false);
});

test('at home the family thanks the team and pays the reward, then the Partner welcomes them', async ({ game }) => {
    await game.skipWithoutAssets(['feature/district/forest.png']);
    const page = game.page;
    const dialog = page.locator('app-story-text-dialog');
    // The save the first test's handoff writes, arranged in the square: a
    // Partner, the child found, and the tent granted on the Partner's ground.
    // The square already played its entry, so nothing sends the team on
    // until the road does.
    await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        // With Phaser's loop asleep (`arrange`), not on the standing square.
        await api.arrange(async () => {
            await api.recruitPartner('Pikachu');
            await api.arrangeTutorialChildFound();
        });
    });
    const before = await page.evaluate(() => (window as any).__pmdTestApi.getProfile());
    await enterPlot(page);
    // The family's thank-you is the plot's first story scene.
    await waitInPage(page, 'waiting for the plot to stage the thanks', () =>
        (window as any).__pmdTestApi.walkerInput()?.cutsceneActive === true);
    await expect(dialog).toBeVisible();
    // The reunion (three lines) and the thanks to the team (four) come before
    // any of the five paid rewards.
    for (let line = 0; line < 7; line++) await advanceReadyLine(page);
    const handouts = [
        `${TUTORIAL_REWARD.money} Poké`, `${TUTORIAL_REWARD.rp} rank points`,
        ...TUTORIAL_REWARD.materials.map(material => `${getItemDef(material.itemId)!.name} x${material.qty}`),
    ];
    // Each handout is the line read: asserted on the finished line, before
    // the press that acknowledges it (a `toContainText` on the box waited
    // out the typewriter instead of pressing through it, as a player can).
    for (const reward of handouts) expect(await advanceReadyLine(page, { shows: reward })).toBe('read');
    // The goodbyes; the beat is recorded once the family has walked off. It is
    // read once, before the last line: nothing unsets it, so unset there is
    // unset at every line before. Reading it before each of the fourteen
    // lines was a save query a line, on a page already short of frames
    // (build-sites run 39570418331 ran this test out of its 90s).
    await advanceReadyLine(page);
    expect(await rescueRecorded(page)).toBe(false);
    await advanceReadyLine(page);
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
    // No reload here (2026-10-18): that a welcomed home's Play starts in the
    // plaza is `home-arrival.service.spec.ts`'s, the found flag no longer
    // owing the beach is `intro-owed`'s, and the reload seam for an owned
    // plot is `home-arrival.spec.ts`'s and `tutorial-skip`'s, each with a
    // page load of its own. This one was a third, a whole boot per run.
});
