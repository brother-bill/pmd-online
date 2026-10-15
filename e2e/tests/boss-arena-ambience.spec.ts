import { test, expect } from '../helpers/fixtures';
import type { Page, Route } from '@playwright/test';
import { enterBossFloor } from '../helpers/boot';

interface ArenaObject {
    name: string; x: number; y: number; scaleX: number; scaleY: number; depth: number; visible: boolean;
    crop: { x: number; y: number; width: number; height: number } | null;
}
interface ArenaObservation {
    ownerId: number; generation: number; state: string; slug: string | null;
    presentation: { scale: number; origin: { x: number; y: number }; crop: { x: number; y: number; width: number; height: number } | null; depth: number } | null;
    objects: (ArenaObject & { objectId: number })[]; actors: ArenaObject[];
    ambience: { state: string; particleCount: number; issues: string[] } | null;
}
interface ArenaApi {
    bossArenaAmbience(): ArenaObservation | null;
    dungeonState(): { phase: string; bossCount: number; endReason: string | null };
    bossEncounter(): { dungeonId: string; outcome: 'fight' | 'pass' | null } | null;
    walkerInput(): { cutsceneActive: boolean; uiOpen: boolean } | null;
    playerPromptReady(): boolean;
    phaserLoop(): { frame: number } | null;
    leaveDungeon(): boolean;
    currentScene(): string | null;
}

const arenas = [
    { dungeon: 'mt-thunder', slug: 'mt-thunder', crop: { x: 60, y: 44, width: 312, height: 264 } },
    { dungeon: 'mt-blaze', slug: 'mt-blaze', crop: { x: 112, y: 108, width: 312, height: 264 } },
    { dungeon: 'mt-faraway', slug: 'mt-faraway', crop: { x: 96, y: 92, width: 312, height: 264 } },
    { dungeon: 'northern-range', slug: 'northern-range', crop: { x: 60, y: 8, width: 312, height: 264 } },
    { dungeon: 'stormy-sea', slug: 'stormy-sea', crop: { x: 84, y: 64, width: 312, height: 264 } },
    { dungeon: 'magma-cavern', slug: 'magma-cavern', crop: { x: 60, y: 44, width: 312, height: 264 } },
    { dungeon: 'sky-tower', slug: 'sky-tower', crop: { x: 108, y: 116, width: 312, height: 264 } },
    { dungeon: 'mt-steel', slug: 'mt-steel', crop: { x: 64, y: 36, width: 312, height: 264 } },
] as const;

test.describe.configure({ mode: 'serial' });

// These scenarios share a page. Release the live run between cases so its
// quicksave cannot turn the next case's fresh entry into a resume prompt.
test.afterEach(async ({ game }) => {
    const page = game.page;
    const inDungeon = await page.evaluate(() =>
        (window as unknown as { __pmdTestApi: ArenaApi }).__pmdTestApi.currentScene() === 'DungeonScene',
    );
    if (!inDungeon) return;
    const left = await page.evaluate(() => (window as unknown as { __pmdTestApi: ArenaApi }).__pmdTestApi.leaveDungeon());
    expect(left).toBe(true);
    await expect.poll(() => page.evaluate(() =>
        (window as unknown as { __pmdTestApi: ArenaApi }).__pmdTestApi.currentScene(),
    )).toBe('HubWorldScene');
});

async function observation(page: Page): Promise<ArenaObservation | null> {
    return page.evaluate(() => (window as unknown as { __pmdTestApi: ArenaApi }).__pmdTestApi.bossArenaAmbience());
}

/** A real live input prompt proves combat readiness; an agreed pass instead
 * completes with the actual clear result. Hidden inter-batch DOM is neither. */
