import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { enterBossFloor } from '../helpers/boot';
import { advanceReadyLine, plainStoryText } from '../helpers/tutorial-story';
import EN from '../../public/i18n/en.json';

/** The scene owner must expose personal clears through isDungeonCleared. */
interface EncounterTestApi {
    markCleared(id: string): Promise<boolean>;
    setStoryFlag(flag: string, value?: boolean): Promise<void>;
    isDungeonCleared(id: string): boolean;
    bossEncounter(): { step: string | null } | null;
    dungeonState(): { phase: string; bossCount: number; endReason: string | null };
    currentScene(): string | null;
    arrange(work: () => Promise<void>): Promise<void>;
    playerPromptReady(): boolean;
    defeatEnemies(): number;
    bossArenaAmbience(): { state: string; slug: string | null; visibleTiles: number; objects: { visible: boolean }[] } | null;
}

test.describe.configure({ mode: 'serial' });
test.describe('first-visit boss encounters', () => {
    test('Articuno leads the party out and clears Frosty Forest without a fight', async ({ game }) => {
        await game.skipWithoutAssets();
        const page = game.page;
        // The flag first: a Tiny Woods clear on the live square is what
        // starts Team Alakazam's walk-and-talk (39s, measured in
        // `pit-mode.spec.ts`), which is not this test's.
        // Written with Phaser's loop asleep (`arrange`): 4s on the standing square.
        await page.evaluate(async () => {
            const api = (window as unknown as { __pmdTestApi: EncounterTestApi }).__pmdTestApi;
            await api.arrange(async () => {
                await api.setStoryFlag('team-alakazam-intro');
                await api.markCleared('tiny-woods');
            });
        });
        await enterBossFloor(page, 'frosty-forest', 2960);

        // Each real key finishes typing or advances a line. The encounter
        // step ends the dialogue loop; no clock is used to advance the script.
        // Read through `advanceReadyLine` (2026-10-22): a press only ever goes
        // to a captured line, and the greeting ends on the step itself. It was
        // a `toPass` whose 100/250/500/1000ms backoff ran between presses,
        // ~12s of the test's ~39s on two pinned CPUs.
        for (let lines = 0; ; lines++) {
            expect(lines, "Articuno's greeting reached the lead within 12 lines").toBeLessThan(12);
            const read = await advanceReadyLine(page, { encounter: { step: 'articuno.leading' } });
            expect((await dungeonState(page)).bossCount, 'no boss spawned during the greeting').toBe(0);
            if (read === 'settled') break;
            expect(read, "Articuno's greeting offers no reply").not.toBe('choice');
        }

        await expect.poll(() => page.evaluate(() => {
            const api = (window as unknown as { __pmdTestApi: EncounterTestApi }).__pmdTestApi;
            const dungeon = api.dungeonState();
            return { bossCount: dungeon.bossCount, endReason: dungeon.endReason };
        }), { timeout: 60_000 }).toEqual({ bossCount: 0, endReason: 'clear' });
        // The normal expedition-results dialog is still part of a clear.
        await page.getByRole('button', { name: /return to town/i }).click();
        await expect.poll(() => page.evaluate(() => (window as unknown as {
            __pmdTestApi: EncounterTestApi;
        }).__pmdTestApi.currentScene())).toBe('HubWorldScene');
        await expect.poll(() => page.evaluate(() => (window as unknown as {
            __pmdTestApi: EncounterTestApi;
        }).__pmdTestApi.isDungeonCleared('frosty-forest'))).toBe(true);
    });
});

// Owner playtest 2026-11-29: after Zapdos fell, "Dungeon cleared!" opened over
// the arena's tile map (the "old map"), because the settlement retired the
// painting before it opened the results. Every arena, the collapse and a Rest
// are `boss-arena-exit.spec.ts`; this is the one real fall, by Dev tools'
// "Defeat every enemy" path (the test API's `defeatEnemies`), through the
// real outro to the real results.
test.describe('a boss arena after the fight', () => {
    test('Zapdos falls: the outro and "Dungeon cleared!" stay on the Mt. Thunder painting', async ({ game }) => {
        await game.skipWithoutAssets();
        const page = game.page;
        await enterBossFloor(page, 'mt-thunder', 3217);
        for (let lines = 0; ; lines++) {
            expect(lines, 'the Zapdos intro settled within 48 lines').toBeLessThan(48);
            const read = await advanceReadyLine(page, { encounter: 'outcome' });
            if (read === 'settled') break;
            if (read === 'choice') await page.locator('app-story-text-dialog .choice-option').first().press('Enter');
        }
        await page.waitForFunction(() => {
            const api = (window as unknown as { __pmdTestApi: EncounterTestApi }).__pmdTestApi;
            return api.dungeonState().phase === 'player' && api.playerPromptReady() &&
                !document.querySelector('app-story-text-dialog');
        });
        expect(await arena(page), 'the fight is on the painting').toMatchObject(PAINTED);
        expect(await page.evaluate(() =>
            (window as unknown as { __pmdTestApi: EncounterTestApi }).__pmdTestApi.defeatEnemies())).toBe(1);

        // The outro, read line by line: the painting under every one of them.
        for (let lines = 0; ; lines++) {
            expect(lines, 'the outro reached the results within 48 lines').toBeLessThan(48);
            const read = await advanceReadyLine(page, { opens: 'app-expedition-results-dialog' });
            if (read === 'settled' || read === 'scene') {
                if (await page.locator('app-expedition-results-dialog').count()) break;
                continue;
            }
            expect(await arena(page), `outro line ${lines} is on the painting`).toMatchObject(PAINTED);
            if (read === 'choice') await page.locator('app-story-text-dialog .choice-option').first().press('Enter');
        }
        const results = page.locator('app-expedition-results-dialog');
        await expect(results).toBeVisible();
        await expect(results).toContainText('Dungeon cleared!');
        expect(await arena(page), 'the results open over the painting, no tile drawn').toMatchObject(PAINTED);

        await results.getByRole('button', { name: /return to town/i }).click();
        await expect.poll(() => page.evaluate(() => (window as unknown as {
            __pmdTestApi: EncounterTestApi;
        }).__pmdTestApi.currentScene())).toBe('HubWorldScene');
    });
});

