import { test, expect } from '../helpers/fixtures';
import { leanInto, waitForPlayerControl, walkTo } from '../helpers/walk';

/**
 * Volcanic Pit walks on its rock and not on its lava (owner playtest
 * 2026-11-21: "you can walk on the lava, and not the actual ground, the
 * hitboxes are flipped").
 *
 * Every friend area's collision is held to its painting by unit specs
 * (`friend-area-collision.spec.ts`: named lava, water, cliff and ground
 * points on all 57 maps, and the arrival joined to every exit). What only a
 * browser shows is the seam: the served map mounted under the CDN painting
 * in a live ZoneScene, and the real walker's Arcade body stopping where that
 * map says, by real key presses through Phaser's window listeners.
 *
 * The journey: arrive on the dark rock floor, lean east along it past the
 * causeway (the old layer walled the walker in at x≈176, right beside the
 * arrival), walk back to the causeway, lean north up it onto Groudon's dais,
 * then lean west and north on the dais: the walker parks at its edge and
 * never steps onto the lava sea around it. The numbers come off the shipped
 * map (`public/maps/zone-volcanic-pit.json`); the captures are the review's.
 *
 * No wall-clock: `leanInto` holds a key in short COMMANDS and reads the
 * walker at rest.
 */

interface CollisionApi {
    enterZone(slug: string): Promise<boolean>;
    currentScene(): string | null;
}

test('Volcanic Pit: the rock floor, the causeway and the dais are walkable, the lava is not', async ({ game }, testInfo) => {
    await game.skipWithoutAssets(['feature/zone/volcanic-pit.png']);
    const page = game.page;
    expect(await page.evaluate(() => (window as unknown as { __pmdTestApi: CollisionApi }).__pmdTestApi.enterZone('volcanic-pit'))).toBe(true);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __pmdTestApi: CollisionApi }).__pmdTestApi.currentScene()))
        .toBe('ZoneScene');
    await waitForPlayerControl(page);

    // East along the rock floor, past the foot of the causeway, to where
    // the floor meets the lava (x 376 on the map; the old layer stopped at 176).
    const east = await leanInto(page, 'ArrowRight', 'east along the rock floor');
    expect(east.x, 'the rock floor runs past the causeway').toBeGreaterThan(330);
    expect(east.x, 'and stops at the lava').toBeLessThan(420);

    // Back to the causeway's foot, then north up it onto the dais.
    await walkTo(page, { x: 240, y: east.y }, 'the foot of the causeway');
    const dais = await leanInto(page, 'ArrowUp', 'up the causeway');
    expect(dais.y, 'the causeway climbs onto the dais').toBeLessThan(200);
    await testInfo.attach('volcanic-pit on the dais', { body: await page.screenshot(), contentType: 'image/png' });

    // The dais's west edge: the lava sea lies past x 170.
    const west = await leanInto(page, 'ArrowLeft', 'west across the dais');
    expect(west.x, 'the walker parks on the dais, short of the lava').toBeGreaterThan(170);
    const north = await leanInto(page, 'ArrowUp', 'north across the dais');
    expect(north.y, 'and short of the lava north of it').toBeGreaterThan(96);
    await testInfo.attach('volcanic-pit at the dais edge', { body: await page.screenshot(), contentType: 'image/png' });
});
