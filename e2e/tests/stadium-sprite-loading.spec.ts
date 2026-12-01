import { test, expect } from '../helpers/fixtures';
import type { APIResponse, Page, Route } from '@playwright/test';
import { processAssetMirror } from '../helpers/asset-mirror';
import { enterNorth } from '../helpers/boot';
import { openHubMenu } from '../helpers/hub-menu';
import { nextFrame } from '../helpers/walk';
import type { StadiumSpeciesLoads, StadiumSpriteSnapshot, StadiumSpriteViolation } from '../../src/app/shell/test-api/stadium-sprite-diagnostics';
import { CLUB_DANCER_ANIMATIONS, CLUB_PLAYER_ANIMATIONS } from '../../src/app/features/rhythm/config/rhythm.config';

interface Report { frames: number; actors: StadiumSpriteSnapshot[]; violations: StadiumSpriteViolation[] }
// The peer shares Plusle's cold atlases with the cast. Phaser's scene loader
// completes as a group: holding two independently queued species can prevent
// the cast from even requesting the second one.
const ATLAS = /\/sprites\/0311\/.*-(Anim|Shadow)\.(png|json)(?:\?|$)/;

/** A request barrier, installed before entry. Each generation owns its requests,
 * including ones the loader cancels on shutdown. No timer decides readiness.
 *
 * A release FULFILS each request with the real CDN response, fetched by the
 * test's own process (`route.fetch`), rather than `continue()`-ing it. A
 * continued request is sent by Chromium at the moment of release, and
 * Chromium fails an in-flight request with `net::ERR_NETWORK_CHANGED`
 * whenever any of the host's interfaces changes. On the shared CI runner
 * that failed one released `Idle-Anim.png` with exactly that error
 * (deploy run 39845957888), the loader rightly hid the
 * failed atlas, and the reveal below waited out its 10s for a body that was
 * never coming. The bytes, the loader's timing and every assertion are the
 * same; a failure of the fetch itself now fails as itself, by URL. The
 * fetch is the worker's asset mirror's (`asset-mirror-core.ts`), which
 * answers a network error or a 5xx with its disk copy. */
class AtlasBarrier {
    private readonly held = new Set<{ route: Route; finish: () => void }>();
    readonly requests: string[] = [];
    private mode: 'hold' | 'release' | 'fail' = 'hold';
    constructor(private readonly page: Page) {}
    readonly handler = async (route: Route): Promise<void> => {
        this.requests.push(route.request().url());
        if (this.mode !== 'hold') {
            await this.complete(route);
            return;
        }
        await new Promise<void>(resolve => {
            this.held.add({ route, finish: resolve });
        });
    };
    private async complete(route: Route): Promise<void> {
        // A release goes through the worker's CDN mirror like every other
        // asset request, so a CDN blip at the moment of release (build-sites
        // run 41867545624: `route.fetch: read ECONNRESET` on
        // `Charge-Shadow.json`) gets the disk copy instead of failing the
        // case. Only `PMD_E2E_ASSETS=live` fetches here by itself.
        const mirror = processAssetMirror();
        if (this.mode === 'release' && mirror) {
            await mirror.handle(route);
            return;
        }
        let response: APIResponse | undefined;
        if (this.mode === 'release') {
            const url = route.request().url();
            response = await route.fetch().catch((error: unknown) => {
                throw new Error(`Stadium: the barrier's own fetch of ${url} failed: ${String(error)}`);
            });
        }
        try {
            if (response) await route.fulfill({ response });
            else await route.abort('failed');
        } catch (error) {
            // Departing can cancel a held XHR before Playwright releases it.
            if (!/already handled|closed|Invalid InterceptionId/i.test(String(error))) throw error;
        } finally {
            await response?.dispose();
        }
    }
    async install(): Promise<void> { await this.page.route(ATLAS, this.handler); }
    async finish(mode: 'release' | 'fail'): Promise<void> {
        this.mode = mode;
        const results = await Promise.allSettled([...this.held].map(async entry => {
            try { await this.complete(entry.route); }
            finally { this.held.delete(entry); entry.finish(); }
        }));
        const failed = results.find(result => result.status === 'rejected');
        if (failed?.status === 'rejected') throw failed.reason;
    }
    async dispose(): Promise<void> {
        await this.finish('fail');
        await this.page.unroute(ATLAS, this.handler);
    }
}