/** The Mt. Thunder painting standing, with every tile of the floor under it hidden. */
const PAINTED = { live: true, slug: 'mt-thunder', painting: true, visibleTiles: 0 };

async function arena(page: Page) {
    return page.evaluate(() => {
        const seen = (window as unknown as { __pmdTestApi: EncounterTestApi }).__pmdTestApi.bossArenaAmbience();
        return { live: !!seen && seen.state !== 'destroyed', slug: seen?.slug ?? null,
            painting: seen?.objects[0]?.visible ?? false, visibleTiles: seen?.visibleTiles ?? -1 };
    });
}

/** The reads Mew's camera test takes, besides `EncounterTestApi`'s. */
interface CameraApi extends EncounterTestApi {
    cameraFrame(): { zoom: number; worldView: { x: number; y: number; width: number; height: number } } | null;
    phaserLoop(): { frame: number } | null;
    leaveDungeon(): boolean;
}

async function dungeonState(page: Page): Promise<{ phase: string; bossCount: number; endReason: string | null }> {
    return page.evaluate(() => (window as unknown as { __pmdTestApi: EncounterTestApi }).__pmdTestApi.dungeonState());
}

// Mew's quiz on the Buried Relic (three correct replies, a pass, no spawn)
// was a test here until 2026-11-05: both quiz branches, every question
// position and the pass are mew-encounter.spec.ts ("passes with one Reviver
// Seed only after all three correct answers", "registers the quiz on the
// Buried Relic first visit only"); a boss floor's pass ending in the run's
// real clear is Articuno's test above, and a real reply through the party
// ballot reaching the save is boss-arena-ambience.spec.ts's Moltres choice.
//
// What is still a browser's is the camera round a WRONG reply (owner
// playtest 2026-11-29: "the camera in Mew's cutscene pans offcenter off the
// map to the left … I got a question wrong on the quiz and it jarringly
// moved away, then the fight began and the camera panned back"). The real
// story box is what the camera framed around: a question's box, measured,
// re-framed the scene mid-quiz to zoom 2 over the 21-tile arena. The camera
// is sampled on every frame, in the page, from the quiz to the first turn.
// The framing rules are unit-pinned in boss-scene-camera.spec.ts ("Mew's
// quiz") and, for every Keeper scene, keeper-scene-camera.spec.ts.

/** The seed whose draw puts a question answered by its first reply wrongly (woods, then memory). */
const MEW_WRONG_SEED = 4242;
/** The arena's tiles, world px: the map Buried Relic's unpainted boss floor draws. */
const ARENA = { x: 0, y: 0, width: 21 * 24, height: 17 * 24 };

interface CameraSample {
    frame: number;
    x: number; y: number; width: number; height: number; zoom: number;
    /** The story line on screen, or null between boxes. */
    line: string | null;
}

/** How far a sampled view shows past the arena on an axis it fits, or sits off-centre on one it cannot. */
function pastArena(s: CameraSample): number {
    const axis = (start: number, size: number, floorStart: number, floorSize: number) => {
        const before = floorStart - start, after = start + size - (floorStart + floorSize);
        return size <= floorSize + 0.5 ? Math.max(0, before, after) : Math.abs(before - after) / 2;
    };
    return Math.max(axis(s.x, s.width, ARENA.x, ARENA.width), axis(s.y, s.height, ARENA.y, ARENA.height));
}

