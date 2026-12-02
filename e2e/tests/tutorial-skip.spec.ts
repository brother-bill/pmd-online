import { test, expect } from '../helpers/fixtures';
import { HUB_ENTRY_BEATS, waitForFloor } from '../helpers/boot';
import {
    clickInPage, enterBeachPlea, firedTips, readStory, readUntilBeat, waitInPage, walkOntoPickup,
} from '../helpers/tutorial-story';
import { followHandBacks, followJumps, type FollowTraceFrame } from '../../src/app/shared/lib/rendering/follow-handback';
import { waitForPlayerControl, walkIntoExit } from '../helpers/walk';
import { takeTurn } from '../helpers/dungeon-turn';
import { collapseStacks } from '../../src/app/shared/lib/items/item-stacking';
import { bankedLevel } from '../../src/app/features/dungeon/lib/progression/first-clear-cap';
import { TUTORIAL_REWARD } from '../../src/app/features/story/config/tutorial.config';
import { TUTORIAL_SKIP_GRANT_FLAG, tutorialHaul, tutorialSkipOwedItems } from '../../src/app/features/story/config/tutorial-haul';
import { BALANCE } from '../../src/app/shared/config/balance.config';

interface Row { itemId: string; qty: number }
/** One item's count over bag and storage together, wherever the grant routed it. */
const held = (rows: readonly Row[], id: string) => rows.filter(row => row.itemId === id).reduce((sum, row) => sum + row.qty, 0);

test.describe.configure({ mode: 'serial' });

/**
 * Quiz/Partner writes are the only arrangement. No story/home/reward flags
 * are seeded. The real Beach warning, Partner welcome and reload route are
 * the subject. Shared page, on `game.freshSave` (`helpers/fixtures.ts`): a
 * wipe and a reload give it the never-quizzed save it used to buy with a
 * cold boot (until 2026-10-17), and the one page changes viewport rather
 * than buying another context per size.
 */
test('Beach cancel preserves its story; phone confirmation pays the tutorial\'s haul once and welcomes home once', async ({ game }) => {
    await game.skipWithoutAssets();
    await game.page.setViewportSize({ width: 1280, height: 960 });
    let before!: { profile: { money: number; rankPoints: number }; bag: Row[]; storage: Row[] };
    let paid!: { money: number; rankPoints: number };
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
        // The welcome plays: its box is up with a line once the camp is built.
        await waitInPage(page, 'waiting for the welcome', () =>
            !!document.querySelector('app-story-text-dialog .story-line-sizer')?.getAttribute('data-text'));
        await readUntilBeat(page, 'home.arrival');
        await waitForPlayerControl(page);
        await expect(story).toBeHidden();
        // The camp's house stands before its welcome plays (see the floor
        // test below): checked once the welcome is read, not polled against
        // the camp's loading screen.
        expect(await page.evaluate(() => (window as any).__pmdTestApi.plotBase())).toMatchObject({
            terrain: 'forest', house: 'tent_charmander', houseDrawn: true,
        });
        const after = await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            return { profile: await api.getProfile(), bag: await api.bagContents(),
                storage: await api.storageContents(), flags: await api.getStoryFlags() };
        });
        // The skip grant (owner 2026-12-02): a skip from the beach carried
        // nothing off the floor, so it is handed the whole of what playing
        // the tutorial gives, and none of the rescue's own receipts.
        expect(after.profile.money).toBe(before.profile.money + TUTORIAL_REWARD.money);
        expect(after.profile.rankPoints).toBe(before.profile.rankPoints + TUTORIAL_REWARD.rp);
        const owed = tutorialSkipOwedItems();
        const beforeItems = [...before.bag, ...before.storage], afterItems: Row[] = [...after.bag, ...after.storage];
        for (const id of new Set([...beforeItems, ...afterItems].map(row => row.itemId).concat(Object.keys(owed)))) {
            expect(held(afterItems, id), `${id}: what the save held plus the skip grant`).toBe(held(beforeItems, id) + (owed[id] ?? 0));
        }
        expect(after.flags[TUTORIAL_SKIP_GRANT_FLAG]).toBe(true);
        paid = after.profile;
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
    // ...and paid once: Play after the reload settles the grant again and it adds nothing.
    const finalProfile = await page.evaluate(() => (window as any).__pmdTestApi.getProfile());
    expect(finalProfile.money).toBe(paid.money);
    expect(finalProfile.rankPoints).toBe(paid.rankPoints);
});

