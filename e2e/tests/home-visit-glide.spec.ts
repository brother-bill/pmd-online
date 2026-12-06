import type { Browser, BrowserContext, Page } from '@playwright/test';
import { expect } from '../helpers/fixtures';
import { DUNGEON_ASSETS, HUB_ENTRY_BEATS, assetsReachable, openApp, playFromMenu } from '../helpers/boot';
import { mirrorAssets } from '../helpers/asset-mirror';
import { localSignalling, type LocalSignalling } from '../helpers/nostr-relay';
import { recordPeerConnections, selectedPairs, test, useTurnRelay, type TurnRelay } from '../helpers/turn-relay';
import { advanceReadyLine } from '../helpers/tutorial-story';
import { playerPos, waitForPlayerControl, walkerRested } from '../helpers/walk';

/**
 * A visiting friend glides in the camp's 3D view as they do in 2D (owner
 * 2026-12-01, on 2026.12.01+0cc5503: "the peer player's movement is very
 * choppy/laggy. It's not smooth like it is in 2d view").
 *
 * The 2D rooms draw each ghost between its peer's presence reports, a
 * little in the past (`GhostTrack`); the 3D frame used to copy the raw report, so
 * the billboard stood still between reports and jumped on each one. It now
 * draws the 2D body's own position (`PeerGhostLayer.drawn`). Here a host and
 * a guest stand on the host's camp, both in 3D, and each samples the
 * OTHER's billboard on every drawn frame while that player walks and then
 * sprints. No frame may move the body further than a sprint covers in that
 * frame's own time (with headroom for the glide's catch-up), and the body
 * must move on the frames between reports, not only on the frames a report
 * lands.
 *
 * COLD BOOT: two players, each its own context, save and party member,
 * paired over real WebRTC through the local TURN relay as `dojo-seal` and
 * `cafe-song-party` do. A live visit needs the owner's client to answer
 * it, and the glide is the wire's (a report every 50 ms) against the
 * renderer's frame clock, which only two browsers have. The easing itself,
 * the warp and the frame rule are unit-tested in `peer-ghosts.spec.ts` and
 * `room-frame.spec.ts`.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via a Node-scope helper.

interface Player {
    name: string;
    context: BrowserContext;
    page: Page;
    selfId: string;
}

/** One drawn 3D frame's sample of a body: rAF time (ms), the camp's frame count and its feet in plot px. */
interface Sample {
    t: number;
    frame: number;
    x: number;
    y: number;
}

const VIEWPORT = { width: 1280, height: 720 } as const;
/** How long two pages on one machine may take to pair, signalling included. */
const LINK_BOUND_MS = 45_000;
/** The plot's road and its welcome, spent up front as `native-home-visitor` does. */
const BEATS = [...HUB_ENTRY_BEATS, 'square.plot', 'home.arrival'];
/** `BALANCE.walkerRunPxPerSecond`: the fastest a walker's report can move. */
const SPRINT_PX_PER_SECOND = 240;
/**
 * Headroom over a sprint for one frame of the glide. Drawn between reports
 * (`GhostTrack`) a body moves at the walker's own speed, faster only over a
 * segment whose reports landed closer together than they were sent (a
 * link's bunching), or by a tenth while its delay settles down. The raw
 * report it replaced moved a whole send's worth, 3× a 60 fps frame.
 */
const GLIDE_HEADROOM = 2.5;
/** How far each run of a leg walks, plot px: from below the door it stays on open ground (128 ran into the camp's edge). */
const LEG_PX = 64;
/**
 * The fewest drawn frames that MOVE the body a leg is judged on. A leg is
 * as many frames as the observer draws while the body moves, not a
 * distance: one run of `LEG_PX` is 0.4s at a walk, two or three frames on a
 * software-rendered runner drawing two views at ~5 fps, and nightly
 * 47502985958 (2026-12-05) drew fewer than three of the host's walk. Two
 * CPUs shared with two busy loops drew one or two frames a run here,
 * 350-680ms apart.
 */
const MIN_LEG_FRAMES = 3;
/**
 * The most runs a leg takes to show `MIN_LEG_FRAMES`, odd: out, then back
 * and out again, each `LEG_PX`, so the leg ends where one run would have and
 * the walker covers the same open ground however slowly the observer draws
 * (an even count put the sprint on ground east of the door, where it stuck).
 * A box drawing faster than ~8 fps sees them in the first run.
 */
const MAX_LEG_RUNS = 7;

const partyPeers = (page: Page) =>
    page.evaluate(() => (window as any).__pmdTestApi.partyPeers().length as number);

