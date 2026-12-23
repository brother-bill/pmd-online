import { test, expect } from '../helpers/fixtures';
import { hubMenuRow, openHubMenu } from '../helpers/hub-menu';

/**
 * Your own player card, and its Edit look (#4561), in the square.
 *
 * What only a browser shows is the seam between three renderers: the card
 * is DOM, its figure is a PNG Phaser draws for it (`snapshotFigure`, on a
 * real WebGL context), and the walker is Phaser's own sprite, dressed by
 * the save write Edit look makes (`AppearanceService.set`, then the town
 * map's appearance bind, then presence). The rules around it are unit
 * specs: which pieces are listed and how a look is swapped
 * (`player-card.component.spec.ts`, `player-card.model`), the save queue
 * (`own-look.service.spec.ts`), the click, tap and `[E]` on the walker
 * (`district-peer-card.spec.ts`), the Tab menu row
 * (`hub-menu.component.spec.ts`).
 *
 * Adjust (owner 2026-12-23) adds a fourth: the Wardrobe dialog over the card,
 * whose save has to reach the card's figure, and whose close has to land focus
 * back on Adjust; then the same dialog from the menu's Team page, over the
 * menu. The save order between the two is unit specs.
 *
 * The journey is a player's: the menu, Friends, Your card, Edit look, a hat,
 * Adjust, then the menu, Team, Wardrobe. The
 * Straw hat is free (in every wardrobe), the Top hat is earned at the café
 * and a fresh save does not own it, so it must not be listed at all. The
 * fixture's next reset wipes the look.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via a Node-scope helper.

interface Worn {
    walker: string[] | null;
    presence: string[];
}

test('Edit look puts a hat on the card\'s figure and on the walker in the square', async ({ game }) => {
    await game.skipWithoutAssets();
    const { page } = game;
    const worn = (): Promise<Worn> => page.evaluate(() => (window as any).__pmdTestApi.wornAccessories());

    await expect.poll(async () => (await worn()).walker, { message: 'the reset leader should stand bare' }).toEqual([]);

    // The menu → Friends → Your card (owner 2026-12-06: it left Team).
    await openHubMenu(page);
    // By its test id: a guest's row also says "Account needed" beside its name.
    await page.getByTestId('hub-menu-friends').click();
    await hubMenuRow(page, 'Your card').click();

    const card = page.locator('app-player-card lib-game-popover.player-card');
    await expect(card).toBeVisible();
    // Opened from the menu is a key opening: focus is in the card, on its first control.
    const editLook = card.getByRole('button', { name: 'Edit look' });
    await expect(editLook).toBeFocused();

    // The figure Phaser drew for the card: the leader facing down, bare.
    const figure = card.locator('img.figure-art');
    await expect(figure).toHaveAttribute('src', /^data:image\/png/);
    const bare = await figure.getAttribute('src');

    await editLook.click();
    await expect(card.getByRole('button', { name: 'Done' })).toHaveAttribute('aria-expanded', 'true');
    const hats = card.getByRole('group', { name: 'Hat' });
    await expect(hats.getByRole('radio', { name: 'No hat' })).toBeChecked();
    // Only what the player may wear is listed: an unowned piece is not there at all.
    await expect(hats.getByRole('radio', { name: 'Top hat' })).toHaveCount(0);

    await hats.getByRole('radio', { name: 'Straw hat' }).check();

    // The preview: a new figure, drawn in the hat.
    await expect.poll(() => figure.getAttribute('src'), { message: 'the card\'s figure was not redrawn' }).not.toBe(bare);
    await expect(figure).toHaveAttribute('src', /^data:image\/png/);

    // …and the walker in the square, and what the room is told it wears.
    await expect
        .poll(worn, { message: 'the walker in the square did not put the hat on' })
        .toEqual({ walker: ['straw-hat'], presence: ['straw-hat'] });

    // Adjust: the wardrobe on its Adjust tab, for this Pokémon, over the card.
    const inHat = await figure.getAttribute('src');
    const adjust = card.getByRole('button', { name: 'Adjust' });
    await adjust.focus();
    await page.keyboard.press('Enter');
    const wardrobe = page.getByRole('dialog', { name: 'Wardrobe' });
    await expect(wardrobe.getByRole('tab', { name: 'Adjust' })).toHaveAttribute('aria-selected', 'true');
    await expect(wardrobe.getByText('Hat: on its usual spot')).toBeVisible();
    await wardrobe.getByRole('button', { name: 'Nudge up one pixel' }).click();
    await wardrobe.getByRole('button', { name: 'Nudge up one pixel' }).click();
    await expect(wardrobe.getByText('Hat: 2 px up')).toBeVisible();
    await wardrobe.getByRole('button', { name: 'Save appearance' }).press('Enter');
    await expect(wardrobe).toHaveCount(0);

    // The card is still in Edit look, focus back on Adjust, its figure redrawn with the hat moved.
    await expect(adjust).toBeFocused();
    await expect.poll(() => figure.getAttribute('src'), { message: 'the figure did not take the nudge' }).not.toBe(inHat);
    await expect(figure).toHaveAttribute('src', /^data:image\/png/);
    expect(await worn()).toEqual({ walker: ['straw-hat'], presence: ['straw-hat'] });

    // A canceled one changes nothing, and its Escape is not the card's.
    await page.keyboard.press('Enter');
    await expect(wardrobe.getByText('Hat: 2 px up')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(wardrobe).toHaveCount(0);
    await expect(adjust).toBeFocused();

    // Escape leaves Edit look first (focus back on its toggle), then closes the card.
    await page.keyboard.press('Escape');
    await expect(editLook).toBeFocused();
    await expect(editLook).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);

    // Team → Wardrobe, as Sudowoodo's Wares says. The reset leader is alone,
    // so it opens theirs at once, with the look the card saved.
    const menu = await openHubMenu(page);
    await hubMenuRow(page, 'Team').click();
    await page.getByTestId('hub-menu-wardrobe').click();
    await expect(wardrobe.getByRole('tab', { name: 'Pieces' })).toHaveAttribute('aria-selected', 'true');
    await wardrobe.getByRole('tab', { name: 'Adjust' }).click();
    await expect(wardrobe.getByText('Hat: 2 px up')).toBeVisible();
    // Its Escape closes it alone: the menu is still up, on the row it came from.
    await page.keyboard.press('Escape');
    await expect(wardrobe).toHaveCount(0);
    await expect(menu).toBeVisible();
    await expect(page.getByTestId('hub-menu-wardrobe')).toHaveClass(/\bselected\b/);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
});