const report = (page: Page): Promise<Report> => page.evaluate(() => (window as any).__pmdTestApi.stadiumSprites());

/** Plusle's loads this visit, apart from the rest of the room's (`stadiumSpeciesLoads`). */
const plusleLoads = (page: Page): Promise<StadiumSpeciesLoads | null> =>
    page.evaluate(() => (window as any).__pmdTestApi.stadiumSpeciesLoads('0311'));

/** The two things in the room that load Plusle: the cast's dancer, and the peer's ghost. */
const PLUSLE_LOADS = [CLUB_DANCER_ANIMATIONS, CLUB_PLAYER_ANIMATIONS].map(set => `:anims:${[...set].sort().join(',')}`);

/** Both asked, both gave up, and none of Plusle's files is left in the room's loader. */
const plusleGaveUp = (loads: StadiumSpeciesLoads | null): boolean => !!loads && loads.files.length === 0 &&
    loads.loads.every(load => load.state === 'error') &&
    PLUSLE_LOADS.every(suffix => loads.loads.some(load => load.cacheKey.endsWith(suffix)));

/** What a wait that never held last saw, attached to the failure. */
async function attachState(page: Page, condition: string): Promise<void> {
    const state = await report(page).catch(() => null);
    const scene = await page.evaluate(() => (window as any).__pmdTestApi.currentScene()).catch(() => null);
    const plusle = await plusleLoads(page).catch(() => null);
    await test.info().attach(`never held: ${condition}`, {
        body: JSON.stringify({ scene, frames: state?.frames, plusle, actors: state?.actors, violations: state?.violations }, null, 2),
        contentType: 'application/json',
    }).catch(() => undefined);
}

/**
 * Every readiness wait in this file goes through here, so a condition that
 * never holds fails as itself, by name, with the frame count and the actors
 * it last saw, instead of as the test's 90 s timeout. The bound is the
 * config's expect timeout; nothing here asserts how long a condition took.
 */
async function until(page: Page, condition: string, holds: () => Promise<boolean>): Promise<void> {
    try {
        await expect.poll(holds, { message: `Stadium: ${condition}` }).toBe(true);
    } catch (error) {
        await attachState(page, condition);
        throw error;
    }
}

const scene = (page: Page, key: string) => until(page, `current scene is ${key}`,
    () => page.evaluate(want => (window as any).__pmdTestApi.currentScene() === want, key));

const northReady = (page: Page) => until(page, 'the north road\'s station prompts are ready',
    () => page.evaluate(() => (window as any).__pmdTestApi.districtStations()?.promptReady === true));

/** How long the renderer may go without drawing a frame before a frame wait gives up. */
const FRAME_STALL_MS = 10_000;

/**
 * Twelve frames rendered since `frame`, i.e. the diagnostics sampled the room
 * twelve times.
 *
 * Counted in the page, and bounded by the renderer STALLING, not by a wall
 * clock. This was a 10 s poll, and twelve frames is 2 s at SwiftShader's
 * 5–7 fps but more than 10 s once a loaded runner drops under 1.2 fps, so
 * the wait could fail on a renderer that was still drawing. A renderer that
 * draws nothing for `FRAME_STALL_MS` is still a failure, by name.
 */