async function bootPlayer(
    browser: Browser,
    name: string,
    species: string,
    signalling: LocalSignalling,
    relay: TurnRelay,
): Promise<Player | null> {
    const context = await browser.newContext({ viewport: { ...VIEWPORT } });
    await mirrorAssets(context);
    await context.addInitScript(recordPeerConnections);
    await signalling.route(context);
    // A guest: nothing here needs the account API.
    await context.route('**/api/**', route => route.fulfill({ status: 503, body: '{}' }));
    const page = await context.newPage();
    await openApp(page);
    if (!(await assetsReachable(page, DUNGEON_ASSETS))) {
        await context.close();
        return null;
    }
    await playFromMenu(page, { starter: { nature: 'Docile', species }, beats: BEATS });
    await useTurnRelay(page, relay);
    const selfId = await page.evaluate(() => (window as any).__pmdTestApi.partyState().selfId as string);
    return { name, context, page, selfId };
}

/** Down the west road onto a tier-1 Forest camp, with the camp's renderer left to a fresh device's default (3D). */
async function walkHome(page: Page): Promise<void> {
    await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        await api.arrange(async () => {
            api.pickTerrain('forest');
            await api.setHomeTier(1);
        });
        api.campRendererPreference.clear();
        await api.openPlot();
    });
    await page.waitForFunction(
        () => (window as any).__pmdTestApi.currentScene() === 'PlotScene' && !!(window as any).__pmdTestApi.playerPos(),
        undefined,
        { timeout: 60_000 },
    );
    await waitForPlayerControl(page, 30_000);
}

/** The camp's 3D view up and drawing, with `peerId`'s billboard standing in it. */
async function seesIn3d(page: Page, peerId: string): Promise<void> {
    await page.waitForFunction(() => (window as any).__pmdTestApi.campRendererPreference.state().open, undefined, { timeout: 60_000 });
    await page.waitForFunction(() => ((window as any).__pmdTestApi.camp3d?.state()?.frames ?? 0) > 1, undefined, { timeout: 30_000 });
    await page.waitForFunction(
        id => !!(window as any).__pmdTestApi.camp3d?.walkerClearance()?.actors.some((actor: { id: string }) => actor.id === id),
        `peer:${peerId}`,
        { timeout: 30_000 },
    );
}

/** Start sampling `peerId`'s billboard on every frame the camp draws, in the page. */
async function startSampling(page: Page, peerId: string): Promise<void> {
    await page.evaluate(id => {
        const w = window as any;
        const samples: { t: number; frame: number; x: number; y: number }[] = [];
        const run = { samples, on: true };
        w.__glideSamples = run;
        let last = -1;
        const tick = (t: number) => {
            if (!run.on) return;
            const probe = w.__pmdTestApi.camp3d;
            const state = probe?.state();
            if (state && state.frames !== last && state.worldPerPx) {
                last = state.frames;
                const actor = probe.walkerClearance()?.actors.find((candidate: { id: string }) => candidate.id === id);
                if (actor) samples.push({ t, frame: state.frames, x: actor.x / state.worldPerPx, y: actor.z / state.worldPerPx });
            }
            requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
    }, `peer:${peerId}`);
}

async function stopSampling(page: Page): Promise<Sample[]> {
    return page.evaluate(() => {
        const run = (window as any).__glideSamples;
        run.on = false;
        return run.samples as Sample[];
    });
}

/**
 * Hold `keys` until the walker has gone `px` from where it stood, then let
 * go: the walk is bounded by the walker's own position, never a timer.
 */
async function walkLeg(page: Page, keys: readonly string[], px: number): Promise<void> {
    const from = await playerPos(page);
    expect(from, 'the walker stands').not.toBeNull();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    for (const key of keys) await page.keyboard.down(key);
    try {
        await page.waitForFunction(
            ({ x, y, px }) => {
                const at = (window as any).__pmdTestApi.playerPos();
                return !!at && Math.hypot(at.x - x, at.y - y) >= px;
            },
            { x: from!.x, y: from!.y, px },
            { timeout: 20_000 },
        );
    } finally {
        for (const key of [...keys].reverse()) await page.keyboard.up(key);
    }
}

/** `keys` the other way along the leg: a walk west comes back east, a sprint east goes back west. */
function mirrored(keys: readonly string[]): string[] {
    return keys.map(key => (key === 'ArrowLeft' ? 'ArrowRight' : key === 'ArrowRight' ? 'ArrowLeft' : key));
}

/** How many of the observer's frames so far moved the sampled body (the `moving` of `glideReport`). */
async function movingFrames(page: Page): Promise<number> {
    return page.evaluate(() => {
        const samples = (window as any).__glideSamples.samples as { x: number; y: number }[];
        let moved = 0;
        for (let i = 1; i < samples.length; i++) {
            if (Math.hypot(samples[i].x - samples[i - 1].x, samples[i].y - samples[i - 1].y) > 1e-3) moved++;
        }
        return moved;
    });
}

/** What the samples say: the largest frame's move against its sprint allowance, and how often it stood still mid-walk. */
function glideReport(samples: readonly Sample[]) {
    const steps = samples.slice(1).map((sample, i) => {
        const prev = samples[i];
        const dt = sample.t - prev.t;
        return { dt, d: Math.hypot(sample.x - prev.x, sample.y - prev.y), allowed: (SPRINT_PX_PER_SECOND * GLIDE_HEADROOM * dt) / 1000 + 0.5 };
    });
    // Only the stretch between the first and the last move: before and after it the body rests.
    const moving = steps.map(step => step.d > 1e-3);
    const first = moving.indexOf(true);
    const last = moving.lastIndexOf(true);
    const walk = first < 0 ? [] : steps.slice(first, last + 1);
    const dts = walk.map(step => step.dt).sort((a, b) => a - b);
    const worst = walk.reduce((max, step) => (step.d / step.allowed > max.d / max.allowed ? step : max), walk[0] ?? { dt: 0, d: 0, allowed: 1 });
    return {
        frames: walk.length,
        moved: walk.filter(step => step.d > 1e-3).length,
        travelled: walk.reduce((sum, step) => sum + step.d, 0),
        medianDtMs: dts[Math.floor(dts.length / 2)] ?? 0,
        worst,
        over: walk.filter(step => step.d > step.allowed),
        stillShare: walk.length ? walk.filter(step => step.d <= 1e-3).length / walk.length : 1,
    };
}

/** Wait, in the page, for the sampled body to stand still on its last report: two equal samples. */
async function bodySettled(page: Page, what: string): Promise<void> {
    const settled = await page.waitForFunction(() => {
        const samples = (window as any).__glideSamples.samples as { x: number; y: number }[];
        const [a, b] = samples.slice(-2);
        return !!a && !!b && Math.hypot(a.x - b.x, a.y - b.y) < 0.05;
    }, undefined, { timeout: 15_000 }).then(() => true, () => false);
    if (settled) return;
    const why = await page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        return {
            tail: (window as any).__glideSamples.samples.slice(-3),
            frames: api.camp3d?.state()?.frames ?? null,
            actors: api.camp3d?.walkerClearance()?.actors.map((actor: { id: string }) => actor.id),
            ghosts: api.worldGhosts?.(),
            scene: api.currentScene(),
        };
    });
    throw new Error(`${what}: the body never settled: ${JSON.stringify(why)}`);
}

