import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { assetsReachable } from '../helpers/boot';

/**
 * Flowers that breed (design doc 31 §2.1, ticket D4).
 *
 * The unit specs prove the rules: Mendel over ten thousand seeded draws, the
 * stage ladder and the wilt timer walked day by day, the pollination
 * geometry, the sanitiser clamp, the Ledger's once-ever entries. What none of
 * them can prove is that the real app wires a morning together — and every
 * one of these seams fails SILENTLY when it is wrong:
 *
 *  1. state that never reaches `pmdHome` looks exactly like a garden that
 *     did not grow;
 *  2. a day roll that never runs looks exactly like a garden nobody watered;
 *  3. a Ledger that never gets written looks exactly like a flower you have
 *     seen before.
 *
 * So this drives the real plot scene: two flowers are planted through the
 * editor's own store, as dirt mounds that grow on the SERVER clock (#4607),
 * watered through the real service (same can check, same day stamp), grown by
 * pinning the server clock a day ahead and settling, the day is advanced
 * through the real sleep path, and the result is read back off
 * `__pmdTestApi.gardenState()` and `gardenLedger()`.
 *
 * Breeding is a `BALANCE.flowerBreedChance` roll seeded on the plot and the
 * day, so ONE night is not guaranteed to produce a seed — the spec sleeps
 * until one appears, bounded, and asserts on what the garden then contains.
 * It never asserts wall-clock (CLAUDE.md), and the bound is nights taken.
 *
 * Requires the asset CDN (the plot map and the flower strips); skips itself
 * when it is unreachable, like the rest of the canvas suite.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

/** Nights the spec will sleep through waiting for one pair to breed. */
const MAX_NIGHTS = 40;

/** One hour, in ms: the server-clock offsets below are counted in it. */
const HOUR_MS = 3_600_000;



/** Quiz → square → a cabin (tier 0 has no grid to place on) → the plot. */
async function standOnThePlot(page: Page): Promise<void> {
    await page.evaluate(async () => {
        await (window as any).__pmdTestApi.setHomeTier(1);
    });
    await page.evaluate(() => (window as any).__pmdTestApi.openPlot());
    await page.waitForFunction(
        () => (window as any).__pmdTestApi.currentScene() === 'PlotScene',
        { timeout: 60_000 },
    );
    await waitForTheMorning(page);
}

/**
 * Wait for the day roll to have run.
 *
 * `currentScene()` turns over the moment the scene starts, but the roll sits
 * near the end of `onDistrictReady` behind two sheet loads — so reading the
 * garden the instant the scene name changes is a race, and it is the race
 * that looks exactly like "the roll is not wired up". Every read in this file
 * goes after this.
 */
async function waitForTheMorning(page: Page): Promise<void> {
    await page.waitForFunction(
        () => (window as any).__pmdTestApi.gardenState()?.dayKey != null,
        { timeout: 60_000 },
    );
}

/**
 * Plant two tulips side by side in the YARD, through the editor's own store.
 *
 * Side by side matters: pollination pairs over the 8-neighbourhood, so two
 * flowers with a gap between them are two flowers and not a pair. `(2,1)` and
 * `(3,1)` touch and leave the cells above and below free for a seedling.
 *
 * `flowers_town_3` is the Tulip row, which is 1×1 and carries the fully
 * heterozygous `111` seed stock — one bed can throw the whole species' set,
 * which is what makes a two-plant garden worth breeding at all.
 */
async function plantAPair(page: Page): Promise<{ placed: number; roomId: string | null }> {
    return page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        // Before `open()`: the editor refreshes its catalogue on load, and a
        // piece not in the bag is a palette row with nothing owned.
        await api.addToBag('flowers_town_3', 2);
        await api.addToBag('watering_can', 1);
        const editor = api.homeEditor;
        if (!(await editor.open())) return { placed: 0, roomId: null };
        for (let index = 0; index < 4; index++) {
            editor.room(index);
            if (editor.state().roomId === 'yard') break;
        }
        let placed = 0;
        // Two rows below the door of a tier-1 yard. Since W5a (doc 33 §3) the
        // yard is the ground AROUND the door — a 7×7 grid since #4606, with
        // the house standing in the middle of it — so the rows above the door
        // cell are wall, and a pair planted there is refused with
        // `not-your-ground`. The ground the 5×5 yard's bottom row was.
        for (const [x, y] of [[2, 5], [3, 5]]) {
            editor.select('flowers_town_3');
            editor.cursor(x, y);
            if (await editor.place()) placed++;
        }
        const roomId = editor.state().roomId;
        editor.close();
        return { placed, roomId };
    });
}

