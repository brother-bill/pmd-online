import { dailyJobsFor, type Mission } from '@singularity/pmd-contracts';
import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { waitForFloor } from '../helpers/boot';
import { advanceReadyLine } from '../helpers/tutorial-story';
import { waitBudget } from '../helpers/test-clock';
import { RELEASED_PIT_ROW } from '../../src/testing/parked-rows.fixture';

/**
 * A daily job with a Pit run saved on B1050F (owner, 2026-12-27: any saved
 * run refused every job). The job is taken on the real board, played and
 * turned in, and the Pit run, a row a released build wrote, is then resumed
 * from the expedition board as it was left.
 *
 * Every kind of job, the other kinds of saved run, a party and a cloud
 * restore are unit-pinned (`saved-run-jobs.spec.ts`,
 * `saved-run-entries.spec.ts`). The browser's part is the board's button, the
 * question at the gate, the turn-in on arrival and the Pit's real floor.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const FIND = (job: Mission) => job.type === 'find-item' && !job.variant && job.dungeonId === 'tiny-woods';

/**
 * The next day with a plain find-item job in Tiny Woods, for a team that has
 * only been there, at noon in New York. Its client is on the board once, so
 * its name names the row.
 */
function dayWithTheJob(): { at: number; job: Mission } {
    for (let days = 0; days < 400; days++) {
        const dateUtc = new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
        const boards = [['tiny-woods'], ['tiny-woods', 'frosty-forest']].map(reached => dailyJobsFor({ dateUtc, reached, posted: [] }));
        const job = boards[0].find(FIND);
        if (job && boards.every(board => board.some(({ id }) => id === job.id) && board.filter(({ client }) => client === job.client).length === 1)) {
            return { at: Date.parse(`${dateUtc}T17:00:00Z`), job };
        }
    }
    throw new Error('no day has the job');
}

/**
 * The turn-in's own signals (`__pmdTestApi.sceneReplay`), waited on before
 * anything looks for what follows them. The job's client comes on stage once
 * the square is up and its sheets have arrived, then walks up on the game's
 * clock, and walks off again after the last line. A busy computer stretches
 * each of those, and none of them is the box's or the summary's to answer
 * for. Bounded by what the test has left.
 */
async function clientOnStage(page: Page, want: 'arrived' | 'gone'): Promise<void> {
    await page.waitForFunction(
        on => {
            const { scene, actors, moving } = (window as any).__pmdTestApi.sceneReplay();
            return scene === 'HubWorldScene' && !moving && (actors.length > 0) === on;
        },
        want === 'arrived',
        { timeout: waitBudget() },
    );
}

