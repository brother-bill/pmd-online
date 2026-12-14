import { test, expect } from '../helpers/fixtures';
import { advanceReadyLine } from '../helpers/tutorial-story';
import { waitForPlayerControl } from '../helpers/walk';

/**
 * A player writes a scene of their own and plays it (doc 90 §4, PS-8): the
 * Team Log's scene ledger, its Your stories tab, New story, two lines added
 * through the outline's Add row and typed into the editor, then Play from
 * this scene, read line by line in the real story box on the painted stage,
 * and the editor opening again on the same draft.
 *
 * What only a browser shows is the seam: real keys through the outline's
 * roving focus and the entry it opens, typing into a real field, the editor
 * closing for the painted stage (drawn on the canvas under every dialog),
 * the pack player on the standing square, and the editor coming back by key
 * with the draft that was parked. The outline's rows, undo, Check, the
 * pickers and the close check are `scene-editor-dialog.component.spec.ts`;
 * the edits are `pack-editing.spec.ts`; the ledger's tab is
 * `scene-ledger-dialog.component.spec.ts`; Enter and Space on every control
 * of the editor are `activation-keys.spec.ts`.
 *
 * The story stays in this device's story store (`pmd-player-stories`, outside
 * the save, doc 90 §8), which the warm reset does not wipe, so nothing here
 * assumes the shelf starts empty.
 */

const LINES = ['A scene of our own, at last.', 'And it plays in the real box.'];

test('builds a two-line scene in the editor and plays it', async ({ game }) => {
    await game.skipWithoutAssets();
    const { page } = game;
    // The pack player stands the hero and the Partner up (doc 90 §2), and the
    // warm reset's save has a starter only.
    await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        await api.arrange(() => api.recruitPartner('Pikachu'));
    });
    await waitForPlayerControl(page);

    // The ledger, the player's way: the Team Log's Story page, then Scenes.
    await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('log'));
    const log = page.locator('.pmd-dialog-pane').last();
    await log.getByRole('tab', { name: 'Story' }).press('Enter');
    await log.locator('[data-testid="team-log-scenes"]').press('Enter');
    const ledger = page.locator('.pmd-dialog-pane').last();
    await ledger.getByRole('tab', { name: /^Your stories/ }).press('Enter');
    await page.locator('[data-testid="player-story-new"]').press('Enter');

    const editor = page.locator('[data-testid="scene-editor"][data-state="opened"]');
    await expect(editor).toBeVisible();
    // The outline is one Tab stop: its cursor row holds the focus.
    await editor.locator('.outline-row[tabindex="0"]').focus();
    const focusedRow = () => page.evaluate(() => document.activeElement?.getAttribute('data-row') ?? null);
    for (const line of LINES) {
        // End is the scene's Add row; Enter opens its kinds, and a line lands
        // under the cursor with its field focused.
        await page.keyboard.press('End');
        await expect.poll(focusedRow).toBe('a0s0+');
        await page.keyboard.press('Enter');
        await editor.locator('[data-add="line"]').press('Enter');
        const say = editor.locator('textarea[data-field="lineSay"]');
        await expect(say).toBeFocused();
        await page.keyboard.type(line);
        await expect(say).toHaveValue(line);
        // Escape goes back to the outline, on the new line's row.
        await page.keyboard.press('Escape');
        await expect.poll(focusedRow).toMatch(/^a0s0b\d$/);
    }
    await expect(page.locator('[data-testid="scene-editor-status"]')).toHaveText('Saved on this device.');

    // Play from the line's scene: the editor closes for the painted stage and comes back after.
    const play = editor.locator('[data-play]');
    await expect(play).toBeEnabled();
    await play.press('Enter');
    for (const line of LINES) await advanceReadyLine(page, { shows: line });

    const back = page.locator('[data-testid="scene-editor"][data-state="opened"]');
    await expect(back).toBeVisible();
    await expect(page.locator('[data-testid="scene-editor-status"]')).toHaveText('Back in the editor.');
    await expect(back.locator('.outline-row[aria-current="true"] .row-text')).toHaveText(`Narrator: ${LINES[1]}`);
    await page.evaluate(() => (window as any).__pmdTestApi.closeDialogs());
    await expect(page.locator('.pmd-dialog-pane')).toHaveCount(0);
});