async function framesAfter(page: Page, frame: number, condition: string): Promise<void> {
    const label = `${condition}: 12 frames rendered after frame ${frame}`;
    try {
        await page.evaluate(async ({ want, stallMs }) => {
            const read = (): number => (window as any).__pmdTestApi.stadiumSprites()?.frames ?? 0;
            let last = read();
            let lastAt = performance.now();
            while (last < want) {
                await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
                const now = read();
                if (now !== last) {
                    last = now;
                    lastAt = performance.now();
                } else if (performance.now() - lastAt > stallMs) {
                    throw new Error(`no frame rendered for ${stallMs} ms, at frame ${now} of ${want}`);
                }
            }
        }, { want: frame + 12, stallMs: FRAME_STALL_MS });
    } catch (error) {
        await attachState(page, label);
        throw new Error(`Stadium: ${label}: ${error instanceof Error ? error.message : String(error)}`);
    }
}

/** The ONE north-road entry every case below starts and ends on. */
async function prepare(page: Page): Promise<void> {
    await page.evaluate(() => (window as any).__pmdTestApi.markStoryBeat('act1.awakening'));
    await enterNorth(page);
    await northReady(page);
    await page.evaluate(() => (window as any).__pmdTestApi.equipAccessories(['straw-hat']));
}

/** Per case: a cold Plusle atlas, and diagnostics whose violations are this case's alone. */
async function arm(page: Page): Promise<void> {
    await page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        api.stadiumSpritesEvict();
        api.stadiumSpritesStart();
    });
}

async function enter(page: Page): Promise<void> {
    await page.evaluate(() => { void (window as any).__pmdTestApi.openDistrictStation('stadium'); });
    await scene(page, 'ClubScene');
}

async function heldFrames(page: Page, barrier: AtlasBarrier, expectColdAtlas = true): Promise<void> {
    // On the first visit prove both files reached the barrier, rather than using a warm texture.
    // A re-entry can reuse the still-pending loader request owned by the retired visit.
    if (expectColdAtlas) {
        for (const extension of ['png', 'json']) {
            await until(page, `the cast's cold 0311 -Anim.${extension} request reached the barrier`,
                async () => barrier.requests.some(url => url.includes('/sprites/0311/') && url.includes(`-Anim.${extension}`)));
        }
    }
    // The cast reaches the barrier first, so the outgoing visit has real
    // named actors to retire. Then add a peer through the existing harness;
    // its independent loader must respect the same held atlas requests.
    // (From the second case on the peer is still staged from the first: the
    // three cases share one test, and only the next test's `resetGame` drops
    // a staged party.)
    await page.evaluate(() => (window as any).__pmdTestApi.stagePeer({
        name: 'Atlas guest', species: 'Plusle', location: 'club', x: 640, y: 750,
    }));
    await framesAfter(page, (await report(page)).frames, 'held atlases');
    const pending = await report(page);
    expect(pending.actors.filter(actor => /club-peer$|club-actor-Plusle$|reflection-club-peer$|reflection-club-actor-Plusle$/.test(actor.name)).every(actor => !actor.visible && !actor.rendered)).toBe(true);
    expect(pending.violations).toEqual([]);
}

const REVEALED = ['club-peer', 'club-actor-Plusle', 'club-avatar', 'club-reflection-club-peer', 'club-reflection-club-avatar', 'club-worn-reflection-club-avatar'];

