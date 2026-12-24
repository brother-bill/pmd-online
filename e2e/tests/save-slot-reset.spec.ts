import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { openApp } from '../helpers/boot';

/**
 * Both save slots for everyone, and Settings → Reset this save (owner
 * 2026-12-02), as a guest plays them: past the quiz in slot 1, over to a
 * brand new slot 2 and back with no story finished, then slot 1 reset
 * through Settings (Cancel first, then the team's name typed and Erase),
 * onto a fresh save whose Play is the personality quiz, with slot 2 still
 * holding its own team.
 *
 * A browser test because the seams are the browser's: a switch and a reset
 * each end in a real reload into a different IndexedDB database, and the
 * confirm is a real dialog over Settings, read and typed into. The rules
 * (what the reset forgets, who may reset, the refusals) are unit specs:
 * `save-slots.service.spec.ts`, `save-slots-section.component.spec.ts` and
 * `reset-save-dialog.component.spec.ts`.
 *
 * Shared page, on `game.freshSave`: the test ends at the main menu of a save
 * that never took the quiz, where the next reset cannot walk home from, and
 * `freshSave` puts localStorage (the slot pointer with it) back afterwards,
 * so every later test is in slot 1 again. The starters are stamped through
 * `completeQuiz`, the arrangement of a journey's start; playing the quiz is
 * `quiz.spec.ts`'s subject. Slot 2's database from an earlier run on this
 * worker is deleted first, so slot 2 really is a new player's.
 *
 * Two screenshots of the confirm go to the test's output folder: the phone
 * (360x780, the Cancel pass) and the desktop (the Erase pass).
 */

const SLOT_ONE_TEAM = 'Team Ember';
const SLOT_TWO_TEAM = 'Team Tide';

const api = <T>(page: Page, fn: () => T | Promise<T>) => page.evaluate(fn);

/** The main menu after a reload, with the test API up. */
async function atMainMenu(page: Page): Promise<void> {
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, undefined, { timeout: 60_000 });
    await expect(page.getByRole('option', { name: /^play$/i })).toBeVisible({ timeout: 60_000 });
}

/** Run `act`, which ends in the page reloading itself, and wait for the main menu it comes back to. */
async function reloadsInto(page: Page, act: () => Promise<void>): Promise<void> {
    await page.evaluate(() => ((window as any).__beforeSlotReload = true));
    await act();
    await page.waitForFunction(() => !(window as any).__beforeSlotReload, undefined, { timeout: 60_000 });
    await atMainMenu(page);
}

/**
 * Settings → Account, where the save slots are. Settings reopens on the tab
 * it was left on this session, so the tab is picked every time.
 */
async function openSettings(page: Page) {
    await page.getByRole('option', { name: /^settings$/i }).click();
    const settings = page.locator('app-settings-dialog');
    await settings.getByRole('tab', { name: 'Account', exact: true }).click();
    await expect(settings.locator('app-save-slots-section')).toBeVisible();
    return settings;
}

/** Settings → Save slots → the other slot's button, and yes to the question. */
async function switchTo(page: Page, slot: 1 | 2, button: RegExp): Promise<void> {
    const settings = await openSettings(page);
    const row = settings.locator(`[data-testid="save-slot-${slot}"]`);
    await expect(row).not.toContainText(/locked/i);
    await reloadsInto(page, async () => {
        await row.getByRole('button', { name: button }).click();
        await page.getByRole('alertdialog').getByRole('button', { name: button }).click();
    });
}

async function saveState(page: Page) {
    return page.evaluate(async () => {
        const testApi = (window as any).__pmdTestApi;
        const record = await testApi.getStoryRecord();
        return {
            quizCompleted: await testApi.isQuizCompleted(),
            team: (await testApi.getProfile()).teamName as string,
            roster: ((await testApi.getRoster()) as { species: string }[]).map(entry => entry.species),
            beats: Object.keys(record?.beats ?? {}).length,
        };
    });
}

async function stampStarter(page: Page, species: string, team: string): Promise<void> {
    await page.evaluate(
        async ([starter, name]) => {
            const testApi = (window as any).__pmdTestApi;
            await testApi.completeQuiz('Docile', starter);
            await testApi.setTeamName(name);
        },
        [species, team] as const,
    );
}

/** Slot 2's database, gone: nothing has it open while slot 1 is the one in use. */
async function deleteSlotTwo(page: Page): Promise<void> {
    await page.evaluate(async () => {
        const names = (await indexedDB.databases()).map(db => db.name ?? '').filter(name => name.includes('pmd_online_db_slot2'));
        await Promise.all(
            names.map(
                name =>
                    new Promise<void>((resolve, reject) => {
                        const request = indexedDB.deleteDatabase(name);
                        request.onsuccess = () => resolve();
                        request.onerror = () => reject(request.error);
                        request.onblocked = () => reject(new Error(`${name} is open`));
                    }),
            ),
        );
    });
}

