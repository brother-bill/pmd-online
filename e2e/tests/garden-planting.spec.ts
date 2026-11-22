import { test, expect } from '../helpers/fixtures';
import type { Locator } from '@playwright/test';
import { closeDialog } from '../helpers/close-dialog';
import {
    BED_CELL,
    HOUR_MS,
    LAVENDER_STRIP_FILE,
    buyWateringCan,
    camp3dDampBeds,
    closeCamp3d,
    expectStripFrame,
    growTo,
    holdWateringCan,
    inspectBed,
    openCamp3d,
    plantLavender,
    plantingGuide,
    sceneSprites,
    standOnForestPlot,
    waterFromInspect,
} from '../helpers/planting';
import { BALANCE } from '../../src/app/shared/config/balance.config';
import EN from '../../public/i18n/en.json';

/**
 * Planting, growth, the watered look, inspection and the planting guide, in
 * a browser (#4607).
 *
 * The unit specs hold each rule on its own: the growth ladder on the server
 * clock (`garden-growth.spec.ts`), the status line's words and rounding
 * (`garden-status.spec.ts`), the choice list a bed opens
 * (`plot-garden-verbs.spec.ts`), the watered look in 2D and 3D
 * (`placed-props`, `camp-3d-garden.spec.ts`), the guide and its time-lapse
 * (`planting-guide-dialog`, `planting-timelapse.component.spec.ts`), and
 * when the guide opens (`planting-guide.service.spec.ts`). What none of them
 * can show is the journey a player takes through the real app:
 *
 *  1. buying the Watering Can at Sudowoodo Wares opens the guide, over the
 *     counter, with its time-lapse running; Pause holds it, and "Read more
 *     in the Wiki" opens the Journal at its flowers page;
 *  2. a bed planted from the editor is a dirt mound drawn from the strip's
 *     seed frame; pressing the interact key at it reads its stage, the time
 *     to the next one and "Not watered today."; Water from that list wets
 *     the soil and sparkles in 2D, and the camp's 3D view draws the same
 *     wet bed; and pinning the server clock 8 and then 24 hours on grows it
 *     to a sprout and then a bloom, each drawn from its own frame.
 *
 * `garden-breeding.spec.ts` holds the day roll and breeding over the same
 * plot; this file does not repeat it.
 *
 * No wall-clock assertion and no `waitForTimeout`: every wait is on game
 * state (the garden's snapshot, what the scene drew, the camp's probe, a DOM
 * node). The one window this file holds open is the Pause check's, a
 * COMMAND ("keep watching through two of the loop's frame periods"), read
 * off the page's own animation frames; the assertion is that nothing moved
 * in it, which a slow box can only make longer, never wrong.
 *
 * Requires the asset CDN (the square, the plot map, the lavender strips);
 * skips itself when it is unreachable, like the rest of the canvas suite.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

/** A pack line with its `{{holes}}` filled, as the app's translate pipe fills them. */
function fill(line: string, params: Record<string, string | number> = {}): string {
    return line.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name: string) => String(params[name] ?? ''));
}

const STATUS = EN.story.home.garden.status;
const STAGE = EN.story.home.garden.stage;
const GUIDE = EN.story.home.garden.guide;

/** "Pink Lavender." — the bed's name, by the color its genes bloom. */
const LAVENDER_NAME = fill(STATUS.named, {
    name: fill(STATUS['flower-name'], { colour: EN.story.home.garden.colour.pink, species: EN.story.home.garden.species.lavender }),
});

/** "{{stage}}: {{next}} in about {{hours}} hours." */
function growingLine(stage: string, next: string, hours: number): string {
    return fill(STATUS.growing, { stage, next, eta: fill(STATUS.eta.hours, { hours }) });
}

/** Every caption the time-lapse can show, in its order. */
/** Each frame's caption carries its own hour count (`{{hours}}`), so a caption is matched by shape. */
const CAPTIONS = (['seed', 'sprout', 'bud', 'bloom', 'watered'] as const).map(id =>
    new RegExp(`^${GUIDE.frame[id].caption.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace('\\{\\{hours\\}\\}', '\\d+')}$`));

/*
 * Serial, over the ONE page this worker booted: `fullyParallel` would spread
 * the two tests over workers and buy a Phaser boot for each.
 */
test.describe.configure({ mode: 'serial' });

