import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { enterNorth } from '../helpers/boot';
import { nextFrame, waitForPlayerControl } from '../helpers/walk';
import EN from '../../public/i18n/en.json';

/**
 * Smeargle's Look Studio on the Guild Grounds' stall row (owner playtest
 * 2026-11-21: "smeargle in the town square, is infront of his booth/shop …
 * he just stands there and says random things"; owner 2026-11-22: "Their
 * booth looks like ampharos … potentially even change the building or move
 * it to the north room as another booth"). It moved off the square onto
 * PMDO's swap stall on 2026-11-22.
 *
 * The journey: on the Grounds, stand on the road in front of his counter,
 * press `[E]`, read his one greeting, and land in your own player card with
 * Edit look already open, focus on the piece you wear. What only a browser
 * shows is the hand-off between three surfaces on real input: the walk-up
 * prompt (Phaser), the story box (DOM, closed by the scene before the card
 * goes up) and the card (DOM, over a figure Phaser draws).
 *
 * The rules around it are unit specs: where he stands, that the prompt is
 * offered from the road, the press's order and its refusals, Sableye beside
 * the row and no second Smeargle in the square (`guild-grounds-studio.spec.ts`),
 * the card opening in Edit look (`player-card.component.spec.ts`), and what
 * Edit look does with a piece (`own-card-edit-look.spec.ts` in a browser).
 */

const STUDIO = 'studio';
/** PMDO's `swap` marker on `north.json`: Smeargle's post, behind the counter. */
const COUNTER = { x: 472, y: 536 };
/** The road in front of the counter, where a customer stands. */
const CUSTOMER = { x: 472, y: 556 };
const GREETINGS = Object.values(EN.story.district.north.studio.greeting);

interface StudioApi {
    districtStations(): { stations: { key: string; x: number; y: number }[]; prompt: string | null; promptReady: boolean } | null;
    placeWalker(x: number, y: number): boolean;
}

function grounds(page: Page) {
    return page.evaluate(() => (window as unknown as { __pmdTestApi: StudioApi }).__pmdTestApi.districtStations());
}

test('[E] at Smeargle\'s counter on the Guild Grounds: one greeting, then your own card in Edit look', async ({ game }) => {
    await game.skipWithoutAssets(['feature/district/north.png']);
    const { page } = game;
    await enterNorth(page);
    await waitForPlayerControl(page, 30_000);
    // The stations listen once the `[E]` prompt exists (`stadium-exit`'s `waitForGrounds`).
    await page.waitForFunction(
        () => (window as unknown as { __pmdTestApi: StudioApi }).__pmdTestApi.districtStations()?.promptReady === true,
        undefined,
        { timeout: 30_000 },
    );

    // His studio stands on the swap stall, the map's own marker.
    expect((await grounds(page))?.stations.find(station => station.key === STUDIO)).toEqual({ key: STUDIO, ...COUNTER });

    // On the road in front of the counter (the walk there is the unit
    // spec's), and the prompt names his studio.
    expect(await page.evaluate(
        (at: { x: number; y: number }) => (window as unknown as { __pmdTestApi: StudioApi }).__pmdTestApi.placeWalker(at.x, at.y),
        CUSTOMER,
    )).toBe(true);
    await nextFrame(page);
    await nextFrame(page);
    await expect.poll(async () => (await grounds(page))?.prompt, { message: 'the walk-up prompt does not name the studio' }).toBe(STUDIO);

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

    // Escape leaves Edit look first, then the card; the Grounds are the player's again.
    await page.keyboard.press('Escape');
    const editLook = card.getByRole('button', { name: 'Edit look' });
    await expect(editLook).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
    await waitForPlayerControl(page);
});
