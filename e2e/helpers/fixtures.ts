import { test as base, expect, devices } from '@playwright/test';
import type { BrowserContext, Page, TestInfo } from '@playwright/test';
import { ResetDiagnostics } from './reset-diagnostics';
import { FixtureLifecycle, resetBoot } from './fixture-lifecycle';
import {
    DEFAULT_STARTER,
    HUB_ENTRY_BEATS,
    assetsReachable,
    openApp,
    waitForHub,
} from './boot';

/**
 * ONE boot per worker, reused by every test that worker runs.
 *
 * The suite used to buy its isolation in browser contexts: a fresh context is
 * a fresh IndexedDB, so every test got a clean save — and paid an Angular
 * bootstrap, an RxDB open, a Phaser boot and a square's worth of CDN fetches
 * for it. 92 tests, ~120 page loads, 63s average. Most of that was the boot,
 * and it was the SAME boot every time.
 *
 * So the save reset moved into the app (`__pmdTestApi.resetGame`) and the
 * page became worker-scoped. A worker only ever runs one test at a time, so a
 * shared page needs no locking; what it needs is a reset that is genuinely
 * equivalent to the reload it replaces, and `resetGame`'s own doc is the list
 * of what that covers.
 *
 * ── Using it ────────────────────────────────────────────────────────────
 *
 *   import { test } from '../helpers/fixtures';
 *
 *   test.describe.configure({ mode: 'serial' });
 *   test.describe('…', () => {
 *       test('…', async ({ game }) => {
 *           await game.skipWithoutAssets();
 *           await enterSquare(game.page);   // no-op-ish: already there
 *       });
 *   });
 *
 * `mode: 'serial'` on a multi-test file is what keeps its tests in ONE worker
 * and therefore on ONE boot. Without it Playwright is free to spread five
 * tests over five workers and boot five times, which is exactly the shape
 * this fixture exists to stop.
 *
 * ── Opting out ──────────────────────────────────────────────────────────
 *
 * A spec that genuinely needs a cold page destructures Playwright's own
 * `{ page }` instead of `{ game }` — it gets the per-test context it always
 * had. Do that only for a spec whose SUBJECT is the boot (what survives a
 * reload, what the first paint looks like, how the app behaves at a viewport
 * it was loaded at) and say which in a comment, because every one of them is
 * a page load back on the bill.
 *
 * ── A save that never took the quiz ─────────────────────────────────────
 *
 * The quiz, the beach cold open and the first tutorial are what Play does on
 * a save that has never finished them, and the shared page is one that
 * always has. `game.freshSave(body)` is that save without a new context: it
 * wipes, reloads (the HTTP cache survives, which is most of a cold boot's
 * cost), runs `body` from the main menu, and reloads again at the end,
 * because `resetGame` can walk home from a run or a district but not from
 * the quiz or the beach.
 */

/** `devices['Desktop Chrome']`'s own viewport — the project default. */
const DEFAULT_VIEWPORT = { width: 1280, height: 720 } as const;

/**
 * Tests a shared page may run before it is thrown away and re-booted.
 *
 * The one thing a per-test browser context was quietly buying besides
 * isolation: a fresh renderer heap. A page that runs forty tests does not
 * have one — every floor's tileset, every district's map and every sprite
 * atlas passes through the same texture manager, `unloadAllExcept` frees a
 * key only when its LAST holder goes, and the WebGL context, the audio graph
 * and RxDB's own caches all grow with it. Measured here on a 32 GB box: a
 * 95-test run at `--workers=2` put 2.5 GB into swap and then
 * `chrome-headless-shell` took a SIGTRAP — eleven specs died at once with
 * "Target crashed", none of them related and none of them at fault.
 *
 * Twelve is chosen against that: a worker in this suite runs ~48 tests, so
 * it pays four boots instead of forty-eight, and the heap never gets near
 * where it was when the renderer died. Lower it if a crash comes back; the
 * number is a memory bound, not a schedule.
 */
const RECYCLE_AFTER_TESTS = 12;

export interface GameFixture {
    /** The shared page, standing in the square with a fresh save. */
    readonly page: Page;
    /** Is the asset CDN answering? Asked ONCE per worker, not per test. */
    readonly assetsOk: boolean;
    /**
     * `test.skip` unless the asset CDN is reachable — the canvas suite's
     * standard guard, in one place instead of forty-five.
     *
     * With no argument it reuses the worker's single hub-sheet probe. A spec
     * that loads something else (a district map, a flower sheet, the dungeon
     * atlas) names it, and pays one round of HEAD requests for the answer.
     */
    skipWithoutAssets(paths?: readonly string[]): Promise<void>;
    /**
     * Re-run the per-test reset mid-test, with different boot options — for a
     * test that needs a second starter, a different set of spent beats, or a
     * square rebuilt after it changed the save underneath it.
     */
    reset(opts?: ResetOptions): Promise<void>;
    /** Phaser's own frame clock, for a diagnostic line (never an assertion). */
    frameStats(): Promise<Record<string, unknown> | null>;
    /**
     * Run `body` on the main menu of a never-quizzed save: no starter, no
     * partner, no story. The shared page's answer to a cold context — see
     * `onFreshSave`.
     */
    freshSave(body: (page: Page) => Promise<void>): Promise<void>;
}