async function introComplete(page: Page): Promise<boolean> {
    if (await page.locator('app-story-text-dialog').isVisible()) return false;
    return page.evaluate(() => {
        const api = (window as unknown as { __pmdTestApi: ArenaApi }).__pmdTestApi;
        const input = api.walkerInput(), state = api.dungeonState();
        if (!input || input.cutsceneActive || input.uiOpen) return false;
        return (state.phase === 'player' && api.playerPromptReady()) ||
            (api.bossEncounter()?.outcome === 'pass' && state.endReason === 'clear');
    });
}

/** The authored dialog disappears before the encounter's real spawn, fade,
 * camera release, and player input prompt. Treat that as a distinct phase so
 * the dialogue poll does not expire while the genuine fight is loading. */
async function fightStarted(page: Page): Promise<boolean> {
    if (await page.locator('app-story-text-dialog').isVisible()) return false;
    return page.evaluate(() =>
        (window as unknown as { __pmdTestApi: ArenaApi }).__pmdTestApi.bossEncounter()?.outcome === 'fight',
    );
}

/** Capture the actual box, line and input; never retarget a replacement choice
 * with a locator's delayed Enter. Each choice intentionally selects its FIRST option. */
async function advanceBossIntro(page: Page): Promise<void> {
    for (let lines = 0; lines < 48;) {
        const capture = () => page.evaluateHandle(() => {
            const box = document.querySelector('app-story-text-dialog');
            const line = box?.querySelector('.story-line-sizer') ?? null;
            return { box, line, text: line?.getAttribute('data-text') ?? null,
                button: box?.querySelector<HTMLButtonElement>('button.advance-hint') ?? null,
                choice: box?.querySelector<HTMLButtonElement>('.choice-option') ?? null };
        });
        let owner: Awaited<ReturnType<typeof capture>> | undefined;
        await expect.poll(async () => {
            if (await introComplete(page) || await fightStarted(page)) return true;
            const candidate = await capture();
            if (await candidate.evaluate(({ box, line, text, button, choice }) =>
                !!box?.isConnected && !!line?.isConnected && text !== null &&
                (!!choice?.isConnected || !!button?.isConnected))) {
                owner = candidate; return true;
            }
            await candidate.dispose();
            return false;
        }).toBe(true);
        if (!owner) {
            if (!(await introComplete(page))) expect(await fightStarted(page)).toBe(true);
            break;
        }
        const captured = owner;
        const state = () => captured.evaluate(({ box, line, text, button, choice }) => {
            const changed = !box?.isConnected || document.querySelector('app-story-text-dialog') !== box ||
                !line?.isConnected || box.querySelector('.story-line-sizer') !== line || line.getAttribute('data-text') !== text;
            const firstChoice = box?.querySelector('.choice-option') ?? null;
            return { changed, choiceAppeared: !!firstChoice,
                choiceOwned: !!choice?.isConnected && firstChoice === choice,
                buttonOwned: !!button?.isConnected && box?.querySelector('button.advance-hint') === button,
                ready: !!button?.classList.contains('ready') };
        });
        const watchTyping = () => captured.evaluateHandle(({ box, line, button }) => {
            let restarted = false;
            const sameOwner = () => !!box?.isConnected && document.querySelector('app-story-text-dialog') === box &&
                !!line?.isConnected && box.querySelector('.story-line-sizer') === line &&
                !!button?.isConnected && box.querySelector('button.advance-hint') === button;
            const inspect = (records: MutationRecord[]) => {
                if (!sameOwner()) return;
                // Consecutive identical lines reuse all three nodes and data-text.
                // Observe the actual ready -> typing cycle before Enter so polling
                // cannot miss it once the next identical line finishes typing.
                if (records.some(record => record.target === button && record.attributeName === 'class' &&
                    (!record.oldValue?.split(/\s+/).includes('ready') || !button?.classList.contains('ready')))) restarted = true;
            };
            const observer = new MutationObserver(inspect);
            if (sameOwner() && button?.classList.contains('ready')) {
                observer.observe(button, { attributes: true, attributeFilter: ['class'], attributeOldValue: true });
            }
            return { restarted: () => { inspect(observer.takeRecords()); return restarted; },
                disconnect: () => observer.disconnect() };
        });
        let typing: Awaited<ReturnType<typeof watchTyping>> | undefined;
        let input: Awaited<ReturnType<typeof captured.getProperty>> | undefined;
        try {
            const initial = await state();
            if (initial.changed) continue;
            if (initial.choiceAppeared) {
                if (!initial.choiceOwned) continue;
                input = await captured.getProperty('choice');
            } else {
                await expect.poll(async () => {
                    const current = await state();
                    return current.changed || current.choiceAppeared || current.ready;
                }).toBe(true);
                const ready = await state();
                if (ready.changed || ready.choiceAppeared) continue;
                expect(ready.buttonOwned).toBe(true);
                input = await captured.getProperty('button');
            }
            const element = input.asElement();
            expect(element).not.toBeNull();
            if (!initial.choiceAppeared) typing = await watchTyping();
            const current = await state();
            if (current.changed || (initial.choiceAppeared ? !current.choiceOwned : current.choiceAppeared)) continue;
            if (!initial.choiceAppeared && (!current.buttonOwned || !current.ready)) continue;
            try {
                await element!.press('Enter');
                lines++;
            } catch (error) {
                const progressed = await state();
                if (!(error instanceof Error && /element is not attached to the DOM/i.test(error.message) &&
                    (progressed.changed || (initial.choiceAppeared ? !progressed.choiceOwned : progressed.choiceAppeared)))) throw error;
            }
            await expect.poll(async () => {
                const after = await state();
                return after.changed || (initial.choiceAppeared ? !after.choiceOwned : after.choiceAppeared) ||
                    (typing ? await typing.evaluate(watch => watch.restarted()) : false) ||
                    await introComplete(page) || await fightStarted(page);
            }).toBe(true);
        } finally {
            if (typing) { await typing.evaluate(watch => watch.disconnect()); await typing.dispose(); }
            await input?.dispose(); await captured.dispose();
        }
        if (await fightStarted(page)) break;
    }
    await expect.poll(() => introComplete(page), 'the real boss intro handoff reaches a live player prompt').toBe(true);
    expect(await introComplete(page), 'the authored intro completed within its 48-line input cap').toBe(true);
}

