import { availableParallelism, cpus, totalmem } from 'node:os';
import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { WORLD_CAPACITY_MAX } from '@singularity/pmd-contracts';
import { assetsReachable, openApp, playFromMenu } from '../helpers/boot';
import { mirrorAssets } from '../helpers/asset-mirror';
import { closeDialog } from '../helpers/close-dialog';
import { hubMenuRow, openHubMenu } from '../helpers/hub-menu';
import { routeTickets, startRelayBots, startWorldRelay } from '../helpers/world-relay';
import type { RelayBots, WorldRelay } from '../helpers/world-relay';

/**
 * The Zosma crowd probe: what N live strangers in the Square cost ONE client
 * (#5460 step 1, the client half; doc 50 §5.3). Run ONLY through its own
 * config, from `e2e/`:
 *
 *   npx playwright test --config=perf.config.ts perf/zosma-crowd.spec.ts
 *
 * COLD BOOT, as `zosma-party` is: its own context, pointed at a local
 * `apps/pmd-world` (`helpers/world-relay.ts`) started with
 * `WORLD_CAPACITY_MAX` seats, so the client and every bot share one world.
 * The client is a guest; its ticket comes from the `page.route` stub the
 * relay's own mint script signs, through `__pmdTestApi.useWorldRelay`. Every
 * WebSocket that is not the relay is closed, so no P2P party forms.
 *
 * The crowd is the relay's own harness, `load-sweep.mjs` in `--url` mode
 * (`startRelayBots`): walkers at the client's walk speed between random
 * points of the Square with 1-8 s pauses, presence paced as the client
 * paces it, now and then a Quick Chat line. It looks like a town rather than
 * a test: `CROWD_SPECIES` species and `CROWD_SHINY` of them shiny
 * (`--species`, `--shiny`), because the client loads a sprite sheet per
 * species and per shiny coat, and seven species in plain coats hid that cost
 * (doc 50 §5.3). One run sweeps every N; per N it
 * dials them, gives them 10 s, measures `HARNESS_SECONDS`, sends them home
 * and waits out its 15 s empty-relay ceiling (our client never leaves).
 *
 * Per N the client is read over `WINDOW_MS`, starting once it draws the crowd
 * (or `GHOST_WAIT_MS` after the harness began dialling, whichever is first)
 * and `SETTLE_MS` later, inside the harness's own window:
 *  - frame time p50/p95/p99, from a `requestAnimationFrame` sampler in the
 *    page (the browser's frame interval, so what a player sees);
 *  - `__pmdTestApi.frameStats()` at the end of the window (Phaser's fps and
 *    `simSecondsPerSecond`);
 *  - the ghosts held, `__pmdTestApi.worldGhosts().length`. At N = 200 that
 *    is 199 at most: the world's 200 seats are the client's and 199 bots',
 *    and the 200th bot opens the next world;
 *  - the ghosts drawn, those of them `inView` (#5460 step 2: a ghost out of
 *    the camera's view is held and moved, but neither drawn nor animated);
 *  - the JS heap in use (CDP `Runtime.getHeapUsage`) and the long tasks
 *    (`PerformanceObserver`, 50 ms and over) in the window.
 * The N = 0 row is the same window before any bot has dialled: the empty
 * Square every other row is read against.
 *
 * The renderer string is in the header because a fleet box or a CI runner
 * renders with software GL: the numbers are relative to the empty row on the
 * same box, never absolute. So nothing here asserts a time. It prints the
 * table (and the harness's own, per-client bytes) and attaches both; it
 * fails only when the relay or the bots cannot connect, or the client
 * cannot join the world.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via a Node-scope helper.

const VIEWPORT = { width: 1280, height: 720 } as const;
/** The crowd sizes after the empty row, in the order the harness runs them. */
const CROWDS = [30, 50, 100, 200] as const;
/** The harness's own measured window per N (`--seconds`), after its 10 s warm-up. */
const HARNESS_SECONDS = 12;
/**
 * The species the crowd wears (`--species`): the first 150 in dex order,
 * so at N = 200 every one of them is on someone and 50 are on two.
 */
const CROWD_SPECIES = 150;
/** The share of the crowd in a shiny coat (`--shiny`): one walker in 20. */
const CROWD_SHINY = 0.05;
/** The client's window per row. */
const WINDOW_MS = 8_000;
/** After the crowd is drawn, for its sprites to load before the window opens. */
const SETTLE_MS = 2_000;
/**
 * The longest the window waits for the crowd to be drawn, from the moment
 * the harness began dialling. Inside its 10 s warm-up, so the window still
 * closes before the bots leave (warm-up + `HARNESS_SECONDS` = 22 s).
 */