test("Mew's quiz: a wrong reply moves no camera, every frame stays on the arena, and the fight's hand-back is one move", async ({ game }) => {
    await game.skipWithoutAssets();
    const page = game.page;
    await enterBossFloor(page, 'buried-relic', MEW_WRONG_SEED);
    // One sampler, in the page: a read a frame, no round trip a frame.
    await page.evaluate(() => {
        const w = window as unknown as { __pmdTestApi: CameraApi; __mewCamera?: { on: boolean; samples: unknown[] } };
        const api = w.__pmdTestApi;
        const log = { on: true, samples: [] as unknown[] };
        w.__mewCamera = log;
        const tick = () => {
            if (!log.on) return;
            const frame = api.cameraFrame();
            const view = frame?.worldView;
            if (view && frame) log.samples.push({
                frame: api.phaserLoop()?.frame ?? -1, x: view.x, y: view.y, width: view.width, height: view.height, zoom: frame.zoom,
                line: document.querySelector('app-story-text-dialog .story-line-sizer')?.getAttribute('data-text') ?? null,
            });
            requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
    });

    // Read to the fight, taking the quiz and then each question's first reply.
    const replies: string[] = [];
    let settled = false;
    for (let lines = 0; lines < 24 && !settled; lines++) {
        const read = await advanceReadyLine(page, { encounter: 'outcome' });
        settled = read === 'settled';
        if (read !== 'choice') continue;
        const open = await page.evaluate(() => ({
            options: [...document.querySelectorAll('app-story-text-dialog .choice-option')].map(o => o.textContent?.trim() ?? ''),
            text: document.querySelector('app-story-text-dialog .story-line-sizer')?.getAttribute('data-text') ?? null,
        }));
        const quiz = open.options.findIndex(option => option.endsWith(EN.story.act1.mew.offer.quiz));
        await page.locator('app-story-text-dialog .choice-option').nth(Math.max(0, quiz)).press('Enter');
        await page.waitForFunction(before => {
            const box = document.querySelector('app-story-text-dialog');
            return !box || !box.querySelector('.choice-option') ||
                box.querySelector('.story-line-sizer')?.getAttribute('data-text') !== before;
        }, open.text, { polling: 'raf' });
        replies.push(open.text ?? '');
    }
    expect(settled, "Mew's scene settled within 24 lines").toBe(true);
    // The fight's first turn, then a beat more for anything the follow still had to do.
    await expect.poll(() => page.evaluate(() => {
        const api = (window as unknown as { __pmdTestApi: CameraApi }).__pmdTestApi;
        return api.dungeonState().phase === 'player' && api.playerPromptReady();
    }), 'the fight reaches a live prompt').toBe(true);
    const after = await page.evaluate(() => (window as unknown as { __pmdTestApi: CameraApi }).__pmdTestApi.phaserLoop()?.frame ?? 0);
    await page.waitForFunction(from => ((window as unknown as { __pmdTestApi: CameraApi }).__pmdTestApi.phaserLoop()?.frame ?? 0) > from + 45, after);
    const samples = await page.evaluate(() => {
        const log = (window as unknown as { __mewCamera: { on: boolean; samples: unknown[] } }).__mewCamera;
        log.on = false;
        return log.samples;
    }) as CameraSample[];

    const said = samples.map(s => s.line);
    expect(said, 'the seed drew a question its first reply gets wrong').toContain(plainStoryText(EN.story.act1.mew.wrong));
    expect(replies.length, 'the offer and at least one question were answered').toBeGreaterThanOrEqual(2);

    // 1. No frame of it shows past the arena (or holds it off-centre where the view is wider).
    const off = samples.filter(s => pastArena(s) > 0.5);
    expect(off.slice(0, 3), 'frames that show past the arena').toEqual([]);

    // 2. The wrong reply moves nothing: from Mew's "Wrong!" to the taunt's
    // last frame the camera holds. (A question's box grows as its replies
    // appear, and the framing may widen with it, on the arena; the reply is
    // said in that same box.)
    const wrong = said.indexOf(plainStoryText(EN.story.act1.mew.wrong));
    const taunt = said.lastIndexOf(plainStoryText(EN.story.act1.mew.taunt));
    expect(taunt, 'the taunt was sampled after the wrong reply').toBeGreaterThan(wrong);
    const held = samples[wrong];
    const moved = samples.slice(wrong, taunt + 1)
        .filter(s => Math.abs(s.x - held.x) > 0.5 || Math.abs(s.y - held.y) > 0.5 || Math.abs(s.zoom - held.zoom) > 1e-3);
    expect(moved.slice(0, 3), 'camera moves from the wrong reply to the taunt').toEqual([]);

    // 3. The hand-back is one move: once the zoom is back to the fight's, nothing more travels.
    const last = samples[samples.length - 1];
    let landed = samples.length - 1;
    while (landed > taunt && Math.abs(samples[landed - 1].zoom - last.zoom) < 1e-3) landed--;
    const tail = samples.slice(landed)
        .filter(s => Math.abs(s.x - samples[landed].x) > 1 || Math.abs(s.y - samples[landed].y) > 1);
    expect(tail.slice(0, 3), 'camera moves after the hand-back landed').toEqual([]);

    expect(await page.evaluate(() => (window as unknown as { __pmdTestApi: CameraApi }).__pmdTestApi.leaveDungeon())).toBe(true);
});

// Mt. Blaze's Moltres choice is played on boss-arena-ambience.spec.ts's mt-blaze
// entry, which already walks that boss intro to the fight.