type ObjectIdentity = Pick<ArenaObservation, 'ownerId' | 'generation'> & { objectId: number };
async function sampleObject(page: Page, identity: ObjectIdentity) {
    return page.evaluate(want => {
        const api = (window as unknown as { __pmdTestApi: ArenaApi }).__pmdTestApi;
        const snapshot = api.bossArenaAmbience();
        const object = snapshot?.ownerId === want.ownerId && snapshot.generation === want.generation
            ? snapshot.objects.find(item => item.objectId === want.objectId) : undefined;
        return { frame: api.phaserLoop()?.frame ?? -1, object: object ?? null };
    }, identity);
}

// This must precede every successful painting load in this serial file. A warm
// TextureManager entry would bypass the route and MUST fail the request proof.
test('missing native boss art leaves the real boss floor playable with its tile fallback', async ({ game }) => {
    await game.skipWithoutAssets();
    const page = game.page;
    const pattern = '**/feature/zone/mt-blaze.png*';
    let aborted = 0;
    const abortPainting = async (route: Route) => {
        if (route.request().method() === 'GET' && new URL(route.request().url()).pathname.endsWith('/feature/zone/mt-blaze.png')) {
            await route.abort('failed'); aborted++;
        } else await route.continue();
    };
    await page.route(pattern, abortPainting);
    try {
        await enterBossFloor(page, 'mt-blaze', 3218);
        await expect.poll(() => aborted, 'the actual native-painting GET was aborted').toBeGreaterThan(0);
        await expect(page.locator('app-story-text-dialog')).toBeVisible();
        await advanceBossIntro(page);
        const rendered = await observation(page);
        expect(rendered).toMatchObject({ state: 'failed', slug: 'mt-blaze', presentation: null });
        expect(rendered?.objects).toEqual([]);
        expect(rendered?.actors).toHaveLength(1);
        expect(await introComplete(page)).toBe(true);
    } finally { await page.unroute(pattern, abortPainting); }
});

