import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { DEFAULT_STARTER, enterPlot, openApp } from '../helpers/boot';
import { playerPos, waitForPlayerControl } from '../helpers/walk';

/**
 * A welcomed home owner's Play starts in the square's plaza, and their plot,
 * with the house they bought, is one road west of it.
 *
 * Until 2026-11-01 this Play started on the plot. The owner moved it: the
 * square is where players head anyway, so that is where a returning player
 * now stands. Only the tutorial's own seam (a found child still owed the
 * family's thanks, a paid rescue still owed its welcome) starts on the plot.
 *
 * Which saves start where is a DECISION, and it is decided in unit specs:
 * `home-arrival.service.spec.ts`'s "cold Play destination for the e2e seeds"
 * replays the four seeds this file used to boot (a legacy save, an imported
 * welcome flag with no home, a welcomed tier-1 owner, a pending plaza beat),
 * and `hub-world/home-start.spec.ts` holds the menu to the answer (Plot, or the square
 * at its plaza spawn). That the plaza spawn walks into the plot's road with
 * one key held is `square-v5-reach.spec.ts`'s. What is left for a browser is
 * the seam: the destination has to survive a real reload, the square has to
 * come up standing at the plaza, and the plot down its road has to be the
 * owned one.
 *
 * On the shared page, with one real reload rather than a cold page: the save
 * is seeded in ONE evaluate on the fixture's fresh save, then the page reloads
 * and the real Play button routes from what IndexedDB kept. The reload is the
 * subject, so it is the only page load this file buys. The road back from the
 * plot is `plot-round-trip`'s; the next test's reset walks home from the plot.
 *
 * WHICH house stands there follows the story's hero (#1365): from the deed
 * on, a hero on a starter line gets that line's themed house
 * (`homeStructureFor`), and the plain `house` is only for a hero on no line or
 * an unreadable cast. The hero is the starter the fixture's reset stamps
 * (`DEFAULT_STARTER`, Charmander). The reset wipes the profile and the roster
 * and re-stamps it every test, so no earlier test's quiz reaches this one,
 * and the arrange below reads the cast back so that coupling is checked here
 * rather than assumed. Until 2026-11-14 this file still expected the plain
 * house, which can only pass on a page whose objects manifest lacks the hero
 * row (`drawableOnCdn` then draws the plain house). The live manifest has
 * carried it since 2026-11-10, and build-sites run 43572939467 got `h1s02`.
 * That this seed resolves to `h1s02` through the real cast reader is
 * `home-arrival.service.spec.ts`'s too.
 */

/**
 * The hero the reset stamps, the partner this test recruits, and the house
 * that hero's line stands at tier 1 (`HERO_HOUSE_CODES.charmander`). A change
 * to `DEFAULT_STARTER` fails the first check below, naming this pair.
 */
const HERO = 'Charmander';
const PARTNER = 'Pikachu';
const HERO_HOUSE = 'h1s02';

/** Square v5's plaza spawn (`v4Spawn`, the descriptor's `spawnDefault`), and its west-road arrival. */
const PLAZA_SPAWN = { x: 504, y: 309 };
const WEST_SPAWN = { x: 36, y: 314 };

async function sceneIs(page: Page, name: string): Promise<void> {
    await page.waitForFunction(expected => (window as any).__pmdTestApi.currentScene() === expected,
        name, { timeout: 90_000 });
}

async function near(page: Page, expected: { x: number; y: number }): Promise<void> {
    await expect(async () => {
        const position = await playerPos(page);
        expect(position).not.toBeNull();
        expect(Math.abs(position!.x - expected.x)).toBeLessThan(48);
        expect(Math.abs(position!.y - expected.y)).toBeLessThan(48);
    }).toPass({ timeout: 30_000 });
}

test('welcomed Play starts in the plaza and the purchased home is one road west', { tag: '@smoke' }, async ({ game }) => {
    await game.skipWithoutAssets();
    const { page } = game;
    expect(DEFAULT_STARTER.species, 'the hero this test expects is the reset\'s starter').toBe(HERO);
    // The fixture's reset already stamped the starter and spent the entry beats.
    const cast = await page.evaluate(async (partner: string) => {
        const api = (window as any).__pmdTestApi;
        // With Phaser's loop asleep (`arrange`), not on the standing square.
        return api.arrange(async () => {
            await api.recruitPartner(partner);
            await api.setHomeTier(1);
            await api.markStoryBeat('square.plot');
            await api.markStoryBeat('home.arrival');
            // The story cast the house follows, as the save records it.
            const [profile, roster] = await Promise.all([api.getProfile(), api.getRoster()]);
            const speciesOf = (id: string | undefined) =>
                roster.find((entry: { id: string }) => entry.id === id)?.species ?? null;
            return { hero: speciesOf(profile.heroRosterId), partner: speciesOf(profile.partnerRosterId) };
        });
    }, PARTNER);
    expect(cast, 'the story cast the plot\'s house follows').toEqual({ hero: HERO, partner: PARTNER });
    // Reload without restamping anything: destination and ownership must survive.
    // `openApp` is the fixture's own load (same URL, same waits): this test's one page load.
    await openApp(page);
    await page.getByRole('option', { name: /^play$/i }).click();

    await sceneIs(page, 'HubWorldScene');
    await waitForPlayerControl(page);
    await near(page, PLAZA_SPAWN);
    const arrived = await playerPos(page);
    // …and emphatically not the plot road's arrival point.
    expect(Math.hypot(arrived!.x - WEST_SPAWN.x, arrived!.y - WEST_SPAWN.y)).toBeGreaterThan(100);

    // One road west: the square's own transition, and the plot it opens is the owned one.
    await enterPlot(page);
    await waitForPlayerControl(page);
    // Player control precedes the async saved-layout and house-art loads.
    // Require the owned house to finish drawing before inspecting this base.
    await expect(async () => {
        const readyBase = await page.evaluate(() => (window as any).__pmdTestApi.plotBase());
        // Tier 1's house in the hero's design: not the tier-0 tent, and not the
        // plain house a hero on no starter line would get.
        expect(readyBase.house).toBe(HERO_HOUSE);
        expect(readyBase.houseDrawn).toBe(true);
    }).toPass({ timeout: 30_000 });
    const base = await page.evaluate(() => (window as any).__pmdTestApi.plotBase());
    await near(page, base.spawn);
});
