import { test, expect } from '../helpers/fixtures';

/**
 * An Egg hatches (doc 91 §2.3, §4, EG-6): the one journey a browser has to
 * prove, Kangaskhan's Eggs tab → Hatch → the hatch dialog in words → the
 * hatchling on the roster, on a pinned `ServerClock`.
 *
 * Everything before the hatch is arranged (`arrangeEgg`): the board's "???"
 * turn-in, the day and the 250 steps are each a unit spec
 * (`board-egg.spec.ts`, `egg-state.spec.ts`, `egg-walk.spec.ts`), and so is
 * every rule of what hatches (`egg-hatch.spec.ts`,
 * `egg-hatch.service.spec.ts`). The page is a guest's, so the hatch is the
 * local add; the register's mint is the service spec's.
 *
 * A female Pichu: never an item (§6), so the dialog's lines are fixed
 * whatever the draws.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

test('a ready Egg hatches at Kangaskhan Storage into a level 1 Pichu (doc 91 §4)', async ({ game }) => {
    await game.skipWithoutAssets();
    const { page } = game;
    // The server's clock, trusted at the device's own instant (`resetGame`
    // unpins it): the Egg arrived three days before it, so its day has come.
    await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        api.serverClock({ trusted: true });
        const now = Date.parse(api.serverClockState().now);
        await api.arrange(() => api.arrangeEgg({ species: 'Pichu', gender: 'F', steps: 250, receivedAt: now - 3 * 86_400_000 }));
        api.openHubStation('storage');
    });
    const storage = page.getByRole('dialog', { name: 'Kangaskhan Storage' });
    await expect(storage).toBeVisible();
    await storage.getByRole('tab', { name: /Eggs/ }).click();
    await expect(storage.getByText('Ready to hatch!')).toBeVisible();
    await storage.getByRole('button', { name: 'Hatch the Egg' }).click();

    const hatch = page.getByRole('dialog', { name: 'The Egg is hatching!' });
    await expect(hatch).toBeVisible();
    await expect(hatch.getByText('Pichu hatched from the Egg!')).toBeVisible();
    await expect(hatch.getByText("It's female, at level 1.")).toBeVisible();
    await expect(hatch.getByText('Pichu is waiting in storage.', { exact: false })).toBeVisible();
    await hatch.getByRole('button', { name: 'OK' }).click();
    await expect(hatch).toHaveCount(0);

    // The Egg is gone from the tab, and the hatchling is on the roster.
    await expect(storage.getByText('No Egg is waiting here.')).toBeVisible();
    const pichu = await page.evaluate(async () => {
        const roster = await (window as any).__pmdTestApi.getRoster();
        return roster.find((entry: { species: string }) => entry.species === 'Pichu') ?? null;
    });
    expect(pichu).toMatchObject({ species: 'Pichu', level: 1, gender: 'F', partySlot: -1 });
});