/**
 * One leg of `walker`'s, sampled on `observer`'s 3D view from a standing
 * start to a standing finish: a run of `LEG_PX`, then back and out again
 * until the observer has drawn the body moving on `MIN_LEG_FRAMES` frames
 * (or `MAX_LEG_RUNS` runs have gone, and `expectSmooth` says how few it
 * drew).
 */
async function sampleLeg(observer: Player, walker: Player, keys: readonly string[], leg: string): Promise<ReturnType<typeof glideReport>> {
    await startSampling(observer.page, walker.selfId);
    await bodySettled(observer.page, `${walker.name} before the ${leg}`);
    await observer.page.evaluate(() => { (window as any).__glideSamples.samples.length = 0; });
    await walkLeg(walker.page, keys, LEG_PX);
    let runs = 1;
    while (runs < MAX_LEG_RUNS && (await movingFrames(observer.page)) < MIN_LEG_FRAMES) {
        await walkLeg(walker.page, mirrored(keys), LEG_PX);
        await walkLeg(walker.page, keys, LEG_PX);
        runs += 2;
    }
    await bodySettled(observer.page, `${walker.name} after the ${leg}`);
    const report = glideReport(await stopSampling(observer.page));
    await test.info().attach(`${walker.name}'s ${leg} as ${observer.name} saw it`, {
        contentType: 'application/json',
        body: JSON.stringify({ ...report, runs, over: report.over.slice(0, 10) }, null, 1),
    });
    return report;
}

/** `walker` walks one leg and sprints back while `observer` samples their billboard in 3D. */
async function sampleWhileWalking(observer: Player, walker: Player): Promise<ReturnType<typeof glideReport>[]> {
    // Below the host's door, clear of the road the visit arrived by: a leg
    // from the sign walked the guest off the camp. The placement is a warp on
    // the observer's screen, which each leg waits out before it samples.
    const door = await walker.page.evaluate(() => (window as any).__pmdTestApi.plotBase().door as { x: number; y: number });
    expect(await walker.page.evaluate(({ x, y }) => (window as any).__pmdTestApi.placeWalker(x, y + 48), door)).toBe(true);
    await walkerRested(walker.page);
    return [
        await sampleLeg(observer, walker, ['ArrowLeft'], 'walk'),
        await sampleLeg(observer, walker, ['Shift', 'ArrowRight'], 'sprint'),
    ];
}