/**
 * The beach skip's camp is the road home's start too (owner prod 2026-11-28,
 * build 2026.11.28+3421acb): a new save skipped the tutorial, heard the
 * Partner's welcome, walked right toward the plaza, and the camp faded to
 * black for good, the yard's Decorate still drawn over it. That path goes
 * beach → camp without ever building the square, and the road handed off by
 * key alone, which Phaser refuses for a scene that does not exist: the
 * curtain went back up and the camp stayed faded out with its walker locked.
 * A reload's Play builds the square first, which is why it came back then.
 *
 * So the first walk out of a skipped tutorial's camp, with nothing arranged
 * but the quiz and the Partner, must reach the square. On `freshSave`, like
 * the test above: its closing reload leaves the main menu for the next reset.
 */
test('a beach skip\'s first walk out of camp reaches the square (owner prod 2026-11-28)', async ({ game }) => {
    await game.skipWithoutAssets();
    await game.page.setViewportSize({ width: 1280, height: 720 });
    const story = game.page.locator('app-story-text-dialog');
    await game.freshSave(async page => {
        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.completeQuiz('Docile', 'Charmander');
            await api.recruitPartner('Pikachu');
        });
        await page.getByRole('option', { name: /^play$/i }).press('Enter');
        await waitInPage(page, 'waiting for BeachIntroScene', () => (window as any).__pmdTestApi.currentScene() === 'BeachIntroScene');
        await expect(story).toBeVisible();
        await clickInPage(page, 'the story box\'s Skip tutorial button', story.getByRole('button', { name: 'Skip tutorial', exact: true }));
        const warning = page.getByRole('alertdialog');
        await clickInPage(page, 'the warning\'s Skip tutorial button', warning.getByRole('button', { name: 'Skip tutorial', exact: true }));
        await waitInPage(page, 'waiting for PlotScene', () => (window as any).__pmdTestApi.currentScene() === 'PlotScene');
        await readUntilBeat(page, 'home.arrival');
        await waitForPlayerControl(page);
        await expect(story).toBeHidden();

        // The road home is the camp's own, read off its map.
        const base = await page.evaluate(() => (window as any).__pmdTestApi.plotBase());
        const hub: { x: number; w: number } = base.exits.hub;
        expect(hub, 'the camp declares a way home').toBeTruthy();
        const toward = hub.x + hub.w / 2 > base.spawn.x ? 'ArrowRight' : 'ArrowLeft';
        await walkIntoExit(page, toward, 'HubWorldScene');
        // Standing in the square, not under a held fade.
        await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.playerPos())).not.toBeNull();
        await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.cameraEffects()?.cover)).toBe(0);
    });
});

/**
 * The tutorial run the floor test plays, pinned (`pinNextRunSeed`, consumed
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

/** The first authored pickup's tip (`apple_red` → `belly`, `tutorial-coach.ts`): its line is the owner's jump. */
const FIRST_PICKUP_TIP = 'belly';

/** Frames the camera trace keeps (about five minutes of drawing): far over this walk on a slow runner. */
const CAMERA_TRACE_CAP = 20_000;

/**
 * The floor test starts from the plea-stage save: every hub-entry beat but
 * the rescue's, and no Partner yet. It is its warm reset (`resetOptions`),
 * not a second reset of its own. Its run is `TUTORIAL_RUN_SEED`'s.
 *
 * A second-floor skip was a test here until 2026-11-05. It played this one's
 * pickup, then floor one's stairs by keyboard, then skipped on floor two
 * with the same retention assertions. What the skip captures is the live run
 * store whatever the floor (`loot-return.spec.ts` "captures the actual
 * sticky haul…", `tutorial-skip.service.spec.ts` "preserves earned
 * progress…"), the stairs walk is `tutorial-rescue`'s, and that test checks
 * the HUD's Skip is offered again on floor two.
 */