for (const arena of arenas) {
    test(`${arena.slug}: renders its native painting through the genuine boss route`, async ({ game }, testInfo) => {
        await game.skipWithoutAssets();
        const page = game.page;
        await enterBossFloor(page, arena.dungeon, 3216);
        await advanceBossIntro(page);
        await expect.poll(async () => (await observation(page))?.ambience?.state).toBe('ready');
        const rendered = await observation(page);
        expect(rendered?.slug).toBe(arena.slug);
        expect(rendered?.presentation).toMatchObject({ scale: 1, origin: { x: 96, y: 72 }, crop: arena.crop, depth: -0.5 });
        expect(rendered?.objects[0]).toMatchObject({ depth: -1, visible: true, crop: arena.crop });
        expect(rendered?.actors).toHaveLength(1);
        const leader = rendered!.actors[0];
        expect([leader.x, leader.y, leader.scaleX, leader.scaleY, leader.depth].every(Number.isFinite)).toBe(true);
        expect(leader.x).toBeGreaterThanOrEqual(96);
        expect(leader.x).toBeLessThan(408);
        expect(leader.y).toBeGreaterThanOrEqual(72);
        expect(leader.y).toBeLessThan(336);
        expect(leader.scaleX).toBeGreaterThan(0);
        expect(leader.scaleY).toBeGreaterThan(0);
        expect(leader.depth).toBeGreaterThan(-1);
        if (arena.slug === 'mt-thunder') {
            const oldObservation = rendered!;
            const exited = await page.evaluate(() => (window as unknown as { __pmdTestApi: ArenaApi }).__pmdTestApi.leaveDungeon());
            expect(exited).toBe(true);
            await expect.poll(() => page.evaluate(() =>
                (window as unknown as { __pmdTestApi: ArenaApi }).__pmdTestApi.currentScene(),
            )).toBe('HubWorldScene');
            // Returning to the hub opens the real expedition board after its
            // preload. Resume there, then prove a new scene owner was created.
            const board = page.locator('app-expedition-board-dialog');
            await expect(board).toBeVisible({ timeout: 60_000 });
            const resume = board.getByRole('button', { name: 'Resume Mt. Thunder' });
            await expect(resume).toBeVisible();
            await resume.click();
            await expect.poll(() => introComplete(page)).toBe(true);
            const jumped = await page.evaluate(() =>
                (window as unknown as { __pmdTestApi: ArenaApi & { jumpToFloor(floor: number): Promise<boolean> } })
                    .__pmdTestApi.jumpToFloor(99),
            );
            expect(jumped).toBe(true);
            await page.waitForFunction(id =>
                (window as unknown as { __pmdTestApi: ArenaApi }).__pmdTestApi.bossEncounter()?.dungeonId === id,
                arena.dungeon,
            );
            await page.locator('app-story-text-dialog').waitFor({ state: 'visible' });
            await advanceBossIntro(page);
            await expect.poll(async () => (await observation(page))?.ambience?.state).toBe('ready');
            const reentered = await observation(page);
            expect(reentered).toMatchObject({ slug: arena.slug, presentation: oldObservation.presentation });
            expect([reentered!.ownerId, reentered!.generation]).not.toEqual([oldObservation.ownerId, oldObservation.generation]);
            expect(reentered?.objects[0]).toMatchObject({ depth: -1, visible: true, crop: arena.crop });
        }
        await testInfo.attach(`${arena.slug}-boss-room`, { body: await page.screenshot(), contentType: 'image/png' });
    });
}