/*
 * Serial, over the ONE page this worker booted.
 *
 * `fullyParallel` would otherwise be free to spread these tests across
 * workers, and each worker that takes one pays a full Phaser boot for it —
 * which is the cost `helpers/fixtures.ts` exists to stop paying. Serial keeps
 * the file on one boot, and `resetGame` between tests is what makes that safe.
 */
test.describe.configure({ mode: 'serial' });

test.describe('doc 31 D4 — genes, watering and the day roll', () => {
    test('two watered blooms breed a seed overnight, and the Ledger remembers what opened', async ({ game }) => {
        const { page } = game;
        // Over the 90s default: the plot has to stage off the CDN before a
        // single flower is planted, and then the whole point of the test is
        // the DAY ROLL — plant, water, sleep, re-read — which no amount of
        // faster booting shortens.
        test.slow();
        // A server-trusted clock, as a signed-in player's would be (#1453).
        // The suite runs without api-time, and an untrusted clock rolls the
        // garden nowhere past its pointer — which would make the sleep
        // refusal below pass for the wrong reason. Pinned at the device's
        // own instant, so it is the same day; `resetGame` unpins it.
        await page.evaluate(() => (window as any).__pmdTestApi.serverClock({ trusted: true }));
        await standOnThePlot(page);
        test.skip(!(await assetsReachable(page, ['objects/Flowers_Town_3.Flip.png'])), 'game asset CDN unreachable here');

        const planted = await plantAPair(page);
        expect(planted.roomId, 'the yard room was not found').toBe('yard');
        expect(planted.placed, 'the yard refused the flowers').toBe(2);

        // (1) The state seam. A bought bed goes in as a dirt mound (#4607): a
        //     seed carrying the row's seed stock, unwatered, planted at the
        //     server instant — if `state` never reached `pmdHome` this is
        //     where it shows, and nowhere else.
        const initial = await page.evaluate(() =>
            (window as any).__pmdTestApi.gardenState(),
        );
        expect(initial, 'the plot scene has no garden hook').not.toBeNull();
        expect(initial.flowers.length).toBe(2);
        for (const flower of initial.flowers) {
            expect(flower.species).toBe('tulip');
            expect(flower.genes).toBe('111');
            expect(flower.stage).toBe('seed');
            expect(flower.roomId).toBe('yard');
            expect(flower.wateredDay).toBeNull();
            expect(typeof flower.plantedAt, 'planted on the trusted clock').toBe('number');
            expect(flower.nextStageAt).toBeGreaterThan(flower.plantedAt);
        }
        expect(initial.dayKey, 'the day roll never ran').toBeTruthy();

        // (2) The can: the first watering of the day is taken, on the
        //     GARDEN's pointer and not on some other clock, and a second the
        //     same afternoon is refused out loud rather than silently
        //     repeated. That refusal IS the rule a player has to be able to
        //     see, and it is the same one the walk-up verb says.
        const watering = await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            const results = [];
            for (const flower of api.gardenState().flowers) {
                results.push(await api.waterFlower(flower.roomId, flower.instanceId));
            }
            const first = api.gardenState().flowers[0];
            return { results, twice: await api.waterFlower(first.roomId, first.instanceId), after: api.gardenState() };
        });
        expect(watering.results.map((r: any) => r.ok)).toEqual([true, true]);
        for (const flower of watering.after.flowers) {
            expect(flower.wateredDay).toBe(initial.dayKey);
            expect(flower.boostMs, 'the watered boost').toBeGreaterThan(0);
        }
        expect(watering.twice.ok).toBe(false);
        expect(watering.twice.reason).toBe('already-watered');

        // Rest must not bypass the daily cycle's watering limit.
        const slept = await page.evaluate(() =>
            (window as any).__pmdTestApi.sleepNight(),
        );
        expect(slept.lastRoll?.rolled).toBe(false);
        expect(slept.dayKey).toBe(initial.dayKey);
        for (const flower of slept.flowers) expect(flower.stage).toBe('seed');

        // (3) Growth on the server clock: a day later the mounds are blooms.
        //     The clock is moved with the same pin, a day ahead and still
        //     trusted, and the garden settled the way every entry point does.
        const grown = await page.evaluate(async (offsetMs: number) => {
            const api = (window as any).__pmdTestApi;
            api.serverClock({ offsetMs, trusted: true });
            return api.settleGarden();
        }, 24 * HOUR_MS);
        for (const flower of grown.flowers) {
            expect(flower.stage, 'a mound a day old is in bloom').toBe('bloom');
            expect(flower.nextStageAt).toBeNull();
        }
        expect(grown.lastRoll.events.map((e: any) => e.kind)).toContain('bloomed');

        // (4) Breeding is a seeded chance per morning, so turn the day over
        //     until a seed appears — watering the pair first each time,
        //     because an unwatered bloom is not a parent. Bounded by NIGHTS
        //     TAKEN, never by a clock (CLAUDE.md).
        let nights = 0;
        let seeded: any = null;
        let everWatered = false;
        while (nights < MAX_NIGHTS && !seeded) {
            const round = await page.evaluate(async () => {
                const api = (window as any).__pmdTestApi;
                const results = [];
                for (const flower of api.gardenState().flowers) {
                    results.push(await api.waterFlower(flower.roomId, flower.instanceId));
                }
                const after = await api.advanceGardenDay();
                const seeds = after.flowers.filter((f: any) => f.stage === 'seed');
                return { watered: results, after, bred: seeds.length > 0 };
            });
            // The can works at least once across the run — a loop where every
            // watering quietly failed would still find a seed on a rainy
            // morning, and would then be proving nothing about the can.
            if (round.watered.some((r: any) => r.ok)) everWatered = true;
            if (round.bred) seeded = round.after;
            nights++;
        }
        expect(everWatered, 'the watering can never worked once').toBe(true);
        expect(seeded, `no seedling in ${MAX_NIGHTS} nights`).not.toBeNull();

        const seeds = seeded.flowers.filter((f: any) => f.stage === 'seed');
        const seed = seeds[0];
        // A child of the pair: same species, a legal genotype, standing in a
        // cell that touches the breeding pair in the garden's 8-neighbourhood.
        expect(seed.species).toBe('tulip');
        expect(seed.genes).toMatch(/^[0-2]{3}$/);
        expect(seed.roomId).toBe('yard');
        // breedingCells / flowersTouch use all eight neighbours (including
        // diagonals). Manhattan distance rejected valid seeded corner cells
        // such as (3,3) beside (2,4), depending on the plot's generated seed.
        // Adjacent to a parent, stated as the RULE rather than as the two
        // cells the rule happened to leave free: the pair moved when W5a
        // (doc 33 §3) made the yard the ground around the door, and a spec
        // that pins coordinates has to be re-derived every time the grid does.
        // Read from the planting itself, not pinned: the pair moves whenever the yard grid does (7x7 since 2026-11-22).
        const parents: { x: number; y: number }[] = initial.flowers.map((f: any) => ({ x: f.x, y: f.y }));
        expect(
            parents.some(
                parent =>
                    Math.max(Math.abs(parent.x - seed.x), Math.abs(parent.y - seed.y)) === 1,
            ),
            `the seed landed at ${seed.x},${seed.y}, next to neither parent`,
        ).toBe(true);
        // …and the roll SAID so, rather than the seed simply appearing.
        expect(seeded.lastRoll.rolled).toBe(true);
        expect(seeded.lastRoll.events.map((e: any) => e.kind)).toContain('seeded');

        // (5) The ladder, on the server clock (#4607): a bred seed is planted
        //     the instant its birth day began, and grows a rung every eight
        //     hours of a 24-hour tulip. The clock is pinned to each threshold
        //     in turn and the garden settled, walked rather than jumped,
        //     because the intermediate stages are the thing being asserted.
        expect(typeof seed.plantedAt, 'a bred seed carries its planting instant').toBe('number');
        const climbed: string[] = [];
        for (const hours of [8, 16, 24]) {
            const stage = await page.evaluate(async ({ id, offsetMs }: { id: string; offsetMs: number }) => {
                const api = (window as any).__pmdTestApi;
                api.serverClock({ offsetMs: offsetMs - Date.now(), trusted: true });
                const after = await api.settleGarden();
                return after.flowers.find((f: any) => f.instanceId === id)?.stage ?? null;
            }, { id: seed.instanceId, offsetMs: seed.plantedAt + hours * HOUR_MS + 60_000 });
            if (stage === null) break; // it was weeded, or the pair overran the cap
            climbed.push(stage);
        }
        expect(climbed, 'the seedling did not climb the ladder').toEqual([
            'sprout',
            'bud',
            'bloom',
        ]);

        // (6) The Ledger. It records what OPENS: the two bought beds, which
        //     opened from mounds, and the seedling that just did. Which
        //     colour the seedling is depends on the seeded cross, so what is
        //     asserted is that a tulip was written down at all, with a real
        //     day against it.
        const ledger = await page.evaluate(() =>
            (window as any).__pmdTestApi.gardenLedger(),
        );
        const lines = Object.entries(ledger.firstBloom).filter(([key]) =>
            key.startsWith('tulip:'),
        );
        expect(
            lines.length,
            `nothing recorded; ledger was ${JSON.stringify(ledger.firstBloom)}`,
        ).toBeGreaterThan(0);
        for (const [key, day] of lines) {
            expect(day, key).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        }
        // The plot's breeding seed was minted once and stored, which is what
        // stops a reload from re-rolling the garden (doc 31 §2.1).
        expect(typeof ledger.seed).toBe('number');
        // Nothing is a full set from two flowers, so no Wild row unlocked.
        expect(ledger.wild).toEqual([]);
    });

    test('the watering verb refuses without a can, and the seedling survives a reload', async ({ game }) => {
        const { page } = game;
        // Over the 90s default: the plot stages off the CDN, and then this
        // one RELOADS the page to prove the seedling survived — a second
        // full boot inside one test.
        test.slow();
        await standOnThePlot(page);
        test.skip(!(await assetsReachable(page, ['objects/Flowers_Town_3.Flip.png'])), 'game asset CDN unreachable here');

        // A flower and no can: the verb exists, and says what is missing.
        const refusal = await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.addToBag('flowers_town_3', 1);
            const editor = api.homeEditor;
            if (!(await editor.open())) return { opened: false };
            for (let index = 0; index < 4; index++) {
                editor.room(index);
                if (editor.state().roomId === 'yard') break;
            }
            editor.select('flowers_town_3');
            // Below the door again — the house stands in the middle of the
            // yard since W5a (doc 33 §3), so row 1 is wall.
            editor.cursor(3, 5);
            const placed = await editor.place();
            editor.close();
            if (!placed) return { opened: true, placed: false };
            const flower = api.gardenState().flowers[0];
            return {
                opened: true,
                placed: true,
                result: await api.waterFlower(flower.roomId, flower.instanceId),
                genes: flower.genes,
            };
        });
        expect(refusal.opened && refusal.placed, 'could not plant a flower').toBe(true);
        expect(refusal.result.ok).toBe(false);
        expect(refusal.result.reason).toBe('no-can');

        // The state is in `pmdHome`, not in the scene: reload the page, walk
        // back to the plot, and the same flower is standing there with the
        // same genotype. This is the half of the seam the unit specs cannot
        // reach — a `state` the editor writes but never persists would have
        // passed every assertion above.
        // A real reload, on the shared page. It lands on the main menu, so
        // this walks back in through the front door — the only place in a
        // fixture spec where Play is still clicked, and it is clicked because
        // the RELOAD is the assertion (see `helpers/fixtures.ts`, which puts
        // the page back in the square for whatever test runs next).
        await page.reload();
        await page.waitForSelector('app-root');
        await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 15000 });
        await page.getByRole('option', { name: /^play$/i }).click();
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.currentScene() === 'HubWorldScene',
            { timeout: 90_000 },
        );
        await page.evaluate(() => (window as any).__pmdTestApi.openPlot());
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.currentScene() === 'PlotScene',
            { timeout: 60_000 },
        );
        await waitForTheMorning(page);

        await expect(async () => {
            const state = await page.evaluate(() =>
                (window as any).__pmdTestApi.gardenState(),
            );
            expect(state.flowers.length, 'the flower did not survive the reload').toBe(1);
            expect(state.flowers[0].genes).toBe(refusal.genes);
            expect(state.flowers[0].species).toBe('tulip');
        }).toPass({ timeout: 60_000 });
    });
});
