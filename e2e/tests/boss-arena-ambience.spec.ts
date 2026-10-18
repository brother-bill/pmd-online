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
    getStoryRecord(): Promise<{ choices: Record<string, string> } | null>;
}

// Two boss-floor entries, in this order: the missing-art case, then one
// arena's painting and its ambience's motion, which also carries the Moltres
// choice, so Mt. Blaze's genuine floor is entered once for all three. The
// painting was Mt. Thunder's own entry until 2026-10-18 (78s of CI run
// 39088928612, the suite's slowest test after the cold open, for a second
// read of the same boss route); which arena shows it is the unit tables'
// business, as below. What the arenas used to
// prove here is engine-side and lives in unit tables: each arena's
// presentation, crop and object depth, and where its leader stands and draws,
// in boss-arena-backdrop.spec.ts (the crop is the fixed room's cover crop of
// the native painting, so no seed or swarm count moves it); a re-entered floor
// being a fresh owner in core/scenes/dungeon/boss-arena-ambience.spec.ts; each
// arena's ambience effect in zone-ambience-real-zones.spec.ts, from the
// shipped sidecar. Resuming an expedition is expedition-board.spec.ts.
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
 * with a locator's delayed Enter. Each choice selects the option whose label
 * ends with `reply`, or its FIRST option when no reply is named. */
async function advanceBossIntro(page: Page, { reply = null }: { reply?: string | null } = {}): Promise<void> {
    for (let lines = 0; lines < 48;) {
        const capture = () => page.evaluateHandle(want => {
            const box = document.querySelector('app-story-text-dialog');
            const line = box?.querySelector('.story-line-sizer') ?? null;
            const options = [...box?.querySelectorAll<HTMLButtonElement>('.choice-option') ?? []];
            return { box, line, text: line?.getAttribute('data-text') ?? null,
                button: box?.querySelector<HTMLButtonElement>('button.advance-hint') ?? null,
                choice: (want === null ? options[0] : options.find(option => option.textContent?.trim().endsWith(want))) ?? null };
        }, reply);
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
        const state = () => captured.evaluate(({ box, line, text, button, choice }, want) => {
            const changed = !box?.isConnected || document.querySelector('app-story-text-dialog') !== box ||
                !line?.isConnected || box.querySelector('.story-line-sizer') !== line || line.getAttribute('data-text') !== text;
            const options = [...box?.querySelectorAll('.choice-option') ?? []];
            const chosen = (want === null ? options[0] : options.find(option => option.textContent?.trim().endsWith(want))) ?? null;
            return { changed, choiceAppeared: options.length > 0, replyMissing: options.length > 0 && !chosen,
                choiceOwned: !!choice?.isConnected && chosen === choice,
                buttonOwned: !!button?.isConnected && box?.querySelector('button.advance-hint') === button,
                ready: !!button?.classList.contains('ready') };
        }, reply);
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
            expect(initial.replyMissing, `the open choice offers ${reply}`).toBe(false);
            if (initial.choiceAppeared) {
                if (!initial.choiceOwned) continue;
                input = await captured.getProperty('choice');
            } else {
                // The product's first press finishes the crawl (25ms a
                // character on the wall clock: seconds a line, a whole intro
                // of them); the press below then advances, as
                // `advanceReadyLine` reads every other story. A crawl that
                // finished first takes this press as the advance instead,
                // which the poll sees as a changed line.
                if (!initial.ready && initial.buttonOwned) {
                    const finish = await captured.getProperty('button');
                    try {
                        await finish.asElement()?.press('Enter');
                    } catch (error) {
                        if (!(error instanceof Error && /element is not attached to the DOM/i.test(error.message))) throw error;
                    } finally { await finish.dispose(); }
                }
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

// Both sides' records, challenges and outros are moltres-encounter.spec.ts;
// the browser proves one real reply reaches the save and the real fight, on
// the same entry that then shows the arena's native painting and measures its
// ambience.
test('mt-blaze: siding with Moltres spawns the boss; the native painting renders, and authored ambience is visible, moves and obeys live reduced-motion changes', async ({ game }, testInfo) => {
    const dungeon = 'mt-blaze', effect = 'Heat_Wave.1';
    await game.skipWithoutAssets();
    const page = game.page;
    await enterBossFloor(page, dungeon, 3217);
    await advanceBossIntro(page, { reply: 'Moltres' });
    await expect.poll(() => page.evaluate(() =>
        (window as unknown as { __pmdTestApi: ArenaApi }).__pmdTestApi.getStoryRecord(),
    )).toMatchObject({ choices: { 'spine.mt-blaze-quarrel': 'moltres' } });
    await expect.poll(() => page.evaluate(() => {
        const api = (window as unknown as { __pmdTestApi: ArenaApi }).__pmdTestApi;
        const { phase, bossCount } = api.dungeonState();
        return { outcome: api.bossEncounter()?.outcome, phase, bossCount };
    })).toEqual({ outcome: 'fight', phase: 'player', bossCount: 1 });
    await expect(page.locator('app-story-text-dialog')).toBeHidden();
    await expect.poll(async () => (await observation(page))?.ambience?.state).toBe('ready');
    // The native painting, through the genuine boss route.
    const rendered = await observation(page);
    expect(rendered).toMatchObject({ state: 'ready', slug: dungeon });
    expect(rendered?.presentation).not.toBeNull();
    expect(rendered?.objects[0]).toMatchObject({ visible: true });
    await testInfo.attach(`${dungeon}-boss-room`, { body: await page.screenshot(), contentType: 'image/png' });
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
