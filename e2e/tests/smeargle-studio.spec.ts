import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { nextFrame, waitForPlayerControl } from '../helpers/walk';
import EN from '../../public/i18n/en.json';

/**
 * Smeargle's look studio in the square (owner playtest 2026-11-21: "smeargle
 * in the town square, is infront of his booth/shop … he just stands there
 * and says random things").
 *
 * The journey: stand in front of his counter, press `[E]`, read his one
 * greeting, and land in your own player card with Edit look already open,
 * focus on the piece you wear. What only a browser shows is the hand-off
 * between three surfaces on real input: the walk-up prompt (Phaser), the
 * story box (DOM, closed by the square before the card goes up) and the
 * card (DOM, over a figure Phaser draws).
 *
 * The rules around it are unit specs: where he stands and that the prompt is
 * offered from the plaza (`square-studio.spec.ts`), the press's order and
 * its refusals (`hub-studio.spec.ts`), the card opening in Edit look
 * (`player-card.component.spec.ts`), and what Edit look does with a piece
 * (`own-card-edit-look.spec.ts` in a browser).
 */

const STUDIO = 'npc:HubWorldScene:smeargle';
const GREETINGS = Object.values(EN.story.square.townsfolk.smeargle);

interface StudioApi {
    squareTownsfolk(): { standing: { id: string; x: number; y: number }[] } | null;
    squareV5(): { layout: string } | null;
    placeWalker(x: number, y: number): boolean;
    hubStations(): { prompt: string | null };
}

function smeargle(page: Page): Promise<{ x: number; y: number } | null> {
    return page.evaluate(() => {
        const report = (window as unknown as { __pmdTestApi: StudioApi }).__pmdTestApi.squareTownsfolk();
        const row = report?.standing.find(r => r.id === 'smeargle');
        return row ? { x: row.x, y: row.y } : null;
    });
}

function prompt(page: Page): Promise<string | null> {
    return page.evaluate(() => (window as unknown as { __pmdTestApi: StudioApi }).__pmdTestApi.hubStations().prompt);
}

test('[E] at Smeargle\'s counter: one greeting, then your own card in Edit look', async ({ game }) => {
    await game.skipWithoutAssets();
    const { page } = game;
    await waitForPlayerControl(page);

    // He stands behind the counter on v5, every player's square.
    expect(await page.evaluate(() => (window as unknown as { __pmdTestApi: StudioApi }).__pmdTestApi.squareV5()?.layout)).toBe('v5');
    await expect.poll(() => smeargle(page), { message: 'Smeargle is not standing in the square' }).toEqual({ x: 760, y: 479 });

    // In front of the counter, on the plaza (the walk there is the unit
    // spec's), and the prompt names his studio.
    expect(await page.evaluate(
        (at: { x: number; y: number }) => (window as unknown as { __pmdTestApi: StudioApi }).__pmdTestApi.placeWalker(at.x, at.y),
        { x: 760, y: 504 },
    )).toBe(true);
    await nextFrame(page);
    await nextFrame(page);
    await expect.poll(() => prompt(page), { message: 'the walk-up prompt does not name the studio' }).toBe(STUDIO);

    // [E]: his greeting, with his face.
    await page.keyboard.press('KeyE');
    const dialog = page.locator('app-story-text-dialog');
    await expect(dialog).toBeVisible();
    const line = dialog.locator('.story-line:not(.story-line-sizer)');
    const next = dialog.getByRole('button', { name: EN.story.box.advance, exact: true });
    await expect(next).toHaveClass(/\bready\b/);
    expect(GREETINGS).toContain(await line.innerText());
    await expect(dialog).toContainText('Smeargle');
    await next.press('Enter');
    await expect(dialog).toBeHidden();

    // …and the card, over the walker, with Edit look open and focus on the
    // piece worn in the first slot (the reset leader wears nothing).
    const card = page.locator('app-player-card lib-game-popover.player-card');
    await expect(card).toBeVisible();
    const done = card.getByRole('button', { name: 'Done' });
    await expect(done).toHaveAttribute('aria-expanded', 'true');
    const noHat = card.getByRole('group', { name: 'Hat' }).getByRole('radio', { name: 'No hat' });
    await expect(noHat).toBeChecked();
    await expect(noHat).toBeFocused();
    await expect(card.locator('img.figure-art')).toHaveAttribute('src', /^data:image\/png/);

    // Escape leaves Edit look first, then the card; the square is the player's again.
    await page.keyboard.press('Escape');
    const editLook = card.getByRole('button', { name: 'Edit look' });
    await expect(editLook).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
    await waitForPlayerControl(page);
});