const GHOST_WAIT_MS = 10_000;

const PLAYER = { sub: '9101', alias: 'Calm Pikachu #9101', starter: { nature: 'Docile', species: 'Pikachu' } };

interface Row {
    n: number;
    held: number;
    drawn: number;
    p50: number;
    p95: number;
    p99: number;
    frames: number;
    fps: number | null;
    simSecondsPerSecond: number | null;
    heapMb: number;
    longTasks: number;
}

interface FrameStats {
    fps: number;
    simSecondsPerSecond: number;
}

/** The `p`th percentile (nearest rank). */
function pct(values: readonly number[], p: number): number {
    if (values.length === 0) return Number.NaN;
    const sorted = [...values].sort((x, y) => x - y);
    return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))];
}

/** Close every socket that is not the local relay (see `zosma-party`'s header). */
async function cutPartySignalling(context: BrowserContext): Promise<void> {
    await context.routeWebSocket(
        url => url.hostname !== 'localhost' && url.hostname !== '127.0.0.1',
        socket => socket.close(),
    );
}

/** The roster's Join, as a player presses it, then the world's own `in`. */
async function joinWorld(page: Page): Promise<void> {
    await openHubMenu(page);
    await hubMenuRow(page, 'Zosma & Reports').click();
    await hubMenuRow(page, 'Zosma').click();
    const roster = page.locator('app-world-roster-dialog');
    await expect(roster).toBeVisible();
    await roster.locator('app-zosma-row li.recommended button.join').click();
    await expect
        .poll(() => page.evaluate(() => (window as any).__pmdTestApi.worldState().state.state as string), {
            message: 'the client never got into the world',
        })
        .toBe('in');
    await closeDialog(roster);
}

/** A long-task counter and a frame sampler, on `window.__crowdProbe`. */
async function installSampler(page: Page): Promise<void> {
    await page.evaluate(() => {
        const probe = {
            longTasks: 0,
            sample(ms: number): Promise<{ deltas: number[]; longTasks: number }> {
                return new Promise(resolve => {
                    const deltas: number[] = [];
                    const longTasksBefore = probe.longTasks;
                    let first: number | null = null;
                    let last = 0;
                    const step = (now: number) => {
                        if (first === null) first = now;
                        else deltas.push(now - last);
                        last = now;
                        if (now - first < ms) requestAnimationFrame(step);
                        else resolve({ deltas, longTasks: probe.longTasks - longTasksBefore });
                    };
                    requestAnimationFrame(step);
                });
            },
        };
        new PerformanceObserver(list => {
            probe.longTasks += list.getEntries().length;
        }).observe({ type: 'longtask' });
        (window as any).__crowdProbe = probe;
    });
}

/** Everyone the Square holds, and those of them it draws (in the camera's view). */
const ghostCounts = (page: Page) =>
    page.evaluate(() => {
        const ghosts = (window as any).__pmdTestApi.worldGhosts() as { inView?: boolean }[];
        return { held: ghosts.length, drawn: ghosts.filter(ghost => ghost.inView !== false).length };
    });

/** One row: the window, then the readouts at its end. */
async function measure(page: Page, heap: () => Promise<number>, n: number): Promise<Row> {
    const { deltas, longTasks } = await page.evaluate(
        (ms: number) => (window as any).__crowdProbe.sample(ms) as Promise<{ deltas: number[]; longTasks: number }>,
        WINDOW_MS,
    );
    const stats = await page.evaluate(() => (window as any).__pmdTestApi.frameStats() as FrameStats | null);
    return {
        n,
        ...(await ghostCounts(page)),
        p50: pct(deltas, 50),
        p95: pct(deltas, 95),
        p99: pct(deltas, 99),
        frames: deltas.length,
        fps: stats?.fps ?? null,
        simSecondsPerSecond: stats?.simSecondsPerSecond ?? null,
        heapMb: (await heap()) / 2 ** 20,
        longTasks,
    };
}

/** The first moment the client holds at least `want` ghosts, or `until`, whichever is first. */
async function crowdDrawn(page: Page, want: number, until: number): Promise<void> {
    while (Date.now() < until) {
        if ((await ghostCounts(page)).held >= want) return;
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
    }
}

/**
 * One line on the runner's stdout per step, stamped from the test's start, so
 * a run stopped by its timeout still says how far it got and how long each
 * step took.
 */
function progress(started: number, step: string): void {
    console.log(`[zosma-crowd +${((Date.now() - started) / 1000).toFixed(0)}s] ${step}`);
}

