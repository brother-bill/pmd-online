import { readFile } from 'node:fs/promises';
import type { FileChooser, Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { openApp } from '../helpers/boot';

/**
 * Settings → Save slots → Download save and Load save file (ticket 5418), as
 * a guest moving their save to another origin: past the quiz, the save
 * downloaded through the browser's real download, every bit of storage wiped
 * (the save database and localStorage, which is what a new origin or a new
 * phone has), then the file picked in the browser's real file chooser, the
 * question answered, and the team is back after the reload.
 *
 * A browser test because the seams are the browser's: a Blob URL download, a
 * file chooser, and a reload into the imported database. The format's rules
 * (refusals, the newer-save check, the name) are unit specs:
 * `save-file.spec.ts`, `save-file.service.spec.ts`,
 * `save-slots.service.spec.ts`, `save-slots-section.component.spec.ts` and
 * `sync.save-file.spec.ts`.
 *
 * Shared page, on `game.freshSave`: the wipe in the middle leaves a save that
 * never took the quiz, and `freshSave` puts localStorage back afterwards. The
 * starter is stamped through `completeQuiz`, the arrangement of a journey's
 * start; playing the quiz is `quiz.spec.ts`'s subject.
 */

const TEAM = 'Team Ember';

/** The main menu after a reload, with the test API up. */
async function atMainMenu(page: Page): Promise<void> {
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, undefined, { timeout: 60_000 });
    await expect(page.getByRole('option', { name: /^play$/i })).toBeVisible({ timeout: 60_000 });
}

/** Run `act`, which ends in the page reloading itself, and wait for the main menu it comes back to. */
async function reloadsInto(page: Page, act: () => Promise<void>): Promise<void> {
    await page.evaluate(() => ((window as any).__beforeFileReload = true));
    await act();
    await page.waitForFunction(() => !(window as any).__beforeFileReload, undefined, { timeout: 60_000 });
    await atMainMenu(page);
}

/**
 * Settings → Account, where the save slots are. Settings reopens on the tab
 * it was left on this session, so the tab is picked every time.
 */
async function openSettings(page: Page) {
    await page.getByRole('option', { name: /^settings$/i }).click();
    const settings = page.locator('app-audio-settings-dialog');
    await settings.getByRole('tab', { name: 'Account', exact: true }).click();
    await expect(settings.locator('app-save-slots-section')).toBeVisible();
    return settings;
}

/**
 * Every file chooser the page opens, in order, through ONE listener held
 * until `stop`. Never a `page.waitForEvent('filechooser')` right before a
 * `keyboard.press`. Adding the first `filechooser` listener is what turns on
 * Chromium's chooser interception (`Page.setInterceptFileChooserDialog`), and
 * Playwright's client sends that subscription without awaiting it. A
 * keypress, which has no actionability checks to wait on, can reach the page
 * first: the chooser then opens with nothing intercepting it, no event comes, and the
 * test runs out its 90s (nightly 47613865218). It passed until #2351 only
 * because the trace's before-action DOM snapshot delayed the press. Held
 * from before the first pick, interception is on well before any key is
 * pressed, and it never toggles between the two picks.
 */
function fileChoosers(page: Page): { next: () => Promise<FileChooser>; stop: () => void } {
    const opened: FileChooser[] = [];
    const waiting: ((chooser: FileChooser) => void)[] = [];
    const listener = (chooser: FileChooser) => {
        const resolve = waiting.shift();
        if (resolve) resolve(chooser);
        else opened.push(chooser);
    };
    page.on('filechooser', listener);
    return {
        next: () => {
            const chooser = opened.shift();
            return chooser ? Promise.resolve(chooser) : new Promise(resolve => waiting.push(resolve));
        },
        stop: () => page.off('filechooser', listener),
    };
}

async function saveState(page: Page) {
    return page.evaluate(async () => {
        const testApi = (window as any).__pmdTestApi;
        return {
            quizCompleted: await testApi.isQuizCompleted(),
            team: (await testApi.getProfile()).teamName as string,
            roster: ((await testApi.getRoster()) as { species: string }[]).map(entry => entry.species),
        };
    });
}

test('a guest downloads their save, loses all storage, loads the file, and the team is back', async ({ game }, testInfo) => {
    await game.skipWithoutAssets();
    await game.freshSave(async page => {
        await page.evaluate(async name => {
            const testApi = (window as any).__pmdTestApi;
            await testApi.completeQuiz('Docile', 'Charmander');
            await testApi.setTeamName(name);
        }, TEAM);
        expect(await saveState(page)).toEqual({ quizCompleted: true, team: TEAM, roster: ['Charmander'] });

        // Download save: a real download, named for the team and the day.
        let settings = await openSettings(page);
        const downloading = page.waitForEvent('download');
        await settings.getByRole('button', { name: 'Download save' }).click();
        const download = await downloading;
        expect(download.suggestedFilename()).toMatch(/^pmd-online-team-ember-\d{4}-\d{2}-\d{2}\.json$/);
        const path = testInfo.outputPath(download.suggestedFilename());
        await download.saveAs(path);
        const file = JSON.parse(await readFile(path, 'utf8')) as Record<string, any>;
        expect(file).toMatchObject({ format: 'pmd-online-save', formatVersion: 1, teamName: TEAM });
        expect(file['schemaVersion']).toBe(file['save'].schemaVersion);
        expect(file['save'].roster.map((entry: { species: string }) => entry.species)).toEqual(['Charmander']);
        // A guest's file is this device's copy: only an account signed in
        // online gets the server's signature on it (a161e6ca5, #5944).
        await expect(settings.locator('app-save-slots-section [role="status"]')).toContainText(
            `Your save was downloaded as ${download.suggestedFilename()} from this device's copy.`,
        );
        await page.keyboard.press('Escape');
        await expect(settings).toHaveCount(0);

        // Every bit of storage gone, as on another origin or a new phone.
        await page.evaluate(async () => {
            await (window as any).__pmdTestApi.resetSave();
            localStorage.clear();
        });
        await openApp(page);
        await atMainMenu(page);
        expect(await saveState(page)).toMatchObject({ quizCompleted: false, roster: [] });

        // A file that is not a save is refused in words, and nothing changes.
        const choosers = fileChoosers(page);
        settings = await openSettings(page);
        const load = settings.getByRole('button', { name: 'Load save file' });
        let choosing = choosers.next();
        await load.click();
        await (await choosing).setFiles({ name: 'notes.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') });
        await expect(settings.locator('app-save-slots-section [role="status"]')).toContainText('That file is not a PMD Online save file. Nothing changed.');
        await expect(page.getByRole('alertdialog')).toHaveCount(0);

        // Load save file by keyboard: Enter on the button opens the picker.
        await load.focus();
        choosing = choosers.next();
        await page.keyboard.press('Enter');
        await (await choosing).setFiles(path);
        choosers.stop();
        const confirm = page.getByRole('alertdialog');
        await expect(confirm.getByRole('heading', { name: 'Load this save into Slot 1?' })).toBeVisible();
        await expect(confirm).toContainText(`${TEAM} from the file`);
        await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
        await page.screenshot({ path: testInfo.outputPath('load-confirm.png') });
        await reloadsInto(page, () => confirm.getByRole('button', { name: 'Load into Slot 1' }).click());

        // The team is back, and the game says so.
        await expect(page.locator('app-transfer-notice-banner')).toContainText('The save file was loaded into this slot.');
        expect(await saveState(page)).toEqual({ quizCompleted: true, team: TEAM, roster: ['Charmander'] });
    });
});