async function revealed(page: Page): Promise<Report> {
    await until(page, `the cast Plusle, and ${REVEALED.join(', ')}, rendered on live registered frames`,
        () => page.evaluate(names => {
            const actors = (window as any).__pmdTestApi.stadiumSprites().actors as StadiumSpriteSnapshot[];
            return actors.filter(actor => actor.name === 'club-actor-Plusle').length === 1 && names.every(name => actors.some(actor => actor.name === name && actor.rendered && actor.visible && actor.liveFrame && actor.registeredFrame));
        }, REVEALED));
    const state = await report(page);
    for (const mirror of state.actors.filter(actor => actor.sourceId !== null && actor.visible)) {
        const source = state.actors.find(actor => actor.id === mirror.sourceId)!;
        expect(source.visible).toBe(true);
        expect([mirror.texture, mirror.frame]).toEqual([source.texture, source.frame]);
    }
    expect(state.actors.find(actor => actor.name === 'club-peer')?.texture).toMatch(/_Anim_0311_/);
    expect(state.actors.find(actor => actor.name === 'club-actor-Plusle')?.texture).toMatch(/_Anim_0311_/);
    for (const [name, count] of [['club-peer', 1], ['club-avatar', 1], ['club-actor-Plusle', 1]] as const) {
        expect(state.actors.filter(actor => actor.name === name)).toHaveLength(count);
    }
    expect(state.actors.filter(actor => actor.visible && /^(club-peer|club-avatar|club-actor-)/.test(actor.name) && !actor.name.endsWith('-shadow')).every(actor => actor.intendedFrame)).toBe(true);
    expect(state.violations).toEqual([]);
    return state;
}

/** The club's `leave` target is its doorway at (210,1000); the walker's floor stops at y 984. */
const CLUB_DOORWAY = { x: 210, y: 980 };

async function leave(page: Page): Promise<void> {
    // Real input: leaving must still work with the CDN requests held. The
    // doorway is the way out (Esc is the town menu's key in the club too,
    // 2026-12-01): stand on it by `placeWalker`, as `stadium-exit` does,
    // then one fresh E.
    await until(page, 'the walker stands on the club\'s doorway', async () => page.evaluate(
        (at: { x: number; y: number }) => (window as any).__pmdTestApi.placeWalker(at.x, at.y) === true,
        CLUB_DOORWAY,
    ));
    await nextFrame(page);
    await nextFrame(page);
    await page.keyboard.press('e');
    await scene(page, 'DistrictNorthScene');
    await northReady(page);
}

async function cleanup(page: Page, barriers: AtlasBarrier[]): Promise<void> {
    try {
        const results = await Promise.allSettled(barriers.map(barrier => barrier.dispose()));
        const failed = results.find(result => result.status === 'rejected');
        if (failed?.status === 'rejected') throw failed.reason;
    } finally {
        await page.evaluate(() => (window as any).__pmdTestApi.stadiumSpritesStop());
    }
}

/** Cleanup releases owned instrumentation; gameplay departure is an assertion in
 * the successful scenario, not a second navigation that can hide its failure. */
async function withCleanup(page: Page, barriers: AtlasBarrier[], run: () => Promise<void>): Promise<void> {
    let failed = false;
    let primaryError: unknown;
    try {
        await run();
    } catch (error) {
        failed = true;
        primaryError = error;
    }
    try {
        await cleanup(page, barriers);
    } catch (error) {
        if (!failed) throw error;
        await test.info().attach('secondary-cleanup-error', {
            body: String(error), contentType: 'text/plain',
        }).catch(() => undefined); // Preserve the original even if attachment reporting fails.
    }
    if (failed) throw primaryError;
}