test('a daily job is taken, played and turned in beside a saved Pit run, which then resumes as it was left', async ({ game }) => {
    const { page } = game;
    await game.skipWithoutAssets();
    const { at, job } = dayWithTheJob();

    await page.evaluate(async ({ now, row }) => {
        const api = (window as any).__pmdTestApi;
        api.serverClock({ offsetMs: now - Date.now(), trusted: true });
        await api.arrange(async () => {
            await api.setStoryFlag('team-alakazam-intro');
            await api.markCleared('tiny-woods');
            const leader = (await api.getRoster()).find((member: { partySlot: number }) => member.partySlot === 0);
            const { id: _id, updatedAt: _updatedAt, party: _party, ...run } = row;
            await api.saveRunState({ ...run, pitParty: [{ ...row.pitParty![0], rosterId: leader.id }] });
        });
    }, { now: at, row: RELEASED_PIT_ROW });
    const saved = await page.evaluate(() => (window as any).__pmdTestApi.getRunState('the-pit'));

    // ── the board takes the job ──
    await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('board'));
    const board = page.getByRole('dialog', { name: 'Bulletin board' });
    const accept = board.getByRole('button', { name: new RegExp(`^accept mission .*${job.client}`, 'i') });
    await expect(board.getByRole('button', { name: /^accept mission /i }).first()).toBeVisible();
    // The board pages by what fits, so the job may be further down
    await expect(async () => {
        if (!(await accept.isVisible())) await board.getByRole('button', { name: 'Next page' }).click({ timeout: 1000 });
        await expect(accept).toBeVisible({ timeout: 1000 });
    }).toPass();
    await accept.click();
    await expect(board.getByText('Mission accepted! Objectives appear on the target floor.')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(board).toHaveCount(0);

    // ── the gate asks about the Pit run once, starting on Set out, and goes on ──
    await page.evaluate(() => void (window as any).__pmdTestApi.enterDungeon('tiny-woods'));
    const question = page.getByRole('alertdialog', { name: 'Unfinished expedition' });
    await expect(question).toContainText('You have a saved run on B1050F of');
    const setOut = question.getByRole('button', { name: 'Set out for Tiny Woods', exact: true });
    await expect(setOut).toBeFocused();
    // A press this soon after the question opened is the last dialog's (`ConfirmGrace`)
    await expect(async () => {
        if (await question.isVisible()) await page.keyboard.press('Enter');
        await expect(question).toHaveCount(0, { timeout: 500 });
    }).toPass();
    await waitForFloor(page);
    const before = await page.evaluate(() => (window as any).__pmdTestApi.getProfile() as { money: number; rankPoints: number });

    // ── the item is found and the job finished ──
    await page.evaluate(target => {
        const api = (window as any).__pmdTestApi;
        api.clearEnemies();
        api.placeFloorItem(target);
        api.takeFloorItem();
    }, job.target!);
    await page.getByRole('button', { name: 'Leave the dungeon', exact: true }).click();
    await page.locator('app-expedition-results-dialog').getByRole('button', { name: 'Return to town' }).click();

    // ── the square turns the job in first, then offers the Pit run ──
    const expeditions = page.locator('app-expedition-board-dialog');
    const summary = page.getByRole('dialog', { name: 'Jobs turned in' });
    const skip = page.getByRole('button', { name: 'Skip the thank-yous' });
    await clientOnStage(page, 'arrived');
    await expect(skip).toBeVisible();
    await skip.click();
    await clientOnStage(page, 'gone');
    await expect(summary).toBeVisible();
    await expect(expeditions).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(summary).toHaveCount(0);
    await expect(expeditions).toBeVisible();
    const after = await page.evaluate(async id => {
        const api = (window as any).__pmdTestApi;
        const { money, rankPoints } = await api.getProfile();
        return { money, rankPoints, status: (await api.getMissions()).find((doc: { id: string }) => doc.id === id)?.status };
    }, job.id);
    expect(after.status).toBe('claimed');
    expect(after.rankPoints).toBe(before.rankPoints + job.reward.rp);
    expect(after.money).toBeGreaterThanOrEqual(before.money + job.reward.money);

    // ── the Pit run is untouched, and comes back ──
    expect(await page.evaluate(() => (window as any).__pmdTestApi.getRunState('the-pit'))).toEqual(saved);
    await expeditions.getByRole('button', { name: /^resume pit of \d+ trials$/i }).click();
    // B1050F is a trial: its guardian speaks before the leader may move
    for (;;) {
        const next = await page.waitForFunction(() => {
            if ((window as any).__pmdTestApi.playerPromptReady()) return 'floor';
            return document.querySelector('app-story-text-dialog') ? 'line' : false;
        }).then(handle => handle.jsonValue());
        if (next === 'floor') break;
        await advanceReadyLine(page);
    }
    const back = await page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        const { floorNumber, player } = api.dungeonState();
        return { isPit: api.runState().isPit, floorNumber, level: player.stats.level, moves: player.moves, bag: api.runBagStacks() };
    });
    expect(back).toMatchObject({ isPit: true, floorNumber: saved.floorNumber, level: saved.pitParty[0].level });
    for (const { itemKey, count } of saved.inventory as { itemKey: string; count: number }[]) {
        const held = (back.bag as { itemKey: string; count: number }[]).filter(stack => stack.itemKey === itemKey);
        expect(held.reduce((sum, stack) => sum + stack.count, 0), itemKey).toBeGreaterThanOrEqual(count);
    }
});
