import type { Page, Locator } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { plainStoryText } from '../helpers/tutorial-story';
import { waitForPlayerControl } from '../helpers/walk';
import { closeDialog } from '../helpers/close-dialog';
import EN from '../../public/i18n/en.json';

const COPY = EN.story.act1.wrongness1;
interface RecordSnapshot { beats: Record<string, boolean>; choices: Record<string, string> }
interface BoardApi {
    recruitPartner(species: string): Promise<unknown>;
    clearDungeonsThrough(count: number): Promise<void>;
    markStoryBeat(beat: string): Promise<void>;
    setStoryFlag(flag: string, value: boolean): Promise<void>;
    openHubStation(station: 'board'): boolean;
    getStoryRecord(): Promise<RecordSnapshot | null>;
    arrange(work: () => Promise<void>): Promise<void>;
}

async function arrangeRoad(page: Page): Promise<void> {
    // Arrange through existing real progression APIs, before the unlock can
    // schedule unrelated entry scenes. Leave both wrongness beats untouched.
    // With Phaser's loop asleep (`arrange`): written on the standing square
    // these ten writes cost 12s of each test on two pinned CPUs (2026-10-22).
    await page.evaluate(async () => {
        const api = (window as unknown as { __pmdTestApi: BoardApi }).__pmdTestApi;
        await api.arrange(async () => {
            await api.recruitPartner('Pikachu');
            for (const beat of ['act1.alakazam-sighting', 'act1.guild-induction', 'act1.vignette-bell']) {
                await api.markStoryBeat(beat);
            }
            await api.setStoryFlag('team-alakazam-intro', true);
            await api.clearDungeonsThrough(5);
        });
    });
    await waitForPlayerControl(page);
}

async function openBoard(page: Page): Promise<Locator> {
    expect(await page.evaluate(() =>
        (window as unknown as { __pmdTestApi: BoardApi }).__pmdTestApi.openHubStation('board'))).toBe(true);
    const board = page.getByRole('dialog', { name: 'Bulletin board', exact: true });
    await expect(board).toBeVisible();
    return board;
}

async function closeBoard(page: Page, board: Locator): Promise<void> {
    await closeDialog(board);
    await waitForPlayerControl(page);
}

async function cancellation(page: Page): Promise<Locator> {
    const posted = await openBoard(page);
    await expect(posted.getByText(COPY.post, { exact: true })).toBeVisible();
    await expect(posted.getByRole('button', { name: COPY.talk, exact: true })).toHaveCount(0);
    await closeBoard(page, posted);
    const board = await openBoard(page);
    await expect(board.getByText(COPY.cancel, { exact: true })).toBeVisible();
    await expect(board.getByRole('button', { name: COPY.talk, exact: true })).toBeEnabled();
    return board;
}

async function record(page: Page): Promise<RecordSnapshot | null> {
    return page.evaluate(() =>
        (window as unknown as { __pmdTestApi: BoardApi }).__pmdTestApi.getStoryRecord());
}

async function readLine(story: Locator, text: string): Promise<void> {
    await expect(story.locator('.story-line:not(.story-line-sizer)')).toHaveText(plainStoryText(text));
    const next = story.getByRole('button', { name: EN.story.box.advance, exact: true });
    await expect(next).toHaveClass(/\bready\b/);
    await next.press('Enter');
}

test('reading the canceled road closes the board before the optional Partner reaction', async ({ game }) => {
    const { page } = game;
    await game.skipWithoutAssets();
    await arrangeRoad(page);
    const board = await cancellation(page);
    const before = await record(page);
    expect(before?.beats['spine.act1.wrongness-posted']).toBe(true);
    expect(before?.beats['spine.act1.wrongness-1']).toBe(true);
    await board.getByRole('button', { name: COPY.talk, exact: true }).press('Enter');
    await expect(board).toBeHidden();
    const story = page.locator('app-story-text-dialog');
    await expect(story).toBeVisible();
    await expect(page.locator('app-bulletin-board-dialog')).toHaveCount(0);
    await expect(story.locator('.story-line:not(.story-line-sizer)')).toHaveText(plainStoryText(COPY.partner['1']));
    await expect(story.locator('img').first()).toBeVisible();
    await test.info().attach('Canceled road Partner response', { body: await page.screenshot(), contentType: 'image/png' });
    // The pair react (#5072 R42): the hero's line is theirs, between the Partner's.
    for (const line of [COPY.partner['1'], COPY.hero['1'], COPY.partner['2'], COPY.partner['3'], COPY.partner['4']]) {
        await readLine(story, line);
    }
    await expect(story).toBeHidden();
    await waitForPlayerControl(page);
    const after = await record(page);
    expect(after?.beats['spine.act1.wrongness-posted']).toBe(before?.beats['spine.act1.wrongness-posted']);
    expect(after?.beats['spine.act1.wrongness-1']).toBe(before?.beats['spine.act1.wrongness-1']);
    expect(after?.choices).toEqual(before?.choices);
    const gone = await openBoard(page);
    await expect(gone.getByText(COPY.post, { exact: true })).toHaveCount(0);
    await expect(gone.getByText(COPY.cancel, { exact: true })).toHaveCount(0);
    await expect(gone.getByRole('button', { name: COPY.talk, exact: true })).toHaveCount(0);
    await closeBoard(page, gone);
});

test('normally closing the canceled road does not queue a Partner response', async ({ game }) => {
    const { page } = game;
    await game.skipWithoutAssets();
    await arrangeRoad(page);
    const board = await cancellation(page);
    await closeBoard(page, board);
    await expect(page.locator('app-story-text-dialog')).toHaveCount(0);
    const gone = await openBoard(page);
    await expect(gone.getByText(COPY.cancel, { exact: true })).toHaveCount(0);
    await expect(gone.getByRole('button', { name: COPY.talk, exact: true })).toHaveCount(0);
    await closeBoard(page, gone);
    await expect(page.locator('app-story-text-dialog')).toHaveCount(0);
});