export interface ResetOptions {
    /** Starter to stamp after the wipe; `null` leaves the quiz pending. */
    starter?: { nature: string; species: string } | null;
    /** Beats to spend so entry cutscenes do not eat the test's keys. */
    beats?: readonly string[];
    /** Wait for the walker to own the arrow keys (default true). */
    control?: boolean;
    /**
     * Force (or refuse) the square's rebuild.
     *
     * `resetGame` rebuilds when the LEADER changed, because a scene reads the
     * save once in `onCreate` — pass `true` when a test changes something
     * else the square only reads at create time.
     */
    rebuild?: boolean;
}

interface WorkerGame extends GameFixture {
    lifecycle: FixtureLifecycle<BrowserContext, Page, ResetOptions>;
    testInfo?: TestInfo;
}

/**
 * Put the world back where a fresh boot would leave it.
 *
 * ONE `evaluate`, deliberately. The starter and the beats go in as arguments
 * rather than as three more calls, because everything `resetGame` does runs
 * with Phaser's loop parked — see its own doc — and a CDP round trip in the
 * middle is a round trip with the game running again. Measured here, the
 * split version cost ten seconds a test and this one costs well under one.
 *
 * The wait afterwards is not optional even when we never left the square:
 * `resetGame` may have started a transition home from a floor, and Phaser
 * finishes that a frame later.
 */
async function resetTo(
    page: Page,
    opts: ResetOptions = {},
    reportPhase: (phase: string) => void = () => {},
): Promise<void> {
    const { starter = DEFAULT_STARTER, beats = HUB_ENTRY_BEATS, control = true, rebuild } = opts;

    reportPhase('resetGame evaluate');
    await page.evaluate(
        (args: {
            starter: { nature: string; species: string } | null;
            beats: string[];
            rebuild?: boolean;
        }) => (window as any).__pmdTestApi.resetGame(args),
        { starter, beats: [...beats], rebuild },
    );
    // `resetGame` walks home from a floor, a plot or a district, but it
    // cannot walk in from the FRONT DOOR: a spec that reloaded the page (the
    // pit's abandon-by-reload, the persistence pair) leaves the shared page
    // on the main menu, where the way to the square is Play — and only after
    // a starter exists, which the reset above has just re-stamped.
    // A reload can leave no current scene until MainMenu finishes starting.
    // Wait for either destination before deciding whether Play is needed.
    reportPhase('wait for destination');
    const readyScene = await page.waitForFunction(() => {
        const scene = (window as any).__pmdTestApi.currentScene();
        return scene === 'HubWorldScene' || scene === 'MainMenuScene' ? scene : null;
    });
    const scene = await readyScene.jsonValue();
    await readyScene.dispose();
    if (scene === 'MainMenuScene') {
        reportPhase('click Play');
        await page.getByRole('option', { name: /^play$/i }).click();
    }
    reportPhase('wait for hub');
    await waitForHub(page, false);
    reportPhase('settle incoming lifecycle');
    await page.evaluate(() => (window as any).__pmdTestApi.settleResetLifecycle());
    reportPhase('wait for player control');
    await waitForHub(page, control);
    reportPhase('complete');
}

/**
 * A cold context's save, on the shared page.
 *
 * Wipe and reload, in that order: the boot then reads an empty database the
 * way a fresh context's does, so no root service is left caching the save
 * just wiped. The reload follows the wipe within one CDP round trip, and the
 * square is still standing while it does, so the freshness check below is
 * what would catch a write that landed in between.
 *
 * localStorage is outside the save and `resetGame` never clears it, so it is
 * emptied for `body` (a fresh context had none, and a preference an earlier
 * test stored — `pmd:ui-settings`' text size, say — would otherwise reach a
 * boot that is meant to be a first one) and put back exactly as it was
 * before the final reload, so the next test boots on what it would have had
 * without this one.
 *
 * The final reload is not optional. `body` ends in the quiz, on the beach or
 * in a plot, and `resetGame` only knows the way home from a run or a
 * district: the next test's reset would wait on the square for its whole
 * budget. From the MAIN MENU it knows the way — Play (see `resetTo`).
 */
async function onFreshSave(page: Page, body: (page: Page) => Promise<void>): Promise<void> {
    const kept = await page.evaluate(async () => {
        const entries = Object.entries(localStorage);
        await (window as any).__pmdTestApi.resetSave();
        localStorage.clear();
        return entries;
    });
    let failed = false;
    try {
        await openApp(page);
        const fresh = await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            const record = await api.getStoryRecord();
            return {
                quizCompleted: await api.isQuizCompleted(),
                roster: (await api.getRoster()).length,
                beats: Object.keys(record?.beats ?? {}).length,
            };
        });
        expect(fresh, 'the wipe left a save behind').toEqual({ quizCompleted: false, roster: 0, beats: 0 });
        await body(page);
    } catch (error) {
        failed = true;
        throw error;
    } finally {
        const restore = async () => {
            await page.evaluate((entries: [string, string][]) => {
                localStorage.clear();
                for (const [key, value] of entries) localStorage.setItem(key, value);
            }, kept);
            await openApp(page);
        };
        // A failed test discards its worker anyway; its own error is the one
        // worth reading, not a cleanup's on a page it may have killed.
        await restore().catch((error: unknown) => {
            if (!failed) throw error;
        });
    }
}