for (const { dungeon, effect } of [
    { dungeon: 'mt-blaze', effect: 'Heat_Wave.1' },
    { dungeon: 'mt-thunder', effect: 'Clouds_Overhead.1' },
    { dungeon: 'stormy-sea', effect: '__zone-biome-' },
] as const) {
    test(`${dungeon}: authored ambience is visible, moves and obeys live reduced-motion changes`, async ({ game }) => {
        await game.skipWithoutAssets();
        const page = game.page;
        await enterBossFloor(page, dungeon, 3217);
        await advanceBossIntro(page);
        await expect.poll(async () => (await observation(page))?.ambience?.state).toBe('ready');
        try {
            // First settle a real reduced layout so the chosen member is visible in
            // both freeze samples, rather than accidentally selecting a clipped pool entry.
            await page.emulateMedia({ reducedMotion: 'reduce' });
            const before = await page.evaluate(() => (window as unknown as { __pmdTestApi: ArenaApi }).__pmdTestApi.phaserLoop()?.frame);
            expect(before).toBeDefined();
            await page.waitForFunction(frame => (window as unknown as { __pmdTestApi: ArenaApi }).__pmdTestApi.phaserLoop()!.frame >= frame + 2, before!);
            const initial = (await observation(page))!;
            const effectObject = initial.objects.find(item => item.name.includes(effect) && item.visible);
            expect(effectObject, `${effect} has an actually visible member in this owner`).toBeDefined();
            expect(effectObject).toMatchObject({ visible: true });
            expect(effectObject!.depth).toBeGreaterThan(-1);
            const identity = { ownerId: initial.ownerId, generation: initial.generation, objectId: effectObject!.objectId };
            expect(Object.values(identity).every(Number.isFinite)).toBe(true);
            const start = { x: effectObject!.x, y: effectObject!.y };
            await page.emulateMedia({ reducedMotion: 'no-preference' });
            await expect.poll(async () => {
                const { object } = await sampleObject(page, identity);
                return !!object && (object.x !== start.x || object.y !== start.y);
            }).toBe(true);
            const moved = await sampleObject(page, identity);
            await test.info().attach(`${dungeon}-${effect}-moving`, {
                body: await page.screenshot(), contentType: 'image/png',
            });
            await test.info().attach(`${dungeon}-${effect}-moving-facts`, {
                body: JSON.stringify({ identity, start, observed: moved }, null, 2), contentType: 'application/json',
            });

            await page.emulateMedia({ reducedMotion: 'reduce' });
            const changedAt = (await sampleObject(page, identity)).frame;
            await expect.poll(async () => (await sampleObject(page, identity)).frame).toBeGreaterThanOrEqual(changedAt + 2);
            const frozen = await sampleObject(page, identity);
            expect(frozen.object).toMatchObject({ visible: true });
            const frozenAt = { x: frozen.object!.x, y: frozen.object!.y };
            // Each observation follows genuinely later rendered frames. An immediate
            // equality sample cannot pass this freeze proof while the sprite moves.
            const laterSamples: Awaited<ReturnType<typeof sampleObject>>[] = [];
            for (const later of [4, 8, 12]) {
                await expect.poll(async () => (await sampleObject(page, identity)).frame).toBeGreaterThanOrEqual(frozen.frame + later);
                const current = await sampleObject(page, identity);
                expect(current.object).toMatchObject({ ...frozenAt, visible: true });
                laterSamples.push(current);
            }
            await test.info().attach(`${dungeon}-${effect}-frozen`, {
                body: await page.screenshot(), contentType: 'image/png',
            });
            await test.info().attach(`${dungeon}-${effect}-frozen-facts`, {
                body: JSON.stringify({ identity, settled: frozen, laterSamples }, null, 2), contentType: 'application/json',
            });
            await page.emulateMedia({ reducedMotion: 'no-preference' });
            await expect.poll(async () => {
                const { object } = await sampleObject(page, identity);
                return !!object && (object.x !== frozenAt.x || object.y !== frozenAt.y);
            }).toBe(true);
        } finally { await page.emulateMedia({ reducedMotion: 'no-preference' }); }
    });
}
