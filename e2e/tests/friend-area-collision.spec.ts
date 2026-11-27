import { test, expect } from '../helpers/fixtures';
import { clickWalkTo, leanUntilParked } from '../helpers/hold-walk';
import { waitForPlayerControl } from '../helpers/walk';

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
 * arrival), walk back to the causeway, lean north up it onto Groudon's dais
 * and across it to its rim, walk to the dais's heart, then lean west and
 * north on the dais: the walker parks at its edge and never steps onto the
 * lava sea around it. The numbers come off the shipped map
 * (`public/maps/zone-volcanic-pit.json`), and the unit spec pins each one
 * (`Volcanic Pit: the causeway climbs onto the dais`); the captures are the
 * review's.
 *
 * The causeway is 32px of stone between two rows of the dais's cream
 * spikes (x 224 to 256, from y 272 up to y 248), so the 16px feet box climbs
 * it only from x 232 to 248. `walkTo`'s usual 20px arrival band let the
 * operator's run (2026-11-22) stop the walker about 15px east of the line,
 * its box on a spike's cell, which ends at y 272: it never climbed. A 6px
 * band did not fix it on the deploy gate's runner (Build Site Images run
 * 45950466151, 2026-11-27): there one rendered frame walks ~40px, so the
 * keyboard walk went 286, 229, 253, 231, 257, 227 and no burst could stop
 * inside the band. The two walks to a point are therefore mouse clicks
 * (the zone's click walk lands within 1.5px at any frame rate,
 * `hold-walk.ts`), and every lean is one held key let go once the walker has
 * parked against the map's wall. The leans, which ARE the subject, stay
 * real key presses through Phaser's window listeners.
 *
 * No wall-clock: every walk ends on the walker's state, read each rendered
 * frame in the page.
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
    const east = await leanUntilParked(page, 'ArrowRight', 'east along the rock floor');
    expect(east.x, 'the rock floor runs past the causeway').toBeGreaterThan(330);
    expect(east.x, 'and stops at the lava').toBeLessThan(420);

    // Back to the causeway's foot, squared onto its line by a click, then
    // north up it onto the dais and over its heart to the rim (y 104, or 96
    // in the one notch exactly on the line). The dais's glowing seams
    // stopped it at y 168 before they were opened.
    const foot = await clickWalkTo(page, { x: 240, y: east.y }, 'the foot of the causeway');
    expect(Math.abs(foot.x - 240), 'squared onto the causeway (x 232 to 248)').toBeLessThan(8);
    const dais = await leanUntilParked(page, 'ArrowUp', 'up the causeway');
    expect(dais.y, 'the causeway climbs onto the dais').toBeLessThan(200);
    expect(dais.y, 'and the walker crosses the dais to its north rim').toBeLessThan(120);
    await testInfo.attach('volcanic-pit on the dais', { body: await page.screenshot(), contentType: 'image/png' });

    // The dais's heart, then its west edge: the dais is open from x 184, so
    // the walker parks at x 192 (200 at its narrower top), and the lava sea
    // lies past it.
    await clickWalkTo(page, { x: 240, y: 150 }, "the dais's heart");
    const west = await leanUntilParked(page, 'ArrowLeft', 'west across the dais');
    expect(west.x, 'the walker parks on the dais, short of the lava').toBeGreaterThan(170);
    expect(west.x, 'at the dais\'s rim').toBeLessThanOrEqual(200);
    const north = await leanUntilParked(page, 'ArrowUp', 'north across the dais');
    expect(north.y, 'and short of the lava north of it').toBeGreaterThan(96);
    await testInfo.attach('volcanic-pit at the dais edge', { body: await page.screenshot(), contentType: 'image/png' });
});