export const test = base.extend<{ game: GameFixture }, { workerGame: WorkerGame }>({
    workerGame: [
        async ({ browser }, use) => {
            let game: WorkerGame | undefined;
            // Retain evidence as it arrives. A timed-out evaluate can be followed
            // by page closure during teardown, when another CDP read is too late.
            const resetProgress = new WeakMap<Page, { phase: string; receivedAt: string }>();
            const resetDiagnostics = new WeakMap<Page, ResetDiagnostics>();
            const fixtureProgress = new WeakMap<Page, string>();
            const reset = (page: Page, opts: ResetOptions) => {
                resetProgress.delete(page);
                resetDiagnostics.get(page)?.clear();
                return resetTo(page, opts, phase => fixtureProgress.set(page, phase));
            };
            const lifecycle = new FixtureLifecycle({
                createContext: () => browser.newContext({ viewport: { ...DEFAULT_VIEWPORT } }),
                newPage: async context => {
                    const page = await context.newPage();
                    const diagnostics = new ResetDiagnostics();
                    resetDiagnostics.set(page, diagnostics);
                    page.on('close', () => diagnostics.pageClosed());
                    page.on('console', message => {
                        const text = message.text();
                        diagnostics.receive(text);
                        if (text.startsWith('[resetGame] ')) {
                            resetProgress.set(page, { phase: text.slice('[resetGame] '.length), receivedAt: new Date().toISOString() });
                        }
                    });
                    return page;
                },
                boot: resetBoot(page => openApp(page), reset, () => browser.isConnected() &&
                    game?.testInfo?.status !== 'timedOut' && game?.testInfo?.status !== 'interrupted'),
                reset,
                close: context => context.close(),
                state: (context, page) => ({
                    browserConnected: browser.isConnected(),
                    contextKnown: context !== undefined,
                    contextInBrowser: context ? browser.contexts().includes(context) : false,
                    pageKnown: page !== undefined,
                    pageClosed: page?.isClosed(),
                    fixtureProgress: page ? fixtureProgress.get(page) : undefined,
                    resetProgress: page ? resetProgress.get(page) : undefined,
                    resetDiagnostics: page ? resetDiagnostics.get(page)?.snapshot() : undefined,
                    testStatus: game?.testInfo?.status,
                    testTimeout: game?.testInfo?.timeout,
                }),
                terminal: cause => !browser.isConnected() ||
                    game?.testInfo?.status === 'timedOut' || game?.testInfo?.status === 'interrupted' ||
                    // The generic 'page, context or browser has been closed'
                    // message can mean only a dead page; isConnected above
                    // distinguishes that recoverable case from a dead browser.
                    /test (?:has )?ended|test timeout|test interrupted/i.test(String(cause)),
                reportRecovery: error => console.warn(error),
            }, RECYCLE_AFTER_TESTS);
            await lifecycle.run({}, async () => {
                const assetsOk = await assetsReachable(lifecycle.current.page);
                game = {
                    lifecycle,
                    get page() { return lifecycle.current.page; },
                    assetsOk,
                    async skipWithoutAssets(paths?: readonly string[]) {
                        const ok = paths
                            ? this.assetsOk && (await assetsReachable(this.page, paths))
                            : this.assetsOk;
                        test.skip(!ok, 'game asset CDN unreachable here');
                    },
                    async reset(options?: ResetOptions) {
                        await lifecycle.reset(options ?? {});
                    },
                    frameStats() {
                        return this.page.evaluate(() =>
                            (window as any).__pmdTestApi.frameStats(),
                        );
                    },
                    freshSave(body: (page: Page) => Promise<void>) {
                        return onFreshSave(this.page, body);
                    },
                };
                await use(game);
            });
        },
        { scope: 'worker' },
    ],

    game: async ({ workerGame }, use, testInfo) => {
        workerGame.testInfo = testInfo;
        try {
            // The viewport is per-test state like any other: a spec that measured
            // something at 1920×1080 must not hand the next one a page that is
            // still that size.
            const size = workerGame.page.viewportSize();
            if (size?.width !== DEFAULT_VIEWPORT.width || size?.height !== DEFAULT_VIEWPORT.height) {
                await workerGame.page.setViewportSize({ ...DEFAULT_VIEWPORT });
            }
            await workerGame.lifecycle.reset({});
            await use(workerGame);
        } finally {
            workerGame.testInfo = undefined;
        }
    },
});

export { expect, devices };