// Real Phaser display objects, camera render lists and CDN loader timing are the
// subject. The shared game is never rebooted and no readiness flag is forced.
//
// ONE north-road entry for all three cases: each starts and ends standing on
// the north road, re-arms a cold atlas (`arm`) and enters the Stadium again.
// They used to be three tests, each paying the fixture's reset, the road and
// its prompts. A case that fails stops the run in its own step, so its name
// is the failure; the cases after it would start from wherever it stopped.
test.describe('Stadium sprite loading at rendered frames', () => {
    test('held, failed and late Plusle atlases, one north-road entry', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets(['feature/district/north.png']);
        await prepare(page);

        await test.step('held atlases hide pending bodies; release reveals bodies and matching worn reflections', async () => {
            const barrier = new AtlasBarrier(page);
            await withCleanup(page, [barrier], async () => {
                await arm(page);
                await barrier.install();
                await enter(page);
                await heldFrames(page, barrier);
                // One Escape press once the menu's own gate is open, judged
                // by the menu's state (`openHubMenu`). A press before the gate
                // opens is dropped, and Escape toggles.
                const menu = await openHubMenu(page);
                await page.keyboard.press('Escape');
                await expect(menu).toBeHidden();
                await scene(page, 'ClubScene');
                await barrier.finish('release');
                await revealed(page);
                await leave(page);
            });
        });

        await test.step('atlas failures never reveal placeholders and the exit remains usable', async () => {
            const barrier = new AtlasBarrier(page);
            await withCleanup(page, [barrier], async () => {
                await arm(page);
                await barrier.install();
                await enter(page);
                await heldFrames(page, barrier);
                await barrier.finish('fail');
                // Plusle's loads, not the room's. The cast is built one member
                // at a time (`ClubScene.buildCast` awaits each), and Plusle is
                // the first of the crowd, so the scene loader stays busy until
                // the eleven sheets queued behind it land: from the CDN, since
                // the cast is freed on every departure and `page.route` turns
                // the HTTP cache off. Waiting for the whole loader to go idle
                // waited on that, and ran out its 10 s on CI (nightly
                // 40720561966, build-sites 40783052053).
                await until(page, 'the cast\'s and the peer\'s Plusle loads gave up after the failed atlases',
                    async () => plusleGaveUp(await plusleLoads(page)));
                // A failed sheet is not asked for again (`PeerGhostLayer.failed`):
                // the peer's retry used to re-queue it every presence tick, and
                // the test died at 90 s. Twelve frames on, a retry would be a
                // loading entry or a new request at the barrier.
                const asked = barrier.requests.length;
                await framesAfter(page, (await report(page)).frames, 'Plusle gave up');
                const settled = await plusleLoads(page);
                expect(plusleGaveUp(settled), JSON.stringify(settled)).toBe(true);
                expect(barrier.requests.slice(asked)).toEqual([]);
                expect((await report(page)).actors.filter(actor => actor.name === 'club-peer' || actor.name === 'club-actor-Plusle').every(actor => !actor.visible && !actor.rendered)).toBe(true);
                await leave(page);
                expect((await report(page)).violations).toEqual([]);
            });
        });

        await test.step('departure and re-entry reject retired actors when the old requests finish late', async () => {
            const old = new AtlasBarrier(page);
            const current = new AtlasBarrier(page);
            await withCleanup(page, [old, current], async () => {
                await arm(page);
                await old.install();
                await enter(page);
                await heldFrames(page, old);
                const retired = (await report(page)).actors.map(actor => actor.id);
                expect(retired.length, 'the outgoing visit must contain actual named display objects').toBeGreaterThan(0);
                await leave(page);
                await page.unroute(ATLAS, old.handler);
                await current.install();
                await enter(page);
                await heldFrames(page, current, false);
                await old.finish('release');
                await framesAfter(page, (await report(page)).frames, 'the late release of the retired visit');
                const afterLateRelease = await report(page);
                // A late response may populate Phaser's shared cache with a real
                // matching atlas for this visit. That makes the current actors
                // ready even while this visit's duplicate requests remain held.
                // Keep the ownership guarantee: no retired object or invalid frame
                // may become visible when the prior visit completes late.
                expect(afterLateRelease.actors.some(actor => retired.includes(actor.id))).toBe(false);
                expect(afterLateRelease.actors.filter(actor => actor.visible || actor.rendered)
                    .every(actor => actor.liveFrame && actor.registeredFrame && actor.intendedFrame)).toBe(true);
                expect(afterLateRelease.violations).toEqual([]);
                // The reveal itself is the first case's. Leaving with the
                // current visit's cast still loading is this one's last word:
                // the diagnostics record a retired or placeholder body on
                // EVERY rendered frame, so an empty list covers the visit.
                await current.finish('release');
                await leave(page);
                await nextFrame(page);
                expect((await report(page)).actors).toEqual([]);
                expect((await report(page)).violations).toEqual([]);
            });
        });
    });
});