test('a guest uses both slots without the story, resets slot 1 from Settings, and slot 2 is untouched', async ({
    game,
}, testInfo) => {
    await game.skipWithoutAssets();
    await game.freshSave(async page => {
        await deleteSlotTwo(page);

        // Slot 1: past the quiz, the story barely begun.
        await stampStarter(page, 'Charmander', SLOT_ONE_TEAM);
        expect(await saveState(page)).toMatchObject({ quizCompleted: true, team: SLOT_ONE_TEAM, roster: ['Charmander'] });

        // Slot 2 is open to a player who has finished nothing: a new adventure there.
        await switchTo(page, 2, /start a new adventure/i);
        expect(await saveState(page)).toEqual({ quizCompleted: false, team: expect.any(String), roster: [], beats: 0 });
        await stampStarter(page, 'Squirtle', SLOT_TWO_TEAM);

        // …and back to slot 1, which is as it was left.
        await switchTo(page, 1, /^switch$/i);
        expect(await saveState(page)).toMatchObject({ quizCompleted: true, team: SLOT_ONE_TEAM, roster: ['Charmander'] });

        // Reset this save, on a phone: the question names the slot and the
        // team, opens on Cancel, and Cancel changes nothing.
        await page.setViewportSize({ width: 360, height: 780 });
        let settings = await openSettings(page);
        const reset = settings.getByRole('button', { name: 'Reset Slot 1' });
        await reset.click();
        let confirm = page.locator('app-reset-save-dialog');
        await expect(confirm).toBeVisible();
        await expect(confirm.getByRole('heading', { name: 'Reset Slot 1?' })).toBeVisible();
        await expect(confirm).toContainText(SLOT_ONE_TEAM);
        await expect(confirm).toContainText('This cannot be undone.');
        await expect(confirm).toContainText('Slot 2 and your settings are not changed');
        const cancel = confirm.getByRole('button', { name: 'Cancel' });
        await expect(cancel).toBeFocused();
        await expect(confirm.getByRole('button', { name: 'Erase Slot 1' })).toBeInViewport();
        await expect(cancel).toBeInViewport();
        await page.screenshot({ path: testInfo.outputPath('reset-confirm-phone.png') });
        await cancel.click();
        await expect(confirm).toHaveCount(0);
        await expect(reset).toBeFocused();
        expect(await saveState(page)).toMatchObject({ quizCompleted: true, team: SLOT_ONE_TEAM, roster: ['Charmander'] });
        await page.keyboard.press('Escape');
        await expect(settings).toHaveCount(0);

        // On the desktop: Erase with the wrong name refuses, the right one erases.
        await page.setViewportSize({ width: 1280, height: 720 });
        settings = await openSettings(page);
        await settings.getByRole('button', { name: 'Reset Slot 1' }).click();
        confirm = page.locator('app-reset-save-dialog');
        await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
        const field = confirm.getByLabel(`To confirm, type the team name: ${SLOT_ONE_TEAM}`);
        await field.fill('Team Embers');
        await confirm.getByRole('button', { name: 'Erase Slot 1' }).click();
        await expect(confirm).toContainText('That is not the team name.');
        await expect(field).toBeFocused();
        expect(await saveState(page)).toMatchObject({ quizCompleted: true, team: SLOT_ONE_TEAM });
        await field.fill(SLOT_ONE_TEAM);
        await page.screenshot({ path: testInfo.outputPath('reset-confirm-desktop.png') });
        // The prompt takes no Enter in the first moments after it opens
        // (`ConfirmGrace`, `BALANCE.confirmGraceMs`), and this page types the
        // name faster than that, so a press it refused is pressed again.
        await reloadsInto(page, () =>
            expect(async () => {
                if (await confirm.count()) await field.press('Enter', { timeout: 1_000 });
                await expect(confirm).toHaveCount(0, { timeout: 500 });
            }).toPass({ timeout: 10_000 }),
        );

        // A fresh save in slot 1, said so, whose Play is the personality quiz.
        await expect(page.locator('app-transfer-notice-banner')).toContainText('This save slot was reset');
        expect(await saveState(page)).toEqual({ quizCompleted: false, team: expect.any(String), roster: [], beats: 0 });
        expect(await api(page, () => (window as any).__pmdTestApi.getProfile().then((p: { teamName: string }) => p.teamName)))
            .not.toBe(SLOT_ONE_TEAM);
        await page.getByRole('option', { name: /^play$/i }).click();
        await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'PersonalityQuizScene', undefined, {
            timeout: 30_000,
        });
        await expect(page.locator('app-personality-quiz-overlay lib-game-menu')).toBeVisible({ timeout: 30_000 });

        // Slot 2 never moved.
        await openApp(page);
        await atMainMenu(page);
        await switchTo(page, 2, /^switch$/i);
        expect(await saveState(page)).toMatchObject({ quizCompleted: true, team: SLOT_TWO_TEAM, roster: ['Squirtle'] });
    });
});