test.describe('from the plea-stage save', () => {
    test.use({ resetOptions: { beats: HUB_ENTRY_BEATS.filter(beat => beat !== 'act1.tutorial') } });

    /**
     * Arrangement is the existing plea-stage save (the cold open spent, the plea
     * owed: the square sends it to the beach), not an earned outcome. From
     * Let's go onward, every pickup is a real keyboard turn. No enemies/items,
     * money, XP, found-child, home or payment receipt are injected.
     */
    test('solo tutorial skip retains its real picked-up haul and live progression, topped up to the tutorial\'s haul', async ({ game }, testInfo) => {
        // The beach plea, a floor built, a pickup walk, the camp built and
        // the Partner's welcome read: one CPU's worth of scene builds and
        // story lines, not a stall. On one pinned core with a second process
        // competing for it (`taskset -c 0`, 2026-11-29) it took ~93s of
        // test clock, and ran out its 90s on the camp's loading screen at
        // 70% with the welcome still to come, the same report as the gate
        // runner's (deploy run 46244751424, nightly 2026-11-28): PlotScene,
        // no story box. Unloaded, the same core took ~74s. The time was the
        // plea (~17s), Let's go to a standing floor (~17s), the floor's
        // tips and pickup walk (~20s), the skip to PlotScene (~5s) and the
        // camp's load and welcome (~17s).
        test.slow();
        await game.skipWithoutAssets(['feature/district/forest.png']);
        const page = game.page;
        // The Partner and the run seed with Phaser's loop asleep (`arrange`),
        // not on the standing square: the recruit alone took 4.8s there.
        const before = await page.evaluate(async seed => {
            const api = (window as any).__pmdTestApi;
            return api.arrange(async () => {
                await api.recruitPartner('Pikachu');
                api.pinNextRunSeed(seed);
                return { profile: await api.getProfile(), bag: await api.bagContents(), storage: await api.storageContents() };
            });
        }, TUTORIAL_RUN_SEED);
        const story = page.locator('app-story-text-dialog');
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
        expect(initial.target.itemId, `the first authored pickup is the one ${FIRST_PICKUP_TIP} teaches`).toBe('apple_red');
        // The camera, every drawn frame, from the walk to the first pickup
        // until its line has been read and the follow has had the camera
        // back for a while. Each staged tip eases onto its subject (an
        // enemy, the apple's tile), back, and hands the camera to the
        // follow, which jumped at that frame on every one (owner playtest
        // 2026-11-29, `follow-handback.ts`).
        expect(await page.evaluate(cap => (window as any).__pmdTestApi.startCameraTrace(cap), CAMERA_TRACE_CAP)).toBe(true);
        await walkOntoPickup(page, declineJournal, initial.target.pos);
        await readStory(page, declineJournal);
        // The apple's tip is queued by the pickup and speaks on a later
        // turn, behind any tip that outranks it, so wait in place for it: a
        // real turn each (Space), its line read through the box.
        for (let turn = 0; !(await firedTips(page)).includes(FIRST_PICKUP_TIP); turn++) {
            expect(turn, `the ${FIRST_PICKUP_TIP} tip came within eight turns of the pickup`).toBeLessThan(8);
            await takeTurn(page, () => page.keyboard.press('Space'));
            await readStory(page, declineJournal);
        }
        await waitInPage(page, 'waiting for the follow to hold the camera for 30 frames after the tip handed it back', () => {
            const frames: { following: boolean }[] = (window as any).__pmdTestApi.peekCameraTrace();
            let held = 0;
            while (held < frames.length && frames[frames.length - 1 - held].following) held++;
            return held >= 30 && held < frames.length;
        });
        const trace: FollowTraceFrame[] = await page.evaluate(() => (window as any).__pmdTestApi.takeCameraTrace());
        expect(trace.length, 'the trace ran to the end, under its cap').toBeLessThan(CAMERA_TRACE_CAP);
        expect(followHandBacks(trace).length, 'the staged tips took the camera and gave it back').toBeGreaterThan(0);
        expect(followJumps(trace), 'no frame after a hand-back moves further than the follow lerp allows').toEqual([]);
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
        // The floor's Skip is the HUD toolbar's, beside Face (R70): the
        // floating launcher is the beach's alone and never draws on a floor.
        await expect(page.locator('app-tutorial-skip button')).toHaveCount(0);
        await clickInPage(page, 'the HUD Skip tutorial button', page.getByRole('toolbar', { name: 'HUD view' }).getByRole('button', { name: 'Skip tutorial', exact: true }));
        const warning = page.getByRole('alertdialog');
        await expect(warning.getByRole('button', { name: 'Keep playing', exact: true })).toBeFocused();
        await clickInPage(page, 'the warning\'s Skip tutorial button', warning.getByRole('button', { name: 'Skip tutorial', exact: true }));
        await waitInPage(page, 'waiting for PlotScene', () => (window as any).__pmdTestApi.currentScene() === 'PlotScene');
        await readUntilBeat(page, 'home.arrival');
        await waitForPlayerControl(page); await expect(story).toBeHidden();
        // The camp builds its house before its welcome plays
        // (`PlotScene.onDistrictCreate` awaits `createStructure`), so once
        // the welcome is read the house stands. Polled straight after
        // PlotScene became current, it raced the camp's own loading screen:
        // on one CPU the curtain was still up ("The connection is slow")
        // when the poll's 10s ran out (2026-11-29).
        expect(await page.evaluate(() => (window as any).__pmdTestApi.plotBase()?.houseDrawn), 'the camp\'s house is drawn').toBe(true);
        const after = await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            return { profile: await api.getProfile(), bag: await api.bagContents(), storage: await api.storageContents(),
                roster: await api.getRoster(), flags: await api.getStoryFlags() };
        });
        // The skip grant (owner 2026-12-02) lands on top of what the floor
        // gave: the Poké, the RP, the materials, and the floor items the run
        // did not carry out.
        expect(after.profile.money).toBe(before.profile.money + live.money + TUTORIAL_REWARD.money);
        expect(after.profile.rankPoints).toBe(before.profile.rankPoints + TUTORIAL_REWARD.rp);
        expect(after.flags[TUTORIAL_SKIP_GRANT_FLAG]).toBe(true);
        const allItems = [...after.bag, ...after.storage];
        const oldItems = [...before.bag, ...before.storage];
        const carried: Record<string, number> = {};
        for (const row of earned) carried[row.itemId] = (carried[row.itemId] ?? 0) + row.qty;
        const owed = tutorialSkipOwedItems(carried);
        // Tutorial entry MOVES the saved bag into initialHaul. Count only its
        // real net change, so carried supplies are neither duplicated nor lost.
        for (const id of new Set([...oldItems, ...initialHaul, ...earned, ...allItems].map(row => row.itemId).concat(Object.keys(owed)))) {
            const total = (rows: { itemId: string; qty: number }[]) => rows.filter(row => row.itemId === id).reduce((sum, row) => sum + row.qty, 0);
            expect(total(allItems), `retained ${id}, plus the skip grant`).toBe(total(oldItems) + total(earned) - total(initialHaul) + (owed[id] ?? 0));
            const sticky = (rows: { itemId: string; stickyQty?: number }[]) => rows.filter(row => row.itemId === id).reduce((sum, row) => sum + (row.stickyQty ?? 0), 0);
            expect(sticky(allItems), `retained sticky ${id}`).toBe(sticky(oldItems) + sticky(earned) - sticky(initialHaul));
        }
        // A leader still short of the tutorial's experience is raised to it, never lowered.
        const haul = tutorialHaul();
        const raised = expectedLeader.xp < haul.starterXp && expectedLeader.level <= BALANCE.starterLevel;
        expect(after.roster.find((entry: { id: string }) => entry.id === leader.id)).toMatchObject(
            raised ? { ...expectedLeader, xp: haul.starterXp, level: Math.max(expectedLeader.level, haul.starterLevel) } : expectedLeader);
        expect(after.flags['tutorial-skipped']).toBe(true);
        expect(after.flags['tutorial-skip-home-pending']).toBe(false);
        expect(after.flags['tutorial-child-found']).not.toBe(true);
        expect(after.flags['tutorial-reward-paid']).not.toBe(true);
        await testInfo.attach('earned-tutorial-skip-after', { body: JSON.stringify(after), contentType: 'application/json' });
    });

});