test.describe('#4607 — planting, growth, the watered look, inspection and the guide', () => {
    test('buying the Watering Can opens the planting guide: its time-lapse runs, Pause holds it, and Read more opens the Journal at flowers', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();

        const shop = await buyWateringCan(page);
        const bag = await page.evaluate(() => (window as any).__pmdTestApi.getBag());
        expect(bag.some((row: { itemId: string }) => row.itemId === 'watering_can'), 'the can is in the bag').toBe(true);

        // ── The guide, over the counter, the first time a can is held.
        const guide = plantingGuide(page);
        await expect(guide).toBeVisible();
        await expect(guide.locator('h2.title')).toHaveText(GUIDE.title);
        await expect(guide.locator('.rules li')).toHaveCount(5);
        await expect(guide.locator('.rules li').nth(1)).toHaveText(fill(GUIDE.rule.grow, { hours: BALANCE.gardenGrowth.growHours }));
        const timelapse = guide.getByRole('figure', { name: GUIDE.timelapse.label });
        await expect(timelapse).toBeVisible();
        // A running loop, not a still row: one frame on show, captioned.
        const caption = timelapse.locator('.stage .caption');
        await expect(caption).toHaveCount(1);
        await expect(timelapse.locator('.stage [role="img"]')).toHaveCount(1);

        // It moves on by itself: whichever frame it opened on, the next one
        // comes (each holds `gardenGuideFrameMs`). A wait on the caption,
        // not a timer.
        const first = (await caption.textContent())!.trim();
        expect(CAPTIONS.some(shape => shape.test(first)), `the caption is one of the five frames: ${first}`).toBe(true);
        await expect(caption, 'the time-lapse never moved on').not.toHaveText(first);

        // ── Pause holds it (WCAG 2.2.2: the loop runs past five seconds).
        const pause = timelapse.getByRole('button', { name: GUIDE.timelapse.pause, exact: true });
        await expect(pause).toHaveAttribute('aria-pressed', 'false');
        await pause.click();
        await expect(pause).toHaveAttribute('aria-pressed', 'true');
        const held = (await caption.textContent())!.trim();
        // Watch the caption through two of the loop's frame periods, counted
        // on the page's own animation frames: a COMMAND ("keep watching this
        // long"), and what is asserted is that nothing changed inside it.
        const changes = await page.evaluate(async (holdMs: number) => {
            const el = document.querySelector('app-planting-guide-dialog .timelapse .stage .caption');
            if (!el) return -1;
            let seen = 0;
            const observer = new MutationObserver(records => {
                seen += records.length;
            });
            observer.observe(el, { childList: true, characterData: true, subtree: true });
            const start = performance.now();
            await new Promise<void>(resolve => {
                const tick = (now: number) => (now - start >= holdMs ? resolve() : requestAnimationFrame(tick));
                requestAnimationFrame(tick);
            });
            observer.disconnect();
            return seen;
        }, BALANCE.gardenGuideFrameMs * 2);
        expect(changes, 'the paused time-lapse kept moving').toBe(0);
        await expect(caption).toHaveText(held);
        // …and pressed again it runs on.
        await pause.click();
        await expect(pause).toHaveAttribute('aria-pressed', 'false');
        await expect(caption, 'the time-lapse did not run on after Pause').not.toHaveText(held);

        // ── "Read more in the Wiki": the guide closes, the Journal opens at
        // its flowers page.
        await guide.getByRole('button', { name: GUIDE.more, exact: true }).click();
        await expect(guide).toHaveCount(0);
        const journal = page.locator('app-journal-dialog');
        await expect(journal).toBeVisible();
        await expect(journal.locator('#flowers')).toBeInViewport();
        await expect(journal.getByRole('heading', { name: 'Growing flowers', exact: true }).first()).toBeAttached();
        await page.keyboard.press('Escape');
        await expect(journal).toBeHidden();

        // The counter the guide stacked over is still there to close.
        await closeShop(shop);
    });

    test('a Pink Lavender bed: a mound, inspected, watered in 2D and 3D, then a sprout and a bloom on the server clock', async ({ game }) => {
        const { page } = game;
        // Over the 90s default: the plot stages off the CDN, a story box is
        // read twice through the real dialog, and the camp's 3D view is
        // built and drawn, which on CI's software rasterizer is the slow
        // part of `home-3d.spec.ts` too.
        test.slow();
        await game.skipWithoutAssets([LAVENDER_STRIP_FILE]);
        await standOnForestPlot(page);
        // The can, with the guide already seen: the guide is the test
        // above's, and one left open over the plot swallows the interact key.
        await holdWateringCan(page);

        // ── Planted: a dirt mound on the trusted clock.
        const bed = await plantLavender(page);
        expect(bed).toMatchObject({ species: 'lavender', genes: '101', colour: 'pink', stage: 'seed', roomId: 'yard', wateredDay: null, boostMs: 0 });
        expect(typeof bed.plantedAt, 'planted on the trusted clock').toBe('number');
        // A sprout a third of the way through a 24-hour flower.
        expect(bed.nextStageAt! - bed.plantedAt!).toBeCloseTo((BALANCE.gardenGrowth.growHours * HOUR_MS) / 3, -3);
        expect(bed.x).toBe(BED_CELL.x);
        // The 2D yard draws the strip's seed frame, and no water yet.
        await expectStripFrame(page, 0, 'dirt mound');
        expect(await sceneSprites(page, 'garden-damp')).toHaveLength(0);

        // ── Inspect: the stage, the time to the next one, the water.
        let box: Locator = await inspectBed(page);
        await expect(box).toContainText(`${LAVENDER_NAME} ${growingLine(STAGE.seed, STATUS.next.sprout, 8)} ${STATUS['not-watered']}`);
        const options = box.locator('.choice-list').getByRole('button');
        // By accessible name: the focused row also carries the box's `▶`
        // cursor, an aria-hidden span that `toHaveText` would read.
        await expect(options.first()).toHaveAccessibleName(EN.story.home.interact.verb.water);
        await expect(options.last()).toHaveAccessibleName(EN.story.home.garden.verb.leave);

        // ── Water, from that list, with the real can.
        await waterFromInspect(page, box, bed.instanceId);
        const dayKey = await page.evaluate(() => (window as any).__pmdTestApi.gardenState().dayKey);
        const watered = (await page.evaluate(() => (window as any).__pmdTestApi.gardenState().flowers))
            .find((f: { instanceId: string }) => f.instanceId === bed.instanceId);
        expect(watered.wateredDay).toBe(dayKey);
        expect(watered.boostMs).toBe(BALANCE.gardenGrowth.wateredBoostHours * HOUR_MS);
        // The watered look in 2D: the wet soil (waited for above) and the
        // sparkle over it once its sheet is in (Reduce Motion is off here).
        await expect
            .poll(async () => (await sceneSprites(page, 'garden-sparkle')).filter(s => s.visible !== false).length, {
                message: 'no sparkle over the watered bed',
                timeout: 30_000,
            })
            .toBe(1);
        // Inspected again it says so, and the drink took 6 hours off the wait.
        box = await inspectBed(page);
        await expect(box).toContainText(`${LAVENDER_NAME} ${growingLine(STAGE.seed, STATUS.next.sprout, 2)} ${STATUS.watered}`);
        await box.locator('.choice-list').getByRole('button', { name: EN.story.home.garden.verb.leave, exact: true }).click();
        await expect(box).toHaveCount(0);

        // ── The camp in 3D draws the same wet bed.
        const canvas = await openCamp3d(page);
        await expect
            .poll(() => camp3dDampBeds(page), { message: 'the 3D camp drew no wet bed', timeout: 30_000 })
            .toBe(1);
        await closeCamp3d(page, canvas);

        // ── Growth on the server clock: +8 h a sprout, +24 h a bloom.
        const sprout = await growTo(page, bed, 8);
        expect(sprout?.stage, 'a mound 8 hours old (and watered) is a sprout').toBe('sprout');
        await expectStripFrame(page, 1, 'sprout');
        const bloom = await growTo(page, bed, 24);
        expect(bloom?.stage, 'a mound a day old is in bloom').toBe('bloom');
        expect(bloom?.nextStageAt).toBeNull();
        await expectStripFrame(page, 3, 'bloom');
        // A bloom wears its tinted petals over the base.
        await expect
            .poll(async () => (await sceneSprites(page, 'furniture-strip-Flower_Lavender_Petals')).length, {
                message: 'the bloom drew no petals',
                timeout: 30_000,
            })
            .toBeGreaterThan(0);
    });
});

/** Close the counter the guide stacked over. */
async function closeShop(shop: Locator): Promise<void> {
    await closeDialog(shop);
    await expect(shop).toHaveCount(0);
}