function report(rows: readonly Row[], renderer: string, harness: string): string {
    const empty = rows[0];
    const ms = (x: number) => (Number.isFinite(x) ? x.toFixed(1) : '—');
    const cpu = cpus()[0]?.model ?? 'unknown CPU';
    return [
        `### Zosma crowd probe — one client in the Square, ${WINDOW_MS / 1000}s window per N`,
        '',
        `Renderer: ${renderer}. Box: ${availableParallelism()} cores visible (${cpu}), ` +
            `${(totalmem() / 2 ** 30).toFixed(1)} GiB. Viewport ${VIEWPORT.width}×${VIEWPORT.height}. ` +
            `Bots: \`load-sweep.mjs --url --species ${CROWD_SPECIES} --shiny ${CROWD_SHINY}\`, all in \`hub\`. ` +
            `Ghosts drawn are those in the camera's view (\`inView\`); a build from before the Square's cull draws every ghost it holds. Software GL makes these relative to the N = 0 row, not absolute.`,
        '',
        '| N bots | ghosts held | ghosts drawn | frame p50 ms | p95 ms | p99 ms | p99 ÷ empty | frames | Phaser fps | sim s/s | JS heap MiB | long tasks |',
        '|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
        ...rows.map(
            row =>
                `| ${row.n} | ${row.held} | ${row.drawn} | ${ms(row.p50)} | ${ms(row.p95)} | ${ms(row.p99)} | ` +
                `${(row.p99 / empty.p99).toFixed(2)}× | ${row.frames} | ${row.fps ?? '—'} | ` +
                `${row.simSecondsPerSecond ?? '—'} | ${row.heapMb.toFixed(1)} | ${row.longTasks} |`,
        ),
        '',
        'The walkers, as the harness saw them (in `--url` mode the relay columns are blank; its standalone run measures them):',
        '',
        harness.trim(),
    ].join('\n');
}

test('Zosma crowd: the client frame time in the Square with 0, 30, 50, 100 and 200 walkers', async ({ browser }, testInfo) => {
    const t0 = Date.now();
    const started = await startWorldRelay({ capacity: WORLD_CAPACITY_MAX });
    test.skip('unavailable' in started, `no local Zosma relay: ${'unavailable' in started ? started.unavailable : ''}`);
    const relay: WorldRelay = (started as { relay: WorldRelay }).relay;
    let bots: RelayBots | undefined;
    const context = await browser.newContext({ viewport: { ...VIEWPORT } });
    try {
        await mirrorAssets(context);
        await cutPartySignalling(context);
        await routeTickets(context, relay, PLAYER);
        const page = await context.newPage();
        await openApp(page);
        progress(t0, 'app open');
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here (the square)');
        await page.evaluate((url: string) => (window as any).__pmdTestApi.useWorldRelay(url), relay.url);
        await playFromMenu(page, { starter: PLAYER.starter });
        await joinWorld(page);
        progress(t0, 'in the world');

        const cdp = await context.newCDPSession(page);
        const heap = async () => ((await cdp.send('Runtime.getHeapUsage')) as { usedSize: number }).usedSize;
        const renderer = await page.evaluate(() => {
            const gl = document.createElement('canvas').getContext('webgl');
            if (!gl) return 'no WebGL';
            const info = gl.getExtension('WEBGL_debug_renderer_info');
            return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
        });
        await installSampler(page);

        const rows: Row[] = [await measure(page, heap, 0)];
        progress(t0, `N = 0 measured (p99 ${rows[0].p99.toFixed(1)} ms)`);

        bots = startRelayBots(relay, {
            walkers: CROWDS,
            seconds: HARNESS_SECONDS,
            species: CROWD_SPECIES,
            shiny: CROWD_SHINY,
        });
        let dialling = Date.now();
        for (const n of CROWDS) {
            await crowdDrawn(page, Math.min(n, WORLD_CAPACITY_MAX - 1), dialling + GHOST_WAIT_MS);
            await page.evaluate((ms: number) => new Promise(resolve => setTimeout(resolve, ms)), SETTLE_MS);
            const row = await measure(page, heap, n);
            rows.push(row);
            progress(t0, `N = ${n} measured (${row.held} held, ${row.drawn} drawn, p99 ${row.p99.toFixed(1)} ms)`);
            // Rejects with the harness's log when it exits first: a bot that
            // could not get in is the one way this probe fails.
            await bots.whenDone(n);
            progress(t0, `N = ${n} done by the harness`);
            dialling = Date.now();
        }
        const { code, stdout, stderr } = await bots.exited;
        expect(code, `load-sweep failed:\n${stderr}`).toBe(0);

        const table = report(rows, renderer, stdout);
        console.log(`\n${table}\n`);
        await testInfo.attach('zosma-crowd', { body: table, contentType: 'text/markdown' });
    } finally {
        await bots?.stop();
        await context.close();
        await relay.stop();
    }
});