function expectSmooth(report: ReturnType<typeof glideReport>, who: string): void {
    // A software-rendered runner draws two views at ~5 fps, so a leg walks on until it is a handful of frames there (`sampleLeg`).
    expect(report.moved, `${who}: enough drawn frames of the leg`).toBeGreaterThanOrEqual(MIN_LEG_FRAMES);
    expect(report.travelled, `${who}: the body crossed the leg`).toBeGreaterThan(LEG_PX * 0.8);
    expect(report.over, `${who}: a frame moved the body further than a sprint covers in it (worst ${JSON.stringify(report.worst)})`).toEqual([]);
    // A body that waits for the next report stands still on the frames between
    // reports (two in three at 60 fps). That only shows where frames come faster
    // than reports; on a runner drawing slower than 20 fps every frame has one.
    // Each leg is sampled from a standing start, so a rest is not counted, and
    // at these frame rates a leg is one run, so no turn back is either.
    if (report.medianDtMs < 40) expect(report.stillShare, `${who}: frames the walking body stood still`).toBeLessThan(0.15);
}

test.describe.configure({ mode: 'serial' });

test('a visiting friend glides in the camp 3D view, on both sides of the visit', async ({ browser, turnRelay }) => {
    test.slow(); // two cold boots, a WebRTC pairing, two camps in 3D and a live visit, in one test
    const signalling = localSignalling();
    const [host, guest] = await Promise.all([
        bootPlayer(browser, 'Host', 'Charmander', signalling, turnRelay),
        bootPlayer(browser, 'Guest', 'Bulbasaur', signalling, turnRelay),
    ]);
    try {
        test.skip(!host || !guest, 'game asset CDN unreachable here');
        if (!host || !guest) return;

        // ─── one party, made the way a player makes one ───
        await host.page.evaluate(() => (window as any).__pmdTestApi.openHubStation('party'));
        const hostDialog = host.page.locator('app-party-dialog');
        await expect(hostDialog).toBeVisible();
        await hostDialog.getByRole('button', { name: /^create a party$/i }).click();
        await expect(hostDialog.locator('.code')).toBeVisible();
        const code = await host.page.evaluate(() => (window as any).__pmdTestApi.partyState().code as string | null);
        expect(code).toMatch(/^[A-Z2-9]{6}$/);
        await guest.page.evaluate(() => (window as any).__pmdTestApi.openHubStation('party'));
        const guestDialog = guest.page.locator('app-party-dialog');
        await expect(guestDialog).toBeVisible();
        await guestDialog.getByRole('textbox', { name: 'Party code' }).fill(code!);
        await guestDialog.locator('.join-row').getByRole('button', { name: /^join$/i }).click();
        for (const player of [host, guest]) {
            await expect
                .poll(() => partyPeers(player.page), { message: `${player.name} never met the other player`, timeout: LINK_BOUND_MS })
                .toBe(1);
            for (const pair of await selectedPairs(player.page)) {
                expect([pair.local.type, pair.remote.type], `${player.name} paired off the relay`).toEqual(['relay', 'relay']);
            }
        }
        await host.page.keyboard.press('Escape');
        await guest.page.keyboard.press('Escape');
        await expect(hostDialog).toBeHidden();
        await expect(guestDialog).toBeHidden();

        // ─── both home, then the guest knocks on the host's door ───
        await Promise.all([walkHome(host.page), walkHome(guest.page)]);
        const visiting = guest.page.evaluate(id => (window as any).__pmdTestApi.visitHome(`live:${id}`), host.selfId);
        // "Knocking…", then the arrival line once the host's camp is up.
        expect(await advanceReadyLine(guest.page)).toBe('read');
        expect(await advanceReadyLine(guest.page)).toBe('read');
        expect(await visiting).toMatchObject({ status: 'ready', source: 'peer', plotKey: host.selfId });
        await waitForPlayerControl(guest.page, 30_000);
        await Promise.all([seesIn3d(host.page, guest.selfId), seesIn3d(guest.page, host.selfId)]);

        // ─── the host watches the guest walk and sprint, then the other way round ───
        const hostSees = await sampleWhileWalking(host, guest);
        await test.info().attach('The host\'s camp in 3D, the guest standing in it', { body: await host.page.screenshot(), contentType: 'image/png' });
        const guestSees = await sampleWhileWalking(guest, host);
        hostSees.forEach((leg, i) => expectSmooth(leg, `the host watching the guest ${i ? 'sprint' : 'walk'}`));
        guestSees.forEach((leg, i) => expectSmooth(leg, `the guest watching the host ${i ? 'sprint' : 'walk'}`));
    } finally {
        await Promise.all([host?.context.close(), guest?.context.close()]);
    }
});
